import sharp from 'sharp';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { checkImagePrompt, logRefusal } from './content-safety.js';

const logger = createChildLogger('imagegen-service');

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';

// Replicate timing notes: Lightning checkpoints @ 6-8 steps land in 15-30s
// warm / ~1min cold. Full SDXL checkpoints (AnimagineXL, Dreamshaper, etc.)
// at 25 steps land in 40-60s warm / ~2-3min cold. Budget for the worst case.
const PREDICTION_TIMEOUT_MS = 240_000;
const PREDICTION_POLL_INTERVAL_MS = 2_000;

// Cached `latest_version.id` per model, refreshed every 6h. Replicate's
// model-name prediction endpoint (/v1/models/{m}/predictions) only works for a
// narrow set of first-party models; for everything else we have to POST to
// /v1/predictions with an explicit `version` hash, which we look up here.
const VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

// ============================================================================
// TYPES
// ============================================================================

export interface ImageGenRequest {
  characterId: string;
  scenePrompt: string;
  /** Optional reference image URL — used to anchor the character's identity. */
  referenceImageUrl?: string | null;
  /** When true, route to the permissive model for 18+ characters. */
  isAgeRestricted?: boolean;
  /** Creator-selected art style — appended to the prompt as keyword block. */
  artStyle?: string | null;
}

// Keep keys in sync with the wizard's ART_STYLES list in app/create/page.tsx.
// The frontend uses lowercased ids ("anime", "realistic", etc.); we normalize
// anything else by lowercasing/trimming and falling back to no style suffix.
//
// Keywords are deliberately SHORT (2-3 hints, not 5-6) so the style nudges
// the output without overpowering the avatar reference.
const STYLE_PROMPT_SUFFIX: Record<string, string> = {
  anime: 'anime art style',
  realistic: 'photorealistic, cinematic lighting',
  cartoon: 'cartoon illustration, stylized',
  fantasy: 'fantasy art, painterly',
};

// Base "AI slop" negative — what we always want to push away (bad anatomy,
// watermarks, etc). Style-specific anti-tokens are layered on top *only* when
// the artStyle doesn't conflict with them. Without this gating, asking for an
// anime portrait while telling the model "no anime, no cartoon, no illustration"
// in the negative prompt made the negatives win and the output stayed photo-
// realistic regardless of the artStyle the creator picked.
const BASE_NEGATIVE =
  'blurry, low quality, deformed, watermark, text, signature, extra limbs, ' +
  'extra fingers, missing fingers, bad anatomy, gross proportions, mutated, ' +
  'disfigured, low detail, soft focus, blurry background, jpeg artifacts, ' +
  'compression artifacts, ' +
  // Force solo portraits — the user IS the implied partner; never include
  // a second person in the frame even if the character description leans
  // romantic/possessive ("arm around a woman's waist" etc).
  '2girls, 2boys, multiple people, multiple subjects, group, crowd, couple, ' +
  'two people, three people, woman in background, man in background, ' +
  'holding hands with, embracing someone, kissing someone, partner in frame';

// Tags we add to the negative prompt to push the model *toward* a given
// artStyle. For `realistic` we push hard against illustrated styles AND
// plasticky AI-portrait tells. For other styles we keep the negative lean.
const STYLE_NEGATIVE_SUFFIX: Record<string, string> = {
  realistic: 'plastic skin, doll-like, waxy skin, cgi, 3d render, cartoon, illustration, painting, drawing, sketch, anime, oversaturated',
  anime: 'photorealistic, photograph, 3d render',
  cartoon: 'photorealistic, photograph, anime',
  fantasy: 'photorealistic, photograph',
};

function styleSuffix(artStyle?: string | null): string {
  if (!artStyle) return '';
  return STYLE_PROMPT_SUFFIX[artStyle.toLowerCase().trim()] ?? '';
}

function styleAwareNegative(artStyle?: string | null): string {
  // No artStyle → default to the realistic-leaning negative (mirrors the old
  // hardcoded value, which assumed all photos should be realistic).
  const key = artStyle ? artStyle.toLowerCase().trim() : 'realistic';
  const extra = STYLE_NEGATIVE_SUFFIX[key] ?? STYLE_NEGATIVE_SUFFIX.realistic;
  return `${BASE_NEGATIVE}, ${extra}`;
}

