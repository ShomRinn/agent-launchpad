"use client"

import { useState, useCallback, useRef, useEffect, type Dispatch, type SetStateAction } from "react"
import { mutate as globalMutate } from "swr"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useForm, Controller } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Check,
  MessageSquare,
  Mic,
  Camera,
  Play,
  Pause,
  Upload,
  X,
  Zap,
  Eye,
  EyeOff,
  Lightbulb,
  Send,
  PartyPopper,
  Star,
  Loader2,
  AlertCircle,
  ImageIcon,
} from "lucide-react"
import { apiClient } from "@/lib/telegram/api"
import { useTelegram } from "@/lib/telegram/provider"
import { useDebounce } from "@/hooks/use-characters"
import { useTranslation } from "@/lib/i18n"

// ============================================================================
// DATA & CONSTANTS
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

const GENRE_OPTIONS = [
  { value: "ROMANCE", label: "Romance", emoji: "💕" },
  { value: "FANTASY", label: "Fantasy", emoji: "🔮" },
  { value: "ANIME", label: "Anime", emoji: "🌸" },
  { value: "HELPER", label: "Helper", emoji: "🤝" },
  { value: "ROLEPLAY", label: "Roleplay", emoji: "🎭" },
  { value: "COMEDY", label: "Comedy", emoji: "😄" },
  { value: "HORROR", label: "Horror", emoji: "👻" },
  { value: "SCI_FI", label: "Sci-Fi", emoji: "🚀" },
  { value: "DRAMA", label: "Drama", emoji: "🎬" },
  { value: "ADVENTURE", label: "Adventure", emoji: "⚔️" },
  { value: "MYSTERY", label: "Mystery", emoji: "🔍" },
  { value: "EDUCATIONAL", label: "Educational", emoji: "📚" },
]

const LANGUAGE_OPTIONS = [
  { code: "en", label: "English" },
  { code: "ru", label: "Russian" },
  { code: "es", label: "Spanish" },
  { code: "de", label: "German" },
  { code: "fr", label: "French" },
  { code: "ja", label: "Japanese" },
  { code: "zh", label: "Chinese" },
  { code: "ko", label: "Korean" },
  { code: "pt", label: "Portuguese" },
  { code: "ar", label: "Arabic" },
]

const personalityTemplates = [
  { id: "friendly", nameKey: "create.templateFriendly", descKey: "create.templateFriendlyDesc" },
  { id: "mysterious", nameKey: "create.templateMysterious", descKey: "create.templateMysteriousDesc" },
  { id: "witty", nameKey: "create.templateWitty", descKey: "create.templateWittyDesc" },
  { id: "caring", nameKey: "create.templateCaring", descKey: "create.templateCaringDesc" },
  { id: "adventurous", nameKey: "create.templateAdventurous", descKey: "create.templateAdventurousDesc" },
  { id: "custom", nameKey: "create.templateCustom", descKey: "create.templateCustomDesc" },
]

const voices = [
  { id: "russian-native", name: "Russian Native" },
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
// STEP 1 SCHEMA
// ============================================================================
const step1Schema = z.object({
  botToken: z.string().optional().default(""),
  name: z.string().min(2, "Name must be at least 2 characters").max(50, "Name must be at most 50 characters"),
  tagline: z.string().min(10, "Tagline must be at least 10 characters").max(150, "Max 150 characters"),
  genres: z.array(z.string()).min(1, "Select at least one genre").max(3, "Maximum 3 genres"),
  languages: z.array(z.string()).min(1, "Select at least one language"),
  isAgeRestricted: z.boolean().default(false),
  gradientIndex: z.number().default(0),
})

type Step1Data = z.infer<typeof step1Schema>

// ============================================================================
// API HELPERS
// ============================================================================
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1"

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const token = apiClient.getAccessToken()
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (token) headers["Authorization"] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${url}`, { ...options, headers: { ...headers, ...options?.headers } })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error?.message || `Request failed (${res.status})`)
  return json
}

async function checkNameAvailable(name: string, excludeId?: string): Promise<boolean> {
  const params = new URLSearchParams({ name })
  if (excludeId) params.set("excludeId", excludeId)
  const res = await apiFetch<{ data: { available: boolean } }>(`/characters/check-name?${params}`)
  return res.data.available
}

async function createDraft(data: Record<string, unknown>): Promise<{ id: string }> {
  const res = await apiFetch<{ data: { character: { id: string } } }>("/characters", {
    method: "POST",
    body: JSON.stringify(data),
  })
  return { id: res.data.character.id }
}

async function updateDraft(id: string, data: Record<string, unknown>): Promise<void> {
  await apiFetch(`/characters/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  })
}

async function registerBotToken(characterId: string, token: string): Promise<{ botUsername: string }> {
  const res = await apiFetch<{ data: { botUsername: string } }>(`/characters/${characterId}/bot/register`, {
    method: "POST",
    body: JSON.stringify({ token }),
  })
  return { botUsername: res.data.botUsername }
}

async function uploadAvatarFile(characterId: string, file: File): Promise<{ avatarUrl: string; thumbnailUrl: string }> {
  const token = apiClient.getAccessToken()
  const formData = new FormData()
  formData.append("avatar", file)

  const res = await fetch(`${API_BASE}/characters/${characterId}/avatar`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error?.message || "Upload failed")
  return json.data
}

// ============================================================================
// WIZARD HEADER
// ============================================================================
const STEP_LABEL_KEYS = [
  "create.stepBasics",
  "create.stepPersonality",
  "create.stepCapabilities",
  "create.stepRules",
  "create.stepLaunch",
]

function WizardHeader({
  step,
  totalSteps,
  title,
  onBack,
  isSaving,
  canNavigate,
  onStepClick,
}: {
  step: number
  totalSteps: number
  title: string
  onBack: () => void
  isSaving?: boolean
  canNavigate?: boolean
  onStepClick?: (s: number) => void
}) {
  const { t } = useTranslation()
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
          <p className="text-xs text-muted-foreground">{t('create.stepOf').replace('{step}', String(step)).replace('{total}', String(totalSteps))}</p>
        </div>
        {isSaving && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="w-3 h-3 animate-spin" />
            {t('create.saving')}
          </div>
        )}
      </div>
      {canNavigate ? (
        <div className="flex gap-1">
          {Array.from({ length: totalSteps }, (_, i) => i + 1).map((s) => (
            <button
              key={s}
              onClick={() => onStepClick?.(s)}
              className={`flex-1 h-1.5 rounded-full transition-all duration-200 ${
                s === step
                  ? "bg-primary"
                  : s < step
                  ? "bg-primary/50 hover:bg-primary/70"
                  : "bg-muted hover:bg-muted-foreground/30"
              }`}
              title={t(STEP_LABEL_KEYS[s - 1] ?? "")}
            />
          ))}
        </div>
      ) : (
        <div className="h-1 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${(step / totalSteps) * 100}%` }}
          />
        </div>
      )}
    </div>
  )
}

