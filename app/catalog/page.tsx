"use client"

import { useState, useMemo, memo } from "react"
import Link from "next/link"
import {
  Search,
  Filter,
  Grid3X3,
  List,
  Zap,
  MessageCircle,
  Mic,
  Camera,
  Star,
  X,
  TrendingUp,
} from "lucide-react"
import { BottomNav, gradients, genreColors, genreEmojis, EnergyPill } from "@/components/app-shell"
import { characters, type Character } from "@/lib/characters"

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================
const GenrePill = memo(function GenrePill({ 
  genre, 
  selected = false, 
  onClick 
}: { 
  genre: string
  selected?: boolean
  onClick?: () => void 
}) {
  const emoji = genreEmojis[genre] || ""
  const is18Plus = genre === "18+"
  
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full font-medium text-xs whitespace-nowrap transition-all px-3 py-1.5 ${
        selected 
          ? is18Plus 
            ? "bg-rose-900/50 text-rose-200 border border-rose-500/50"
            : "bg-primary text-primary-foreground" 
          : is18Plus
            ? "bg-transparent text-rose-300/70 border border-rose-500/30 hover:bg-rose-900/20"
            : "bg-transparent text-muted-foreground border border-border hover:bg-muted"
      }`}
    >
      <span>{emoji}</span>
      <span>{genre}</span>
    </button>
  )
})

const GridCard = memo(function GridCard({ character }: { character: Character }) {
  return (
    <Link
      href={`/catalog/${character.id}`}
      className="relative bg-card rounded-xl overflow-hidden transition-all duration-200 cursor-pointer hover:scale-[1.02] hover:shadow-lg hover:shadow-primary/10 text-left w-full block"
      style={{ height: 200 }}
    >
      <div className={`relative h-[55%] bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center`}>
        <div className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ${character.online ? "bg-success" : "bg-muted-foreground"} ring-2 ring-card`} />
        
        {character.badge && (
          <div className="absolute top-2 left-2">
            {character.badge === "NEW" && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-success text-success-foreground">NEW</span>
            )}
            {character.badge === "TRENDING" && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-gradient-to-r from-orange-500 to-red-500 text-white">HOT</span>
            )}
            {character.badge === "18+" && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-900/80 text-rose-200 border border-rose-500/50">18+</span>
            )}
          </div>
        )}
        
        <span className="text-3xl font-bold text-white/90">{character.initials}</span>
        
        <div className="absolute bottom-2 left-2 flex items-center gap-1 bg-background/30 backdrop-blur-md rounded-full px-1.5 py-0.5">
          <MessageCircle className="w-2.5 h-2.5 text-white/90" />
          {character.hasVoice && <Mic className="w-2.5 h-2.5 text-white/90" />}
          {character.hasPhoto && <Camera className="w-2.5 h-2.5 text-white/90" />}
        </div>
        
        <div className="absolute bottom-2 right-2 flex items-center gap-0.5 text-[10px] text-white font-medium">
          <Star className="w-2.5 h-2.5 fill-warning text-warning" />
          {character.rating}
        </div>
      </div>
      
      <div className="p-2.5 space-y-0.5">
        <div className="flex items-center justify-between gap-1">
          <h4 className="font-semibold text-foreground text-sm truncate">{character.name}</h4>
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${genreColors[character.genre] || "bg-muted text-muted-foreground"}`}>
            {character.genre}
          </span>
        </div>
        <p className="text-[10px] text-muted-foreground">{character.creator}</p>
        <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-0.5">
          <span>{character.messages} msgs</span>
          <span className={`font-medium px-1.5 py-0.5 rounded ${character.price === "Free" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"}`}>
            {character.price === "Free" ? "Free" : "Plus"}
          </span>
        </div>
      </div>
    </Link>
  )
})

