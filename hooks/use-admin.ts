"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import useSWR from "swr"
import useSWRInfinite from "swr/infinite"
import { apiClient } from "@/lib/telegram/api"

/**
 * Operator console data layer.
 *
 * The 14 /admin endpoints have existed and been guarded since the beginning,
 * but nothing in the frontend ever called them — moderation was possible only
 * with curl. These hooks are the missing half.
 *
 * Every endpoint is behind `requireAdmin` server-side, so hiding the UI is a
 * convenience, not the access control.
 */

const fetcher = async <T,>(path: string): Promise<T> => {
  const res = await apiClient.get<T>(path)
  return res.data as T
}

export interface AdminStats {
  totalUsers?: number
  totalCharacters?: number
  totalMessages?: number
  pendingReviews: number
  totalReports: number
  bots?: { total?: number; online?: number; error?: number }
}

export interface AdminReport {
  id: string
  reason: string
  detail: string | null
  status: "PENDING" | "RESOLVED"
  resolution: string | null
  resolutionNote: string | null
  createdAt: string
  resolvedAt: string | null
  character: {
    id: string
    name: string
    status: string
    creator: { id: string; username: string | null; firstName: string }
  }
  reporter: { id: string; username: string | null }
}

export type ReviewReason = "PUBLISH_REVIEW" | "REPORT_THRESHOLD" | "OPERATOR_SUSPENSION"

export interface QueuedCharacter {
  id: string
  name: string
  tagline: string
  avatarUrl: string | null
  isAgeRestricted: boolean
  status: string
  createdAt: string
  /** Why it is in the queue. Null for rows that predate the column. */
  reviewReason: ReviewReason | null
  /** Still-open reports against it. "reported · 0 open" means approve. */
  pendingReports: number
  creator: { id: string; username: string | null; firstName: string }
}

export interface AdminUser {
  id: string
  telegramId: string
  username: string | null
  firstName: string
  isPlus: boolean
  isCreator: boolean
  isBanned: boolean
  banReason: string | null
  messageCount: number
  characterCount: number
  createdAt: string
}

export type ReportResolution =
  | "DISMISSED"
  | "CONTENT_REMOVED"
  | "USER_BANNED"
  | "CHARACTER_SUSPENDED"

export function useAdminStats() {
  const { data, error, isLoading, mutate } = useSWR<AdminStats>(
    "/admin/stats",
    fetcher,
    { revalidateOnFocus: true, dedupingInterval: 10_000 }
  )
  return { stats: data ?? null, error, isLoading, refresh: mutate }
}

interface Pagination {
  page: number
  limit: number
  total: number
  hasMore: boolean
}

/**
 * A paged admin list.
 *
 * All three lists pinned page one and threw away the pagination the backend
 * returned, so anything past the first page was invisible with no sign that it
 * existed. Same useSWRInfinite shape as the catalog, including the reset when
 * the inputs change — without it, switching tabs or typing a search leaves the
 * previously accumulated pages on screen.
 */
function usePagedAdminList<T>(
  buildPath: (page: number) => string | null,
  pick: (payload: Record<string, unknown>) => T[],
  resetKey: string,
  pageSize: number
) {
  const getKey = (index: number, previous: { pagination?: Pagination } | null) => {
    if (previous && previous.pagination && !previous.pagination.hasMore) return null
    return buildPath(index + 1)
  }

  const { data: pages, error, isLoading, isValidating, size, setSize, mutate } = useSWRInfinite<
    Record<string, unknown> & { pagination?: Pagination }
  >(getKey, fetcher, { revalidateFirstPage: false, revalidateOnFocus: false })

  const previousResetKey = useRef(resetKey)
  useEffect(() => {
    if (previousResetKey.current !== resetKey) {
      previousResetKey.current = resetKey
      void setSize(1)
    }
  }, [resetKey, setSize])

  const items = pages ? pages.flatMap((p) => pick(p)) : []
  const last = pages?.[pages.length - 1]?.pagination
  const hasMore = last?.hasMore ?? false
  const total = pages?.[0]?.pagination?.total ?? items.length

  const loadingMore = useRef(false)
  const loadMore = useCallback(() => {
    if (isValidating || loadingMore.current) return
    loadingMore.current = true
    void setSize((n) => n + 1)
    setTimeout(() => {
      loadingMore.current = false
    }, 100)
  }, [isValidating, setSize])

  return {
    items,
    error,
    isLoading,
    hasMore,
    total,
    loadMore,
    isLoadingMore: isValidating && size > 1,
    refresh: mutate,
    pageSize,
  }
}

