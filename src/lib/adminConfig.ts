export const PRIMARY_ADMIN_EMAIL = 'afnanva59@gmail.com';

/**
 * UI-level admin check matching the verified server-side email enforced in firestore.rules.
 * Never used as the sole security gate; Firestore rules independently verify request.auth.token.
 */
export function isAdminIdentity(
  user?: { email?: string | null; emailVerified?: boolean } | null
): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
}
