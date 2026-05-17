import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { uploadFile, generateKey } from '../utils/storage.js';

const logger = createChildLogger('imagegen-service');

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';

// Replicate may take 10-30s for a Flux generation. SDXL models (Realistic
// Vision, Proteus, etc.) routinely add 30-60s of cold-start before the actual
// inference, so we budget enough headroom for the worst case.
const PREDICTION_TIMEOUT_MS = 180_000;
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
  /** When true, route to the NSFW-permissive model. */
  isAdult?: boolean;
}

export interface ImageGenResult {
  /** URL where the saved image lives (S3 or local /uploads). */
  imageUrl: string;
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
   * NSFW models like `asiryan/realistic-vision-v6.0-b1`.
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

    const startTime = Date.now();
    const model = request.isAdult ? env.IMAGE_GEN_MODEL_NSFW : env.IMAGE_GEN_MODEL;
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

    // Re-upload to our storage so the URL is durable (Replicate URLs expire).
    const imageUrl = await this.persistImage(request.characterId, replicateUrl);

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
      imageUrl,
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
    const prompt = request.scenePrompt.trim();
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
    // platform itself is the adult-content gate.
    if (model.includes('instant-id')) {
      return {
        image: ref,
        prompt,
        // Beefy negative prompt drops most of the "AI slop" signatures —
        // plastic skin, doll faces, cartoon/painting artefacts, anatomy bugs.
        negative_prompt:
          'plastic skin, doll-like, waxy skin, blurry, low quality, deformed, ' +
          'watermark, text, signature, extra limbs, extra fingers, missing fingers, ' +
          'bad anatomy, gross proportions, mutated, disfigured, oversaturated, ' +
          'cgi, 3d render, cartoon, illustration, painting, drawing, sketch, anime, ' +
          'low detail, soft focus, blurry background, jpeg artifacts, compression artifacts',
        num_outputs: 1,
        // RealVisXL V4 Lightning — step-distilled realism model. Generates in
        // 4-6 inference steps with output quality comparable to a full 40-step
        // model. Cuts total per-photo time from ~3min (cold) / 50s (warm) to
        // ~15-30s, which is the difference between "feels broken" and "feels live".
        sdxl_weights: 'RealVisXL_V4.0_Lightning',
        // Lightning models are CFG-distilled — they were trained to work at
        // guidance ~1.5. Higher CFG (the usual 5-7) destroys their output by
        // pushing it toward over-saturated, plasticky territory.
        guidance_scale: 1.5,
        num_inference_steps: 6,
        // 0.7 softens the IP-Adapter so the face blends into the scene
        // naturally instead of looking like a "pasted-on" portrait.
        ip_adapter_scale: 0.7,
        // Pose / canny / depth controlnets all OFF so prompt details (clothing,
        // pose, scene) aren't overridden by the avatar's reference geometry.
        enable_pose_controlnet: false,
        enable_canny_controlnet: false,
        enable_depth_controlnet: false,
        enhance_nonface_region: true,
        disable_safety_checker: true,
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
  private async persistImage(characterId: string, sourceUrl: string): Promise<string> {
    const res = await fetch(sourceUrl, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      throw new ImageGenError(`Failed to download generated image (${res.status})`);
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const contentType = res.headers.get('content-type') ?? 'image/webp';
    const ext = contentType.includes('png') ? '.png' : contentType.includes('jpeg') ? '.jpg' : '.webp';

    const key = generateKey(`generated/${characterId}`, ext);
    return uploadFile(key, buffer, contentType);
  }

  private headers(): Record<string, string> {
    return {
      'Authorization': `Bearer ${env.REPLICATE_API_TOKEN}`,
      'Content-Type': 'application/json',
    };
  }
}

export const imageGenService = new ImageGenService();
