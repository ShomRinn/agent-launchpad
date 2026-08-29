'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTelegram } from '@/lib/telegram';

/**
 * Routes a Telegram `startapp` payload to the page it points at.
 *
 * Character bots can't use `web_app` buttons — Telegram would sign the
 * resulting initData with the character's own bot token, and the API only
 * trusts the platform token. Their buttons are `https://t.me/<platform_bot>
 * ?startapp=<base64url path>` instead, which opens this app under the platform
 * bot and delivers the destination as `start_param`.
 *
 * Mirrors `backend/src/utils/mini-app-link.ts`.
 */
function decodeStartParam(param: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(param)) return null;

  try {
    const base64 = param.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(param.length / 4) * 4, '=');
    const path = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    // Same-origin paths only — never let a payload navigate off the app.
    return path.startsWith('/') && !path.startsWith('//') ? path : null;
  } catch {
    return null;
  }
}

export function StartParamRouter() {
  const { isReady, initDataUnsafe } = useTelegram();
  const router = useRouter();
  const pathname = usePathname();
  const handled = useRef(false);

  useEffect(() => {
    if (!isReady || handled.current) return;

    const startParam = initDataUnsafe?.startParam;
    if (typeof startParam !== 'string' || !startParam) return;

    handled.current = true;

    const target = decodeStartParam(startParam);
    if (!target || target === pathname) return;

    router.replace(target);
  }, [isReady, initDataUnsafe, pathname, router]);

  return null;
}
