"use client"

import { useState, memo, useCallback } from "react"
import { useSettings } from "@/lib/settings"
import { useTranslation } from "@/lib/i18n"
import Link from "next/link"
import {
  User,
  Zap,
  Check,
  ChevronRight,
  Globe,
  Bell,
  Shield,
  Palette,
  Sparkles,
  Star,
  FileText,
  HelpCircle,
  Gift,
  Loader2,
  CreditCard,
  Crown,
  ShieldAlert,
} from "lucide-react"
import { BottomNav } from "@/components/app-shell"
import { apiClient } from "@/lib/telegram/api"
import { useAuth } from "@/lib/telegram/auth"
import { useTelegram } from "@/lib/telegram/provider"
import {
  usePaymentProducts,
  usePlusStatus,
  usePurchase,
  useCancelSubscription,
  usePaymentHistory,
  type EnergyProduct,
  type SubscriptionProduct,
} from "@/hooks/use-payments"
import { useEarningsSummary } from "@/hooks/use-earnings"
import { dailyEnergyLimit } from '@/lib/energy'

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================

const EnergyBar = memo(function EnergyBar({
  dailyRemaining,
  bonusEnergy,
  dailyMax,
  isPlusUser,
  resetLabel,
}: {
  dailyRemaining: number
  bonusEnergy: number
  dailyMax: number
  isPlusUser: boolean
  resetLabel: string
}) {
  const { t } = useTranslation()
  const total = dailyRemaining + bonusEnergy
  const totalMax = dailyMax + bonusEnergy
  const percentage = totalMax > 0 ? Math.min(100, (total / totalMax) * 100) : 0

  return (
    <div className="bg-card rounded-2xl p-4 border border-border">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">{t('profile.todaysMessages')}</span>
        {isPlusUser && (
          <span className="text-xs bg-primary/20 text-primary px-2 py-0.5 rounded-full font-medium">
            {t('profile.plusMember')}
          </span>
        )}
      </div>

      <div className="h-4 bg-muted rounded-full overflow-hidden mb-2">
        <div
          className="h-full rounded-full bg-gradient-to-r from-primary/80 to-primary transition-all duration-500"
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="text-xs text-muted-foreground">
        {total} {t('profile.energyAvailable')}
        {bonusEnergy > 0 && (
          <span className="ml-1 text-[10px] opacity-70">
            ({dailyRemaining} {t('profile.energyDailyShort')} + {bonusEnergy} {t('profile.energyBonusShort')})
          </span>
        )}
      </div>

      <p className="text-[10px] text-muted-foreground text-center mt-3">
        {resetLabel}
      </p>
    </div>
  )
})

const PlusStatusCard = memo(function PlusStatusCard({
  daysRemaining,
  expiresAt,
  autoRenew,
  onCancel,
  isCancelling,
}: {
  daysRemaining: number
  expiresAt: string
  autoRenew: boolean
  onCancel: () => void
  isCancelling: boolean
}) {
  const { t, language } = useTranslation()
  const expDate = new Date(expiresAt).toLocaleDateString(language, {
    month: "short", day: "numeric", year: "numeric",
  })

  return (
    <div className="bg-gradient-to-br from-primary/20 to-secondary/20 rounded-2xl p-4 border border-primary/30">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
          <Crown className="w-4 h-4 text-primary-foreground" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-sm">{t('profile.plusStatus.title')}</h3>
          <p className="text-xs text-muted-foreground">
            {daysRemaining} {t('profile.plusStatus.daysLeft')} — {t('profile.plusStatus.expires')} {expDate}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          {t('profile.plusStatus.autoRenew')}: {autoRenew ? t('profile.plusStatus.on') : t('profile.plusStatus.off')}
        </span>
        {autoRenew && (
          <button
            onClick={onCancel}
            disabled={isCancelling}
            className="text-destructive hover:underline disabled:opacity-50"
          >
            {isCancelling ? t('profile.plusStatus.cancelling') : t('profile.plusStatus.cancelRenewal')}
          </button>
        )}
      </div>
    </div>
  )
})

