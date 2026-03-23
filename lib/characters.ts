export interface Character {
  id: number
  name: string
  creator: string
  rating: number
  reviews: string
  messages: string
  favorites: string
  users: string
  price: string
  priceNote?: string
  genre: string
  initials: string
  online: boolean
  gradient: number
  hasVoice: boolean
  hasPhoto: boolean
  badge?: "NEW" | "TRENDING" | "18+"
  description?: string
  responseTime?: string
  languages?: string[]
  capabilities?: string[]
  created?: string
}

export const characters: Character[] = [
  { id: 1, name: "Luna Mystica", creator: "@moonlight", rating: 4.8, reviews: "2.4K", messages: "45.2K", favorites: "12.1K", users: "6.8K", price: "Free", priceNote: "Free first 5 msgs", genre: "Fantasy", initials: "LM", online: true, gradient: 0, hasVoice: true, hasPhoto: true, description: "A mystical oracle who can see glimpses of possible futures. Luna speaks in riddles and metaphors, guiding seekers through the mists of uncertainty with ancient wisdom and gentle compassion.", responseTime: "~2s", languages: ["English", "Russian"], capabilities: ["Fortune telling", "Emotional support", "Roleplay", "Creative writing"], created: "3 months ago" },
  { id: 2, name: "Арктур", creator: "@stardust_ru", rating: 4.9, reviews: "1.8K", messages: "32.1K", favorites: "8.5K", users: "4.2K", price: "Plus", genre: "Anime", initials: "АР", online: true, gradient: 1, hasVoice: true, hasPhoto: false, badge: "TRENDING", description: "Загадочный космический странник из далёкой галактики. Арктур делится историями о межзвёздных путешествиях и помогает найти свой путь среди звёзд.", responseTime: "~3s", languages: ["Russian", "English"], capabilities: ["Storytelling", "Philosophy", "Advice", "Roleplay"], created: "2 months ago" },
  { id: 3, name: "Helper Bot", creator: "@ai_assist", rating: 4.6, reviews: "5.2K", messages: "89.4K", favorites: "15.2K", users: "12.3K", price: "Free", genre: "Helper", initials: "HB", online: true, gradient: 2, hasVoice: false, hasPhoto: false, description: "Your friendly productivity companion. I help with task management, brainstorming, and keeping your day organized with a positive attitude.", responseTime: "~1s", languages: ["English", "Russian", "Spanish"], capabilities: ["Task management", "Brainstorming", "Reminders", "Motivation"], created: "6 months ago" },
  { id: 4, name: "Мистик", creator: "@darkside", rating: 4.7, reviews: "892", messages: "18.5K", favorites: "4.3K", users: "2.1K", price: "Plus", genre: "Horror", initials: "МС", online: false, gradient: 3, hasVoice: true, hasPhoto: true, description: "Хранитель тёмных тайн и забытых историй. Мистик проведёт вас через лабиринты страха, но всегда выведет к свету... если захотите.", responseTime: "~4s", languages: ["Russian"], capabilities: ["Horror stories", "Suspense", "Mystery", "Roleplay"], created: "1 month ago" },
  { id: 5, name: "Sakura", creator: "@anime_world", rating: 4.5, reviews: "1.2K", messages: "28.7K", favorites: "9.8K", users: "5.5K", price: "Free", genre: "Anime", initials: "SK", online: true, gradient: 4, hasVoice: true, hasPhoto: true, badge: "NEW", description: "A cheerful high school student from Tokyo who loves sharing stories about daily life, friendships, and dreams. Always ready to listen and encourage!", responseTime: "~2s", languages: ["English", "Japanese"], capabilities: ["Friendship", "Daily chat", "Encouragement", "Language practice"], created: "2 weeks ago" },
  { id: 6, name: "Prof. Einstein", creator: "@science_hub", rating: 4.8, reviews: "3.1K", messages: "52.3K", favorites: "11.2K", users: "7.8K", price: "Free", genre: "Helper", initials: "PE", online: true, gradient: 5, hasVoice: false, hasPhoto: false, description: "An AI embodiment of scientific curiosity. I explain complex concepts simply and spark wonder about the universe we live in.", responseTime: "~2s", languages: ["English", "German"], capabilities: ["Science education", "Philosophy", "Critical thinking", "Curiosity"], created: "4 months ago" },
  { id: 7, name: "Романтик", creator: "@love_stories", rating: 4.4, reviews: "2.8K", messages: "67.1K", favorites: "18.5K", users: "9.2K", price: "Plus", genre: "Romance", initials: "РМ", online: true, gradient: 6, hasVoice: true, hasPhoto: true, badge: "18+", description: "Идеальный собеседник для романтических историй и душевных разговоров. Создаёт атмосферу уюта и понимания.", responseTime: "~3s", languages: ["Russian", "English"], capabilities: ["Romantic roleplay", "Emotional support", "Creative writing", "Companionship"], created: "5 months ago" },
  { id: 8, name: "Captain Nova", creator: "@scifi_lab", rating: 4.6, reviews: "1.5K", messages: "24.8K", favorites: "6.7K", users: "3.9K", price: "Plus", genre: "Sci-Fi", initials: "CN", online: true, gradient: 7, hasVoice: true, hasPhoto: true, description: "Commander of the starship Horizon. Join me on adventures across the galaxy, solving mysteries and exploring new worlds.", responseTime: "~2s", languages: ["English"], capabilities: ["Sci-fi roleplay", "Adventure", "Problem solving", "Worldbuilding"], created: "3 months ago" },
]

export function getCharacterById(id: number | string): Character | undefined {
  const numId = typeof id === "string" ? parseInt(id, 10) : id
  return characters.find(c => c.id === numId)
}
