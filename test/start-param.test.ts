import { describe, expect, it } from 'vitest';
import { decodeStartParam, readStartParamFromUrl } from '@/lib/telegram/start-param';

/** Mirrors encodeStartApp in backend/src/utils/mini-app-link.ts. */
const encode = (path: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(path)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function setUrl(search: string, hash = ''): void {
  window.history.replaceState({}, '', `/${search}${hash}`);
}

/**
 * Regression lock for the startapp bridge.
 *
 * A character bot's button opens t.me/<platform_bot>?startapp=<base64url path>.
 * If this decoding breaks, every in-chat "Buy Energy" / "Open Profile" button
 * silently dumps the user on the catalog — which is exactly what shipped until
 * it was caught in a real Telegram client.
 */
describe('decodeStartParam', () => {
  it.each([
    '/profile',
    '/catalog/abc123',
    '/catalog/abc123?buy=energy',
    '/my-characters',
    '/catalog/a',
    '/catalog/ab',
    '/catalog/abc',
    '/catalog/abcd',
    '/catalog/abcde',
  ])('round-trips %s', (path) => {
    expect(decodeStartParam(encode(path))).toBe(path);
  });

  it('round-trips non-ASCII', () => {
    const path = '/catalog/ünïcode?q=привет';
    expect(decodeStartParam(encode(path))).toBe(path);
  });

  it.each([
    ['an absolute URL', 'https://evil.example/steal'],
    ['a protocol-relative URL', '//evil.example'],
    ['a relative path', 'catalog/abc'],
  ])('refuses %s', (_label, payload) => {
    expect(decodeStartParam(encode(payload))).toBeNull();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['non-base64url', 'has/slashes'],
    ['spaces', 'has spaces'],
  ])('returns null for %s without throwing', (_label, payload) => {
    expect(() => decodeStartParam(payload)).not.toThrow();
    expect(decodeStartParam(payload)).toBeNull();
  });
});

describe('readStartParamFromUrl', () => {
  it('reads the tgWebAppStartParam query parameter', () => {
    setUrl(`?tgWebAppStartParam=${encode('/profile')}`);
    expect(decodeStartParam(readStartParamFromUrl())).toBe('/profile');
  });

  it('reads start_param out of tgWebAppData in the hash', () => {
    // Telegram delivers the payload in BOTH places; this is the hash form.
    const initData = new URLSearchParams({ start_param: encode('/earnings'), auth_date: '1' });
    setUrl('', `#tgWebAppData=${encodeURIComponent(initData.toString())}`);
    expect(decodeStartParam(readStartParamFromUrl())).toBe('/earnings');
  });

  it('prefers the query parameter when both are present', () => {
    const initData = new URLSearchParams({ start_param: encode('/earnings') });
    setUrl(`?tgWebAppStartParam=${encode('/profile')}`, `#tgWebAppData=${encodeURIComponent(initData.toString())}`);
    expect(decodeStartParam(readStartParamFromUrl())).toBe('/profile');
  });

  it('returns null on a normal launch with no payload', () => {
    setUrl('');
    expect(readStartParamFromUrl()).toBeNull();
  });
});