const SubscriptionTiersSection = memo(function SubscriptionTiersSection({
  tiers,
  onSubscribe,
  isPurchasing,
}: {
  tiers: SubscriptionProduct[]
  onSubscribe: (productId: string) => void
  isPurchasing: boolean
}) {
  const { t } = useTranslation()
  if (tiers.length === 0) return null

  return (
    <div>
      <h3 className="font-semibold text-sm mb-2">{t('profile.plusPromo.title')}</h3>
      <p className="text-xs text-muted-foreground mb-3">
        {t('profile.plusPromo.benefit1')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {tiers.map((tier) => (
          <button
            key={tier.id}
            onClick={() => onSubscribe(tier.id)}
            disabled={isPurchasing}
            className={`relative p-3 rounded-xl border text-left transition-all hover:border-primary/50 disabled:opacity-50 ${
              tier.popular
                ? "bg-primary/10 border-primary"
                : "bg-card border-border"
            }`}
          >
            {tier.popular && (
              <span className="absolute top-2 right-2 text-[9px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded font-medium">
                {t('profile.popular')}
              </span>
            )}
            <div className="text-sm font-bold">{tier.label}</div>
            <div className="text-lg font-bold mt-1">
              {tier.energyAmount.toLocaleString()}
              <span className="text-[10px] font-normal text-muted-foreground ml-1">⚡/mo</span>
            </div>
            <div className="text-xs text-primary font-medium mt-1">
              {tier.starsPrice} {t('common.stars')}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
})

const MessagePacksSection = memo(function MessagePacksSection({
  packs,
  onPurchase,
  isPurchasing,
}: {
  packs: EnergyProduct[]
  onPurchase: (productId: string) => void
  isPurchasing: boolean
}) {
  const { t } = useTranslation()

  return (
    <div>
      <h3 className="font-semibold text-sm mb-3">{t('profile.messagePacks')}</h3>
      <p className="text-xs text-muted-foreground mb-3">
        {t('profile.messagePacks.subtitle')}
      </p>
      <div className="flex gap-2">
        {packs.map((pack) => (
          <button
            key={pack.id}
            onClick={() => onPurchase(pack.id)}
            disabled={isPurchasing}
            className={`flex-1 p-3 rounded-xl border text-center transition-all hover:border-primary/50 disabled:opacity-50 ${
              pack.bonusPercent >= 25 ? "bg-primary/10 border-primary" : "bg-card border-border"
            }`}
          >
            {pack.bonusPercent >= 25 && (
              <span className="text-[9px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded font-medium">
                {pack.bonusPercent >= 50 ? t('profile.best') : t('profile.popular')}
              </span>
            )}
            <div className="text-lg font-bold mt-1">{pack.energyAmount}</div>
            <div className="text-[10px] text-muted-foreground">{t('profile.messages')}</div>
            <div className="text-xs text-primary font-medium mt-1">{pack.starsPrice} {t('common.stars')}</div>
          </button>
        ))}
      </div>
    </div>
  )
})

const CreatorStarsSection = memo(function CreatorStarsSection() {
  const { t } = useTranslation()
  const { summary } = useEarningsSummary()
  const balance = summary?.unpaidBalance ?? 0

  return (
    <Link
      href="/earnings"
      className="block bg-card rounded-2xl p-4 border border-primary/30 hover:border-primary/50 transition-colors"
    >
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
          <Star className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1">
          <div className="text-xl font-bold flex items-center gap-1">
            {balance.toLocaleString()} <span className="text-base">{t('common.stars')}</span>
          </div>
          <div className="text-xs text-muted-foreground">{t('profile.creatorEarnings')}</div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground" />
      </div>
      <p className="text-[10px] text-muted-foreground">{t('profile.tapForDashboard')}</p>
    </Link>
  )
})

const PaymentHistorySection = memo(function PaymentHistorySection() {
  const { t, language } = useTranslation()
  const { transactions, isLoading } = usePaymentHistory(10)
  const [expanded, setExpanded] = useState(false)

  if (isLoading || transactions.length === 0) return null

  const typeLabel: Record<string, string> = {
    ENERGY_PURCHASE: t('profile.paymentType.energy'),
    PLUS_SUBSCRIPTION: t('profile.paymentType.plus'),
  }

  const statusColor: Record<string, string> = {
    COMPLETED: "text-success",
    PENDING: "text-warning",
    FAILED: "text-destructive",
    REFUNDED: "text-muted-foreground",
  }

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t('profile.paymentHistory')}</span>
        </div>
        <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-2">
          {transactions.map((tx) => (
            <div key={tx.id} className="flex items-center gap-3 py-2">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-muted">
                {tx.type === "PLUS_SUBSCRIPTION" ? (
                  <Crown className="w-4 h-4 text-primary" />
                ) : (
                  <Zap className="w-4 h-4 text-primary" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium">
                  {typeLabel[tx.type] || tx.type}
                  {tx.energyAmount ? ` — ${tx.energyAmount} ${t('profile.msgs')}` : ""}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {new Date(tx.createdAt).toLocaleDateString(language, {
                    month: "short", day: "numeric",
                  })}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-medium">{tx.starsAmount} {t('common.stars')}</div>
                <div className={`text-[10px] ${statusColor[tx.status] || "text-muted-foreground"}`}>
                  {tx.status.charAt(0) + tx.status.slice(1).toLowerCase()}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "ru", label: "Русский" },
  { code: "es", label: "Español" },
  { code: "de", label: "Deutsch" },
  { code: "fr", label: "Français" },
  { code: "ja", label: "日本語" },
  { code: "zh", label: "中文" },
  { code: "ko", label: "한국어" },
]

function SettingsSection() {
  const { user, refreshUser } = useAuth()
  const { t } = useTranslation()
  const { theme, setTheme, language, setLanguage } = useSettings()
  const { openTelegramLink } = useTelegram()
  const [showLangPicker, setShowLangPicker] = useState(false)
  const [notifications, setNotifications] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("al_notifications") !== "off"
    }
    return true
  })

  const langLabel = LANGUAGES.find(l => l.code === language)?.label ?? "English"

  const handleLanguageChange = useCallback((code: string) => {
    setLanguage(code)
    setShowLangPicker(false)
  }, [setLanguage])

  const handleNotificationsToggle = useCallback(() => {
    setNotifications(prev => {
      const next = !prev
      localStorage.setItem("al_notifications", next ? "on" : "off")
      apiClient.put("/users/me", { notificationsEnabled: next }).catch(() => {})
      return next
    })
  }, [])

  /**
   * The age answer, changeable.
   *
   * The interstitial tells the user they can change this here, and someone who
   * answered "no" has no other way back — the question is only asked once.
   */
  const handleRestrictedToggle = useCallback(() => {
    const next = !(user as { restrictedContentEnabled?: boolean } | null)?.restrictedContentEnabled
    apiClient
      .post('/users/me/age-declaration', { isAgeRestricted: next })
      .then(() => refreshUser())
      .catch(() => {})
  }, [user, refreshUser])

  const handleThemeToggle = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark")
  }, [theme, setTheme])

  return (
    <div className="space-y-4">
      {/* Account */}
      <div>
        <h3 className="text-xs text-muted-foreground font-medium mb-2 px-1">{t('profile.account')}</h3>
        <div className="bg-card rounded-2xl border border-border overflow-hidden divide-y divide-border">
          {/* Language */}
          <div>
            <button
              onClick={() => setShowLangPicker(!showLangPicker)}
              className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Globe className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">{t('profile.language')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{langLabel}</span>
                <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showLangPicker ? "rotate-90" : ""}`} />
              </div>
            </button>
            {showLangPicker && (
              <div className="px-3 pb-3 grid grid-cols-2 gap-1">
                {LANGUAGES.map(lang => (
                  <button
                    key={lang.code}
                    onClick={() => handleLanguageChange(lang.code)}
                    className={`text-xs px-3 py-2 rounded-lg transition-colors ${language === lang.code ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"}`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notifications */}
          <button
            onClick={handleNotificationsToggle}
            className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <Bell className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.notifications')}</span>
            </div>
            <div className={`w-10 h-6 rounded-full p-0.5 transition-colors ${notifications ? "bg-primary" : "bg-muted"}`}>
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${notifications ? "translate-x-4" : "translate-x-0"}`} />
            </div>
          </button>

          {/* The age answer. Deliberately not labelled "18+ content": this
              is a statement about the person, not a display preference — the
              preference framing is what the old self-serve toggle had, and it
              let someone switch the flag on having asserted nothing. */}
          <button
            onClick={handleRestrictedToggle}
            className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.ageDeclaration')}</span>
            </div>
            <div
              className={`w-10 h-6 rounded-full p-0.5 transition-colors ${
                (user as { restrictedContentEnabled?: boolean } | null)?.restrictedContentEnabled ? "bg-primary" : "bg-muted"
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  (user as { restrictedContentEnabled?: boolean } | null)?.restrictedContentEnabled ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </div>
          </button>

          {/* Theme */}
          <button
            onClick={handleThemeToggle}
            className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <Palette className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.theme')}</span>
            </div>
            <div className={`w-10 h-6 rounded-full p-0.5 transition-colors ${theme === "dark" ? "bg-primary" : "bg-muted"}`}>
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${theme === "dark" ? "translate-x-4" : "translate-x-0"}`} />
            </div>
          </button>
        </div>
      </div>

      {/* Creator */}
      <div>
        <h3 className="text-xs text-muted-foreground font-medium mb-2 px-1">{t('profile.creator')}</h3>
        <div className="bg-card rounded-2xl border border-border overflow-hidden divide-y divide-border">
          <Link href="/my-characters" className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Sparkles className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.myCharacters')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
          <Link href="/earnings" className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Star className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.creatorDashboard')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
        </div>
      </div>

      {/* Support */}
      <div>
        <h3 className="text-xs text-muted-foreground font-medium mb-2 px-1">{t('profile.support')}</h3>
        <div className="bg-card rounded-2xl border border-border overflow-hidden divide-y divide-border">
          <button
            type="button"
            onClick={() => openTelegramLink("https://t.me/AgentLaunchpadBot")}
            className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <HelpCircle className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.helpCenter')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </button>
          <Link href="/terms" className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.termsOfService')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
          <Link href="/privacy" className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Shield className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm">{t('profile.privacyPolicy')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </Link>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function ProfilePage() {
  const { t, language } = useTranslation()
  const { user } = useAuth()
  const { products } = usePaymentProducts()
  const { status: plusStatus } = usePlusStatus()
  const { purchase, isPurchasing } = usePurchase()
  const { cancel: cancelSub, isCancelling } = useCancelSubscription()

  const isPlusUser = user?.isPlus ?? false
  // Free users get 10⚡/day; subscribers get 20⚡/day. Bonus pool (purchased /
  // subscription energy) is separate and consumed only after the daily runs out.
  const dailyMax = dailyEnergyLimit(isPlusUser)
  const dailyUsed = user?.dailyEnergyUsed ?? 0
  const dailyRemaining = Math.max(0, dailyMax - dailyUsed)
  const bonusEnergy = user?.bonusEnergy ?? 0

  // Energy reset label
  const now = new Date()
  const tomorrow = new Date(now)
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  tomorrow.setUTCHours(0, 0, 0, 0)
  const hoursUntilReset = Math.max(0, Math.floor((tomorrow.getTime() - now.getTime()) / (1000 * 60 * 60)))
  const minsUntilReset = Math.max(0, Math.floor(((tomorrow.getTime() - now.getTime()) % (1000 * 60 * 60)) / (1000 * 60)))
  const resetLabel = `${t('profile.resetsIn')} ${hoursUntilReset}h ${minsUntilReset}m`

  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString(language, { month: "long", year: "numeric" })
    : ""

  const handleSubscribe = useCallback(async (productId: string) => {
    await purchase(productId)
  }, [purchase])

  const handleBuyPack = useCallback(async (productId: string) => {
    // Energy packs are global bonus — no characterId needed for profile purchase
    await purchase(productId)
  }, [purchase])

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="px-4 pt-12 pb-4">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center overflow-hidden">
            {user?.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <User className="w-8 h-8 text-white" />
            )}
          </div>
          <div>
            <h1 className="text-xl font-bold">
              {user?.username ? `@${user.username}` : user?.firstName || "User"}
            </h1>
            {memberSince && (
              <p className="text-sm text-muted-foreground">{t('profile.memberSince')} {memberSince}</p>
            )}
          </div>
        </div>

        {/* Energy Bar */}
        <EnergyBar
          dailyRemaining={dailyRemaining}
          bonusEnergy={bonusEnergy}
          dailyMax={dailyMax}
          isPlusUser={isPlusUser}
          resetLabel={resetLabel}
        />
      </div>

      {/* Content */}
      <div className="px-4 space-y-6">
        {/* Plus Status (active subscribers) */}
        {isPlusUser && plusStatus?.expiresAt && (
          <PlusStatusCard
            daysRemaining={plusStatus.daysRemaining}
            expiresAt={plusStatus.expiresAt}
            autoRenew={plusStatus.autoRenew}
            onCancel={cancelSub}
            isCancelling={isCancelling}
          />
        )}

        {/* Subscription tiers (free users only) */}
        {!isPlusUser && products?.subscriptions && (
          <SubscriptionTiersSection
            tiers={products.subscriptions}
            onSubscribe={handleSubscribe}
            isPurchasing={isPurchasing}
          />
        )}

        {/* Message Packs */}
        {products?.energy && products.energy.length > 0 && (
          <MessagePacksSection
            packs={products.energy}
            onPurchase={handleBuyPack}
            isPurchasing={isPurchasing}
          />
        )}

        {/* Payment History */}
        <PaymentHistorySection />

        {/* Creator Section */}
        {user?.isCreator && <CreatorStarsSection />}

        {/* Settings */}
        <SettingsSection />

      </div>

      <BottomNav active="profile" />
    </div>
  )
}
