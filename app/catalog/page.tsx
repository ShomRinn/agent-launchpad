"use client"

import { useState, useMemo, useCallback, memo } from "react"
import Link from "next/link"
import {
  Search,
  Filter,
  Grid3X3,
  List,
  Zap,
  MessageCircle,
  Mic,
  Camera,
  Star,
  TrendingUp,
  ArrowUpDown,
  Globe,
  RefreshCw,
  Loader2,
  AlertCircle,
  Lock,
} from "lucide-react"
import { BottomNav, gradients, genreColors, genreEmojis, EnergyPill } from "@/components/app-shell"
import { useAuth } from "@/lib/telegram/auth"
import { canViewRestrictedContent } from "@/lib/telegram/permissions"
import { useTranslation } from "@/lib/i18n"
import { ScrollRow } from "@/components/scroll-row"
import {
  useCharacters,
  useTrending,
  useDebounce,
  useInfiniteScroll,
  type ApiCharacter,
  type CharacterFilters,
} from "@/hooks/use-characters"

// ============================================================================
// CONSTANTS
// ============================================================================

const GENRE_MAP: Record<string, string> = {
  All: "",
  Romance: "ROMANCE",
  Adventure: "ADVENTURE",
  Comedy: "COMEDY",
  Drama: "DRAMA",
  Fantasy: "FANTASY",
  "Sci-Fi": "SCI_FI",
  Horror: "HORROR",
  Mystery: "MYSTERY",
  Educational: "EDUCATIONAL",
  Other: "OTHER",
}

const GENRE_DISPLAY: Record<string, string> = {
  ROMANCE: "Romance",
  ADVENTURE: "Adventure",
  COMEDY: "Comedy",
  DRAMA: "Drama",
  FANTASY: "Fantasy",
  SCI_FI: "Sci-Fi",
  HORROR: "Horror",
  MYSTERY: "Mystery",
  EDUCATIONAL: "Educational",
  OTHER: "Other",
}

const genres = ["All", "Romance", "Fantasy", "Comedy", "Horror", "Sci-Fi", "Drama", "Mystery", "Adventure", "Educational"]
const availableLanguages = ["en", "ru", "es", "de", "ja", "fr", "zh", "ko", "pt", "ar"]
const langLabels: Record<string, string> = {
  en: "English", ru: "Russian", es: "Spanish", de: "German", ja: "Japanese",
  fr: "French", zh: "Chinese", ko: "Korean", pt: "Portuguese", ar: "Arabic",
}

function formatNumber(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M"
  if (n >= 1000) return (n / 1000).toFixed(1) + "K"
  return String(n)
}

function getInitials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join("")
}

// ============================================================================
// SKELETON COMPONENTS
// ============================================================================

function GridSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="bg-card rounded-xl overflow-hidden animate-pulse" style={{ height: 200 }}>
          <div className="h-[55%] bg-muted" />
          <div className="p-2.5 space-y-2">
            <div className="h-3 bg-muted rounded w-3/4" />
            <div className="h-2 bg-muted rounded w-1/2" />
            <div className="h-2 bg-muted rounded w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

function FeaturedSkeleton() {
  return (
    <ScrollRow className="gap-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="bg-card rounded-2xl p-3 border border-border min-w-[160px] shrink-0 animate-pulse">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-muted" />
            <div className="flex-1 space-y-1">
              <div className="h-3 bg-muted rounded w-20" />
              <div className="h-2 bg-muted rounded w-14" />
            </div>
          </div>
          <div className="h-2 bg-muted rounded w-full mt-1" />
          <div className="h-2 bg-muted rounded w-2/3 mt-1" />
        </div>
      ))}
    </ScrollRow>
  )
}

// ============================================================================
// MEMOIZED CARD COMPONENTS
// ============================================================================

