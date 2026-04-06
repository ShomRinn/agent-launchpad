'use client';

import useSWR from 'swr';
import { apiClient } from '@/lib/telegram/api';

// ============================================================================
// TYPES
// ============================================================================

export interface DailyDataPoint {
  date: string;
  messageCount: number;
  uniqueUsers: number;
  newUsers: number;
  revenue: number;
  aiCosts: number;
  infraCosts: number;
  avgResponseMs: number;
}

export interface AnalyticsTotals {
  messages: number;
  uniqueUsers: number;
  newUsers: number;
  revenue: number;
  aiCosts: number;
  infraCosts: number;
  reviews: number;
  favorites: number;
}

export interface CharacterAnalytics {
  characterId: string;
  characterName: string;
  days: DailyDataPoint[];
  totals: AnalyticsTotals;
}

export interface RealtimeStats {
  viewsToday: number;
  uniqueViewersToday: number;
  messagesToday: number;
  activeUsersToday: number;
}

export interface RatingTrend {
  distribution: Record<number, number>;
  recentAvg: number;
  totalReviews: number;
}

export interface TopUser {
  userId: string;
  username: string | null;
  messageCount: number;
}

export interface CharacterAnalyticsResponse {
  analytics: CharacterAnalytics;
  realtime: RealtimeStats;
  ratingTrend: RatingTrend;
  topUsers: TopUser[];
}

export interface TopCharacter {
  characterId: string;
  characterName: string;
  avatarUrl: string | null;
  value: number;
}

export interface CreatorPerformance {
  totalMessages: number;
  totalUniqueUsers: number;
  totalRevenue: number;
  totalCosts: number;
  characterBreakdown: Array<{
    characterId: string;
    name: string;
    messages: number;
    revenue: number;
  }>;
}

export interface PlatformStats {
  totalUsers: number;
  totalCharacters: number;
  totalMessages: number;
  totalRevenue: number;
  activeCharacters: number;
  activeUsersToday: number;
}

// ============================================================================
// FETCHER
// ============================================================================

async function fetchApi<T>(endpoint: string): Promise<T> {
  const res = await apiClient.get<T>(endpoint);
  if (!res.data) throw new Error('No data');
  return res.data;
}

// ============================================================================
// HOOKS
// ============================================================================

export function useCharacterAnalytics(characterId: string | null, range: string = '30d') {
  const { data, error, isLoading, mutate } = useSWR<CharacterAnalyticsResponse>(
    characterId ? `/characters/${characterId}/analytics?range=${range}` : null,
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 30_000, refreshInterval: 60_000 },
  );

  return {
    analytics: data?.analytics ?? null,
    realtime: data?.realtime ?? null,
    ratingTrend: data?.ratingTrend ?? null,
    topUsers: data?.topUsers ?? [],
    error,
    isLoading,
    mutate,
  };
}

export function useTopCharacters(metric: string = 'messages', range: string = '7d', limit: number = 20) {
  const { data, error, isLoading } = useSWR<{ characters: TopCharacter[] }>(
    `/analytics/top?metric=${metric}&range=${range}&limit=${limit}`,
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  );

  return { characters: data?.characters ?? [], error, isLoading };
}

export function useCreatorPerformance(range: string = '30d') {
  const { data, error, isLoading } = useSWR<CreatorPerformance>(
    `/analytics/creator?range=${range}`,
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 30_000 },
  );

  return { performance: data ?? null, error, isLoading };
}

export function usePlatformStats() {
  const { data, error, isLoading } = useSWR<PlatformStats>(
    '/analytics/platform',
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  );

  return { stats: data ?? null, error, isLoading };
}