const ListCard = memo(function ListCard({ character }: { character: Character }) {
  return (
    <Link
      href={`/catalog/${character.id}`}
      className="flex items-center gap-3 bg-card rounded-xl p-3 transition-colors hover:bg-card/80 cursor-pointer"
    >
      <div className={`relative w-12 h-12 rounded-xl bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center shrink-0`}>
        <span className="text-lg font-bold text-white/90">{character.initials}</span>
        <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ${character.online ? "bg-success" : "bg-muted-foreground"} ring-2 ring-card`} />
      </div>
      
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h4 className="font-semibold text-sm truncate">{character.name}</h4>
          {character.badge && (
            <>
              {character.badge === "NEW" && <span className="px-1 py-0.5 rounded text-[8px] font-bold bg-success text-success-foreground">NEW</span>}
              {character.badge === "TRENDING" && <span className="px-1 py-0.5 rounded text-[8px] font-bold bg-gradient-to-r from-orange-500 to-red-500 text-white">HOT</span>}
            </>
          )}
        </div>
        <p className="text-[10px] text-muted-foreground truncate">{character.description}</p>
        <div className="flex items-center gap-2 mt-1">
          <div className="flex items-center gap-0.5">
            <Star className="w-2.5 h-2.5 fill-warning text-warning" />
            <span className="text-[10px]">{character.rating}</span>
          </div>
          <span className="text-[10px] text-muted-foreground">{character.messages} msgs</span>
          <div className="flex items-center gap-0.5 text-muted-foreground">
            <MessageCircle className="w-2.5 h-2.5" />
            {character.hasVoice && <Mic className="w-2.5 h-2.5" />}
            {character.hasPhoto && <Camera className="w-2.5 h-2.5" />}
          </div>
        </div>
      </div>
      
      <span className={`font-medium px-2 py-1 rounded-lg text-xs ${character.price === "Free" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"}`}>
        {character.price === "Free" ? "Free" : "Plus"}
      </span>
    </Link>
  )
})

const FeaturedCard = memo(function FeaturedCard({ character }: { character: Character }) {
  return (
    <Link
      href={`/catalog/${character.id}`}
      className="relative bg-gradient-to-br from-card to-card/50 rounded-2xl p-3 border border-primary/30 hover:border-primary/50 transition-colors min-w-[160px] shrink-0"
    >
      <div className="absolute top-0 right-0 w-20 h-20 bg-primary/10 rounded-full blur-2xl" />
      <div className="flex items-center gap-3 mb-2">
        <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradients[character.gradient]} flex items-center justify-center`}>
          <span className="text-base font-bold text-white/90">{character.initials}</span>
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-semibold text-sm truncate">{character.name}</h4>
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Star className="w-2.5 h-2.5 fill-warning text-warning" />
            {character.rating} · {character.messages}
          </div>
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground line-clamp-2">{character.description}</p>
      {character.badge === "TRENDING" && (
        <div className="absolute top-2 right-2 flex items-center gap-1 text-[10px] text-orange-400">
          <TrendingUp className="w-3 h-3" />
        </div>
      )}
    </Link>
  )
})

// ============================================================================
// MAIN PAGE
// ============================================================================
const genres = ["All", "Romance", "Fantasy", "Anime", "Helper", "Roleplay", "Comedy", "Horror", "Sci-Fi"]

export default function CatalogPage() {
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedGenre, setSelectedGenre] = useState("All")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [showFilters, setShowFilters] = useState(false)
  const [show18Plus, setShow18Plus] = useState(false)
  
  const featuredCharacters = useMemo(() => 
    characters.filter(c => c.badge === "TRENDING" || c.rating >= 4.8).slice(0, 3),
    []
  )
  
  const filteredCharacters = useMemo(() => 
    characters.filter(c => {
      const matchesSearch = searchQuery === "" || 
        c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.description?.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesGenre = selectedGenre === "All" || c.genre === selectedGenre
      const matches18Plus = show18Plus || c.badge !== "18+"
      return matchesSearch && matchesGenre && matches18Plus
    }),
    [searchQuery, selectedGenre, show18Plus]
  )

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Top Bar */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-xl font-bold font-heading">Catalog</h1>
          <EnergyPill />
        </div>
        
        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search characters..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-muted/50 rounded-xl pl-10 pr-20 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`p-1.5 rounded-lg transition-colors ${showFilters ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              <Filter className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode(viewMode === "grid" ? "list" : "grid")}
              className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted transition-colors"
            >
              {viewMode === "grid" ? <List className="w-4 h-4" /> : <Grid3X3 className="w-4 h-4" />}
            </button>
          </div>
        </div>
        
        {/* Filters Panel */}
        {showFilters && (
          <div className="mt-3 p-3 bg-card rounded-xl border border-border space-y-3">
            <div>
              <span className="text-xs text-muted-foreground mb-2 block">Access</span>
              <div className="flex gap-2">
                {["Free", "Plus Only", "Any"].map((access) => (
                  <button
                    key={access}
                    className="px-2.5 py-1 bg-muted text-muted-foreground rounded-lg text-xs hover:bg-primary hover:text-primary-foreground transition-colors"
                  >
                    {access}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground mb-2 block">Capabilities</span>
              <div className="flex gap-2">
                {["Voice", "Photo", "Any"].map((cap) => (
                  <button
                    key={cap}
                    className="px-2.5 py-1 bg-muted text-muted-foreground rounded-lg text-xs hover:bg-primary hover:text-primary-foreground transition-colors"
                  >
                    {cap}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs">Show 18+ content</span>
              <button
                onClick={() => setShow18Plus(!show18Plus)}
                className={`w-10 h-5 rounded-full transition-colors ${show18Plus ? "bg-primary" : "bg-muted"}`}
              >
                <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${show18Plus ? "translate-x-5" : "translate-x-0.5"}`} />
              </button>
            </div>
          </div>
        )}
        
        {/* Genre Pills */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide mt-3 -mx-4 px-4">
          {genres.map((genre) => (
            <GenrePill
              key={genre}
              genre={genre}
              selected={selectedGenre === genre}
              onClick={() => setSelectedGenre(genre)}
            />
          ))}
          <GenrePill
            genre="18+"
            selected={show18Plus}
            onClick={() => setShow18Plus(!show18Plus)}
          />
        </div>
      </div>
      
      {/* Content */}
      <div className="px-4 py-4 space-y-6">
        {/* Featured Section */}
        {selectedGenre === "All" && searchQuery === "" && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold">Trending Now</h2>
            </div>
            <div className="flex gap-3 overflow-x-auto scrollbar-hide -mx-4 px-4 pb-2">
              {featuredCharacters.map((c) => (
                <FeaturedCard key={c.id} character={c} />
              ))}
            </div>
          </section>
        )}
        
        {/* Main Grid/List */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold">
              {selectedGenre === "All" ? "All Characters" : selectedGenre}
            </h2>
            <span className="text-xs text-muted-foreground">{filteredCharacters.length} results</span>
          </div>
          
          {viewMode === "grid" ? (
            <div className="grid grid-cols-2 gap-3">
              {filteredCharacters.map((c) => (
                <GridCard key={c.id} character={c} />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredCharacters.map((c) => (
                <ListCard key={c.id} character={c} />
              ))}
            </div>
          )}
          
          {filteredCharacters.length === 0 && (
            <div className="text-center py-12">
              <p className="text-muted-foreground text-sm">No characters found</p>
              <button 
                onClick={() => { setSearchQuery(""); setSelectedGenre("All"); }}
                className="text-primary text-sm mt-2 hover:underline"
              >
                Clear filters
              </button>
            </div>
          )}
        </section>
      </div>
      
      <BottomNav active="catalog" />
    </div>
  )
}
