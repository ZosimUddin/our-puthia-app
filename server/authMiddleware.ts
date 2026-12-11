/**
 * Server-Only Authentication & Authorization Middleware / Helper (Phase 1C)
 *
 * Responsibilities:
 * 1. Extracts and validates `Authorization: Bearer <Firebase ID Token>`.
 * 2. Verifies the token via Firebase Admin Auth `verifyIdToken(token, true)` (enforcing revocation
 *    and disabled-account checks).
 * 3. Fetches the authoritative user profile from Firestore `users/{uid}` on the server.
 * 4. Fails closed (403) if the `users/{uid}` document is missing or malformed.
 * 5. Enforces account block/suspension status (`isBlocked`, `isBanned`, `status === 'banned' | 'suspended'`).
 * 6. Enforces Super Admin email allowlist policy:
 *    - Allowlisted emails (`SUPER_ADMIN_EMAIL_ALLOWLIST`) MUST have `email_verified === true`.
 *    - Allowlisted emails with `email_verified !== true` are strictly denied (403).
 * 7. Preserves synthetic phone-auth accounts (`@puthiadiary.com`, legacy `@ourputhia.com`):
 *    - Does NOT apply a blanket `email_verified` gate to normal phone-authenticated users.
 *    - Never treats a synthetic phone email as a verified email for privileged/admin elevation.
 * 8. Completely ignores any client-supplied role, UID, or privilege flags in headers, body, or query.
 * 9. Provides reusable helpers for authenticated, staff-only, admin-only, and super-admin-only routes.
 */

import type express from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import {
  getAdminAuth,
  getAdminFirestore,
  FirebaseAdminConfigError,
  SUPER_ADMIN_EMAIL_ALLOWLIST,
  isSyntheticPhoneAuthEmail,
} from "./firebaseAdmin.ts";

export type ServerUserRole =
  | "super_admin"
  | "admin"
  | "moderator"
  | "content_manager"
  | "support"
  | "editor"
  | "staff"
  | "analyst"
  | "page_admin"
  | "page_editor"
  | "page_moderator"
  | "group_admin"
  | "group_moderator"
  | "user";

export const VALID_SERVER_ROLES: ReadonlySet<ServerUserRole> = new Set<ServerUserRole>([
  "super_admin",
  "admin",
  "moderator",
  "content_manager",
  "support",
  "editor",
  "staff",
  "analyst",
  "page_admin",
  "page_editor",
  "page_moderator",
  "group_admin",
  "group_moderator",
  "user",
]);

/**
 * Authoritative Staff roles matching `firestore.rules` (`isStaff()`) and `server.ts`.
 */
export const STAFF_ROLES: ReadonlySet<ServerUserRole> = new Set<ServerUserRole>([
  "super_admin",
  "admin",
  "editor",
  "staff",
  "moderator",
]);

/**
 * Authoritative Admin roles matching `firestore.rules` (`isAdmin()`) and `ProtectedRoute.tsx`.
 */
export const ADMIN_ROLES: ReadonlySet<ServerUserRole> = new Set<ServerUserRole>([
  "super_admin",
  "admin",
]);

/**
 * Authoritative Super Admin role matching `firestore.rules` (`isSuperAdmin()`).
 */
export const SUPER_ADMIN_ROLES: ReadonlySet<ServerUserRole> = new Set<ServerUserRole>([
  "super_admin",
]);

export type ServerAuthErrorCode =
  | "BROWSER_CONTEXT_FORBIDDEN"
  | "MISSING_BEARER_TOKEN"
  | "MALFORMED_BEARER_TOKEN"
  | "INVALID_ID_TOKEN"
  | "REVOKED_ID_TOKEN"
  | "USER_DISABLED"
  | "SUPER_ADMIN_EMAIL_NOT_VERIFIED"
  | "SYNTHETIC_PHONE_PRIVILEGE_DENIED"
  | "UNVERIFIED_SUPER_ADMIN_ROLE_DENIED"
  | "USER_PROFILE_MISSING"
  | "USER_PROFILE_MALFORMED"
  | "USER_BLOCKED"
  | "INSUFFICIENT_ROLE"
  | "AUTH_SERVICE_UNAVAILABLE"
  | "PROFILE_LOOKUP_FAILED";

