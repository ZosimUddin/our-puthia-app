export const MASTER_SUPER_ADMIN_EMAILS = [
  "mdzosimuddin31@gmail.com",
  "mdzosimuddin47@gmail.com",
  "josimuddinadds@gmail.com",
] as const;

export function normalizeEmail(email?: string | null): string {
  return (email || "").trim().toLowerCase();
}

export function isMasterSuperAdminEmail(email?: string | null): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return (MASTER_SUPER_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

/**
 * Matches firestore.rules `isSuperAdmin()` logic exactly:
 * - User must be signed in and not blocked/banned/suspended.
 * - Verified master Super Admin email always grants access.
 * - Firestore role === 'super_admin' grants access unless the account uses a
 *   master Super Admin email whose email is not yet verified.
 */
export function isSuperAdminUser(user: any | null, userProfile: any | null): boolean {
  if (!user) return false;
  if (
    userProfile?.isBlocked === true ||
    userProfile?.isBanned === true ||
    ["banned", "suspended", "blocked"].includes(userProfile?.status)
  ) {
    return false;
  }

  const isMaster = isMasterSuperAdminEmail(user.email);
  if (isMaster) {
    return user.emailVerified === true;
  }

  return userProfile?.role === "super_admin";
}

export function isUnverifiedMasterSuperAdmin(user: any | null): boolean {
  return Boolean(user && isMasterSuperAdminEmail(user.email) && user.emailVerified !== true);
}

/**
 * Matches firestore.rules `isAdmin()` logic:
 * - Either satisfies `isSuperAdminUser`, or has Firestore role === 'admin'.
 */
export function isAdminUser(user: any | null, userProfile: any | null): boolean {
  if (!user) return false;
  if (
    userProfile?.isBlocked === true ||
    userProfile?.isBanned === true ||
    ["banned", "suspended", "blocked"].includes(userProfile?.status)
  ) {
    return false;
  }
  return isSuperAdminUser(user, userProfile) || userProfile?.role === "admin";
}
