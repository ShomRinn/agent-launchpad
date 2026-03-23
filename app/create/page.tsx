"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { 
  ChevronLeft, 
  ChevronRight, 
  Sparkles, 
  Check, 
  MessageSquare, 
  Mic, 
  Camera, 
  Play, 
  Pause, 
  Upload, 
  X, 
  ChevronDown, 
  ChevronUp,
  Zap, 
  Eye, 
  EyeOff, 
  Lightbulb,
  Send, 
  PartyPopper,
  Star
} from "lucide-react"

// ============================================================================
// DATA
// ============================================================================
const gradients = [
  "from-rose-500 to-orange-400",
  "from-cyan-500 to-blue-500",
  "from-violet-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-yellow-400",
  "from-pink-500 to-rose-400",
  "from-indigo-500 to-blue-400",
  "from-lime-500 to-green-400",
]

const genres = [
  { id: "romance", name: "Romance", emoji: "💕" },
  { id: "fantasy", name: "Fantasy", emoji: "🔮" },
  { id: "anime", name: "Anime", emoji: "🌸" },
  { id: "helper", name: "Helper", emoji: "🤝" },
  { id: "roleplay", name: "Roleplay", emoji: "🎭" },
  { id: "comedy", name: "Comedy", emoji: "😄" },
  { id: "horror", name: "Horror", emoji: "👻" },
  { id: "scifi", name: "Sci-Fi", emoji: "🚀" },
]

const languages = ["English", "Russian", "Spanish", "German", "French", "Japanese", "Chinese"]

const personalityTemplates = [
  { id: "friendly", name: "Friendly", desc: "Warm and welcoming" },
  { id: "mysterious", name: "Mysterious", desc: "Enigmatic and intriguing" },
  { id: "witty", name: "Witty", desc: "Sharp and humorous" },
  { id: "caring", name: "Caring", desc: "Supportive and kind" },
  { id: "adventurous", name: "Adventurous", desc: "Bold and exciting" },
  { id: "custom", name: "Custom", desc: "Define your own" },
]

const voices = [
  { id: "soft", name: "Soft" },
  { id: "warm", name: "Warm" },
  { id: "deep", name: "Deep" },
  { id: "playful", name: "Playful" },
  { id: "calm", name: "Calm" },
  { id: "energetic", name: "Energetic" },
]

const artStyles = [
  { id: "anime", name: "Anime" },
  { id: "realistic", name: "Realistic" },
  { id: "cartoon", name: "Cartoon" },
  { id: "fantasy", name: "Fantasy Art" },
]

// ============================================================================
// WIZARD HEADER
// ============================================================================
function WizardHeader({ 
  step, 
  totalSteps, 
  title, 
  onBack 
}: { 
  step: number
  totalSteps: number
  title: string
  onBack: () => void 
}) {
  return (
    <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
      <div className="flex items-center gap-3 mb-3">
        <button 
          onClick={onBack}
          className="w-8 h-8 rounded-full bg-card flex items-center justify-center hover:bg-muted transition-colors"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className="font-semibold text-base">{title}</h1>
          <p className="text-xs text-muted-foreground">Step {step} of {totalSteps}</p>
        </div>
      </div>
      
      <div className="h-1 bg-muted rounded-full overflow-hidden">
        <div 
          className="h-full bg-primary rounded-full transition-all duration-300"
          style={{ width: `${(step / totalSteps) * 100}%` }}
        />
      </div>
    </div>
  )
}