export class ServerAuthError extends Error {
  public readonly code: ServerAuthErrorCode;
  public readonly statusCode: 401 | 403 | 500 | 503;

  constructor(
    code: ServerAuthErrorCode,
    message: string,
    statusCode: 401 | 403 | 500 | 503
  ) {
    super(message);
    this.name = "ServerAuthError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface AuthoritativeUserProfileSnapshot {
  exists: boolean;
  data: Record<string, unknown> | null | undefined;
}

export interface ServerAuthDependencies {
  verifyIdToken: (token: string, checkRevoked: boolean) => Promise<DecodedIdToken>;
  getUserProfileDoc: (uid: string) => Promise<AuthoritativeUserProfileSnapshot>;
}

export interface AuthenticatedServerUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  isSyntheticPhoneAccount: boolean;
  role: ServerUserRole;
  isBlocked: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  profileStatus: string;
}

export type AuthorizationTier = "authenticated" | "staff" | "admin" | "super_admin";

export interface AuthorizeRequestOptions {
  minimumTier?: AuthorizationTier;
  allowedRoles?: ReadonlyArray<ServerUserRole>;
}

function assertServerContext(): void {
  if (typeof window !== "undefined") {
    throw new ServerAuthError(
      "BROWSER_CONTEXT_FORBIDDEN",
      "Server authentication middleware must never run in a browser context.",
      500
    );
  }
}

/**
 * Default production dependencies backed by `server/firebaseAdmin.ts`.
 */
function getDefaultDependencies(): ServerAuthDependencies {
  return {
    verifyIdToken: async (token: string, checkRevoked: boolean) => {
      const auth = getAdminAuth();
      return auth.verifyIdToken(token, checkRevoked);
    },
    getUserProfileDoc: async (uid: string) => {
      const db = getAdminFirestore();
      const snap = await db.collection("users").doc(uid).get();
      return {
        exists: snap.exists,
        data: snap.exists ? (snap.data() as Record<string, unknown> | undefined) : null,
      };
    },
  };
}

/**
 * Extracts and validates a Bearer token from an HTTP Authorization header value.
 * Never logs or echoes the token in error messages.
 */
export function extractBearerToken(authHeader: unknown): string {
  assertServerContext();

  if (authHeader === undefined || authHeader === null || authHeader === "") {
    throw new ServerAuthError(
      "MISSING_BEARER_TOKEN",
      "Missing Authorization header.",
      401
    );
  }

  if (typeof authHeader !== "string") {
    throw new ServerAuthError(
      "MALFORMED_BEARER_TOKEN",
      "Invalid Authorization header format.",
      401
    );
  }

  const trimmed = authHeader.trim();
  if (!trimmed.startsWith("Bearer ")) {
    throw new ServerAuthError(
      "MALFORMED_BEARER_TOKEN",
      "Authorization header must use Bearer token scheme.",
      401
    );
  }

  const token = trimmed.slice("Bearer ".length).trim();
  if (!token || token.length > 16384 || /\s/.test(token)) {
    throw new ServerAuthError(
      "MALFORMED_BEARER_TOKEN",
      "Malformed or empty Bearer token.",
      401
    );
  }

  return token;
}

/**
 * Maps Firebase Admin `verifyIdToken` errors to safe 401/503 `ServerAuthError` instances
 * without exposing raw tokens, credentials, or internal stack traces.
 */