const GenrePill = memo(function GenrePill({
  genre,
  selected = false,
  onClick,
}: {
  genre: string
  selected?: boolean
  onClick?: () => void
}) {
  const emoji = genreEmojis[genre] || ""
  const is18Plus = genre === "18+"

  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full font-medium text-xs whitespace-nowrap transition-all px-3 py-1.5 ${
        selected
          ? is18Plus
            ? "bg-rose-900/50 text-rose-200 border border-rose-500/50"
            : "bg-primary text-primary-foreground"
          : is18Plus
            ? "bg-transparent text-rose-300/70 border border-rose-500/30 hover:bg-rose-900/20"
            : "bg-transparent text-muted-foreground border border-border hover:bg-muted"
      }`}
    >
      <span>{emoji}</span>
      <span>{genre}</span>
    </button>
  )
})

const GridCard = memo(function GridCard({ character }: { character: ApiCharacter }) {
  const { t } = useTranslation()
  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)
  const displayGenre = character.genres[0] ? (GENRE_DISPLAY[character.genres[0]] ?? character.genres[0]) : ""

  return (
    <Link
      href={`/catalog/${character.id}`}
      className="relative bg-card rounded-xl overflow-hidden transition-all duration-200 cursor-pointer hover:scale-[1.02] hover:shadow-lg hover:shadow-primary/10 text-left w-full block"
      style={{ height: 200 }}
    >
      <div className={`relative h-[55%] flex items-center justify-center ${character.avatarUrl ? "" : `bg-gradient-to-br ${gradient}`}`}>
        {/* An 18+ card stays in the catalog; its picture is withheld by the
            API rather than blurred in CSS, so there is no real URL sitting in
            the response to un-blur. This is what the reader sees instead. */}
        {character.restrictedLocked ? (
          <div className="flex flex-col items-center gap-1 blur-[1px]">
            <Lock className="w-5 h-5 text-white/70" />
            <span className="text-3xl font-bold text-white/40 select-none">{initials}</span>
          </div>
        ) : character.avatarUrl ? (
          <img src={character.thumbnailUrl || character.avatarUrl} alt={character.name} className="w-full h-full object-cover" />
        ) : (
          <span className="text-3xl font-bold text-white/90">{initials}</span>
        )}

        {character.isAgeRestricted && (
          <div className="absolute top-2 left-2">
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-900/80 text-rose-200 border border-rose-500/50">18+</span>
          </div>
        )}

        <div className="absolute bottom-2 left-2 flex items-center gap-1 bg-background/30 backdrop-blur-md rounded-full px-1.5 py-0.5">
          <MessageCircle className="w-2.5 h-2.5 text-white/90" />
          {character.hasVoice && <Mic className="w-2.5 h-2.5 text-white/90" />}
          {character.hasPhoto && <Camera className="w-2.5 h-2.5 text-white/90" />}
        </div>

        {character.avgRating > 0 && (
          <div className="absolute bottom-2 right-2 flex items-center gap-0.5 text-[10px] text-white font-medium">
            <Star className="w-2.5 h-2.5 fill-warning text-warning" />
            {character.avgRating.toFixed(1)}
          </div>
        )}
      </div>

      <div className="p-2.5 space-y-0.5">
        <div className="flex items-center justify-between gap-1">
          <h4 className="font-semibold text-foreground text-sm truncate">{character.name}</h4>
          {displayGenre && (
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${genreColors[displayGenre] || "bg-muted text-muted-foreground"}`}>
              {displayGenre}
            </span>
          )}
        </div>
        <p className="text-[10px] text-muted-foreground">@{character.creatorUsername || "unknown"}</p>
        <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-0.5">
          <span>{formatNumber(character.totalMessages)} {t('catalog.msgs')}</span>
          <span className={`font-medium px-1.5 py-0.5 rounded ${character.accessLevel === "FREE" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"}`}>
            {character.accessLevel === "FREE" ? t('catalog.free') : t('catalog.plus')}
          </span>
        </div>
      </div>
    </Link>
  )
})

