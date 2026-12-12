import { books } from "./book-defaults.mjs";

const INTERACTIONS_PATH = "/api/discord/interactions";
const DISCORD_GUILD_ID = "1581006180967251990";
const BOOK_OWNER_ID = "1136331830421897326";
const MAX_COVER_SIZE = 900 * 1024;
const MAX_INTERACTION_SIZE = 128 * 1024;
const EPHEMERAL = 1 << 6;
const encoder = new TextEncoder();

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function fromHex(value, expectedBytes = 64) {
  if (typeof value !== "string" || value.length !== expectedBytes * 2 || !/^[a-f0-9]+$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g), byte => Number.parseInt(byte, 16));
}

export async function verifyDiscordInteractionSignature(request, body, publicKey) {
  const timestamp = request.headers.get("x-signature-timestamp") || "";
  const signature = fromHex(request.headers.get("x-signature-ed25519"));
  const keyBytes = fromHex(publicKey, 32);
  const seconds = Number(timestamp);
  if (!signature || !keyBytes || !/^\d{10,}$/.test(timestamp) ||
      !Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  try {
    const key = await crypto.subtle.importKey("raw", keyBytes, { name: "Ed25519" }, false, ["verify"]);
    const prefix = encoder.encode(timestamp);
    const signed = new Uint8Array(prefix.length + body.length);
    signed.set(prefix);
    signed.set(body, prefix.length);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, signature, signed);
  } catch (error) {
    console.error("Discord interaction signature verification failed.", { name: error?.name });
    return false;
  }
}

function option(options, name) {
  return options?.find(item => item.name === name);
}

function subcommand(interaction) {
  return interaction.data?.options?.find(item => item.type === 1);
}

function textResponse(content, ephemeral = true) {
  return response({ type: 4, data: { content, ...(ephemeral ? { flags: EPHEMERAL } : {}) } });
}

function imageMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
      bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

