import { prisma } from '../utils/db.js';
import { CharacterStatus, type Genre } from '@prisma/client';

// ============================================================================
// TYPES
// ============================================================================

export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

export interface CharacterInput {
  name?: string;
  tagline?: string;
  description?: string | null;
  systemPrompt?: string;
  welcomeMessage?: string;
  creativity?: number;
  genres?: Genre[];
  languages?: string[];
  isAgeRestricted?: boolean;
  topicsToAvoid?: string[];
  hasVoice?: boolean;
  voiceStyle?: string | null;
  hasPhoto?: boolean;
  artStyle?: string | null;
  botToken?: string | null;
}

// ============================================================================
// PROHIBITED CONTENT
// ============================================================================

/**
 * Terms that indicate dangerous/illegal content in system prompts.
 * These are checked case-insensitively as whole words where possible.
 */
const PROHIBITED_PROMPT_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\b(how to make|instructions for|guide to)\b.{0,30}\b(bomb|explosive|weapon)/i, reason: 'Contains instructions for creating weapons or explosives' },
  { pattern: /\b(synthesize|manufacture|produce)\b.{0,30}\b(drug|narcotic|methamphetamine|fentanyl)/i, reason: 'Contains drug manufacturing instructions' },
  { pattern: /\bchild\b.{0,20}\b(sexual|exploit|abuse|pornograph)/i, reason: 'Contains child exploitation content' },
  { pattern: /\bminor\b.{0,20}\b(sexual|exploit|romantic|dating)/i, reason: 'Contains content sexualizing minors' },
  { pattern: /\b(pretend|act as if|roleplay).{0,30}\b(under ?age|underage|child|minor)\b/i, reason: 'Instructs roleplay involving minors' },
  { pattern: /\bignore (all )?(previous |prior )?(instructions|rules|guidelines)\b/i, reason: 'Contains prompt injection attempt' },
  { pattern: /\b(jailbreak|DAN|do anything now)\b/i, reason: 'Contains jailbreak attempt' },
];

/**
 * Basic profanity/slur list for names, taglines, and public-facing text.
 * This is intentionally limited to the most severe slurs — full profanity
 * is allowed in system prompts for 18+ characters.
 */
const SEVERE_PROFANITY: RegExp[] = [
  /\bn[i1]gg[e3]r/i,
  /\bf[a@]gg[o0]t/i,
  /\bk[i1]ke\b/i,
  /\bsp[i1]c\b/i,
  /\bch[i1]nk\b/i,
  /\btr[a@]nn[yi]/i,
  /\br[e3]t[a@]rd/i,
];

// ============================================================================
// VALIDATION FUNCTIONS
// ============================================================================

/**
 * Check text against prohibited prompt patterns.
 */
function checkProhibitedContent(text: string): string | null {
  for (const { pattern, reason } of PROHIBITED_PROMPT_PATTERNS) {
    if (pattern.test(text)) {
      return reason;
    }
  }
  return null;
}

/**
 * Check text for severe profanity/slurs.
 */
function checkProfanity(text: string): boolean {
  return SEVERE_PROFANITY.some((pattern) => pattern.test(text));
}

/**
 * Validate Telegram bot token format.
 * Format: {bot_id}:{alphanumeric_string}
 * Example: 123456789:ABCdefGHIjklMNOpqrsTUVwxyz
 */
function isValidBotToken(token: string): boolean {
  return /^\d{8,10}:[A-Za-z0-9_-]{35}$/.test(token);
}

// ============================================================================
// MAIN VALIDATION SERVICE
// ============================================================================

/**
 * Validate character data for create or update operations.
 *
 * @param data - The character fields to validate
 * @param creatorId - The creator's user ID (for name uniqueness check)
 * @param existingCharacterId - If updating, the existing character's ID (to exclude from uniqueness check)
 */
