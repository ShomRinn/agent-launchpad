"use client"

import { useState, use, memo } from "react"
import Link from "next/link"
import {
  ChevronLeft,
  Star,
  MessageCircle,
  Mic,
  Camera,
  Heart,
  Share2,
  Bookmark,
  Lock,
  Play,
  ThumbsUp,
  ThumbsDown,
  Clock,
  Globe,
  Users,
  Zap,
  Send,
} from "lucide-react"
import { characters, getCharacterById } from "@/lib/characters"
import { gradients, genreColors } from "@/components/app-shell"

// ============================================================================
// COMPONENTS
// ============================================================================
const InfoCard = memo(function InfoCard({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="p-3 bg-card rounded-xl">
      <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
        <Icon className="w-3.5 h-3.5" />
        <span className="text-[10px]">{label}</span>
      </div>
      <p className="text-sm font-medium">{value}</p>
    </div>
  )
})

const ReviewCard = memo(function ReviewCard({ name, rating, text, time, helpful, onVote }: { name: string; rating: number; text: string; time: string; helpful: number; onVote: (type: 'up' | 'down') => void }) {
  const [voted, setVoted] = useState<'up' | 'down' | null>(null)
  const [helpfulCount, setHelpfulCount] = useState(helpful)
  
  const handleVote = (type: 'up' | 'down') => {
    if (voted === type) {
      setVoted(null)
      if (type === 'up') setHelpfulCount(helpful)
    } else {
      setVoted(type)
      if (type === 'up') setHelpfulCount(helpful + 1)
      else setHelpfulCount(helpful)
    }
    onVote(type)
  }
  
  return (
    <div className="bg-card rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/50 to-secondary/50 flex items-center justify-center">
            <span className="text-[10px] font-medium">{name[0]}</span>
          </div>
          <div>
            <div className="text-xs font-medium">{name}</div>
            <div className="flex items-center gap-0.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} className={`w-2.5 h-2.5 ${i < rating ? "fill-warning text-warning" : "text-muted"}`} />
              ))}
            </div>
          </div>
        </div>
        <span className="text-[10px] text-muted-foreground">{time}</span>
      </div>
      <p className="text-xs text-muted-foreground mb-2">{text}</p>
      <div className="flex items-center gap-3 text-muted-foreground">
        <button 
          onClick={() => handleVote('up')}
          className={`flex items-center gap-1 text-[10px] transition-colors ${voted === 'up' ? 'text-primary' : 'hover:text-foreground'}`}
        >
          <ThumbsUp className={`w-3 h-3 ${voted === 'up' ? 'fill-primary' : ''}`} />
          {helpfulCount}
        </button>
        <button 
          onClick={() => handleVote('down')}
          className={`flex items-center gap-1 text-[10px] transition-colors ${voted === 'down' ? 'text-destructive' : 'hover:text-foreground'}`}
        >
          <ThumbsDown className={`w-3 h-3 ${voted === 'down' ? 'fill-destructive' : ''}`} />
        </button>
      </div>
    </div>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function CharacterDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [isFavorite, setIsFavorite] = useState(false)
  const [isBookmarked, setIsBookmarked] = useState(false)
  const [showAllReviews, setShowAllReviews] = useState(false)
  
  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: character?.name || 'Character',
          text: character?.description || 'Check out this character!',
          url: window.location.href,
        })
      } catch {
        // User cancelled or error
      }
    } else {
      // Fallback: copy to clipboard
      navigator.clipboard.writeText(window.location.href)
      alert('Link copied to clipboard!')
    }
  }
  
  const character = getCharacterById(id)
  
  if (!character) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground">Character not found</p>
          <Link href="/catalog" className="text-primary text-sm mt-2 hover:underline">
            Back to Catalog
          </Link>
        </div>
      </div>
    )
  }

  const reviews = [
    { name: "StarGazer", rating: 5, text: "Amazing conversations! Really feels like talking to a friend.", time: "2h ago", helpful: 12 },
    { name: "NightOwl", rating: 4, text: "Great personality, responses are quick and engaging.", time: "1d ago", helpful: 8 },
    { name: "Dreamer", rating: 5, text: "Best character I've chatted with so far!", time: "3d ago", helpful: 24 },
  ]
  
  const ratingBars = [
    { stars: 5, percent: 72 },
    { stars: 4, percent: 18 },
    { stars: 3, percent: 6 },
    { stars: 2, percent: 2 },
    { stars: 1, percent: 2 },
  ]

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Hero Section */}
      <div className={`relative h-48 bg-gradient-to-br ${gradients[character.gradient]}`}>
        <div className="absolute inset-0 bg-gradient-to-t from-background to-transparent" />
        
        {/* Back Button */}
        <Link
          href="/catalog"
          className="absolute top-4 left-4 w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center z-10"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>
        
        {/* Action Buttons */}
        <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
          <button
            onClick={() => setIsFavorite(!isFavorite)}
            className="w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center"
          >
            <Heart className={`w-4 h-4 ${isFavorite ? "fill-destructive text-destructive" : ""}`} />
          </button>
          <button
            onClick={() => setIsBookmarked(!isBookmarked)}
            className="w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center"
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? "fill-primary text-primary" : ""}`} />
          </button>
          <button 
            onClick={handleShare}
            className="w-8 h-8 rounded-full bg-background/50 backdrop-blur-sm flex items-center justify-center"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
        
        {/* Avatar */}
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2">
          <div className={`w-24 h-24 rounded-2xl bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center ring-4 ring-background shadow-xl`}>
            <span className="text-3xl font-bold text-white/90">{character.initials}</span>
          </div>
          <div className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full ${character.online ? "bg-success" : "bg-muted-foreground"} ring-2 ring-background`} />
        </div>
      </div>
      
      {/* Content */}
      <div className="px-4 pt-16 space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="flex items-center justify-center gap-2 mb-1">
            <h1 className="text-xl font-bold">{character.name}</h1>
            {character.badge && (
              <>
                {character.badge === "NEW" && <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-success text-success-foreground">NEW</span>}
                {character.badge === "TRENDING" && <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-gradient-to-r from-orange-500 to-red-500 text-white">HOT</span>}
                {character.badge === "18+" && <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-900/80 text-rose-200">18+</span>}
              </>
            )}
          </div>
          <p className="text-sm text-muted-foreground mb-2">{character.creator}</p>
          
          <div className="flex items-center justify-center gap-3 mb-3">
            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${genreColors[character.genre] || "bg-muted text-muted-foreground"}`}>
              {character.genre}
            </span>
            <div className="flex items-center gap-1">
              <Star className="w-4 h-4 fill-warning text-warning" />
              <span className="font-semibold">{character.rating}</span>
              <span className="text-muted-foreground text-sm">({character.reviews})</span>
            </div>
          </div>
          
          {/* Capabilities */}
          <div className="flex items-center justify-center gap-2">
            <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
              <MessageCircle className="w-3 h-3" />
              <span>Text</span>
            </div>
            {character.hasVoice ? (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
                <Mic className="w-3 h-3" />
                <span>Voice</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs text-muted-foreground">
                <Lock className="w-3 h-3" />
                <span>Voice</span>
              </div>
            )}
            {character.hasPhoto ? (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs">
                <Camera className="w-3 h-3" />
                <span>Photo</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 px-2 py-1 bg-card rounded-lg text-xs text-muted-foreground">
                <Lock className="w-3 h-3" />
                <span>Photo</span>
              </div>
            )}
          </div>
        </div>
        
        {/* Description */}
        <div className="bg-card rounded-xl p-4">
          <p className="text-sm leading-relaxed">{character.description}</p>
        </div>
        
        {/* Stats */}
        <div className="grid grid-cols-2 gap-2">
          <InfoCard icon={MessageCircle} label="Total Messages" value={character.messages} />
          <InfoCard icon={Users} label="Active Users" value={character.users} />
          <InfoCard icon={Clock} label="Response Time" value={character.responseTime || "~2s"} />
          <InfoCard icon={Globe} label="Languages" value={character.languages?.join(", ") || "English"} />
        </div>
        
        {/* Capabilities */}
        {character.capabilities && (
          <div>
            <h3 className="text-sm font-semibold mb-2">What I can help with</h3>
            <div className="flex flex-wrap gap-2">
              {character.capabilities.map((cap) => (
                <span key={cap} className="px-2.5 py-1 bg-card rounded-lg text-xs">
                  {cap}
                </span>
              ))}
            </div>
          </div>
        )}
        
        {/* Sample Conversation */}
        <div>
          <h3 className="text-sm font-semibold mb-2">Sample Conversation</h3>
          <div className="bg-card rounded-xl p-3 space-y-3">
            <div className="flex justify-end">
              <div className="max-w-[80%] bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-3 py-2 text-sm">
                Hello! I heard you can help with advice?
              </div>
            </div>
            <div className="flex gap-2">
              <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center shrink-0`}>
                <span className="text-[8px] font-bold text-white/90">{character.initials}</span>
              </div>
              <div className="max-w-[80%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2 text-sm">
                Of course! I&apos;m here to listen and help you find your way. What&apos;s on your mind today?
              </div>
            </div>
            {character.hasVoice && (
              <div className="flex gap-2">
                <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center shrink-0`}>
                  <span className="text-[8px] font-bold text-white/90">{character.initials}</span>
                </div>
                <div className="max-w-[80%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2">
                  <div className="flex items-center gap-2">
                    <button className="w-6 h-6 rounded-full bg-secondary/20 flex items-center justify-center">
                      <Play className="w-3 h-3 text-secondary ml-0.5" />
                    </button>
                    <div className="flex-1 h-4 flex items-center gap-0.5">
                      {[8, 12, 6, 14, 5, 15, 7, 10, 13, 9, 11, 4, 8, 14, 6, 12, 5, 10, 7, 13].map((h, j) => (
                        <div
                          key={j}
                          className="w-0.5 bg-secondary/60 rounded-full"
                          style={{ height: `${h}px` }}
                        />
                      ))}
                    </div>
                    <span className="text-[10px] text-muted-foreground">0:04</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        
        {/* Reviews */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">Reviews</h3>
            <button 
              onClick={() => setShowAllReviews(!showAllReviews)}
              className="text-xs text-primary hover:underline"
            >
              {showAllReviews ? "Show less" : "See all"}
            </button>
          </div>
          
          {/* Rating Summary */}
          <div className="bg-card rounded-xl p-3 mb-3">
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div className="text-3xl font-bold">{character.rating}</div>
                <div className="flex items-center justify-center gap-0.5 mb-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className={`w-3 h-3 ${i < Math.round(character.rating) ? "fill-warning text-warning" : "text-muted"}`} />
                  ))}
                </div>
                <div className="text-[10px] text-muted-foreground">{character.reviews} reviews</div>
              </div>
              <div className="flex-1 space-y-1">
                {ratingBars.map((bar) => (
                  <div key={bar.stars} className="flex items-center gap-2">
                    <span className="text-[10px] w-3">{bar.stars}</span>
                    <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-warning rounded-full" style={{ width: `${bar.percent}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          
          {/* Review Cards */}
          <div className="space-y-2">
            {(showAllReviews ? reviews : reviews.slice(0, 2)).map((review) => (
              <ReviewCard 
                key={review.name} 
                {...review} 
                onVote={() => {}}
              />
            ))}
          </div>
        </div>
        
        {/* Similar Characters */}
        <div>
          <h3 className="text-sm font-semibold mb-3">Similar Characters</h3>
          <div className="flex gap-3 overflow-x-auto scrollbar-hide -mx-4 px-4 pb-2">
            {characters
              .filter(c => c.id !== character.id && c.genre === character.genre)
              .slice(0, 4)
              .map((c) => (
                <Link
                  key={c.id}
                  href={`/catalog/${c.id}`}
                  className="shrink-0 w-20 text-center"
                >
                  <div className={`w-14 h-14 mx-auto rounded-xl bg-gradient-to-br ${gradients[c.gradient]} flex items-center justify-center mb-1`}>
                    <span className="text-base font-bold text-white/90">{c.initials}</span>
                  </div>
                  <p className="text-[10px] font-medium truncate">{c.name}</p>
                  <div className="flex items-center justify-center gap-0.5">
                    <Star className="w-2 h-2 fill-warning text-warning" />
                    <span className="text-[9px] text-muted-foreground">{c.rating}</span>
                  </div>
                </Link>
              ))}
          </div>
        </div>
      </div>
      
      {/* Fixed Bottom CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-md border-t border-border p-4 safe-area-bottom">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <div className="text-xs text-muted-foreground mb-0.5">Access</div>
            <div className="text-sm font-semibold flex items-center gap-1">
              {character.price === "Free" ? (
                <span className="text-success">Free</span>
              ) : (
                <>
                  <span className="text-primary">Plus Only</span>
                  <Lock className="w-3 h-3 text-primary" />
                </>
              )}
            </div>
          </div>
          <Link
            href="/chat"
            className="flex-1 py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
          >
            <Send className="w-4 h-4" />
            Start Chatting
          </Link>
        </div>
      </div>
    </div>
  )
}
