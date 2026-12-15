"use client"

import { useState, use, memo, useCallback, useEffect, useRef } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  X,
  ChevronLeft,
  Star,
  MessageCircle,
  Mic,
  Camera,
  Heart,
  Share2,
  Lock,
  Play,
  ThumbsUp,
  ThumbsDown,
  Globe,
  Users,
  Zap,
  Send,
  Loader2,
  AlertCircle,
  ExternalLink,
} from "lucide-react"
import { gradients, genreColors } from "@/components/app-shell"
import {
  useCharacter,
  useToggleFavorite,
  useReportCharacter,
  type ReportCategory,
  useSimilarCharacters,
  type ApiCharacter,
  type ApiCharacterDetail,
} from "@/hooks/use-characters"
import { useEnergyBalance, usePurchase, usePaymentProducts, type EnergyProduct } from "@/hooks/use-payments"
import { useCharacterReviews, useSubmitReview, useVoteReview } from "@/hooks/use-reviews"
import { useAuth } from "@/lib/telegram/auth"
import { useTelegram } from "@/lib/telegram/provider"
import { useTranslation } from "@/lib/i18n"

// ============================================================================
// CONSTANTS
// ============================================================================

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
  ANIME: "Anime",
  HELPER: "Helper",
  ROLEPLAY: "Roleplay",
  HISTORICAL: "Historical",
}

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

function displayGenre(genre: string): string {
  return GENRE_DISPLAY[genre] || genre
}

function displayLanguage(code: string): string {
  return langLabels[code] || code.toUpperCase()
}

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

const InfoCard = memo(function InfoCard({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="p-3 bg-card rounded-xl">
      <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
        <Icon className="w-3.5 h-3.5" />
        <span className="text-[10px]">{label}</span>
      </div>
      <p className="text-sm font-medium">{value}</p>
    </div>
  )
})

const ReviewCard = memo(function ReviewCard({ name, rating, text, time, helpful, onVote }: { name: string; rating: number; text: string; time: string; helpful: number; onVote: (type: "up" | "down") => void }) {
  const [voted, setVoted] = useState<"up" | "down" | null>(null)
  const [helpfulCount, setHelpfulCount] = useState(helpful)

  const handleVote = (type: "up" | "down") => {
    if (voted === type) {
      setVoted(null)
      if (type === "up") setHelpfulCount(helpful)
    } else {
      setVoted(type)
      if (type === "up") setHelpfulCount(helpful + 1)
      else setHelpfulCount(helpful)
    }
    onVote(type)
  }

  return (
    <div className="bg-card rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/50 to-secondary/50 flex items-center justify-center">
            <span className="text-[10px] font-medium">{name[0]}</span>
          </div>
          <div>
            <div className="text-xs font-medium">{name}</div>
            <div className="flex items-center gap-0.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} className={`w-2.5 h-2.5 ${i < rating ? "fill-warning text-warning" : "text-muted"}`} />
              ))}
            </div>
          </div>
        </div>
        <span className="text-[10px] text-muted-foreground">{time}</span>
      </div>
      <p className="text-xs text-muted-foreground mb-2">{text}</p>
      <div className="flex items-center gap-3 text-muted-foreground">
        <button
          onClick={() => handleVote("up")}
          className={`flex items-center gap-1 text-[10px] transition-colors ${voted === "up" ? "text-primary" : "hover:text-foreground"}`}
        >
          <ThumbsUp className={`w-3 h-3 ${voted === "up" ? "fill-primary" : ""}`} />
          {helpfulCount}
        </button>
        <button
          onClick={() => handleVote("down")}
          className={`flex items-center gap-1 text-[10px] transition-colors ${voted === "down" ? "text-destructive" : "hover:text-foreground"}`}
        >
          <ThumbsDown className={`w-3 h-3 ${voted === "down" ? "fill-destructive" : ""}`} />
        </button>
      </div>
    </div>
  )
})

