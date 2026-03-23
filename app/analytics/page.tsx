"use client"

import { useState } from "react"
import { 
  ChevronLeft, Settings, Circle, Square, TrendingUp, TrendingDown, 
  MessageSquare, Users, DollarSign, Star, Clock, Zap, ExternalLink,
  Edit3, Pause, Play, Share2, Trash2, AlertTriangle, Check, X,
  Mic, Camera, ChevronDown, ChevronUp, Upload, Lightbulb, Lock
} from "lucide-react"
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts"

// ============================================
// TYPES
// ============================================
interface Character {
  id: number
  name: string
  avatar: string
  status: "online" | "paused"
  uptime: number
  avgResponse: string
  tokenStatus: "connected" | "error"
}

interface MetricCard {
  label: string
  value: string
  change: number
  icon: React.ReactNode
}

interface Review {
  id: number
  user: string
  rating: number
  text: string
  date: string
}

// ============================================
// SHARED COMPONENTS
// ============================================
function PhoneFrame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-3 flex-shrink-0">
      <span className="text-xs text-muted-foreground font-medium">{label}</span>
      <div className="relative w-[320px] h-[640px] bg-card rounded-[2.5rem] p-2 shadow-xl border border-border">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-32 h-6 bg-card rounded-b-2xl z-50" />
        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-4 bg-background rounded-full z-50" />
        <div className="w-full h-full bg-background rounded-[2rem] overflow-hidden">
          {children}
        </div>
      </div>
    </div>
  )
}

