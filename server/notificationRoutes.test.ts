import { describe, it, expect, beforeEach } from "vitest";
import type express from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import type { ServerAuthDependencies } from "./authMiddleware.ts";
import {
  handleNotificationDispatch,
  handleAdminNotificationBroadcast,
  clearNotificationIdempotencyCacheForTests,
  type NotificationStoreAdapter,
  type ServerNotificationRecord,
  type PaginatedUserDoc,
} from "./notificationRoutes.ts";

interface MockResponse {
  statusCode: number;
  body: any;
  status: (code: number) => {
    json: (payload: any) => void;
  };
}

function createMockResponse(): MockResponse & Pick<express.Response, "status"> {
  const res: MockResponse = {
    statusCode: 200,
    body: null,
    status(code: number) {
      res.statusCode = code;
      return {
        json(payload: any) {
          res.body = payload;
        },
      };
    },
  };
  return res as unknown as MockResponse & Pick<express.Response, "status">;
}

function makeDecodedToken(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    aud: "our-puthia-45c6e",
    auth_time: 1700000000,
    exp: 1900000000,
    iat: 1700000000,
    iss: "https://securetoken.google.com/our-puthia-45c6e",
    sub: overrides.uid ?? "user_sender",
    uid: overrides.uid ?? "user_sender",
    email: overrides.email ?? "sender@example.com",
    email_verified: overrides.email_verified ?? true,
    firebase: {
      identities: {},
      sign_in_provider: "password",
    },
    ...overrides,
  } as DecodedIdToken;
}

class InMemoryNotificationTestHarness {
  public users = new Map<string, Record<string, unknown>>();
  public pairBlocks = new Set<string>();
  public prefs = new Map<string, Record<string, unknown>>();
  public notifications = new Map<string, ServerNotificationRecord>();
  public auditLogs: Array<{ id: string; data: Record<string, unknown> }> = [];
  public tokens = new Map<string, DecodedIdToken>();
  public saveNotificationCallCount = 0;
  public listUsersPageCalls: Array<{ pageSize: number; cursorId?: string | null }> = [];

  constructor() {
    // Default users
    this.users.set("user_sender", {
      displayName: "রহিম উদ্দিন",
      photoURL: "https://example.com/rahim.png",
      role: "user",
      status: "active",
      isBlocked: false,
    });
    this.users.set("user_recipient", {
      displayName: "করিম শেখ",
      photoURL: "https://example.com/karim.png",
      role: "user",
      status: "active",
      isBlocked: false,
    });
    this.users.set("user_blocked_sender", {
      displayName: "ব্লকড সেন্ডার",
      role: "user",
      status: "suspended",
      isBlocked: true,
    });
    this.users.set("user_blocked_recipient", {
      displayName: "ব্লকড রিসিপিয়েন্ট",
      role: "user",
      status: "banned",
      isBanned: true,
    });
    this.users.set("staff_moderator", {
      displayName: "মডারেটর সাব্বির",
      role: "moderator",
      status: "active",
      isBlocked: false,
    });

    this.tokens.set(
      "token_sender",
      makeDecodedToken({ uid: "user_sender", email: "sender@example.com" })
    );
    this.tokens.set(
      "token_blocked_sender",
      makeDecodedToken({ uid: "user_blocked_sender", email: "blocked@example.com" })
    );
    this.tokens.set(
      "token_staff",
      makeDecodedToken({ uid: "staff_moderator", email: "mod@example.com", email_verified: true })
    );
  }

  public getAuthDeps(): ServerAuthDependencies {
    return {
      verifyIdToken: async (token: string) => {
        const decoded = this.tokens.get(token);
        if (!decoded) {
          const err = new Error("Invalid ID token") as Error & { code?: string };
          err.code = "auth/argument-error";
          throw err;
        }
        return decoded;
      },
      getUserProfileDoc: async (uid: string) => {
        const data = this.users.get(uid);
        return {
          exists: Boolean(data),
          data: data ?? null,
        };
      },
    };
  }