function SimilarCharacterCard({ character }: { character: ApiCharacter }) {
  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)

  return (
    <Link
      href={`/catalog/${character.id}`}
      className="shrink-0 w-20 text-center"
    >
      {character.thumbnailUrl ? (
        <img
          src={character.thumbnailUrl}
          alt={character.name}
          className="w-14 h-14 mx-auto rounded-xl object-cover mb-1"
        />
      ) : (
        <div className={`w-14 h-14 mx-auto rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center mb-1`}>
          <span className="text-base font-bold text-white/90">{initials}</span>
        </div>
      )}
      <p className="text-[10px] font-medium truncate">{character.name}</p>
      <div className="flex items-center justify-center gap-0.5">
        <Star className="w-2 h-2 fill-warning text-warning" />
        <span className="text-[9px] text-muted-foreground">{character.avgRating.toFixed(1)}</span>
      </div>
    </Link>
  )
}

// ============================================================================
// LOADING SKELETON
// ============================================================================

function DetailSkeleton() {
  return (
    <div className="min-h-screen bg-background pb-24 animate-pulse">
      <div className="h-48 bg-muted" />
      <div className="px-4 pt-16 space-y-6">
        <div className="text-center space-y-2">
          <div className="h-6 w-40 bg-muted rounded mx-auto" />
          <div className="h-4 w-24 bg-muted rounded mx-auto" />
          <div className="h-8 w-32 bg-muted rounded-full mx-auto" />
        </div>
        <div className="h-24 bg-muted rounded-xl" />
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-16 bg-muted rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// MAIN PAGE
// ============================================================================

export default function CharacterDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { t } = useTranslation()
  const { character, isLoading, error, mutate } = useCharacter(id)
  const { toggleFavorite, isToggling } = useToggleFavorite(id)
  const { report, isReporting } = useReportCharacter(id)
  const [showReport, setShowReport] = useState(false)
  const [reportCategory, setReportCategory] = useState<ReportCategory>("scam")
  const [reportDetail, setReportDetail] = useState("")
  const [reportResult, setReportResult] = useState<string | null>(null)
  const { characters: similarCharacters } = useSimilarCharacters(
    character?.id ?? null,
    character?.genres ?? [],
  )
  const { balance: energyBalance } = useEnergyBalance(character?.id ?? null)
  const { products } = usePaymentProducts()
  const { purchase, isPurchasing } = usePurchase()
  const searchParams = useSearchParams()
  const [showAllReviews, setShowAllReviews] = useState(false)
  const [showEnergyPacks, setShowEnergyPacks] = useState(false)
  const [isPlayingWelcome, setIsPlayingWelcome] = useState(false)
  const welcomeAudioRef = useRef<HTMLAudioElement | null>(null)

  const toggleWelcomeVoice = useCallback(() => {
    const charId = character?.id
    if (!charId) return
    const existing = welcomeAudioRef.current
    if (existing) {
      existing.pause()
      existing.src = ""
      welcomeAudioRef.current = null
    }
    if (isPlayingWelcome) {
      setIsPlayingWelcome(false)
      return
    }
    const audio = new Audio(`/api/v1/characters/${encodeURIComponent(charId)}/welcome-voice`)
    audio.onended = () => setIsPlayingWelcome(false)
    audio.onerror = () => setIsPlayingWelcome(false)
    welcomeAudioRef.current = audio
    setIsPlayingWelcome(true)
    void audio.play().catch(() => setIsPlayingWelcome(false))
  }, [character?.id, isPlayingWelcome])

  useEffect(() => () => {
    welcomeAudioRef.current?.pause()
  }, [])

  useEffect(() => {
    if (searchParams?.get("buy") === "energy") {
      setShowEnergyPacks(true)
    }
  }, [searchParams])
  const [showReviewForm, setShowReviewForm] = useState(false)
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewText, setReviewText] = useState("")
  const { user } = useAuth()
  const { openTelegramLink, shareUrl, showAlert } = useTelegram()
  const {
    reviews: apiReviews,
    ratingDistribution,
    pagination: reviewPagination,
  } = useCharacterReviews(character?.id ?? null)
  const { submitReview, isSubmitting: isSubmittingReview } = useSubmitReview(character?.id ?? "")
  const { voteReview } = useVoteReview()

  const handleBuyEnergy = useCallback(async (productId: string) => {
    if (!character?.id) return
    const result = await purchase(productId, character.id)
    if (result === "paid") {
      setShowEnergyPacks(false)
    }
  }, [purchase, character?.id])

  const handleShare = useCallback(async () => {
    const botUsername = character?.botUsername
    if (!botUsername) {
      await showAlert("This character doesn't have a connected bot yet — nothing to share.")
      return
    }

    // t.me/<botUsername> is the canonical share link — recipients tap it and
    // land directly in chat with the character bot.
    const botUrl = `https://t.me/${botUsername}`
    const text = character?.tagline
      ? `${character.name} — ${character.tagline}`
      : `Chat with ${character?.name ?? "this character"} on Telegram`

    // shareUrl uses Telegram's native /share/url flow which always works
    // inside the Mini App WebView (navigator.share does not).
    try {
      shareUrl(botUrl, text)
      return
    } catch {
      // fall through to clipboard
    }

    // Fallback for environments where shareUrl can't post the event (rare).
    try {
      await navigator.clipboard.writeText(botUrl)
      await showAlert(`Link copied: ${botUrl}`)
    } catch {
      await showAlert(`Share link: ${botUrl}`)
    }
  }, [character?.botUsername, character?.name, character?.tagline, shareUrl, showAlert])

  const handleFavorite = useCallback(async () => {
    const result = await toggleFavorite()
    if (result !== null) {
      // Optimistically update the local SWR cache
      mutate()
    }
  }, [toggleFavorite, mutate])

  const handleStartChat = useCallback(() => {
    if (character?.botUsername) {
      openTelegramLink(`https://t.me/${character.botUsername}`)
    }
  }, [character?.botUsername, openTelegramLink])

  // Loading
  if (isLoading) return <DetailSkeleton />

  // Error
  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center px-6">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-3" />
          <p className="text-muted-foreground mb-3">{t('detail.failedToLoad')}</p>
          <Link href="/catalog" className="text-primary text-sm hover:underline">
            {t('detail.backToCatalog')}
          </Link>
        </div>
      </div>
    )
  }

  // 404
  if (!character) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground mb-2">{t('detail.notFound')}</p>
          <Link href="/catalog" className="text-primary text-sm hover:underline">
            {t('detail.backToCatalog')}
          </Link>
        </div>
      </div>
    )
  }

  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)
  const isOnline = character.botStatus !== "OFFLINE"

  const ratingBars = (() => {
    const total = Object.values(ratingDistribution).reduce((s, c) => s + c, 0) || 1
    return [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      percent: Math.round(((ratingDistribution[stars] ?? 0) / total) * 100),
    }))
  })()

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Hero Section */}
      <div className={`relative h-48 bg-gradient-to-br ${gradient}`}>
        <div className="absolute inset-0 bg-gradient-to-t from-background to-transparent" />

        {/* Back Button */}
        <Link
          href="/catalog"
          className="absolute top-4 left-4 w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center z-10"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>

        {/* Action Buttons */}
        <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
          <button
            onClick={handleFavorite}
            disabled={isToggling}
            className="w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center disabled:opacity-50"
          >
            <Heart className={`w-4 h-4 transition-colors ${character.isFavorited ? "fill-destructive text-destructive" : ""}`} />
          </button>
          <button
            onClick={handleShare}
            className="w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>

        {/* Avatar */}
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2">
          {character.avatarUrl ? (
            <div className="relative">
              <img
                src={character.avatarUrl}
                alt={character.name}
                className="w-24 h-24 rounded-2xl object-cover ring-4 ring-background shadow-xl"
              />
              <div className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full ${isOnline ? "bg-success" : "bg-muted-foreground"} ring-2 ring-background`} />
            </div>
          ) : (
            <div className="relative">
              <div className={`w-24 h-24 rounded-2xl bg-gradient-to-br ${gradient} flex items-center justify-center ring-4 ring-background shadow-xl`}>
                <span className="text-3xl font-bold text-white/90">{initials}</span>
              </div>
              <div className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full ${isOnline ? "bg-success" : "bg-muted-foreground"} ring-2 ring-background`} />
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="px-4 pt-16 space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="flex items-center justify-center gap-2 mb-1">
            <h1 className="text-xl font-bold">{character.name}</h1>
            {character.isAgeRestricted && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-900/80 text-rose-200">18+</span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mb-0.5">
            @{character.creator.username}
            {character.creator.creatorVerified && (
              <span className="ml-1 text-primary" title={t('detail.verifiedCreator')}>✓</span>
            )}
          </p>
          <p className="text-sm text-muted-foreground/80 mb-2">{character.tagline}</p>

          <div className="flex items-center justify-center gap-3 mb-3">
            <div className="flex items-center gap-1 flex-wrap justify-center">
              {character.genres.map((g) => (
                <span
                  key={g}
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${genreColors[displayGenre(g)] || "bg-muted text-muted-foreground"}`}
                >
                  {displayGenre(g)}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <Star className="w-4 h-4 fill-warning text-warning" />
              <span className="font-semibold">{character.avgRating.toFixed(1)}</span>
              <span className="text-muted-foreground text-sm">({formatNumber(character.reviewCount)})</span>
            </div>
          </div>

          {/* Capabilities */}
          <div className="flex items-center justify-center gap-2">
            <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
              <MessageCircle className="w-3 h-3" />
              <span>{t('detail.capText')}</span>
            </div>
            {character.hasVoice ? (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
                <Mic className="w-3 h-3" />
                <span>{t('detail.capVoice')}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs text-muted-foreground">
                <Lock className="w-3 h-3" />
                <span>{t('detail.capVoice')}</span>
              </div>
            )}
            {character.hasPhoto ? (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
                <Camera className="w-3 h-3" />
                <span>{t('detail.capPhoto')}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs text-muted-foreground">
                <Lock className="w-3 h-3" />
                <span>{t('detail.capPhoto')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Description */}
        {character.description && (
          <div className="bg-card rounded-xl p-4">
            <p className="text-sm leading-relaxed">{character.description}</p>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2">
          <InfoCard icon={MessageCircle} label={t('detail.statTotalMessages')} value={formatNumber(character.totalMessages)} />
          <InfoCard icon={Users} label={t('detail.statActiveUsers')} value={formatNumber(character.totalUsers)} />
          <InfoCard icon={Heart} label={t('detail.statFavorites')} value={formatNumber(character.totalFavorites)} />
          <InfoCard icon={Globe} label={t('detail.statLanguages')} value={character.languages.map(displayLanguage).join(", ")} />
        </div>

        {/* Sample Conversation */}
        {character.welcomeMessage && (
          <div>
            <h3 className="text-sm font-semibold mb-2">{t('detail.welcomeMessage')}</h3>
            <div className="bg-card rounded-xl p-3 space-y-3">
              <div className="flex gap-2">
                {character.thumbnailUrl ? (
                  <img
                    src={character.thumbnailUrl}
                    alt={character.name}
                    className="w-6 h-6 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${gradient} flex items-center justify-center shrink-0`}>
                    <span className="text-[8px] font-bold text-white/90">{initials}</span>
                  </div>
                )}
                <div className="max-w-[85%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2 text-sm">
                  {character.welcomeMessage}
                </div>
              </div>
              {character.hasVoice && (
                <div className="flex gap-2">
                  <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${gradient} flex items-center justify-center shrink-0`}>
                    <span className="text-[8px] font-bold text-white/90">{initials}</span>
                  </div>
                  <div className="max-w-[80%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleWelcomeVoice}
                        className="w-6 h-6 rounded-full bg-secondary/20 flex items-center justify-center"
                      >
                        <Play className={`w-3 h-3 text-secondary ${isPlayingWelcome ? "" : "ml-0.5"}`} />
                      </button>
                      <div className="flex-1 h-4 flex items-center gap-0.5">
                        {[8, 12, 6, 14, 5, 15, 7, 10, 13, 9, 11, 4, 8, 14, 6, 12, 5, 10, 7, 13].map((h, j) => (
                          <div
                            key={j}
                            className="w-0.5 bg-secondary/60 rounded-full"
                            style={{ height: `${h}px` }}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] text-muted-foreground">0:04</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Reviews */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">{t('detail.reviews')}</h3>
            {character.reviewCount > 0 && (
              <button
                onClick={() => setShowAllReviews(!showAllReviews)}
                className="text-xs text-primary hover:underline"
              >
                {showAllReviews ? t('detail.showLess') : t('detail.seeAll')}
              </button>
            )}
          </div>

          {/* Rating Summary */}
          <div className="bg-card rounded-xl p-3 mb-3">
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div className="text-3xl font-bold">{character.avgRating.toFixed(1)}</div>
                <div className="flex items-center justify-center gap-0.5 mb-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className={`w-3 h-3 ${i < Math.round(character.avgRating) ? "fill-warning text-warning" : "text-muted"}`} />
                  ))}
                </div>
                <div className="text-[10px] text-muted-foreground">{formatNumber(character.reviewCount)} {t('detail.reviewsCount')}</div>
              </div>
              <div className="flex-1 space-y-1">
                {ratingBars.map((bar) => (
                  <div key={bar.stars} className="flex items-center gap-2">
                    <span className="text-[10px] w-3">{bar.stars}</span>
                    <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-warning rounded-full" style={{ width: `${bar.percent}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Review Cards */}
          {apiReviews.length > 0 && (
            <div className="space-y-2">
              {(showAllReviews ? apiReviews : apiReviews.slice(0, 2)).map((review) => (
                <ReviewCard
                  key={review.id}
                  name={review.user.username ?? review.user.firstName}
                  rating={review.rating}
                  text={review.text ?? ""}
                  time={new Date(review.createdAt).toLocaleDateString()}
                  helpful={review.helpfulCount}
                  onVote={(type) => voteReview(review.id, type === "up")}
                />
              ))}
            </div>
          )}

          {apiReviews.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">{t('detail.noReviews')}</p>
          )}

          {/* Submit Review */}
          {user && (
            <div className="mt-3">
              {!showReviewForm ? (
                <button
                  onClick={() => setShowReviewForm(true)}
                  className="w-full py-2 text-xs text-primary border border-primary/30 rounded-lg hover:bg-primary/10 transition-colors"
                >
                  {t('detail.writeReview')}
                </button>
              ) : (
                <div className="bg-card rounded-xl p-3 space-y-3">
                  <div className="flex items-center gap-1 justify-center">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button key={s} onClick={() => setReviewRating(s)}>
                        <Star className={`w-6 h-6 ${s <= reviewRating ? "fill-warning text-warning" : "text-muted"}`} />
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    placeholder={t('detail.reviewPlaceholder')}
                    rows={3}
                    className="w-full px-3 py-2 bg-muted rounded-lg text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowReviewForm(false)}
                      className="flex-1 py-2 text-xs text-muted-foreground bg-muted rounded-lg"
                    >
                      {t('detail.cancel')}
                    </button>
                    <button
                      onClick={async () => {
                        const ok = await submitReview(reviewRating, reviewText || undefined)
                        if (ok) {
                          setShowReviewForm(false)
                          setReviewText("")
                          setReviewRating(5)
                        }
                      }}
                      disabled={isSubmittingReview}
                      className="flex-1 py-2 text-xs font-medium bg-primary text-primary-foreground rounded-lg disabled:opacity-50"
                    >
                      {isSubmittingReview ? t('detail.submitting') : t('detail.submit')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Similar Characters */}
        {similarCharacters.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold mb-3">{t('detail.similarCharacters')}</h3>
            <div className="flex gap-3 overflow-x-auto scrollbar-hide -mx-4 px-4 pb-2">
              {similarCharacters.map((c) => (
                <SimilarCharacterCard key={c.id} character={c} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Energy Pack Picker */}
      {showEnergyPacks && products?.energy && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-end" onClick={() => setShowEnergyPacks(false)}>
          <div className="w-full bg-card rounded-t-2xl p-4 pb-8 safe-area-bottom" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold">{t('detail.buyMessagesFor').replace('{name}', character.name)}</h3>
              <button onClick={() => setShowEnergyPacks(false)} className="p-1 hover:bg-muted rounded-lg">
                <AlertCircle className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>

            {energyBalance && (
              <p className="text-xs text-muted-foreground mb-3">
                {t('detail.currentBalance').replace('{n}', String(energyBalance.totalAvailable))}
              </p>
            )}

            <div className="flex gap-2 mb-3">
              {products.energy.map((pack) => (
                <button
                  key={pack.id}
                  onClick={() => handleBuyEnergy(pack.id)}
                  disabled={isPurchasing}
                  className={`flex-1 p-3 rounded-xl border text-center transition-all disabled:opacity-50 ${
                    pack.bonusPercent >= 25 ? "bg-primary/10 border-primary" : "bg-background border-border"
                  }`}
                >
                  {pack.bonusPercent >= 25 && (
                    <span className="text-[9px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded font-medium">
                      {pack.bonusPercent >= 50 ? t('detail.packBest') : t('detail.packPopular')}
                    </span>
                  )}
                  <div className="text-lg font-bold mt-1">{pack.energyAmount}</div>
                  <div className="text-[10px] text-muted-foreground">{t('detail.packMessages')}</div>
                  <div className="text-xs text-primary font-medium mt-1">{pack.starsPrice} {t('detail.packStars')}</div>
                </button>
              ))}
            </div>

            {isPurchasing && (
              <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-2">
                <Loader2 className="w-3 h-3 animate-spin" />
                {t('detail.processingPayment')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fixed Bottom CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-md border-t border-border p-4 safe-area-bottom">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <div className="text-xs text-muted-foreground mb-0.5">
              {energyBalance ? t('detail.labelEnergy') : t('detail.labelAccess')}
            </div>
            <div className="text-sm font-semibold flex items-center gap-1">
              {energyBalance ? (
                <>
                  <Zap className="w-3.5 h-3.5 text-primary" />
                  <span>{energyBalance.totalAvailable}</span>
                  <button
                    onClick={() => setShowEnergyPacks(true)}
                    className="ml-1 text-xs text-primary hover:underline"
                  >
                    {t('detail.buyMore')}
                  </button>
                </>
              ) : character.accessLevel === "FREE" ? (
                <span className="text-success">{t('detail.free')}</span>
              ) : (
                <>
                  <span className="text-primary">{t('detail.plusOnly')}</span>
                  <Lock className="w-3 h-3 text-primary" />
                </>
              )}
            </div>
          </div>
          {character.botUsername ? (
            <button
              onClick={handleStartChat}
              className="flex-1 py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              <Send className="w-4 h-4" />
              {t('detail.startChatting')}
            </button>
          ) : (
            <div className="flex-1 py-3 rounded-xl bg-muted text-muted-foreground font-semibold text-sm flex items-center justify-center gap-2">
              <Zap className="w-4 h-4" />
              {t('detail.botNotConnected')}
            </div>
          )}
        </div>
      </div>

      {/* Discreet, not a primary action - but present. Reporting was
          impossible from the product before this. */}
      <div className="px-4 pb-24 pt-2">
        <button
          onClick={() => { setReportResult(null); setShowReport(true) }}
          className="text-xs text-muted-foreground hover:text-destructive transition-colors"
        >
          {t('detail.reportCta')}
        </button>
      </div>

      {/* Report sheet. POST /characters/:id/report has always existed; nothing
          ever called it, so the notice-and-action surface was unreachable. */}
      {showReport && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-end"
          onClick={() => setShowReport(false)}
        >
          <div
            className="w-full bg-card rounded-t-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{t('detail.reportTitle')}</h3>
              <button onClick={() => setShowReport(false)} className="p-1 hover:bg-muted rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            {reportResult ? (
              <p className="text-sm text-muted-foreground py-4 text-center">{reportResult}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {(["scam", "impersonation", "illegal", "spam", "other"] as ReportCategory[]).map((c) => (
                    <button
                      key={c}
                      onClick={() => setReportCategory(c)}
                      className={`py-2 px-3 rounded-lg text-xs transition-colors ${
                        reportCategory === c
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:bg-muted/80"
                      }`}
                    >
                      {t(`detail.reportReason.${c}`)}
                    </button>
                  ))}
                </div>

                <textarea
                  value={reportDetail}
                  onChange={(e) => setReportDetail(e.target.value)}
                  placeholder={t('detail.reportDetailPlaceholder')}
                  rows={3}
                  maxLength={2000}
                  className="w-full px-3 py-2 bg-muted rounded-lg text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                />

                <button
                  onClick={async () => {
                    const res = await report(reportCategory, reportDetail || undefined)
                    setReportResult(res.ok ? t('detail.reportThanks') : res.message ?? t('detail.reportFailed'))
                  }}
                  disabled={isReporting}
                  className="w-full py-2.5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50"
                >
                  {isReporting ? t('detail.submitting') : t('detail.reportSubmit')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