// ============================================
// SCREEN 1: CHARACTER ANALYTICS
// ============================================
function CharacterAnalyticsScreen({ 
  character, 
  onBack, 
  onEdit,
  onSettings 
}: { 
  character: Character
  onBack: () => void
  onEdit: () => void
  onSettings: () => void
}) {
  const [timeFilter, setTimeFilter] = useState<"24h" | "7d" | "30d" | "all">("7d")
  const [isBotRunning, setIsBotRunning] = useState(character.status === "online")

  // Chart data for 7-day message trend
  const chartData = [
    { day: "Mon", messages: 820 },
    { day: "Tue", messages: 932 },
    { day: "Wed", messages: 901 },
    { day: "Thu", messages: 1034 },
    { day: "Fri", messages: 1190 },
    { day: "Sat", messages: 830 },
    { day: "Sun", messages: 713 },
  ]

  const metrics: MetricCard[] = [
    { label: "Messages", value: "6,420", change: 12, icon: <MessageSquare className="w-4 h-4" /> },
    { label: "Unique Users", value: "1,204", change: 8, icon: <Users className="w-4 h-4" /> },
    { label: "Revenue", value: "312 Stars", change: 23, icon: <Star className="w-4 h-4" /> },
    { label: "Rating", value: "4.8", change: 0, icon: <Star className="w-4 h-4" /> },
  ]

  const topUsers = [
    { id: "user_8f2k", messages: 342, percent: 100 },
    { id: "user_3j9m", messages: 287, percent: 84 },
    { id: "user_1a5n", messages: 198, percent: 58 },
  ]

  const recentReviews: Review[] = [
    { id: 1, user: "StarGazer", rating: 5, text: "Luna's conversations are incredibly immersive! Love the personality.", date: "2h ago" },
    { id: 2, user: "NightOwl", rating: 4, text: "Great responses, sometimes a bit slow during peak hours.", date: "1d ago" },
  ]

  return (
    <div className="h-full bg-background overflow-y-auto pb-24 scrollbar-hide">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <button onClick={onBack} className="p-1.5 -ml-1.5 rounded-lg hover:bg-muted transition-colors">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="font-heading font-semibold text-sm">{character.name}</span>
          <button onClick={onSettings} className="p-1.5 -mr-1.5 rounded-lg hover:bg-muted transition-colors">
            <Settings className="w-5 h-5" />
          </button>
        </div>
        {/* Character mini info */}
        <div className="flex items-center justify-between mt-2">
          <div className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${character.avatar}`} />
            <div className="flex items-center gap-1.5">
              <Circle className={`w-2 h-2 fill-current ${isBotRunning ? "text-success" : "text-muted-foreground"}`} />
              <span className="text-xs text-muted-foreground">{isBotRunning ? "Online" : "Paused"}</span>
            </div>
          </div>
          <button 
            onClick={() => setIsBotRunning(!isBotRunning)}
            className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
              isBotRunning 
                ? "border-destructive/50 text-destructive hover:bg-destructive/10" 
                : "border-success/50 text-success hover:bg-success/10"
            }`}
          >
            {isBotRunning ? "Stop Bot" : "Start Bot"}
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Bot Health Card */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <h3 className="text-xs font-medium text-muted-foreground mb-3">Bot Health</h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex items-center gap-2">
              <Circle className={`w-3 h-3 fill-current ${isBotRunning ? "text-success" : "text-muted-foreground"}`} />
              <div>
                <div className="text-sm font-medium">{isBotRunning ? "Online" : "Paused"}</div>
                <div className="text-[10px] text-muted-foreground">Status</div>
              </div>
            </div>
            <div>
              <div className="text-sm font-medium">{character.uptime}% <span className="text-[10px] text-muted-foreground">(30d)</span></div>
              <div className="w-full h-1 bg-muted rounded-full mt-1">
                <div className="h-full bg-success rounded-full" style={{ width: `${character.uptime}%` }} />
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">Uptime</div>
            </div>
            <div>
              <div className="text-sm font-medium">{character.avgResponse}</div>
              <div className="text-[10px] text-muted-foreground">Avg Response</div>
            </div>
            <div className="flex items-center gap-1.5">
              <Check className="w-3 h-3 text-success" />
              <div>
                <div className="text-sm font-medium text-success">Connected</div>
                <div className="text-[10px] text-muted-foreground">Token Status</div>
              </div>
            </div>
          </div>
        </div>

        {/* Time Filter */}
        <div className="flex gap-1">
          {(["24h", "7d", "30d", "all"] as const).map((filter) => (
            <button
              key={filter}
              onClick={() => setTimeFilter(filter)}
              className={`flex-1 py-1.5 text-xs rounded-lg transition-colors ${
                timeFilter === filter 
                  ? "bg-primary text-primary-foreground" 
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {filter === "all" ? "All time" : filter}
            </button>
          ))}
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-2">
          {metrics.map((metric, i) => (
            <div key={i} className="bg-card rounded-xl p-3 border border-border">
              <div className="flex items-center justify-between mb-1">
                <span className="text-muted-foreground">{metric.icon}</span>
                {metric.change !== 0 && (
                  <div className={`flex items-center gap-0.5 text-[10px] ${metric.change > 0 ? "text-success" : "text-destructive"}`}>
                    {metric.change > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                    {metric.change > 0 ? "+" : ""}{metric.change}%
                  </div>
                )}
              </div>
              <div className="text-lg font-semibold">{metric.value}</div>
              <div className="text-[10px] text-muted-foreground">{metric.label}</div>
              {metric.label === "Rating" && (
                <div className="text-[10px] text-muted-foreground">(2,431 reviews)</div>
              )}
            </div>
          ))}
        </div>

        {/* Chart */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <h3 className="text-xs font-medium text-muted-foreground mb-3">Message Trend (7d)</h3>
          <div className="h-[140px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="colorMessages" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="oklch(0.65 0.12 185)" stopOpacity={0.4}/>
                    <stop offset="95%" stopColor="oklch(0.65 0.12 185)" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis 
                  dataKey="day" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fill: 'oklch(0.65 0.01 260)' }}
                />
                <YAxis hide />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'oklch(0.17 0.01 260)', 
                    border: '1px solid oklch(0.28 0.01 260)',
                    borderRadius: '8px',
                    fontSize: '12px'
                  }}
                />
                <Area 
                  type="monotone" 
                  dataKey="messages" 
                  stroke="oklch(0.65 0.12 185)" 
                  strokeWidth={2}
                  fillOpacity={1} 
                  fill="url(#colorMessages)" 
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Revenue Breakdown */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <h3 className="text-xs font-medium text-muted-foreground mb-3">Your Earnings This Period (70% share)</h3>
          <div className="h-3 rounded-full overflow-hidden flex bg-muted">
            <div className="bg-primary h-full" style={{ width: "75%" }} />
            <div className="bg-secondary h-full" style={{ width: "25%" }} />
          </div>
          <div className="flex justify-between mt-2 text-[10px]">
            <div className="flex items-center gap-1.5">
              <div className="w-2 h-2 rounded-full bg-primary" />
              <span className="text-muted-foreground">Subscription Pool</span>
              <span className="font-medium">234 Stars</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-2 h-2 rounded-full bg-secondary" />
              <span className="text-muted-foreground">Direct Tips</span>
              <span className="font-medium">78 Stars</span>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold">312 Stars</div>
              <div className="text-[10px] text-muted-foreground">Your 70% creator share</div>
            </div>
            <button className="text-xs text-secondary hover:underline flex items-center gap-1">
              Withdraw via @Fragment
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Top Users */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <h3 className="text-xs font-medium text-muted-foreground mb-3">Top User Activity</h3>
          <div className="space-y-2">
            {topUsers.map((user, i) => (
              <div key={user.id} className="flex items-center gap-3">
                <span className="text-[10px] text-muted-foreground w-4">{i + 1}</span>
                <span className="text-xs font-mono flex-1">{user.id}</span>
                <span className="text-xs text-muted-foreground">{user.messages}</span>
                <div className="w-16 h-1.5 bg-muted rounded-full">
                  <div className="h-full bg-secondary rounded-full" style={{ width: `${user.percent}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Reviews */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-medium text-muted-foreground">Recent Reviews</h3>
            <button className="text-[10px] text-secondary hover:underline">See all</button>
          </div>
          <div className="space-y-3">
            {recentReviews.map((review) => (
              <div key={review.id} className="pb-3 border-b border-border last:border-0 last:pb-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium">{review.user}</span>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star 
                        key={i} 
                        className={`w-3 h-3 ${i < review.rating ? "text-warning fill-warning" : "text-muted"}`} 
                      />
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{review.text}</p>
                <span className="text-[10px] text-muted-foreground/60 mt-1 block">{review.date}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Actions */}
      <div className="absolute bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4">
        <div className="flex gap-2">
          <button 
            onClick={onEdit}
            className="flex-1 py-2.5 rounded-xl font-medium text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            <Edit3 className="w-4 h-4" />
            Edit Character
          </button>
          <button className="px-4 py-2.5 rounded-xl text-sm border border-border hover:bg-muted transition-colors">
            <Pause className="w-4 h-4" />
          </button>
          <button className="px-4 py-2.5 rounded-xl text-sm border border-border hover:bg-muted transition-colors">
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================
// SCREEN 2: EDIT CHARACTER
// ============================================
function EditCharacterScreen({ 
  character, 
  onBack, 
  onSave 
}: { 
  character: Character
  onBack: () => void
  onSave: () => void
}) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [expandedSection, setExpandedSection] = useState<string | null>("basics")
  
  // Pre-filled data
  const [name, setName] = useState("Luna the Oracle")
  const [tagline, setTagline] = useState("Mystical guide to cosmic mysteries")
  const [systemPrompt, setSystemPrompt] = useState("You are Luna, a mystical oracle who speaks in poetic riddles about fate and the cosmos...")
  const [welcomeMessage, setWelcomeMessage] = useState("*The crystal ball glows softly* Welcome, seeker. What secrets of the universe do you wish to uncover?")
  const [selectedGenres, setSelectedGenres] = useState(["Fantasy", "Finance"])
  const [selectedLanguages, setSelectedLanguages] = useState(["EN", "RU"])
  const [isAdult, setIsAdult] = useState(false)
  const [hasVoice, setHasVoice] = useState(true)
  const [hasPhoto, setHasPhoto] = useState(false)
  const [basePrice, setBasePrice] = useState("5")
  const [visibility, setVisibility] = useState<"public" | "unlisted" | "private">("public")

  const genres = ["Fantasy", "Sci-Fi", "Romance", "Comedy", "Drama", "Finance", "Education", "Roleplay"]
  const languages = ["EN", "RU", "UK", "KZ", "UZ"]

  const Section = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
    <div className="border-b border-border">
      <button 
        onClick={() => setExpandedSection(expandedSection === id ? null : id)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-muted/50 transition-colors"
      >
        <span className="font-medium text-sm">{title}</span>
        {expandedSection === id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {expandedSection === id && (
        <div className="px-4 pb-4 space-y-4">
          {children}
        </div>
      )}
    </div>
  )

  return (
    <div className="h-full bg-background overflow-y-auto pb-48 scrollbar-hide">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <button onClick={onBack} className="p-1.5 -ml-1.5 rounded-lg hover:bg-muted transition-colors">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="font-heading font-semibold text-sm">Edit Character</span>
          <div className="w-8" />
        </div>
      </div>

      {/* Avatar Preview */}
      <div className="p-4 flex justify-center">
        <div className="relative">
          <div className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${character.avatar}`} />
          <button className="absolute -bottom-1 -right-1 w-7 h-7 bg-primary rounded-full flex items-center justify-center">
            <Upload className="w-3.5 h-3.5 text-primary-foreground" />
          </button>
        </div>
      </div>

      {/* Collapsible Sections */}
      <div className="bg-card mx-4 rounded-xl border border-border overflow-hidden">
        <Section id="basics" title="Basic Info">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Display Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 bg-muted rounded-lg text-sm border border-transparent focus:border-primary focus:outline-none transition-colors"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full px-3 py-2 bg-muted rounded-lg text-sm border border-transparent focus:border-primary focus:outline-none transition-colors"
            />
            <div className="text-[10px] text-muted-foreground text-right mt-1">{tagline.length}/60</div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-2 block">Genres</label>
            <div className="flex flex-wrap gap-1.5">
              {genres.map((genre) => (
                <button
                  key={genre}
                  onClick={() => setSelectedGenres(
                    selectedGenres.includes(genre) 
                      ? selectedGenres.filter(g => g !== genre)
                      : [...selectedGenres, genre]
                  )}
                  className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                    selectedGenres.includes(genre)
                      ? "bg-primary/20 text-primary border border-primary/30"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {genre}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-2 block">Languages</label>
            <div className="flex gap-1.5">
              {languages.map((lang) => (
                <button
                  key={lang}
                  onClick={() => setSelectedLanguages(
                    selectedLanguages.includes(lang)
                      ? selectedLanguages.filter(l => l !== lang)
                      : [...selectedLanguages, lang]
                  )}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    selectedLanguages.includes(lang)
                      ? "bg-secondary/20 text-secondary border border-secondary/30"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm">Adult Content (18+)</div>
              <div className="text-[10px] text-muted-foreground">Enable mature themes</div>
            </div>
            <button
              onClick={() => setIsAdult(!isAdult)}
              className={`w-11 h-6 rounded-full transition-colors relative ${isAdult ? "bg-destructive" : "bg-muted"}`}
            >
              <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${isAdult ? "left-6" : "left-1"}`} />
            </button>
          </div>
        </Section>

        <Section id="personality" title="Personality">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">System Prompt</label>
            <textarea
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              rows={4}
              className="w-full px-3 py-2 bg-muted rounded-lg text-sm border border-transparent focus:border-primary focus:outline-none transition-colors resize-none"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Welcome Message</label>
            <textarea
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 bg-muted rounded-lg text-sm border border-transparent focus:border-primary focus:outline-none transition-colors resize-none"
            />
          </div>
        </Section>

        <Section id="capabilities" title="Capabilities">
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-primary" />
                <span className="text-sm">Text Chat</span>
              </div>
              <Check className="w-4 h-4 text-success" />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-2">
                <Mic className="w-4 h-4 text-secondary" />
                <span className="text-sm">Voice Messages</span>
              </div>
              <button
                onClick={() => setHasVoice(!hasVoice)}
                className={`w-11 h-6 rounded-full transition-colors relative ${hasVoice ? "bg-secondary" : "bg-muted"}`}
              >
                <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${hasVoice ? "left-6" : "left-1"}`} />
              </button>
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-warning" />
                <span className="text-sm">Photo Generation</span>
                <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">PLUS</span>
              </div>
              <button
                onClick={() => setHasPhoto(!hasPhoto)}
                className={`w-11 h-6 rounded-full transition-colors relative ${hasPhoto ? "bg-warning" : "bg-muted"}`}
              >
                <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${hasPhoto ? "left-6" : "left-1"}`} />
              </button>
            </div>
          </div>
        </Section>

        <Section id="pricing" title="Access & Visibility">
          <div>
            <label className="text-xs text-muted-foreground mb-2 block">Access Level</label>
            <div className="flex gap-2">
              <button className="flex-1 py-2 rounded-lg text-xs font-medium bg-success/20 text-success border border-success/30">
                Free
              </button>
              <button className="flex-1 py-2 rounded-lg text-xs font-medium bg-muted text-muted-foreground">
                Plus Only
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2">Free characters can be used by all users within their daily energy limit.</p>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-2 block">Visibility</label>
            <div className="flex gap-2">
              {(["public", "unlisted", "private"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setVisibility(v)}
                  className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                    visibility === v
                      ? "bg-primary/20 text-primary border border-primary/30"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {v.charAt(0).toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </Section>
      </div>

      {/* Danger Zone */}
      <div className="mx-4 mt-4 bg-destructive/5 border border-destructive/20 rounded-xl p-4">
        <h3 className="text-sm font-medium text-destructive mb-2 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          Danger Zone
        </h3>
        <p className="text-[11px] text-muted-foreground mb-3">
          Deleting your character is permanent and cannot be undone. All data, messages, and earnings history will be lost.
        </p>
        <button 
          onClick={() => setShowDeleteConfirm(true)}
          className="w-full py-2 rounded-lg text-sm font-medium border border-destructive text-destructive hover:bg-destructive/10 transition-colors"
        >
          Delete Character
        </button>
      </div>

      {/* Delete Confirmation Dialog */}
      {showDeleteConfirm && (
        <div className="absolute inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-card rounded-2xl p-5 w-full max-w-[280px] border border-border">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-destructive/20 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <h4 className="font-semibold text-sm">Delete Character?</h4>
                <p className="text-[11px] text-muted-foreground">This cannot be undone</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              You will lose all messages, user data, and 312 Stars in pending earnings.
            </p>
            <div className="flex gap-2">
              <button 
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2 rounded-lg text-sm font-medium bg-muted hover:bg-muted/80 transition-colors"
              >
                Cancel
              </button>
              <button className="flex-1 py-2 rounded-lg text-sm font-medium bg-destructive text-destructive-foreground hover:opacity-90 transition-opacity">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Actions */}
      <div className="absolute bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 space-y-2">
        <button 
          onClick={onSave}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" />
          Save Changes
        </button>
        <button 
          onClick={onBack}
          className="w-full py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          Discard Changes
        </button>
      </div>
    </div>
  )
}

// ============================================
// MAIN PAGE
// ============================================
export default function AnalyticsFlowPage() {
  const [activeScreen, setActiveScreen] = useState(1)

  const character: Character = {
    id: 1,
    name: "Luna the Oracle",
    avatar: "from-violet-500 to-fuchsia-500",
    status: "online",
    uptime: 99.2,
    avgResponse: "1.8s",
    tokenStatus: "connected"
  }

  return (
    <div className="min-h-screen bg-background p-8">
      {/* Page Header */}
      <div className="max-w-6xl mx-auto mb-8">
        <h1 className="font-heading text-2xl font-bold mb-2">Character Management Flow</h1>
        <p className="text-muted-foreground text-sm">Analytics dashboard and character editing screens</p>
      </div>

      {/* Phone Frames Gallery */}
      <div className="overflow-x-auto pb-8 scrollbar-hide">
        <div className="flex gap-8 px-4 min-w-max">
          <PhoneFrame label="Screen 1: Character Analytics">
            <CharacterAnalyticsScreen 
              character={character}
              onBack={() => {}}
              onEdit={() => setActiveScreen(2)}
              onSettings={() => {}}
            />
          </PhoneFrame>
          
          <PhoneFrame label="Screen 2: Edit Character">
            <EditCharacterScreen 
              character={character}
              onBack={() => setActiveScreen(1)}
              onSave={() => setActiveScreen(1)}
            />
          </PhoneFrame>
        </div>
      </div>

      {/* Navigation hint */}
      <div className="text-center text-xs text-muted-foreground mt-4">
        Scroll horizontally to view all screens. Click "Edit Character" in Screen 1 to see the flow.
      </div>
    </div>
  )
}
