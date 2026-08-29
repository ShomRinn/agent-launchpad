/**
 * Outbound HTTP double.
 *
 * Every external provider the backend talks to — Telegram, OpenRouter, OpenAI,
 * Replicate, ElevenLabs, S3 presign — goes through the global `fetch`, so a
 * single stub covers all of them.
 *
 * Installed by tests/setup.ts. Any request that no test registered a handler
 * for throws, which turns an accidental live network call into a failed test
 * rather than a slow or flaky one.
 */

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Matcher = string | RegExp;
type Responder = (call: RecordedCall) => Response | Promise<Response>;

interface Route {
  matcher: Matcher;
  responder: Responder;
}

const routes: Route[] = [];
const calls: RecordedCall[] = [];

function matches(matcher: Matcher, url: string): boolean {
  return typeof matcher === 'string' ? url.includes(matcher) : matcher.test(url);
}

function headersToObject(init?: Parameters<typeof fetch>[1]): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = init?.headers;
  if (!raw) return out;
  if (raw instanceof Headers) {
    raw.forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
  } else if (Array.isArray(raw)) {
    for (const [key, value] of raw) out[String(key).toLowerCase()] = String(value);
  } else {
    for (const [key, value] of Object.entries(raw)) out[key.toLowerCase()] = String(value);
  }
  return out;
}

function parseBody(init?: Parameters<typeof fetch>[1]): unknown {
  const body = init?.body;
  if (body === undefined || body === null) return undefined;
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

export const httpFake = {
  /** All requests made since the last reset, oldest first. */
  calls,

  /** Register a responder for URLs matching `matcher`. Later wins on ties. */
  on(matcher: Matcher, responder: Responder): void {
    routes.unshift({ matcher, responder });
  },

  /** Shorthand for a JSON response. */
  onJson(matcher: Matcher, body: unknown, status = 200): void {
    this.on(
      matcher,
      () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        })
    );
  },

  /** Requests made to URLs matching `matcher`. */
  callsTo(matcher: Matcher): RecordedCall[] {
    return calls.filter((c) => matches(matcher, c.url));
  },

  reset(): void {
    routes.length = 0;
    calls.length = 0;
  },

  install(): void {
    type FetchInput = Parameters<typeof fetch>[0];
    type FetchInit = Parameters<typeof fetch>[1];

    globalThis.fetch = (async (input: FetchInput, init?: FetchInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      const call: RecordedCall = {
        url,
        method: (init?.method ?? 'GET').toUpperCase(),
        headers: headersToObject(init),
        body: parseBody(init),
      };
      calls.push(call);

      const route = routes.find((r) => matches(r.matcher, url));
      if (!route) {
        throw new Error(
          `Unstubbed outbound request: ${call.method} ${url}\n` +
            `Register it with httpFake.on(...) or httpFake.onJson(...) in the test.`
        );
      }

      return route.responder(call);
    }) as typeof fetch;
  },
};