const ListCard = memo(function ListCard({ character }: { character: ApiCharacter }) {
  const { t } = useTranslation()
  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)

  return (
    <Link
      href={`/catalog/${character.id}`}
      className="flex items-center gap-3 bg-card rounded-xl p-3 transition-colors hover:bg-card/80 cursor-pointer"
    >
      <div className={`relative w-12 h-12 rounded-xl flex items-center justify-center shrink-0 overflow-hidden ${character.avatarUrl ? "" : `bg-gradient-to-br ${gradient}`}`}>
        {character.restrictedLocked ? (
          <Lock className="w-4 h-4 text-white/70" />
        ) : character.avatarUrl ? (
          <img src={character.thumbnailUrl || character.avatarUrl} alt={character.name} className="w-full h-full object-cover" />
        ) : (
          <span className="text-lg font-bold text-white/90">{initials}</span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h4 className="font-semibold text-sm truncate">{character.name}</h4>
        </div>
        <p className="text-[10px] text-muted-foreground truncate">{character.tagline}</p>
        <div className="flex items-center gap-2 mt-1">
          {character.avgRating > 0 && (
            <div className="flex items-center gap-0.5">
              <Star className="w-2.5 h-2.5 fill-warning text-warning" />
              <span className="text-[10px]">{character.avgRating.toFixed(1)}</span>
            </div>
          )}
          <span className="text-[10px] text-muted-foreground">{formatNumber(character.totalMessages)} {t('catalog.msgs')}</span>
          <div className="flex items-center gap-0.5 text-muted-foreground">
            <MessageCircle className="w-2.5 h-2.5" />
            {character.hasVoice && <Mic className="w-2.5 h-2.5" />}
            {character.hasPhoto && <Camera className="w-2.5 h-2.5" />}
          </div>
        </div>
      </div>

      <span className={`font-medium px-2 py-1 rounded-lg text-xs ${character.accessLevel === "FREE" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"}`}>
        {character.accessLevel === "FREE" ? t('catalog.free') : t('catalog.plus')}
      </span>
    </Link>
  )
})

const FeaturedCard = memo(function FeaturedCard({ character }: { character: ApiCharacter }) {
  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)

  return (
    <Link
      href={`/catalog/${character.id}`}
      className="relative bg-gradient-to-br from-card to-card/50 rounded-2xl p-3 border border-primary/30 hover:border-primary/50 transition-colors w-[260px] shrink-0"
    >
      <div className="absolute top-0 right-0 w-20 h-20 bg-primary/10 rounded-full blur-2xl" />
      <div className="flex items-center gap-3 mb-2">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden ${character.avatarUrl ? "" : `bg-gradient-to-br ${gradient}`}`}>
          {character.avatarUrl ? (
            <img src={character.thumbnailUrl || character.avatarUrl} alt={character.name} className="w-full h-full object-cover" />
          ) : (
            <span className="text-base font-bold text-white/90">{initials}</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-semibold text-sm truncate">{character.name}</h4>
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Star className="w-2.5 h-2.5 fill-warning text-warning" />
            {character.avgRating.toFixed(1)} · {formatNumber(character.totalMessages)}
          </div>
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground line-clamp-2">{character.tagline}</p>
      <div className="absolute top-2 right-2 flex items-center gap-1 text-[10px] text-orange-400">
        <TrendingUp className="w-3 h-3" />
      </div>
    </Link>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================

export default function CatalogPage() {
  const { t } = useTranslation()
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedGenre, setSelectedGenre] = useState("All")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [showFilters, setShowFilters] = useState(false)
  const { user } = useAuth()
  const [show18Plus, setShow18Plus] = useState(false)
  const [accessFilters, setAccessFilters] = useState<Set<string>>(new Set())
  const [capFilters, setCapFilters] = useState<Set<string>>(new Set())
  const [langFilters, setLangFilters] = useState<Set<string>>(new Set())
  const [sortBy, setSortBy] = useState<"popular" | "rating" | "newest" | "messages">("popular")
  const [isPullRefreshing, setIsPullRefreshing] = useState(false)

  const debouncedSearch = useDebounce(searchQuery, 300)

  const toggleFilter = (set: Set<string>, value: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    setter(next)
  }

  // Build API filters from UI state
  const filters = useMemo<CharacterFilters>(() => {
    const f: CharacterFilters = { sortBy }

    if (debouncedSearch) f.search = debouncedSearch

    // Genre
    const genreKey = GENRE_MAP[selectedGenre]
    if (genreKey) f.genres = genreKey

    // Access
    if (accessFilters.size === 1) {
      if (accessFilters.has("Free")) f.accessLevel = "FREE"
      else if (accessFilters.has("Plus Only")) f.accessLevel = "PLUS_ONLY"
    }

    // Capabilities
    if (capFilters.has("Voice")) f.hasVoice = true
    if (capFilters.has("Photo")) f.hasPhoto = true

    // Languages
    if (langFilters.size > 0) {
      f.languages = Array.from(langFilters).join(",")
    }

    // 18+
    if (show18Plus) f.isAgeRestricted = true

    return f
  }, [debouncedSearch, selectedGenre, accessFilters, capFilters, langFilters, show18Plus, sortBy])

  const { characters, total, hasMore, isLoading, isLoadingMore, error, loadMore, refresh } = useCharacters(filters)
  const { characters: trending, isLoading: trendingLoading } = useTrending()

  const sentinelRef = useInfiniteScroll(loadMore, hasMore, !!isLoadingMore)

  // Pull-to-refresh
  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true)
    try {
      await refresh()
    } finally {
      setIsPullRefreshing(false)
    }
  }, [refresh])

  const clearAllFilters = useCallback(() => {
    setSearchQuery("")
    setSelectedGenre("All")
    setAccessFilters(new Set())
    setCapFilters(new Set())
    setLangFilters(new Set())
    setSortBy("popular")
    setShow18Plus(false)
  }, [])

  const showTrending = selectedGenre === "All" && !debouncedSearch
  const hasActiveFilters = accessFilters.size > 0 || capFilters.size > 0 || langFilters.size > 0 || show18Plus || sortBy !== "popular"

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Top Bar */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-xl font-bold font-heading">{t('catalog.title')}</h1>
          <EnergyPill />
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder={t('catalog.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-muted/50 rounded-xl pl-10 pr-20 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`relative p-1.5 rounded-lg transition-colors ${showFilters ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              <Filter className="w-4 h-4" />
              {hasActiveFilters && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-primary rounded-full" />
              )}
            </button>
            <button
              onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")}
              className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted transition-colors"
            >
              {viewMode === "grid" ? <List className="w-4 h-4" /> : <Grid3X3 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Filters Panel */}
        {showFilters && (
          <div className="mt-3 p-3 bg-card rounded-xl border border-border space-y-3">
            <div>
              <span className="text-xs text-muted-foreground mb-2 block flex items-center gap-1"><ArrowUpDown className="w-3 h-3" /> {t('catalog.sortBy')}</span>
              <div className="flex gap-2 flex-wrap">
                {([["popular", t('catalog.popular')], ["rating", t('catalog.topRated')], ["newest", t('catalog.newest')], ["messages", t('catalog.mostMessages')]] as [string, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setSortBy(key as typeof sortBy)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      sortBy === key
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/80"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground mb-2 block">{t('catalog.access')}</span>
              <div className="flex gap-2">
                {[["Free", t('catalog.free')], ["Plus Only", t('catalog.plusOnly')]].map(([access, label]) => (
                  <button
                    key={access}
                    onClick={() => toggleFilter(accessFilters, access, setAccessFilters)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      accessFilters.has(access)
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/80"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground mb-2 block">{t('catalog.capabilities')}</span>
              <div className="flex gap-2">
                {[["Voice", t('catalog.voice')], ["Photo", t('catalog.photo')]].map(([cap, label]) => (
                  <button
                    key={cap}
                    onClick={() => toggleFilter(capFilters, cap, setCapFilters)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      capFilters.has(cap)
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/80"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground mb-2 block flex items-center gap-1"><Globe className="w-3 h-3" /> {t('catalog.filterLanguage')}</span>
              <div className="flex gap-2 flex-wrap">
                {availableLanguages.map((lang) => (
                  <button
                    key={lang}
                    onClick={() => toggleFilter(langFilters, lang, setLangFilters)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      langFilters.has(lang)
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/80"
                    }`}
                  >
                    {langLabels[lang] || lang}
                  </button>
                ))}
              </div>
            </div>
            {/* Only offered to someone it works for. The server ignores
                ?isAgeRestricted=true from an undeclared caller, so leaving the switch
                on screen would be a control that visibly does nothing. */}
            {canViewRestrictedContent(user) && (
              <div className="flex items-center justify-between">
                <span className="text-xs">{t('catalog.show18Plus')}</span>
                <button
                  onClick={() => setShow18Plus(!show18Plus)}
                  className={`w-10 h-5 rounded-full transition-colors ${show18Plus ? "bg-primary" : "bg-muted"}`}
                >
                  <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${show18Plus ? "translate-x-5" : "translate-x-0.5"}`} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Genre Pills */}
        <ScrollRow className="gap-2 mt-3">
          {genres.map((genre) => (
            <GenrePill
              key={genre}
              genre={genre}
              selected={selectedGenre === genre}
              onClick={() => setSelectedGenre(genre)}
            />
          ))}
          <GenrePill
            genre="18+"
            selected={show18Plus}
            onClick={() => setShow18Plus(!show18Plus)}
          />
        </ScrollRow>
      </div>

      {/* Content */}
      <div className="px-4 py-4 space-y-6">
        {/* Pull-to-refresh indicator */}
        {isPullRefreshing && (
          <div className="flex justify-center">
            <RefreshCw className="w-5 h-5 text-primary animate-spin" />
          </div>
        )}

        {/* Trending Section */}
        {showTrending && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold">{t('catalog.trendingNow')}</h2>
            </div>
            {trendingLoading ? (
              <FeaturedSkeleton />
            ) : trending.length > 0 ? (
              <ScrollRow className="gap-3">
                {trending.slice(0, 5).map((c) => (
                  <FeaturedCard key={c.id} character={c} />
                ))}
              </ScrollRow>
            ) : null}
          </section>
        )}

        {/* Main Grid/List */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold">
              {selectedGenre === "All" ? t('catalog.allCharacters') : selectedGenre}
            </h2>
            {!isLoading && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{total} {t('catalog.results')}</span>
                <button onClick={handlePullRefresh} className="p-1 text-muted-foreground hover:text-foreground transition-colors">
                  <RefreshCw className={`w-3 h-3 ${isPullRefreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            )}
          </div>

          {/* Loading state */}
          {isLoading ? (
            <GridSkeleton />
          ) : error ? (
            /* Error state */
            <div className="text-center py-12">
              <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-2" />
              <p className="text-muted-foreground text-sm mb-2">{t('catalog.failedToLoad')}</p>
              <button
                onClick={refresh}
                className="text-primary text-sm hover:underline inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> {t('catalog.tryAgain')}
              </button>
            </div>
          ) : characters.length === 0 ? (
            /* Empty state */
            <div className="text-center py-12">
              <p className="text-muted-foreground text-sm">{t('catalog.noResults')}</p>
              <button
                onClick={clearAllFilters}
                className="text-primary text-sm mt-2 hover:underline"
              >
                {t('catalog.clearFilters')}
              </button>
            </div>
          ) : (
            <>
              {viewMode === "grid" ? (
                <div className="grid grid-cols-2 gap-3">
                  {characters.map((c) => (
                    <GridCard key={c.id} character={c} />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {characters.map((c) => (
                    <ListCard key={c.id} character={c} />
                  ))}
                </div>
              )}

              {/* Infinite scroll sentinel */}
              {hasMore && (
                <div ref={sentinelRef} className="flex justify-center py-4">
                  <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <BottomNav active="catalog" />
    </div>
  )
}
