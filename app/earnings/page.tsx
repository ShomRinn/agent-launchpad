"use client"

import { useState, memo, useCallback, useMemo } from "react"
import Link from "next/link"
import { useTranslation } from "@/lib/i18n"
import {
  Star,
  ArrowDownLeft,
  ChevronRight,
  TrendingUp,
  Zap,
  Users,
  MessageSquare,
  Clock,
  Download,
  Loader2,
  AlertCircle,
  Wallet,
  PieChart,
  BarChart3,
} from "lucide-react"
import { BottomNav } from "@/components/app-shell"
import { useAuth } from "@/lib/telegram/auth"
import { useTelegram } from "@/lib/telegram/provider"
import { useBackButton } from "@/lib/telegram/hooks"
import { useRouter } from "next/navigation"
import {
  useEarningsSummary,
  useCharacterEarnings,
  useEarningsHistory,
  useWithdrawals,
  useRequestWithdrawal,
  type CharacterEarnings,
  type EarningPeriod,
  type Withdrawal,
} from "@/hooks/use-earnings"

// ============================================================================
// SUMMARY CARDS
// ============================================================================

const SummaryCard = memo(function SummaryCard({
  summary,
  onWithdraw,
  isRequesting,
}: {
  summary: {
    totalEarned: number
    unpaidBalance: number
    pendingWithdrawal: number
    totalWithdrawn: number
    characterCount: number
    minWithdrawal: number
    payoutsEnabled: boolean
  }
  onWithdraw: () => void
  isRequesting: boolean
}) {
  const { t } = useTranslation()
  const belowMin = summary.unpaidBalance < summary.minWithdrawal
  // `payoutsEnabled` is false until the payout pipeline exists. Older API
  // responses omit it, so treat a missing value as enabled rather than
  // hiding a working button.
  const payoutsOpen = summary.payoutsEnabled !== false
  const canWithdraw = !isRequesting && !belowMin && payoutsOpen && summary.unpaidBalance > 0

  return (
    <div className="bg-gradient-to-br from-primary/20 to-secondary/20 rounded-2xl p-4 border border-primary/30">
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="text-xs text-muted-foreground">{t('earnings.availableToWithdraw')}</div>
          <div className="text-3xl font-bold flex items-center gap-1.5">
            {summary.unpaidBalance.toLocaleString()}
            <Star className="w-6 h-6 text-primary" />
          </div>
        </div>
        <button
          onClick={onWithdraw}
          disabled={!canWithdraw}
          className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center gap-2"
        >
          {isRequesting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Wallet className="w-4 h-4" />
          )}
          {t('earnings.withdraw')}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="bg-background/50 rounded-xl p-2.5 text-center">
          <div className="text-sm font-bold">{summary.totalEarned.toLocaleString()}</div>
          <div className="text-[10px] text-muted-foreground">{t('earnings.totalEarned')}</div>
        </div>
        <div className="bg-background/50 rounded-xl p-2.5 text-center">
          <div className="text-sm font-bold">{summary.totalWithdrawn.toLocaleString()}</div>
          <div className="text-[10px] text-muted-foreground">{t('earnings.withdrawn')}</div>
        </div>
        <div className="bg-background/50 rounded-xl p-2.5 text-center">
          <div className="text-sm font-bold">{summary.characterCount}</div>
          <div className="text-[10px] text-muted-foreground">{t('earnings.characters')}</div>
        </div>
      </div>

      {!payoutsOpen && (
        <div className="flex items-center gap-2 mt-3 text-xs text-muted-foreground">
          <Clock className="w-3 h-3" />
          {t('earnings.payoutsNotOpen')}
        </div>
      )}

      {payoutsOpen && belowMin && summary.unpaidBalance > 0 && (
        <div className="flex items-center gap-2 mt-3 text-xs text-muted-foreground">
          <AlertCircle className="w-3 h-3" />
          {(summary.minWithdrawal - summary.unpaidBalance).toLocaleString()} more {t('common.stars')} to reach the {summary.minWithdrawal.toLocaleString()}⭐ withdrawal minimum.
        </div>
      )}

      {summary.pendingWithdrawal > 0 && (
        <div className="flex items-center gap-2 mt-3 text-xs text-warning">
          <Clock className="w-3 h-3" />
          {t('earnings.withdrawalPending').replace('{n}', String(summary.pendingWithdrawal))}
        </div>
      )}
    </div>
  )
})

