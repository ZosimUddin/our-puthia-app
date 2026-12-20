/**
 * Phase 1C Validation Suite — Server Authentication & Authorization Middleware
 *
 * Tests all 12 mandatory Phase 1C security & authorization scenarios plus
 * Phase 1B regression checks.
 */

import { describe, it, expect } from "vitest";
import type { DecodedIdToken } from "firebase-admin/auth";
import {
  authenticateServerRequest,
  authorizeServerRequest,
  requireAuthenticatedUser,
  requireStaffUser,
  requireAdminUser,
  requireSuperAdminUser,
  ServerAuthError,
  type ServerAuthDependencies,
  type AuthoritativeUserProfileSnapshot,
} from "./authMiddleware.ts";
import {
  getFirebaseAdminStatus,
  SUPER_ADMIN_EMAIL_ALLOWLIST,
  isSyntheticPhoneAuthEmail,
} from "./firebaseAdmin.ts";

function makeDecodedToken(
  overrides: Partial<DecodedIdToken> & { uid: string }
): DecodedIdToken {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: "our-puthia-45c6e",
    auth_time: now - 60,
    exp: now + 3600,
    iat: now - 60,
    iss: "https://securetoken.google.com/our-puthia-45c6e",
    sub: overrides.uid,
    firebase: {
      identities: {},
      sign_in_provider: "password",
    },
    ...overrides,
  };
}

function createMockRes() {
  let statusCode = 200;
  let jsonBody: Record<string, unknown> | null = null;
  return {
    res: {
      status(code: number) {
        statusCode = code;
        return {
          json(payload: Record<string, unknown>) {
            jsonBody = payload;
            return this;
          },
        };
      },
    } as any,
    getStatusCode: () => statusCode,
    getJsonBody: () => jsonBody,
  };
}

