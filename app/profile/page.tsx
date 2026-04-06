"use client"

import { useState, memo, useCallback } from "react"
import Link from "next/link"
import {
  User,
  Zap,
  ArrowDownLeft,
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
  ExternalLink,
  Loader2,
  CreditCard,
  Crown,
} from "lucide-react"
import { BottomNav } from "@/components/app-shell"
import { useAuth } from "@/lib/telegram/auth"
import {
  usePaymentProducts,
  usePlusStatus,
  usePurchase,
  useCancelSubscription,
  usePaymentHistory,
  type EnergyProduct,
} from "@/hooks/use-payments"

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
  const percentage = Math.min(100, (dailyRemaining / dailyMax) * 100)

  return (
    <div className="bg-card rounded-2xl p-4 border border-border">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">Today&apos;s Messages</span>
        {isPlusUser && (
          <span className="text-xs bg-primary/20 text-primary px-2 py-0.5 rounded-full font-medium">
            Plus Member
          </span>
        )}
      </div>

      <div className="h-4 bg-muted rounded-full overflow-hidden mb-2">
        <div
          className="h-full rounded-full bg-gradient-to-r from-primary/80 to-primary transition-all duration-500"
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          {dailyRemaining} of {dailyMax} daily messages
        </span>
        {bonusEnergy > 0 && (
          <span className="text-primary font-medium">+{bonusEnergy} bonus</span>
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
  const expDate = new Date(expiresAt).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  })

  return (
    <div className="bg-gradient-to-br from-primary/20 to-secondary/20 rounded-2xl p-4 border border-primary/30">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
          <Crown className="w-4 h-4 text-primary-foreground" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-sm">Plus Active</h3>
          <p className="text-xs text-muted-foreground">
            {daysRemaining} days remaining — expires {expDate}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          Auto-renewal: {autoRenew ? "On" : "Off"}
        </span>
        {autoRenew && (
          <button
            onClick={onCancel}
            disabled={isCancelling}
            className="text-destructive hover:underline disabled:opacity-50"
          >
            {isCancelling ? "Cancelling..." : "Cancel renewal"}
          </button>
        )}
      </div>
    </div>
  )
})

const PlusPromoCard = memo(function PlusPromoCard({
  onSubscribe,
  isPurchasing,
  price,
}: {
  onSubscribe: () => void
  isPurchasing: boolean
  price: number
}) {
  const benefits = [
    { icon: Zap, text: "50 messages per day (5x more)" },
    { icon: Sparkles, text: "Voice messages from characters" },
    { icon: Star, text: "Photo generation with characters" },
    { icon: Gift, text: "Early access to new features" },
  ]

  return (
    <div className="bg-gradient-to-br from-primary/20 to-secondary/20 rounded-2xl p-4 border border-primary/30">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
          <Sparkles className="w-4 h-4 text-primary-foreground" />
        </div>
        <div>
          <h3 className="font-semibold text-sm">Upgrade to Plus</h3>
          <p className="text-xs text-muted-foreground">{price} Stars/month</p>
        </div>
      </div>

      <div className="space-y-2 mb-4">
        {benefits.map((b, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-full bg-success/20 flex items-center justify-center">
              <Check className="w-3 h-3 text-success" />
            </div>
            <span className="text-xs">{b.text}</span>
          </div>
        ))}
      </div>

      <button
        onClick={onSubscribe}
        disabled={isPurchasing}
        className="w-full py-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
      >
        {isPurchasing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Zap className="w-4 h-4" />
        )}
        {isPurchasing ? "Processing..." : "Subscribe Now"}
      </button>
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
  return (
    <div>
      <h3 className="font-semibold text-sm mb-3">Buy Message Packs</h3>
      <p className="text-xs text-muted-foreground mb-3">
        Bonus messages for any character — never expire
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
                {pack.bonusPercent >= 50 ? "BEST" : "POPULAR"}
              </span>
            )}
            <div className="text-lg font-bold mt-1">{pack.energyAmount}</div>
            <div className="text-[10px] text-muted-foreground">messages</div>
            <div className="text-xs text-primary font-medium mt-1">{pack.starsPrice} Stars</div>
          </button>
        ))}
      </div>
    </div>
  )
})