function classifyTokenVerificationError(err: unknown): ServerAuthError {
  if (err instanceof ServerAuthError) {
    return err;
  }
  if (err instanceof FirebaseAdminConfigError) {
    return new ServerAuthError(
      "AUTH_SERVICE_UNAVAILABLE",
      "Server authentication service is not configured.",
      503
    );
  }

  const code =
    err && typeof err === "object" && "code" in err && typeof (err as any).code === "string"
      ? ((err as any).code as string)
      : "";

  if (code === "auth/id-token-revoked") {
    return new ServerAuthError(
      "REVOKED_ID_TOKEN",
      "Authentication token has been revoked. Please sign in again.",
      401
    );
  }

  if (code === "auth/user-disabled") {
    return new ServerAuthError(
      "USER_DISABLED",
      "User account has been disabled.",
      401
    );
  }

  return new ServerAuthError(
    "INVALID_ID_TOKEN",
    "Invalid or expired authentication token.",
    401
  );
}

/**
 * Verifies the Bearer token and resolves the authoritative user identity and role from
 * server-side Firestore `users/{uid}`.
 *
 * Strictly ignores any client-supplied `role`, `uid`, `isAdmin`, or `isSuperAdmin` fields.
 */
export async function authenticateServerRequest(
  req: { headers?: Record<string, unknown> },
  deps: ServerAuthDependencies = getDefaultDependencies()
): Promise<AuthenticatedServerUser> {
  assertServerContext();

  const rawAuthHeader =
    req?.headers?.authorization ?? req?.headers?.Authorization;
  const token = extractBearerToken(rawAuthHeader);

  // 1. Verify Firebase ID Token with checkRevoked = true
  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await deps.verifyIdToken(token, true);
  } catch (err) {
    throw classifyTokenVerificationError(err);
  }

  if (
    !decodedToken ||
    typeof decodedToken !== "object" ||
    typeof decodedToken.uid !== "string" ||
    !decodedToken.uid.trim()
  ) {
    throw new ServerAuthError(
      "INVALID_ID_TOKEN",
      "Invalid authentication token payload.",
      401
    );
  }

  const uid = decodedToken.uid.trim();
  const rawEmail =
    typeof decodedToken.email === "string" && decodedToken.email.trim()
      ? decodedToken.email.trim().toLowerCase()
      : null;
  const isSyntheticPhone = isSyntheticPhoneAuthEmail(rawEmail);

  // Synthetic phone emails are NEVER treated as verified emails even if a claim were present
  const emailVerified = isSyntheticPhone
    ? false
    : decodedToken.email_verified === true;

  // 2. Super Admin Allowlist Policy Gate:
  // If the account email is in SUPER_ADMIN_EMAIL_ALLOWLIST, email_verified === true is mandatory.
  const isAllowlistedSuperAdminEmail =
    rawEmail !== null && SUPER_ADMIN_EMAIL_ALLOWLIST.has(rawEmail);

  if (isAllowlistedSuperAdminEmail && !emailVerified) {
    throw new ServerAuthError(
      "SUPER_ADMIN_EMAIL_NOT_VERIFIED",
      "Super Admin email address must be verified before accessing server resources.",
      403
    );
  }

  // 3. Load authoritative user profile from Firestore `users/{uid}`
  let profileSnap: AuthoritativeUserProfileSnapshot;
  try {
    profileSnap = await deps.getUserProfileDoc(uid);
  } catch (err) {
    if (err instanceof ServerAuthError) {
      throw err;
    }
    if (err instanceof FirebaseAdminConfigError) {
      throw new ServerAuthError(
        "AUTH_SERVICE_UNAVAILABLE",
        "Server authentication service is not configured.",
        503
      );
    }
    throw new ServerAuthError(
      "PROFILE_LOOKUP_FAILED",
      "Unable to verify authoritative user profile.",
      503
    );
  }

  // 4. Fail-closed on missing or malformed `users/{uid}` document
  if (!profileSnap || !profileSnap.exists) {
    throw new ServerAuthError(
      "USER_PROFILE_MISSING",
      "Authoritative user profile document does not exist.",
      403
    );
  }

  const profileData = profileSnap.data;
  if (
    !profileData ||
    typeof profileData !== "object" ||
    Array.isArray(profileData)
  ) {
    throw new ServerAuthError(
      "USER_PROFILE_MALFORMED",
      "Authoritative user profile document is malformed.",
      403
    );
  }

  // If `uid` field is present on the document, it must match the verified token UID
  if (
    profileData.uid !== undefined &&
    (typeof profileData.uid !== "string" || profileData.uid.trim() !== uid)
  ) {
    throw new ServerAuthError(
      "USER_PROFILE_MALFORMED",
      "User profile UID mismatch.",
      403
    );
  }

  // 5. Validate block/suspension fields (`isBlocked`, `isBanned`, `status`)
  if (
    profileData.isBlocked !== undefined &&
    typeof profileData.isBlocked !== "boolean"
  ) {
    throw new ServerAuthError(
      "USER_PROFILE_MALFORMED",
      "Malformed user block status field.",
      403
    );
  }

  const profileStatus =
    typeof profileData.status === "string" && profileData.status.trim()
      ? profileData.status.trim().toLowerCase()
      : "active";

  const isBlocked =
    profileData.isBlocked === true ||
    profileData.isBanned === true ||
    profileStatus === "banned" ||
    profileStatus === "suspended";

  if (isBlocked) {
    throw new ServerAuthError(
      "USER_BLOCKED",
      "User account is blocked or suspended.",
      403
    );
  }

  // 6. Validate and resolve authoritative server-side role from `users/{uid}.role`
  let storedRole: ServerUserRole = "user";
  if (profileData.role !== undefined && profileData.role !== null) {
    if (typeof profileData.role !== "string") {
      throw new ServerAuthError(
        "USER_PROFILE_MALFORMED",
        "User profile role field must be a string.",
        403
      );
    }
    const candidateRole = profileData.role.trim() as ServerUserRole;
    if (!VALID_SERVER_ROLES.has(candidateRole)) {
      throw new ServerAuthError(
        "USER_PROFILE_MALFORMED",
        "User profile contains an unrecognized role.",
        403
      );
    }
    storedRole = candidateRole;
  }

  // 7. Synthetic phone-auth guard:
  // Synthetic `@puthiadiary.com` / `@ourputhia.com` accounts must never be granted
  // privileged staff/admin/super_admin access.
  if (isSyntheticPhone && storedRole !== "user") {
    throw new ServerAuthError(
      "SYNTHETIC_PHONE_PRIVILEGE_DENIED",
      "Privileged roles are not permitted on unverified synthetic phone-auth accounts.",
      403
    );
  }

  // 8. Super Admin privilege resolution:
  // - Allowlisted email with `email_verified === true` resolves to `super_admin`.
  // - Any non-allowlisted account stored as `super_admin` in Firestore must still have
  //   a verified real email (`emailVerified === true` and not synthetic phone auth).
  let effectiveRole: ServerUserRole = storedRole;
  if (isAllowlistedSuperAdminEmail && emailVerified) {
    effectiveRole = "super_admin";
  } else if (effectiveRole === "super_admin" && !emailVerified) {
    throw new ServerAuthError(
      "UNVERIFIED_SUPER_ADMIN_ROLE_DENIED",
      "Super Admin privileges require a verified email identity.",
      403
    );
  }

  const isSuperAdmin = SUPER_ADMIN_ROLES.has(effectiveRole);
  const isAdmin = isSuperAdmin || ADMIN_ROLES.has(effectiveRole);
  const isStaff = isAdmin || STAFF_ROLES.has(effectiveRole);

  return {
    uid,
    email: rawEmail,
    emailVerified,
    isSyntheticPhoneAccount: isSyntheticPhone,
    role: effectiveRole,
    isBlocked: false,
    isStaff,
    isAdmin,
    isSuperAdmin,
    profileStatus,
  };
}