// ============================================================================
// STEP 1: BASICS
// ============================================================================
function Step1Basics({ 
  data, 
  setData, 
  onNext 
}: { 
  data: WizardData
  setData: (data: WizardData) => void
  onNext: () => void 
}) {
  const [showBotGuide, setShowBotGuide] = useState(false)
  
  const canProceed = data.name.trim().length >= 2 && data.tagline.trim().length >= 10 && data.selectedGenres.length > 0
  
  return (
    <div className="pb-24">
      <div className="p-4 space-y-6">
        {/* Bot Token */}
        <div>
          <label className="text-sm font-medium mb-2 block">Telegram Bot Token</label>
          <input
            type="text"
            placeholder="123456:ABC-DEF1234..."
            value={data.botToken}
            onChange={(e) => setData({ ...data, botToken: e.target.value })}
            className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          <button 
            onClick={() => setShowBotGuide(!showBotGuide)}
            className="text-xs text-primary mt-2 flex items-center gap-1"
          >
            How to get a bot token?
            {showBotGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {showBotGuide && (
            <div className="mt-2 p-3 bg-card rounded-lg text-xs text-muted-foreground space-y-1">
              <p>1. Open @BotFather in Telegram</p>
              <p>2. Send /newbot command</p>
              <p>3. Follow instructions to create your bot</p>
              <p>4. Copy the token and paste it here</p>
            </div>
          )}
        </div>
        
        {/* Avatar */}
        <div>
          <label className="text-sm font-medium mb-2 block">Avatar</label>
          <div className="flex gap-3">
            <div className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${gradients[data.selectedGradient]} flex items-center justify-center`}>
              {data.name ? (
                <span className="text-2xl font-bold text-white">{data.name.slice(0, 2).toUpperCase()}</span>
              ) : (
                <Upload className="w-6 h-6 text-white/70" />
              )}
            </div>
            <div className="flex-1 space-y-2">
              <button className="w-full py-2 px-3 rounded-xl border border-border text-xs font-medium hover:bg-muted transition-colors flex items-center justify-center gap-2">
                <Upload className="w-3 h-3" />
                Upload Image
              </button>
              <button className="w-full py-2 px-3 rounded-xl bg-secondary/20 text-secondary text-xs font-medium hover:bg-secondary/30 transition-colors flex items-center justify-center gap-2">
                <Sparkles className="w-3 h-3" />
                Generate with AI
              </button>
            </div>
          </div>
        </div>
        
        {/* Name */}
        <div>
          <label className="text-sm font-medium mb-2 block">Character Name</label>
          <input
            type="text"
            placeholder="Luna Mystica"
            value={data.name}
            onChange={(e) => setData({ ...data, name: e.target.value })}
            className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        
        {/* Tagline */}
        <div>
          <label className="text-sm font-medium mb-2 block">Tagline</label>
          <div className="relative">
            <textarea
              placeholder="Mystical oracle who guides seekers through cosmic mysteries..."
              value={data.tagline}
              onChange={(e) => setData({ ...data, tagline: e.target.value.slice(0, 100) })}
              className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
              rows={2}
            />
            <span className="absolute bottom-2 right-2 text-[10px] text-muted-foreground">
              {data.tagline.length}/100
            </span>
          </div>
        </div>
        
        {/* Genre */}
        <div>
          <label className="text-sm font-medium mb-2 block">Genre (select up to 3)</label>
          <div className="flex flex-wrap gap-2">
            {genres.map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  if (data.selectedGenres.includes(g.id)) {
                    setData({ ...data, selectedGenres: data.selectedGenres.filter(id => id !== g.id) })
                  } else if (data.selectedGenres.length < 3) {
                    setData({ ...data, selectedGenres: [...data.selectedGenres, g.id] })
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
                  data.selectedGenres.includes(g.id)
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                <span>{g.emoji}</span>
                <span>{g.name}</span>
              </button>
            ))}
          </div>
        </div>
        
        {/* Languages */}
        <div>
          <label className="text-sm font-medium mb-2 block">Languages</label>
          <div className="flex flex-wrap gap-2">
            {languages.map((lang) => (
              <button
                key={lang}
                onClick={() => {
                  if (data.selectedLanguages.includes(lang)) {
                    setData({ ...data, selectedLanguages: data.selectedLanguages.filter(l => l !== lang) })
                  } else {
                    setData({ ...data, selectedLanguages: [...data.selectedLanguages, lang] })
                  }
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                  data.selectedLanguages.includes(lang)
                    ? "bg-secondary text-secondary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        </div>
        
        {/* 18+ Toggle */}
        <div className="flex items-center justify-between py-3 px-4 bg-card rounded-xl border border-border">
          <div>
            <div className="text-sm font-medium">Adult Content (18+)</div>
            <div className="text-xs text-muted-foreground">Enable mature themes</div>
          </div>
          <button
            onClick={() => setData({ ...data, is18Plus: !data.is18Plus })}
            className={`w-11 h-6 rounded-full transition-colors ${data.is18Plus ? "bg-rose-500" : "bg-muted"}`}
          >
            <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${data.is18Plus ? "translate-x-5" : "translate-x-0.5"}`} />
          </button>
        </div>
      </div>
      
      {/* Bottom Action */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <button 
          onClick={onNext}
          disabled={!canProceed}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
        >
          Continue
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

// ============================================================================
// STEP 2: PERSONALITY
// ============================================================================
function Step2Personality({ 
  data, 
  setData, 
  onNext, 
  onBack 
}: { 
  data: WizardData
  setData: (data: WizardData) => void
  onNext: () => void
  onBack: () => void 
}) {
  const [showTips, setShowTips] = useState(false)
  
  return (
    <div className="pb-24">
      <div className="p-4 space-y-6">
        {/* Personality Template */}
        <div>
          <label className="text-sm font-medium mb-2 block">Personality Type</label>
          <div className="grid grid-cols-2 gap-2">
            {personalityTemplates.map((t) => (
              <button
                key={t.id}
                onClick={() => setData({ ...data, personalityTemplate: t.id })}
                className={`p-3 rounded-xl text-left transition-all border ${
                  data.personalityTemplate === t.id
                    ? "bg-primary/10 border-primary"
                    : "bg-card border-border hover:border-primary/50"
                }`}
              >
                <div className="text-sm font-medium">{t.name}</div>
                <div className="text-[10px] text-muted-foreground">{t.desc}</div>
              </button>
            ))}
          </div>
        </div>
        
        {/* System Prompt */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium">System Prompt</label>
            <button 
              onClick={() => setShowTips(!showTips)}
              className="text-xs text-primary flex items-center gap-1"
            >
              <Lightbulb className="w-3 h-3" />
              Tips
            </button>
          </div>
          {showTips && (
            <div className="mb-2 p-3 bg-card rounded-lg text-xs text-muted-foreground space-y-1">
              <p>- Define who the character is and their background</p>
              <p>- Describe their speaking style and mannerisms</p>
              <p>- Include any special knowledge or abilities</p>
              <p>- Set boundaries for what they will/won&apos;t discuss</p>
            </div>
          )}
          <textarea
            placeholder="You are [character name], a [description]. You speak in [style] and your personality is [traits]..."
            value={data.systemPrompt}
            onChange={(e) => setData({ ...data, systemPrompt: e.target.value })}
            className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
            rows={6}
          />
        </div>
        
        {/* Welcome Message */}
        <div>
          <label className="text-sm font-medium mb-2 block">Welcome Message</label>
          <textarea
            placeholder="*appears in a swirl of cosmic dust* Welcome, traveler..."
            value={data.welcomeMessage}
            onChange={(e) => setData({ ...data, welcomeMessage: e.target.value })}
            className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
            rows={3}
          />
        </div>
        
        {/* Creativity Slider */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium">Creativity</label>
            <span className="text-xs text-muted-foreground">{data.creativity}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={data.creativity}
            onChange={(e) => setData({ ...data, creativity: parseInt(e.target.value) })}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Consistent</span>
            <span>Creative</span>
          </div>
        </div>
      </div>
      
      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button 
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            Back
          </button>
          <button 
            onClick={onNext}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            Continue
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// STEP 3: CAPABILITIES
// ============================================================================
function Step3Capabilities({ 
  data, 
  setData, 
  onNext, 
  onBack 
}: { 
  data: WizardData
  setData: (data: WizardData) => void
  onNext: () => void
  onBack: () => void 
}) {
  const [playingVoice, setPlayingVoice] = useState<string | null>(null)
  
  return (
    <div className="pb-24">
      <div className="p-4 space-y-4">
        {/* Text Chat - Always On */}
        <div className="bg-card rounded-xl border border-success/30 overflow-hidden">
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success/20 flex items-center justify-center">
                <MessageSquare className="w-5 h-5 text-success" />
              </div>
              <div>
                <div className="font-semibold text-sm">Text Chat</div>
                <div className="text-xs text-muted-foreground">Always available</div>
              </div>
            </div>
            <div className="w-10 h-6 rounded-full bg-success flex items-center justify-end px-0.5">
              <div className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </div>
          </div>
        </div>
        
        {/* Voice Messages */}
        <div className={`bg-card rounded-xl border overflow-hidden ${data.hasVoice ? "border-secondary/30" : "border-border"}`}>
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${data.hasVoice ? "bg-secondary/20" : "bg-muted"}`}>
                <Mic className={`w-5 h-5 ${data.hasVoice ? "text-secondary" : "text-muted-foreground"}`} />
              </div>
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  Voice Messages 
                  <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">PLUS</span>
                </div>
                <div className="text-xs text-muted-foreground">For Plus subscribers</div>
              </div>
            </div>
            <button
              onClick={() => setData({ ...data, hasVoice: !data.hasVoice })}
              className={`w-11 h-6 rounded-full transition-colors ${data.hasVoice ? "bg-secondary" : "bg-muted"}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${data.hasVoice ? "translate-x-5" : "translate-x-0.5"}`} />
            </button>
          </div>
          
          {data.hasVoice && (
            <div className="px-4 pb-4 border-t border-border pt-3">
              <label className="text-xs text-muted-foreground mb-2 block">Voice Style</label>
              <div className="grid grid-cols-3 gap-2">
                {voices.map((voice) => (
                  <div
                    key={voice.id}
                    onClick={() => setData({ ...data, selectedVoice: voice.id })}
                    className={`p-2 rounded-lg text-center transition-all border cursor-pointer ${
                      data.selectedVoice === voice.id 
                        ? "bg-primary/10 border-primary" 
                        : "bg-muted border-transparent hover:border-primary/50"
                    }`}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setPlayingVoice(playingVoice === voice.id ? null : voice.id)
                      }}
                      className="w-6 h-6 mx-auto rounded-full bg-secondary/20 flex items-center justify-center mb-1"
                    >
                      {playingVoice === voice.id ? (
                        <Pause className="w-3 h-3 text-secondary" />
                      ) : (
                        <Play className="w-3 h-3 text-secondary ml-0.5" />
                      )}
                    </button>
                    <div className="text-[10px]">{voice.name}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        
        {/* Photo Generation */}
        <div className={`bg-card rounded-xl border overflow-hidden ${data.hasPhoto ? "border-secondary/30" : "border-border"}`}>
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${data.hasPhoto ? "bg-secondary/20" : "bg-muted"}`}>
                <Camera className={`w-5 h-5 ${data.hasPhoto ? "text-secondary" : "text-muted-foreground"}`} />
              </div>
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  Photo Generation 
                  <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">PLUS</span>
                </div>
                <div className="text-xs text-muted-foreground">For Plus subscribers</div>
              </div>
            </div>
            <button
              onClick={() => setData({ ...data, hasPhoto: !data.hasPhoto })}
              className={`w-11 h-6 rounded-full transition-colors ${data.hasPhoto ? "bg-secondary" : "bg-muted"}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${data.hasPhoto ? "translate-x-5" : "translate-x-0.5"}`} />
            </button>
          </div>
          
          {data.hasPhoto && (
            <div className="px-4 pb-4 border-t border-border pt-3">
              <label className="text-xs text-muted-foreground mb-2 block">Art Style</label>
              <div className="flex flex-wrap gap-2">
                {artStyles.map((style) => (
                  <button
                    key={style.id}
                    onClick={() => setData({ ...data, selectedArtStyle: style.id })}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                      data.selectedArtStyle === style.id
                        ? "bg-secondary text-secondary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/80"
                    }`}
                  >
                    {style.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button 
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            Back
          </button>
          <button 
            onClick={onNext}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            Continue
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// STEP 4: RULES & VISIBILITY
// ============================================================================
function Step4Rules({ 
  data, 
  setData, 
  onNext, 
  onBack 
}: { 
  data: WizardData
  setData: (data: WizardData) => void
  onNext: () => void
  onBack: () => void 
}) {
  const [newTopic, setNewTopic] = useState("")
  
  return (
    <div className="pb-24">
      <div className="p-4 space-y-6">
        {/* Topics to Avoid */}
        <div>
          <label className="text-sm font-medium mb-2 block">Topics to Avoid</label>
          <div className="flex gap-2 mb-2">
            <input
              type="text"
              placeholder="Add topic..."
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newTopic.trim()) {
                  setData({ ...data, topicsToAvoid: [...data.topicsToAvoid, newTopic.trim()] })
                  setNewTopic("")
                }
              }}
              className="flex-1 bg-input border border-border rounded-xl px-4 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <button
              onClick={() => {
                if (newTopic.trim()) {
                  setData({ ...data, topicsToAvoid: [...data.topicsToAvoid, newTopic.trim()] })
                  setNewTopic("")
                }
              }}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
            >
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.topicsToAvoid.map((topic, i) => (
              <span key={i} className="inline-flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs">
                {topic}
                <button onClick={() => setData({ ...data, topicsToAvoid: data.topicsToAvoid.filter((_, j) => j !== i) })}>
                  <X className="w-3 h-3 text-muted-foreground hover:text-foreground" />
                </button>
              </span>
            ))}
          </div>
        </div>
        
        {/* Access Level */}
        <div>
          <label className="text-sm font-medium mb-2 block">Access Level</label>
          <div className="flex gap-2">
            <button 
              onClick={() => setData({ ...data, accessLevel: 'free' })}
              className={`flex-1 py-3 px-3 rounded-xl text-sm font-medium flex flex-col items-center gap-1 transition-all border ${
                data.accessLevel === 'free' ? "bg-success/20 border-success text-success" : "bg-muted border-transparent text-muted-foreground"
              }`}
            >
              <span>Free</span>
              <span className="text-[10px] opacity-70">All users</span>
            </button>
            <button 
              onClick={() => setData({ ...data, accessLevel: 'plus' })}
              className={`flex-1 py-3 px-3 rounded-xl text-sm font-medium flex flex-col items-center gap-1 transition-all border ${
                data.accessLevel === 'plus' ? "bg-primary/20 border-primary text-primary" : "bg-muted border-transparent text-muted-foreground"
              }`}
            >
              <span>Plus Only</span>
              <span className="text-[10px] opacity-70">Subscribers</span>
            </button>
          </div>
        </div>
        
        {/* Visibility */}
        <div>
          <label className="text-sm font-medium mb-2 block">Visibility</label>
          <div className="space-y-2">
            {[
              { id: 'public', icon: Eye, label: 'Public', desc: 'Listed in catalog' },
              { id: 'unlisted', icon: EyeOff, label: 'Unlisted', desc: 'Direct link only' },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setData({ ...data, visibility: opt.id as 'public' | 'unlisted' })}
                className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all border ${
                  data.visibility === opt.id 
                    ? "bg-card border-primary" 
                    : "bg-card border-border hover:border-primary/50"
                }`}
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  data.visibility === opt.id ? "bg-primary/20" : "bg-muted"
                }`}>
                  <opt.icon className={`w-4 h-4 ${data.visibility === opt.id ? "text-primary" : "text-muted-foreground"}`} />
                </div>
                <div className="text-left">
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="text-[10px] text-muted-foreground">{opt.desc}</div>
                </div>
                {data.visibility === opt.id && (
                  <Check className="w-4 h-4 text-primary ml-auto" />
                )}
              </button>
            ))}
          </div>
        </div>
        
        {/* Revenue Info */}
        <div className="bg-card rounded-xl p-4 border border-border">
          <div className="text-sm font-medium mb-2">Creator Earnings</div>
          <p className="text-xs text-muted-foreground mb-3">
            You receive 70% of subscription pool + tips. Withdraw via @Fragment.
          </p>
          <div className="flex h-3 rounded-full overflow-hidden">
            <div className="bg-primary flex-[7]" />
            <div className="bg-muted flex-[3]" />
          </div>
          <div className="flex justify-between mt-1 text-[10px]">
            <span className="text-primary">Creator 70%</span>
            <span className="text-muted-foreground">Platform 30%</span>
          </div>
        </div>
      </div>
      
      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button 
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            Back
          </button>
          <button 
            onClick={onNext}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            Continue
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// STEP 5: LAUNCH
// ============================================================================
function Step5Launch({ 
  data, 
  onBack,
  onPublish 
}: { 
  data: WizardData
  onBack: () => void
  onPublish: () => void 
}) {
  const [testMessage, setTestMessage] = useState("")
  const [isPublished, setIsPublished] = useState(false)
  
  const checklist = [
    { label: "Bot Token", value: data.botToken ? "Connected" : "Missing", status: data.botToken ? "success" : "error" },
    { label: "Character Info", value: data.name && data.tagline ? "Complete" : "Incomplete", status: data.name && data.tagline ? "success" : "error" },
    { label: "Personality", value: data.systemPrompt ? "Defined" : "Missing", status: data.systemPrompt ? "success" : "warning" },
    { label: "Capabilities", value: `Text${data.hasVoice ? ", Voice" : ""}${data.hasPhoto ? ", Photo" : ""}`, status: "success" },
    { label: "Access", value: data.accessLevel === 'free' ? "Free" : "Plus Only", status: "success" },
  ]
  
  if (isPublished) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center">
        <div className="w-20 h-20 rounded-full bg-success/20 flex items-center justify-center mb-6">
          <PartyPopper className="w-10 h-10 text-success" />
        </div>
        <h2 className="text-2xl font-bold mb-2">Character Published!</h2>
        <p className="text-sm text-muted-foreground mb-8">
          {data.name} is now live and ready to chat.
        </p>
        <Link
          href="/my-characters"
          className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity text-center block"
        >
          View My Characters
        </Link>
      </div>
    )
  }
  
  return (
    <div className="pb-24">
      <div className="p-4 space-y-6">
        {/* Checklist */}
        <div>
          <h3 className="font-semibold text-sm mb-3">Pre-Launch Checklist</h3>
          <div className="space-y-2">
            {checklist.map((item, i) => (
              <div key={i} className="flex items-center justify-between py-2 px-3 bg-card rounded-xl">
                <div className="flex items-center gap-3">
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center ${
                    item.status === 'success' ? 'bg-success/20' : item.status === 'warning' ? 'bg-warning/20' : 'bg-destructive/20'
                  }`}>
                    {item.status === 'success' ? (
                      <Check className="w-3 h-3 text-success" />
                    ) : item.status === 'warning' ? (
                      <Zap className="w-3 h-3 text-warning" />
                    ) : (
                      <X className="w-3 h-3 text-destructive" />
                    )}
                  </div>
                  <span className="text-sm">{item.label}</span>
                </div>
                <span className="text-xs text-muted-foreground">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
        
        {/* Preview Card */}
        <div>
          <h3 className="font-semibold text-sm mb-3">Catalog Preview</h3>
          <div className="bg-card rounded-xl overflow-hidden border border-border">
            <div className={`h-24 bg-gradient-to-br ${gradients[data.selectedGradient]} flex items-center justify-center`}>
              <span className="text-3xl font-bold text-white">{data.name.slice(0, 2).toUpperCase() || "??"}</span>
            </div>
            <div className="p-3">
              <div className="flex items-center justify-between mb-1">
                <h4 className="font-semibold text-sm">{data.name || "Character Name"}</h4>
                <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                  data.accessLevel === 'free' ? "bg-success/20 text-success" : "bg-primary/20 text-primary"
                }`}>
                  {data.accessLevel === 'free' ? "Free" : "Plus"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{data.tagline || "Character tagline..."}</p>
            </div>
          </div>
        </div>
        
        {/* Test Chat */}
        <div>
          <h3 className="font-semibold text-sm mb-3">Test Your Character</h3>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Type a test message..."
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              className="flex-1 bg-input border border-border rounded-xl px-4 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <button className="w-10 h-10 rounded-xl bg-secondary text-secondary-foreground flex items-center justify-center hover:opacity-90 transition-opacity">
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
      
      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8 space-y-2">
        <button 
          onClick={() => {
            onPublish()
            setIsPublished(true)
          }}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
        >
          <Sparkles className="w-4 h-4" />
          Publish Character
        </button>
        <button className="w-full py-2 text-xs text-muted-foreground hover:text-foreground transition-colors">
          Save as Draft
        </button>
      </div>
    </div>
  )
}

// ============================================================================
// WIZARD DATA TYPE
// ============================================================================
interface WizardData {
  botToken: string
  name: string
  tagline: string
  selectedGenres: string[]
  selectedLanguages: string[]
  is18Plus: boolean
  selectedGradient: number
  personalityTemplate: string
  systemPrompt: string
  welcomeMessage: string
  creativity: number
  hasVoice: boolean
  hasPhoto: boolean
  selectedVoice: string
  selectedArtStyle: string
  topicsToAvoid: string[]
  accessLevel: 'free' | 'plus'
  visibility: 'public' | 'unlisted'
}

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function CreateCharacterPage() {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [data, setData] = useState<WizardData>({
    botToken: "",
    name: "",
    tagline: "",
    selectedGenres: [],
    selectedLanguages: ["English"],
    is18Plus: false,
    selectedGradient: 0,
    personalityTemplate: "",
    systemPrompt: "",
    welcomeMessage: "",
    creativity: 50,
    hasVoice: false,
    hasPhoto: false,
    selectedVoice: "warm",
    selectedArtStyle: "anime",
    topicsToAvoid: [],
    accessLevel: 'free',
    visibility: 'public',
  })
  
  const totalSteps = 5
  const stepTitles = ["Basic Info", "Personality", "Capabilities", "Rules & Visibility", "Launch"]
  
  const handleBack = () => {
    if (step === 1) {
      router.back()
    } else {
      setStep(step - 1)
    }
  }
  
  const handleNext = () => {
    setStep(step + 1)
  }
  
  const handlePublish = () => {
    console.log("Publishing character:", data)
  }

  return (
    <div className="min-h-screen bg-background">
      <WizardHeader 
        step={step} 
        totalSteps={totalSteps} 
        title={stepTitles[step - 1]} 
        onBack={handleBack} 
      />
      
      {step === 1 && <Step1Basics data={data} setData={setData} onNext={handleNext} />}
      {step === 2 && <Step2Personality data={data} setData={setData} onNext={handleNext} onBack={handleBack} />}
      {step === 3 && <Step3Capabilities data={data} setData={setData} onNext={handleNext} onBack={handleBack} />}
      {step === 4 && <Step4Rules data={data} setData={setData} onNext={handleNext} onBack={handleBack} />}
      {step === 5 && <Step5Launch data={data} onBack={handleBack} onPublish={handlePublish} />}
    </div>
  )
}