// ============================================================================
// CHARACTER EARNINGS TABLE
// ============================================================================

const CharacterEarningsTable = memo(function CharacterEarningsTable({
  earnings,
}: {
  earnings: CharacterEarnings[]
}) {
  const { t } = useTranslation()
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? earnings : earnings.slice(0, 5)

  if (earnings.length === 0) {
    return (
      <div className="bg-card rounded-2xl p-6 border border-border text-center">
        <PieChart className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
        <p className="text-sm text-muted-foreground">{t('earnings.noEarnings')}</p>
        <p className="text-xs text-muted-foreground mt-1">{t('earnings.publishToEarn')}</p>
      </div>
    )
  }

  const maxShare = Math.max(...earnings.map((e) => e.creatorShare))

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <div className="p-3 border-b border-border flex items-center justify-between">
        <h3 className="font-semibold text-sm">{t('earnings.perCharacter')}</h3>
      </div>

      <div className="divide-y divide-border">
        {visible.map((e) => {
          const barWidth = maxShare > 0 ? (e.creatorShare / maxShare) * 100 : 0

          return (
            <div key={e.characterId} className="px-3 py-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-sm font-medium truncate max-w-[60%] flex items-center gap-1.5 ${e.isDeleted ? "text-muted-foreground" : ""}`}>
                  {e.characterName}
                  {e.isDeleted && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-normal">
                      deleted
                    </span>
                  )}
                </span>
                <span className="text-sm font-bold flex items-center gap-1">
                  {e.creatorShare.toLocaleString()}
                  <Star className="w-3 h-3 text-primary" />
                </span>
              </div>

              {/* Earnings bar */}
              <div className="h-1.5 bg-muted rounded-full overflow-hidden mb-2">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-500"
                  style={{ width: `${barWidth}%` }}
                />
              </div>

              {/* Stats row */}
              <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-0.5">
                  <MessageSquare className="w-3 h-3" />
                  {e.messageCount.toLocaleString()} {t('earnings.msgs')}
                </span>
                <span className="flex items-center gap-0.5">
                  <Users className="w-3 h-3" />
                  {e.uniqueUsers} {t('earnings.users')}
                </span>
                <span>{t('earnings.gross')} {e.grossRevenue.toFixed(2)}</span>
                <span>{t('earnings.costs')} {(e.aiCosts + e.infraCosts).toFixed(2)}</span>
              </div>
            </div>
          )
        })}
      </div>

      {earnings.length > 5 && (
        <button
          onClick={() => setShowAll(!showAll)}
          className="w-full p-2 text-xs text-primary hover:bg-muted/50 transition-colors"
        >
          {showAll ? t('earnings.showLess') : t('earnings.showAll').replace('{n}', String(earnings.length))}
        </button>
      )}
    </div>
  )
})

// ============================================================================
// REVENUE TREND (simple bar chart from history data)
// ============================================================================

