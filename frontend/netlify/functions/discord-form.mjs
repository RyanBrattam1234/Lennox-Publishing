import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const jsonResponse = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body),
});

function tokenMatches(received, expected) {
  if (!received || !expected) return false;
  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);
  return receivedBuffer.length === expectedBuffer.length
    && timingSafeEqual(receivedBuffer, expectedBuffer);
}

function submissionData(event) {
  if (!event.body) return null;
  const body = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  if (Buffer.byteLength(body, 'utf8') > 64 * 1024) return null;
  return JSON.parse(body);
}

function text(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function buildDiscordPayload(submission) {
  const formName = text(submission.form_name || submission.form_id || 'Netlify Form').slice(0, 256);
  const fields = [{ name: 'Formular', value: formName, inline: true }];
  const ip = [submission.ip, submission.client_ip, submission.ip_address]
    .find(value => typeof value === 'string' && isIP(value));

  if (ip) fields.push({ name: 'IP-Adresse', value: ip, inline: true });

  const data = submission.data && typeof submission.data === 'object' && !Array.isArray(submission.data)
    ? Object.entries(submission.data)
    : [];
  let remaining = 5_300 - fields.reduce((total, field) => total + field.name.length + field.value.length, 0);
  let omitted = 0;

  for (const [index, [key, rawValue]] of data.entries()) {
    const name = key.slice(0, 200) || 'Feld';
    const available = Math.min(1_000, remaining - name.length);
    if (available < 1) {
      omitted = data.length - index;
      break;
    }

    const value = text(rawValue).slice(0, available) || '—';
    fields.push({ name, value, inline: false });
    remaining -= name.length + value.length;
  }

  if (omitted > 0) {
    const name = 'Weitere Felder';
    const value = `${omitted} Feld(er) wegen der Discord-Limitierung ausgelassen.`;
    if (name.length + value.length <= remaining) fields.push({ name, value, inline: false });
  }

  const timestamp = Date.parse(submission.created_at || '');
  const embed = {
    title: 'Neue Formular-Einsendung',
    color: 0xD4AF72,
    fields: fields.slice(0, 25),
    footer: { text: `Netlify Forms${submission.submission_id ? ` · ${text(submission.submission_id).slice(0, 100)}` : ''}` },
  };
  if (Number.isFinite(timestamp)) embed.timestamp = new Date(timestamp).toISOString();

  return { allowed_mentions: { parse: [] }, embeds: [embed] };
}

export const handler = async event => {
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

  const expectedToken = process.env.NETLIFY_FORMS_WEBHOOK_TOKEN;
  if (!tokenMatches(event.queryStringParameters?.token, expectedToken)) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  const discordWebhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!discordWebhookUrl) {
    console.error('DISCORD_WEBHOOK_URL is not configured.');
    return jsonResponse(503, { error: 'Notification service is not configured' });
  }

  let submission;
  try {
    submission = submissionData(event);
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON payload' });
  }
  if (!submission || typeof submission !== 'object' || Array.isArray(submission)) {
    return jsonResponse(400, { error: 'Invalid form submission payload' });
  }

  const response = await fetch(discordWebhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildDiscordPayload(submission)),
  });
  if (!response.ok) {
    console.error(`Discord webhook returned HTTP ${response.status}.`);
    return jsonResponse(502, { error: 'Discord notification failed' });
  }

  return jsonResponse(200, { ok: true });
};
