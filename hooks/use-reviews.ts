'use client';

import useSWR, { mutate as globalMutate } from 'swr';
import { useCallback, useState } from 'react';
import { apiClient } from '@/lib/telegram/api';
import { useTelegram } from '@/lib/telegram/provider';
import { useHaptic } from '@/lib/telegram/hooks';

// ============================================================================
// TYPES
// ============================================================================

export interface Review {
  id: string;
  rating: number;
  text: string | null;
  helpfulCount: number;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    username: string | null;
    firstName: string;
    avatarUrl: string | null;
  };
  userVote: boolean | null;
}

export interface ReviewsResponse {
  reviews: Review[];
  ratingDistribution: Record<number, number>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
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

export function useCharacterReviews(
  characterId: string | null,
  page: number = 1,
  sort: string = 'newest',
  limit: number = 20,
) {
  const key = characterId
    ? `/characters/${characterId}/reviews?page=${page}&sort=${sort}&limit=${limit}`
    : null;

  const { data, error, isLoading, mutate } = useSWR<ReviewsResponse>(key, fetchApi, {
    revalidateOnFocus: false,
    dedupingInterval: 15_000,
  });

  return {
    reviews: data?.reviews ?? [],
    ratingDistribution: data?.ratingDistribution ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    pagination: data?.pagination ?? { page: 1, limit: 20, total: 0, hasMore: false },
    error,
    isLoading,
    mutate,
  };
}

export function useSubmitReview(characterId: string) {
  const { showAlert } = useTelegram();
  const haptic = useHaptic();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitReview = useCallback(
    async (rating: number, text?: string): Promise<boolean> => {
      setIsSubmitting(true);
      try {
        await apiClient.post(`/characters/${characterId}/reviews`, { rating, text });
        haptic.success();
        // Revalidate reviews
        await globalMutate(
          (key: unknown) => typeof key === 'string' && key.includes(`/characters/${characterId}/reviews`),
          undefined,
          { revalidate: true },
        );
        return true;
      } catch (error) {
        haptic.error();
        const message = error instanceof Error ? error.message : 'Failed to submit review';
        await showAlert(message);
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [characterId, haptic, showAlert],
  );

  return { submitReview, isSubmitting };
}

export function useEditReview() {
  const { showAlert } = useTelegram();
  const haptic = useHaptic();
  const [isEditing, setIsEditing] = useState(false);

  const editReview = useCallback(
    async (reviewId: string, updates: { rating?: number; text?: string }): Promise<boolean> => {
      setIsEditing(true);
      try {
        await apiClient.put(`/reviews/${reviewId}`, updates);
        haptic.success();
        return true;
      } catch (error) {
        haptic.error();
        const message = error instanceof Error ? error.message : 'Failed to edit review';
        await showAlert(message);
        return false;
      } finally {
        setIsEditing(false);
      }
    },
    [haptic, showAlert],
  );

  return { editReview, isEditing };
}

export function useDeleteReview() {
  const { showConfirm, showAlert } = useTelegram();
  const haptic = useHaptic();

  const deleteReview = useCallback(
    async (reviewId: string): Promise<boolean> => {
      const confirmed = await showConfirm('Delete your review?');
      if (!confirmed) return false;

      try {
        await apiClient.delete(`/reviews/${reviewId}`);
        haptic.success();
        return true;
      } catch (error) {
        haptic.error();
        const message = error instanceof Error ? error.message : 'Failed to delete review';
        await showAlert(message);
        return false;
      }
    },
    [haptic, showConfirm, showAlert],
  );

  return { deleteReview };
}

export function useVoteReview() {
  const voteReview = useCallback(
    async (reviewId: string, helpful: boolean): Promise<boolean> => {
      try {
        await apiClient.post(`/reviews/${reviewId}/helpful`, { helpful });
        return true;
      } catch {
        return false;
      }
    },
    [],
  );

  return { voteReview };
}