  public getStoreAdapter(): NotificationStoreAdapter {
    return {
      getUserDoc: async (uid: string) => {
        const data = this.users.get(uid);
        return {
          exists: Boolean(data),
          data: data ?? null,
        };
      },
      isPairBlocked: async (uidA: string, uidB: string) => {
        return (
          this.pairBlocks.has(`${uidA}_${uidB}`) ||
          this.pairBlocks.has(`${uidB}_${uidA}`)
        );
      },
      getNotificationPreferences: async (uid: string) => {
        return this.prefs.get(uid) ?? null;
      },
      getNotificationById: async (notifId: string) => {
        return this.notifications.get(notifId) ?? null;
      },
      saveNotification: async (record: ServerNotificationRecord) => {
        this.saveNotificationCallCount += 1;
        this.notifications.set(record.id, { ...record });
      },
      saveNotificationBatch: async (records: ServerNotificationRecord[]) => {
        for (const r of records) {
          this.saveNotificationCallCount += 1;
          this.notifications.set(r.id, { ...r });
        }
      },
      listUsersPage: async ({ pageSize, cursorId }) => {
        this.listUsersPageCalls.push({ pageSize, cursorId });
        const sortedIds = Array.from(this.users.keys()).sort();
        let startIndex = 0;
        if (cursorId) {
          const idx = sortedIds.indexOf(cursorId);
          startIndex = idx >= 0 ? idx + 1 : sortedIds.length;
        }
        const slice = sortedIds.slice(startIndex, startIndex + pageSize);
        return slice.map(
          (id): PaginatedUserDoc => ({
            id,
            data: this.users.get(id) ?? {},
          })
        );
      },
      saveBroadcastAuditLog: async (auditEntry: Record<string, unknown>) => {
        const id = `audit_${this.auditLogs.length + 1}`;
        this.auditLogs.push({ id, data: auditEntry });
        return id;
      },
    };
  }

  public markNotificationRead(notifId: string, recipientUid: string, readState: boolean): boolean {
    const existing = this.notifications.get(notifId);
    if (!existing || existing.recipientId !== recipientUid) {
      return false;
    }
    this.notifications.set(notifId, {
      ...existing,
      read: readState,
      isRead: readState,
    });
    return true;
  }
}