const RevenueTrend = memo(function RevenueTrend({
  history,
}: {
  history: EarningPeriod[]
}) {
  const { t } = useTranslation()
  // Aggregate by day
  const dailyData = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const entry of history) {
      const day = entry.periodStart.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + Number(entry.creatorShare));
    }

    // Last 14 days (or all if fewer)
    const sorted = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14);

    return sorted;
  }, [history])

  if (dailyData.length < 2) return null

  const maxVal = Math.max(...dailyData.map(([, v]) => v), 1)
  const total = dailyData.reduce((s, [, v]) => s + v, 0)

  return (
    <div className="bg-card rounded-2xl p-4 border border-border">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-sm">{t('earnings.trend')}</h3>
        <div className="flex items-center gap-1 text-xs text-success">
          <TrendingUp className="w-3 h-3" />
          {total.toLocaleString()} {t('common.stars')}
        </div>
      </div>

      <div className="flex items-end gap-1 h-20">
        {dailyData.map(([day, val]) => (
          <div
            key={day}
            className="flex-1 bg-primary/30 rounded-t-sm hover:bg-primary/50 transition-colors"
            style={{ height: `${Math.max(4, (val / maxVal) * 100)}%` }}
            title={`${day}: ${val} Stars`}
          />
        ))}
      </div>

      <div className="flex justify-between mt-1.5 text-[9px] text-muted-foreground">
        <span>{dailyData[0]?.[0]?.slice(5)}</span>
        <span>{dailyData[dailyData.length - 1]?.[0]?.slice(5)}</span>
      </div>
    </div>
  )
})

// ============================================================================
// WITHDRAWALS LIST
// ============================================================================

