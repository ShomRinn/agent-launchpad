"use client"

import { useCallback, useRef, useState } from "react"
import useSWR, { mutate as globalMutate } from "swr"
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
  isAdult: boolean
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

export function useAdminReports(status: "pending" | "resolved") {
  const key = `/admin/reports?status=${status}&limit=50`
  const { data, error, isLoading, mutate } = useSWR<{ reports: AdminReport[] }>(
    key,
    fetcher,
    { revalidateOnFocus: true }
  )
  return { reports: data?.reports ?? [], error, isLoading, refresh: mutate }
}

export function useModerationQueue() {
  const { data, error, isLoading, mutate } = useSWR<{ characters: QueuedCharacter[] }>(
    "/admin/characters/queue?limit=50",
    fetcher,
    { revalidateOnFocus: true }
  )
  return { characters: data?.characters ?? [], error, isLoading, refresh: mutate }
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
  isAdult: boolean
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
  const { data, error, isLoading, mutate } = useSWR<{ users: AdminUser[] }>(
    `/admin/users?limit=25${query}${filterQuery}`,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true }
  )
  return { users: data?.users ?? [], error, isLoading, refresh: mutate }
}

/**
 * Every mutating admin action, with the error message surfaced rather than
 * swallowed — an operator needs to know *why* a ban was refused.
 */
export function useAdminActions() {
  // A set, not one id. With a single slot, starting a second action re-enabled
  // the first one's buttons mid-flight and whichever finished first cleared
  // the other's spinner — so an operator could fire the same ban twice while
  // it looked idle.
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())
  const inFlight = useRef<Set<string>>(new Set())

  const run = useCallback(
    async (
      id: string,
      path: string,
      body?: unknown,
      revalidate: string[] = []
    ): Promise<{ ok: boolean; message?: string }> => {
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
        await Promise.all(
          revalidate.map((prefix) =>
            globalMutate((key) => typeof key === "string" && key.includes(prefix), undefined, {
              revalidate: true,
            })
          )
        )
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
    // A resolution now also suspends a character or bans a creator, so the
    // queue and the user list can both be stale afterwards — not just reports.
    resolveReport: (id: string, action: ReportResolution, note?: string) =>
      run(id, `/admin/reports/${id}/resolve`, { action, note }, [
        "/admin/reports",
        "/admin/characters",
        "/admin/users",
        "/admin/stats",
      ]),
    approveCharacter: (id: string) =>
      run(id, `/admin/characters/${id}/approve`, undefined, ["/admin/characters", "/admin/stats"]),
    rejectCharacter: (id: string, reason: string) =>
      run(id, `/admin/characters/${id}/reject`, { reason }, ["/admin/characters", "/admin/stats"]),
    suspendCharacter: (id: string, reason: string) =>
      run(id, `/admin/characters/${id}/suspend`, { reason }, ["/admin/characters", "/admin/stats"]),
    banUser: (id: string, reason: string) =>
      run(id, `/admin/users/${id}/ban`, { reason }, ["/admin/users", "/admin/stats"]),
    unbanUser: (id: string) =>
      run(id, `/admin/users/${id}/unban`, undefined, ["/admin/users", "/admin/stats"]),
  }
}