describe("Phase 1D Secure Notification Backend Routes", () => {
  let harness: InMemoryNotificationTestHarness;

  beforeEach(() => {
    clearNotificationIdempotencyCacheForTests();
    harness = new InMemoryNotificationTestHarness();
  });

  // 1. unauthenticated dispatch → 401
  it("1. rejects unauthenticated notification dispatch with 401", async () => {
    const res = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: {},
        body: {
          recipientId: "user_recipient",
          type: "comment",
          targetId: "post_101",
          targetType: "post",
          message: "চমৎকার পোস্ট!",
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe("MISSING_BEARER_TOKEN");
    expect(harness.notifications.size).toBe(0);
  });

  // 2. blocked sender → denied
  it("2. denies notification dispatch when the sender account is blocked/suspended (403)", async () => {
    const res = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_blocked_sender" },
        body: {
          recipientId: "user_recipient",
          type: "comment",
          targetId: "post_101",
          targetType: "post",
          message: "আমি ব্লকড ইউজার",
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("USER_BLOCKED");
    expect(harness.notifications.size).toBe(0);
  });

  // 3. blocked recipient → denied
  it("3. denies notification dispatch when recipient account is blocked OR recipient has blocked sender (403)", async () => {
    // 3a. Account-blocked recipient
    const resAccountBlocked = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_blocked_recipient",
          type: "comment",
          targetId: "post_101",
          targetType: "post",
          message: "হ্যালো",
        },
      },
      resAccountBlocked,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );
    expect(resAccountBlocked.statusCode).toBe(403);
    expect(resAccountBlocked.body.code).toBe("RECIPIENT_BLOCKED");

    // 3b. User-to-user block relationship (recipient blocked sender)
    harness.pairBlocks.add("user_recipient_user_sender");
    const resPairBlocked = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "comment",
          targetId: "post_102",
          targetType: "post",
          message: "হ্যালো",
        },
      },
      resPairBlocked,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );
    expect(resPairBlocked.statusCode).toBe(403);
    expect(resPairBlocked.body.code).toBe("RECIPIENT_BLOCKED");
    expect(harness.notifications.size).toBe(0);
  });

  // 4. unauthorized broadcast → 403
  it("4. rejects broadcast attempt from non-staff authenticated user with 403", async () => {
    const res = createMockResponse();
    await handleAdminNotificationBroadcast(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          title: "ভুয়া অ্যাডমিন ঘোষণা",
          message: "আমি সাধারণ ইউজার হয়ে ব্রডকাস্ট করার চেষ্টা করছি",
          priority: "high",
          targetAudience: "all",
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("INSUFFICIENT_ROLE");
    expect(harness.notifications.size).toBe(0);
  });

  // 5. authorized staff broadcast → allowed
  it("5. allows authorized staff user to broadcast notifications to eligible users", async () => {
    const res = createMockResponse();
    await handleAdminNotificationBroadcast(
      {
        headers: { authorization: "Bearer token_staff" },
        body: {
          title: "জরুরি টুর্নামেন্ট আপডেট",
          message: "আজ বিকাল ৪টায় ফাইনাল ম্যাচ অনুষ্ঠিত হবে।",
          priority: "high",
          targetAudience: "all",
          reason: "Match day announcement",
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    // Active users in harness: user_sender, user_recipient, staff_moderator (blocked users are skipped)
    expect(res.body.deliveredCount).toBe(3);
    expect(harness.notifications.size).toBe(3);
    expect(harness.auditLogs.length).toBe(1);
    expect(harness.auditLogs[0].data.adminId).toBe("staff_moderator");
  });

  // 6. client-supplied fake UID/role → ignored
  it("6. ignores client-supplied fake uid, actorId, senderId, role, and read flags", async () => {
    const res = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          uid: "spoofed_super_admin_uid",
          actorId: "spoofed_actor_uid",
          senderId: "spoofed_sender_uid",
          actorName: "Spoofed Super Admin",
          role: "super_admin",
          isAdmin: true,
          read: true,
          isRead: true,
          type: "reaction",
          targetId: "post_500",
          targetType: "post",
          message: "আপনার পোস্টে রিয়্যাক্ট করেছেন।",
          actionData: {
            postId: "post_500",
            uid: "spoofed_uid",
            role: "super_admin",
            isSuperAdmin: true,
          },
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(201);
    const created: ServerNotificationRecord = res.body.notification;
    expect(created.actorId).toBe("user_sender");
    expect(created.senderId).toBe("user_sender");
    expect(created.actorName).toBe("রহিম উদ্দিন"); // Authoritative name from users/user_sender
    expect(created.read).toBe(false);
    expect(created.isRead).toBe(false);
    expect(created.actionData.uid).toBeUndefined();
    expect(created.actionData.role).toBeUndefined();
    expect(created.actionData.isSuperAdmin).toBeUndefined();
    expect(created.actionData.postId).toBe("post_500");
  });

  // 7. notification preference opt-out → respected
  it("7. respects recipient notification preference opt-out while keeping security_alert locked on", async () => {
    harness.prefs.set("user_recipient", {
      comments: false,
      securityAlerts: false, // Even if someone wrote false in DB, security_alert is locked ON
    });

    // 7a. Opted-out comment notification -> skipped
    const resComment = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "comment",
          targetId: "post_700",
          targetType: "post",
          message: "নতুন কমেন্ট",
        },
      },
      resComment,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(resComment.statusCode).toBe(200);
    expect(resComment.body.status).toBe("skipped");
    expect(resComment.body.skippedReason).toBe("PREFERENCE_OPT_OUT");
    expect(harness.notifications.size).toBe(0);

    // 7b. Security alert by staff to same recipient -> cannot be opted out
    const resSec = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_staff" },
        body: {
          recipientId: "user_recipient",
          type: "security_alert",
          targetId: "user_recipient",
          targetType: "system",
          message: "নিরাপত্তা সতর্কতা: নতুন ডিভাইস থেকে লগইন",
        },
      },
      resSec,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(resSec.statusCode).toBe(201);
    expect(resSec.body.status).toBe("sent");
    expect(harness.notifications.size).toBe(1);
  });

  // 8. malformed payload → 400
  it("8. rejects malformed payloads and pseudo-recipients with 400", async () => {
    // 8a. Missing message
    const resMissingMsg = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "comment",
          message: "   ",
        },
      },
      resMissingMsg,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );
    expect(resMissingMsg.statusCode).toBe(400);
    expect(resMissingMsg.body.code).toBe("INVALID_MESSAGE");

    // 8b. Pseudo-recipient 'guest' or 'all_community_users'
    const resGuest = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "all_community_users",
          type: "comment",
          message: "হ্যালো",
        },
      },
      resGuest,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );
    expect(resGuest.statusCode).toBe(400);
    expect(resGuest.body.code).toBe("INVALID_RECIPIENT");

    // 8c. Invalid notification type
    const resBadType = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "hack_admin_wallet",
          message: "হ্যালো",
        },
      },
      resBadType,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );
    expect(resBadType.statusCode).toBe(400);
    expect(resBadType.body.code).toBe("INVALID_NOTIFICATION_TYPE");
  });

  // 9. oversized payload → rejected
  it("9. rejects oversized payloads (>16KB) and overlong fields", async () => {
    const resOversized = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "comment",
          message: "ক".repeat(18000),
        },
      },
      resOversized,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(resOversized.statusCode).toBe(413);
    expect(resOversized.body.code).toBe("PAYLOAD_TOO_LARGE");
    expect(harness.notifications.size).toBe(0);
  });

  // 10. duplicate request → safe
  it("10. handles duplicate requests and retries idempotently without creating duplicate documents", async () => {
    const fixedNow = 1710000000000;
    const reqPayload = {
      headers: { authorization: "Bearer token_sender" },
      body: {
        recipientId: "user_recipient",
        type: "reaction",
        targetId: "post_999",
        targetType: "post",
        message: "আপনার পোস্টে লাইক দিয়েছেন।",
        idempotencyKey: "req_unique_999",
      },
    };

    const resFirst = createMockResponse();
    await handleNotificationDispatch(reqPayload, resFirst, {
      authDeps: harness.getAuthDeps(),
      store: harness.getStoreAdapter(),
      nowMs: () => fixedNow,
    });

    expect(resFirst.statusCode).toBe(201);
    expect(resFirst.body.duplicated).toBe(false);
    expect(harness.saveNotificationCallCount).toBe(1);

    const resRetry = createMockResponse();
    await handleNotificationDispatch(reqPayload, resRetry, {
      authDeps: harness.getAuthDeps(),
      store: harness.getStoreAdapter(),
      nowMs: () => fixedNow + 2000,
    });

    expect(resRetry.statusCode).toBe(200);
    expect(resRetry.body.status).toBe("duplicate");
    expect(resRetry.body.duplicated).toBe(true);
    expect(resRetry.body.notification.id).toBe(resFirst.body.notification.id);
    expect(harness.saveNotificationCallCount).toBe(1);
    expect(harness.notifications.size).toBe(1);
  });

  // 11. pagination → correct
  it("11. paginates broadcast recipients across multiple pages and skips pseudo-recipients, blocked users, and opted-out users", async () => {
    harness.users.clear();
    harness.users.set("staff_moderator", {
      displayName: "Moderator",
      role: "moderator",
      status: "active",
    });
    harness.users.set("guest", {
      displayName: "Pseudo Guest",
      role: "user",
      status: "active",
    });
    harness.users.set("all_community_users", {
      displayName: "Pseudo All",
      role: "user",
      status: "active",
    });
    harness.users.set("u_01", { displayName: "User 1", role: "user", status: "active" });
    harness.users.set("u_02", { displayName: "User 2", role: "user", status: "active" });
    harness.users.set("u_03_opted_out", { displayName: "User 3", role: "user", status: "active" });
    harness.users.set("u_04_blocked", {
      displayName: "User 4 Blocked",
      role: "user",
      status: "suspended",
      isBlocked: true,
    });
    harness.users.set("u_05", { displayName: "User 5", role: "user", status: "active" });

    // Opt out u_03_opted_out from system notifications
    harness.prefs.set("u_03_opted_out", {
      inAppBannerEnabled: false,
      pushEnabled: false,
    });

    const res = createMockResponse();
    await handleAdminNotificationBroadcast(
      {
        headers: { authorization: "Bearer token_staff" },
        body: {
          title: "বহু-পৃষ্ঠা ব্রডকাস্ট পরীক্ষা",
          message: "পেজিনেশন যাচাই করা হচ্ছে।",
          priority: "high",
          targetAudience: "all",
          pageSize: 2,
          maxPages: 10,
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    // 8 total docs in users map, pageSize=2 -> 4 pages processed (+ 1 empty check or exact break)
    expect(res.body.pagesProcessed).toBeGreaterThanOrEqual(4);
    expect(harness.listUsersPageCalls.length).toBeGreaterThanOrEqual(4);
    expect(harness.listUsersPageCalls[0]).toEqual({ pageSize: 2, cursorId: null });
    expect(harness.listUsersPageCalls[1].cursorId).toBeTruthy();

    // Eligible recipients: staff_moderator, u_01, u_02, u_05 (4 users)
    // Excluded: guest, all_community_users, u_03_opted_out, u_04_blocked
    expect(res.body.deliveredCount).toBe(4);
    expect(res.body.skippedCount).toBe(4);

    const recipientSet = new Set(
      Array.from(harness.notifications.values()).map((n) => n.recipientId)
    );
    expect(recipientSet.has("u_01")).toBe(true);
    expect(recipientSet.has("u_02")).toBe(true);
    expect(recipientSet.has("u_05")).toBe(true);
    expect(recipientSet.has("guest")).toBe(false);
    expect(recipientSet.has("all_community_users")).toBe(false);
    expect(recipientSet.has("u_03_opted_out")).toBe(false);
    expect(recipientSet.has("u_04_blocked")).toBe(false);
  });

  // 12. existing notification read/unread → preserved
  it("12. preserves notification read/unread state lifecycle on dispatched notifications", async () => {
    const res = createMockResponse();
    await handleNotificationDispatch(
      {
        headers: { authorization: "Bearer token_sender" },
        body: {
          recipientId: "user_recipient",
          type: "friend_request",
          targetId: "user_sender",
          targetType: "user",
          message: "আপনাকে বন্ধুত্বের অনুরোধ পাঠিয়েছেন।",
        },
      },
      res,
      {
        authDeps: harness.getAuthDeps(),
        store: harness.getStoreAdapter(),
      }
    );

    expect(res.statusCode).toBe(201);
    const notifId = res.body.notification.id;
    const initial = harness.notifications.get(notifId)!;
    expect(initial.read).toBe(false);
    expect(initial.isRead).toBe(false);
    expect(initial.userId).toBe("user_recipient");
    expect(initial.recipientId).toBe("user_recipient");

    // Mark as read by recipient
    const markedRead = harness.markNotificationRead(notifId, "user_recipient", true);
    expect(markedRead).toBe(true);
    expect(harness.notifications.get(notifId)?.read).toBe(true);
    expect(harness.notifications.get(notifId)?.isRead).toBe(true);

    // Mark back as unread by recipient
    const markedUnread = harness.markNotificationRead(notifId, "user_recipient", false);
    expect(markedUnread).toBe(true);
    expect(harness.notifications.get(notifId)?.read).toBe(false);
    expect(harness.notifications.get(notifId)?.isRead).toBe(false);
  });
});