/**
 * Authenticates the request and enforces the requested role / tier policy.
 */
export async function authorizeServerRequest(
  req: { headers?: Record<string, unknown> },
  options: AuthorizeRequestOptions = {},
  deps: ServerAuthDependencies = getDefaultDependencies()
): Promise<AuthenticatedServerUser> {
  const user = await authenticateServerRequest(req, deps);
  const minimumTier = options.minimumTier ?? "authenticated";

  if (minimumTier === "super_admin" && !user.isSuperAdmin) {
    throw new ServerAuthError(
      "INSUFFICIENT_ROLE",
      "Super Admin privileges are required for this action.",
      403
    );
  }

  if (minimumTier === "admin" && !user.isAdmin) {
    throw new ServerAuthError(
      "INSUFFICIENT_ROLE",
      "Admin privileges are required for this action.",
      403
    );
  }

  if (minimumTier === "staff" && !user.isStaff) {
    throw new ServerAuthError(
      "INSUFFICIENT_ROLE",
      "Staff privileges are required for this action.",
      403
    );
  }

  if (options.allowedRoles && options.allowedRoles.length > 0) {
    const allowedSet = new Set<ServerUserRole>(options.allowedRoles);
    if (!allowedSet.has(user.role)) {
      throw new ServerAuthError(
        "INSUFFICIENT_ROLE",
        "Insufficient role permissions for this action.",
        403
      );
    }
  }

  return user;
}

