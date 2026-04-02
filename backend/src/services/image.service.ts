import sharp from 'sharp';
import { uploadFile, deleteFile, generateKey, urlToKey } from '../utils/storage.js';
import { createChildLogger } from '../utils/logger.js';

const logger = createChildLogger('image-service');

// ============================================================================
// CONSTANTS
// ============================================================================

/** Output sizes: [name, widthPx] */
const AVATAR_SIZES = {
  full: 400,
  thumb: 128,
} as const;

const MAX_INPUT_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// ============================================================================
// TYPES
// ============================================================================

export interface AvatarResult {
  /** URL of the 400px avatar */
  avatarUrl: string;
  /** URL of the 128px thumbnail */
  thumbnailUrl: string;
}

export interface ProcessedImage {
  buffer: Buffer;
  contentType: string;
  width: number;
  height: number;
}

// ============================================================================
// VALIDATION
// ============================================================================

export function validateImageInput(
  buffer: Buffer,
  mimeType: string,
): { valid: true } | { valid: false; error: string } {
  if (!ALLOWED_MIME.includes(mimeType)) {
    return { valid: false, error: `Unsupported image type: ${mimeType}. Allowed: JPEG, PNG, WebP, GIF` };
  }
  if (buffer.length > MAX_INPUT_SIZE) {
    return { valid: false, error: `Image too large (${(buffer.length / 1024 / 1024).toFixed(1)}MB). Max: 5MB` };
  }
  return { valid: true };
}

// ============================================================================
// IMAGE PROCESSING
// ============================================================================

/**
 * Process an image buffer into a square WebP at the given size.
 * - Strips EXIF/metadata
 * - Center-crops to square
 * - Resizes to target dimension
 * - Converts to WebP (quality 80)
 */
async function processToSquareWebP(
  input: Buffer,
  size: number,
): Promise<ProcessedImage> {
  const result = await sharp(input)
    .rotate() // auto-orient from EXIF
    .resize(size, size, {
      fit: 'cover',
      position: 'centre',
    })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: result.data,
    contentType: 'image/webp',
    width: result.info.width,
    height: result.info.height,
  };
}

// ============================================================================
// AVATAR UPLOAD
// ============================================================================

/**
 * Process and upload a character avatar.
 * Creates two variants: full (400px) and thumbnail (128px).
 *
 * @returns URLs for both sizes
 */
export async function uploadAvatar(
  characterId: string,
  imageBuffer: Buffer,
  mimeType: string,
): Promise<AvatarResult> {
  const validation = validateImageInput(imageBuffer, mimeType);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  // Process both sizes in parallel
  const [full, thumb] = await Promise.all([
    processToSquareWebP(imageBuffer, AVATAR_SIZES.full),
    processToSquareWebP(imageBuffer, AVATAR_SIZES.thumb),
  ]);

  // Upload both in parallel
  const prefix = `avatars/${characterId}`;
  const [avatarUrl, thumbnailUrl] = await Promise.all([
    uploadFile(generateKey(prefix, '.webp'), full.buffer, full.contentType),
    uploadFile(generateKey(`${prefix}/thumb`, '.webp'), thumb.buffer, thumb.contentType),
  ]);

  logger.info(
    { characterId, fullSize: full.buffer.length, thumbSize: thumb.buffer.length },
    'Avatar uploaded',
  );

  return { avatarUrl, thumbnailUrl };
}

/**
 * Delete existing avatar files from storage.
 */
export async function deleteAvatar(avatarUrl: string | null, thumbnailUrl?: string | null): Promise<void> {
  const deletes: Promise<void>[] = [];

  if (avatarUrl) {
    const key = urlToKey(avatarUrl);
    if (key) deletes.push(deleteFile(key));
  }
  if (thumbnailUrl) {
    const key = urlToKey(thumbnailUrl);
    if (key) deletes.push(deleteFile(key));
  }

  if (deletes.length > 0) {
    await Promise.allSettled(deletes);
  }
}

// ============================================================================
// GRADIENT AVATARS
// ============================================================================

/**
 * Built-in gradient definitions for characters without uploaded avatars.
 * Matches the frontend `gradients` array so indexes are consistent.
 */
export const GRADIENT_PRESETS = [
  { from: '#667eea', to: '#764ba2' }, // indigo-purple
  { from: '#f093fb', to: '#f5576c' }, // pink-red
  { from: '#4facfe', to: '#00f2fe' }, // blue-cyan
  { from: '#43e97b', to: '#38f9d7' }, // green-teal
  { from: '#fa709a', to: '#fee140' }, // pink-yellow
  { from: '#a18cd1', to: '#fbc2eb' }, // purple-pink
  { from: '#fccb90', to: '#d57eeb' }, // orange-purple
  { from: '#e0c3fc', to: '#8ec5fc' }, // lavender-blue
] as const;

/**
 * Generate a gradient-based SVG avatar.
 * Used as fallback when no image is uploaded.
 */
export function generateGradientSvg(
  initials: string,
  gradientIndex: number,
): string {
  const idx = gradientIndex % GRADIENT_PRESETS.length;
  const preset = GRADIENT_PRESETS[idx]!;
  const { from, to } = preset;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${from}"/>
      <stop offset="100%" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="400" fill="url(#g)" rx="80"/>
  <text x="200" y="200" text-anchor="middle" dominant-baseline="central"
    fill="rgba(255,255,255,0.9)" font-family="sans-serif" font-weight="700"
    font-size="140">${escapeXml(initials)}</text>
</svg>`;
}

/**
 * Generate a gradient avatar as a WebP buffer.
 */
export async function generateGradientAvatar(
  initials: string,
  gradientIndex: number,
  size: number = AVATAR_SIZES.full,
): Promise<ProcessedImage> {
  const svg = generateGradientSvg(initials, gradientIndex);

  const result = await sharp(Buffer.from(svg))
    .resize(size, size)
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: result.data,
    contentType: 'image/webp',
    width: result.info.width,
    height: result.info.height,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