async function readCover(attachment) {
  if (!attachment || typeof attachment.url !== "string" || !Number.isSafeInteger(attachment.size) ||
      attachment.size < 1 || attachment.size > MAX_COVER_SIZE) {
    throw new Error("Bitte ein JPG-, PNG- oder WebP-Cover bis 900 KB anhängen.");
  }
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) {
    throw new Error("Das Cover muss als Discord-Dateianhang hochgeladen werden.");
  }
  const result = await fetch(url, { redirect: "error" });
  if (!result.ok || !result.body) throw new Error("Das Cover konnte von Discord nicht geladen werden.");
  const reader = result.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_COVER_SIZE) {
      await reader.cancel();
      throw new Error("Das Cover darf höchstens 900 KB groß sein.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const mime = imageMime(bytes);
  if (!mime) throw new Error("Bitte ein gültiges JPG-, PNG- oder WebP-Cover anhängen.");
  return { bytes, mime };
}

async function bookCatalog(db) {
  const rows = (await db.prepare(
    "SELECT id,title,subtitle,description,status,mime FROM book_settings ORDER BY created_at DESC,id",
  ).all()).results;
  const featured = books.map(book => {
    const row = rows.find(item => item.id === book.id);
    return {
      id: book.id,
      title: row?.title || book.title,
      status: row?.status ?? book.status,
      subtitle: row?.subtitle ?? book.subtitle,
      description: row?.description ?? book.description,
      hasCover: Boolean(row?.mime) || Boolean(book.cover),
    };
  });
  const additions = rows.filter(row => row.title).map(row => ({
    id: row.id,
    title: row.title,
    status: row.status,
    subtitle: row.subtitle || "",
    description: row.description,
    hasCover: Boolean(row.mime),
  }));
  return [...featured, ...additions];
}

function validateBookInput(input, creating) {
  const title = option(input, "titel")?.value;
  const status = option(input, "status")?.value;
  const subtitle = option(input, "untertitel")?.value;
  const description = option(input, "beschreibung")?.value;
  if (creating && (typeof title !== "string" || typeof status !== "string" || typeof description !== "string")) {
    throw new Error("Beim Erstellen sind Titel, Status und Beschreibung erforderlich.");
  }
  for (const [label, value, max] of [
    ["Titel", title, 160],
    ["Status", status, 80],
    ["Untertitel", subtitle, 240],
    ["Beschreibung", description, 1600],
  ]) {
    if (value !== undefined && (typeof value !== "string" || value.length > max || (label !== "Untertitel" && !value.trim()))) {
      throw new Error(`${label}: bitte ausfüllen und maximal ${max} Zeichen verwenden.`);
    }
  }
  return { title, status, subtitle, description };
}

function interactionOptions(interaction) {
  return subcommand(interaction)?.options || [];
}

async function saveBook(interaction, env, action) {
  const db = env.DB;
  if (!db) throw new Error("Die Buchdatenbank ist gerade nicht verfügbar.");
  const input = interactionOptions(interaction);
  const fields = validateBookInput(input, action === "neu");
  const attachmentId = option(input, "cover")?.value;
  const removeCover = option(input, "cover-entfernen")?.value === true;
  if (attachmentId && removeCover) throw new Error("Bitte entweder ein neues Cover anhängen oder das vorhandene entfernen.");

  let cover = null;
  if (attachmentId) {
    const attachment = interaction.data?.resolved?.attachments?.[attachmentId];
    cover = await readCover(attachment);
  }

  const now = Date.now();
  if (action === "neu") {
    const id = crypto.randomUUID();
    await db.prepare(
      "INSERT INTO book_settings (id,title,status,subtitle,description,mime,cover,created_at) VALUES (?,?,?,?,?,?,?,?)",
    ).bind(
      id, fields.title.trim(), fields.status.trim(), fields.subtitle?.trim() || "",
      fields.description.trim(), cover?.mime ?? null, cover?.bytes ?? null, now,
    ).run();
    return `Buch **${fields.title.trim()}** wurde angelegt. Kennung: \`${id}\`${cover ? " Cover wurde gespeichert." : ""}`;
  }

  const id = option(input, "buch")?.value;
  if (typeof id !== "string" || !/^[a-z0-9-]{1,36}$/.test(id)) throw new Error("Bitte wähle ein Buch aus der Vorschlagsliste.");
  const catalog = await bookCatalog(db);
  const current = catalog.find(book => book.id === id);
  if (!current) throw new Error("Dieses Buch wurde nicht gefunden.");

  if (fields.title !== undefined && !books.some(book => book.id === id)) {
    await db.prepare("UPDATE book_settings SET title=? WHERE id=? AND title IS NOT NULL")
      .bind(fields.title.trim(), id).run();
  } else if (fields.title !== undefined) {
    throw new Error("Der Titel der festen Website-Bücher kann hier nicht geändert werden.");
  }

  const updatedTitle = fields.title?.trim() || current.title;
  const status = fields.status ?? current.status;
  const subtitle = fields.subtitle ?? current.subtitle;
  const description = fields.description ?? current.description;
  const mime = cover?.mime ?? (removeCover ? null : undefined);
  const bytes = cover?.bytes ?? (removeCover ? null : undefined);
  if (mime !== undefined) {
    await db.prepare(
      "INSERT INTO book_settings (id,status,subtitle,description,mime,cover) VALUES (?,?,?,?,?,?) " +
      "ON CONFLICT(id) DO UPDATE SET status=excluded.status,subtitle=excluded.subtitle,description=excluded.description,mime=excluded.mime,cover=excluded.cover",
    ).bind(id, status, subtitle, description, mime, bytes).run();
  } else {
    await db.prepare(
      "INSERT INTO book_settings (id,status,subtitle,description) VALUES (?,?,?,?) " +
      "ON CONFLICT(id) DO UPDATE SET status=excluded.status,subtitle=excluded.subtitle,description=excluded.description",
    ).bind(id, status, subtitle, description).run();
  }
  return `Buch **${updatedTitle}** wurde aktualisiert.${cover ? " Cover wurde ersetzt." : removeCover ? " Cover wurde entfernt." : ""}`;
}

async function followUp(interaction, env, content) {
  const applicationId = env.DISCORD_CLIENT_ID;
  const token = interaction.token;
  const result = await fetch(`https://discord.com/api/v10/webhooks/${applicationId}/${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!result.ok) throw new Error(`Discord follow-up returned HTTP ${result.status}.`);
}

function commandDefinition() {
  const stringOption = (name, description, required = false, maxLength) => ({
    type: 3, name, description, required, ...(maxLength ? { max_length: maxLength } : {}),
  });
  const attachmentOption = {
    type: 11,
    name: "cover",
    description: "JPG-, PNG- oder WebP-Bild bis 900 KB",
    required: false,
  };
  const createOptions = [
    stringOption("titel", "Buchtitel", true, 160),
    stringOption("status", "Zum Beispiel In Entwicklung oder Vorschau", true, 80),
    stringOption("beschreibung", "Beschreibung auf der Website", true, 1600),
    stringOption("untertitel", "Untertitel", false, 240),
    attachmentOption,
  ];
  return [
    {
      type: 1,
      name: "neues",
      description: "Ein neues Buch hinzufügen",
      options: [{ type: 1, name: "buch", description: "Neues Buch hinzufügen", options: createOptions }],
    },
    {
      type: 1,
      name: "buch",
      description: "Bücher auf der Lennox-Publishing-Website verwalten",
      options: [
        {
          type: 1,
          name: "bearbeiten",
          description: "Ein vorhandenes Buch oder Cover bearbeiten",
          options: [
            { type: 3, name: "buch", description: "Buch auswählen", required: true, autocomplete: true },
            stringOption("titel", "Nur bei selbst hinzugefügten Büchern", false, 160),
            stringOption("status", "Neuer Status", false, 80),
            stringOption("beschreibung", "Neue Beschreibung", false, 1600),
            stringOption("untertitel", "Neuer Untertitel", false, 240),
            attachmentOption,
            { type: 5, name: "cover-entfernen", description: "Vorhandenes Cover entfernen", required: false },
          ],
        },
        { type: 1, name: "liste", description: "Bücher und ihre Kennungen anzeigen" },
      ],
    },
  ];
}

export async function registerDiscordBookCommand(token, applicationId) {
  if (!token || !applicationId) throw new Error("Discord Bot Token and Application ID are required.");
  const result = await fetch(
    `https://discord.com/api/v10/applications/${applicationId}/guilds/${DISCORD_GUILD_ID}/commands`,
    {
      method: "PUT",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commandDefinition()),
    },
  );
  if (!result.ok) {
    const detail = await result.text();
    throw new Error(`Discord command registration failed with HTTP ${result.status}: ${detail.slice(0, 1000)}`);
  }
}

