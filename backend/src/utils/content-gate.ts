import type { User } from '@prisma/client';

/**
 * Whether a caller may see the imagery of an 18+ character.
 *
 * BOTH halves are required. `restrictedContentEnabled` used to be a plain boolean in the
 * profile-update body, so a row can carry `true` without anyone having been
 * asked anything — requiring the declaration alongside it makes those rows
 * inert without a destructive backfill, and makes a stronger age check later a
 * change to this one function.
 */
export function canViewRestricted(user: Pick<User, 'restrictedContentEnabled' | 'ageDeclaredAt'> | undefined | null): boolean {
  return !!user && user.ageDeclaredAt !== null && user.restrictedContentEnabled;
}

/**
 * What an ungated caller gets instead of an 18+ character's pictures.
 *
 * The card stays — name, tagline, rating, the 18+ badge — and the images are
 * withheld, so the client renders a blurred placeholder. Blurring in CSS alone
 * would leave the real URL in the response for anyone who opens devtools;
 * withholding it means there is nothing there to un-blur.
 *
 * `restrictedLocked` tells the client to draw the placeholder and to send the user
 * to the age question rather than into a chat.
 */
export interface RestrictedMaskable {
  isAgeRestricted: boolean;
  avatarUrl: string | null;
  thumbnailUrl?: string | null;
}

export function maskRestricted<T extends RestrictedMaskable>(row: T, viewerCanViewRestricted: boolean): T & { restrictedLocked: boolean } {
  if (!row.isAgeRestricted || viewerCanViewRestricted) {
    return { ...row, restrictedLocked: false };
  }

  return {
    ...row,
    avatarUrl: null,
    ...(row.thumbnailUrl !== undefined ? { thumbnailUrl: null } : {}),
    restrictedLocked: true,
  };
}
