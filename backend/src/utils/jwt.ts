import jwt from 'jsonwebtoken';
import { env } from '../config/index.js';
import { createChildLogger } from './logger.js';

const logger = createChildLogger('jwt');

/**
 * JWT payload for API authentication
 */
export interface JwtPayload {
  userId: string;
  telegramId: string;
  sessionId?: string;
  iat?: number;
  exp?: number;
}

/**
 * Options for token generation
 */
export interface TokenOptions {
  expiresIn?: string | number;
}

/**
 * Generate a JWT token
 */
export function generateToken(payload: Omit<JwtPayload, 'iat' | 'exp'>, options?: TokenOptions): string {
  const expiresIn = options?.expiresIn ?? env.JWT_EXPIRES_IN;

  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

/**
 * Verify and decode a JWT token
 */
export function verifyToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as JwtPayload;

    return decoded;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      logger.debug('Token expired');
    } else if (error instanceof jwt.JsonWebTokenError) {
      logger.debug({ error: error.message }, 'Invalid token');
    } else {
      logger.error({ error }, 'Token verification error');
    }
    return null;
  }
}

/**
 * Decode token without verification (for debugging)
 */
export function decodeToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.decode(token) as JwtPayload | null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Check if token is expired
 */
export function isTokenExpired(token: string): boolean {
  const decoded = decodeToken(token);
  if (!decoded?.exp) {
    return true;
  }
  return decoded.exp * 1000 < Date.now();
}

/**
 * Get token expiration date
 */
export function getTokenExpiration(token: string): Date | null {
  const decoded = decodeToken(token);
  if (!decoded?.exp) {
    return null;
  }
  return new Date(decoded.exp * 1000);
}

/**
 * Generate a short-lived token for specific operations
 */
export function generateShortLivedToken(
  payload: Omit<JwtPayload, 'iat' | 'exp'>,
  expiresInSeconds: number = 300
): string {
  return generateToken(payload, { expiresIn: expiresInSeconds });
}

/**
 * Refresh token - generate new token with same payload but new expiry
 */
export function refreshToken(oldToken: string): string | null {
  const payload = verifyToken(oldToken);
  if (!payload) {
    return null;
  }

  // Remove timing claims
  const { iat: _iat, exp: _exp, ...cleanPayload } = payload;

  return generateToken(cleanPayload);
}
