"use client"

import { useState, memo } from "react"
import Link from "next/link"
import { 
  User, 
  Zap, 
  Play, 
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
  ExternalLink
} from "lucide-react"
import { BottomNav } from "@/components/app-shell"

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================
const EnergyBar = memo(function EnergyBar({ current, max, isPlusUser }: { current: number; max: number; isPlusUser: boolean }) {
  const percentage = (current / max) * 100
  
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
          {current} of {max} messages remaining
        </span>
      </div>
      
      {!isPlusUser && (
        <div className="flex gap-2 mt-3">
          <button className="flex-1 py-2 px-3 rounded-xl border border-border text-xs font-medium flex items-center justify-center gap-1.5 hover:bg-muted transition-colors">
            <Play className="w-3 h-3" />
            Watch ad for +15
          </button>
          <Link 
            href="/profile/plus"
            className="flex-1 py-2 px-3 rounded-xl bg-primary text-primary-foreground text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
          >
            <Zap className="w-3 h-3" />
            Get Plus
          </Link>
        </div>
      )}
      
      <p className="text-[10px] text-muted-foreground text-center mt-3">
        Resets in 4h 23m
      </p>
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

const PlusPromoCard = memo(function PlusPromoCard() {
  const benefits = [
    { icon: Zap, text: "300 messages per day (6x more)" },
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
          <p className="text-xs text-muted-foreground">75 Stars/month</p>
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
      
      <Link
        href="/profile/plus"
        className="w-full py-3 rounded-xl bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
      >
        <Zap className="w-4 h-4" />
        Subscribe Now
      </Link>
    </div>
  )
})

const MessagePacksSection = memo(function MessagePacksSection() {
  const packs = [
    { stars: 10, messages: 20, popular: false },
    { stars: 20, messages: 50, popular: true },
    { stars: 50, messages: 150, popular: false },
  ]
  
  return (
    <div>
      <h3 className="font-semibold text-sm mb-3">Buy Message Packs</h3>
      <div className="flex gap-2">
        {packs.map((pack) => (
          <button
            key={pack.stars}
            className={`flex-1 p-3 rounded-xl border text-center transition-all hover:border-primary/50 ${
              pack.popular ? "bg-primary/10 border-primary" : "bg-card border-border"
            }`}
          >
            {pack.popular && (
              <span className="text-[9px] bg-primary text-primary-foreground px-1.5 py-0.5 rounded font-medium">
                POPULAR
              </span>
            )}
            <div className="text-lg font-bold mt-1">{pack.messages}</div>
            <div className="text-[10px] text-muted-foreground">messages</div>
            <div className="text-xs text-primary font-medium mt-1">{pack.stars} Stars</div>
          </button>
        ))}
      </div>
    </div>
  )
})

// Settings data
const settingsSections = [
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
  const isPlusUser = false
  const currentMessages = 32
  const maxMessages = isPlusUser ? 300 : 50
  const hasCreatedCharacters = true
  
  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="px-4 pt-12 pb-4">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
            <User className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold">@username</h1>
            <p className="text-sm text-muted-foreground">Member since March 2024</p>
          </div>
        </div>
        
        {/* Energy Bar */}
        <EnergyBar 
          current={currentMessages} 
          max={maxMessages} 
          isPlusUser={isPlusUser} 
        />
      </div>
      
      {/* Content */}
      <div className="px-4 space-y-6">
        {/* Plus Promo (only for free users) */}
        {!isPlusUser && <PlusPromoCard />}
        
        {/* Message Packs (only for free users) */}
        {!isPlusUser && <MessagePacksSection />}
        
        {/* Creator Section (if has characters) */}
        {hasCreatedCharacters && <CreatorStarsSection />}
        
        {/* Settings */}
        <SettingsSection />
        
        {/* Sign Out */}
        <button className="w-full py-3 rounded-xl border border-destructive/50 text-destructive text-sm font-medium hover:bg-destructive/10 transition-colors">
          Sign Out
        </button>
      </div>
      
      <BottomNav active="profile" />
    </div>
  )
}
