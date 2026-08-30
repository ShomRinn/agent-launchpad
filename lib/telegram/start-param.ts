/**
 * Decode a Telegram `startapp` payload into an in-app path.
 *
 * Character bots can't use `web_app` buttons — Telegram would sign the
 * resulting initData with the character's own bot token, and the API only
 * trusts the platform token. Their buttons are
 * `https://t.me/<platform_bot>?startapp=<base64url path>` instead, which opens
 * this app under the platform bot and delivers the destination as
 * `start_param`.
 *
 * Mirrors `encodeStartApp` / `decodeStartApp` in
 * `backend/src/utils/mini-app-link.ts`.
 */
export function decodeStartParam(param: string | null | undefined): string | null {
  if (!param || !/^[A-Za-z0-9_-]+$/.test(param)) return null;

  try {
    const base64 = param
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(param.length / 4) * 4, '=');
    const path = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));

    // Same-origin paths only. `//host` is protocol-relative — a browser reads
    // it as an absolute URL, so it's rejected alongside `https://host`.
    return path.startsWith('/') && !path.startsWith('//') ? path : null;
  } catch {
    return null;
  }
}

/**
 * Read the startapp payload from wherever Telegram put it.
 *
 * Verified against a real launch: Telegram delivers it BOTH as a
 * `tgWebAppStartParam` query parameter and as `start_param` inside
 * `tgWebAppData` in the hash. The SDK's own `initData.startParam()` signal is
 * not reliably populated, which is why this reads the raw sources too.
 */
export function readStartParamFromUrl(): string | null {
  if (typeof window === 'undefined') return null;

  try {
    const fromQuery = new URLSearchParams(window.location.search).get('tgWebAppStartParam');
    if (fromQuery) return fromQuery;

    const hash = new URLSearchParams(window.location.hash.slice(1));

    const fromHash = hash.get('tgWebAppStartParam');
    if (fromHash) return fromHash;

    const tgWebAppData = hash.get('tgWebAppData');
    if (tgWebAppData) {
      return new URLSearchParams(tgWebAppData).get('start_param');
    }
  } catch {
    /* ignore */
  }

  return null;
}
