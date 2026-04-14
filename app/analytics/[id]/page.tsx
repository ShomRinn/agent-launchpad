"use client"

import { useState, useMemo } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { useTranslation } from "@/lib/i18n"
import {
  MessageSquare,
  Users,
  Star,
  Eye,
  TrendingUp,
  TrendingDown,
  BarChart3,
  Loader2,
  Edit3,
  AlertCircle,
  Heart,
  CreditCard,
  UserPlus,
  Clock,
  Activity,
} from "lucide-react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts"
import { useCharacterAnalytics } from "@/hooks/use-analytics"
import { useBackButton } from "@/lib/telegram/hooks"

// ============================================================================
// HELPERS
// ============================================================================

import type { ActivityItem } from "@/hooks/use-analytics"

type TimeRange = "24h" | "7d" | "30d" | "all"

function formatNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M"
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K"
  return String(n)
}

function timeAgo(timestamp: string): string {
  const diff = Date.now() - new Date(timestamp).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

// ============================================================================
// PAGE
// ============================================================================

export default function CharacterAnalyticsPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { t } = useTranslation()
  const [range, setRange] = useState<TimeRange>("7d")

  useBackButton(() => router.push("/my-characters"))

  const { analytics, realtime, ratingTrend, topUsers, growth, recentActivity, isLoading } =
    useCharacterAnalytics(id, range)

  const chartData = useMemo(() => {
    if (!analytics) return []
    return analytics.days.map((d) => ({
      date: d.date.slice(5), // MM-DD
      messages: d.messageCount,
      users: d.uniqueUsers,
      revenue: d.revenue,
    }))
  }, [analytics])

  const revenueChartData = useMemo(() => {
    if (!analytics) return []
    return analytics.days.map((d) => ({
      date: d.date.slice(5),
      revenue: d.revenue,
      aiCosts: d.aiCosts,
      infraCosts: d.infraCosts,
    }))
  }, [analytics])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!analytics) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <AlertCircle className="w-8 h-8 text-muted-foreground mb-3" />
        <p className="text-sm text-muted-foreground">{t('analytics.noData')}</p>
        <Link href="/my-characters" className="text-xs text-primary mt-2 hover:underline">
          {t('analytics.backToChars')}
        </Link>
      </div>
    )
  }

  const totals = analytics.totals
  const g = growth?.growth

  return (
    <div className="min-h-screen bg-background pb-8">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold font-heading truncate">{analytics.characterName}</h1>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Activity className="w-3 h-3 text-success" />
              {t('analytics.autoRefresh')}
            </div>
            <Link
              href={`/create?edit=${id}`}
              className="flex items-center gap-1 px-2.5 py-1 text-xs text-primary hover:bg-primary/10 rounded-lg transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {t('analytics.edit')}
            </Link>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Time Range Selector */}
        <div className="flex gap-1">
          {(["24h", "7d", "30d", "all"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`flex-1 py-1.5 text-xs rounded-lg transition-colors ${
                range === r
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {r === "all" ? "All" : r}
            </button>
          ))}
        </div>

        {/* Real-time Stats */}
        {realtime && (
          <div className="bg-card rounded-xl p-3 border border-primary/20">
            <div className="text-[10px] text-primary font-medium mb-2">{t('analytics.liveToday')}</div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div>
                <div className="text-sm font-bold">{formatNum(realtime.messagesToday)}</div>
                <div className="text-[10px] text-muted-foreground">{t('analytics.msgs')}</div>
              </div>
              <div>
                <div className="text-sm font-bold">{realtime.activeUsersToday}</div>
                <div className="text-[10px] text-muted-foreground">{t('analytics.active')}</div>
              </div>
              <div>
                <div className="text-sm font-bold">{formatNum(realtime.viewsToday)}</div>
                <div className="text-[10px] text-muted-foreground">{t('analytics.views')}</div>
              </div>
              <div>
                <div className="text-sm font-bold">{realtime.uniqueViewersToday}</div>
                <div className="text-[10px] text-muted-foreground">{t('analytics.visitors')}</div>
              </div>
            </div>
          </div>
        )}

        {/* Key Metrics */}
        <div className="grid grid-cols-2 gap-2">
          <MetricCard
            icon={<MessageSquare className="w-4 h-4" />}
            label={t('analytics.metricMessages')}
            value={formatNum(totals.messages)}
            change={g?.messages}
          />
          <MetricCard
            icon={<Users className="w-4 h-4" />}
            label={t('analytics.metricUniqueUsers')}
            value={formatNum(totals.uniqueUsers)}
            change={g?.uniqueUsers}
          />
          <MetricCard
            icon={<Star className="w-4 h-4" />}
            label={t('analytics.metricRevenue')}
            value={`${formatNum(totals.revenue)} ${t('common.stars')}`}
            change={g?.revenue}
          />
          <MetricCard
            icon={<Heart className="w-4 h-4" />}
            label={t('analytics.metricFavorites')}
            value={formatNum(totals.favorites)}
          />
        </div>

        {/* Message Trend Chart */}
        {chartData.length > 1 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.messageTrend')}</h3>
            <div className="h-[140px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorMsg" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="oklch(0.65 0.12 185)" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="oklch(0.65 0.12 185)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: "oklch(0.65 0.01 260)" }}
                  />
                  <YAxis hide />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "oklch(0.17 0.01 260)",
                      border: "1px solid oklch(0.28 0.01 260)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="messages"
                    stroke="oklch(0.65 0.12 185)"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorMsg)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* User Growth Chart */}
        {chartData.length > 1 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.userGrowth')}</h3>
            <div className="h-[120px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: "oklch(0.65 0.01 260)" }}
                  />
                  <YAxis hide />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "oklch(0.17 0.01 260)",
                      border: "1px solid oklch(0.28 0.01 260)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="users" fill="oklch(0.65 0.15 270)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Revenue Breakdown Chart */}
        {revenueChartData.length > 1 && totals.revenue > 0 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.revenueVsCosts')}</h3>
            <div className="h-[120px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueChartData}>
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: "oklch(0.65 0.01 260)" }}
                  />
                  <YAxis hide />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "oklch(0.17 0.01 260)",
                      border: "1px solid oklch(0.28 0.01 260)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="revenue" stackId="a" fill="oklch(0.65 0.12 185)" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="aiCosts" stackId="b" fill="oklch(0.60 0.10 25)" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="infraCosts" stackId="b" fill="oklch(0.50 0.08 25)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex gap-4 mt-2 text-[10px] text-muted-foreground">
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full" style={{ background: "oklch(0.65 0.12 185)" }} />
                {t('analytics.legendRevenue')}
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full" style={{ background: "oklch(0.60 0.10 25)" }} />
                {t('analytics.legendAiCosts')}
              </div>
              <div className="flex items-center gap-1">
                <div className="w-2 h-2 rounded-full" style={{ background: "oklch(0.50 0.08 25)" }} />
                {t('analytics.legendInfra')}
              </div>
            </div>
          </div>
        )}

        {/* Rating Distribution */}
        {ratingTrend && ratingTrend.totalReviews > 0 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-medium text-muted-foreground">{t('analytics.ratingDistribution')}</h3>
              <div className="flex items-center gap-1">
                <Star className="w-3.5 h-3.5 text-warning fill-warning" />
                <span className="text-sm font-bold">
                  {ratingTrend.recentAvg > 0 ? ratingTrend.recentAvg.toFixed(1) : "-"}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  ({ratingTrend.totalReviews})
                </span>
              </div>
            </div>
            <div className="space-y-1.5">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = ratingTrend.distribution[star] ?? 0
                const pct = ratingTrend.totalReviews > 0
                  ? (count / ratingTrend.totalReviews) * 100
                  : 0
                return (
                  <div key={star} className="flex items-center gap-2">
                    <span className="text-[10px] text-muted-foreground w-3 text-right">{star}</span>
                    <Star className="w-3 h-3 text-warning fill-warning" />
                    <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-warning rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-muted-foreground w-6 text-right">{count}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Top Users */}
        {topUsers.length > 0 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.topUsers')}</h3>
            <div className="space-y-2">
              {topUsers.map((user, i) => {
                const maxMsgs = topUsers[0]?.messageCount ?? 1
                const pct = (user.messageCount / maxMsgs) * 100
                return (
                  <div key={user.userId} className="flex items-center gap-3">
                    <span className="text-[10px] text-muted-foreground w-4">{i + 1}</span>
                    <span className="text-xs font-mono flex-1 truncate">
                      {user.username ? `@${user.username}` : user.userId.slice(0, 10)}
                    </span>
                    <span className="text-xs text-muted-foreground">{user.messageCount}</span>
                    <div className="w-16 h-1.5 bg-muted rounded-full">
                      <div
                        className="h-full bg-secondary rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Cost Summary */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.costSummary')}</h3>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('analytics.grossRevenue')}</span>
              <span className="font-medium">{formatNum(totals.revenue)} {t('common.stars')}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('analytics.aiCosts')}</span>
              <span className="text-destructive">-{formatNum(totals.aiCosts)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('analytics.infraCosts')}</span>
              <span className="text-destructive">-{formatNum(totals.infraCosts)}</span>
            </div>
            <div className="border-t border-border pt-2 flex justify-between text-sm">
              <span className="font-medium">{t('analytics.netRevenue')}</span>
              <span className="font-bold text-primary">
                {formatNum(Math.max(0, totals.revenue - totals.aiCosts - totals.infraCosts))} {t('common.stars')}
              </span>
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        {recentActivity.length > 0 && (
          <div className="bg-card rounded-xl p-4 border border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-3">{t('analytics.recentActivity')}</h3>
            <div className="space-y-2.5">
              {recentActivity.slice(0, 10).map((item, i) => (
                <ActivityRow key={`${item.type}-${item.timestamp}-${i}`} item={item} />
              ))}
            </div>
          </div>
        )}

        {/* Quick Links */}
        <div className="flex gap-2">
          <Link
            href="/earnings"
            className="flex-1 bg-card rounded-xl p-3 border border-border text-center hover:border-primary/30 transition-colors"
          >
            <BarChart3 className="w-4 h-4 mx-auto mb-1 text-primary" />
            <div className="text-xs">{t('analytics.quickEarnings')}</div>
          </Link>
          <Link
            href={`/create?edit=${id}`}
            className="flex-1 bg-card rounded-xl p-3 border border-border text-center hover:border-primary/30 transition-colors"
          >
            <Edit3 className="w-4 h-4 mx-auto mb-1 text-primary" />
            <div className="text-xs">{t('analytics.quickEdit')}</div>
          </Link>
          <Link
            href={`/catalog/${id}`}
            className="flex-1 bg-card rounded-xl p-3 border border-border text-center hover:border-primary/30 transition-colors"
          >
            <Eye className="w-4 h-4 mx-auto mb-1 text-primary" />
            <div className="text-xs">{t('analytics.quickView')}</div>
          </Link>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// COMPONENTS
// ============================================================================

function MetricCard({
  icon,
  label,
  value,
  change,
}: {
  icon: React.ReactNode
  label: string
  value: string
  change?: number
}) {
  return (
    <div className="bg-card rounded-xl p-3 border border-border">
      <div className="flex items-center justify-between mb-1">
        <span className="text-muted-foreground">{icon}</span>
        {change !== undefined && change !== 0 && (
          <div
            className={`flex items-center gap-0.5 text-[10px] ${
              change > 0 ? "text-success" : "text-destructive"
            }`}
          >
            {change > 0 ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            {change > 0 ? "+" : ""}
            {change}%
          </div>
        )}
      </div>
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  )
}

const activityIcons: Record<string, { icon: React.ReactNode; color: string }> = {
  review: { icon: <Star className="w-3.5 h-3.5" />, color: "text-warning" },
  payment: { icon: <CreditCard className="w-3.5 h-3.5" />, color: "text-primary" },
  new_user: { icon: <UserPlus className="w-3.5 h-3.5" />, color: "text-success" },
  favorite: { icon: <Heart className="w-3.5 h-3.5" />, color: "text-destructive" },
}

function ActivityRow({ item }: { item: ActivityItem }) {
  const { t } = useTranslation()
  const config = activityIcons[item.type] ?? activityIcons.new_user

  function getLabel(type: string, details: Record<string, unknown>): string {
    switch (type) {
      case "review":
        return t('analytics.activityReview').replace('{n}', String(details.rating))
      case "payment": {
        const amount = details.energy ?? details.stars
        const unit = details.energy ? "energy" : "stars"
        return t('analytics.activityPayment').replace('{n}', String(amount)).replace('{unit}', unit)
      }
      case "new_user":
        return t('analytics.activityNewUser')
      case "favorite":
        return t('analytics.activityFavorite')
      default:
        return t('analytics.activityNewUser')
    }
  }

  return (
    <div className="flex items-center gap-3">
      <div className={`${config.color} shrink-0`}>{config.icon}</div>
      <div className="flex-1 min-w-0">
        <div className="text-xs truncate">
          <span className="font-medium">
            {item.username ? `@${item.username}` : "User"}
          </span>{" "}
          <span className="text-muted-foreground">{getLabel(item.type, item.details)}</span>
        </div>
        {item.type === "review" && typeof item.details.text === "string" && (
          <p className="text-[10px] text-muted-foreground truncate mt-0.5">
            &ldquo;{item.details.text}&rdquo;
          </p>
        )}
      </div>
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground shrink-0">
        <Clock className="w-3 h-3" />
        {timeAgo(item.timestamp)}
      </div>
    </div>
  )
}
