import { spawn } from 'child_process';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';

const logger = createChildLogger('tts-service');

// ============================================================================
// AUDIO TRANSCODING
// ============================================================================

/**
 * Transcode an MP3 buffer into OGG/Opus suitable for Telegram's sendVoice.
 * Telegram renders sendVoice payloads as a voice note (waveform + duration)
 * only when the file is OGG Opus; MP3 falls back to a plain audio attachment
 * with no waveform. ElevenLabs doesn't output Opus natively, so we pipe its
 * MP3 through the system ffmpeg (installed via the Dockerfile).
 */
async function mp3ToOpus(mp3: Buffer): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-f', 'mp3',
        '-i', 'pipe:0',
        '-c:a', 'libopus',
        '-b:a', '48k',
        '-ar', '48000',
        '-ac', '1',
        '-application', 'voip',
        '-f', 'ogg',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const chunks: Buffer[] = [];
    let stderr = '';

    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(0, 400)}`));
      }
    });

    proc.stdin.end(mp3);
  });
}

// ============================================================================
// TYPES
// ============================================================================

export type TTSProvider = 'elevenlabs' | 'openai';

export interface TTSRequest {
  text: string;
  voiceId: string;
  provider?: TTSProvider;
}

export interface TTSResult {
  audio: Buffer;
  durationMs: number;
  characterCount: number;
  provider: TTSProvider;
  cost: number;
}

/** Maps voice style names to ElevenLabs voice IDs */
const ELEVENLABS_VOICE_MAP: Record<string, string> = {
  // Legacy named voices kept for backwards compat
  rachel: '21m00Tcm4TlvDq8ikWAM',
  domi: 'AZnzlk1XvdvUeBnXmlld',
  bella: 'EXAVITQu4vr4xnSDxMaL',
  antoni: 'ErXwobaYiN019PkySvjV',
  elli: 'MF3mGyEYCl7XYWbV9V6O',
  josh: 'TxGEqnHWrfWFTfGW9XjX',
  arnold: 'VR6AewLTigWG4xSOukaG',
  adam: 'pNInz6obpgDQGcFmaJgB',
  sam: 'yoZ06aMxZJJ28mfd3POQ',
  // Russian-native voice from user's ElevenLabs library
  'russian-native': '3JpKWP6cNSazGldUvmsF',
  // Style aliases used by the character creation wizard. Mapped to the closest
  // matching default ElevenLabs voice so the dropdown actually does something.
  soft: 'EXAVITQu4vr4xnSDxMaL',       // Bella — gentle female
  warm: '21m00Tcm4TlvDq8ikWAM',       // Rachel — warm female
  deep: 'pNInz6obpgDQGcFmaJgB',       // Adam — deep male
  playful: 'AZnzlk1XvdvUeBnXmlld',    // Domi — energetic female
  calm: 'MF3mGyEYCl7XYWbV9V6O',       // Elli — calm female
  energetic: 'TxGEqnHWrfWFTfGW9XjX',  // Josh — energetic male
};

/** Maps voice style names to OpenAI TTS voices */
const OPENAI_VOICE_MAP: Record<string, string> = {
  alloy: 'alloy',
  echo: 'echo',
  fable: 'fable',
  onyx: 'onyx',
  nova: 'nova',
  shimmer: 'shimmer',
};

// ============================================================================
// SERVICE
// ============================================================================

class TTSService {
  /**
   * Generate voice audio from text.
   * Tries configured providers in order: ElevenLabs → OpenAI TTS.
   */
  async synthesize(request: TTSRequest): Promise<TTSResult> {
    const provider = request.provider || this.getDefaultProvider();

    if (!provider) {
      throw new TTSError('No TTS provider configured (set ELEVENLABS_API_KEY or OPENAI_API_KEY)');
    }

    switch (provider) {
      case 'elevenlabs':
        return this.synthesizeElevenLabs(request);
      case 'openai':
        return this.synthesizeOpenAI(request);
      default:
        throw new TTSError(`Unknown TTS provider: ${provider}`);
    }
  }

  /**
   * Check if any TTS provider is available.
   */
  isAvailable(): boolean {
    return !!env.ELEVENLABS_API_KEY || !!env.OPENAI_API_KEY;
  }

  /**
   * Resolve a voice style string to a provider voice ID.
   * voiceStyle can be:
   *   - A direct ElevenLabs voice ID (long alphanumeric string)
   *   - A friendly name like "rachel", "adam", "nova"
   *   - A prefixed name like "elevenlabs:rachel" or "openai:nova"
   */
  resolveVoiceId(voiceStyle: string): { provider: TTSProvider; voiceId: string } {
    // Check for provider prefix
    if (voiceStyle.includes(':')) {
      const [prefix, id] = voiceStyle.split(':', 2);
      if (prefix === 'elevenlabs') {
        return {
          provider: 'elevenlabs',
          voiceId: ELEVENLABS_VOICE_MAP[id!] || id!,
        };
      }
      if (prefix === 'openai') {
        return {
          provider: 'openai',
          voiceId: OPENAI_VOICE_MAP[id!] || id!,
        };
      }
    }

    // Check ElevenLabs voice map
    const elVoice = ELEVENLABS_VOICE_MAP[voiceStyle.toLowerCase()];
    if (elVoice && env.ELEVENLABS_API_KEY) {
      return { provider: 'elevenlabs', voiceId: elVoice };
    }

    // Check OpenAI voice map
    const oaiVoice = OPENAI_VOICE_MAP[voiceStyle.toLowerCase()];
    if (oaiVoice && env.OPENAI_API_KEY) {
      return { provider: 'openai', voiceId: oaiVoice };
    }

    // Assume it's a direct ElevenLabs voice ID if it looks like one
    if (voiceStyle.length > 10 && /^[A-Za-z0-9]+$/.test(voiceStyle)) {
      return { provider: 'elevenlabs', voiceId: voiceStyle };
    }

    // Fallback: use default provider with the string as-is
    const defaultProvider = this.getDefaultProvider() || 'elevenlabs';
    return { provider: defaultProvider, voiceId: voiceStyle };
  }

  /**
   * Estimate cost for TTS generation.
   */
  estimateCost(characterCount: number): number {
    return characterCount * env.COST_PER_TTS_CHARACTER;
  }

  // ==========================================================================
  // ELEVENLABS
  // ==========================================================================

  private async synthesizeElevenLabs(request: TTSRequest): Promise<TTSResult> {
    if (!env.ELEVENLABS_API_KEY) {
      throw new TTSError('ElevenLabs API key not configured');
    }

    const startTime = Date.now();
    const voiceId = request.voiceId;

    // Truncate text to ElevenLabs limit (5000 chars)
    const text = request.text.slice(0, 5000);

    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': env.ELEVENLABS_API_KEY,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
            style: 0.0,
            use_speaker_boost: true,
          },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown');
      logger.error(
        { status: res.status, voiceId, error: errorText.slice(0, 300) },
        'ElevenLabs TTS failed',
      );
      throw new TTSError(`ElevenLabs API returned ${res.status}: ${errorText.slice(0, 200)}`);
    }

    const mp3: Buffer = Buffer.from(await res.arrayBuffer());

    // Transcode to OGG/Opus — Telegram's sendVoice only renders a real voice
    // note (with waveform + scrubber) when the payload is OGG Opus. Fall back
    // to the raw MP3 if ffmpeg blows up so the user still gets *something*.
    let audio: Buffer = mp3;
    try {
      audio = await mp3ToOpus(mp3);
    } catch (err) {
      logger.error(
        { err: (err as Error).message, mp3Bytes: mp3.length },
        'mp3→opus transcode failed; sending raw MP3',
      );
    }

    const durationMs = Date.now() - startTime;
    const characterCount = text.length;

    logger.debug(
      {
        voiceId,
        characterCount,
        mp3Bytes: mp3.length,
        oggBytes: audio.length,
        transcoded: audio !== mp3,
        durationMs,
      },
      'ElevenLabs TTS completed',
    );

    return {
      audio,
      durationMs,
      characterCount,
      provider: 'elevenlabs',
      cost: this.estimateCost(characterCount),
    };
  }

  // ==========================================================================
  // OPENAI TTS
  // ==========================================================================

  private async synthesizeOpenAI(request: TTSRequest): Promise<TTSResult> {
    if (!env.OPENAI_API_KEY) {
      throw new TTSError('OpenAI API key not configured');
    }

    const startTime = Date.now();

    // Truncate to OpenAI TTS limit (4096 chars)
    const text = request.text.slice(0, 4096);

    // OpenAI voices: alloy, echo, fable, onyx, nova, shimmer
    const voice = OPENAI_VOICE_MAP[request.voiceId] || request.voiceId || 'alloy';

    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: text,
        voice,
        response_format: 'opus', // OGG/Opus — native Telegram voice format
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown');
      logger.error(
        { status: res.status, voice, error: errorText.slice(0, 300) },
        'OpenAI TTS failed',
      );
      throw new TTSError(`OpenAI TTS returned ${res.status}: ${errorText.slice(0, 200)}`);
    }

    const audioBuffer = Buffer.from(await res.arrayBuffer());
    const durationMs = Date.now() - startTime;
    const characterCount = text.length;

    logger.debug(
      { voice, characterCount, audioBytes: audioBuffer.length, durationMs },
      'OpenAI TTS completed',
    );

    return {
      audio: audioBuffer,
      durationMs,
      characterCount,
      provider: 'openai',
      cost: this.estimateCost(characterCount),
    };
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  private getDefaultProvider(): TTSProvider | null {
    if (env.ELEVENLABS_API_KEY) return 'elevenlabs';
    if (env.OPENAI_API_KEY) return 'openai';
    return null;
  }
}

export class TTSError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TTSError';
  }
}

export const ttsService = new TTSService();
