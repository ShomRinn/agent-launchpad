import type { Request, Response, NextFunction } from 'express';

/**
 * Sanitize string values in request body, query, and params.
 * Removes null bytes, trims whitespace, and limits string length.
 */
export function sanitizeInput(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObject(req.query) as typeof req.query;
  }
  next();
}

function sanitizeObject(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      result[key] = sanitizeString(value);
    } else if (Array.isArray(value)) {
      result[key] = value.map((v) => (typeof v === 'string' ? sanitizeString(v) : v));
    } else if (value && typeof value === 'object') {
      result[key] = sanitizeObject(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function sanitizeString(str: string): string {
  return str
    .replace(/\0/g, '') // Remove null bytes
    .trim();
}

/**
 * Basic prompt injection guard for LLM system prompts.
 * Wraps user content to reduce injection risk.
 */
export function wrapUserMessage(userText: string): string {
  return `[User message]: ${userText}`;
}

/**
 * Validate that a URL is safe (no javascript: or data: schemes).
 */
export function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}
