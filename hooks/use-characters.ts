"use client"

import useSWR, { mutate as globalMutate } from "swr"
import useSWRInfinite from "swr/infinite"
import { useCallback, useRef, useEffect, useState } from "react"
import { apiClient } from "@/lib/telegram/api"

// ============================================================================
// TYPES (matches backend GET /characters response)
// ============================================================================

export interface ApiCharacter {
  id: string
  name: string
  tagline: string
  description: string | null
  avatarUrl: string | null
  thumbnailUrl: string | null
  gradientIndex: number
  creatorUsername: string | null
  genres: string[]
  languages: string[]
  isAgeRestricted: boolean
  /** True when the viewer has not passed the age gate: imagery is withheld. */
  restrictedLocked?: boolean
  hasVoice: boolean
  hasPhoto: boolean
  accessLevel: "FREE" | "PLUS_ONLY"
  avgRating: number
  reviewCount: number
  totalMessages: number
  totalUsers: number
  highlights?: {
    name: string | null
    tagline: string | null
    description: string | null
  }
}

export interface CharacterFilters {
  search?: string
  genres?: string       // comma-separated
  languages?: string    // comma-separated
  accessLevel?: "FREE" | "PLUS_ONLY"
  hasVoice?: boolean
  hasPhoto?: boolean
  isAgeRestricted?: boolean
  sortBy?: "popular" | "rating" | "newest" | "messages"
}

/** Full character detail (matches backend GET /characters/:id response) */
export interface ApiCharacterDetail {
  id: string
  name: string
  tagline: string
  description: string | null
  avatarUrl: string | null
  thumbnailUrl: string | null
  gradientIndex: number
  creator: {
    id: string
    username: string
    avatarUrl: string | null
    creatorVerified: boolean
  }
  botUsername: string | null
  welcomeMessage: string
  genres: string[]
  languages: string[]
  isAgeRestricted: boolean
  /** True when the viewer has not passed the age gate: imagery is withheld. */
  restrictedLocked?: boolean
  hasVoice: boolean
  hasPhoto: boolean
  accessLevel: "FREE" | "PLUS_ONLY"
  status: string
  avgRating: number
  reviewCount: number
  totalMessages: number
  totalUsers: number
  totalFavorites: number
  publishedAt: string | null
  botStatus: string
  isFavorited: boolean
}

interface CharacterDetailResponse {
  success: boolean
  data: {
    character: ApiCharacterDetail
  }
}

interface FavoriteResponse {
  success: boolean
  data: {
    favorited: boolean
  }
}

interface PaginatedResponse {
  success: boolean
  data: ApiCharacter[]
  meta: {
    page?: number
    limit: number
    total: number
    hasMore: boolean
    nextCursor?: string | null
  }
}

interface TrendingResponse {
  success: boolean
  data: {
    characters: ApiCharacter[]
  }
}

// ============================================================================
// SWR FETCHER
// ============================================================================

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1"

/**
 * Raw fetcher that returns the full JSON response (including meta).
 * Uses apiClient's token but bypasses its type wrapper.
 */
