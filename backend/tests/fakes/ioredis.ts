/**
 * In-memory stand-in for ioredis.
 *
 * `src/utils/redis.ts` constructs a client at module scope, so importing any
 * service under test would otherwise open a real socket and hang the run.
 * `vitest.config.ts` aliases the `ioredis` package to this file.
 *
 * Only the commands the backend actually issues are implemented. Anything else
 * throws, so a missing command surfaces as a loud failure instead of a silent
 * `undefined`.
 */

type Entry = { value: unknown; expiresAt: number | null };

const NO_EXPIRY = null;

export class RedisFake {
  status = 'ready';
  private store = new Map<string, Entry>();
  private listeners = new Map<string, Array<(...args: unknown[]) => void>>();

  constructor(_url?: string, _options?: unknown) {
    // Signature parity with `new Redis(env.REDIS_URL, {...})`; nothing to do.
  }

  // -- test-only helpers ---------------------------------------------------

  /** Wipe all keys. Called from tests/setup.ts between tests. */
  flushAllSync(): void {
    this.store.clear();
  }

  /** Current key count, for assertions about cache writes. */
  sizeSync(): number {
    return this.store.size;
  }

  // -- internals -----------------------------------------------------------

  private live(key: string): Entry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  private setEntry(key: string, value: unknown, ttlSeconds?: number): void {
    this.store.set(key, {
      value,
      expiresAt: ttlSeconds === undefined ? NO_EXPIRY : Date.now() + ttlSeconds * 1000,
    });
  }

  private asSet(key: string): Set<string> {
    const entry = this.live(key);
    if (entry) return entry.value as Set<string>;
    const created = new Set<string>();
    this.setEntry(key, created);
    return created;
  }

  private asList(key: string): string[] {
    const entry = this.live(key);
    if (entry) return entry.value as string[];
    const created: string[] = [];
    this.setEntry(key, created);
    return created;
  }

  // -- strings -------------------------------------------------------------

  async get(key: string): Promise<string | null> {
    const entry = this.live(key);
    return entry ? (entry.value as string) : null;
  }

  async set(key: string, value: string, ...args: unknown[]): Promise<'OK' | null> {
    const flags = args.map((a) => String(a).toUpperCase());
    if (flags.includes('NX') && this.live(key)) return null;
    if (flags.includes('XX') && !this.live(key)) return null;

    const exIndex = flags.indexOf('EX');
    const ttl = exIndex >= 0 ? Number(args[exIndex + 1]) : undefined;
    this.setEntry(key, value, ttl);
    return 'OK';
  }

  async setex(key: string, ttlSeconds: number, value: string): Promise<'OK'> {
    this.setEntry(key, value, ttlSeconds);
    return 'OK';
  }

