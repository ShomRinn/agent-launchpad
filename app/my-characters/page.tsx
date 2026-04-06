"use client"

import { useState, memo } from "react"
import Link from "next/link"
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
  Clock,
  MoreHorizontal,
  Edit3,
  Trash2,
  ExternalLink,
  AlertCircle,
} from "lucide-react"
import { BottomNav, gradients } from "@/components/app-shell"

// ============================================================================
// DATA
// ============================================================================
interface MyCharacter {
  id: number
  name: string
  status: "online" | "review" | "draft"
  messages: string
  users: string
  earnings: string
  gradient: number
  capabilities: string[]
  rating: number
  trend: "up" | "down" | "stable"
  created: string
}

const myCharacters: MyCharacter[] = [
  { 
    id: 1, 
    name: "Luna the Oracle", 
    status: "online", 
    messages: "45.2K", 
    users: "6.8K", 
    earnings: "1,240", 
    gradient: 0, 
    capabilities: ["text", "voice"],
    rating: 4.8,
    trend: "up",
    created: "3 months ago"
  },
  { 
    id: 2, 
    name: "Dr. Ada", 
    status: "review", 
    messages: "12.1K", 
    users: "2.3K", 
    earnings: "380", 
    gradient: 1, 
    capabilities: ["text"],
    rating: 4.5,
    trend: "stable",
    created: "2 weeks ago"
  },
  { 
    id: 3, 
    name: "Captain Volkov", 
    status: "draft", 
    messages: "0", 
    users: "0", 
    earnings: "0", 
    gradient: 2, 
    capabilities: ["text", "voice", "photo"],
    rating: 0,
    trend: "stable",
    created: "2 days ago"
  },
]

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================
const StatsSummary = memo(function StatsSummary() {
  const stats = [
    { label: "Characters", value: "3" },
    { label: "Total Messages", value: "57.3K" },
    { label: "Stars Earned", value: "1,620" },
    { label: "Avg Rating", value: "4.7" },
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

const CharacterCard = memo(function CharacterCard({ character }: { character: MyCharacter }) {
  const [showMenu, setShowMenu] = useState(false)
  
  return (
    <div className={`bg-card rounded-xl border transition-colors ${
      character.status === "review" ? "border-warning/30 opacity-80" : "border-border hover:border-primary/30"
    }`}>
      <div className="p-4">
        <div className="flex items-start gap-3">
          <div className={`w-14 h-14 rounded-xl bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center shrink-0`}>
            <span className="text-xl font-bold text-white">{character.name.slice(0, 2).toUpperCase()}</span>
          </div>
          
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="font-semibold text-sm truncate">{character.name}</h3>
              <div className={`w-2 h-2 rounded-full shrink-0 ${
                character.status === "online" ? "bg-success" :
                character.status === "review" ? "bg-warning" : "bg-muted-foreground"
              }`} />
              <span className={`text-[10px] ${
                character.status === "online" ? "text-success" :
                character.status === "review" ? "text-warning" : "text-muted-foreground"
              }`}>
                {character.status === "online" ? "Online" : character.status === "review" ? "In Review" : "Draft"}
              </span>
            </div>
            
            {character.status === "review" ? (
              <div className="flex items-center gap-1 text-warning text-xs">
                <AlertCircle className="w-3 h-3" />
                <span>Pending moderation review</span>
              </div>
            ) : character.status === "draft" ? (
              <Link href="/create" className="text-xs text-primary hover:underline">
                Continue editing
              </Link>
            ) : (
              <>
                <div className="flex items-center gap-3 mb-2">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <MessageSquare className="w-3 h-3" />
                    {character.messages}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Users className="w-3 h-3" />
                    {character.users}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-primary">
                    <Star className="w-3 h-3" />
                    {character.earnings}
                  </div>
                  {character.trend === "up" && (
                    <div className="flex items-center gap-0.5 text-[10px] text-success">
                      <TrendingUp className="w-3 h-3" />
                    </div>
                  )}
                </div>
                
                <div className="flex items-center gap-1.5">
                  {character.capabilities.includes("text") && (
                    <div className="w-5 h-5 rounded bg-muted flex items-center justify-center" title="Text">
                      <MessageSquare className="w-3 h-3 text-muted-foreground" />
                    </div>
                  )}
                  {character.capabilities.includes("voice") && (
                    <div className="w-5 h-5 rounded bg-secondary/20 flex items-center justify-center" title="Voice">
                      <Mic className="w-3 h-3 text-secondary" />
                    </div>
                  )}
                  {character.capabilities.includes("photo") && (
                    <div className="w-5 h-5 rounded bg-secondary/20 flex items-center justify-center" title="Photo">
                      <Camera className="w-3 h-3 text-secondary" />
                    </div>
                  )}
                  <div className="flex items-center gap-0.5 ml-2 text-[10px] text-muted-foreground">
                    <Star className="w-2.5 h-2.5 fill-warning text-warning" />
                    {character.rating > 0 ? character.rating : "-"}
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
                  <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors">
                    <Edit3 className="w-4 h-4" />
                    Edit
                  </button>
                  <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors">
                    <BarChart3 className="w-4 h-4" />
                    Analytics
                  </button>
                  <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors">
                    <ExternalLink className="w-4 h-4" />
                    View in Catalog
                  </button>
                  <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors">
                    <Settings className="w-4 h-4" />
                    Settings
                  </button>
                  <div className="border-t border-border" />
                  <button className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors">
                    <Trash2 className="w-4 h-4" />
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      
      {character.status === "online" && (
        <div className="px-4 pb-3">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
            <span>Last 7 days</span>
            <span className="text-success">+12%</span>
          </div>
          <div className="flex items-end gap-1 h-8">
            {[4, 6, 5, 8, 7, 9, 11].map((h, i) => (
              <div 
                key={i} 
                className={`flex-1 rounded-sm transition-colors ${i === 6 ? "bg-primary" : "bg-primary/30"}`} 
                style={{ height: `${h * 3}px` }} 
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

const EarningsOverview = memo(function EarningsOverview() {
  return (
    <Link
      href="/earnings"
      className="block bg-gradient-to-br from-primary/20 to-secondary/20 rounded-xl p-4 border border-primary/30 hover:border-primary/50 transition-colors"
    >
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-xs text-muted-foreground">Total Earnings</div>
          <div className="text-2xl font-bold flex items-center gap-1">
            1,620 <Star className="w-5 h-5 text-primary" />
          </div>
        </div>
        <span className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium">
          View Details
        </span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BarChart3 className="w-3 h-3" />
        <span>Tap for full earnings dashboard</span>
      </div>
    </Link>
  )
})

const CreatorTips = memo(function CreatorTips() {
  return (
    <div className="bg-card rounded-xl p-4 border border-border">
      <h3 className="font-semibold text-sm mb-2">Creator Tips</h3>
      <ul className="space-y-2 text-xs text-muted-foreground">
        <li className="flex items-start gap-2">
          <span className="text-primary">1.</span>
          Characters with voice earn 40% more on average
        </li>
        <li className="flex items-start gap-2">
          <span className="text-primary">2.</span>
          Update your welcome message to increase engagement
        </li>
        <li className="flex items-start gap-2">
          <span className="text-primary">3.</span>
          Respond to user feedback to improve ratings
        </li>
      </ul>
    </div>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function MyCharactersPage() {
  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold font-heading">My Characters</h1>
          <Link 
            href="/create"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            Create
          </Link>
        </div>
      </div>
      
      <div className="p-4 space-y-4">
        <StatsSummary />
        <EarningsOverview />
        
        <div>
          <h2 className="font-semibold text-sm mb-3">Your Characters</h2>
          <div className="space-y-3">
            {myCharacters.map((character) => (
              <CharacterCard key={character.id} character={character} />
            ))}
          </div>
        </div>
        
        <Link
          href="/create"
          className="block w-full border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-primary/50 hover:bg-card/50 transition-colors"
        >
          <div className="w-12 h-12 rounded-xl bg-muted mx-auto mb-2 flex items-center justify-center">
            <Plus className="w-6 h-6 text-muted-foreground" />
          </div>
          <p className="text-sm text-muted-foreground">Create another character</p>
        </Link>
        
        <CreatorTips />
      </div>
      
      <BottomNav active="characters" />
    </div>
  )
}