describe("Phase 1C: Server Authentication & Authorization Middleware", () => {
  it("1. Missing bearer token -> 401", async () => {
    const mockRes1 = createMockRes();
    const res1 = await requireAuthenticatedUser({ headers: {} }, mockRes1.res);
    expect(res1).toBeNull();
    expect(mockRes1.getStatusCode()).toBe(401);
    expect(mockRes1.getJsonBody()?.code).toBe("MISSING_BEARER_TOKEN");

    const mockRes2 = createMockRes();
    const res2 = await requireAuthenticatedUser(
      { headers: { authorization: "Basic dXNlcjpwYXNz" } },
      mockRes2.res
    );
    expect(res2).toBeNull();
    expect(mockRes2.getStatusCode()).toBe(401);
    expect(mockRes2.getJsonBody()?.code).toBe("MALFORMED_BEARER_TOKEN");
  });

  it("2. Invalid token -> 401", async () => {
    let checkedRevokedFlag = false;
    const deps: ServerAuthDependencies = {
      verifyIdToken: async (_token, checkRevoked) => {
        checkedRevokedFlag = checkRevoked;
        const err: any = new Error("Decoding Firebase ID token failed.");
        err.code = "auth/argument-error";
        throw err;
      },
      getUserProfileDoc: async () => ({ exists: false, data: null }),
    };

    const mockRes = createMockRes();
    const user = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer invalid.jwt.token" } },
      mockRes.res,
      deps
    );
    expect(user).toBeNull();
    expect(checkedRevokedFlag).toBe(true);
    expect(mockRes.getStatusCode()).toBe(401);
    expect(mockRes.getJsonBody()?.code).toBe("INVALID_ID_TOKEN");
    expect(JSON.stringify(mockRes.getJsonBody())).not.toContain(
      "invalid.jwt.token"
    );
  });

  it("3. Revoked token -> 401 (verifies checkRevoked=true)", async () => {
    let passedCheckRevoked = false;
    const deps: ServerAuthDependencies = {
      verifyIdToken: async (_token, checkRevoked) => {
        passedCheckRevoked = checkRevoked;
        const err: any = new Error("The Firebase ID token has been revoked.");
        err.code = "auth/id-token-revoked";
        throw err;
      },
      getUserProfileDoc: async () => ({ exists: true, data: { role: "user" } }),
    };

    const mockRes = createMockRes();
    const user = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer revoked.jwt.token" } },
      mockRes.res,
      deps
    );
    expect(user).toBeNull();
    expect(passedCheckRevoked).toBe(true);
    expect(mockRes.getStatusCode()).toBe(401);
    expect(mockRes.getJsonBody()?.code).toBe("REVOKED_ID_TOKEN");
  });

  it("4. Valid normal user -> authenticated with role 'user'", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async (_token, checkRevoked) => {
        expect(checkRevoked).toBe(true);
        return makeDecodedToken({
          uid: "citizen-101",
          email: "citizen101@gmail.com",
          email_verified: false,
        });
      },
      getUserProfileDoc: async (uid) => {
        expect(uid).toBe("citizen-101");
        return {
          exists: true,
          data: {
            uid: "citizen-101",
            role: "user",
            isBlocked: false,
            status: "active",
          },
        };
      },
    };

    const mockRes = createMockRes();
    const user = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer valid.citizen.token" } },
      mockRes.res,
      deps
    );
    expect(user).not.toBeNull();
    expect(user?.uid).toBe("citizen-101");
    expect(user?.role).toBe("user");
    expect(user?.isStaff).toBe(false);
    expect(user?.isAdmin).toBe(false);
    expect(user?.isSuperAdmin).toBe(false);
  });

  it("5. Blocked user -> 403", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "blocked-user-1",
          email: "blocked@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "blocked-user-1",
          role: "user",
          isBlocked: true,
        },
      }),
    };

    const mockRes = createMockRes();
    const user = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer valid.blocked.token" } },
      mockRes.res,
      deps
    );
    expect(user).toBeNull();
    expect(mockRes.getStatusCode()).toBe(403);
    expect(mockRes.getJsonBody()?.code).toBe("USER_BLOCKED");
  });

  it("6. Missing user document -> fail-closed (403, never grants default privileged role)", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "missing-doc-uid",
          email: "mdzosimuddin31@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async () => ({
        exists: false,
        data: null,
      }),
    };

    const mockRes = createMockRes();
    const user = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer valid.missingdoc.token" } },
      mockRes.res,
      deps
    );
    expect(user).toBeNull();
    expect(mockRes.getStatusCode()).toBe(403);
    expect(mockRes.getJsonBody()?.code).toBe("USER_PROFILE_MISSING");
  });

  it("7. Normal user requesting admin or staff access -> 403", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "citizen-202",
          email: "citizen202@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "citizen-202",
          role: "user",
          isBlocked: false,
        },
      }),
    };

    const mockAdminRes = createMockRes();
    const adminCheck = await requireAdminUser(
      { headers: { authorization: "Bearer valid.citizen.token" } },
      mockAdminRes.res,
      deps
    );
    expect(adminCheck).toBeNull();
    expect(mockAdminRes.getStatusCode()).toBe(403);
    expect(mockAdminRes.getJsonBody()?.code).toBe("INSUFFICIENT_ROLE");

    const mockStaffRes = createMockRes();
    const staffCheck = await requireStaffUser(
      { headers: { authorization: "Bearer valid.citizen.token" } },
      mockStaffRes.res,
      deps
    );
    expect(staffCheck).toBeNull();
    expect(mockStaffRes.getStatusCode()).toBe(403);
    expect(mockStaffRes.getJsonBody()?.code).toBe("INSUFFICIENT_ROLE");
  });

  it("8. Authorized staff -> allowed for staff endpoints, denied for admin-only endpoints", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "moderator-1",
          email: "mod@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "moderator-1",
          role: "moderator",
          isBlocked: false,
        },
      }),
    };

    const mockStaffRes = createMockRes();
    const staffUser = await requireStaffUser(
      { headers: { authorization: "Bearer valid.mod.token" } },
      mockStaffRes.res,
      deps
    );
    expect(staffUser).not.toBeNull();
    expect(staffUser?.role).toBe("moderator");
    expect(staffUser?.isStaff).toBe(true);
    expect(staffUser?.isAdmin).toBe(false);

    const mockAdminRes = createMockRes();
    const adminAttempt = await requireAdminUser(
      { headers: { authorization: "Bearer valid.mod.token" } },
      mockAdminRes.res,
      deps
    );
    expect(adminAttempt).toBeNull();
    expect(mockAdminRes.getStatusCode()).toBe(403);
    expect(mockAdminRes.getJsonBody()?.code).toBe("INSUFFICIENT_ROLE");
  });

  it("9. Allowlisted super-admin with verified email -> allowed", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "super-admin-1",
          email: "mdzosimuddin31@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "super-admin-1",
          role: "user", // Even if Firestore says 'user', verified allowlist elevates to 'super_admin'
          isBlocked: false,
        },
      }),
    };

    const mockRes = createMockRes();
    const superAdmin = await requireSuperAdminUser(
      { headers: { authorization: "Bearer valid.superadmin.token" } },
      mockRes.res,
      deps
    );
    expect(superAdmin).not.toBeNull();
    expect(superAdmin?.role).toBe("super_admin");
    expect(superAdmin?.isSuperAdmin).toBe(true);
    expect(superAdmin?.isAdmin).toBe(true);
    expect(superAdmin?.isStaff).toBe(true);
  });

  it("10. Allowlisted super-admin with unverified email -> denied (403)", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "unverified-super-admin",
          email: "mdzosimuddin31@gmail.com",
          email_verified: false,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "unverified-super-admin",
          role: "super_admin",
          isBlocked: false,
        },
      }),
    };

    const mockRes = createMockRes();
    const result = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer unverified.superadmin.token" } },
      mockRes.res,
      deps
    );
    expect(result).toBeNull();
    expect(mockRes.getStatusCode()).toBe(403);
    expect(mockRes.getJsonBody()?.code).toBe("SUPER_ADMIN_EMAIL_NOT_VERIFIED");
  });

  it("11. Synthetic phone-auth user (@puthiadiary.com / @ourputhia.com) -> normal role allowed, privileged role denied", async () => {
    const normalPhoneDeps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "phone-user-1",
          email: "01712345678@puthiadiary.com",
          email_verified: false,
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "phone-user-1",
          phone: "01712345678",
          role: "user",
          isBlocked: false,
        },
      }),
    };

    const mockRes1 = createMockRes();
    const phoneUser = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer valid.phone.token" } },
      mockRes1.res,
      normalPhoneDeps
    );
    expect(phoneUser).not.toBeNull();
    expect(phoneUser?.uid).toBe("phone-user-1");
    expect(phoneUser?.role).toBe("user");
    expect(phoneUser?.isSyntheticPhoneAccount).toBe(true);
    expect(phoneUser?.emailVerified).toBe(false);

    // If a synthetic phone account somehow has a privileged role in Firestore (e.g., admin@puthiadiary.com), deny it
    const escalatedPhoneDeps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "phone-escalated-1",
          email: "admin@puthiadiary.com",
          email_verified: true, // Even if token claims true, synthetic phone email cannot hold privileged role
        }),
      getUserProfileDoc: async () => ({
        exists: true,
        data: {
          uid: "phone-escalated-1",
          role: "super_admin",
          isBlocked: false,
        },
      }),
    };

    const mockRes2 = createMockRes();
    const escalatedAttempt = await requireAuthenticatedUser(
      { headers: { authorization: "Bearer escalated.phone.token" } },
      mockRes2.res,
      escalatedPhoneDeps
    );
    expect(escalatedAttempt).toBeNull();
    expect(mockRes2.getStatusCode()).toBe(403);
    expect(mockRes2.getJsonBody()?.code).toBe("SYNTHETIC_PHONE_PRIVILEGE_DENIED");
  });

  it("12. Client-supplied fake role / UID / flags -> completely ignored", async () => {
    const deps: ServerAuthDependencies = {
      verifyIdToken: async () =>
        makeDecodedToken({
          uid: "real-user-uid",
          email: "normal@gmail.com",
          email_verified: true,
        }),
      getUserProfileDoc: async (uid) => {
        expect(uid).toBe("real-user-uid");
        return {
          exists: true,
          data: {
            uid: "real-user-uid",
            role: "user",
            isBlocked: false,
          },
        };
      },
    };

    const spoofedReq = {
      headers: {
        authorization: "Bearer valid.normal.token",
        "x-user-role": "super_admin",
        "x-is-admin": "true",
        "x-uid": "spoofed-admin-uid",
      },
      body: {
        uid: "spoofed-admin-uid",
        role: "super_admin",
        isAdmin: true,
        isSuperAdmin: true,
      },
      query: {
        role: "super_admin",
      },
    };

    const user = await authenticateServerRequest(spoofedReq, deps);
    expect(user.uid).toBe("real-user-uid");
    expect(user.role).toBe("user");
    expect(user.isAdmin).toBe(false);
    expect(user.isSuperAdmin).toBe(false);
    expect(user.isStaff).toBe(false);

    const mockAdminRes = createMockRes();
    const adminAttempt = await requireAdminUser(
      spoofedReq,
      mockAdminRes.res,
      deps
    );
    expect(adminAttempt).toBeNull();
    expect(mockAdminRes.getStatusCode()).toBe(403);
    expect(mockAdminRes.getJsonBody()?.code).toBe("INSUFFICIENT_ROLE");
  });

  it("Phase 1B Regression: firebaseAdmin helpers remain intact", () => {
    const status = getFirebaseAdminStatus({ NODE_ENV: "development" });
    expect(status.projectId).toBe("our-puthia-45c6e");
    expect(status.databaseId).toBe("(default)");
    expect(SUPER_ADMIN_EMAIL_ALLOWLIST.has("mdzosimuddin31@gmail.com")).toBe(true);
    expect(SUPER_ADMIN_EMAIL_ALLOWLIST.has("mdzosimuddin47@gmail.com")).toBe(false);
    expect(SUPER_ADMIN_EMAIL_ALLOWLIST.has("josimuddinadds@gmail.com")).toBe(false);
    expect(isSyntheticPhoneAuthEmail("01712345678@puthiadiary.com")).toBe(true);
    expect(isSyntheticPhoneAuthEmail("01712345678@ourputhia.com")).toBe(true);
  });
});
