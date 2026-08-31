import type { AuthUser } from './types';
import { dailyEnergyLimit } from '../energy';

/**
 * Permission checks for role-based access control
 */

export type Permission =
  | 'view_catalog'
  | 'view_character'
  | 'view_adult_content'
  | 'favorite_character'
  | 'review_character'
  | 'create_character'
  | 'edit_character'
  | 'delete_character'
  | 'publish_character'
  | 'view_analytics'
  | 'view_earnings'
  | 'manage_bot'
  | 'purchase_energy'
  | 'chat_with_character';

/**
 * Check if user has a specific permission
 */
export function hasPermission(user: AuthUser | null, permission: Permission): boolean {
  if (!user) {
    // Unauthenticated users can only view catalog
    return permission === 'view_catalog';
  }

  switch (permission) {
    // Everyone can do these
    case 'view_catalog':
    case 'view_character':
    case 'favorite_character':
    case 'review_character':
    case 'purchase_energy':
    case 'chat_with_character':
      return true;

    // Requires adult content enabled
    case 'view_adult_content':
      return user.isAdultEnabled;

    // Requires creator status
    case 'create_character':
    case 'edit_character':
    case 'delete_character':
    case 'publish_character':
    case 'view_analytics':
    case 'view_earnings':
    case 'manage_bot':
      return user.isCreator;

    default:
      return false;
  }
}

/**
 * Check if user can view adult content
 */
export function canViewAdultContent(user: AuthUser | null): boolean {
  // Both halves, matching canSeeAdult on the server. The flag alone could be
  // set by the old self-serve toggle with nothing behind it.
  return !!user && user.ageDeclaredAt !== null && user.isAdultEnabled;
}

/**
 * Check if user is a creator
 */
export function isCreator(user: AuthUser | null): boolean {
  return user?.isCreator ?? false;
}

/**
 * Check if user is a verified creator
 */
export function isVerifiedCreator(user: AuthUser | null): boolean {
  return user?.creatorVerified ?? false;
}

/**
 * Check if user has Plus subscription
 */
export function isPlus(user: AuthUser | null): boolean {
  return user?.isPlus ?? false;
}

/**
 * Check if user can create more characters
 * Free creators: 3 characters
 * Plus creators: unlimited
 */
export function canCreateMoreCharacters(
  user: AuthUser | null,
  currentCharacterCount: number
): boolean {
  if (!user?.isCreator) return false;
  if (user.isPlus) return true;
  return currentCharacterCount < 3;
}

/**
 * Check if user can access a character
 */
export function canAccessCharacter(
  user: AuthUser | null,
  character: {
    isAdult: boolean;
    creatorId: string;
    status: string;
    visibility: string;
  }
): { canAccess: boolean; reason?: string } {
  // Published public characters are accessible to all
  if (character.status === 'PUBLISHED' && character.visibility === 'PUBLIC') {
    // Check adult content
    if (character.isAdult && !canViewAdultContent(user)) {
      return { canAccess: false, reason: 'Adult content access required' };
    }
    return { canAccess: true };
  }

  // Private/draft characters only visible to creator
  if (user?.id === character.creatorId) {
    return { canAccess: true };
  }

  return { canAccess: false, reason: 'Character not found' };
}

/**
 * Check if user can edit a character
 */
export function canEditCharacter(
  user: AuthUser | null,
  character: { creatorId: string }
): boolean {
  return user?.id === character.creatorId;
}

/**
 * Get user's daily energy limit
 */
export function getDailyEnergyLimit(user: AuthUser | null): number {
  if (!user) return 0;
  return dailyEnergyLimit(user.isPlus);
}

/**
 * Get max characters a creator can have
 */
export function getMaxCharacters(user: AuthUser | null): number {
  if (!user?.isCreator) return 0;
  return user.isPlus ? Infinity : 3;
}