// Per-artStyle InstantID base-model selection. The `sdxl_weights` parameter
// picks the SDXL checkpoint that InstantID runs on top of — and that base
// model is what dominates the output aesthetic. A realism fine-tune
// (RealVisXL) will produce realistic faces regardless of what the prompt
// says, and an anime fine-tune (AnimagineXL) will produce anime faces. The
// `steps` and `guidance` knobs come along because Lightning-distilled
// checkpoints require very specific values (CFG ~1.5, 4-8 steps) while
// non-distilled ones need full guidance (~5-7) and 20-30 steps.
//
// Lightning model + 8 steps (instead of 6) gives a small but real quality
// bump for the realistic path. Anime/cartoon use AnimagineXL 3.0 + full
// 25 steps because we don't have a Lightning anime variant available.
interface InstantIdWeightsConfig {
  weights: string;
  steps: number;
  guidance: number;
}
const INSTANTID_WEIGHTS_BY_STYLE: Record<string, InstantIdWeightsConfig> = {
  realistic: { weights: 'RealVisXL_V4.0_Lightning', steps: 8, guidance: 1.5 },
  anime: { weights: 'animagine-xl-30', steps: 25, guidance: 5 },
  cartoon: { weights: 'animagine-xl-30', steps: 25, guidance: 5 },
  fantasy: { weights: 'dreamshaper-xl', steps: 25, guidance: 5 },
};

function instantIdWeightsConfig(artStyle?: string | null): InstantIdWeightsConfig {
  const key = artStyle ? artStyle.toLowerCase().trim() : 'realistic';
  return INSTANTID_WEIGHTS_BY_STYLE[key] ?? INSTANTID_WEIGHTS_BY_STYLE.realistic!;
}

export interface ImageGenResult {
  /** URL where the saved image lives (S3 or local /uploads). */
  /**
   * The generated image itself. It used to be uploaded to our own storage and
   * handed to Telegram as a URL; nothing generated is stored now, so there is
   * nothing of ours to take down and nothing served under a year-long
   * immutable cache header.
   */
  image: Buffer;
  contentType: string;
  /** Estimated cost in USD. */
  costUsd: number;
  /** Replicate model identifier actually used. */
  model: string;
  latencyMs: number;
}

export class ImageGenError extends Error {
  constructor(message: string, public readonly retryable = false) {
    super(message);
    this.name = 'ImageGenError';
  }
}

interface ReplicatePrediction {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: string | string[] | null;
  error?: string | null;
  metrics?: { predict_time?: number };
  urls?: { get?: string; cancel?: string };
}

// ============================================================================
// SERVICE
// ============================================================================

class ImageGenService {
  private versionCache = new Map<string, { version: string; fetchedAt: number }>();

  isAvailable(): boolean {
    return !!env.REPLICATE_API_TOKEN;
  }