export function useAdminReports(status: "pending" | "resolved") {
  const list = usePagedAdminList<AdminReport>(
    (page) => `/admin/reports?status=${status}&limit=25&page=${page}`,
    (payload) => (payload.reports as AdminReport[]) ?? [],
    status,
    25
  )
  return { ...list, reports: list.items }
}

export function useModerationQueue() {
  const list = usePagedAdminList<QueuedCharacter>(
    (page) => `/admin/characters/queue?limit=25&page=${page}`,
    (payload) => (payload.characters as QueuedCharacter[]) ?? [],
    "queue",
    25
  )
  return { ...list, characters: list.items }
}

export interface CharacterUnderReview {
  id: string
  name: string
  tagline: string
  description: string | null
  systemPrompt: string
  welcomeMessage: string
  avatarUrl: string | null
  personalityTags: string[]
  topicsToAvoid: string[]
  genres: string[]
  languages: string[]
  isAgeRestricted: boolean
  accessLevel: string
  visibility: string
  status: string
  reviewReason: ReviewReason | null
  createdAt: string
  publishedAt: string | null
  creator: { id: string; username: string | null; firstName: string }
  pendingReports: number
}

/**
 * The character behind one queue card, fetched only once an operator opens it.
 *
 * Null key until then: the queue renders up to 50 cards and none of them needs
 * a prompt until someone is actually reading it.
 */
export function useCharacterReview(id: string | null) {
  const { data, error, isLoading } = useSWR<{ character: CharacterUnderReview }>(
    id ? `/admin/characters/${id}` : null,
    fetcher,
    { revalidateOnFocus: false }
  )
  return { character: data?.character ?? null, error, isLoading }
}

/**
 * @param filter `banned` lists only banned accounts. The backend has supported
 * it from the start and nothing ever sent it, so an operator could not
 * enumerate who was banned — which is half of recovering from a mistaken ban.
 */
export function useAdminUsers(search: string, filter?: "banned") {
  const query = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ""
  const filterQuery = filter ? `&filter=${filter}` : ""
  const list = usePagedAdminList<AdminUser>(
    (page) => `/admin/users?limit=25&page=${page}${query}${filterQuery}`,
    (payload) => (payload.users as AdminUser[]) ?? [],
    `${search.trim()}|${filter ?? ""}`,
    25
  )
  return { ...list, users: list.items }
}

/**
 * Every mutating admin action, with the error message surfaced rather than
 * swallowed — an operator needs to know *why* a ban was refused.
 *
 * `onChanged` runs after every successful action and is how the lists refresh.
 * This used to be a globalMutate over any cache key containing "/admin/...",
 * which silently stopped working the moment the lists moved to useSWRInfinite:
 * infinite hooks key their data differently, so the filter matched nothing,
 * the stat row kept updating and the list went on rendering a report the
 * server had already closed. Pressing the button twice was the only way to
 * find that. An explicit callback cannot drift the same way.
 */
export function useAdminActions(onChanged?: () => void) {
  // A set, not one id. With a single slot, starting a second action re-enabled
  // the first one's buttons mid-flight and whichever finished first cleared
  // the other's spinner — so an operator could fire the same ban twice while
  // it looked idle.
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())
  const inFlight = useRef<Set<string>>(new Set())
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged

  const run = useCallback(
    async (id: string, path: string, body?: unknown): Promise<{ ok: boolean; message?: string }> => {
      // Refuse a second click on the same target rather than sending it. The
      // reports path is protected server-side by the 409 on an already
      // resolved report; approve, reject and ban are not, so a double click
      // there lands twice.
      if (inFlight.current.has(id)) {
        return { ok: false, message: "Already in progress" }
      }
      inFlight.current.add(id)
      setPending(new Set(inFlight.current))
      try {
        await apiClient.post(path, body)
        onChangedRef.current?.()
        return { ok: true }
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : "Action failed" }
      } finally {
        inFlight.current.delete(id)
        setPending(new Set(inFlight.current))
      }
    },
    []
  )

  const isPending = useCallback((id: string) => pending.has(id), [pending])

  return {
    isPending,
    // Every action can change more than its own list — a resolution suspends a
    // character or bans a creator — so onChanged refreshes all of them.
    resolveReport: (id: string, action: ReportResolution, note?: string) =>
      run(id, `/admin/reports/${id}/resolve`, { action, note }),
    approveCharacter: (id: string) => run(id, `/admin/characters/${id}/approve`),
    rejectCharacter: (id: string, reason: string) =>
      run(id, `/admin/characters/${id}/reject`, { reason }),
    suspendCharacter: (id: string, reason: string) =>
      run(id, `/admin/characters/${id}/suspend`, { reason }),
    banUser: (id: string, reason: string) => run(id, `/admin/users/${id}/ban`, { reason }),
    unbanUser: (id: string) => run(id, `/admin/users/${id}/unban`),
  }
}