const CreatorStarsSection = memo(function CreatorStarsSection() {
  const [showTransactions, setShowTransactions] = useState(true)

  const transactions = [
    { name: "Luna the Oracle", amount: 24, type: "Message revenue", time: "2m ago", icon: Star },
    { name: "Direct tip", amount: 50, type: "From @stargazer", time: "1h ago", icon: Gift },
    { name: "Pool distribution", amount: 156, type: "Weekly payout", time: "3d ago", icon: ArrowDownLeft },
  ]

  return (
    <div className="space-y-3">
      <div className="bg-card rounded-2xl p-4 border border-primary/30">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <Star className="w-5 h-5 text-primary" />
          </div>
          <div>
            <div className="text-xl font-bold flex items-center gap-1">312 <span className="text-base">Stars</span></div>
            <div className="text-xs text-muted-foreground">Creator earnings (70% share)</div>
          </div>
        </div>

        <button className="w-full py-2 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition-opacity flex items-center justify-center gap-2">
          <ExternalLink className="w-3 h-3" />
          Withdraw via @Fragment
        </button>
      </div>

      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        <button
          onClick={() => setShowTransactions(!showTransactions)}
          className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
        >
          <span className="text-sm font-medium">Earnings History</span>
          <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showTransactions ? "rotate-90" : ""}`} />
        </button>

        {showTransactions && (
          <div className="px-3 pb-3 space-y-2">
            {transactions.map((tx, i) => (
              <div key={i} className="flex items-center gap-3 py-2">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-success/20">
                  <tx.icon className="w-4 h-4 text-success" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium truncate">{tx.name}</div>
                  <div className="text-[10px] text-muted-foreground">{tx.type}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-medium text-success">
                    +{tx.amount} Stars
                  </div>
                  <div className="text-[10px] text-muted-foreground">{tx.time}</div>
                </div>
              </div>
            ))}
            <button className="w-full text-xs text-primary hover:underline py-1">
              See all earnings
            </button>
          </div>
        )}
      </div>
    </div>
  )
})

const PaymentHistorySection = memo(function PaymentHistorySection() {
  const { transactions, isLoading } = usePaymentHistory(10)
  const [expanded, setExpanded] = useState(false)

  if (isLoading || transactions.length === 0) return null

  const typeLabel: Record<string, string> = {
    ENERGY_PURCHASE: "Energy",
    PLUS_SUBSCRIPTION: "Plus",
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
          <span className="text-sm font-medium">Payment History</span>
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
                  {tx.energyAmount ? ` — ${tx.energyAmount} msgs` : ""}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {new Date(tx.createdAt).toLocaleDateString("en-US", {
                    month: "short", day: "numeric",
                  })}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-medium">{tx.starsAmount} Stars</div>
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

// Settings data
interface SettingsItem {
  icon: React.ElementType
  label: string
  value: string
  href?: string
}

const settingsSections: Array<{ title: string; items: SettingsItem[] }> = [
  {
    title: "Account",
    items: [
      { icon: Globe, label: "Language", value: "English" },
      { icon: Bell, label: "Notifications", value: "On" },
      { icon: Shield, label: "Privacy", value: "" },
      { icon: Palette, label: "Theme", value: "Dark" },
    ]
  },
  {
    title: "Creator",
    items: [
      { icon: Sparkles, label: "My Characters", value: "", href: "/my-characters" },
      { icon: Star, label: "Creator Dashboard", value: "", href: "/my-characters" },
    ]
  },
  {
    title: "Support",
    items: [
      { icon: HelpCircle, label: "Help Center", value: "" },
      { icon: FileText, label: "Terms of Service", value: "" },
      { icon: Shield, label: "Privacy Policy", value: "" },
    ]
  },
]

const SettingsSection = memo(function SettingsSection() {
  return (
    <div className="space-y-4">
      {settingsSections.map((section) => (
        <div key={section.title}>
          <h3 className="text-xs text-muted-foreground font-medium mb-2 px-1">{section.title}</h3>
          <div className="bg-card rounded-2xl border border-border overflow-hidden divide-y divide-border">
            {section.items.map((item) => {
              const content = (
                <>
                  <div className="flex items-center gap-3">
                    <item.icon className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.value && <span className="text-xs text-muted-foreground">{item.value}</span>}
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                </>
              )

              return item.href ? (
                <Link
                  key={item.label}
                  href={item.href}
                  className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={item.label}
                  className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
                >
                  {content}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function ProfilePage() {
  const { user, logout } = useAuth()
  const { products } = usePaymentProducts()
  const { status: plusStatus } = usePlusStatus()
  const { purchase, isPurchasing } = usePurchase()
  const { cancel: cancelSub, isCancelling } = useCancelSubscription()

  const isPlusUser = user?.isPlus ?? false
  const dailyMax = isPlusUser ? 50 : 10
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
  const resetLabel = `Resets in ${hoursUntilReset}h ${minsUntilReset}m`

  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : ""

  const handleSubscribe = useCallback(async () => {
    await purchase("plus_monthly")
  }, [purchase])

  const handleBuyPack = useCallback(async (productId: string) => {
    // Energy packs are global bonus — no characterId needed for profile purchase
    await purchase(productId)
  }, [purchase])

  const handleLogout = useCallback(async () => {
    await logout()
  }, [logout])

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
              <p className="text-sm text-muted-foreground">Member since {memberSince}</p>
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

        {/* Plus Promo (free users only) */}
        {!isPlusUser && (
          <PlusPromoCard
            onSubscribe={handleSubscribe}
            isPurchasing={isPurchasing}
            price={products?.subscription.starsPrice ?? 75}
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

        {/* Sign Out */}
        <button
          onClick={handleLogout}
          className="w-full py-3 rounded-xl border border-destructive/50 text-destructive text-sm font-medium hover:bg-destructive/10 transition-colors"
        >
          Sign Out
        </button>
      </div>

      <BottomNav active="profile" />
    </div>
  )
}
