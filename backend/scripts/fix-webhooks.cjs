const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function deriveKey() {
  const secret = process.env.BOT_ENCRYPTION_KEY || process.env.JWT_SECRET;
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'bot-token-encryption', 'aes-256-gcm-key', 32));
}

function decrypt(encoded) {
  const key = deriveKey();
  const packed = Buffer.from(encoded, 'base64');
  const iv = packed.subarray(0, IV_LENGTH);
  const tag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ct = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const d = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
}

function webhookSecret(id) {
  return crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update('webhook:' + id)
    .digest('hex')
    .slice(0, 64);
}

(async () => {
  const base = (process.env.WEBHOOK_BASE_URL || process.env.TELEGRAM_MINI_APP_URL || '').replace(/\/$/, '');
  if (!base) { console.error('no base URL'); process.exit(1); }
  const cs = await prisma.character.findMany({
    where: { botToken: { not: null }, status: { not: 'DELETED' } },
    select: { id: true, name: true, botUsername: true, botToken: true, status: true },
  });
  console.log('base:', base);
  console.log('found:', cs.length);
  for (const c of cs) {
    const token = decrypt(c.botToken);
    const url = `${base}/api/v1/bots/webhook/${c.id}`;
    const r = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        secret_token: webhookSecret(c.id),
        allowed_updates: ['message', 'callback_query', 'pre_checkout_query'],
      }),
    }).then((r) => r.json());
    console.log(`${c.botUsername} [${c.status}] -> ${url}  -> ${JSON.stringify(r)}`);
    const info = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`).then((r) => r.json());
    console.log(`  current: ${JSON.stringify(info.result)}`);
  }
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
