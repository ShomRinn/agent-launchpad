"use client"

import { useState, memo, useMemo, useCallback } from "react"
import Link from "next/link"
import useSWR, { mutate as globalMutate } from "swr"
import {
  Plus,
  MessageSquare,
  Mic,
  Camera,
  Users,
  Star,
  BarChart3,
  Settings,
  TrendingUp,
  MoreHorizontal,
  Edit3,
  Trash2,
  ExternalLink,
  AlertCircle,
  Loader2,
} from "lucide-react"
import { BottomNav, gradients } from "@/components/app-shell"
import { useTranslation } from "@/lib/i18n"
import { apiClient } from "@/lib/telegram/api"
import { useAuth } from "@/lib/telegram/auth"
import { useEarningsSummary } from "@/hooks/use-earnings"

// ============================================================================
// TYPES & FETCHER
// ============================================================================

interface MyCharacter {
  id: string
  name: string
  tagline: string
  avatarUrl: string | null
  thumbnailUrl: string | null
  gradientIndex: number
  status: string
  accessLevel: string
  visibility: string
  avgRating: number
  reviewCount: number
  totalMessages: number
  totalUsers: number
  totalRevenue: number
  hasVoice: boolean
  hasPhoto: boolean
  botStatus: string
  createdAt: string
  publishedAt: string | null
}

async function fetchMyCharacters(): Promise<{ characters: MyCharacter[] }> {
  const res = await apiClient.get<{ characters: MyCharacter[] }>('/characters/my')
  if (!res.data) throw new Error('No data')
  return res.data
}

function formatNumber(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M"
  if (n >= 1000) return (n / 1000).toFixed(1) + "K"
  return String(n)
}

function getInitials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join("")
}

function mapStatus(status: string, _botStatus: string): "online" | "review" | "draft" | "paused" {
  // Only DRAFT/UNPUBLISHED characters are "drafts". A PUBLISHED character whose
  // bot instance happens to be OFFLINE is still published — previously this
  // function mislabeled it as a draft because of an `&& botStatus !== "OFFLINE"`
  // guard, which is what made already-published characters keep showing
  // "Continue editing" on My Characters.
  if (status === "PUBLISHED") return "online"
  if (status === "IN_REVIEW") return "review"
  if (status === "PAUSED") return "paused"
  return "draft"
}

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================

