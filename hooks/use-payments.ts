'use client';

import useSWR, { mutate as globalMutate } from 'swr';
import { useCallback, useState } from 'react';
import { apiClient, type ApiResponse } from '@/lib/telegram/api';
import { useTelegram } from '@/lib/telegram/provider';
import { useHaptic } from '@/lib/telegram/hooks';

// ============================================================================
// TYPES
// ============================================================================

export interface EnergyProduct {
  id: string;
  type: 'energy';
  label: string;
  description: string;
  starsPrice: number;
  energyAmount: number;
  bonusPercent: number;
}

export interface SubscriptionProduct {
  id: string;
  type: 'subscription';
  label: string;
  description: string;
  starsPrice: number;
  /** Energy granted on each successful charge (monthly). */
  energyAmount: number;
  periodSeconds: number;
  /** Marketing flag — at most one tier in the list should set this. */
  popular?: boolean;
}

export interface ProductCatalog {
  energy: EnergyProduct[];
  /** Full list of subscription tiers (Mini, Lite, Base, Pro, Ultra). */
  subscriptions: SubscriptionProduct[];
  /** Recommended default tier — kept for older callers. */
  subscription: SubscriptionProduct;
}

export interface EnergyBalance {
  /** Not returned by GET /users/me/energy/:characterId. */
  userId?: string;
  characterId: string;
  characterName?: string;
  characterEnergy: number;
  dailyEnergyRemaining: number;
  bonusEnergy: number;
  totalAvailable: number;
  canSendMessage: boolean;
}

export interface PlusStatus {
  isPlus: boolean;
  expiresAt: string | null;
  isInGracePeriod: boolean;
  gracePeriodEndsAt: string | null;
  daysRemaining: number;
  autoRenew: boolean;
  lastChargeId: string | null;
}

export interface PaymentTransaction {
  id: string;
  type: string;
  status: string;
  starsAmount: number;
  energyAmount: number | null;
  characterId: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface InvoiceResult {
  invoiceLink: string;
  transactionId: string;
  expiresAt: string;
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

/**
 * Fetch product catalog (energy packs + subscription info).
 */
export function usePaymentProducts() {
  const { data, error, isLoading } = useSWR<ProductCatalog>(
    '/payments/products',
    fetchApi,
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  );

  return { products: data ?? null, error, isLoading };
}

/**
 * Fetch energy balance for a specific character.
 */
export function useEnergyBalance(characterId: string | null) {
  // Was `/energy/balance/:id` — there is no /energy router, so this 404'd and
  // `balance` was permanently null. That silently hid the balance line in the
  // purchase sheet and swapped the Energy stat tile for a generic "Access"
  // label. The real endpoint wraps its payload as { energy: {...} }.
  const key = characterId ? `/users/me/energy/${characterId}` : null;

  const { data, error, isLoading, mutate } = useSWR<{ energy: EnergyBalance }>(
    key,
    fetchApi,
    { revalidateOnFocus: true, dedupingInterval: 5_000 },
  );

  return { balance: data?.energy ?? null, error, isLoading, mutate };
}

/**
 * Fetch Plus subscription status.
 */
export function usePlusStatus() {
  const { data, error, isLoading, mutate } = useSWR<PlusStatus>(
    '/payments/plus/status',
    fetchApi,
    { revalidateOnFocus: true, dedupingInterval: 10_000 },
  );

  return { status: data ?? null, error, isLoading, mutate };
}

/**
 * Fetch payment transaction history (cursor-paginated).
 */
export function usePaymentHistory(limit: number = 20) {
  const { data, error, isLoading, mutate } = useSWR<{
    transactions: PaymentTransaction[];
    nextCursor: string | null;
    hasMore: boolean;
  }>(`/payments/transactions?limit=${limit}`, fetchApi, {
    revalidateOnFocus: false,
  });

  return {
    transactions: data?.transactions ?? [],
    nextCursor: data?.nextCursor ?? null,
    hasMore: data?.hasMore ?? false,
    error,
    isLoading,
    mutate,
  };
}

/**
 * Purchase flow: create invoice, open Telegram payment sheet, handle result.
 */
export function usePurchase() {
  const { openInvoice, showAlert } = useTelegram();
  const haptic = useHaptic();
  const [isPurchasing, setIsPurchasing] = useState(false);

  const purchase = useCallback(
    async (
      productId: string,
      characterId?: string,
    ): Promise<'paid' | 'cancelled' | 'failed'> => {
      setIsPurchasing(true);

      try {
        // 1. Create invoice on backend
        const res = await apiClient.post<InvoiceResult>('/payments/invoice', {
          productId,
          characterId,
        });

        if (!res.data?.invoiceLink) {
          throw new Error('Failed to create invoice');
        }

        // 2. Open Telegram payment sheet
        const status = await openInvoice(res.data.invoiceLink);

        // 3. Handle result
        if (status === 'paid') {
          haptic.success();

          // Revalidate balances
          globalMutate(
            (key) => typeof key === 'string' && (
              key.startsWith('/energy/balance/') ||
              key.startsWith('/payments/') ||
              key === '/payments/plus/status'
            ),
            undefined,
            { revalidate: true },
          );

          return 'paid';
        }

        if (status === 'cancelled') {
          return 'cancelled';
        }

        haptic.error();
        return 'failed';
      } catch (error) {
        haptic.error();
        const message =
          error instanceof Error ? error.message : 'Payment failed';
        await showAlert(message);
        return 'failed';
      } finally {
        setIsPurchasing(false);
      }
    },
    [openInvoice, showAlert, haptic],
  );

  return { purchase, isPurchasing };
}

/**
 * Cancel Plus subscription auto-renewal.
 */
export function useCancelSubscription() {
  const { showAlert, showConfirm } = useTelegram();
  const haptic = useHaptic();
  const [isCancelling, setIsCancelling] = useState(false);

  const cancel = useCallback(async (): Promise<boolean> => {
    const confirmed = await showConfirm(
      'Cancel auto-renewal? Your Plus benefits will remain active until the current period ends.',
    );
    if (!confirmed) return false;

    setIsCancelling(true);

    try {
      await apiClient.post('/payments/plus/cancel');
      haptic.success();

      // Revalidate Plus status
      globalMutate('/payments/plus/status');

      return true;
    } catch (error) {
      haptic.error();
      const message =
        error instanceof Error ? error.message : 'Failed to cancel subscription';
      await showAlert(message);
      return false;
    } finally {
      setIsCancelling(false);
    }
  }, [showAlert, showConfirm, haptic]);

  return { cancel, isCancelling };
}
