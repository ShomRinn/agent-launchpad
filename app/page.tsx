"use client"

import { useState, useEffect } from "react"
import {
  MessageCircle,
  Mic,
  Camera,
  Star,
  Compass,
  Layers,
  User,
  ChevronLeft,
  MoreHorizontal,
  Zap,
  Play,
  Search,
  X,
  Check,
  AlertCircle,
  Info,
  CheckCircle,
  XCircle,
  ThumbsUp,
  ThumbsDown,
  GripHorizontal,
} from "lucide-react"

// ============================================================================
// SECTION WRAPPER
// ============================================================================
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-16">
      <h2 className="font-[var(--font-heading)] text-2xl font-bold text-foreground mb-6 pb-2 border-b border-border">
        {title}
      </h2>
      {children}
    </section>
  )
}

// ============================================================================
// TOKENS SECTION
// ============================================================================
function TokensSection() {
  const bgColors = [
    { name: "Background", class: "bg-background", value: "background" },
    { name: "Card", class: "bg-card", value: "card" },
    { name: "Muted", class: "bg-muted", value: "muted" },
    { name: "Popover", class: "bg-popover", value: "popover" },
  ]

  const accentColors = [
    { name: "Primary", class: "bg-primary", value: "primary" },
    { name: "Secondary", class: "bg-secondary", value: "secondary" },
    { name: "Accent", class: "bg-accent", value: "accent" },
    { name: "Destructive", class: "bg-destructive", value: "destructive" },
  ]

  const textColors = [
    { name: "Foreground", class: "bg-foreground", value: "foreground" },
    { name: "Muted FG", class: "bg-muted-foreground", value: "muted-foreground" },
    { name: "Card FG", class: "bg-card-foreground", value: "card-foreground" },
  ]

  const statusColors = [
    { name: "Success", class: "bg-success", value: "success" },
    { name: "Warning", class: "bg-warning", value: "warning" },
    { name: "Info", class: "bg-info", value: "info" },
    { name: "Destructive", class: "bg-destructive", value: "destructive" },
  ]

  const spacingScale = [4, 8, 12, 16, 24, 32, 48, 64]
  const radiusScale = ["sm", "md", "lg", "xl", "full"]

  return (
    <Section title="Design Tokens">
      <div className="space-y-8">
        {/* Color Swatches */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Background Colors</h3>
          <div className="grid grid-cols-4 gap-3">
            {bgColors.map((color) => (
              <div key={color.name} className="space-y-2">
                <div className={`h-16 rounded-lg ${color.class} border border-border`} />
                <p className="text-xs text-muted-foreground">{color.name}</p>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Accent Colors</h3>
          <div className="grid grid-cols-4 gap-3">
            {accentColors.map((color) => (
              <div key={color.name} className="space-y-2">
                <div className={`h-16 rounded-lg ${color.class}`} />
                <p className="text-xs text-muted-foreground">{color.name}</p>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Text Hierarchy</h3>
          <div className="grid grid-cols-3 gap-3">
            {textColors.map((color) => (
              <div key={color.name} className="space-y-2">
                <div className={`h-16 rounded-lg ${color.class}`} />
                <p className="text-xs text-muted-foreground">{color.name}</p>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Status Colors</h3>
          <div className="grid grid-cols-4 gap-3">
            {statusColors.map((color) => (
              <div key={color.name} className="space-y-2">
                <div className={`h-16 rounded-lg ${color.class}`} />
                <p className="text-xs text-muted-foreground">{color.name}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Spacing Scale */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Spacing Scale</h3>
          <div className="flex items-end gap-2">
            {spacingScale.map((size) => (
              <div key={size} className="flex flex-col items-center gap-1">
                <div
                  className="bg-primary rounded"
                  style={{ width: size, height: size }}
                />
                <span className="text-xs text-muted-foreground">{size}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Border Radius Scale */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Border Radius Scale</h3>
          <div className="flex items-center gap-4">
            {radiusScale.map((radius) => (
              <div key={radius} className="flex flex-col items-center gap-2">
                <div
                  className={`w-16 h-16 bg-primary rounded-${radius}`}
                />
                <span className="text-xs text-muted-foreground">{radius}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// TYPOGRAPHY SECTION
// ============================================================================
function TypographySection() {
  return (
    <Section title="Typography">
      <div className="space-y-6">
        <div className="space-y-4">
          <div>
            <span className="text-xs text-muted-foreground">Display / Comfortaa</span>
            <h1 className="font-[var(--font-heading)] text-5xl font-bold text-foreground">
              Agent Launchpad
            </h1>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">H1 / Comfortaa</span>
            <h1 className="font-[var(--font-heading)] text-4xl font-bold text-foreground">
              Откройте мир персонажей
            </h1>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">H2 / Comfortaa</span>
            <h2 className="font-[var(--font-heading)] text-3xl font-semibold text-foreground">
              Discover AI Characters
            </h2>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">H3 / Comfortaa</span>
            <h3 className="font-[var(--font-heading)] text-2xl font-semibold text-foreground">
              Популярные боты
            </h3>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">H4 / Nunito</span>
            <h4 className="text-xl font-semibold text-foreground">
              Character Details
            </h4>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Body / Nunito</span>
            <p className="text-base text-foreground leading-relaxed">
              Создавайте и общайтесь с AI-персонажами. Исследуйте тысячи ботов, созданных сообществом, или создайте своего уникального персонажа.
            </p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Small / Nunito</span>
            <p className="text-sm text-muted-foreground">
              Присоединяйтесь к сообществу создателей • Join the creator community
            </p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground">Caption / Nunito</span>
            <p className="text-xs text-muted-foreground">
              @username • 2.5k сообщений • Last updated 2 hours ago
            </p>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// BUTTONS SECTION
// ============================================================================
function ButtonsSection() {
  const sizes = ["sm", "md", "lg"] as const
  const sizeClasses = {
    sm: "h-8 px-3 text-sm",
    md: "h-10 px-4 text-sm",
    lg: "h-12 px-6 text-base",
  }

  return (
    <Section title="Buttons">
      <div className="space-y-8">
        {/* Primary Buttons */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Primary (Warm Accent)</h3>
          <div className="flex flex-wrap items-center gap-3">
            {sizes.map((size) => (
              <button
                key={size}
                className={`${sizeClasses[size]} bg-primary text-primary-foreground rounded-lg font-medium transition-all hover:opacity-90 hover:scale-105 active:scale-95`}
              >
                Button {size.toUpperCase()}
              </button>
            ))}
            <button
              className={`${sizeClasses.md} bg-primary/50 text-primary-foreground/50 rounded-lg font-medium cursor-not-allowed`}
              disabled
            >
              Disabled
            </button>
          </div>
        </div>

        {/* Secondary Buttons */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Secondary (Outlined)</h3>
          <div className="flex flex-wrap items-center gap-3">
            {sizes.map((size) => (
              <button
                key={size}
                className={`${sizeClasses[size]} border-2 border-secondary text-secondary rounded-lg font-medium transition-all hover:bg-secondary hover:text-secondary-foreground active:scale-95`}
              >
                Button {size.toUpperCase()}
              </button>
            ))}
            <button
              className={`${sizeClasses.md} border-2 border-muted text-muted-foreground rounded-lg font-medium cursor-not-allowed`}
              disabled
            >
              Disabled
            </button>
          </div>
        </div>

        {/* Ghost Buttons */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Ghost</h3>
          <div className="flex flex-wrap items-center gap-3">
            {sizes.map((size) => (
              <button
                key={size}
                className={`${sizeClasses[size]} text-foreground rounded-lg font-medium transition-all hover:bg-muted active:scale-95`}
              >
                Button {size.toUpperCase()}
              </button>
            ))}
            <button
              className={`${sizeClasses.md} text-muted-foreground rounded-lg font-medium cursor-not-allowed`}
              disabled
            >
              Disabled
            </button>
          </div>
        </div>

        {/* Danger Buttons */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Danger</h3>
          <div className="flex flex-wrap items-center gap-3">
            {sizes.map((size) => (
              <button
                key={size}
                className={`${sizeClasses[size]} bg-destructive text-destructive-foreground rounded-lg font-medium transition-all hover:opacity-90 hover:scale-105 active:scale-95`}
              >
                Delete {size.toUpperCase()}
              </button>
            ))}
            <button
              className={`${sizeClasses.md} bg-destructive/50 text-destructive-foreground/50 rounded-lg font-medium cursor-not-allowed`}
              disabled
            >
              Disabled
            </button>
          </div>
        </div>

        {/* Icon Buttons */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Icon Buttons (Circle)</h3>
          <div className="flex flex-wrap items-center gap-3">
            <button className="w-8 h-8 bg-primary text-primary-foreground rounded-full flex items-center justify-center transition-all hover:scale-110 active:scale-95">
              <Star className="w-4 h-4" />
            </button>
            <button className="w-10 h-10 bg-primary text-primary-foreground rounded-full flex items-center justify-center transition-all hover:scale-110 active:scale-95">
              <MessageCircle className="w-5 h-5" />
            </button>
            <button className="w-12 h-12 bg-primary text-primary-foreground rounded-full flex items-center justify-center transition-all hover:scale-110 active:scale-95">
              <Mic className="w-6 h-6" />
            </button>
            <button className="w-10 h-10 border-2 border-secondary text-secondary rounded-full flex items-center justify-center transition-all hover:bg-secondary hover:text-secondary-foreground active:scale-95">
              <Camera className="w-5 h-5" />
            </button>
            <button className="w-10 h-10 text-foreground rounded-full flex items-center justify-center transition-all hover:bg-muted active:scale-95">
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// CHARACTER CARDS
// ============================================================================
const gradients = [
  "from-rose-500 to-orange-400",
  "from-cyan-500 to-blue-500",
  "from-violet-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-yellow-400",
  "from-pink-500 to-rose-400",
]

const characters = [
  { name: "Luna", creator: "@moonlight", rating: 4.8, messages: "12.5k", price: "0.5", genre: "Romance", initials: "LN", online: true, gradient: 0 },
  { name: "Арктур", creator: "@stardust", rating: 4.9, messages: "8.2k", price: "1.0", genre: "Fantasy", initials: "АР", online: true, gradient: 1 },
  { name: "Helper Bot", creator: "@ai_assist", rating: 4.6, messages: "45k", price: "Free", genre: "Helper", initials: "HB", online: false, gradient: 2 },
  { name: "Мистик", creator: "@darkside", rating: 4.7, messages: "6.8k", price: "0.8", genre: "Horror", initials: "МС", online: true, gradient: 3 },
]

function GridCard({ character }: { character: typeof characters[0] }) {
  const [isHovered, setIsHovered] = useState(false)
  
  return (
    <div
      className={`relative bg-card rounded-xl overflow-hidden transition-all duration-300 cursor-pointer ${
        isHovered ? "scale-[1.02] shadow-lg shadow-primary/20" : ""
      }`}
      style={{ height: 220 }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Portrait Area */}
      <div className={`relative h-[60%] bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center`}>
        {/* Online indicator */}
        <div className={`absolute top-3 right-3 w-3 h-3 rounded-full ${character.online ? "bg-success" : "bg-muted-foreground"} ring-2 ring-card`} />
        
        {/* Initials */}
        <span className="text-4xl font-bold text-white/90">{character.initials}</span>
        
        {/* Capability icons - frosted pill */}
        <div className="absolute bottom-2 left-2 flex items-center gap-1 bg-background/30 backdrop-blur-md rounded-full px-2 py-1">
          <MessageCircle className="w-3 h-3 text-white/90" />
          <Mic className="w-3 h-3 text-white/90" />
          <Camera className="w-3 h-3 text-white/90" />
        </div>
        
        {/* Rating */}
        <div className="absolute bottom-2 right-2 flex items-center gap-0.5 text-xs text-white font-medium">
          <Star className="w-3 h-3 fill-warning text-warning" />
          {character.rating}
        </div>
      </div>
      
      {/* Info Area */}
      <div className="p-3 space-y-1">
        <div className="flex items-center justify-between">
          <h4 className="font-semibold text-foreground truncate">{character.name}</h4>
          <GenrePill genre={character.genre} small />
        </div>
        <p className="text-xs text-muted-foreground truncate">{character.creator}</p>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{character.messages} msgs</span>
          <span className={`font-medium px-1.5 py-0.5 rounded ${character.price === "Free" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"}`}>
            {character.price === "Free" ? "Free" : "Plus"}
          </span>
        </div>
      </div>
    </div>
  )
}

function ListCard({ character }: { character: typeof characters[0] }) {
  return (
    <div className="flex items-center gap-3 p-3 bg-card rounded-xl hover:bg-muted transition-colors cursor-pointer">
      {/* Avatar */}
      <div className={`relative w-12 h-12 rounded-full bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center shrink-0`}>
        <span className="text-lg font-bold text-white/90">{character.initials}</span>
        <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ${character.online ? "bg-success" : "bg-muted-foreground"} ring-2 ring-card`} />
      </div>
      
      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h4 className="font-semibold text-foreground truncate">{character.name}</h4>
          <GenrePill genre={character.genre} small />
        </div>
        <p className="text-xs text-muted-foreground truncate">{character.creator} • A helpful AI companion for your daily needs</p>
      </div>
      
      {/* Stats */}
      <div className="text-right shrink-0">
        <div className="flex items-center gap-0.5 text-xs text-foreground">
          <Star className="w-3 h-3 fill-warning text-warning" />
          {character.rating}
        </div>
        <p className="text-xs text-muted-foreground">{character.messages}</p>
      </div>
    </div>
  )
}

function MiniCard({ character }: { character: typeof characters[0] }) {
  return (
    <div className="flex flex-col items-center gap-2 w-20 shrink-0 cursor-pointer group">
      <div className={`relative w-14 h-14 rounded-full bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center transition-transform group-hover:scale-105`}>
        <span className="text-lg font-bold text-white/90">{character.initials}</span>
      </div>
      <p className="text-xs text-foreground font-medium truncate w-full text-center">{character.name}</p>
      <div className="flex items-center gap-0.5 text-xs text-muted-foreground">
        <Star className="w-3 h-3 fill-warning text-warning" />
        {character.rating}
      </div>
    </div>
  )
}

function CharacterCardsSection() {
  return (
    <Section title="Character Cards">
      <div className="space-y-8">
        {/* Grid Cards */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Grid Card (2-column catalog)</h3>
          <div className="grid grid-cols-2 gap-4 max-w-md">
            {characters.slice(0, 2).map((char) => (
              <GridCard key={char.name} character={char} />
            ))}
          </div>
        </div>

        {/* List Cards */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">List Card (search results)</h3>
          <div className="space-y-2 max-w-lg">
            {characters.slice(0, 3).map((char) => (
              <ListCard key={char.name} character={char} />
            ))}
          </div>
        </div>

        {/* Mini Cards */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Mini Card (horizontal scroll - Similar / Trending)</h3>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {characters.map((char) => (
              <MiniCard key={char.name} character={char} />
            ))}
            {characters.map((char, i) => (
              <MiniCard key={`${char.name}-2-${i}`} character={{ ...char, gradient: (char.gradient + 2) % 6 }} />
            ))}
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// BADGES & PILLS
// ============================================================================
const genreColors: Record<string, string> = {
  Romance: "bg-pink-500/20 text-pink-400",
  Fantasy: "bg-violet-500/20 text-violet-400",
  Anime: "bg-cyan-500/20 text-cyan-400",
  Helper: "bg-emerald-500/20 text-emerald-400",
  Roleplay: "bg-amber-500/20 text-amber-400",
  Comedy: "bg-yellow-500/20 text-yellow-400",
  Horror: "bg-red-500/20 text-red-400",
  "Sci-Fi": "bg-blue-500/20 text-blue-400",
  Historical: "bg-orange-500/20 text-orange-400",
}

function GenrePill({ genre, small = false }: { genre: string; small?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full font-medium ${
        genreColors[genre] || "bg-muted text-muted-foreground"
      } ${small ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs"}`}
    >
      {genre}
    </span>
  )
}

function BadgesSection() {
  const genres = Object.keys(genreColors)
  
  return (
    <Section title="Badges & Pills">
      <div className="space-y-6">
        {/* Genre Tags */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Genre Tags</h3>
          <div className="flex flex-wrap gap-2">
            {genres.map((genre) => (
              <GenrePill key={genre} genre={genre} />
            ))}
          </div>
        </div>

        {/* Status Badges */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Status Badges</h3>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-success/20 text-success">
              <span className="w-1.5 h-1.5 rounded-full bg-success" />
              Online
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-muted text-muted-foreground">
              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
              Offline
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-warning/20 text-warning">
              <span className="w-1.5 h-1.5 rounded-full bg-warning" />
              In Review
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-muted/50 text-muted-foreground/70">
              <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
              Draft
            </span>
          </div>
        </div>

        {/* Rarity Stars */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Rarity Stars</h3>
          <div className="flex flex-wrap gap-4">
            {[1, 2, 3, 4, 5].map((rarity) => (
              <div key={rarity} className="flex items-center gap-0.5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`w-4 h-4 ${
                      i < rarity
                        ? rarity >= 4
                          ? "fill-primary text-primary drop-shadow-[0_0_4px_var(--primary)]"
                          : "fill-warning text-warning"
                        : "text-muted"
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Special Badges */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Special Badges</h3>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center px-2 py-1 rounded text-xs font-bold bg-destructive/20 text-destructive border border-destructive/30">
              18+
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-gradient-to-r from-primary to-secondary text-primary-foreground">
              PLUS
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-success text-success-foreground">
              NEW
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-gradient-to-r from-orange-500 to-red-500 text-white">
              TRENDING
            </span>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// ENERGY BAR
// ============================================================================
function EnergyBarSection() {
  const [energy, setEnergy] = useState(32)
  const maxEnergy = 50
  
  useEffect(() => {
    const interval = setInterval(() => {
      setEnergy((prev) => {
        const next = prev + 1
        return next > maxEnergy ? 0 : next
      })
    }, 100)
    return () => clearInterval(interval)
  }, [])

  return (
    <Section title="Energy Bar">
      <div className="max-w-sm space-y-4 bg-card p-4 rounded-xl">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-1.5 text-foreground">
              <Zap className="w-4 h-4 text-primary" />
              <span className="font-medium">{energy}/{maxEnergy} messages today</span>
            </div>
          </div>
          
          {/* Progress Bar */}
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-primary/80 rounded-full transition-all duration-100"
              style={{ width: `${(energy / maxEnergy) * 100}%` }}
            />
          </div>
        </div>
        
        {/* Actions */}
        <div className="flex items-center justify-between">
          <button className="flex items-center gap-1.5 px-3 py-1.5 border border-border rounded-lg text-xs text-foreground hover:bg-muted transition-colors">
            <Play className="w-3 h-3" />
            Watch ad for +15
          </button>
          <button className="text-xs text-secondary hover:underline">
            Get Plus for 300/day
          </button>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// INPUT FIELDS
// ============================================================================
function InputFieldsSection() {
  const [textValue, setTextValue] = useState("")
  const [textareaValue, setTextareaValue] = useState("")
  const [searchValue, setSearchValue] = useState("")
  const [selectValue, setSelectValue] = useState("")
  const [toggleValue, setToggleValue] = useState(false)
  const [sliderValue, setSliderValue] = useState(50)
  const [radioValue, setRadioValue] = useState("option1")
  const [checkboxValue, setCheckboxValue] = useState(false)
  const [tags, setTags] = useState(["Fantasy", "Adventure"])
  const [tagInput, setTagInput] = useState("")

  const addTag = () => {
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()])
      setTagInput("")
    }
  }

  const removeTag = (tag: string) => {
    setTags(tags.filter((t) => t !== tag))
  }

  return (
    <Section title="Input Fields">
      <div className="grid gap-6 max-w-md">
        {/* Text Input */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Text Input</label>
          <input
            type="text"
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            placeholder="Enter character name..."
            className="w-full h-10 px-3 bg-input border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
          />
        </div>

        {/* Textarea */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Textarea with counter</label>
          <div className="relative">
            <textarea
              value={textareaValue}
              onChange={(e) => setTextareaValue(e.target.value.slice(0, 500))}
              placeholder="Describe your character..."
              rows={3}
              className="w-full p-3 bg-input border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all resize-none"
            />
            <span className="absolute bottom-2 right-3 text-xs text-muted-foreground">
              {textareaValue.length}/500
            </span>
          </div>
        </div>

        {/* Search Bar */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Search Bar</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Search characters..."
              className="w-full h-10 pl-10 pr-4 bg-input border border-border rounded-full text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all"
            />
          </div>
        </div>

        {/* Select/Dropdown */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Select/Dropdown</label>
          <select
            value={selectValue}
            onChange={(e) => setSelectValue(e.target.value)}
            className="w-full h-10 px-3 bg-input border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all appearance-none cursor-pointer"
          >
            <option value="">Select genre...</option>
            <option value="romance">Romance</option>
            <option value="fantasy">Fantasy</option>
            <option value="horror">Horror</option>
            <option value="comedy">Comedy</option>
          </select>
        </div>

        {/* Toggle Switch */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Toggle Switch</label>
          <button
            onClick={() => setToggleValue(!toggleValue)}
            className={`relative w-12 h-6 rounded-full transition-colors ${
              toggleValue ? "bg-primary" : "bg-muted"
            }`}
          >
            <span
              className={`absolute top-1 w-4 h-4 rounded-full bg-foreground transition-transform ${
                toggleValue ? "left-7" : "left-1"
              }`}
            />
          </button>
        </div>

        {/* Slider */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Slider (Creativity: {sliderValue}%)</label>
          <input
            type="range"
            min="0"
            max="100"
            value={sliderValue}
            onChange={(e) => setSliderValue(Number(e.target.value))}
            className="w-full h-2 bg-muted rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:cursor-pointer"
          />
        </div>

        {/* Radio Pills */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Radio Pills</label>
          <div className="flex gap-2">
            {["option1", "option2", "option3"].map((option) => (
              <button
                key={option}
                onClick={() => setRadioValue(option)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  radioValue === option
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                Option {option.slice(-1)}
              </button>
            ))}
          </div>
        </div>

        {/* Checkbox */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Checkbox</label>
          <button
            onClick={() => setCheckboxValue(!checkboxValue)}
            className="flex items-center gap-2 text-sm text-foreground"
          >
            <span
              className={`w-5 h-5 rounded flex items-center justify-center transition-all ${
                checkboxValue
                  ? "bg-primary text-primary-foreground"
                  : "border-2 border-border"
              }`}
            >
              {checkboxValue && <Check className="w-3 h-3" />}
            </span>
            I agree to the terms
          </button>
        </div>

        {/* Tag Input */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-foreground">Tag Input</label>
          <div className="flex flex-wrap gap-2 p-2 bg-input border border-border rounded-lg min-h-[42px]">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2 py-1 bg-primary/20 text-primary rounded text-xs"
              >
                {tag}
                <button
                  onClick={() => removeTag(tag)}
                  className="hover:text-destructive transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addTag()}
              placeholder="Add tag..."
              className="flex-1 min-w-[100px] bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none text-sm"
            />
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// NAVIGATION
// ============================================================================
function NavigationSection() {
  const [activeTab, setActiveTab] = useState(0)
  const tabs = [
    { icon: Compass, label: "Catalog" },
    { icon: Layers, label: "My Characters" },
    { icon: User, label: "Profile" },
  ]

  return (
    <Section title="Navigation">
      <div className="space-y-6">
        {/* Top Header Bar */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Top Header Bar</h3>
          <div className="flex items-center justify-between h-12 px-4 bg-card rounded-xl max-w-md">
            <button className="p-2 -ml-2 hover:bg-muted rounded-lg transition-colors">
              <ChevronLeft className="w-5 h-5 text-foreground" />
            </button>
            <h1 className="font-semibold text-foreground">Character Details</h1>
            <button className="p-2 -mr-2 hover:bg-muted rounded-lg transition-colors">
              <MoreHorizontal className="w-5 h-5 text-foreground" />
            </button>
          </div>
        </div>

        {/* Bottom Tab Bar */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Bottom Tab Bar (Telegram Mini App)</h3>
          <div className="bg-card rounded-xl p-2 max-w-md">
            <div className="flex items-center justify-around">
              {tabs.map((tab, i) => (
                <button
                  key={tab.label}
                  onClick={() => setActiveTab(i)}
                  className={`flex flex-col items-center gap-1 px-4 py-2 rounded-lg transition-all ${
                    activeTab === i
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <tab.icon className="w-5 h-5" />
                  <span className={`text-xs font-medium ${activeTab === i ? "opacity-100" : "opacity-0"}`}>
                    {tab.label}
                  </span>
                </button>
              ))}
            </div>
            {/* Safe area indicator */}
            <div className="h-5 flex items-center justify-center">
              <div className="w-32 h-1 bg-foreground/20 rounded-full" />
            </div>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// MODALS
// ============================================================================
function ModalsSection() {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [toasts, setToasts] = useState<Array<{ id: number; type: string; message: string }>>([])

  const showToast = (type: string) => {
    const id = Date.now()
    const messages: Record<string, string> = {
      success: "Character created successfully!",
      error: "Failed to save changes",
      warning: "Your energy is running low",
      info: "New characters available",
    }
    setToasts([...toasts, { id, type, message: messages[type] }])
    setTimeout(() => {
      setToasts((t) => t.filter((toast) => toast.id !== id))
    }, 3000)
  }

  const toastIcons: Record<string, React.ElementType> = {
    success: CheckCircle,
    error: XCircle,
    warning: AlertCircle,
    info: Info,
  }

  const toastColors: Record<string, string> = {
    success: "bg-success/20 border-success/30 text-success",
    error: "bg-destructive/20 border-destructive/30 text-destructive",
    warning: "bg-warning/20 border-warning/30 text-warning",
    info: "bg-info/20 border-info/30 text-info",
  }

  return (
    <Section title="Modals & Toasts">
      <div className="space-y-6">
        {/* Triggers */}
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => setSheetOpen(true)}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium text-sm hover:opacity-90 transition-all"
          >
            Open Bottom Sheet
          </button>
          <button
            onClick={() => setDialogOpen(true)}
            className="px-4 py-2 border-2 border-secondary text-secondary rounded-lg font-medium text-sm hover:bg-secondary hover:text-secondary-foreground transition-all"
          >
            Open Dialog
          </button>
          <button
            onClick={() => showToast("success")}
            className="px-4 py-2 bg-success text-success-foreground rounded-lg font-medium text-sm hover:opacity-90 transition-all"
          >
            Success Toast
          </button>
          <button
            onClick={() => showToast("error")}
            className="px-4 py-2 bg-destructive text-destructive-foreground rounded-lg font-medium text-sm hover:opacity-90 transition-all"
          >
            Error Toast
          </button>
          <button
            onClick={() => showToast("warning")}
            className="px-4 py-2 bg-warning text-warning-foreground rounded-lg font-medium text-sm hover:opacity-90 transition-all"
          >
            Warning Toast
          </button>
          <button
            onClick={() => showToast("info")}
            className="px-4 py-2 bg-info text-info-foreground rounded-lg font-medium text-sm hover:opacity-90 transition-all"
          >
            Info Toast
          </button>
        </div>

        {/* Bottom Sheet */}
        {sheetOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={() => setSheetOpen(false)}>
            <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
            <div
              className="relative w-full max-w-lg bg-card rounded-t-2xl p-6 pb-10 animate-in slide-in-from-bottom duration-300"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 bg-muted-foreground/30 rounded-full mx-auto mb-6">
                <GripHorizontal className="w-10 h-4 text-muted-foreground/50" />
              </div>
              <h3 className="font-[var(--font-heading)] text-xl font-bold text-foreground mb-2">
                Select Genre
              </h3>
              <p className="text-sm text-muted-foreground mb-6">
                Choose a genre for your new character
              </p>
              <div className="flex flex-wrap gap-2 mb-6">
                {Object.keys(genreColors).map((genre) => (
                  <GenrePill key={genre} genre={genre} />
                ))}
              </div>
              <button
                onClick={() => setSheetOpen(false)}
                className="w-full h-12 bg-primary text-primary-foreground rounded-xl font-medium hover:opacity-90 transition-all"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Confirmation Dialog */}
        {dialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setDialogOpen(false)}>
            <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
            <div
              className="relative w-full max-w-sm bg-card rounded-2xl p-6 animate-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-[var(--font-heading)] text-xl font-bold text-foreground mb-2">
                Delete Character?
              </h3>
              <p className="text-sm text-muted-foreground mb-6">
                This action cannot be undone. Your character &ldquo;Luna&rdquo; will be permanently deleted.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setDialogOpen(false)}
                  className="flex-1 h-10 border border-border text-foreground rounded-lg font-medium hover:bg-muted transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={() => setDialogOpen(false)}
                  className="flex-1 h-10 bg-destructive text-destructive-foreground rounded-lg font-medium hover:opacity-90 transition-all"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Toasts */}
        <div className="fixed top-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((toast) => {
            const Icon = toastIcons[toast.type]
            return (
              <div
                key={toast.id}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${toastColors[toast.type]} animate-in slide-in-from-right duration-300`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <p className="text-sm font-medium">{toast.message}</p>
              </div>
            )
          })}
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// REVIEW COMPONENT
// ============================================================================
function ReviewSection() {
  const [rating, setRating] = useState(0)
  const [hoverRating, setHoverRating] = useState(0)

  return (
    <Section title="Reviews">
      <div className="space-y-6 max-w-lg">
        {/* Star Rating Input */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Star Rating Input</h3>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => setRating(star)}
                className="p-1 transition-transform hover:scale-110"
              >
                <Star
                  className={`w-8 h-8 transition-colors ${
                    star <= (hoverRating || rating)
                      ? "fill-warning text-warning"
                      : "text-muted"
                  }`}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Review Card */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Review Card</h3>
          <div className="p-4 bg-card rounded-xl space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-cyan-500 to-blue-500 flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-white">АК</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-foreground">Алексей К.</h4>
                  <span className="text-xs text-muted-foreground">2 дня назад</span>
                </div>
                <div className="flex items-center gap-0.5 mt-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-3 h-3 ${
                        star <= 5 ? "fill-warning text-warning" : "text-muted"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
            <p className="text-sm text-foreground leading-relaxed">
              Отличный персонаж! Очень интересные диалоги и глубокая проработка характера. Рекомендую всем, кто любит фэнтези.
            </p>
            <div className="flex items-center gap-4">
              <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                <ThumbsUp className="w-4 h-4" />
                <span>24</span>
              </button>
              <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                <ThumbsDown className="w-4 h-4" />
                <span>2</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// SKELETON LOADERS
// ============================================================================
function SkeletonSection() {
  return (
    <Section title="Skeleton Loaders">
      <div className="space-y-6">
        {/* Grid Card Skeleton */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Grid Card Skeleton</h3>
          <div className="w-[170px] bg-card rounded-xl overflow-hidden" style={{ height: 220 }}>
            <div className="h-[60%] bg-muted animate-pulse" />
            <div className="p-3 space-y-2">
              <div className="h-4 bg-muted rounded animate-pulse" />
              <div className="h-3 w-20 bg-muted rounded animate-pulse" />
              <div className="flex justify-between">
                <div className="h-3 w-12 bg-muted rounded animate-pulse" />
                <div className="h-3 w-16 bg-muted rounded animate-pulse" />
              </div>
            </div>
          </div>
        </div>

        {/* List Card Skeleton */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">List Card Skeleton</h3>
          <div className="flex items-center gap-3 p-3 bg-card rounded-xl max-w-lg">
            <div className="w-12 h-12 rounded-full bg-muted animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-32 bg-muted rounded animate-pulse" />
              <div className="h-3 w-full bg-muted rounded animate-pulse" />
            </div>
            <div className="space-y-2">
              <div className="h-3 w-10 bg-muted rounded animate-pulse" />
              <div className="h-3 w-8 bg-muted rounded animate-pulse" />
            </div>
          </div>
        </div>

        {/* Text Block Skeleton */}
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground mb-3">Text Block Skeleton</h3>
          <div className="space-y-2 max-w-md">
            <div className="h-6 w-48 bg-muted rounded animate-pulse" />
            <div className="h-4 w-full bg-muted rounded animate-pulse" />
            <div className="h-4 w-full bg-muted rounded animate-pulse" />
            <div className="h-4 w-3/4 bg-muted rounded animate-pulse" />
          </div>
        </div>
      </div>
    </Section>
  )
}

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function DesignSystemPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border">
        <div className="max-w-4xl mx-auto px-6 py-4">
          <h1 className="font-[var(--font-heading)] text-2xl font-bold text-foreground">
            Agent Launchpad
          </h1>
          <p className="text-sm text-muted-foreground">Design System Showcase</p>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-6 py-8">
        <TokensSection />
        <TypographySection />
        <ButtonsSection />
        <CharacterCardsSection />
        <BadgesSection />
        <EnergyBarSection />
        <InputFieldsSection />
        <NavigationSection />
        <ModalsSection />
        <ReviewSection />
        <SkeletonSection />
      </main>

      {/* Footer */}
      <footer className="border-t border-border py-8">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <p className="text-sm text-muted-foreground">
            Agent Launchpad Design System • Built with React, Tailwind CSS, and Lucide Icons
          </p>
        </div>
      </footer>
    </div>
  )
}