const StatsSummary = memo(function StatsSummary({
  characters,
  totalEarned,
}: {
  characters: MyCharacter[]
  totalEarned: number
}) {
  const { t } = useTranslation()
  const totalMessages = characters.reduce((s, c) => s + c.totalMessages, 0)
  const avgRating = characters.length > 0
    ? characters.reduce((s, c) => s + c.avgRating, 0) / characters.filter(c => c.avgRating > 0).length || 0
    : 0

  const stats = [
    { label: t('myChars.characters'), value: String(characters.length) },
    { label: t('myChars.totalMessages'), value: formatNumber(totalMessages) },
    { label: t('myChars.starsEarned'), value: formatNumber(totalEarned) },
    { label: t('myChars.avgRating'), value: avgRating > 0 ? avgRating.toFixed(1) : "-" },
  ]

  return (
    <div className="bg-card rounded-xl p-4 border-l-4 border-primary">
      <div className="grid grid-cols-4 gap-3">
        {stats.map((stat) => (
          <div key={stat.label} className="text-center">
            <div className="text-lg font-bold">{stat.value}</div>
            <div className="text-[10px] text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>
    </div>
  )
})

const CharacterCard = memo(function CharacterCard({ character, onDelete }: { character: MyCharacter; onDelete: (id: string) => void }) {
  const { t } = useTranslation()
  const [showMenu, setShowMenu] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const displayStatus = mapStatus(character.status, character.botStatus)
  const gradient = gradients[character.gradientIndex % gradients.length]
  const initials = getInitials(character.name)

  return (
    <div className={`bg-card rounded-xl border transition-colors ${
      displayStatus === "review" ? "border-warning/30 opacity-80" : "border-border hover:border-primary/30"
    }`}>
      <div className="p-4">
        <div className="flex items-start gap-3">
          {character.thumbnailUrl ? (
            <img
              src={character.thumbnailUrl}
              alt={character.name}
              className="w-14 h-14 rounded-xl object-cover shrink-0"
            />
          ) : (
            <div className={`w-14 h-14 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center shrink-0`}>
              <span className="text-xl font-bold text-white">{initials}</span>
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="font-semibold text-sm truncate">{character.name}</h3>
              <div className={`w-2 h-2 rounded-full shrink-0 ${
                displayStatus === "online" ? "bg-success" :
                displayStatus === "review" ? "bg-warning" : "bg-muted-foreground"
              }`} />
              <span className={`text-[10px] ${
                displayStatus === "online" ? "text-success" :
                displayStatus === "review" ? "text-warning" : "text-muted-foreground"
              }`}>
                {displayStatus === "online" ? t('myChars.online') :
                 displayStatus === "review" ? t('myChars.inReview') :
                 displayStatus === "paused" ? t('myChars.paused') : t('myChars.draft')}
              </span>
            </div>

            {displayStatus === "review" ? (
              <div className="flex items-center gap-1 text-warning text-xs">
                <AlertCircle className="w-3 h-3" />
                <span>{t('myChars.pendingReview')}</span>
              </div>
            ) : displayStatus === "draft" ? (
              <Link href={`/create?edit=${character.id}`} className="text-xs text-primary hover:underline">
                {t('myChars.continueEditing')}
              </Link>
            ) : (
              <>
                <div className="flex items-center gap-3 mb-2">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <MessageSquare className="w-3 h-3" />
                    {formatNumber(character.totalMessages)}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Users className="w-3 h-3" />
                    {formatNumber(character.totalUsers)}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-primary">
                    <Star className="w-3 h-3" />
                    {formatNumber(Number(character.totalRevenue))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="w-5 h-5 rounded bg-muted flex items-center justify-center" title="Text">
                    <MessageSquare className="w-3 h-3 text-muted-foreground" />
                  </div>
                  {character.hasVoice && (
                    <div className="w-5 h-5 rounded bg-secondary/20 flex items-center justify-center" title="Voice">
                      <Mic className="w-3 h-3 text-secondary" />
                    </div>
                  )}
                  {character.hasPhoto && (
                    <div className="w-5 h-5 rounded bg-secondary/20 flex items-center justify-center" title="Photo">
                      <Camera className="w-3 h-3 text-secondary" />
                    </div>
                  )}
                  <div className="flex items-center gap-0.5 ml-2 text-[10px] text-muted-foreground">
                    <Star className="w-2.5 h-2.5 fill-warning text-warning" />
                    {character.avgRating > 0 ? character.avgRating.toFixed(1) : "-"}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="relative">
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center transition-colors"
            >
              <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
            </button>

            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 top-8 z-50 w-40 bg-card rounded-xl border border-border shadow-lg overflow-hidden">
                  <Link
                    href={`/create?edit=${character.id}`}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                    {t('myChars.edit')}
                  </Link>
                  <Link
                    href={`/analytics/${character.id}`}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors"
                  >
                    <BarChart3 className="w-4 h-4" />
                    {t('myChars.analytics')}
                  </Link>
                  <Link
                    href={`/catalog/${character.id}`}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {t('myChars.viewInCatalog')}
                  </Link>
                  <div className="border-t border-border" />
                  {confirmDelete ? (
                    <button
                      onClick={() => { setShowMenu(false); onDelete(character.id) }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive bg-destructive/10 font-medium"
                    >
                      <Trash2 className="w-4 h-4" />
                      {t('myChars.confirmDelete')}
                    </button>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      {t('myChars.delete')}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
})

const EarningsOverview = memo(function EarningsOverview({ totalEarned }: { totalEarned: number }) {
  const { t } = useTranslation()
  return (
    <Link
      href="/earnings"
      className="block bg-gradient-to-br from-primary/20 to-secondary/20 rounded-xl p-4 border border-primary/30 hover:border-primary/50 transition-colors"
    >
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-xs text-muted-foreground">{t('myChars.totalEarnings')}</div>
          <div className="text-2xl font-bold flex items-center gap-1">
            {totalEarned.toLocaleString()} <Star className="w-5 h-5 text-primary" />
          </div>
        </div>
        <span className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium">
          {t('myChars.viewDetails')}
        </span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BarChart3 className="w-3 h-3" />
        <span>{t('myChars.tapForDashboard')}</span>
      </div>
    </Link>
  )
})

const CreatorTips = memo(function CreatorTips() {
  const { t } = useTranslation()
  return (
    <div className="bg-card rounded-xl p-4 border border-border">
      <h3 className="font-semibold text-sm mb-2">{t('myChars.creatorTips')}</h3>
      <ul className="space-y-2 text-xs text-muted-foreground">
        <li className="flex items-start gap-2">
          <span className="text-primary">1.</span>
          {t('myChars.tip1')}
        </li>
        <li className="flex items-start gap-2">
          <span className="text-primary">2.</span>
          {t('myChars.tip2')}
        </li>
        <li className="flex items-start gap-2">
          <span className="text-primary">3.</span>
          {t('myChars.tip3')}
        </li>
      </ul>
    </div>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function MyCharactersPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { data, isLoading, mutate } = useSWR(
    user ? '/characters/my' : null,
    fetchMyCharacters,
    { revalidateOnFocus: true },
  )
  const { summary } = useEarningsSummary()

  const characters = data?.characters ?? []
  const totalEarned = summary?.totalEarned ?? 0

  const handleDelete = useCallback(async (id: string) => {
    try {
      await apiClient.delete(`/characters/${id}`)
      // Refresh My Characters AND every catalog list (catalog uses
      // useSWRInfinite, whose keys are wrapped as `$inf$"/characters?..."`,
      // so a string `.includes()` filter is required to match them).
      mutate()
      globalMutate(
        (key) =>
          typeof key === "string" &&
          (key.includes("/characters/trending") ||
            key.includes("/characters?") ||
            key === "/characters"),
        undefined,
        { revalidate: true },
      )
    } catch {
      // silently fail
    }
  }, [mutate])

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold font-heading">{t('myChars.title')}</h1>
          <Link
            href="/create"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            {t('myChars.create')}
          </Link>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {!isLoading && (
          <>
            <StatsSummary characters={characters} totalEarned={totalEarned} />
            <EarningsOverview totalEarned={totalEarned} />

            <div>
              <h2 className="font-semibold text-sm mb-3">{t('myChars.yourCharacters')}</h2>
              {characters.length > 0 ? (
                <div className="space-y-3">
                  {characters.map((character) => (
                    <CharacterCard key={character.id} character={character} onDelete={handleDelete} />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {t('myChars.noCharacters')}
                </p>
              )}
            </div>

            <Link
              href="/create"
              className="block w-full border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-primary/50 hover:bg-card/50 transition-colors"
            >
              <div className="w-12 h-12 rounded-xl bg-muted mx-auto mb-2 flex items-center justify-center">
                <Plus className="w-6 h-6 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">{t('myChars.createAnother')}</p>
            </Link>

            <CreatorTips />
          </>
        )}
      </div>

      <BottomNav active="characters" />
    </div>
  )
}
