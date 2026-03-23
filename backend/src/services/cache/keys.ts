/**
 * Redis Cache Key Definitions
 *
 * Naming convention: {domain}:{entity}:{identifier}:{attribute?}
 * Example: user:123:energy, character:abc:details
 */

export const CacheKeys = {
  // Session keys
  session: (userId: string) => `session:${userId}`,
  sessionByToken: (token: string) => `session:token:${token}`,

  // User keys
  user: (userId: string) => `user:${userId}`,
  userByTelegramId: (telegramId: bigint | string) => `user:tg:${telegramId}`,
  userEnergy: (userId: string) => `user:${userId}:energy`,
  userEnergyForCharacter: (userId: string, characterId: string) =>
    `user:${userId}:energy:${characterId}`,

  // Character keys
  character: (characterId: string) => `character:${characterId}`,
  characterList: (page: number, filters: string) => `characters:list:${filters}:p${page}`,
  charactersByCreator: (creatorId: string) => `characters:creator:${creatorId}`,
  characterStats: (characterId: string) => `character:${characterId}:stats`,
  trendingCharacters: () => 'characters:trending',
  featuredCharacters: () => 'characters:featured',

  // Bot instance keys
  botInstance: (characterId: string) => `bot:${characterId}:instance`,
  botStatus: (characterId: string) => `bot:${characterId}:status`,
  botHeartbeat: (characterId: string) => `bot:${characterId}:heartbeat`,
  activeBots: () => 'bots:active',

  // Rate limiting keys
  rateLimit: (identifier: string, endpoint: string) => `ratelimit:${endpoint}:${identifier}`,
  rateLimitGlobal: (identifier: string) => `ratelimit:global:${identifier}`,
  loginAttempts: (telegramId: string) => `ratelimit:login:${telegramId}`,

  // Analytics keys
  analyticsDaily: (characterId: string, date: string) => `analytics:${characterId}:${date}`,
  analyticsRealtime: (characterId: string) => `analytics:${characterId}:realtime`,

  // Pub/Sub channels
  channels: {
    botStatus: 'channel:bot:status',
    userNotifications: (userId: string) => `channel:user:${userId}:notifications`,
    systemEvents: 'channel:system:events',
  },

  // Lock keys (for distributed operations)
  lock: (resource: string) => `lock:${resource}`,

  // Misc
  systemConfig: (key: string) => `config:${key}`,
} as const;

// Cache TTL values in seconds
export const CacheTTL = {
  // Short-lived (for frequently changing data)
  VERY_SHORT: 30, // 30 seconds
  SHORT: 60, // 1 minute
  MEDIUM_SHORT: 300, // 5 minutes

  // Medium (for semi-static data)
  MEDIUM: 900, // 15 minutes
  MEDIUM_LONG: 1800, // 30 minutes

  // Long-lived (for rarely changing data)
  LONG: 3600, // 1 hour
  VERY_LONG: 86400, // 24 hours

  // Session specific
  SESSION: 604800, // 7 days
  SESSION_REFRESH: 86400, // 1 day

  // Energy specific
  ENERGY_BALANCE: 60, // 1 minute (frequently updated)
  ENERGY_RESET: 300, // 5 minutes

  // Character specific
  CHARACTER_DETAILS: 300, // 5 minutes
  CHARACTER_LIST: 120, // 2 minutes
  CHARACTER_STATS: 60, // 1 minute (real-time feel)
  TRENDING: 600, // 10 minutes

  // Bot specific
  BOT_STATUS: 30, // 30 seconds
  BOT_HEARTBEAT: 60, // 1 minute

  // Rate limiting
  RATE_LIMIT_WINDOW: 60, // 1 minute default window
} as const;
