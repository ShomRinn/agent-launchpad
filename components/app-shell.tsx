"use client"

import Link from "next/link"
import { Compass, Layers, Shield, User, Zap } from "lucide-react"
import { memo } from "react"
import { useAuth } from "@/lib/telegram/auth"
import { useTranslation } from "@/lib/i18n"
import { dailyEnergyLimit } from '@/lib/energy'

// ============================================================================
// SHARED CONSTANTS
// ============================================================================
export const gradients = [
  "from-rose-500 to-orange-400",
  "from-cyan-500 to-blue-500",
  "from-violet-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-yellow-400",
  "from-pink-500 to-rose-400",
  "from-indigo-500 to-blue-400",
  "from-lime-500 to-green-400",
] as const

export const genreColors: Record<string, string> = {
  Romance: "bg-pink-500/20 text-pink-400",
  Fantasy: "bg-violet-500/20 text-violet-400",
  Anime: "bg-cyan-500/20 text-cyan-400",
  Helper: "bg-emerald-500/20 text-emerald-400",
  Roleplay: "bg-amber-500/20 text-amber-400",
  Comedy: "bg-yellow-500/20 text-yellow-400",
  Horror: "bg-red-500/20 text-red-400",
  "Sci-Fi": "bg-blue-500/20 text-blue-400",
  Drama: "bg-indigo-500/20 text-indigo-400",
  Adventure: "bg-orange-500/20 text-orange-400",
  Mystery: "bg-slate-500/20 text-slate-400",
  Educational: "bg-teal-500/20 text-teal-400",
  Other: "bg-gray-500/20 text-gray-400",
  Historical: "bg-orange-500/20 text-orange-400",
  "18+": "bg-rose-900/30 text-rose-300 border border-rose-500/30",
}

export const genreEmojis: Record<string, string> = {
  All: "✨",
  Romance: "💕",
  Fantasy: "🔮",
  Anime: "🌸",
  Helper: "🤝",
  Roleplay: "🎭",
  Comedy: "😄",
  Horror: "👻",
  "Sci-Fi": "🚀",
  Drama: "🎬",
  Adventure: "⚔️",
  Mystery: "🔍",
  Educational: "📚",
  Other: "💬",
  Historical: "📜",
  "18+": "🔞",
}

// ============================================================================
// BOTTOM NAVIGATION
// ============================================================================
type NavKey = "catalog" | "characters" | "profile" | "admin"

const navItemDefs = [
  { icon: Compass, tKey: "nav.catalog", href: "/catalog", key: "catalog" as const },
  { icon: Layers, tKey: "nav.characters", href: "/my-characters", key: "characters" as const },
  { icon: User, tKey: "nav.profile", href: "/profile", key: "profile" as const },
]

export const BottomNav = memo(function BottomNav({ active }: { active: NavKey }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  // Operators get a fourth tab. Server-side requireAdmin is the actual gate —
  // this only avoids showing a screen that would 403 on every request.
  const isAdmin = (user as { isAdmin?: boolean } | null)?.isAdmin === true
  const items = isAdmin
    ? [...navItemDefs, { icon: Shield, tKey: "nav.admin", href: "/admin", key: "admin" as const }]
    : navItemDefs

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-md border-t border-border pb-6 pt-2 safe-area-bottom">
      <div className="flex items-center justify-around max-w-md mx-auto">
        {items.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={`flex flex-col items-center gap-0.5 px-4 py-1 rounded-lg transition-colors ${
              active === item.key
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className={`w-5 h-5 ${active === item.key ? "fill-primary/20" : ""}`} />
            <span className="text-[10px] font-medium">{t(item.tKey)}</span>
          </Link>
        ))}
      </div>
    </nav>
  )
})

// ============================================================================
// ENERGY PILL
// ============================================================================
export const EnergyPill = memo(function EnergyPill({ current, max }: { current?: number; max?: number }) {
  const { user } = useAuth()
  const isPlusUser = user?.isPlus ?? false
  // 50 was wrong — the backend grants 20 to Plus users, so a subscriber's
  // floor here was 30 and the pill could never reach zero.
  const dailyMax = max ?? dailyEnergyLimit(isPlusUser)
  const dailyUsed = user?.dailyEnergyUsed ?? 0
  const dailyRemaining = current ?? Math.max(0, dailyMax - dailyUsed)
  const bonus = user?.bonusEnergy ?? 0
  const total = dailyRemaining + bonus

  return (
    <Link
      href="/profile"
      className="flex items-center gap-1.5 bg-card rounded-full pl-2 pr-3 py-1 border border-border hover:bg-muted transition-colors"
    >
      <Zap className="w-3.5 h-3.5 text-primary" />
      <span className="text-xs font-medium">{total}</span>
    </Link>
  )
})

// ============================================================================
// PAGE HEADER
// ============================================================================
export const PageHeader = memo(function PageHeader({ 
  title, 
  showEnergy = true,
  children 
}: { 
  title: string
  showEnergy?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-xl font-bold font-heading">{title}</h1>
        <div className="flex items-center gap-2">
          {showEnergy && <EnergyPill />}
          {children}
        </div>
      </div>
    </div>
  )
})