const WithdrawalsList = memo(function WithdrawalsList({
  withdrawals,
}: {
  withdrawals: Withdrawal[]
}) {
  const { t, language } = useTranslation()
  const [expanded, setExpanded] = useState(false)

  if (withdrawals.length === 0) return null

  const statusColor: Record<string, string> = {
    COMPLETED: "text-success",
    PENDING: "text-warning",
    FAILED: "text-destructive",
  }

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <ArrowDownLeft className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t('earnings.withdrawals')}</span>
        </div>
        <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-2">
          {withdrawals.map((w) => (
            <div key={w.id} className="flex items-center gap-3 py-2">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-muted">
                <Wallet className="w-4 h-4 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium">{w.amount.toLocaleString()} {t('common.stars')}</div>
                <div className="text-[10px] text-muted-foreground">
                  {new Date(w.createdAt).toLocaleDateString(language, {
                    month: "short", day: "numeric", year: "numeric",
                  })}
                </div>
              </div>
              <span className={`text-[10px] font-medium ${statusColor[w.status] ?? "text-muted-foreground"}`}>
                {w.status.charAt(0) + w.status.slice(1).toLowerCase()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

// ============================================================================
// EARNINGS HISTORY
// ============================================================================

const EarningsHistorySection = memo(function EarningsHistorySection({
  history,
}: {
  history: EarningPeriod[]
}) {
  const { t, language } = useTranslation()
  const [expanded, setExpanded] = useState(false)

  if (history.length === 0) return null

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t('earnings.dailyLog')}</span>
        </div>
        <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-2 max-h-80 overflow-y-auto">
          {history.map((e) => {
            const date = new Date(e.periodStart).toLocaleDateString(language, {
              month: "short", day: "numeric",
            })
            return (
              <div key={e.id} className="flex items-center gap-3 py-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium truncate">{e.character.name}</div>
                  <div className="text-[10px] text-muted-foreground">{date}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-medium flex items-center gap-1 justify-end">
                    +{Number(e.creatorShare).toLocaleString()}
                    <Star className="w-2.5 h-2.5 text-primary" />
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {e.messageCount} {t('earnings.msgs')}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
})

// ============================================================================
// EXPORT CSV
// ============================================================================

function useExportCSV(earnings: CharacterEarnings[]) {
  const { showAlert } = useTelegram()

  return useCallback(async () => {
    if (earnings.length === 0) return

    // Build CSV. Quote names so commas in display names don't break columns.
    const esc = (v: string | number) => {
      const s = String(v)
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const header = "Character,Gross Revenue,AI Costs,Infra Costs,Net Revenue,Your Share,Messages,Users"
    const rows = earnings
      .map((e) =>
        [e.characterName, e.grossRevenue, e.aiCosts, e.infraCosts, e.netRevenue, e.creatorShare, e.messageCount, e.uniqueUsers]
          .map(esc)
          .join(","),
      )
      .join("\n")
    const csv = `${header}\n${rows}`

    // Telegram's in-app browser blocks programmatic <a download> on most
    // platforms, so the canonical "click an invisible link" trick silently
    // does nothing. The Mini App API doesn't expose a file save either —
    // copying to the clipboard is the only path that works on every client
    // (mobile + desktop, Telegram + standalone browsers).
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(csv)
        copied = true
      }
    } catch {
      // Some WebViews reject clipboard writes without a user gesture even
      // though this IS a click handler. Fall through to the blob attempt.
    }

    // Best-effort blob download — works in standalone browsers and some
    // desktop Telegram builds. Appending to <body> is required for the click
    // event to fire on disconnected elements in certain WebViews.
    let downloaded = false
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `earnings-${new Date().toISOString().slice(0, 10)}.csv`
      a.style.display = "none"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      downloaded = true
    } catch {
      // ignore — clipboard path is the fallback
    }

    if (copied) {
      await showAlert(
        downloaded
          ? `Earnings CSV (${earnings.length} rows) downloaded and copied to clipboard.`
          : `Earnings CSV (${earnings.length} rows) copied to clipboard. Paste into Sheets or Excel.`,
      )
    } else if (downloaded) {
      await showAlert(`Earnings CSV (${earnings.length} rows) downloaded.`)
    } else {
      await showAlert("Couldn't export — your browser blocked both download and clipboard access.")
    }
  }, [earnings, showAlert])
}

// ============================================================================
// MAIN PAGE
// ============================================================================

export default function EarningsPage() {
  const { user } = useAuth()
  const router = useRouter()
  const { t } = useTranslation()

  useBackButton(() => router.push("/my-characters"))

  const { summary, isLoading: summaryLoading } = useEarningsSummary()
  const { earnings, isLoading: earningsLoading } = useCharacterEarnings()
  const { history } = useEarningsHistory()
  const { withdrawals } = useWithdrawals()
  const { requestWithdrawal, isRequesting } = useRequestWithdrawal()
  const exportCSV = useExportCSV(earnings)

  const handleWithdraw = useCallback(async () => {
    const success = await requestWithdrawal()
    if (success) {
      // SWR will revalidate automatically
    }
  }, [requestWithdrawal])

  if (!user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center px-6">
          <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground mb-3">{t('earnings.signIn')}</p>
          <Link href="/profile" className="text-primary text-sm hover:underline">
            {t('earnings.goToProfile')}
          </Link>
        </div>
      </div>
    )
  }

  const isLoading = summaryLoading || earningsLoading

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold font-heading">{t('earnings.title')}</h1>
          {earnings.length > 0 && (
            <button
              onClick={exportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {t('earnings.export')}
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Loading state */}
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {/* Summary */}
        {summary && !isLoading && (
          <SummaryCard
            summary={summary}
            onWithdraw={handleWithdraw}
            isRequesting={isRequesting}
          />
        )}

        {/* Revenue Trend */}
        {!isLoading && <RevenueTrend history={history} />}

        {/* Per-Character Earnings */}
        {!isLoading && <CharacterEarningsTable earnings={earnings} />}

        {/* Daily Earnings Log */}
        {!isLoading && <EarningsHistorySection history={history} />}

        {/* Withdrawals */}
        {!isLoading && <WithdrawalsList withdrawals={withdrawals} />}

        {/* Info */}
        {!isLoading && (
          <div className="bg-card rounded-2xl p-4 border border-border">
            <h3 className="font-semibold text-sm mb-2">{t('earnings.howItWorks')}</h3>
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li className="flex items-start gap-2">
                <Star className="w-3 h-3 text-primary shrink-0 mt-0.5" />
                {t('earnings.howItem1')}
              </li>
              <li className="flex items-start gap-2">
                <Zap className="w-3 h-3 text-primary shrink-0 mt-0.5" />
                {t('earnings.howItem2')}
              </li>
              <li className="flex items-start gap-2">
                <Wallet className="w-3 h-3 text-primary shrink-0 mt-0.5" />
                {t('earnings.howItem3')}
              </li>
            </ul>
          </div>
        )}
      </div>

      <BottomNav active="characters" />
    </div>
  )
}