export async function handleDiscordBookInteraction(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname !== INTERACTIONS_PATH) return null;
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  if (!env.DISCORD_APPLICATION_PUBLIC_KEY) return response({ error: "Interaction endpoint is not configured." }, 503);

  let body;
  try {
    if (Number(request.headers.get("content-length")) > MAX_INTERACTION_SIZE) return response({ error: "Payload too large." }, 413);
    body = new Uint8Array(await request.arrayBuffer());
    if (body.length > MAX_INTERACTION_SIZE) return response({ error: "Payload too large." }, 413);
    if (!await verifyDiscordInteractionSignature(request, body, env.DISCORD_APPLICATION_PUBLIC_KEY)) return response({ error: "Invalid signature." }, 401);
  } catch (error) {
    console.error("Discord interaction request could not be verified.", { name: error?.name });
    return response({ error: "Invalid interaction request." }, 400);
  }

  let interaction;
  try {
    interaction = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return response({ error: "Invalid JSON." }, 400);
  }
  if (interaction.type === 1) return response({ type: 1 });
  if (interaction.type !== 2 && interaction.type !== 4) return response({ error: "Unsupported interaction." }, 400);
  const userId = interaction.member?.user?.id ?? interaction.user?.id;
  if (interaction.guild_id !== DISCORD_GUILD_ID || userId !== BOOK_OWNER_ID) {
    if (interaction.type === 4) return response({ type: 8, data: { choices: [] } });
    return textResponse("Dieser Befehl ist nur für den Websiteinhaber freigeschaltet.");
  }
  if (!["buch", "neues"].includes(interaction.data?.name) || !env.DB) return textResponse("Der Buchbefehl ist gerade nicht verfügbar.");

  const command = subcommand(interaction);
  const action = interaction.data.name === "neues" && command?.name === "buch" ? "neu" : command?.name;
  if (interaction.type === 4) {
    if (command?.name !== "bearbeiten") return response({ type: 8, data: { choices: [] } });
    const focus = command.options?.find(item => item.focused)?.value?.toLocaleLowerCase("de") || "";
    const catalog = await bookCatalog(env.DB);
    const choices = catalog
      .filter(book => `${book.title} ${book.id}`.toLocaleLowerCase("de").includes(focus))
      .slice(0, 25)
      .map(book => ({ name: `${book.title} · ${book.id}`.slice(0, 100), value: book.id }));
    return response({ type: 8, data: { choices } });
  }

  if (action === "liste") {
    try {
      const catalog = await bookCatalog(env.DB);
      const content = catalog.map(book =>
        `• **${book.title}** — ${book.status}\n  Kennung: \`${book.id}\` · Cover: ${book.hasCover ? "vorhanden" : "fehlt"}`,
      ).join("\n");
      return textResponse(content || "Es sind noch keine Bücher vorhanden.");
    } catch (error) {
      console.error("Discord book list failed.", { name: error?.name });
      return textResponse("Die Bücherliste konnte gerade nicht geladen werden.");
    }
  }
  if (!["neu", "bearbeiten"].includes(action)) return textResponse("Unbekannter Buchbefehl.");

  ctx.waitUntil((async () => {
    let content;
    try {
      content = await saveBook(interaction, env, action);
    } catch (error) {
      console.error("Discord book update failed.", { name: error?.name, message: error?.message });
      content = error instanceof Error ? error.message : "Das Buch konnte nicht gespeichert werden.";
    }
    try {
      await followUp(interaction, env, content);
    } catch (error) {
      console.error("Discord book update response failed.", { name: error?.name });
    }
  })());
  return response({ type: 5, data: { flags: EPHEMERAL } });
}