  /**
   * Resolve a model's latest version hash. Cached for 6h so we don't pay an
   * extra GET on every prediction. Community/non-official models only work
   * with the version-hash prediction endpoint, so this is required to support
   * permissive models like `asiryan/realistic-vision-v6.0-b1`.
   */
  private async getLatestVersion(model: string): Promise<string> {
    const cached = this.versionCache.get(model);
    if (cached && Date.now() - cached.fetchedAt < VERSION_CACHE_TTL_MS) {
      return cached.version;
    }

    const res = await fetch(`${REPLICATE_API_BASE}/models/${model}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error');
      throw new ImageGenError(
        `Replicate model lookup failed (${res.status}) for ${model}: ${errorText.slice(0, 200)}`,
        res.status >= 500,
      );
    }
    const json = (await res.json()) as { latest_version?: { id?: string } };
    const version = json.latest_version?.id;
    if (!version) {
      throw new ImageGenError(`Replicate model ${model} has no latest_version`);
    }
    this.versionCache.set(model, { version, fetchedAt: Date.now() });
    logger.debug({ model, version: version.slice(0, 12) }, 'Resolved Replicate model version');
    return version;
  }

  async generate(request: ImageGenRequest): Promise<ImageGenResult> {
    if (!this.isAvailable()) {
      throw new ImageGenError('Replicate is not configured (set REPLICATE_API_TOKEN)');
    }

    // Last line of defence before a prompt reaches an image model. The scene
    // prompt is LLM-synthesised from user text by a deliberately uncensored
    // model, so this is checked here rather than trusting anything upstream.
    const verdict = checkImagePrompt(request.scenePrompt);
    if (!verdict.allowed) {
      logRefusal({ characterId: request.characterId, isAgeRestricted: request.isAgeRestricted }, verdict);
      // Not retryable — a retry would re-submit the same refused prompt.
      throw new ImageGenError('Prompt refused by content policy', false);
    }

    const startTime = Date.now();
    const model = request.isAgeRestricted ? env.IMAGE_GEN_MODEL_RESTRICTED : env.IMAGE_GEN_MODEL;
    const modelInput = this.buildModelInput(model, request);

    const prediction = await this.createPrediction(model, modelInput);
    const final = await this.waitForPrediction(prediction);

    if (final.status !== 'succeeded' || !final.output) {
      throw new ImageGenError(
        `Replicate prediction failed: ${final.error ?? final.status}`,
        final.status === 'failed',
      );
    }

    const replicateUrl = Array.isArray(final.output) ? final.output[0] : final.output;
    if (!replicateUrl) {
      throw new ImageGenError('Replicate returned empty output');
    }

    // Downloaded, not stored. Replicate URLs expire, which used to be the
    // reason for re-uploading to our own bucket; the bytes now go straight to
    // Telegram, which becomes the only copy.
    const res = await fetch(replicateUrl);
    if (!res.ok) {
      throw new ImageGenError(`Could not fetch the generated image: ${res.status}`);
    }
    const raw = Buffer.from(await res.arrayBuffer());

    // Transcoded to JPEG because that is what sendPhoto handles without
    // ambiguity; Replicate returns WebP.
    const image = await sharp(raw).jpeg({ quality: 90 }).toBuffer();

    const latencyMs = Date.now() - startTime;
    logger.info(
      {
        characterId: request.characterId,
        model,
        latencyMs,
        predictTime: final.metrics?.predict_time,
      },
      'Image generated',
    );

    return {
      image,
      contentType: 'image/jpeg',
      costUsd: env.COST_PER_IMAGE_GENERATION,
      model,
      latencyMs,
    };
  }

  // ==========================================================================
  // INTERNALS
  // ==========================================================================

  /**
   * Build the Replicate input payload for a given model.
   * Different models expect different field names; this normalizes the call.
   */
  /**
   * Replicate fetches reference images from public URLs, so a relative path
   * like "/uploads/avatars/..." is unreachable. Promote it to an absolute URL
   * using the tunnel/CDN base — Next.js rewrites /uploads/* to the API.
   */
  private absoluteUrl(url: string | null | undefined): string | undefined {
    if (!url) return undefined;
    if (/^https?:\/\//i.test(url)) return url;
    const base = (env.CDN_URL || env.TELEGRAM_MINI_APP_URL || '').replace(/\/$/, '');
    if (!base) return undefined;
    return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
  }

  private buildModelInput(
    model: string,
    request: ImageGenRequest,
  ): Record<string, unknown> {
    const scene = request.scenePrompt.trim();
    const styleBlock = styleSuffix(request.artStyle);
    const prompt = styleBlock ? `${scene}, ${styleBlock}` : scene;
    const ref = this.absoluteUrl(request.referenceImageUrl);

    // Flux Redux: image-conditioned generation, expects `redux_image`
    if (model.includes('flux-redux')) {
      return {
        redux_image: ref,
        prompt,
        num_outputs: 1,
        aspect_ratio: '3:4',
        output_format: 'webp',
        output_quality: 85,
      };
    }

    // Flux base / Schnell: text-only
    if (model.includes('flux-schnell') || model.includes('flux-dev')) {
      return {
        prompt,
        num_outputs: 1,
        aspect_ratio: '3:4',
        output_format: 'webp',
        output_quality: 85,
      };
    }

    // InstantID: face-conditioned SDXL. `image` is the face reference; identity
    // is preserved via IP-Adapter across whatever scene we describe in the prompt.
    // Pose controlnet is OFF on purpose — when ON it locks the output body to
    // mirror the reference avatar's pose (usually a clothed head-and-shoulders
    // portrait), which overrides body details in the prompt ("six pack abs",
    // "in the rain", "lying down" etc.). Safety checker is off because the
    // platform itself is the 18+ content gate.
    if (model.includes('instant-id')) {
      // Per-artStyle base model + CFG + steps. The base SDXL checkpoint is
      // the dominant factor for output aesthetic — a realism model will
      // produce realistic faces regardless of any "anime style" text in the
      // prompt. See INSTANTID_WEIGHTS_BY_STYLE above.
      const wcfg = instantIdWeightsConfig(request.artStyle);
      return {
        image: ref,
        prompt,
        // Negative prompt is artStyle-aware. For `realistic` (default) we push
        // hard against illustrated styles AND plasticky AI tells. For `anime`/
        // `cartoon` we push against photorealism instead.
        negative_prompt: styleAwareNegative(request.artStyle),
        num_outputs: 1,
        sdxl_weights: wcfg.weights,
        guidance_scale: wcfg.guidance,
        num_inference_steps: wcfg.steps,
        // 0.85 locks the face/identity hard to the avatar — earlier 0.7 was
        // too soft and let the text prompt outvote the reference on identity-
        // defining attributes (gender, hair color, etc.) when artStyle keywords
        // pushed in a different direction. With a shorter artStyle suffix
        // (see STYLE_PROMPT_SUFFIX above) and this higher scale, the avatar
        // dominates identity while the style still applies as a modifier.
        ip_adapter_scale: 0.85,
        // Pose / canny / depth controlnets all OFF so prompt details (clothing,
        // pose, scene) aren't overridden by the avatar's reference geometry.
        enable_pose_controlnet: false,
        enable_canny_controlnet: false,
        enable_depth_controlnet: false,
        enhance_nonface_region: true,
        // Opt-in, not unconditional. This is the branch 18+ characters route
        // to, so it was the one place with no provider-side check at all.
        disable_safety_checker: env.DISABLE_IMAGE_SAFETY_CHECKER,
        output_format: 'webp',
        output_quality: 95,
      };
    }

    // PhotoMaker / IP-Adapter / Realistic Vision: accept `input_image` for face.
    return {
      prompt,
      input_image: ref,
      negative_prompt: 'blurry, low quality, deformed, watermark',
      num_inference_steps: 30,
      guidance_scale: 7.5,
      width: 768,
      height: 1024,
    };
  }

  private async createPrediction(
    model: string,
    input: Record<string, unknown>,
  ): Promise<ReplicatePrediction> {
    // POST /v1/predictions with `version: <hash>`. Works for every Replicate
    // model — first-party AND community ones. The older /v1/models/.../predictions
    // route only supports a subset of first-party models and 404s otherwise.
    const version = await this.getLatestVersion(model);
    const url = `${REPLICATE_API_BASE}/predictions`;

    const inputForLog = { ...input };
    if (typeof inputForLog.prompt === 'string' && inputForLog.prompt.length > 120) {
      inputForLog.prompt = inputForLog.prompt.slice(0, 120) + '…';
    }
    logger.debug(
      { url, model, version: version.slice(0, 12), input: inputForLog },
      'Replicate createPrediction',
    );

    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ version, input }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error');
      throw new ImageGenError(
        `Replicate create failed (${res.status}) for ${model}@${version.slice(0, 12)}: ${errorText.slice(0, 300)}`,
        res.status >= 500,
      );
    }

    return (await res.json()) as ReplicatePrediction;
  }

  private async waitForPrediction(prediction: ReplicatePrediction): Promise<ReplicatePrediction> {
    const deadline = Date.now() + PREDICTION_TIMEOUT_MS;
    const getUrl = prediction.urls?.get ?? `${REPLICATE_API_BASE}/predictions/${prediction.id}`;

    let current = prediction;
    while (current.status === 'starting' || current.status === 'processing') {
      if (Date.now() > deadline) {
        throw new ImageGenError(`Replicate prediction ${prediction.id} timed out`, true);
      }

      await new Promise((r) => setTimeout(r, PREDICTION_POLL_INTERVAL_MS));

      const res = await fetch(getUrl, {
        method: 'GET',
        headers: this.headers(),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        throw new ImageGenError(
          `Replicate poll failed (${res.status})`,
          res.status >= 500,
        );
      }

      current = (await res.json()) as ReplicatePrediction;
    }

    return current;
  }

  /**
   * Download the generated image from Replicate and re-upload to our storage,
   * so the URL we hand to Telegram outlives the Replicate prediction TTL.
   */


  private headers(): Record<string, string> {
    return {
      'Authorization': `Bearer ${env.REPLICATE_API_TOKEN}`,
      'Content-Type': 'application/json',
    };
  }
}

export const imageGenService = new ImageGenService();
