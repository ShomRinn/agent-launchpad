import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { uploadFile, generateKey } from '../utils/storage.js';

const logger = createChildLogger('imagegen-service');

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';

// Replicate may take 10-30s for a Flux generation; allow generous headroom.
const PREDICTION_TIMEOUT_MS = 60_000;
const PREDICTION_POLL_INTERVAL_MS = 1_500;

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
  isAvailable(): boolean {
    return !!env.REPLICATE_API_TOKEN;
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
  private buildModelInput(
    model: string,
    request: ImageGenRequest,
  ): Record<string, unknown> {
    const prompt = request.scenePrompt.trim();
    const ref = request.referenceImageUrl ?? undefined;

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

    // PhotoMaker / IP-Adapter / Realistic Vision (NSFW default):
    // these accept an `input_image` field for face/identity conditioning.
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
    // Replicate accepts both `version: <hash>` and `model: owner/name`.
    // We use the model-name endpoint so users only need to set the model in env.
    const url = `${REPLICATE_API_BASE}/models/${model}/predictions`;

    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ input }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error');
      throw new ImageGenError(
        `Replicate create failed (${res.status}): ${errorText.slice(0, 300)}`,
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