async function fetcher<T>(url: string): Promise<T> {
  const token = apiClient.getAccessToken()
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (token) headers["Authorization"] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${url}`, { headers })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body?.error?.message || `Request failed (${res.status})`)
  }
  return res.json()
}

// ============================================================================
// HOOKS
// ============================================================================

const PAGE_SIZE = 20

/**
 * Hook for fetching characters with cursor-based infinite scroll.
 */
export function useCharacters(filters: CharacterFilters) {
  // Serialize filters to a stable string so we can detect changes
  const filterKey = JSON.stringify(filters)
  const prevFilterKey = useRef(filterKey)

  const getKey = (pageIndex: number, previousPageData: PaginatedResponse | null) => {
    // Reached the end
    if (previousPageData && !previousPageData.meta.hasMore) return null

    const params = new URLSearchParams()
    params.set("limit", String(PAGE_SIZE))
    params.set("sortBy", filters.sortBy || "popular")

    if (filters.search) params.set("search", filters.search)
    if (filters.genres) params.set("genres", filters.genres)
    if (filters.languages) params.set("languages", filters.languages)
    if (filters.accessLevel) params.set("accessLevel", filters.accessLevel)
    if (filters.hasVoice !== undefined) params.set("hasVoice", String(filters.hasVoice))
    if (filters.hasPhoto !== undefined) params.set("hasPhoto", String(filters.hasPhoto))
    if (filters.isAgeRestricted !== undefined) params.set("isAgeRestricted", String(filters.isAgeRestricted))

    // Use cursor from previous page
    if (pageIndex > 0 && previousPageData?.meta.nextCursor) {
      params.set("cursor", previousPageData.meta.nextCursor)
    } else if (pageIndex > 0) {
      // Fallback to offset-based
      params.set("page", String(pageIndex + 1))
    }

    return `/characters?${params.toString()}`
  }

  const {
    data: pages,
    error,
    size,
    setSize,
    isValidating,
    isLoading,
    mutate,
  } = useSWRInfinite<PaginatedResponse>(getKey, fetcher, {
    revalidateFirstPage: false,
    revalidateOnFocus: false,
    dedupingInterval: 2000,
  })

  // Reset to page 1 when filters change
  useEffect(() => {
    if (prevFilterKey.current !== filterKey) {
      prevFilterKey.current = filterKey
      setSize(1)
    }
  }, [filterKey, setSize])

  const characters = pages ? pages.flatMap((p) => p.data) : []
  const total = pages?.[0]?.meta.total ?? 0
  const hasMore = pages ? pages[pages.length - 1]?.meta.hasMore ?? false : false
  const isLoadingMore = isValidating && pages && pages.length > 0

  // Guard against rapid-fire calls from IntersectionObserver
  const loadingRef = useRef(false)
  const loadMore = useCallback(() => {
    if (!isValidating && hasMore && !loadingRef.current) {
      loadingRef.current = true
      setSize((s) => s + 1)
      // Reset guard after a tick so SWR can pick up isValidating
      setTimeout(() => { loadingRef.current = false }, 100)
    }
  }, [isValidating, hasMore, setSize])

  const refresh = useCallback(async () => {
    await mutate()
  }, [mutate])

  return {
    characters,
    total,
    hasMore,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh,
  }
}

/**
 * Hook for fetching trending characters.
 */
export function useTrending() {
  const { data, error, isLoading } = useSWR<TrendingResponse>(
    "/characters/trending",
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60000 }
  )

  return {
    characters: data?.data.characters ?? [],
    isLoading,
    error,
  }
}

/**
 * Hook for fetching a single character by ID.
 */
export function useCharacter(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<CharacterDetailResponse>(
    id ? `/characters/${id}` : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 5000 }
  )

  return {
    character: data?.data.character ?? null,
    isLoading,
    error,
    mutate,
  }
}

/**
 * Hook for toggling favorite status on a character.
 */
export function useToggleFavorite(characterId: string) {
  const [isToggling, setIsToggling] = useState(false)

  const toggleFavorite = useCallback(async (): Promise<boolean | null> => {
    if (isToggling) return null
    setIsToggling(true)
    try {
      const token = apiClient.getAccessToken()
      const headers: Record<string, string> = { "Content-Type": "application/json" }
      if (token) headers["Authorization"] = `Bearer ${token}`

      const res = await fetch(`${API_BASE}/characters/${characterId}/favorite`, {
        method: "POST",
        headers,
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body?.error?.message || `Request failed (${res.status})`)
      }
      const json = (await res.json()) as FavoriteResponse
      // Revalidate the character detail cache
      await globalMutate(`/characters/${characterId}`)
      return json.data.favorited
    } finally {
      setIsToggling(false)
    }
  }, [characterId, isToggling])

  return { toggleFavorite, isToggling }
}

/**
 * Hook for fetching similar characters (same genre, excluding current).
 */
export function useSimilarCharacters(characterId: string | null, genres: string[], limit = 6) {
  const genreParam = genres.length > 0 ? genres.join(",") : null

  const key = characterId && genreParam
    ? `/characters?genres=${genreParam}&limit=${limit}&sortBy=popular`
    : null

  const { data, error, isLoading } = useSWR<PaginatedResponse>(
    key,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 30000 }
  )

  // Filter out the current character
  const characters = data?.data.filter((c) => c.id !== characterId) ?? []

  return {
    characters: characters.slice(0, limit),
    isLoading,
    error,
  }
}

// ============================================================================
// DEBOUNCE HOOK
// ============================================================================

export function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}

// ============================================================================
// INFINITE SCROLL HOOK
// ============================================================================

export function useInfiniteScroll(
  loadMore: () => void,
  hasMore: boolean,
  isLoading: boolean,
) {
  const observerRef = useRef<IntersectionObserver | null>(null)

  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observerRef.current) observerRef.current.disconnect()
      if (!node || !hasMore || isLoading) return

      observerRef.current = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) loadMore()
        },
        { rootMargin: "200px" }
      )
      observerRef.current.observe(node)
    },
    [loadMore, hasMore, isLoading]
  )

  return sentinelRef
}

/**
 * Report a character for abuse.
 *
 * POST /characters/:id/report has existed since the beginning but nothing in
 * the frontend ever called it, so users had no way to report anything — the
 * whole notice-and-action surface was unreachable from the product.
 */
export type ReportCategory = "scam" | "impersonation" | "illegal" | "spam" | "other"

export function useReportCharacter(characterId: string) {
  const [isReporting, setIsReporting] = useState(false)

  const report = useCallback(
    async (category: ReportCategory, description?: string): Promise<{ ok: boolean; message?: string }> => {
      if (isReporting) return { ok: false }
      setIsReporting(true)
      try {
        const token = apiClient.getAccessToken()
        const headers: Record<string, string> = { "Content-Type": "application/json" }
        if (token) headers["Authorization"] = `Bearer ${token}`

        const res = await fetch(`${API_BASE}/characters/${characterId}/report`, {
          method: "POST",
          headers,
          body: JSON.stringify({ category, description }),
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) {
          // "You already reported this" is a 400 the user should simply be
          // told, not an error to swallow.
          return { ok: false, message: body?.error?.message }
        }
        return { ok: true }
      } catch {
        return { ok: false }
      } finally {
        setIsReporting(false)
      }
    },
    [characterId, isReporting]
  )

  return { report, isReporting }
}
