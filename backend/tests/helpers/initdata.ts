import crypto from 'crypto';

export interface InitDataFields {
  user?: Record<string, unknown>;
  auth_date?: number;
  query_id?: string;
  start_param?: string;
  chat_instance?: string;
  [key: string]: unknown;
}

/**
 * Build a correctly-signed Telegram initData string for a given bot token.
 *
 * Mirrors https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app:
 *   secret = HMAC_SHA256(key="WebAppData", data=botToken)
 *   hash   = HMAC_SHA256(key=secret, data=sorted "k=v" lines joined by "\n")
 *
 * Deliberately reimplemented here rather than reused from `src/` so a bug in
 * the production signer cannot make its own test pass.
 */
export function signInitData(botToken: string, fields: InitDataFields = {}): string {
  const payload: Record<string, string> = {
    auth_date: String(fields.auth_date ?? Math.floor(Date.now() / 1000)),
  };

  for (const [key, value] of Object.entries(fields)) {
    if (key === 'auth_date' || value === undefined) continue;
    payload[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }

  if (!payload.user) {
    payload.user = JSON.stringify({ id: 424242, first_name: 'Test', username: 'tester' });
  }

  const dataCheckString = Object.keys(payload)
    .sort()
    .map((key) => `${key}=${payload[key]}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const params = new URLSearchParams(payload);
  params.set('hash', hash);
  return params.toString();
}

/** Flip one hex character of the hash so the signature no longer matches. */
export function tamperHash(initData: string): string {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') ?? '';
  const first = hash.slice(0, 1);
  params.set('hash', (first === '0' ? '1' : '0') + hash.slice(1));
  return params.toString();
}