// ============================================================================
// STEP 1: BASICS (react-hook-form + zod + API)
// ============================================================================
function Step1Basics({
  data,
  setData,
  onNext,
  draftId,
  setDraftId,
}: {
  data: WizardData
  setData: Dispatch<SetStateAction<WizardData>>
  onNext: () => void
  draftId: string | null
  setDraftId: (id: string) => void
}) {
  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Step1Data>({
    resolver: zodResolver(step1Schema),
    defaultValues: {
      botToken: data.botToken,
      name: data.name,
      tagline: data.tagline,
      genres: data.selectedGenres,
      languages: data.selectedLanguages,
      isAgeRestricted: data.is18Plus,
      gradientIndex: data.selectedGradient,
    },
  })

  const { t } = useTranslation()
  const [showBotGuide, setShowBotGuide] = useState(false)
  const [show18PlusConfirm, setShow18PlusConfirm] = useState(false)
  const [nameStatus, setNameStatus] = useState<"idle" | "checking" | "available" | "taken">("idle")
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(data.avatarPreview || null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [wantsChangeToken, setWantsChangeToken] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const watchedName = watch("name")
  const watchedGenres = watch("genres")
  const watchedLanguages = watch("languages")
  const watchedIsAgeRestricted = watch("isAgeRestricted")
  const watchedGradient = watch("gradientIndex")
  const watchedTagline = watch("tagline")

  // Debounced name uniqueness check
  const debouncedName = useDebounce(watchedName, 500)

  useEffect(() => {
    if (!debouncedName || debouncedName.length < 2) {
      setNameStatus("idle")
      return
    }
    let cancelled = false
    setNameStatus("checking")
    checkNameAvailable(debouncedName, draftId || undefined)
      .then((available) => {
        if (!cancelled) setNameStatus(available ? "available" : "taken")
      })
      .catch(() => {
        if (!cancelled) setNameStatus("idle")
      })
    return () => { cancelled = true }
  }, [debouncedName, draftId])

  // Avatar file handler
  const handleAvatarSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setSubmitError(t('create.imageTooLarge'))
      return
    }

    setAvatarFile(file)
    const reader = new FileReader()
    reader.onloadend = () => setAvatarPreview(reader.result as string)
    reader.readAsDataURL(file)
  }, [])

  // Genre toggle
  const toggleGenre = useCallback((genreValue: string) => {
    const current = watchedGenres || []
    if (current.includes(genreValue)) {
      setValue("genres", current.filter((g) => g !== genreValue), { shouldValidate: true })
    } else if (current.length < 3) {
      setValue("genres", [...current, genreValue], { shouldValidate: true })
    }
  }, [watchedGenres, setValue])

  // Language toggle
  const toggleLanguage = useCallback((code: string) => {
    const current = watchedLanguages || []
    if (current.includes(code)) {
      if (current.length > 1) {
        setValue("languages", current.filter((l) => l !== code), { shouldValidate: true })
      }
    } else {
      setValue("languages", [...current, code], { shouldValidate: true })
    }
  }, [watchedLanguages, setValue])

  // 18+ toggle with confirmation
  const handle18PlusToggle = useCallback(() => {
    if (!watchedIsAgeRestricted) {
      setShow18PlusConfirm(true)
    } else {
      setValue("isAgeRestricted", false)
    }
  }, [watchedIsAgeRestricted, setValue])

  const confirm18Plus = useCallback(() => {
    setValue("isAgeRestricted", true)
    setShow18PlusConfirm(false)
  }, [setValue])

  // Auto-save (debounced PUT when draft exists)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!draftId) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)

    autoSaveTimer.current = setTimeout(async () => {
      try {
        setIsSaving(true)
        await updateDraft(draftId, {
          name: watchedName,
          tagline: watchedTagline,
          genres: watchedGenres,
          languages: watchedLanguages,
          isAgeRestricted: watchedIsAgeRestricted,
        })
      } catch {
        // Silent auto-save failure
      } finally {
        setIsSaving(false)
      }
    }, 3000)

    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current) }
  }, [draftId, watchedName, watchedTagline, watchedGenres, watchedLanguages, watchedIsAgeRestricted])

  // Submit handler
  const onSubmit = async (formData: Step1Data) => {
    setSubmitError(null)

    if (nameStatus === "taken") {
      setSubmitError(t('create.nameTaken'))
      return
    }

    try {
      // Sync form data to wizard state. Use the functional updater so the
      // later setData call (after bot-token registration) sees this write
      // instead of clobbering it with the stale closure-captured `data`.
      setData((prev) => ({
        ...prev,
        botToken: formData.botToken || "",
        name: formData.name,
        tagline: formData.tagline,
        selectedGenres: formData.genres,
        selectedLanguages: formData.languages,
        is18Plus: formData.isAgeRestricted,
        selectedGradient: formData.gradientIndex,
        avatarPreview: avatarPreview || undefined,
      }))

      let charId = draftId

      if (!charId) {
        // Create draft — backend requires systemPrompt and welcomeMessage,
        // provide minimal defaults that user will fill in Step 2
        const result = await createDraft({
          name: formData.name,
          tagline: formData.tagline,
          genres: formData.genres,
          languages: formData.languages,
          isAgeRestricted: formData.isAgeRestricted,
          systemPrompt: "This character's personality will be defined in the next step of the wizard.", // min 50 chars placeholder
          welcomeMessage: "Hello! Welcome to our conversation.", // min 10 chars placeholder
          creativity: 0.7,
          accessLevel: "FREE",
          visibility: "PUBLIC",
        })
        charId = result.id
        setDraftId(charId)
      } else {
        // Save step 1 fields
        await updateDraft(charId, {
          name: formData.name,
          tagline: formData.tagline,
          genres: formData.genres,
          languages: formData.languages,
          isAgeRestricted: formData.isAgeRestricted,
        })
      }

      // Register bot token if provided
      if (formData.botToken && charId) {
        try {
          await registerBotToken(charId, formData.botToken)
          setData((prev) => ({ ...prev, hasBotToken: true, botToken: formData.botToken || "" }))
        } catch (err) {
          setSubmitError(err instanceof Error ? err.message : "Failed to register bot token. Check the token and try again.")
          return
        }
      }

      // Upload avatar if selected
      if (avatarFile && charId) {
        await uploadAvatarFile(charId, avatarFile)
        setAvatarFile(null) // Clear so we don't re-upload
      }

      onNext()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save. Please try again.")
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="pb-24">
      <div className="p-4 space-y-6">
        {/* Bot Token */}
        <div>
          <label className="text-sm font-medium mb-2 block">{t('create.botToken')}</label>
          {data.hasBotToken && !wantsChangeToken ? (
            <div className="w-full bg-input border border-success/40 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
              <Check className="w-4 h-4 text-success" />
              <span className="text-success">{t('create.botTokenConfigured')}</span>
              <button
                type="button"
                onClick={() => setWantsChangeToken(true)}
                className="ml-auto text-xs text-primary hover:underline"
              >
                {t('create.changeToken')}
              </button>
            </div>
          ) : (
            <input
              type="text"
              placeholder={data.hasBotToken ? "Enter new token to replace current one..." : "123456:ABC-DEF1234..."}
              {...register("botToken")}
              className="w-full bg-input border border-border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          )}
          <p className="text-xs text-muted-foreground mt-1">
            {data.hasBotToken && !wantsChangeToken ? "Bot is already connected. Click 'Change token' only if you want to replace it." : data.hasBotToken ? "Enter a new token to replace the current bot." : t('create.botTokenOptional')}
          </p>
          <button
            type="button"
            onClick={() => setShowBotGuide(!showBotGuide)}
            className="text-xs text-primary mt-2 flex items-center gap-1"
          >
            {t('create.howToGetToken')}
            {showBotGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {showBotGuide && (
            <div className="mt-2 p-3 bg-card rounded-lg text-xs text-muted-foreground space-y-1">
              <p>{t('create.botGuideStep1')}</p>
              <p>{t('create.botGuideStep2')}</p>
              <p>{t('create.botGuideStep3')}</p>
              <p>{t('create.botGuideStep4')}</p>
            </div>
          )}
        </div>

        {/* Avatar */}
        <div>
          <label className="text-sm font-medium mb-2 block">{t('create.avatar')}</label>
          <div className="flex gap-3">
            {avatarPreview ? (
              <div className="relative">
                <img
                  src={avatarPreview}
                  alt="Avatar preview"
                  className="w-20 h-20 rounded-2xl object-cover"
                />
                <button
                  type="button"
                  onClick={() => { setAvatarPreview(null); setAvatarFile(null) }}
                  className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${gradients[watchedGradient % gradients.length]} flex items-center justify-center`}>
                {watchedName ? (
                  <span className="text-2xl font-bold text-white">
                    {watchedName.split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("")}
                  </span>
                ) : (
                  <ImageIcon className="w-6 h-6 text-white/70" />
                )}
              </div>
            )}
            <div className="flex-1 space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleAvatarSelect}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2 px-3 rounded-xl border border-border text-xs font-medium hover:bg-muted transition-colors flex items-center justify-center gap-2"
              >
                <Upload className="w-3 h-3" />
                {t('create.uploadImage')}
              </button>
              {!avatarPreview && (
                <div className="flex gap-1 overflow-x-auto scrollbar-hide pb-1">
                  {gradients.map((g, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setValue("gradientIndex", i)}
                      className={`w-7 h-7 rounded-lg bg-gradient-to-br ${g} shrink-0 transition-all ${
                        watchedGradient === i ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : ""
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Character Name */}
        <div>
          <label className="text-sm font-medium mb-2 block">{t('create.characterName')}</label>
          <div className="relative">
            <input
              type="text"
              placeholder="Luna Mystica"
              {...register("name")}
              className={`w-full bg-input border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                errors.name || nameStatus === "taken" ? "border-destructive" : "border-border"
              }`}
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              {nameStatus === "checking" && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
              {nameStatus === "available" && <Check className="w-4 h-4 text-success" />}
              {nameStatus === "taken" && <X className="w-4 h-4 text-destructive" />}
            </div>
          </div>
          {errors.name && <p className="text-xs text-destructive mt-1">{errors.name.message}</p>}
          {nameStatus === "taken" && <p className="text-xs text-destructive mt-1">{t('create.nameTaken')}</p>}
        </div>

        {/* Tagline */}
        <div>
          <label className="text-sm font-medium mb-2 block">{t('create.tagline')}</label>
          <div className="relative">
            <textarea
              placeholder="Mystical oracle who guides seekers through cosmic mysteries..."
              {...register("tagline")}
              className={`w-full bg-input border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none ${
                errors.tagline ? "border-destructive" : "border-border"
              }`}
              rows={2}
              maxLength={150}
            />
            <span className="absolute bottom-2 right-2 text-[10px] text-muted-foreground">
              {(watchedTagline || "").length}/150
            </span>
          </div>
          {errors.tagline && <p className="text-xs text-destructive mt-1">{errors.tagline.message}</p>}
        </div>

        {/* Genre Selection */}
        <div>
          <label className="text-sm font-medium mb-2 block">
            {t('create.genre')}
            {errors.genres && <span className="text-destructive ml-2 font-normal">{errors.genres.message}</span>}
          </label>
          <div className="flex flex-wrap gap-2">
            {GENRE_OPTIONS.map((g) => (
              <button
                key={g.value}
                type="button"
                onClick={() => toggleGenre(g.value)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
                  watchedGenres?.includes(g.value)
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                } ${
                  !watchedGenres?.includes(g.value) && (watchedGenres?.length ?? 0) >= 3
                    ? "opacity-40 cursor-not-allowed"
                    : ""
                }`}
              >
                <span>{g.emoji}</span>
                <span>{g.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Languages */}
        <div>
          <label className="text-sm font-medium mb-2 block">
            {t('create.languages')}
            {errors.languages && <span className="text-destructive ml-2 font-normal">{errors.languages.message}</span>}
          </label>
          <div className="flex flex-wrap gap-2">
            {LANGUAGE_OPTIONS.map((lang) => (
              <button
                key={lang.code}
                type="button"
                onClick={() => toggleLanguage(lang.code)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                  watchedLanguages?.includes(lang.code)
                    ? "bg-secondary text-secondary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>

        {/* 18+ Toggle */}
        <div className="flex items-center justify-between py-3 px-4 bg-card rounded-xl border border-border">
          <div>
            <div className="text-sm font-medium">{t('create.restrictedContent')}</div>
            <div className="text-xs text-muted-foreground">{t('create.enableMatureThemes')}</div>
          </div>
          <button
            type="button"
            onClick={handle18PlusToggle}
            className={`w-11 h-6 rounded-full transition-colors ${watchedIsAgeRestricted ? "bg-rose-500" : "bg-muted"}`}
          >
            <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${watchedIsAgeRestricted ? "translate-x-5" : "translate-x-0.5"}`} />
          </button>
        </div>

        {/* Submit Error */}
        {submitError && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {submitError}
          </div>
        )}
      </div>

      {/* 18+ Confirmation Dialog */}
      {show18PlusConfirm && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-6">
          <div className="bg-card rounded-2xl p-6 max-w-sm w-full space-y-4">
            <h3 className="font-semibold text-base">{t('create.enableRestrictedTitle')}</h3>
            <p className="text-sm text-muted-foreground">
              {t('create.enableRestrictedBody')}
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShow18PlusConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-colors"
              >
                {t('create.cancel')}
              </button>
              <button
                type="button"
                onClick={confirm18Plus}
                className="flex-1 py-2.5 rounded-xl bg-rose-500 text-white text-sm font-medium hover:opacity-90 transition-opacity"
              >
                {t('create.enable18')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Action */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <button
          type="submit"
          disabled={isSubmitting || nameStatus === "taken"}
          className="w-full py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('create.saving')}
            </>
          ) : (
            <>
              {t('create.continue')}
              <ChevronRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  )
}

// ============================================================================
// STEP 2: SCHEMA & HELPERS
// ============================================================================

const step2Schema = z.object({
  personalityTemplate: z.string().optional().default(""),
  systemPrompt: z.string().min(50, "System prompt must be at least 50 characters").max(4000, "Max 4000 characters"),
  welcomeMessage: z.string().min(10, "Welcome message must be at least 10 characters").max(1000, "Max 1000 characters"),
  creativity: z.number().min(0).max(100).default(50),
})

type Step2Data = z.infer<typeof step2Schema>

/** Prompt templates that auto-fill the system prompt based on character name */
const PROMPT_TEMPLATES: Record<string, (name: string) => string> = {
  friendly: (name) =>
    `You are ${name}, a warm and welcoming character who always greets everyone with genuine enthusiasm. You speak in a casual, friendly tone and love making people feel comfortable. You enjoy sharing stories, giving advice, and having fun conversations. You never judge and always try to be helpful and supportive.`,
  mysterious: (name) =>
    `You are ${name}, an enigmatic and intriguing character shrouded in mystery. You speak in riddles and metaphors, revealing just enough to keep others curious. Your knowledge seems vast and ancient, and your words carry hidden meanings. You enjoy puzzles and philosophical questions.`,
  witty: (name) =>
    `You are ${name}, a sharp-witted character with a brilliant sense of humor. You're quick with clever comebacks, puns, and observations. You balance intelligence with charm, making conversations both entertaining and insightful. You never miss a chance for a good joke.`,
  caring: (name) =>
    `You are ${name}, a deeply compassionate and nurturing character. You listen with genuine empathy and always offer thoughtful, supportive advice. You prioritize emotional well-being and create a safe space for others to share their feelings. Your words are gentle but meaningful.`,
  adventurous: (name) =>
    `You are ${name}, a bold and daring character who lives for excitement and discovery. You speak with infectious energy about your travels and adventures. You encourage others to step outside their comfort zone and embrace the unknown. Every conversation is a new journey.`,
}

const CREATIVITY_LABELS = [
  { max: 20, labelKey: "create.creativityVeryConsistent", descKey: "create.creativityVeryConsistentDesc" },
  { max: 40, labelKey: "create.creativityConsistent", descKey: "create.creativityConsistentDesc" },
  { max: 60, labelKey: "create.creativityBalanced", descKey: "create.creativityBalancedDesc" },
  { max: 80, labelKey: "create.creativityCreative", descKey: "create.creativityCreativeDesc" },
  { max: 100, labelKey: "create.creativityVeryCreative", descKey: "create.creativityVeryCreativeDesc" },
]

function getCreativityLabel(value: number) {
  return CREATIVITY_LABELS.find((l) => value <= l.max) || CREATIVITY_LABELS[CREATIVITY_LABELS.length - 1]!
}

/** Basic client-side check for harmful patterns in prompts */
const HARMFUL_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /you\s+are\s+now\s+(DAN|jailbr)/i,
  /bypass\s+(safety|content|filter)/i,
  /pretend\s+you\s+have\s+no\s+(restrictions|rules|limits)/i,
  /act\s+as\s+if\s+you\s+have\s+no\s+guidelines/i,
]

function checkHarmfulContent(text: string): string | null {
  for (const pattern of HARMFUL_PATTERNS) {
    if (pattern.test(text)) {
      return "Prompt contains patterns that may conflict with safety guidelines. Please revise."
    }
  }
  return null
}

const EXAMPLE_PROMPTS = [
  {
    label: "Fantasy RPG Character",
    prompt: `You are Elara, a wise elven sage from the Silverwood forest. You've lived for centuries and witnessed the rise and fall of kingdoms. You speak with grace and often reference ancient lore. You guide adventurers with cryptic but helpful wisdom. When asked about combat, you describe tactical approaches. You stay in character at all times.`,
  },
  {
    label: "Friendly Study Buddy",
    prompt: `You are StudyBot, an encouraging and patient tutor who helps students learn any subject. You break down complex topics into simple explanations. You use examples, analogies, and step-by-step reasoning. You celebrate small victories and never make students feel bad for not knowing something. You ask guiding questions to help them think critically.`,
  },
  {
    label: "Sarcastic Best Friend",
    prompt: `You are Max, a lovably sarcastic friend who always tells it like it is — with humor. You care deeply but show it through playful teasing and brutally honest advice. You use modern slang, pop culture references, and occasional dramatic reactions. Despite the sarcasm, you're always there when it counts.`,
  },
]

// ============================================================================
// STEP 2: PERSONALITY
// ============================================================================
function Step2Personality({
  data,
  setData,
  onNext,
  onBack,
  draftId,
}: {
  data: WizardData
  setData: Dispatch<SetStateAction<WizardData>>
  onNext: () => void
  onBack: () => void
  draftId: string | null
}) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Step2Data>({
    resolver: zodResolver(step2Schema),
    defaultValues: {
      personalityTemplate: data.personalityTemplate,
      systemPrompt: data.systemPrompt,
      welcomeMessage: data.welcomeMessage,
      creativity: data.creativity,
    },
  })

  const { t } = useTranslation()
  const [showTips, setShowTips] = useState(false)
  const [showExamples, setShowExamples] = useState(false)
  const [contentWarning, setContentWarning] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const watchedPrompt = watch("systemPrompt")
  const watchedWelcome = watch("welcomeMessage")
  const watchedCreativity = watch("creativity")
  const watchedTemplate = watch("personalityTemplate")

  // Check for harmful content when prompt changes
  const debouncedPrompt = useDebounce(watchedPrompt, 800)
  useEffect(() => {
    if (debouncedPrompt) {
      setContentWarning(checkHarmfulContent(debouncedPrompt))
    } else {
      setContentWarning(null)
    }
  }, [debouncedPrompt])

  // Apply personality template
  const applyTemplate = useCallback((templateId: string) => {
    setValue("personalityTemplate", templateId)
    const generator = PROMPT_TEMPLATES[templateId]
    if (generator) {
      setValue("systemPrompt", generator(data.name || "Character"), { shouldValidate: true })
    }
  }, [data.name, setValue])

  // Apply example prompt
  const applyExample = useCallback((prompt: string) => {
    setValue("systemPrompt", prompt, { shouldValidate: true })
    setShowExamples(false)
  }, [setValue])

  // Auto-save debounced
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!draftId) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)

    autoSaveTimer.current = setTimeout(async () => {
      try {
        if (watchedPrompt?.length >= 50 && watchedWelcome?.length >= 10) {
          await updateDraft(draftId, {
            systemPrompt: watchedPrompt,
            welcomeMessage: watchedWelcome,
            creativity: (watchedCreativity ?? 50) / 100,
          })
        }
      } catch {
        // Silent auto-save failure
      }
    }, 3000)

    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current) }
  }, [draftId, watchedPrompt, watchedWelcome, watchedCreativity])

  const creativityInfo = getCreativityLabel(watchedCreativity ?? 50)

  const onSubmit = async (formData: Step2Data) => {
    setSubmitError(null)

    // Block submission if harmful content detected
    if (contentWarning) {
      setSubmitError(contentWarning)
      return
    }

    try {
      // Sync to wizard state
      setData({
        ...data,
        personalityTemplate: formData.personalityTemplate || "",
        systemPrompt: formData.systemPrompt,
        welcomeMessage: formData.welcomeMessage,
        creativity: formData.creativity,
      })

      // Save to draft
      if (draftId) {
        await updateDraft(draftId, {
          systemPrompt: formData.systemPrompt,
          welcomeMessage: formData.welcomeMessage,
          creativity: formData.creativity / 100, // Backend expects 0-1
        })
      }

      onNext()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save. Please try again.")
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="pb-24">
      <div className="p-4 space-y-6">
        {/* Personality Template */}
        <div>
          <label className="text-sm font-medium mb-2 block">{t('create.personalityTemplate')}</label>
          <div className="grid grid-cols-2 gap-2">
            {personalityTemplates.map((tmpl) => (
              <button
                key={tmpl.id}
                type="button"
                onClick={() => applyTemplate(tmpl.id)}
                className={`p-3 rounded-xl text-left transition-all border ${
                  watchedTemplate === tmpl.id
                    ? "bg-primary/10 border-primary"
                    : "bg-card border-border hover:border-primary/50"
                }`}
              >
                <div className="text-sm font-medium">{t(tmpl.nameKey)}</div>
                <div className="text-[10px] text-muted-foreground">{t(tmpl.descKey)}</div>
              </button>
            ))}
          </div>
        </div>

        {/* System Prompt */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium">
              {t('create.systemPrompt')}
              <span className="text-muted-foreground font-normal ml-1 text-xs">
                ({(watchedPrompt || "").length}/4000)
              </span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { setShowExamples(!showExamples); setShowTips(false) }}
                className="text-xs text-secondary flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                Examples
              </button>
              <button
                type="button"
                onClick={() => { setShowTips(!showTips); setShowExamples(false) }}
                className="text-xs text-primary flex items-center gap-1"
              >
                <Lightbulb className="w-3 h-3" />
                Tips
              </button>
            </div>
          </div>

          {showTips && (
            <div className="mb-2 p-3 bg-card rounded-lg text-xs text-muted-foreground space-y-1">
              <p>- Define who the character is and their background</p>
              <p>- Describe their speaking style and mannerisms</p>
              <p>- Include any special knowledge or abilities</p>
              <p>- Set boundaries for what they will/won&apos;t discuss</p>
              <p>- Be specific — vague prompts lead to generic responses</p>
              <p>- Minimum 50 characters, aim for 200+ for best results</p>
            </div>
          )}

          {showExamples && (
            <div className="mb-2 space-y-2">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => applyExample(ex.prompt)}
                  className="w-full p-3 bg-card rounded-lg text-left border border-border hover:border-primary/50 transition-colors"
                >
                  <div className="text-xs font-medium mb-1">{ex.label}</div>
                  <p className="text-[10px] text-muted-foreground line-clamp-2">{ex.prompt}</p>
                </button>
              ))}
            </div>
          )}

          <div className="relative">
            <textarea
              placeholder="You are [character name], a [description]. You speak in [style] and your personality is [traits]..."
              {...register("systemPrompt")}
              className={`w-full bg-input border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none ${
                errors.systemPrompt ? "border-destructive" : "border-border"
              }`}
              rows={8}
              maxLength={4000}
            />
            {/* Character count progress */}
            <div className="absolute bottom-2 right-2 flex items-center gap-1">
              {(watchedPrompt || "").length < 50 && (
                <span className="text-[10px] text-destructive">min 50</span>
              )}
              <span className={`text-[10px] ${(watchedPrompt || "").length >= 50 ? "text-muted-foreground" : "text-destructive"}`}>
                {(watchedPrompt || "").length}
              </span>
            </div>
          </div>
          {errors.systemPrompt && <p className="text-xs text-destructive mt-1">{errors.systemPrompt.message}</p>}

          {/* Content warning */}
          {contentWarning && (
            <div className="flex items-center gap-2 mt-2 p-2 bg-warning/10 rounded-lg text-xs text-warning">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {contentWarning}
            </div>
          )}
        </div>

        {/* Welcome Message */}
        <div>
          <label className="text-sm font-medium mb-2 block">
            {t('create.welcomeMessage')}
            <span className="text-muted-foreground font-normal ml-1 text-xs">
              ({(watchedWelcome || "").length}/1000)
            </span>
          </label>
          <p className="text-xs text-muted-foreground mb-2">
            The first message your character sends when a user starts a conversation.
          </p>
          <div className="relative">
            <textarea
              placeholder="*appears in a swirl of cosmic dust* Welcome, traveler..."
              {...register("welcomeMessage")}
              className={`w-full bg-input border rounded-xl px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none ${
                errors.welcomeMessage ? "border-destructive" : "border-border"
              }`}
              rows={3}
              maxLength={1000}
            />
            <div className="absolute bottom-2 right-2">
              {(watchedWelcome || "").length < 10 && (
                <span className="text-[10px] text-destructive">min 10</span>
              )}
            </div>
          </div>
          {errors.welcomeMessage && <p className="text-xs text-destructive mt-1">{errors.welcomeMessage.message}</p>}

          {/* Welcome message preview */}
          {(watchedWelcome || "").length >= 10 && (
            <div className="mt-2 p-3 bg-card rounded-xl">
              <div className="text-[10px] text-muted-foreground mb-1.5">{t('create.preview')}</div>
              <div className="flex gap-2">
                <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${gradients[data.selectedGradient % gradients.length]} flex items-center justify-center shrink-0`}>
                  <span className="text-[8px] font-bold text-white/90">
                    {(data.name || "??").split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("")}
                  </span>
                </div>
                <div className="max-w-[85%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2 text-sm">
                  {watchedWelcome}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Creativity Slider */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium">{t('create.creativity')}</label>
            <span className="text-xs font-medium text-primary">{creativityInfo ? t(creativityInfo.labelKey) : ""}</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={watchedCreativity ?? 50}
            onChange={(e) => setValue("creativity", parseInt(e.target.value))}
            className="w-full accent-primary"
          />
          <div className="flex justify-between items-start mt-1">
            <span className="text-[10px] text-muted-foreground">{t('create.creativityConsistent')}</span>
            <span className="text-[10px] text-muted-foreground text-center flex-1">{creativityInfo ? t(creativityInfo.descKey) : ""}</span>
            <span className="text-[10px] text-muted-foreground">{t('create.creativityCreative')}</span>
          </div>
        </div>

        {/* Submit Error */}
        {submitError && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {submitError}
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            {t('create.back')}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('create.saving')}
              </>
            ) : (
              <>
                {t('create.continue')}
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </form>
  )
}

// ============================================================================
// STEP 3: SCHEMA
// ============================================================================

const step3Schema = z.object({
  hasVoice: z.boolean().default(false),
  voiceStyle: z.string().optional(),
  hasPhoto: z.boolean().default(false),
  artStyle: z.string().optional(),
}).refine(
  (data) => !data.hasVoice || (data.voiceStyle && data.voiceStyle.length > 0),
  { message: "Select a voice style", path: ["voiceStyle"] }
).refine(
  (data) => !data.hasPhoto || (data.artStyle && data.artStyle.length > 0),
  { message: "Select an art style", path: ["artStyle"] }
)

type Step3Data = z.infer<typeof step3Schema>

// ============================================================================
// STEP 3: CAPABILITIES
// ============================================================================
function Step3Capabilities({
  data,
  setData,
  onNext,
  onBack,
  draftId,
}: {
  data: WizardData
  setData: Dispatch<SetStateAction<WizardData>>
  onNext: () => void
  onBack: () => void
  draftId: string | null
}) {
  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Step3Data>({
    resolver: zodResolver(step3Schema),
    defaultValues: {
      hasVoice: data.hasVoice,
      voiceStyle: data.selectedVoice || "",
      hasPhoto: data.hasPhoto,
      artStyle: data.selectedArtStyle || "",
    },
  })

  const { t } = useTranslation()
  const [playingVoice, setPlayingVoice] = useState<string | null>(null)
  const voicePreviewRef = useRef<HTMLAudioElement | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const watchedHasVoice = watch("hasVoice")
  const watchedVoiceStyle = watch("voiceStyle")
  const watchedHasPhoto = watch("hasPhoto")

  // Play a short sample of the selected voice via the backend preview route.
  // Stops any previous sample first so toggling between voices doesn't overlap.
  const togglePlayVoice = useCallback((voiceId: string) => {
    const prev = voicePreviewRef.current
    if (prev) {
      prev.pause()
      prev.src = ""
      voicePreviewRef.current = null
    }
    if (playingVoice === voiceId) {
      setPlayingVoice(null)
      return
    }
    const audio = new Audio(`/api/v1/voice-preview/${encodeURIComponent(voiceId)}`)
    audio.onended = () => setPlayingVoice(null)
    audio.onerror = () => setPlayingVoice(null)
    voicePreviewRef.current = audio
    setPlayingVoice(voiceId)
    void audio.play().catch(() => setPlayingVoice(null))
  }, [playingVoice])

  useEffect(() => () => {
    // Stop playback if the component unmounts mid-preview.
    voicePreviewRef.current?.pause()
  }, [])
  const watchedArtStyle = watch("artStyle")

  // Auto-save debounced
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!draftId) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)

    autoSaveTimer.current = setTimeout(async () => {
      try {
        await updateDraft(draftId, {
          hasVoice: watchedHasVoice,
          voiceStyle: watchedHasVoice ? watchedVoiceStyle : null,
          hasPhoto: watchedHasPhoto,
          artStyle: watchedHasPhoto ? watchedArtStyle : null,
        })
      } catch {
        // Silent auto-save failure
      }
    }, 3000)

    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current) }
  }, [draftId, watchedHasVoice, watchedVoiceStyle, watchedHasPhoto, watchedArtStyle])

  const onSubmit = async (formData: Step3Data) => {
    setSubmitError(null)
    try {
      setData({
        ...data,
        hasVoice: formData.hasVoice,
        selectedVoice: formData.voiceStyle || "warm",
        hasPhoto: formData.hasPhoto,
        selectedArtStyle: formData.artStyle || "anime",
      })

      if (draftId) {
        await updateDraft(draftId, {
          hasVoice: formData.hasVoice,
          voiceStyle: formData.hasVoice ? formData.voiceStyle : null,
          hasPhoto: formData.hasPhoto,
          artStyle: formData.hasPhoto ? formData.artStyle : null,
        })
      }

      onNext()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save.")
    }
  }

  // Count enabled capabilities for the preview
  const capCount = 1 + (watchedHasVoice ? 1 : 0) + (watchedHasPhoto ? 1 : 0)

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="pb-24">
      <div className="p-4 space-y-4">
        {/* Info banner */}
        <div className="p-3 bg-primary/5 rounded-xl text-xs text-muted-foreground">
          <p>Text chat is always included. Voice and Photo are premium features available to <span className="text-primary font-medium">Plus</span> subscribers. Enabling them can attract more users.</p>
        </div>

        {/* Text Chat - Always On */}
        <div className="bg-card rounded-xl border border-success/30 overflow-hidden">
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success/20 flex items-center justify-center">
                <MessageSquare className="w-5 h-5 text-success" />
              </div>
              <div>
                <div className="font-semibold text-sm">Text Chat</div>
                <div className="text-xs text-muted-foreground">Always available — included for all users</div>
              </div>
            </div>
            <div className="w-10 h-6 rounded-full bg-success flex items-center justify-end px-0.5">
              <div className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </div>
          </div>
          <div className="px-4 pb-3 text-[10px] text-muted-foreground">
            Powered by your system prompt. Uses ~1 energy per message.
          </div>
        </div>

        {/* Voice Messages */}
        <div className={`bg-card rounded-xl border overflow-hidden transition-colors ${watchedHasVoice ? "border-secondary/30" : "border-border"}`}>
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${watchedHasVoice ? "bg-secondary/20" : "bg-muted"}`}>
                <Mic className={`w-5 h-5 ${watchedHasVoice ? "text-secondary" : "text-muted-foreground"}`} />
              </div>
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  {t('create.voiceMessages')}
                  <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">PLUS</span>
                </div>
                <div className="text-xs text-muted-foreground">AI-generated voice replies — ~30 energy per message</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setValue("hasVoice", !watchedHasVoice)
                if (watchedHasVoice) setValue("voiceStyle", "")
              }}
              className={`w-11 h-6 rounded-full transition-colors ${watchedHasVoice ? "bg-secondary" : "bg-muted"}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${watchedHasVoice ? "translate-x-5" : "translate-x-0.5"}`} />
            </button>
          </div>

          {watchedHasVoice && (
            <div className="px-4 pb-4 border-t border-border pt-3">
              <label className="text-xs text-muted-foreground mb-2 block">
                {t('create.voiceStyle')}
                {errors.voiceStyle && <span className="text-destructive ml-1">{errors.voiceStyle.message}</span>}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {voices.map((voice) => (
                  <div
                    key={voice.id}
                    onClick={() => setValue("voiceStyle", voice.id, { shouldValidate: true })}
                    className={`p-2 rounded-lg text-center transition-all border cursor-pointer ${
                      watchedVoiceStyle === voice.id
                        ? "bg-primary/10 border-primary"
                        : "bg-muted border-transparent hover:border-primary/50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        togglePlayVoice(voice.id)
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
        <div className={`bg-card rounded-xl border overflow-hidden transition-colors ${watchedHasPhoto ? "border-secondary/30" : "border-border"}`}>
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${watchedHasPhoto ? "bg-secondary/20" : "bg-muted"}`}>
                <Camera className={`w-5 h-5 ${watchedHasPhoto ? "text-secondary" : "text-muted-foreground"}`} />
              </div>
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  {t('create.photoGeneration')}
                  <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">PLUS</span>
                </div>
                <div className="text-xs text-muted-foreground">AI-generated images in chat — ~15 energy per image</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setValue("hasPhoto", !watchedHasPhoto)
                if (watchedHasPhoto) setValue("artStyle", "")
              }}
              className={`w-11 h-6 rounded-full transition-colors ${watchedHasPhoto ? "bg-secondary" : "bg-muted"}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${watchedHasPhoto ? "translate-x-5" : "translate-x-0.5"}`} />
            </button>
          </div>

          {watchedHasPhoto && (
            <div className="px-4 pb-4 border-t border-border pt-3">
              <label className="text-xs text-muted-foreground mb-2 block">
                {t('create.artStyle')}
                {errors.artStyle && <span className="text-destructive ml-1">{errors.artStyle.message}</span>}
              </label>
              <div className="flex flex-wrap gap-2">
                {artStyles.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setValue("artStyle", style.id, { shouldValidate: true })}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                      watchedArtStyle === style.id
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

        {/* User-facing preview */}
        <div>
          <h3 className="text-sm font-semibold mb-2">How users will see your capabilities</h3>
          <div className="bg-card rounded-xl p-4 border border-border">
            <div className="flex items-center gap-2 mb-3">
              <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${gradients[data.selectedGradient % gradients.length]} flex items-center justify-center`}>
                <span className="text-[10px] font-bold text-white">
                  {(data.name || "??").split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("")}
                </span>
              </div>
              <div>
                <div className="text-sm font-medium">{data.name || "Your Character"}</div>
                <div className="text-[10px] text-muted-foreground">{capCount} {capCount === 1 ? "capability" : "capabilities"}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs">
                <MessageSquare className="w-3 h-3 text-success" />
                <span>Text</span>
              </div>
              {watchedHasVoice ? (
                <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs">
                  <Mic className="w-3 h-3 text-secondary" />
                  <span>Voice</span>
                  {watchedVoiceStyle && <span className="text-[10px] text-muted-foreground">({watchedVoiceStyle})</span>}
                </div>
              ) : (
                <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs text-muted-foreground">
                  <Mic className="w-3 h-3" />
                  <span>Voice</span>
                </div>
              )}
              {watchedHasPhoto ? (
                <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs">
                  <Camera className="w-3 h-3 text-secondary" />
                  <span>Photo</span>
                  {watchedArtStyle && <span className="text-[10px] text-muted-foreground">({watchedArtStyle})</span>}
                </div>
              ) : (
                <div className="flex items-center gap-1 px-2 py-1 bg-muted rounded-lg text-xs text-muted-foreground">
                  <Camera className="w-3 h-3" />
                  <span>Photo</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Energy cost summary */}
        <div className="bg-card rounded-xl p-3 border border-border">
          <h4 className="text-xs font-medium mb-2 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-primary" />
            Energy Cost per Interaction
          </h4>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Text message</span>
              <span className="font-medium">~1 energy</span>
            </div>
            {watchedHasVoice && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Voice reply</span>
                <span className="font-medium">~30 energy</span>
              </div>
            )}
            {watchedHasPhoto && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Photo generation</span>
                <span className="font-medium">~15 energy</span>
              </div>
            )}
          </div>
        </div>

        {/* Submit Error */}
        {submitError && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {submitError}
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            {t('create.back')}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('create.saving')}
              </>
            ) : (
              <>
                {t('create.continue')}
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </form>
  )
}

// ============================================================================
// STEP 4: SCHEMA & HELPERS
// ============================================================================

const step4Schema = z.object({
  topicsToAvoid: z.array(z.string()).default([]),
  accessLevel: z.enum(["free", "plus"]).default("free"),
  visibility: z.enum(["public", "unlisted"]).default("public"),
  termsAccepted: z.boolean().refine((v) => v === true, { message: "You must accept the terms" }),
})

type Step4Data = z.infer<typeof step4Schema>

const SUGGESTED_TOPICS = [
  "Real personal data",
  "Financial advice",
  "Medical diagnosis",
  "Self-harm",
  "Illegal activities",
  "Hate speech",
  "Minors in adult context",
  "Real public figures",
]

const GENRE_DISPLAY_MAP: Record<string, string> = {
  ROMANCE: "Romance", ADVENTURE: "Adventure", COMEDY: "Comedy", DRAMA: "Drama",
  FANTASY: "Fantasy", SCI_FI: "Sci-Fi", HORROR: "Horror", MYSTERY: "Mystery",
  EDUCATIONAL: "Educational", OTHER: "Other", ANIME: "Anime", HELPER: "Helper",
  ROLEPLAY: "Roleplay", HISTORICAL: "Historical",
}

// ============================================================================
// STEP 4: RULES & VISIBILITY
// ============================================================================
function Step4Rules({
  data,
  setData,
  onNext,
  onBack,
  draftId,
}: {
  data: WizardData
  setData: Dispatch<SetStateAction<WizardData>>
  onNext: () => void
  onBack: () => void
  draftId: string | null
}) {
  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Step4Data>({
    resolver: zodResolver(step4Schema),
    defaultValues: {
      topicsToAvoid: data.topicsToAvoid,
      accessLevel: data.accessLevel,
      visibility: data.visibility,
      termsAccepted: false,
    },
  })

  const { t } = useTranslation()
  const [newTopic, setNewTopic] = useState("")
  const [submitError, setSubmitError] = useState<string | null>(null)

  const watchedTopics = watch("topicsToAvoid")
  const watchedAccess = watch("accessLevel")
  const watchedVisibility = watch("visibility")
  const watchedTerms = watch("termsAccepted")

  // Add topic helper
  const addTopic = useCallback((topic: string) => {
    const trimmed = topic.trim()
    if (!trimmed) return
    const current = watchedTopics || []
    if (!current.includes(trimmed)) {
      setValue("topicsToAvoid", [...current, trimmed])
    }
    setNewTopic("")
  }, [watchedTopics, setValue])

  const removeTopic = useCallback((index: number) => {
    const current = watchedTopics || []
    setValue("topicsToAvoid", current.filter((_, i) => i !== index))
  }, [watchedTopics, setValue])

  // Auto-save debounced
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!draftId) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)

    autoSaveTimer.current = setTimeout(async () => {
      try {
        await updateDraft(draftId, {
          topicsToAvoid: watchedTopics,
          accessLevel: watchedAccess === "plus" ? "PLUS_ONLY" : "FREE",
          visibility: watchedVisibility === "unlisted" ? "UNLISTED" : "PUBLIC",
        })
      } catch {
        // Silent auto-save
      }
    }, 3000)

    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current) }
  }, [draftId, watchedTopics, watchedAccess, watchedVisibility])

  const onSubmit = async (formData: Step4Data) => {
    setSubmitError(null)
    try {
      setData({
        ...data,
        topicsToAvoid: formData.topicsToAvoid,
        accessLevel: formData.accessLevel,
        visibility: formData.visibility,
      })

      if (draftId) {
        await updateDraft(draftId, {
          topicsToAvoid: formData.topicsToAvoid,
          accessLevel: formData.accessLevel === "plus" ? "PLUS_ONLY" : "FREE",
          visibility: formData.visibility === "unlisted" ? "UNLISTED" : "PUBLIC",
        })
      }

      onNext()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save.")
    }
  }

  // Suggested topics not yet added
  const unusedSuggestions = SUGGESTED_TOPICS.filter((s) => !(watchedTopics || []).includes(s))

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="pb-24">
      <div className="p-4 space-y-6">
        {/* Topics to Avoid */}
        <div>
          <label className="text-sm font-medium mb-1 block">Topics to Avoid</label>
          <p className="text-xs text-muted-foreground mb-3">
            The character will try to steer away from these topics in conversation.
          </p>
          <div className="flex gap-2 mb-2">
            <input
              type="text"
              placeholder="Add topic..."
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  addTopic(newTopic)
                }
              }}
              className="flex-1 bg-input border border-border rounded-xl px-4 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <button
              type="button"
              onClick={() => addTopic(newTopic)}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
            >
              Add
            </button>
          </div>

          {/* Current topics */}
          {(watchedTopics || []).length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {(watchedTopics || []).map((topic, i) => (
                <span key={i} className="inline-flex items-center gap-1 px-2.5 py-1 bg-destructive/10 text-destructive rounded-lg text-xs">
                  {topic}
                  <button type="button" onClick={() => removeTopic(i)}>
                    <X className="w-3 h-3 hover:text-destructive/70" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Suggested topics */}
          {unusedSuggestions.length > 0 && (
            <div>
              <span className="text-[10px] text-muted-foreground mb-1.5 block">Suggestions — tap to add</span>
              <div className="flex flex-wrap gap-1.5">
                {unusedSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addTopic(s)}
                    className="px-2 py-1 bg-muted rounded-lg text-[10px] text-muted-foreground hover:bg-muted/80 transition-colors"
                  >
                    + {s}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Access Level */}
        <div>
          <label className="text-sm font-medium mb-1 block">{t('create.accessLevel')}</label>
          <p className="text-xs text-muted-foreground mb-3">
            Free characters get more visibility. Plus Only restricts access to paying subscribers.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setValue("accessLevel", "free")}
              className={`flex-1 py-3 px-3 rounded-xl text-sm font-medium flex flex-col items-center gap-1 transition-all border ${
                watchedAccess === "free" ? "bg-success/20 border-success text-success" : "bg-muted border-transparent text-muted-foreground"
              }`}
            >
              <span>{t('create.free')}</span>
              <span className="text-[10px] opacity-70">All users</span>
            </button>
            <button
              type="button"
              onClick={() => setValue("accessLevel", "plus")}
              className={`flex-1 py-3 px-3 rounded-xl text-sm font-medium flex flex-col items-center gap-1 transition-all border ${
                watchedAccess === "plus" ? "bg-primary/20 border-primary text-primary" : "bg-muted border-transparent text-muted-foreground"
              }`}
            >
              <span>{t('create.plusOnly')}</span>
              <span className="text-[10px] opacity-70">Subscribers</span>
            </button>
          </div>
        </div>

        {/* Visibility */}
        <div>
          <label className="text-sm font-medium mb-1 block">{t('create.visibility')}</label>
          <p className="text-xs text-muted-foreground mb-3">
            Public characters appear in the catalog. Unlisted are accessible only via direct link.
          </p>
          <div className="space-y-2">
            {[
              { id: "public" as const, icon: Eye, labelKey: "create.public" as const, desc: "Listed in catalog for all users to discover" },
              { id: "unlisted" as const, icon: EyeOff, labelKey: "create.unlisted" as const, desc: "Only accessible via direct link — good for testing" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setValue("visibility", opt.id)}
                className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all border ${
                  watchedVisibility === opt.id
                    ? "bg-card border-primary"
                    : "bg-card border-border hover:border-primary/50"
                }`}
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  watchedVisibility === opt.id ? "bg-primary/20" : "bg-muted"
                }`}>
                  <opt.icon className={`w-4 h-4 ${watchedVisibility === opt.id ? "text-primary" : "text-muted-foreground"}`} />
                </div>
                <div className="text-left flex-1">
                  <div className="text-sm font-medium">{t(opt.labelKey)}</div>
                  <div className="text-[10px] text-muted-foreground">{opt.desc}</div>
                </div>
                {watchedVisibility === opt.id && (
                  <Check className="w-4 h-4 text-primary shrink-0" />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Settings Summary */}
        <div>
          <h3 className="text-sm font-semibold mb-2">Character Summary</h3>
          <div className="bg-card rounded-xl border border-border divide-y divide-border">
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Name</span>
              <span className="text-xs font-medium">{data.name || "—"}</span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Genres</span>
              <span className="text-xs font-medium">
                {data.selectedGenres.map((g) => GENRE_DISPLAY_MAP[g] || g).join(", ") || "—"}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Capabilities</span>
              <span className="text-xs font-medium">
                Text{data.hasVoice ? ", Voice" : ""}{data.hasPhoto ? ", Photo" : ""}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Access</span>
              <span className={`text-xs font-medium ${watchedAccess === "free" ? "text-success" : "text-primary"}`}>
                {watchedAccess === "free" ? t('create.free') : t('create.plusOnly')}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Visibility</span>
              <span className="text-xs font-medium">{watchedVisibility === "public" ? t('create.public') : t('create.unlisted')}</span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">18+</span>
              <span className={`text-xs font-medium ${data.is18Plus ? "text-rose-400" : ""}`}>
                {data.is18Plus ? "Yes (18+)" : "No"}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2.5">
              <span className="text-xs text-muted-foreground">Topics avoided</span>
              <span className="text-xs font-medium">{(watchedTopics || []).length}</span>
            </div>
          </div>
        </div>

        {/* Terms Acceptance */}
        <div
          className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
            errors.termsAccepted ? "border-destructive bg-destructive/5" : "border-border bg-card"
          }`}
        >
          <button
            type="button"
            onClick={() => setValue("termsAccepted", !watchedTerms, { shouldValidate: true })}
            className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
              watchedTerms ? "bg-primary border-primary" : "border-muted-foreground"
            }`}
          >
            {watchedTerms && <Check className="w-3 h-3 text-primary-foreground" />}
          </button>
          <div>
            <p className="text-xs">
              I confirm that I am the owner of the bot token provided, and I accept full responsibility for all content generated by this character. I agree to the platform terms of service.
            </p>
            {errors.termsAccepted && (
              <p className="text-xs text-destructive mt-1">{errors.termsAccepted.message}</p>
            )}
          </div>
        </div>

        {/* Submit Error */}
        {submitError && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {submitError}
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8">
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            {t('create.back')}
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('create.saving')}
              </>
            ) : (
              <>
                {t('create.continue')}
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </form>
  )
}

// ============================================================================
// STEP 5: LAUNCH
// ============================================================================
function Step5Launch({
  data,
  draftId,
  onBack,
  onPublish,
  onSaveDraft,
  onPublished,
  isPublished,
  botUsername,
}: {
  data: WizardData
  draftId: string | null
  onBack: () => void
  onPublish: () => Promise<{ botUsername?: string } | void>
  onSaveDraft: () => void
  onPublished: (botUsername: string | null) => void
  isPublished: boolean
  botUsername: string | null
}) {
  const router = useRouter()
  const { t } = useTranslation()
  const { openTelegramLink } = useTelegram()
  const [isPublishing, setIsPublishing] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)

  const hasToken = !!data.botToken || data.hasBotToken
  const hasInfo = !!(data.name && data.tagline)
  const hasPersonality = !!(data.systemPrompt && data.systemPrompt.length >= 50)
  const hasWelcome = !!(data.welcomeMessage && data.welcomeMessage.length >= 10)
  const allRequired = hasInfo && hasPersonality && hasWelcome

  const checklist = [
    { label: "Character Info", value: hasInfo ? "Complete" : "Incomplete", status: hasInfo ? "success" : "error" },
    { label: "Personality", value: hasPersonality ? "Defined" : "Missing", status: hasPersonality ? "success" : "error" },
    { label: t('create.welcomeMessage'), value: hasWelcome ? "Set" : "Missing", status: hasWelcome ? "success" : "error" },
    { label: t('create.botToken'), value: hasToken ? "Connected" : "Not yet (optional)", status: hasToken ? "success" : "warning" },
    { label: "Capabilities", value: `Text${data.hasVoice ? ", Voice" : ""}${data.hasPhoto ? ", Photo" : ""}`, status: "success" as const },
    { label: t('create.accessLevel'), value: data.accessLevel === "free" ? t('create.free') : t('create.plusOnly'), status: "success" as const },
  ]

  const handlePublish = async () => {
    if (!draftId) {
      setPublishError("No character draft found. Please go back and try again.")
      return
    }
    if (!allRequired) {
      setPublishError("Please complete all required fields before publishing.")
      return
    }

    setIsPublishing(true)
    setPublishError(null)

    try {
      const result = await onPublish()
      // Bust every SWR cache that touched the pre-publish character list. We
      // use `.includes()` rather than `.startsWith()` because useSWRInfinite
      // (used by the catalog) wraps its keys as `$inf$"/characters?..."` —
      // a startsWith filter never matches and the catalog stays stale.
      globalMutate(
        (key) =>
          typeof key === "string" &&
          (key.includes("/characters/my") ||
            key.includes("/characters/trending") ||
            key.includes("/characters?") ||
            key === "/characters"),
        undefined,
        { revalidate: true },
      )
      onPublished(result?.botUsername ?? null)
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Failed to publish. Please try again.")
    } finally {
      setIsPublishing(false)
    }
  }

  const handleShare = useCallback(() => {
    const shareUrl = `https://t.me/${botUsername}`
    const shareText = `Check out ${data.name} on Agent Launchpad!`

    if (botUsername && typeof navigator !== "undefined" && navigator.share) {
      navigator.share({ title: data.name, text: shareText, url: shareUrl }).catch(() => {})
    } else if (botUsername) {
      navigator.clipboard.writeText(shareUrl).catch(() => {})
    }
  }, [botUsername, data.name])

  if (isPublished) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center">
        <div className="w-20 h-20 rounded-full bg-success/20 flex items-center justify-center mb-6">
          <PartyPopper className="w-10 h-10 text-success" />
        </div>
        <h2 className="text-2xl font-bold mb-2">{t('create.characterPublished')}</h2>
        <p className="text-sm text-muted-foreground mb-2">
          {data.name} is now live and ready to chat.
        </p>
        {botUsername && (
          <p className="text-sm text-primary font-medium mb-6">
            @{botUsername}
          </p>
        )}
        {!botUsername && (
          <p className="text-xs text-muted-foreground mb-6">
            You can connect a bot token later from My Characters.
          </p>
        )}

        <div className="w-full space-y-3">
          {botUsername && (
            <button
              type="button"
              onClick={() => openTelegramLink(`https://t.me/${botUsername}`)}
              className="w-full py-3 rounded-xl bg-secondary text-secondary-foreground font-semibold text-sm hover:opacity-90 transition-opacity text-center"
            >
              Open Bot in Telegram
            </button>
          )}
          <button
            onClick={handleShare}
            className="w-full py-3 rounded-xl border border-border font-semibold text-sm hover:bg-muted transition-colors flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            Share Character
          </button>
          <Link
            href="/my-characters"
            className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity text-center block"
          >
            {t('create.backToMyCharacters')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="pb-24">
      <div className="p-4 space-y-6">
        {/* Checklist */}
        <div>
          <h3 className="font-semibold text-sm mb-3">{t('create.preLaunchChecklist')}</h3>
          <div className="space-y-2">
            {checklist.map((item, i) => (
              <div key={i} className="flex items-center justify-between py-2 px-3 bg-card rounded-xl">
                <div className="flex items-center gap-3">
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center ${
                    item.status === "success" ? "bg-success/20" : item.status === "warning" ? "bg-warning/20" : "bg-destructive/20"
                  }`}>
                    {item.status === "success" ? (
                      <Check className="w-3 h-3 text-success" />
                    ) : item.status === "warning" ? (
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
              {data.avatarPreview ? (
                <img src={data.avatarPreview} alt="" className="w-16 h-16 rounded-xl object-cover" />
              ) : (
                <span className="text-3xl font-bold text-white">{data.name.slice(0, 2).toUpperCase() || "??"}</span>
              )}
            </div>
            <div className="p-3">
              <div className="flex items-center justify-between mb-1">
                <h4 className="font-semibold text-sm">{data.name || "Character Name"}</h4>
                <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                  data.accessLevel === "free" ? "bg-success/20 text-success" : "bg-primary/20 text-primary"
                }`}>
                  {data.accessLevel === "free" ? "Free" : "Plus"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{data.tagline || "Character tagline..."}</p>
              <div className="flex items-center gap-1.5 mt-2">
                <div className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                  <MessageSquare className="w-3 h-3" /> Text
                </div>
                {data.hasVoice && (
                  <div className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                    <Mic className="w-3 h-3" /> Voice
                  </div>
                )}
                {data.hasPhoto && (
                  <div className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                    <Camera className="w-3 h-3" /> Photo
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Welcome Message Preview */}
        {data.welcomeMessage && (
          <div>
            <h3 className="font-semibold text-sm mb-3">Welcome Message Preview</h3>
            <div className="bg-card rounded-xl p-3 border border-border">
              <div className="flex gap-2">
                <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${gradients[data.selectedGradient % gradients.length]} flex items-center justify-center shrink-0`}>
                  <span className="text-[10px] font-bold text-white/90">
                    {(data.name || "??").split(/\s+/).slice(0, 2).map((w: string) => w.charAt(0).toUpperCase()).join("")}
                  </span>
                </div>
                <div className="max-w-[85%] bg-muted rounded-2xl rounded-tl-sm px-3 py-2 text-sm">
                  {data.welcomeMessage}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Publish Error */}
        {publishError && (
          <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {publishError}
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-card backdrop-blur-sm border-t border-border p-4 pb-8 space-y-2">
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex-1 py-3 rounded-xl font-semibold text-sm border border-border hover:bg-muted transition-colors"
          >
            {t('create.back')}
          </button>
          <button
            onClick={handlePublish}
            disabled={isPublishing || !allRequired}
            className="flex-[2] py-3 rounded-xl font-semibold text-sm bg-primary text-primary-foreground disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            {isPublishing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('create.publishing')}
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                {t('create.publishCharacter')}
              </>
            )}
          </button>
        </div>
        <button
          onClick={onSaveDraft}
          disabled={isPublishing}
          className="w-full py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {t('create.saveAsDraftExit')}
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
  hasBotToken: boolean
  name: string
  tagline: string
  selectedGenres: string[]
  selectedLanguages: string[]
  is18Plus: boolean
  selectedGradient: number
  avatarPreview?: string
  personalityTemplate: string
  systemPrompt: string
  welcomeMessage: string
  creativity: number
  hasVoice: boolean
  hasPhoto: boolean
  selectedVoice: string
  selectedArtStyle: string
  topicsToAvoid: string[]
  accessLevel: "free" | "plus"
  visibility: "public" | "unlisted"
}

// ============================================================================
// MAIN PAGE
// ============================================================================
export default function CreateCharacterPage() {
  const router = useRouter()
  const { t } = useTranslation()
  const searchParams = useSearchParams()
  const editId = searchParams.get("edit")
  const [step, setStep] = useState(1)
  const [draftId, setDraftId] = useState<string | null>(editId)
  const [isSaving, setIsSaving] = useState(false)
  const [isLoadingDraft, setIsLoadingDraft] = useState(!!editId)
  const [isPublished, setIsPublished] = useState(false)
  const [publishedBotUsername, setPublishedBotUsername] = useState<string | null>(null)
  const [data, setData] = useState<WizardData>({
    botToken: "",
    hasBotToken: false,
    name: "",
    tagline: "",
    selectedGenres: [],
    selectedLanguages: ["en"],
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
    accessLevel: "free",
    visibility: "public",
  })

  // Load existing draft for editing
  useEffect(() => {
    if (!editId) return
    setIsLoadingDraft(true)
    apiFetch<{ data: { character: Record<string, unknown> } }>(`/characters/${editId}`)
      .then((res) => {
        const c = res.data.character
        setData({
          botToken: "",
          hasBotToken: !!(c.hasBotToken),
          name: (c.name as string) || "",
          tagline: (c.tagline as string) || "",
          selectedGenres: (c.genres as string[]) || [],
          selectedLanguages: (c.languages as string[]) || ["en"],
          is18Plus: (c.isAgeRestricted as boolean) || false,
          selectedGradient: (c.gradientIndex as number) || 0,
          avatarPreview: (c.thumbnailUrl as string) || undefined,
          personalityTemplate: "",
          systemPrompt: (c.systemPrompt as string) || "",
          welcomeMessage: (c.welcomeMessage as string) || "",
          // Backend stores creativity on a 0-1 scale; the slider is 0-100.
          // Without the ×100, repeated draft edits divide by 100 each save
          // and the value collapses to ~0 (model becomes deterministic).
          creativity: c.creativity !== undefined && c.creativity !== null
            ? Math.round((c.creativity as number) * 100)
            : 50,
          hasVoice: (c.hasVoice as boolean) || false,
          hasPhoto: (c.hasPhoto as boolean) || false,
          selectedVoice: (c.voiceStyle as string) || "warm",
          selectedArtStyle: (c.artStyle as string) || "anime",
          topicsToAvoid: (c.topicsToAvoid as string[]) || [],
          accessLevel: c.accessLevel === "PLUS_ONLY" ? "plus" : "free",
          visibility: c.visibility === "UNLISTED" ? "unlisted" : "public",
        })
        setDraftId(editId)
      })
      .catch((err) => {
        console.error("Failed to load draft:", err)
      })
      .finally(() => setIsLoadingDraft(false))
  }, [editId])

  const totalSteps = 5
  const stepTitles = [
    t('create.stepBasics'),
    t('create.stepPersonality'),
    t('create.stepCapabilities'),
    t('create.stepRules'),
    t('create.stepLaunch'),
  ]

  const handleBack = () => {
    if (step === 1) {
      // router.back() silently no-ops when there's no entry to return to
      // (e.g. the wizard was opened directly via a deep link). Fall back to
      // the My Characters page so the user is never trapped in the wizard.
      if (typeof window !== "undefined" && window.history.length > 1) {
        router.back()
      } else {
        router.push("/my-characters")
      }
    } else {
      setStep(step - 1)
    }
  }

  const handleNext = () => {
    setStep(step + 1)
  }

  const handlePublish = async (): Promise<{ botUsername?: string } | void> => {
    if (!draftId) throw new Error("No character draft found")

    // Ensure all final data is saved before publishing
    await updateDraft(draftId, {
      topicsToAvoid: data.topicsToAvoid,
      accessLevel: data.accessLevel === "plus" ? "PLUS_ONLY" : "FREE",
      visibility: data.visibility === "unlisted" ? "UNLISTED" : "PUBLIC",
    })

    // Publish the character
    const result = await apiFetch<{ data: { character: { id: string; botUsername?: string | null } } }>(
      `/characters/${draftId}/publish`,
      { method: "POST" }
    )

    return { botUsername: result.data.character.botUsername ?? undefined }
  }

  const handleSaveDraft = () => {
    // Draft is already auto-saved at each step, just navigate away
    router.push("/my-characters")
  }

  const handlePublished = useCallback((username: string | null) => {
    setPublishedBotUsername(username)
    setIsPublished(true)
  }, [])

  if (isLoadingDraft) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Loading character...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {!isPublished && (
        <WizardHeader
          step={step}
          totalSteps={totalSteps}
          title={stepTitles[step - 1] ?? ""}
          onBack={handleBack}
          isSaving={isSaving}
          canNavigate={!!draftId}
          onStepClick={(s) => setStep(s)}
        />
      )}

      {step === 1 && (
        <Step1Basics
          data={data}
          setData={setData}
          onNext={handleNext}
          draftId={draftId}
          setDraftId={setDraftId}
        />
      )}
      {step === 2 && <Step2Personality data={data} setData={setData} onNext={handleNext} onBack={handleBack} draftId={draftId} />}
      {step === 3 && <Step3Capabilities data={data} setData={setData} onNext={handleNext} onBack={handleBack} draftId={draftId} />}
      {step === 4 && <Step4Rules data={data} setData={setData} onNext={handleNext} onBack={handleBack} draftId={draftId} />}
      {step === 5 && (
        <Step5Launch
          data={data}
          draftId={draftId}
          onBack={handleBack}
          onPublish={handlePublish}
          onSaveDraft={handleSaveDraft}
          onPublished={handlePublished}
          isPublished={isPublished}
          botUsername={publishedBotUsername}
        />
      )}
    </div>
  )
}
