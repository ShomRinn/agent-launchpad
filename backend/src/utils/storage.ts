import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { env, isDev } from '../config/index.js';
import { createChildLogger } from './logger.js';

const logger = createChildLogger('storage');

// ============================================================================
// S3/R2 CLIENT
// ============================================================================

const s3Configured = !!(env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY);

const s3 = s3Configured
  ? new S3Client({
      region: env.S3_REGION ?? 'auto',
      endpoint: env.S3_ENDPOINT,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID!,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      },
      forcePathStyle: true,
    })
  : null;

// ============================================================================
// LOCAL FALLBACK (dev only)
// ============================================================================

const LOCAL_UPLOAD_DIR = path.resolve('uploads');

async function ensureLocalDir(subdir: string): Promise<string> {
  const dir = path.join(LOCAL_UPLOAD_DIR, subdir);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Generate a unique storage key for a file.
 */
export function generateKey(prefix: string, ext: string): string {
  const hash = crypto.randomBytes(12).toString('hex');
  return `${prefix}/${hash}${ext}`;
}

/**
 * Upload a buffer to storage. Returns the public URL.
 */
export async function uploadFile(
  key: string,
  buffer: Buffer,
  contentType: string,
): Promise<string> {
  if (s3 && s3Configured) {
    await s3.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET!,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    if (env.CDN_URL) {
      return `${env.CDN_URL.replace(/\/$/, '')}/${key}`;
    }
    // Construct S3 URL
    if (env.S3_ENDPOINT) {
      return `${env.S3_ENDPOINT.replace(/\/$/, '')}/${env.S3_BUCKET}/${key}`;
    }
    return `https://${env.S3_BUCKET}.s3.${env.S3_REGION ?? 'us-east-1'}.amazonaws.com/${key}`;
  }

  // Local fallback for development
  const dir = await ensureLocalDir(path.dirname(key));
  const filePath = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.writeFile(filePath, buffer);
  logger.debug({ key, filePath }, 'File saved locally');

  // Return a local URL served by express static
  return `/uploads/${key}`;
}

/**
 * Delete a file from storage.
 */
export async function deleteFile(key: string): Promise<void> {
  if (s3 && s3Configured) {
    await s3.send(
      new DeleteObjectCommand({
        Bucket: env.S3_BUCKET!,
        Key: key,
      }),
    );
    return;
  }

  // Local fallback
  const filePath = path.join(LOCAL_UPLOAD_DIR, key);
  try {
    await fs.unlink(filePath);
  } catch {
    // File may not exist, ignore
  }
}

/**
 * Extract storage key from a URL (for deletion).
 * Works for both CDN/S3 URLs and local /uploads/ paths.
 */
export function urlToKey(url: string): string | null {
  // Local path
  if (url.startsWith('/uploads/')) {
    return url.slice('/uploads/'.length);
  }

  // CDN URL
  if (env.CDN_URL && url.startsWith(env.CDN_URL)) {
    return url.slice(env.CDN_URL.replace(/\/$/, '').length + 1);
  }

  // S3 URL — extract key after bucket name
  try {
    const parsed = new URL(url);
    // Path style: /bucket/key or just /key
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && parts[0] === env.S3_BUCKET) {
      return parts.slice(1).join('/');
    }
    return parts.join('/');
  } catch {
    return null;
  }
}

export const isStorageConfigured = s3Configured;
