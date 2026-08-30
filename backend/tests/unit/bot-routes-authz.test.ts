import { describe, expect, it } from 'vitest';
import botsRouter from '../../src/routes/v1/bots.routes.js';

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ name: string }>;
  };
}

function routeGuards(): Map<string, string[]> {
  const map = new Map<string, string[]>();

  for (const layer of (botsRouter as unknown as { stack: RouteLayer[] }).stack) {
    if (!layer.route) continue;
    const method = Object.keys(layer.route.methods)[0]?.toUpperCase() ?? 'GET';
    map.set(`${method} ${layer.route.path}`, layer.route.stack.map((h) => h.name));
  }

  return map;
}

/**
 * The middleware being correct is not the same as it being mounted. This
 * asserts the wiring, which is what actually failed: every one of these routes
 * read the character id from the URL and acted on it with no ownership check.
 */
describe('bot route authorization wiring', () => {
  const guards = routeGuards();

  const characterScoped = [
    'POST /characters/:id/bot/register',
    'DELETE /characters/:id/bot',
    'GET /characters/:id/bot/status',
    'PUT /characters/:id/bot/token',
    'POST /characters/:id/bot/verify',
    'POST /characters/:id/bot/start',
    'POST /characters/:id/bot/stop',
    'POST /characters/:id/bot/restart',
  ];

  it.each(characterScoped)('%s requires authentication and ownership', (route) => {
    const stack = guards.get(route);

    expect(stack, `route not found: ${route}`).toBeDefined();
    expect(stack).toContain('authenticateJwt');
    expect(stack).toContain('requireCharacterOwner');
  });

  it.each(['GET /bots/runner/stats', 'GET /bots/fleet'])(
    '%s is admin-only — it reports on every bot on the node',
    (route) => {
      const stack = guards.get(route);

      expect(stack, `route not found: ${route}`).toBeDefined();
      expect(stack).toContain('authenticateJwt');
      expect(stack).toContain('requireAdmin');
    }
  );

  it('leaves the Telegram webhook unauthenticated — its secret header is the auth', () => {
    const stack = guards.get('POST /bots/webhook/:characterId');

    expect(stack).toBeDefined();
    expect(stack).not.toContain('authenticateJwt');
    expect(stack).not.toContain('requireCharacterOwner');
  });

  it('covers every character-scoped route the router declares', () => {
    const declared = [...guards.keys()].filter((r) => r.includes('/characters/:id/'));

    expect(new Set(declared)).toEqual(new Set(characterScoped));
  });
});
