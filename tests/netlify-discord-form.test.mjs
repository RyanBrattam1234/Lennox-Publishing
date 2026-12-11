import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildDiscordPayload, handler } from '../frontend/netlify/functions/discord-form.mjs';

test('exposes the contact form in a shape Netlify Forms can detect', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  assert.match(html, /<form[^>]+name="kontakt"[^>]+method="POST"[^>]+data-netlify="true"/);
  assert.match(html, /name="form-name" value="kontakt"/);
  assert.match(html, /netlify-honeypot="bot-field"/);
  assert.match(html, /action="\/kontakt-danke\.html"/);
});

test('formats a Netlify submission as a clean embed and suppresses mentions', () => {
  const payload = buildDiscordPayload({
    form_name: 'Kontakt',
    submission_id: 'submission-123',
    created_at: '2026-12-11T12:00:00.000Z',
    ip: '203.0.113.42',
    data: { name: 'Ada', message: '@everyone Hallo' },
  });

  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.embeds[0].fields[0].value, 'Kontakt');
  assert.equal(payload.embeds[0].fields[1].value, '203.0.113.42');
  assert.equal(payload.embeds[0].fields[3].value, '@everyone Hallo');
  assert.equal(payload.embeds[0].timestamp, '2026-12-11T12:00:00.000Z');
  assert.match(payload.embeds[0].footer.text, /submission-123/);
});

test('does not trust malformed IP addresses or exceed Discord embed field limits', () => {
  const data = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`field-${index}`, 'x'.repeat(1_200)]));
  const payload = buildDiscordPayload({ form_name: 'Kontakt', ip: 'not-an-ip', data });
  const embed = payload.embeds[0];

  assert.equal(embed.fields.some(field => field.name === 'IP-Adresse'), false);
  assert.ok(embed.fields.length <= 25);
  assert.ok(embed.fields.every(field => field.name.length <= 256 && field.value.length <= 1_024));
  assert.ok(embed.fields.reduce((total, field) => total + field.name.length + field.value.length, 0) <= 6_000);
});

test('requires a valid webhook token before processing submissions', async () => {
  const originalToken = process.env.NETLIFY_FORMS_WEBHOOK_TOKEN;
  process.env.NETLIFY_FORMS_WEBHOOK_TOKEN = 'expected-token';
  try {
    const response = await handler({
      httpMethod: 'POST',
      queryStringParameters: { token: 'wrong-token' },
      body: JSON.stringify({ form_name: 'Kontakt', data: { name: 'Ada' } }),
    });
    assert.equal(response.statusCode, 401);
  } finally {
    if (originalToken === undefined) delete process.env.NETLIFY_FORMS_WEBHOOK_TOKEN;
    else process.env.NETLIFY_FORMS_WEBHOOK_TOKEN = originalToken;
  }
});

test('forwards a valid submission to the configured Discord webhook', async () => {
  const originalToken = process.env.NETLIFY_FORMS_WEBHOOK_TOKEN;
  const originalWebhook = process.env.DISCORD_WEBHOOK_URL;
  const originalFetch = globalThis.fetch;
  process.env.NETLIFY_FORMS_WEBHOOK_TOKEN = 'expected-token';
  process.env.DISCORD_WEBHOOK_URL = 'https://discord.example/webhook';
  globalThis.fetch = async (url, options) => {
    assert.equal(url, process.env.DISCORD_WEBHOOK_URL);
    assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).embeds[0].fields[1].value, 'Ada');
    return new Response(null, { status: 204 });
  };

  try {
    const response = await handler({
      httpMethod: 'POST',
      queryStringParameters: { token: 'expected-token' },
      body: JSON.stringify({ form_name: 'Kontakt', data: { name: 'Ada' } }),
    });
    assert.equal(response.statusCode, 200);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.NETLIFY_FORMS_WEBHOOK_TOKEN;
    else process.env.NETLIFY_FORMS_WEBHOOK_TOKEN = originalToken;
    if (originalWebhook === undefined) delete process.env.DISCORD_WEBHOOK_URL;
    else process.env.DISCORD_WEBHOOK_URL = originalWebhook;
  }
});
