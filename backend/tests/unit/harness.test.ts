import { describe, expect, it } from 'vitest';
import { httpFake } from '../fakes/http.js';

describe('test harness', () => {
  it('loads the real env schema without exiting the worker', async () => {
    const { env } = await import('../../src/config/index.js');

    expect(env.NODE_ENV).toBe('test');
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it('imports the redis module without opening a socket', async () => {
    const { redis } = await import('../../src/utils/redis.js');

    await redis.set('harness:key', 'value');
    expect(await redis.get('harness:key')).toBe('value');
    expect(await redis.ping()).toBe('PONG');
  });

  it('honours redis ttls', async () => {
    const { redis } = await import('../../src/utils/redis.js');

    await redis.setex('harness:ttl', 60, 'value');
    expect(await redis.ttl('harness:ttl')).toBeGreaterThan(0);
    expect(await redis.ttl('harness:missing')).toBe(-2);
  });

  it('fails loudly on an outbound request no test stubbed', async () => {
    await expect(fetch('https://api.telegram.org/botX/getMe')).rejects.toThrow(/Unstubbed outbound request/);
  });

  it('records stubbed outbound requests', async () => {
    httpFake.onJson('api.telegram.org', { ok: true, result: { username: 'test_bot' } });

    const response = await fetch('https://api.telegram.org/botX/getMe', {
      method: 'POST',
      body: JSON.stringify({ hello: 'world' }),
    });

    expect(await response.json()).toMatchObject({ ok: true });
    expect(httpFake.callsTo('getMe')).toHaveLength(1);
    expect(httpFake.callsTo('getMe')[0]?.body).toEqual({ hello: 'world' });
  });
});
