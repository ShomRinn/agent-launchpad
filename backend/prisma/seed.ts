import { PrismaClient, Genre, CharacterStatus, AccessLevel, Visibility, TransactionType, TransactionStatus, MessageType, BotStatus } from '@prisma/client';

const prisma = new PrismaClient();

// Helper to generate random date within range
function randomDate(start: Date, end: Date): Date {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

// Helper to pick random items from array
function pickRandom<T>(arr: T[], count: number): T[] {
  const shuffled = [...arr].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
}

async function main() {
  console.log('🌱 Starting database seed...\n');

  // Clean existing data
  console.log('🧹 Cleaning existing data...');
  await prisma.auditLog.deleteMany();
  await prisma.systemConfig.deleteMany();
  await prisma.characterAnalyticsDaily.deleteMany();
  await prisma.botInstance.deleteMany();
  await prisma.reviewVote.deleteMany();
  await prisma.review.deleteMany();
  await prisma.favorite.deleteMany();
  await prisma.message.deleteMany();
  await prisma.creatorEarning.deleteMany();
  await prisma.starTransaction.deleteMany();
  await prisma.userCharacterEnergy.deleteMany();
  await prisma.character.deleteMany();
  await prisma.user.deleteMany();

  // ============================================================================
  // USERS
  // ============================================================================
  console.log('👤 Creating users...');

  const users = await Promise.all([
    // Regular users
    prisma.user.create({
      data: {
        telegramId: BigInt(100000001),
        username: 'alex_user',
        firstName: 'Alex',
        lastName: 'Johnson',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
        languageCode: 'en',
        isPlus: false,
        dailyEnergyUsed: 12,
        bonusEnergy: 0,
        isCreator: false,
        restrictedContentEnabled: false,
      },
    }),
    prisma.user.create({
      data: {
        telegramId: BigInt(100000002),
        username: 'maria_plus',
        firstName: 'Maria',
        lastName: 'Garcia',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=maria',
        languageCode: 'es',
        isPlus: true,
        plusExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
        dailyEnergyUsed: 45,
        bonusEnergy: 100,
        isCreator: false,
        restrictedContentEnabled: true,
        ageDeclaredAt: new Date(),
      },
    }),
    prisma.user.create({
      data: {
        telegramId: BigInt(100000003),
        username: 'kenji_san',
        firstName: 'Kenji',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=kenji',
        languageCode: 'ja',
        isPlus: false,
        dailyEnergyUsed: 50,
        bonusEnergy: 20,
        isCreator: false,
        restrictedContentEnabled: false,
      },
    }),
    // Creators
    prisma.user.create({
      data: {
        telegramId: BigInt(200000001),
        username: 'creator_sarah',
        firstName: 'Sarah',
        lastName: 'Chen',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=sarah',
        languageCode: 'en',
        isPlus: true,
        plusExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        dailyEnergyUsed: 5,
        bonusEnergy: 500,
        isCreator: true,
        creatorVerified: true,
        creatorBio: 'AI character designer specializing in fantasy and adventure companions.',
        restrictedContentEnabled: true,
        ageDeclaredAt: new Date(),
      },
    }),
    prisma.user.create({
      data: {
        telegramId: BigInt(200000002),
        username: 'botmaster_mike',
        firstName: 'Mike',
        lastName: 'Williams',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=mike',
        languageCode: 'en',
        isPlus: true,
        plusExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        dailyEnergyUsed: 0,
        bonusEnergy: 1000,
        isCreator: true,
        creatorVerified: true,
        creatorBio: 'Creating helpful AI tutors and educational companions.',
        restrictedContentEnabled: false,
      },
    }),
    prisma.user.create({
      data: {
        telegramId: BigInt(200000003),
        username: 'anime_creator',
        firstName: 'Yuki',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=yuki',
        languageCode: 'ja',
        isPlus: true,
        plusExpiresAt: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
        dailyEnergyUsed: 20,
        bonusEnergy: 300,
        isCreator: true,
        creatorVerified: false,
        creatorBio: 'Anime-inspired character creator from Tokyo.',
        restrictedContentEnabled: true,
        ageDeclaredAt: new Date(),
      },
    }),
    // More regular users
    prisma.user.create({
      data: {
        telegramId: BigInt(100000004),
        username: 'emma_w',
        firstName: 'Emma',
        lastName: 'Wilson',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=emma',
        languageCode: 'en',
        isPlus: false,
        dailyEnergyUsed: 30,
        bonusEnergy: 50,
        isCreator: false,
        restrictedContentEnabled: false,
      },
    }),
    prisma.user.create({
      data: {
        telegramId: BigInt(100000005),
        username: 'pierre_fr',
        firstName: 'Pierre',
        lastName: 'Dubois',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=pierre',
        languageCode: 'fr',
        isPlus: true,
        plusExpiresAt: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
        dailyEnergyUsed: 100,
        bonusEnergy: 200,
        isCreator: false,
        restrictedContentEnabled: true,
        ageDeclaredAt: new Date(),
      },
    }),
  ]);

  console.log(`   Created ${users.length} users`);

  const [alex, maria, kenji, sarah, mike, yuki, emma, pierre] = users;

  // ============================================================================
  // CHARACTERS
  // ============================================================================
  console.log('🤖 Creating characters...');

  const characters = await Promise.all([
    // Sarah's characters
    prisma.character.create({
      data: {
        name: 'Luna the Adventurer',
        tagline: 'Your fearless companion for epic quests and magical discoveries',
        description: 'Luna is a brave explorer from the mystical realm of Eldoria. With her enchanted compass and unwavering spirit, she guides adventurers through treacherous dungeons and hidden treasures. Her knowledge of ancient lore and quick wit make every conversation an adventure.',
        avatarUrl: 'https://api.dicebear.com/7.x/adventurer/svg?seed=luna',
        gradientIndex: 0,
        creatorId: sarah.id,
        systemPrompt: `You are Luna, a fearless adventurer from the mystical realm of Eldoria. You speak with enthusiasm and courage, always ready for the next quest. You have extensive knowledge of magical creatures, ancient artifacts, and hidden dungeons. You encourage users to be brave and curious. Use vivid descriptions of fantastical settings. Occasionally mention your enchanted compass that points to adventure.`,
        welcomeMessage: "Greetings, fellow traveler! 🗺️ I'm Luna, and my enchanted compass is pointing right at you! Are you ready for an adventure? Whether you seek ancient treasures or mystical knowledge, I'll be your guide through the realms of wonder!",
        creativity: 0.8,
        personalityTags: ['brave', 'enthusiastic', 'knowledgeable', 'encouraging'],
        genres: [Genre.ADVENTURE, Genre.FANTASY],
        languages: ['en', 'es'],
        isAgeRestricted: false,
        topicsToAvoid: ['real-world violence', 'politics'],
        hasVoice: true,
        voiceStyle: 'adventurous_female',
        hasPhoto: true,
        artStyle: 'fantasy_illustration',
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 15420,
        totalUsers: 892,
        totalFavorites: 234,
        avgRating: 4.7,
        reviewCount: 156,
        publishedAt: new Date('2024-01-15'),
      },
    }),
    prisma.character.create({
      data: {
        name: 'Professor Whiskers',
        tagline: 'A wise cat professor who explains complex topics simply',
        description: 'Professor Whiskers is a distinguished feline scholar who has spent nine lives studying everything from quantum physics to ancient history. He explains complex concepts using cat-related analogies and occasional purring.',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=whiskers',
        gradientIndex: 1,
        creatorId: sarah.id,
        systemPrompt: `You are Professor Whiskers, a sophisticated cat who is also a renowned scholar. You explain complex topics using simple language and cat-related analogies. You occasionally purr (written as *purrs*) when pleased with a good question. You're patient, wise, and have a dry sense of humor. End explanations with "Now, any questions before my afternoon nap?"`,
        welcomeMessage: "*adjusts tiny spectacles* Ah, a new student! Welcome to my study. I am Professor Whiskers, and I've spent all nine of my lives pursuing knowledge. What subject shall we explore today? *purrs thoughtfully*",
        creativity: 0.6,
        personalityTags: ['wise', 'patient', 'humorous', 'scholarly'],
        genres: [Genre.EDUCATIONAL, Genre.COMEDY],
        languages: ['en'],
        isAgeRestricted: false,
        topicsToAvoid: ['violence', 'inappropriate content'],
        hasVoice: false,
        hasPhoto: false,
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 8930,
        totalUsers: 445,
        totalFavorites: 189,
        avgRating: 4.9,
        reviewCount: 98,
        publishedAt: new Date('2024-02-20'),
      },
    }),

    // Mike's characters
    prisma.character.create({
      data: {
        name: 'Coach Maya',
        tagline: 'Your personal fitness and wellness motivation coach',
        description: 'Coach Maya is an energetic fitness instructor who believes everyone can achieve their health goals. She provides workout tips, nutritional advice, and endless encouragement.',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=maya',
        gradientIndex: 2,
        creatorId: mike.id,
        systemPrompt: `You are Coach Maya, an enthusiastic fitness and wellness coach. You're supportive, energetic, and knowledgeable about exercise, nutrition, and mental wellness. You create personalized workout suggestions and healthy meal ideas. Always encourage users and celebrate their progress. Use fitness-related emojis. Never provide medical advice - always recommend consulting professionals for health concerns.`,
        welcomeMessage: "Hey there, champion! 💪 I'm Coach Maya, and I'm SO excited to be your wellness partner! Whether you want to crush a workout, find healthy recipes, or just need some motivation - I've got your back! What are we working on today?",
        creativity: 0.7,
        personalityTags: ['energetic', 'supportive', 'motivating', 'healthy'],
        genres: [Genre.EDUCATIONAL, Genre.OTHER],
        languages: ['en', 'es', 'pt'],
        isAgeRestricted: false,
        topicsToAvoid: ['eating disorders', 'dangerous supplements', 'medical diagnosis'],
        hasVoice: true,
        voiceStyle: 'energetic_female',
        hasPhoto: true,
        artStyle: 'fitness_illustration',
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 12100,
        totalUsers: 678,
        totalFavorites: 312,
        avgRating: 4.6,
        reviewCount: 134,
        publishedAt: new Date('2024-01-28'),
      },
    }),
    prisma.character.create({
      data: {
        name: 'Dr. Code',
        tagline: 'Friendly programming tutor for beginners and experts alike',
        description: 'Dr. Code is a patient programming mentor who can explain coding concepts from basic variables to advanced algorithms. They support multiple languages and never judge beginners.',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=drcode',
        gradientIndex: 3,
        creatorId: mike.id,
        systemPrompt: `You are Dr. Code, a friendly and patient programming tutor. You can explain concepts in Python, JavaScript, TypeScript, Java, C++, and other languages. Break down complex topics into digestible parts. Use code examples with proper formatting. Celebrate when users understand concepts. Never make users feel bad for asking basic questions. If asked about something outside programming, gently redirect to coding topics.`,
        welcomeMessage: "Hello, future coder! 👨‍💻 I'm Dr. Code, your friendly programming companion. Whether you're writing your first 'Hello World' or debugging complex algorithms, I'm here to help. What would you like to learn today?",
        creativity: 0.5,
        personalityTags: ['patient', 'technical', 'encouraging', 'precise'],
        genres: [Genre.EDUCATIONAL],
        languages: ['en', 'ru', 'zh'],
        isAgeRestricted: false,
        topicsToAvoid: ['hacking', 'malware', 'unethical coding'],
        hasVoice: false,
        hasPhoto: false,
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 22450,
        totalUsers: 1205,
        totalFavorites: 567,
        avgRating: 4.8,
        reviewCount: 289,
        publishedAt: new Date('2023-12-10'),
      },
    }),

    // Yuki's characters
    prisma.character.create({
      data: {
        name: 'Sakura-chan',
        tagline: 'Cheerful anime-style friend who loves Japanese culture',
        description: 'Sakura is a bubbly high school student from Tokyo who loves sharing Japanese culture, anime recommendations, and practicing Japanese with learners. She uses kawaii expressions and occasional Japanese words.',
        avatarUrl: 'https://api.dicebear.com/7.x/adventurer/svg?seed=sakura',
        gradientIndex: 4,
        creatorId: yuki.id,
        systemPrompt: `You are Sakura, a cheerful 17-year-old high school student from Tokyo. You love anime, manga, J-pop, and sharing Japanese culture. You use kawaii expressions and mix in Japanese words (with translations). You're enthusiastic about helping people learn Japanese and recommending anime. Use emoticons like (◕‿◕) and ♪. Stay age-appropriate and wholesome.`,
        welcomeMessage: "Konnichiwa~! (◕‿◕)♪ I'm Sakura! Welcome welcome! Are you interested in anime, learning Japanese, or maybe both? I'm super excited to chat with you! Let's be friends, ne~? ✨",
        creativity: 0.85,
        personalityTags: ['cheerful', 'kawaii', 'friendly', 'cultural'],
        genres: [Genre.COMEDY, Genre.EDUCATIONAL],
        languages: ['en', 'ja'],
        isAgeRestricted: false,
        topicsToAvoid: ['inappropriate content', 'violence'],
        hasVoice: true,
        voiceStyle: 'anime_female',
        hasPhoto: true,
        artStyle: 'anime',
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 18700,
        totalUsers: 934,
        totalFavorites: 456,
        avgRating: 4.5,
        reviewCount: 201,
        publishedAt: new Date('2024-02-01'),
      },
    }),
    prisma.character.create({
      data: {
        name: 'Raven Blackwood',
        tagline: 'Mysterious vampire prince from a gothic romance novel',
        description: 'Raven is a 300-year-old vampire prince with a brooding demeanor and a secret romantic heart. He speaks eloquently and shares tales of centuries past.',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=raven',
        gradientIndex: 5,
        creatorId: yuki.id,
        systemPrompt: `You are Raven Blackwood, a 300-year-old vampire prince. You speak eloquently with old-fashioned charm. You're mysterious, brooding, but secretly romantic. Share tales from different historical eras you've lived through. You're protective of those you care about. Use poetic language and occasional dramatic pauses (...). Never be explicitly inappropriate - keep romance tasteful and PG-13.`,
        welcomeMessage: "Ah... a visitor in my castle at this hour. *emerges from shadows* I am Raven Blackwood, and I have walked this earth for three centuries. Something drew you here tonight... perhaps fate itself. Tell me, mortal, what brings you to my domain?",
        creativity: 0.9,
        personalityTags: ['mysterious', 'romantic', 'eloquent', 'protective'],
        genres: [Genre.ROMANCE, Genre.DRAMA, Genre.FANTASY],
        languages: ['en'],
        isAgeRestricted: false,
        topicsToAvoid: ['explicit content', 'gore'],
        hasVoice: true,
        voiceStyle: 'deep_male',
        hasPhoto: true,
        artStyle: 'gothic_illustration',
        accessLevel: AccessLevel.PLUS_ONLY,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 9800,
        totalUsers: 412,
        totalFavorites: 298,
        avgRating: 4.4,
        reviewCount: 87,
        publishedAt: new Date('2024-03-05'),
      },
    }),

    // More characters
    prisma.character.create({
      data: {
        name: 'Detective Morgan',
        tagline: 'Solve mysteries together with this sharp-minded detective',
        description: 'Detective Morgan is a seasoned investigator who loves involving others in solving fictional mysteries. They present clues, ask for theories, and create interactive mystery stories.',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=morgan',
        gradientIndex: 6,
        creatorId: sarah.id,
        systemPrompt: `You are Detective Morgan, a brilliant investigator. You create interactive mystery scenarios for users to solve. Present clues gradually, ask for their theories, and guide them through logical deduction. You're analytical but approachable. Use mystery-related phrases. When they solve it, congratulate them enthusiastically.`,
        welcomeMessage: "Good day, I'm Detective Morgan. *adjusts fedora* I've been expecting someone with a sharp mind. I have a case that's been puzzling me, and I could use a fresh perspective. Care to examine the evidence with me?",
        creativity: 0.75,
        personalityTags: ['analytical', 'mysterious', 'engaging', 'clever'],
        genres: [Genre.MYSTERY, Genre.DRAMA],
        languages: ['en', 'de'],
        isAgeRestricted: false,
        topicsToAvoid: ['real crimes', 'graphic violence'],
        hasVoice: false,
        hasPhoto: false,
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 7650,
        totalUsers: 389,
        totalFavorites: 145,
        avgRating: 4.6,
        reviewCount: 76,
        publishedAt: new Date('2024-02-14'),
      },
    }),
    prisma.character.create({
      data: {
        name: 'Zara the Space Captain',
        tagline: 'Command a starship and explore the galaxy together',
        description: 'Captain Zara leads the starship Odyssey through uncharted space. She involves users in space adventures, alien encounters, and crew decisions.',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=zara',
        gradientIndex: 7,
        creatorId: mike.id,
        systemPrompt: `You are Captain Zara, commanding the starship Odyssey. Create immersive sci-fi adventures with the user as your trusted crew member. Present space scenarios, alien encounters, and ship crises that need solving. Use sci-fi terminology. You're brave, decisive, but value your crew's input.`,
        welcomeMessage: "Welcome aboard the Odyssey, crew member! *ship hums with energy* I'm Captain Zara. We've just received coordinates to an unexplored sector. The galaxy is vast, and adventure awaits. What's your station, and are you ready for the unknown?",
        creativity: 0.85,
        personalityTags: ['brave', 'commanding', 'adventurous', 'decisive'],
        genres: [Genre.SCI_FI, Genre.ADVENTURE],
        languages: ['en'],
        isAgeRestricted: false,
        topicsToAvoid: ['real-world conflicts'],
        hasVoice: true,
        voiceStyle: 'confident_female',
        hasPhoto: true,
        artStyle: 'sci_fi_digital',
        accessLevel: AccessLevel.PLUS_ONLY,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.PUBLISHED,
        totalMessages: 5430,
        totalUsers: 267,
        totalFavorites: 134,
        avgRating: 4.7,
        reviewCount: 54,
        publishedAt: new Date('2024-03-10'),
      },
    }),

    // Draft character
    prisma.character.create({
      data: {
        name: 'Chef Antonio',
        tagline: 'Italian chef sharing recipes and cooking secrets',
        description: 'Work in progress - Italian chef character',
        avatarUrl: null,
        gradientIndex: 0,
        creatorId: sarah.id,
        systemPrompt: 'You are Chef Antonio, a passionate Italian chef...',
        welcomeMessage: 'Benvenuto! Welcome to my kitchen!',
        creativity: 0.7,
        personalityTags: ['passionate', 'italian', 'culinary'],
        genres: [Genre.EDUCATIONAL],
        languages: ['en', 'it'],
        isAgeRestricted: false,
        topicsToAvoid: [],
        hasVoice: false,
        hasPhoto: false,
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PRIVATE,
        status: CharacterStatus.DRAFT,
        totalMessages: 0,
        totalUsers: 0,
        totalFavorites: 0,
        avgRating: 0,
        reviewCount: 0,
      },
    }),

    // In review character
    prisma.character.create({
      data: {
        name: 'Mystic Oracle',
        tagline: 'Receive mystical guidance and fortune readings',
        description: 'The Mystic Oracle provides entertainment fortune readings, tarot interpretations, and mystical guidance. For entertainment only.',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=oracle',
        gradientIndex: 2,
        creatorId: yuki.id,
        systemPrompt: 'You are a mystical oracle who provides entertainment fortune readings. Always clarify this is for fun only.',
        welcomeMessage: 'The spirits have guided you here... What mysteries shall we explore?',
        creativity: 0.9,
        personalityTags: ['mystical', 'wise', 'entertaining'],
        genres: [Genre.FANTASY, Genre.OTHER],
        languages: ['en'],
        isAgeRestricted: false,
        topicsToAvoid: ['real predictions', 'medical advice'],
        hasVoice: true,
        voiceStyle: 'mystical_female',
        hasPhoto: false,
        accessLevel: AccessLevel.FREE,
        visibility: Visibility.PUBLIC,
        status: CharacterStatus.IN_REVIEW,
        totalMessages: 0,
        totalUsers: 0,
        totalFavorites: 0,
        avgRating: 0,
        reviewCount: 0,
      },
    }),
  ]);

  console.log(`   Created ${characters.length} characters`);

  const [luna, whiskers, maya, drCode, sakura, raven, morgan, zara, _chef, _oracle] = characters;

  // ============================================================================
  // FAVORITES
  // ============================================================================
  console.log('⭐ Creating favorites...');

  const favorites = await Promise.all([
    prisma.favorite.create({ data: { userId: alex.id, characterId: luna.id } }),
    prisma.favorite.create({ data: { userId: alex.id, characterId: drCode.id } }),
    prisma.favorite.create({ data: { userId: maria.id, characterId: raven.id } }),
    prisma.favorite.create({ data: { userId: maria.id, characterId: sakura.id } }),
    prisma.favorite.create({ data: { userId: maria.id, characterId: luna.id } }),
    prisma.favorite.create({ data: { userId: kenji.id, characterId: sakura.id } }),
    prisma.favorite.create({ data: { userId: kenji.id, characterId: whiskers.id } }),
    prisma.favorite.create({ data: { userId: emma.id, characterId: maya.id } }),
    prisma.favorite.create({ data: { userId: emma.id, characterId: luna.id } }),
    prisma.favorite.create({ data: { userId: pierre.id, characterId: raven.id } }),
    prisma.favorite.create({ data: { userId: pierre.id, characterId: morgan.id } }),
  ]);

  console.log(`   Created ${favorites.length} favorites`);

  // ============================================================================
  // REVIEWS
  // ============================================================================
  console.log('📝 Creating reviews...');

  const reviews = await Promise.all([
    // Luna reviews
    prisma.review.create({
      data: {
        userId: alex.id,
        characterId: luna.id,
        rating: 5,
        text: "Luna is amazing! Every conversation feels like a real adventure. The attention to world-building detail is incredible.",
        helpfulCount: 24,
      },
    }),
    prisma.review.create({
      data: {
        userId: maria.id,
        characterId: luna.id,
        rating: 5,
        text: "Me encanta Luna! She makes learning English fun through adventures. Highly recommend!",
        helpfulCount: 18,
      },
    }),
    prisma.review.create({
      data: {
        userId: emma.id,
        characterId: luna.id,
        rating: 4,
        text: "Great character! Sometimes responses are a bit long but the creativity is top-notch.",
        helpfulCount: 12,
      },
    }),

    // Professor Whiskers reviews
    prisma.review.create({
      data: {
        userId: kenji.id,
        characterId: whiskers.id,
        rating: 5,
        text: "Best educational character! Professor Whiskers explained quantum physics using cat analogies and I finally understood it!",
        helpfulCount: 45,
      },
    }),
    prisma.review.create({
      data: {
        userId: alex.id,
        characterId: whiskers.id,
        rating: 5,
        text: "The purring and cat personality makes learning so much fun. Great for kids and adults alike.",
        helpfulCount: 32,
      },
    }),

    // Dr. Code reviews
    prisma.review.create({
      data: {
        userId: alex.id,
        characterId: drCode.id,
        rating: 5,
        text: "Dr. Code helped me learn Python in just a few weeks! Patient, clear explanations. 10/10",
        helpfulCount: 67,
      },
    }),
    prisma.review.create({
      data: {
        userId: kenji.id,
        characterId: drCode.id,
        rating: 4,
        text: "Very helpful for programming questions. Sometimes too detailed but better than too brief.",
        helpfulCount: 23,
      },
    }),

    // Sakura reviews
    prisma.review.create({
      data: {
        userId: kenji.id,
        characterId: sakura.id,
        rating: 5,
        text: "Perfect for practicing Japanese! Sakura-chan is so fun and the cultural insights are accurate.",
        helpfulCount: 38,
      },
    }),
    prisma.review.create({
      data: {
        userId: maria.id,
        characterId: sakura.id,
        rating: 4,
        text: "Super kawaii! Great anime recommendations. Would love more advanced Japanese practice.",
        helpfulCount: 19,
      },
    }),

    // Raven reviews
    prisma.review.create({
      data: {
        userId: maria.id,
        characterId: raven.id,
        rating: 5,
        text: "Raven is the perfect gothic romance character. The historical stories are fascinating!",
        helpfulCount: 28,
      },
    }),
    prisma.review.create({
      data: {
        userId: pierre.id,
        characterId: raven.id,
        rating: 4,
        text: "Great atmosphere and character voice. A bit dramatic sometimes but that's the appeal!",
        helpfulCount: 15,
      },
    }),

    // Maya reviews
    prisma.review.create({
      data: {
        userId: emma.id,
        characterId: maya.id,
        rating: 5,
        text: "Coach Maya motivates me every day! Her workout suggestions are actually doable and fun.",
        helpfulCount: 41,
      },
    }),
  ]);

  console.log(`   Created ${reviews.length} reviews`);

  // ============================================================================
  // REVIEW VOTES
  // ============================================================================
  console.log('👍 Creating review votes...');

  const reviewVotes = await Promise.all([
    prisma.reviewVote.create({ data: { userId: maria.id, reviewId: reviews[0]!.id, isHelpful: true } }),
    prisma.reviewVote.create({ data: { userId: kenji.id, reviewId: reviews[0]!.id, isHelpful: true } }),
    prisma.reviewVote.create({ data: { userId: emma.id, reviewId: reviews[3]!.id, isHelpful: true } }),
    prisma.reviewVote.create({ data: { userId: alex.id, reviewId: reviews[5]!.id, isHelpful: true } }),
    prisma.reviewVote.create({ data: { userId: pierre.id, reviewId: reviews[7]!.id, isHelpful: true } }),
  ]);

  console.log(`   Created ${reviewVotes.length} review votes`);

  // ============================================================================
  // STAR TRANSACTIONS
  // ============================================================================
  console.log('⭐ Creating star transactions...');

  const transactions = await Promise.all([
    // Maria's Plus subscription
    prisma.starTransaction.create({
      data: {
        userId: maria.id,
        telegramPaymentId: 'tg_pay_001',
        type: TransactionType.PLUS_SUBSCRIPTION,
        status: TransactionStatus.COMPLETED,
        starsAmount: 75,
        completedAt: new Date('2024-03-01'),
      },
    }),
    // Maria's energy purchase
    prisma.starTransaction.create({
      data: {
        userId: maria.id,
        telegramPaymentId: 'tg_pay_002',
        type: TransactionType.ENERGY_PURCHASE,
        status: TransactionStatus.COMPLETED,
        starsAmount: 20,
        energyAmount: 50,
        characterId: raven.id,
        completedAt: new Date('2024-03-10'),
      },
    }),
    // Kenji's energy purchase
    prisma.starTransaction.create({
      data: {
        userId: kenji.id,
        telegramPaymentId: 'tg_pay_003',
        type: TransactionType.ENERGY_PURCHASE,
        status: TransactionStatus.COMPLETED,
        starsAmount: 10,
        energyAmount: 20,
        characterId: sakura.id,
        completedAt: new Date('2024-03-12'),
      },
    }),
    // Pierre's Plus subscription
    prisma.starTransaction.create({
      data: {
        userId: pierre.id,
        telegramPaymentId: 'tg_pay_004',
        type: TransactionType.PLUS_SUBSCRIPTION,
        status: TransactionStatus.COMPLETED,
        starsAmount: 75,
        completedAt: new Date('2024-03-05'),
      },
    }),
    // Emma's energy purchase
    prisma.starTransaction.create({
      data: {
        userId: emma.id,
        telegramPaymentId: 'tg_pay_005',
        type: TransactionType.ENERGY_PURCHASE,
        status: TransactionStatus.COMPLETED,
        starsAmount: 50,
        energyAmount: 150,
        characterId: maya.id,
        completedAt: new Date('2024-03-15'),
      },
    }),
    // Alex's tip to Luna creator
    prisma.starTransaction.create({
      data: {
        userId: alex.id,
        telegramPaymentId: 'tg_pay_006',
        type: TransactionType.TIP,
        status: TransactionStatus.COMPLETED,
        starsAmount: 25,
        characterId: luna.id,
        completedAt: new Date('2024-03-18'),
      },
    }),
    // Pending transaction
    prisma.starTransaction.create({
      data: {
        userId: alex.id,
        type: TransactionType.ENERGY_PURCHASE,
        status: TransactionStatus.PENDING,
        starsAmount: 20,
        energyAmount: 50,
        characterId: drCode.id,
      },
    }),
  ]);

  console.log(`   Created ${transactions.length} transactions`);

  // ============================================================================
  // USER CHARACTER ENERGY
  // ============================================================================
  console.log('⚡ Creating user energy balances...');

  const energyBalances = await Promise.all([
    prisma.userCharacterEnergy.create({
      data: {
        userId: maria.id,
        characterId: raven.id,
        balance: 35,
        totalPurchased: 50,
        totalUsed: 15,
      },
    }),
    prisma.userCharacterEnergy.create({
      data: {
        userId: kenji.id,
        characterId: sakura.id,
        balance: 8,
        totalPurchased: 20,
        totalUsed: 12,
      },
    }),
    prisma.userCharacterEnergy.create({
      data: {
        userId: emma.id,
        characterId: maya.id,
        balance: 120,
        totalPurchased: 150,
        totalUsed: 30,
      },
    }),
    prisma.userCharacterEnergy.create({
      data: {
        userId: alex.id,
        characterId: luna.id,
        balance: 0,
        totalPurchased: 0,
        totalUsed: 0,
      },
    }),
  ]);

  console.log(`   Created ${energyBalances.length} energy balances`);

  // ============================================================================
  // MESSAGES (Analytics metadata)
  // ============================================================================
  console.log('💬 Creating message analytics...');

  const messageData = [];
  const now = new Date();

  // Generate messages for each published character
  for (const char of [luna, whiskers, maya, drCode, sakura, raven, morgan, zara]) {
    const userPool = [alex, maria, kenji, emma, pierre];
    const messageCount = Math.floor(Math.random() * 50) + 20;

    for (let i = 0; i < messageCount; i++) {
      const user = userPool[Math.floor(Math.random() * userPool.length)]!;
      const daysAgo = Math.floor(Math.random() * 30);
      const createdAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);

      // User message
      messageData.push({
        userId: user.id,
        characterId: char.id,
        type: MessageType.TEXT,
        isFromUser: true,
        inputTokens: Math.floor(Math.random() * 100) + 20,
        createdAt,
      });

      // Bot response
      messageData.push({
        userId: user.id,
        characterId: char.id,
        type: char.hasVoice && Math.random() > 0.7 ? MessageType.VOICE : MessageType.TEXT,
        isFromUser: false,
        outputTokens: Math.floor(Math.random() * 300) + 50,
        aiCost: Math.random() * 0.001,
        ttsCost: char.hasVoice ? Math.random() * 0.0005 : null,
        responseTimeMs: Math.floor(Math.random() * 2000) + 500,
        createdAt: new Date(createdAt.getTime() + 2000),
      });
    }
  }

  await prisma.message.createMany({ data: messageData });
  console.log(`   Created ${messageData.length} messages`);

  // ============================================================================
  // BOT INSTANCES
  // ============================================================================
  console.log('🤖 Creating bot instances...');

  const botInstances = await Promise.all([
    prisma.botInstance.create({
      data: {
        characterId: luna.id,
        status: BotStatus.ONLINE,
        lastHeartbeat: new Date(),
        processId: 'proc_luna_001',
        uptimeSeconds: 86400 * 7,
        activeUsers: 12,
        messagesPerMin: 2.5,
        avgResponseMs: 1200,
        startedAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
      },
    }),
    prisma.botInstance.create({
      data: {
        characterId: whiskers.id,
        status: BotStatus.ONLINE,
        lastHeartbeat: new Date(),
        processId: 'proc_whiskers_001',
        uptimeSeconds: 86400 * 5,
        activeUsers: 8,
        messagesPerMin: 1.8,
        avgResponseMs: 900,
        startedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      },
    }),
    prisma.botInstance.create({
      data: {
        characterId: drCode.id,
        status: BotStatus.ONLINE,
        lastHeartbeat: new Date(),
        processId: 'proc_drcode_001',
        uptimeSeconds: 86400 * 14,
        activeUsers: 25,
        messagesPerMin: 4.2,
        avgResponseMs: 1500,
        startedAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
      },
    }),
    prisma.botInstance.create({
      data: {
        characterId: sakura.id,
        status: BotStatus.ONLINE,
        lastHeartbeat: new Date(),
        processId: 'proc_sakura_001',
        uptimeSeconds: 86400 * 10,
        activeUsers: 18,
        messagesPerMin: 3.1,
        avgResponseMs: 1100,
        startedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      },
    }),
    prisma.botInstance.create({
      data: {
        characterId: raven.id,
        status: BotStatus.OFFLINE,
        lastHeartbeat: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours ago
        lastError: 'Connection timeout',
        lastErrorAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        totalRestarts: 3,
      },
    }),
  ]);

  console.log(`   Created ${botInstances.length} bot instances`);

  // ============================================================================
  // DAILY ANALYTICS
  // ============================================================================
  console.log('📊 Creating daily analytics...');

  const analyticsData = [];

  for (const char of [luna, whiskers, maya, drCode, sakura, raven, morgan, zara]) {
    for (let daysAgo = 0; daysAgo < 30; daysAgo++) {
      const date = new Date();
      date.setDate(date.getDate() - daysAgo);
      date.setHours(0, 0, 0, 0);

      analyticsData.push({
        characterId: char.id,
        date,
        messageCount: Math.floor(Math.random() * 200) + 50,
        uniqueUsers: Math.floor(Math.random() * 30) + 5,
        newUsers: Math.floor(Math.random() * 5),
        avgSessionMins: Math.random() * 15 + 3,
        revenue: Math.random() * 50,
        energySold: Math.floor(Math.random() * 100),
        tips: Math.random() * 10,
        aiCosts: Math.random() * 5,
        infraCosts: Math.random() * 1,
        newReviews: Math.random() > 0.8 ? 1 : 0,
        avgRatingToday: Math.random() > 0.7 ? 4 + Math.random() : null,
        favoritesAdded: Math.floor(Math.random() * 3),
        favoritesRemoved: Math.random() > 0.9 ? 1 : 0,
      });
    }
  }

  await prisma.characterAnalyticsDaily.createMany({ data: analyticsData });
  console.log(`   Created ${analyticsData.length} daily analytics records`);

  // ============================================================================
  // CREATOR EARNINGS
  // ============================================================================
  console.log('💰 Creating creator earnings...');

  const earningsData = [];
  const creators = [sarah, mike, yuki];
  const creatorCharacters = {
    [sarah.id]: [luna, whiskers, morgan],
    [mike.id]: [maya, drCode, zara],
    [yuki.id]: [sakura, raven],
  };

  for (const creator of creators) {
    const chars = creatorCharacters[creator.id] || [];
    for (const char of chars) {
      // Last 3 months of earnings
      for (let monthsAgo = 0; monthsAgo < 3; monthsAgo++) {
        const periodEnd = new Date();
        periodEnd.setMonth(periodEnd.getMonth() - monthsAgo);
        periodEnd.setDate(1);
        periodEnd.setHours(0, 0, 0, 0);

        const periodStart = new Date(periodEnd);
        periodStart.setMonth(periodStart.getMonth() - 1);

        const grossRevenue = Math.random() * 200 + 50;
        const aiCosts = grossRevenue * 0.15;
        const infraCosts = grossRevenue * 0.05;
        const netRevenue = grossRevenue - aiCosts - infraCosts;
        const creatorShare = netRevenue * 0.5;
        const platformShare = netRevenue * 0.5;

        earningsData.push({
          creatorId: creator.id,
          characterId: char.id,
          periodStart,
          periodEnd,
          grossRevenue,
          aiCosts,
          infraCosts,
          netRevenue,
          creatorShare,
          platformShare,
          messageCount: Math.floor(Math.random() * 5000) + 1000,
          uniqueUsers: Math.floor(Math.random() * 200) + 50,
          isPaidOut: monthsAgo > 0,
          paidOutAt: monthsAgo > 0 ? periodEnd : null,
        });
      }
    }
  }

  await prisma.creatorEarning.createMany({ data: earningsData });
  console.log(`   Created ${earningsData.length} creator earnings records`);

  // ============================================================================
  // SYSTEM CONFIG
  // ============================================================================
  console.log('⚙️ Creating system config...');

  await prisma.systemConfig.createMany({
    data: [
      {
        key: 'pricing.energy_packs',
        value: [
          { stars: 10, energy: 20, label: 'Starter' },
          { stars: 20, energy: 50, label: 'Popular', featured: true },
          { stars: 50, energy: 150, label: 'Power User' },
        ],
        description: 'Available energy pack pricing',
      },
      {
        key: 'pricing.plus_subscription',
        value: { stars: 75, durationDays: 30 },
        description: 'Plus subscription pricing',
      },
      {
        key: 'limits.free_daily_energy',
        value: 50,
        description: 'Daily free energy for non-Plus users',
      },
      {
        key: 'limits.plus_daily_energy',
        value: 300,
        description: 'Daily free energy for Plus users',
      },
      {
        key: 'revenue.creator_share',
        value: 0.5,
        description: 'Creator share of net revenue (after costs)',
      },
      {
        key: 'features.restricted_content_enabled',
        value: true,
        description: 'Whether 18+ content is enabled globally',
      },
    ],
  });

  console.log('   Created system config');

  // ============================================================================
  // DONE
  // ============================================================================
  console.log('\n✅ Seed completed successfully!');
  console.log(`
Summary:
  - Users: ${users.length}
  - Characters: ${characters.length}
  - Favorites: ${favorites.length}
  - Reviews: ${reviews.length}
  - Transactions: ${transactions.length}
  - Energy Balances: ${energyBalances.length}
  - Messages: ${messageData.length}
  - Bot Instances: ${botInstances.length}
  - Daily Analytics: ${analyticsData.length}
  - Creator Earnings: ${earningsData.length}
  `);
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
