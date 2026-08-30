'use client';

import useSWR from 'swr';
import { useCallback, useState } from 'react';
import { apiClient } from '@/lib/telegram/api';
import { useTelegram } from '@/lib/telegram/provider';
import { useHaptic } from '@/lib/telegram/hooks';

// ============================================================================
// TYPES
// ============================================================================

export interface EarningsSummary {
  totalEarned: number;
  unpaidBalance: number;
  pendingWithdrawal: number;
  totalWithdrawn: number;
  characterCount: number;
  lastPayout: string | null;
  /** Minimum Stars required to request a withdrawal. */
  minWithdrawal: number;
  /** False until the payout pipeline exists. Earnings still accrue. */
  payoutsEnabled: boolean;
}

export interface CharacterEarnings {
  characterId: string;
  characterName: string;
  /** True if this bot has been deleted by the creator. Earnings remain payable. */
  isDeleted: boolean;
  grossRevenue: number;
  aiCosts: number;
  infraCosts: number;
  netRevenue: number;
  creatorShare: number;
  messageCount: number;
  uniqueUsers: number;
}

export interface EarningPeriod {
  id: string;
  characterId: string;
  periodStart: string;
  periodEnd: string;
  grossRevenue: number;
  aiCosts: number;
  infraCosts: number;
  netRevenue: number;
  creatorShare: number;
  platformShare: number;
  messageCount: number;
  uniqueUsers: number;
  isPaidOut: boolean;
  character: { name: string };
}

export interface Withdrawal {
  id: string;
  amount: number;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

// ============================================================================
// FETCHERS
// ============================================================================

async function fetchApi<T>(endpoint: string): Promise<T> {
  const res = await apiClient.get<T>(endpoint);
  if (!res.data) throw new Error('No data');
  return res.data;
}

// ============================================================================
// HOOKS
// ============================================================================

export function useEarningsSummary() {
  const { data, error, isLoading, mutate } = useSWR<EarningsSummary>(
    '/creators/earnings/summary',
    fetchApi,
    { revalidateOnFocus: true, dedupingInterval: 15_000 },
  );

  return { summary: data ?? null, error, isLoading, mutate };
}

export function useCharacterEarnings(limit: number = 20) {
  const { data, error, isLoading } = useSWR<{ earnings: CharacterEarnings[] }>(
    `/creators/earnings/characters?limit=${limit}`,
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 30_000 },
  );

  return { earnings: data?.earnings ?? [], error, isLoading };
}

export function useEarningsHistory(limit: number = 30) {
  const { data, error, isLoading } = useSWR<{
    earnings: EarningPeriod[];
    nextCursor: string | null;
  }>(`/creators/earnings/history?limit=${limit}`, fetchApi, {
    revalidateOnFocus: false,
  });

  return {
    history: data?.earnings ?? [],
    nextCursor: data?.nextCursor ?? null,
    error,
    isLoading,
  };
}

export function useWithdrawals() {
  const { data, error, isLoading, mutate } = useSWR<{ withdrawals: Withdrawal[] }>(
    '/creators/withdrawals',
    fetchApi,
    { revalidateOnFocus: true },
  );

  return { withdrawals: data?.withdrawals ?? [], error, isLoading, mutate };
}

export function useRequestWithdrawal() {
  const { showAlert, showConfirm } = useTelegram();
  const haptic = useHaptic();
  const [isRequesting, setIsRequesting] = useState(false);

  const requestWithdrawal = useCallback(
    async (amount?: number): Promise<boolean> => {
      const msg = amount
        ? `Withdraw ${amount} Stars to your Fragment wallet?`
        : 'Withdraw all available earnings to your Fragment wallet?';
      const confirmed = await showConfirm(msg);
      if (!confirmed) return false;

      setIsRequesting(true);
      try {
        await apiClient.post('/creators/withdrawals', amount ? { amount } : {});
        haptic.success();
        await showAlert('Withdrawal requested! Processing typically takes 1-3 business days.');
        return true;
      } catch (error) {
        haptic.error();
        const message =
          error instanceof Error ? error.message : 'Withdrawal failed';
        await showAlert(message);
        return false;
      } finally {
        setIsRequesting(false);
      }
    },
    [showAlert, showConfirm, haptic],
  );

  return { requestWithdrawal, isRequesting };
}