  async incr(key: string): Promise<number> {
    const next = Number((await this.get(key)) ?? 0) + 1;
    const entry = this.store.get(key);
    this.store.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? NO_EXPIRY });
    return next;
  }

  async exists(...keys: string[]): Promise<number> {
    return keys.filter((k) => this.live(k)).length;
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys.flat()) {
      if (this.store.delete(key)) removed += 1;
    }
    return removed;
  }

  async keys(pattern: string): Promise<string[]> {
    const rx = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    return [...this.store.keys()].filter((k) => this.live(k) && rx.test(k));
  }

  // -- expiry --------------------------------------------------------------

  async expire(key: string, ttlSeconds: number): Promise<number> {
    const entry = this.live(key);
    if (!entry) return 0;
    entry.expiresAt = Date.now() + ttlSeconds * 1000;
    return 1;
  }

  async ttl(key: string): Promise<number> {
    const entry = this.live(key);
    if (!entry) return -2;
    if (entry.expiresAt === null) return -1;
    return Math.ceil((entry.expiresAt - Date.now()) / 1000);
  }

  // -- sets ----------------------------------------------------------------

  async sadd(key: string, ...members: string[]): Promise<number> {
    const set = this.asSet(key);
    const before = set.size;
    for (const m of members.flat()) set.add(String(m));
    return set.size - before;
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    const set = this.asSet(key);
    let removed = 0;
    for (const m of members.flat()) {
      if (set.delete(String(m))) removed += 1;
    }
    return removed;
  }

  async smembers(key: string): Promise<string[]> {
    return [...this.asSet(key)];
  }

  async scard(key: string): Promise<number> {
    return this.asSet(key).size;
  }

  /** HyperLogLog approximated by an exact set — fine at test cardinalities. */
  async pfadd(key: string, ...members: string[]): Promise<number> {
    return this.sadd(key, ...members);
  }

  async pfcount(...keys: string[]): Promise<number> {
    const union = new Set<string>();
    for (const key of keys.flat()) {
      for (const m of this.asSet(key)) union.add(m);
    }
    return union.size;
  }

  // -- lists ---------------------------------------------------------------

  async rpush(key: string, ...values: string[]): Promise<number> {
    const list = this.asList(key);
    list.push(...values.flat().map(String));
    return list.length;
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const list = this.asList(key);
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    return list.slice(start < 0 ? Math.max(0, list.length + start) : start, end);
  }

  async ltrim(key: string, start: number, stop: number): Promise<'OK'> {
    const list = this.asList(key);
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    this.setEntry(key, list.slice(start < 0 ? Math.max(0, list.length + start) : start, end));
    return 'OK';
  }

  async lindex(key: string, index: number): Promise<string | null> {
    const list = this.asList(key);
    return list.at(index) ?? null;
  }

  // -- scripting -----------------------------------------------------------

  /**
   * Lua is not evaluated. Tests that exercise a script must stub this method
   * explicitly; leaving it unimplemented would make a rate-limit check silently
   * pass.
   */
  async eval(..._args: unknown[]): Promise<never> {
    throw new Error('RedisFake.eval: stub this call in the test that needs it');
  }

  async call(..._args: unknown[]): Promise<never> {
    throw new Error('RedisFake.call: stub this call in the test that needs it');
  }

  // -- pipelines -----------------------------------------------------------

  pipeline(): {
    exec: () => Promise<Array<[Error | null, unknown]>>;
    [command: string]: unknown;
  } {
    const queued: Array<() => Promise<unknown>> = [];
    const self = this;

    const chain = new Proxy(
      {
        exec: async (): Promise<Array<[Error | null, unknown]>> => {
          const results: Array<[Error | null, unknown]> = [];
          for (const run of queued) {
            try {
              results.push([null, await run()]);
            } catch (error) {
              results.push([error as Error, null]);
            }
          }
          return results;
        },
      },
      {
        get(target: Record<string, unknown>, prop: string) {
          if (prop in target) return target[prop];
          return (...args: unknown[]) => {
            const method = (self as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[prop];
            if (typeof method !== 'function') {
              throw new Error(`RedisFake.pipeline: unimplemented command "${prop}"`);
            }
            queued.push(() => method.apply(self, args));
            return chain;
          };
        },
      }
    );

    return chain as ReturnType<RedisFake['pipeline']>;
  }

  // -- connection ----------------------------------------------------------

  async ping(): Promise<'PONG'> {
    return 'PONG';
  }

  async info(): Promise<string> {
    return 'redis_version:7.0.0-fake\r\nused_memory:0\r\n';
  }

  async quit(): Promise<'OK'> {
    this.status = 'end';
    return 'OK';
  }

  disconnect(): void {
    this.status = 'end';
  }

  on(event: string, handler: (...args: unknown[]) => void): this {
    const existing = this.listeners.get(event) ?? [];
    existing.push(handler);
    this.listeners.set(event, existing);
    return this;
  }

  once(event: string, handler: (...args: unknown[]) => void): this {
    // The fake is "ready" from construction, so a `ready` waiter must not block.
    if (event === 'ready') {
      queueMicrotask(() => handler());
      return this;
    }
    return this.on(event, handler);
  }
}

/** The single instance `src/utils/redis.ts` ends up holding. */
export const redisFakeInstances: RedisFake[] = [];

const RedisConstructor = new Proxy(RedisFake, {
  construct(target, args: [string?, unknown?]) {
    const instance = new target(...args);
    redisFakeInstances.push(instance);
    return instance;
  },
});

export default RedisConstructor;