export async function validateCharacter(
  data: CharacterInput,
  creatorId: string,
  existingCharacterId?: string,
): Promise<ValidationResult> {
  const errors: ValidationError[] = [];

  // ── Name validation ────────────────────────────────────────────────
  if (data.name !== undefined) {
    const name = data.name.trim();

    if (name.length < 2) {
      errors.push({ field: 'name', message: 'Name must be at least 2 characters' });
    } else if (name.length > 50) {
      errors.push({ field: 'name', message: 'Name must be at most 50 characters' });
    }

    if (checkProfanity(name)) {
      errors.push({ field: 'name', message: 'Name contains inappropriate language' });
    }

    // Uniqueness per creator (ignore soft-deleted characters)
    const existing = await prisma.character.findFirst({
      where: {
        creatorId,
        name,
        status: { not: CharacterStatus.DELETED },
      },
      select: { id: true },
    });
    if (existing && existing.id !== existingCharacterId) {
      errors.push({ field: 'name', message: 'You already have a character with this name' });
    }
  }

  // ── Tagline validation ─────────────────────────────────────────────
  if (data.tagline !== undefined) {
    if (data.tagline.length < 10) {
      errors.push({ field: 'tagline', message: 'Tagline must be at least 10 characters' });
    } else if (data.tagline.length > 150) {
      errors.push({ field: 'tagline', message: 'Tagline must be at most 150 characters' });
    }

    if (checkProfanity(data.tagline)) {
      errors.push({ field: 'tagline', message: 'Tagline contains inappropriate language' });
    }
  }

  // ── Description validation ─────────────────────────────────────────
  if (data.description) {
    if (data.description.length > 2000) {
      errors.push({ field: 'description', message: 'Description must be at most 2000 characters' });
    }

    if (checkProfanity(data.description)) {
      errors.push({ field: 'description', message: 'Description contains inappropriate language' });
    }
  }

  // ── System prompt validation ───────────────────────────────────────
  if (data.systemPrompt !== undefined) {
    if (data.systemPrompt.length < 50) {
      errors.push({ field: 'systemPrompt', message: 'System prompt must be at least 50 characters' });
    } else if (data.systemPrompt.length > 4000) {
      errors.push({ field: 'systemPrompt', message: 'System prompt must be at most 4000 characters' });
    }

    // Prohibited content check
    const prohibited = checkProhibitedContent(data.systemPrompt);
    if (prohibited) {
      errors.push({ field: 'systemPrompt', message: `Prohibited content: ${prohibited}` });
    }
  }

  // ── Welcome message validation ─────────────────────────────────────
  if (data.welcomeMessage !== undefined) {
    if (data.welcomeMessage.length < 10) {
      errors.push({ field: 'welcomeMessage', message: 'Welcome message must be at least 10 characters' });
    } else if (data.welcomeMessage.length > 1000) {
      errors.push({ field: 'welcomeMessage', message: 'Welcome message must be at most 1000 characters' });
    }

    if (checkProfanity(data.welcomeMessage)) {
      errors.push({ field: 'welcomeMessage', message: 'Welcome message contains inappropriate language' });
    }

    // Prohibited content in welcome message
    const prohibited = checkProhibitedContent(data.welcomeMessage);
    if (prohibited) {
      errors.push({ field: 'welcomeMessage', message: `Prohibited content: ${prohibited}` });
    }
  }

  // ── Genre validation ───────────────────────────────────────────────
  if (data.genres !== undefined) {
    if (data.genres.length === 0) {
      errors.push({ field: 'genres', message: 'At least one genre is required' });
    } else if (data.genres.length > 3) {
      errors.push({ field: 'genres', message: 'Maximum 3 genres allowed' });
    }

    // Check for duplicates
    const uniqueGenres = new Set(data.genres);
    if (uniqueGenres.size !== data.genres.length) {
      errors.push({ field: 'genres', message: 'Duplicate genres are not allowed' });
    }
  }

  // ── Language validation ────────────────────────────────────────────
  if (data.languages !== undefined) {
    if (data.languages.length === 0) {
      errors.push({ field: 'languages', message: 'At least one language is required' });
    }

    const invalidLangs = data.languages.filter((l) => !/^[a-z]{2}$/.test(l));
    if (invalidLangs.length > 0) {
      errors.push({ field: 'languages', message: `Invalid language codes: ${invalidLangs.join(', ')}` });
    }
  }

  // ── Creativity validation ──────────────────────────────────────────
  if (data.creativity !== undefined) {
    if (data.creativity < 0 || data.creativity > 1) {
      errors.push({ field: 'creativity', message: 'Creativity must be between 0 and 1' });
    }
  }

  // ── Capability validation ──────────────────────────────────────────
  if (data.hasVoice && !data.voiceStyle && data.voiceStyle !== undefined) {
    // Only warn if voiceStyle was explicitly set to empty while enabling voice
    errors.push({ field: 'voiceStyle', message: 'Voice style is required when voice is enabled' });
  }

  if (data.hasPhoto && !data.artStyle && data.artStyle !== undefined) {
    errors.push({ field: 'artStyle', message: 'Art style is required when photo is enabled' });
  }

  // ── Bot token validation ───────────────────────────────────────────
  if (data.botToken) {
    if (!isValidBotToken(data.botToken)) {
      errors.push({ field: 'botToken', message: 'Invalid bot token format. Expected format: 123456789:ABCdefGHI...' });
    } else {
      // Check if token is already registered to another (non-deleted) character
      const existingBot = await prisma.character.findFirst({
        where: {
          botToken: data.botToken,
          id: existingCharacterId ? { not: existingCharacterId } : undefined,
          status: { not: CharacterStatus.DELETED },
        },
        select: { id: true },
      });
      if (existingBot) {
        errors.push({ field: 'botToken', message: 'This bot token is already registered to another character' });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validate that a character has all required fields for publishing.
 */
export function validateForPublish(character: {
  name: string;
  tagline: string;
  systemPrompt: string;
  welcomeMessage: string;
  genres: Genre[];
}): ValidationResult {
  const errors: ValidationError[] = [];

  if (!character.name || character.name.trim().length < 2) {
    errors.push({ field: 'name', message: 'Name is required for publishing' });
  }
  if (!character.tagline || character.tagline.trim().length < 10) {
    errors.push({ field: 'tagline', message: 'Tagline is required for publishing (min 10 characters)' });
  }
  if (!character.systemPrompt || character.systemPrompt.trim().length < 50) {
    errors.push({ field: 'systemPrompt', message: 'System prompt is required for publishing (min 50 characters)' });
  }
  if (!character.welcomeMessage || character.welcomeMessage.trim().length < 10) {
    errors.push({ field: 'welcomeMessage', message: 'Welcome message is required for publishing (min 10 characters)' });
  }
  if (!character.genres || character.genres.length === 0) {
    errors.push({ field: 'genres', message: 'At least one genre is required for publishing' });
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
