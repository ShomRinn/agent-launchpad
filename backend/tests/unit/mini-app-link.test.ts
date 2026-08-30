import { beforeEach, describe, expect, it } from 'vitest';
import { httpFake } from '../fakes/http.js';
import {
  decodeStartApp,
  encodeStartApp,
  miniAppButton,
  platformBotUsername,
  resetPlatformBotUsernameCache,
} from '../../src/utils/mini-app-link.js';

function stubGetMe(username: string | null = 'launchpad_bot'): void {
  httpFake.onJson(/\/bot.*\/getMe/, {
    ok: true,
    result: { id: 111111, is_bot: true, first_name: 'Launchpad', username },
  });
}

beforeEach(() => {
  resetPlatformBotUsernameCache();
});

describe('startapp payload', () => {
  it('round-trips an in-app path', () => {
    for (const path of ['/catalog/abc', '/catalog/abc?buy=energy', '/plus', '/my-characters']) {
      expect(decodeStartApp(encodeStartApp(path))).toBe(path);
    }
  });

  it.each([
    '/catalog/a',
    '/catalog/ab',
    '/catalog/abc',
    '/catalog/abcd',
    '/catalog/abcde',
    '/catalog/abcdef',
    '/catalog/abcdefg',
  ])('round-trips %s — covers every base64 padding remainder', (path) => {
    // The frontend mirrors this decoder in components/start-param-router.tsx
    // using atob(), which is stricter about padding than Buffer. Lengths
    // hitting each remainder mod 4 are the cases that break a hand-rolled pad.
    expect(decodeStartApp(encodeStartApp(path))).toBe(path);
  });

  it('round-trips a path with non-ASCII characters', () => {
    expect(decodeStartApp(encodeStartApp('/catalog/ünïcode?q=привет'))).toBe('/catalog/ünïcode?q=привет');
  });

  it('rejects a protocol-relative payload that would navigate off-app', () => {
    expect(decodeStartApp(encodeStartApp('//evil.example'))).toBeNull();
  });

  it('stays inside the character set Telegram accepts for startapp', () => {
    // Telegram: 1-512 chars of A-Z a-z 0-9 _ -
    const encoded = encodeStartApp('/catalog/clx0000000000000000000000?buy=energy');
    expect(encoded).toMatch(/^[A-Za-z0-9_-]{1,512}$/);
  });

  it('rejects payloads that are not an in-app path', () => {
    expect(decodeStartApp(encodeStartApp('https://evil.example/steal'))).toBeNull();
    expect(decodeStartApp(encodeStartApp('catalog/abc'))).toBeNull();
  });

  it('rejects payloads outside the startapp alphabet', () => {
    expect(decodeStartApp('not/base64url')).toBeNull();
    expect(decodeStartApp('has spaces')).toBeNull();
  });
});

describe('platformBotUsername', () => {
  it('resolves via getMe', async () => {
    stubGetMe('launchpad_bot');
    expect(await platformBotUsername()).toBe('launchpad_bot');
  });

  it('calls getMe once and caches the result', async () => {
    stubGetMe('launchpad_bot');

    await platformBotUsername();
    await platformBotUsername();
    await platformBotUsername();

    expect(httpFake.callsTo('getMe')).toHaveLength(1);
  });

  it('returns null and does not retry in a loop when getMe fails', async () => {
    httpFake.onJson(/\/bot.*\/getMe/, { ok: false, description: 'Unauthorized' }, 401);

    expect(await platformBotUsername()).toBeNull();
    expect(await platformBotUsername()).toBeNull();
    expect(httpFake.callsTo('getMe')).toHaveLength(1);
  });
});

describe('miniAppButton', () => {
  it('links through the platform bot, not the character bot', async () => {
    stubGetMe('launchpad_bot');

    const button = await miniAppButton('⚡ Buy Energy', '/catalog/abc?buy=energy');

    expect(button.text).toBe('⚡ Buy Energy');
    expect(button.url).toBe(`https://t.me/launchpad_bot?startapp=${encodeStartApp('/catalog/abc?buy=energy')}`);
    // A web_app button would make Telegram sign initData with the CHARACTER
    // bot's token, which the API must not accept as identity.
    expect(button.web_app).toBeUndefined();
  });

  it('round-trips the destination through the payload', async () => {
    stubGetMe();

    const button = await miniAppButton('Open', '/catalog/xyz?buy=energy');
    const param = new URL(button.url as string).searchParams.get('startapp') as string;

    expect(decodeStartApp(param)).toBe('/catalog/xyz?buy=energy');
  });

  it('keeps the button present if the username cannot be resolved', async () => {
    httpFake.onJson(/\/bot.*\/getMe/, { ok: false, description: 'Unauthorized' }, 401);

    const button = await miniAppButton('Open', '/catalog/abc');

    expect(button.url).toBeUndefined();
    expect(button.web_app?.url).toContain('/catalog/abc');
  });
});
