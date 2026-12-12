import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  handleDiscordBookInteraction,
  registerDiscordBookCommand,
  verifyDiscordInteractionSignature,
} from "../server/discord-book-commands.mjs";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(name => name.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8"));
  }
  function prepare(sql) {
    let values = [];
    const statement = sqlite.prepare(sql);
    return {
      bind(...args) {
        values = args.map(value => value instanceof Uint8Array ? Buffer.from(value) : value);
        return this;
      },
      async all() { return { results: statement.all(...values) }; },
      async run() { return { meta: { changes: Number(statement.run(...values).changes) } }; },
      async first() { return statement.get(...values) || null; },
    };
  }
  return { sqlite, prepare };
}

const OWNER_ID = "1136331830421897326";
const GUILD_ID = "1581006180967251990";

test("Discord registers /neues buch and owner-only /buch management commands", async () => {
  const originalFetch = globalThis.fetch;
  let registration;
  globalThis.fetch = async (url, init) => {
    registration = { url: String(url), headers: init.headers, commands: JSON.parse(init.body) };
    return new Response("[]", { status: 200 });
  };
  try {
    await registerDiscordBookCommand("test-bot-token", "test-application-id");
    assert.match(registration.url, new RegExp(`/applications/test-application-id/guilds/${GUILD_ID}/commands$`));
    assert.equal(registration.headers.Authorization, "Bot test-bot-token");
    const creation = registration.commands.find(command => command.name === "neues");
    assert.equal(creation.options[0].name, "buch");
    assert.equal(creation.options[0].options.find(option => option.name === "titel").required, true);
    const management = registration.commands.find(command => command.name === "buch");
    assert.ok(management.options.some(option => option.name === "bearbeiten"));
    assert.ok(management.options.some(option => option.name === "liste"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

async function setup() {
  const DB = database();
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyBytes = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const env = {
    DB,
    DISCORD_APPLICATION_PUBLIC_KEY: publicKeyBytes.toString("hex"),
    DISCORD_CLIENT_ID: "test-application-id",
  };
  const pending = [];
  const ctx = { waitUntil: promise => pending.push(promise) };
  const interaction = async payload => {
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString("hex");
    const request = new Request("https://worker.example/api/discord/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature-Ed25519": signature,
        "X-Signature-Timestamp": timestamp,
      },
      body,
    });
    assert.equal(
      await verifyDiscordInteractionSignature(
        request.clone(),
        new Uint8Array(await request.clone().arrayBuffer()),
        env.DISCORD_APPLICATION_PUBLIC_KEY,
      ),
      true,
    );
    const result = await handleDiscordBookInteraction(request, env, ctx);
    return result;
  };
  return { DB, env, ctx, pending, interaction, privateKey };
}

function payload(subcommand, options = [], extra = {}) {
  return {
    type: 2,
    guild_id: GUILD_ID,
    member: { user: { id: OWNER_ID } },
    token: "interaction-token",
    data: {
      name: "buch",
      options: [{ type: 1, name: subcommand, options }],
      ...extra,
    },
  };
}

test("Discord endpoint verifies signatures and answers Discord pings", async t => {
  const c = await setup();
  t.after(() => c.DB.sqlite.close());
  const ping = await c.interaction({ type: 1 });
  assert.equal(ping.status, 200, await ping.clone().text());
  assert.deepEqual(await ping.json(), { type: 1 });

  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ type: 1 });
  const wrongKey = generateKeyPairSync("ed25519");
  const invalid = new Request("https://worker.example/api/discord/interactions", {
    method: "POST",
    headers: {
      "X-Signature-Ed25519": sign(null, Buffer.from(timestamp + body), wrongKey.privateKey).toString("hex"),
      "X-Signature-Timestamp": timestamp,
    },
    body,
  });
  assert.equal((await handleDiscordBookInteraction(invalid, c.env, c.ctx)).status, 401);
});

test("Only the configured owner can create, edit, and list books", async t => {
  const c = await setup();
  t.after(() => c.DB.sqlite.close());

  const deniedPayload = payload("liste");
  deniedPayload.member.user.id = "123456789012345678";
  const denied = await c.interaction(deniedPayload);
  assert.equal(denied.status, 200);
  assert.match((await denied.json()).data.content, /nur für den Websiteinhaber/);

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  try {
    const newBookPayload=payload("buch", [
      { name: "titel", value: "Mein neues Buch" },
      { name: "status", value: "In Entwicklung" },
      { name: "beschreibung", value: "Ein spannendes neues Buchprojekt." },
    ]);
    newBookPayload.data.name="neues";
    const create = await c.interaction(newBookPayload);
    assert.equal(create.status, 200);
    assert.equal((await create.json()).type, 5);
    await Promise.all(c.pending);

    const book = c.DB.sqlite.prepare("SELECT id,title,status,description FROM book_settings").get();
    assert.match(book.id, /^[a-f0-9-]{36}$/);
    assert.equal(book.title, "Mein neues Buch");
    assert.equal(calls.length, 1);
    assert.match(calls[0].body.content, /wurde angelegt/);

    const update = await c.interaction(payload("bearbeiten", [
      { name: "buch", value: book.id },
      { name: "titel", value: "Mein überarbeitetes Buch" },
      { name: "status", value: "Vorschau" },
    ]));
    assert.equal(update.status, 200);
    await Promise.all(c.pending.slice(1));
    const changed = c.DB.sqlite.prepare("SELECT title,status,description FROM book_settings WHERE id=?").get(book.id);
    assert.equal(changed.title, "Mein überarbeitetes Buch");
    assert.equal(changed.status, "Vorschau");
    assert.equal(changed.description, "Ein spannendes neues Buchprojekt.");

    const listing = await c.interaction(payload("liste"));
    const content = (await listing.json()).data.content;
    assert.match(content, /Mein überarbeitetes Buch/);
    assert.match(content, /bethlehem/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cover attachment uploads validate Discord CDN source and image bytes", async t => {
  const c = await setup();
  t.after(() => c.DB.sqlite.close());
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0l0eQAAAAASUVORK5CYII=",
    "base64",
  );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).startsWith("https://cdn.discordapp.com/")) return new Response(png, { status: 200 });
    return new Response(null, { status: 204 });
  };
  try {
    const newBookPayload=payload("buch", [
      { name: "titel", value: "Buch mit Cover" },
      { name: "status", value: "Vorschau" },
      { name: "beschreibung", value: "Beschreibung zum Buch." },
      { name: "cover", value: "attachment-1" },
    ], {
      resolved: {
        attachments: {
          "attachment-1": {
            id: "attachment-1",
            url: "https://cdn.discordapp.com/attachments/1/2/cover.png",
            size: png.length,
          },
        },
      },
    });
    newBookPayload.data.name="neues";
    const result = await c.interaction(newBookPayload);
    assert.equal((await result.json()).type, 5);
    await Promise.all(c.pending);
    const book = c.DB.sqlite.prepare("SELECT mime,cover FROM book_settings").get();
    assert.equal(book.mime, "image/png");
    assert.deepEqual(Buffer.from(book.cover), png);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
