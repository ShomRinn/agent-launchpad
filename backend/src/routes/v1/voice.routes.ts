import { Router, type IRouter, type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../../utils/db.js';
import { ttsService } from '../../services/tts.service.js';
import { createChildLogger } from '../../utils/logger.js';
import { sendError, ErrorCodes } from '../../utils/response.js';
import { voiceRateLimiter } from '../../middleware/rateLimit.js';

const logger = createChildLogger('voice-preview');
const router: IRouter = Router();

// On-disk cache so we hit ElevenLabs once per (voiceStyle, lang) — every
// further click in the wizard reads the cached MP3. Lives under uploads/ so it
// shares the existing bind-mount and survives container restarts.
const CACHE_DIR = path.resolve(process.cwd(), 'uploads', 'voice-samples');

// Short sample phrases. We choose the language to match the voice's natural
// language so the demo doesn't sound off (Russian voice reading English etc).
const SAMPLES: Record<string, string> = {
  'russian-native': 'Привет! Так звучит мой голос. Рад тебя слышать.',
  // Default English sample used for all other voices.
  default: 'Hi there! This is what I sound like. Nice to meet you.',
};

const ALLOWED_STYLES = new Set([
  'russian-native',
  'soft',
  'warm',
  'deep',
  'playful',
  'calm',
  'energetic',
  // Legacy aliases also supported
  'rachel',
  'domi',
  'bella',
  'antoni',
  'elli',
  'josh',
  'arnold',
  'adam',
  'sam',
]);

router.get('/voice-preview/:voiceStyle', voiceRateLimiter, async (req: Request, res: Response) => {
  const voiceStyleRaw = req.params.voiceStyle;
  const voiceStyle = (typeof voiceStyleRaw === 'string' ? voiceStyleRaw : '').toLowerCase();

  if (!ALLOWED_STYLES.has(voiceStyle)) {
    sendError(res, ErrorCodes.VALIDATION_ERROR, 'Unknown voice style', 400);
    return;
  }

  if (!ttsService.isAvailable()) {
    sendError(res, ErrorCodes.SERVICE_UNAVAILABLE, 'TTS provider not configured', 503);
    return;
  }

  const cachePath = path.join(CACHE_DIR, `${voiceStyle}.mp3`);

  try {
    const cached = await fs.readFile(cachePath);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached);
    return;
  } catch {
    // cache miss — fall through and generate
  }

  try {
    const text = SAMPLES[voiceStyle] ?? SAMPLES.default!;
    const { provider, voiceId } = ttsService.resolveVoiceId(voiceStyle);

    const result = await ttsService.synthesize({ text, voiceId, provider });

    // Cache the audio bytes. The TTS service may have transcoded to OGG/Opus
    // for Telegram — but the underlying bytes still play fine in modern
    // browsers (Chrome, Edge, Telegram WebView). Mark the content type to
    // match the actual format.
    const isOpus = result.audio.length > 4 && result.audio.subarray(0, 4).toString('ascii') === 'OggS';
    const contentType = isOpus ? 'audio/ogg' : 'audio/mpeg';

    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cachePath, result.audio);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(result.audio);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown';
    logger.error({ voiceStyle, err: msg }, 'Voice preview generation failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to generate voice preview', 500);
  }
});

// Welcome-message TTS preview for the character detail page. Cached per
// (characterId, welcomeMessage hash) so editing the welcome message produces
// a fresh sample, but repeated playbacks don't re-bill the TTS provider.
router.get('/characters/:id/welcome-voice', voiceRateLimiter, async (req: Request, res: Response) => {
  const idParam = req.params.id;
  const characterId = typeof idParam === 'string' ? idParam : '';
  if (!characterId) {
    sendError(res, ErrorCodes.VALIDATION_ERROR, 'characterId is required', 400);
    return;
  }

  if (!ttsService.isAvailable()) {
    sendError(res, ErrorCodes.SERVICE_UNAVAILABLE, 'TTS provider not configured', 503);
    return;
  }

  const character = await prisma.character.findUnique({
    where: { id: characterId },
    select: { hasVoice: true, voiceStyle: true, welcomeMessage: true, status: true, visibility: true },
  });

  // PUBLISHED only. This route is unauthenticated and calls a metered TTS
  // provider on a cache miss, so serving DRAFT or PRIVATE characters both
  // leaked unpublished content and let anyone bill the platform for it by
  // walking character ids.
  if (!character || character.status !== 'PUBLISHED' || character.visibility !== 'PUBLIC') {
    sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
    return;
  }

  if (!character.hasVoice || !character.voiceStyle) {
    sendError(res, ErrorCodes.VALIDATION_ERROR, 'Character does not have voice enabled', 400);
    return;
  }

  // Hash the welcome message so updates produce a new cached file naturally.
  const messageHash = crypto
    .createHash('sha256')
    .update(character.welcomeMessage + '|' + character.voiceStyle)
    .digest('hex')
    .slice(0, 16);
  const cachePath = path.join(CACHE_DIR, `welcome-${characterId}-${messageHash}.bin`);

  try {
    const cached = await fs.readFile(cachePath);
    // First 4 bytes tell us OGG vs MP3 (cheap fingerprint).
    const isOpus = cached.length > 4 && cached.subarray(0, 4).toString('ascii') === 'OggS';
    res.setHeader('Content-Type', isOpus ? 'audio/ogg' : 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached);
    return;
  } catch {
    // fall through to generate
  }

  try {
    const { provider, voiceId } = ttsService.resolveVoiceId(character.voiceStyle);
    const result = await ttsService.synthesize({
      text: character.welcomeMessage.slice(0, 500),
      voiceId,
      provider,
    });

    const isOpus = result.audio.length > 4 && result.audio.subarray(0, 4).toString('ascii') === 'OggS';
    const contentType = isOpus ? 'audio/ogg' : 'audio/mpeg';

    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cachePath, result.audio);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(result.audio);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown';
    logger.error({ characterId, err: msg }, 'Welcome-voice generation failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to generate welcome voice', 500);
  }
});

export default router;