/**
 * Sends a standardized, non-leaking JSON error response for authentication/authorization failures.
 */
export function sendServerAuthError(
  res: Pick<express.Response, "status">,
  err: unknown
): void {
  if (err instanceof ServerAuthError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  res.status(401).json({
    error: "Authentication verification failed.",
    code: "INVALID_ID_TOKEN",
  });
}

/**
 * Route helper: Requires any valid, unblocked authenticated user with an existing `users/{uid}` document.
 */
export async function requireAuthenticatedUser(
  req: { headers?: Record<string, unknown> },
  res: Pick<express.Response, "status">,
  deps?: ServerAuthDependencies
): Promise<AuthenticatedServerUser | null> {
  try {
    return await authorizeServerRequest(
      req,
      { minimumTier: "authenticated" },
      deps
    );
  } catch (err) {
    sendServerAuthError(res, err);
    return null;
  }
}

/**
 * Route helper: Requires Staff privileges (`super_admin`, `admin`, `editor`, `staff`, `moderator`).
 */
export async function requireStaffUser(
  req: { headers?: Record<string, unknown> },
  res: Pick<express.Response, "status">,
  deps?: ServerAuthDependencies
): Promise<AuthenticatedServerUser | null> {
  try {
    return await authorizeServerRequest(req, { minimumTier: "staff" }, deps);
  } catch (err) {
    sendServerAuthError(res, err);
    return null;
  }
}

/**
 * Route helper: Requires Admin privileges (`super_admin`, `admin`).
 */
export async function requireAdminUser(
  req: { headers?: Record<string, unknown> },
  res: Pick<express.Response, "status">,
  deps?: ServerAuthDependencies
): Promise<AuthenticatedServerUser | null> {
  try {
    return await authorizeServerRequest(req, { minimumTier: "admin" }, deps);
  } catch (err) {
    sendServerAuthError(res, err);
    return null;
  }
}

/**
 * Route helper: Requires Super Admin privileges (`super_admin` with verified email).
 */
export async function requireSuperAdminUser(
  req: { headers?: Record<string, unknown> },
  res: Pick<express.Response, "status">,
  deps?: ServerAuthDependencies
): Promise<AuthenticatedServerUser | null> {
  try {
    return await authorizeServerRequest(
      req,
      { minimumTier: "super_admin" },
      deps
    );
  } catch (err) {
    sendServerAuthError(res, err);
    return null;
  }
}

/**
 * Express middleware factory that verifies authentication/authorization and attaches
 * the trusted user object to `(req as any).authenticatedUser`.
 */
export function createServerAuthMiddleware(
  options: AuthorizeRequestOptions = {},
  deps?: ServerAuthDependencies
): express.RequestHandler {
  return async (req, res, next) => {
    try {
      const user = await authorizeServerRequest(
        req as unknown as { headers?: Record<string, unknown> },
        options,
        deps
      );
      (req as any).authenticatedUser = user;
      next();
    } catch (err) {
      sendServerAuthError(res, err);
    }
  };
}
