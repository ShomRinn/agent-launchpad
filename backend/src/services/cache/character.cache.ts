import { redis } from '../../utils/redis.js';
import { CacheKeys, CacheTTL } from './keys.js';
import { createChildLogger } from '../../utils/logger.js';
import type { CharacterStatus, AccessLevel, Genre } from '@prisma/client';

const logger = createChildLogger('character-cache');

// Cached character data (subset of full Character model)
export interface CachedCharacter {
  id: string;
  name: string;
  tagline: string;
  description: string | null;
  avatarUrl: string | null;
  thumbnailUrl: string | null;
  gradientIndex: number;
  creatorId: string;
  creatorUsername?: string;
  botUsername: string | null;
  genres: Genre[];
  languages: string[];
  isAgeRestricted: boolean;
  hasVoice: boolean;
  hasPhoto: boolean;
  accessLevel: AccessLevel;
  status: CharacterStatus;
  totalMessages: number;
  totalUsers: number;
  totalFavorites: number;
  avgRating: number;
  reviewCount: number;
  publishedAt: string | null;
}

export interface CharacterListFilters {
  genres?: Genre[];
  accessLevel?: AccessLevel;
  hasVoice?: boolean;
  hasPhoto?: boolean;
  isAgeRestricted?: boolean;
  search?: string;
  sortBy?: 'popular' | 'rating' | 'newest' | 'messages';
}

export interface CachedCharacterList {
  characters: CachedCharacter[];
  total: number;
  page: number;
  limit: number;
  cachedAt: number;
}

class CharacterCacheService {
  /**
   * Get a single character from cache
   */
  async getCharacter(characterId: string): Promise<CachedCharacter | null> {
    const key = CacheKeys.character(characterId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedCharacter;
    } catch (error) {
      logger.error({ error, characterId }, 'Failed to parse cached character');
      await redis.del(key);
      return null;
    }
  }

  /**
   * Cache a character
   */
  async setCharacter(character: CachedCharacter): Promise<void> {
    const key = CacheKeys.character(character.id);
    await redis.setex(key, CacheTTL.CHARACTER_DETAILS, JSON.stringify(character));
  }

  /**
   * Invalidate character cache
   */
  async invalidateCharacter(characterId: string): Promise<void> {
    const key = CacheKeys.character(characterId);
    await redis.del(key);
    logger.debug({ characterId }, 'Character cache invalidated');
  }

  /**
   * Get cached character list
   */
  async getCharacterList(
    page: number,
    filters: CharacterListFilters
  ): Promise<CachedCharacterList | null> {
    const filterHash = this.hashFilters(filters);
    const key = CacheKeys.characterList(page, filterHash);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      const list = JSON.parse(data) as CachedCharacterList;

      // Check if cache is stale (optional staleness check)
      const age = Date.now() - list.cachedAt;
      if (age > CacheTTL.CHARACTER_LIST * 1000) {
        return null;
      }

      return list;
    } catch (error) {
      logger.error({ error }, 'Failed to parse cached character list');
      return null;
    }
  }

  /**
   * Cache character list
   */
  async setCharacterList(
    page: number,
    filters: CharacterListFilters,
    characters: CachedCharacter[],
    total: number,
    limit: number
  ): Promise<void> {
    const filterHash = this.hashFilters(filters);
    const key = CacheKeys.characterList(page, filterHash);

    const data: CachedCharacterList = {
      characters,
      total,
      page,
      limit,
      cachedAt: Date.now(),
    };

    await redis.setex(key, CacheTTL.CHARACTER_LIST, JSON.stringify(data));
  }

  /**
   * Get characters by creator from cache
   */
  async getCharactersByCreator(creatorId: string): Promise<CachedCharacter[] | null> {
    const key = CacheKeys.charactersByCreator(creatorId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedCharacter[];
    } catch (error) {
      logger.error({ error, creatorId }, 'Failed to parse cached creator characters');
      return null;
    }
  }

  /**
   * Cache creator's characters
   */
  async setCharactersByCreator(creatorId: string, characters: CachedCharacter[]): Promise<void> {
    const key = CacheKeys.charactersByCreator(creatorId);
    await redis.setex(key, CacheTTL.CHARACTER_DETAILS, JSON.stringify(characters));
  }

  /**
   * Invalidate creator's character list cache
   */
  async invalidateCreatorCharacters(creatorId: string): Promise<void> {
    const key = CacheKeys.charactersByCreator(creatorId);
    await redis.del(key);
  }

  /**
   * Get trending characters
   */
  async getTrendingCharacters(): Promise<CachedCharacter[] | null> {
    const key = CacheKeys.trendingCharacters();
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedCharacter[];
    } catch (error) {
      logger.error({ error }, 'Failed to parse trending characters');
      return null;
    }
  }

  /**
   * Cache trending characters
   */
  async setTrendingCharacters(characters: CachedCharacter[]): Promise<void> {
    const key = CacheKeys.trendingCharacters();
    await redis.setex(key, CacheTTL.TRENDING, JSON.stringify(characters));
  }

  /**
   * Get featured characters
   */
  async getFeaturedCharacters(): Promise<CachedCharacter[] | null> {
    const key = CacheKeys.featuredCharacters();
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedCharacter[];
    } catch (error) {
      logger.error({ error }, 'Failed to parse featured characters');
      return null;
    }
  }

  /**
   * Cache featured characters
   */
  async setFeaturedCharacters(characters: CachedCharacter[]): Promise<void> {
    const key = CacheKeys.featuredCharacters();
    await redis.setex(key, CacheTTL.TRENDING, JSON.stringify(characters));
  }

  /**
   * Invalidate all character list caches (when new character published, etc.)
   */
  async invalidateAllLists(): Promise<void> {
    const pattern = 'characters:list:*';
    const keys = await redis.keys(pattern);

    if (keys.length > 0) {
      await redis.del(...keys);
      logger.debug({ count: keys.length }, 'Character lists invalidated');
    }

    // Also invalidate trending and featured
    await redis.del(CacheKeys.trendingCharacters());
    await redis.del(CacheKeys.featuredCharacters());
  }

  /**
   * Update character stats in cache (incremental update)
   */
  async updateCharacterStats(
    characterId: string,
    updates: Partial<Pick<CachedCharacter, 'totalMessages' | 'totalUsers' | 'totalFavorites' | 'avgRating' | 'reviewCount'>>
  ): Promise<void> {
    const character = await this.getCharacter(characterId);
    if (!character) return;

    const updated = { ...character, ...updates };
    await this.setCharacter(updated);
  }

  /**
   * Hash filters for cache key
   */
  private hashFilters(filters: CharacterListFilters): string {
    const normalized = {
      g: filters.genres?.sort().join(',') || '',
      a: filters.accessLevel || '',
      v: filters.hasVoice ? '1' : '0',
      p: filters.hasPhoto ? '1' : '0',
      x: filters.isAgeRestricted ? '1' : '0',
      s: filters.search || '',
      o: filters.sortBy || 'popular',
    };

    return Buffer.from(JSON.stringify(normalized)).toString('base64url').slice(0, 32);
  }
}

export const characterCache = new CharacterCacheService();
