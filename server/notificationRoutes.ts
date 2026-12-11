/**
 * Server-Only Notification Dispatch & Admin Broadcast Routes (Phase 1D)
 *
 * Security Guarantees:
 * 1. Runs exclusively on the server (throws in browser context).
 * 2. Authenticates `POST /api/notifications/dispatch` via `requireAuthenticatedUser`.
 * 3. Authenticates `POST /api/admin/notifications/broadcast` via `requireStaffUser`.
 * 4. Never trusts client-supplied `uid`, `actorId`, `senderId`, `role`, `isAdmin`, or `recipientIds`.
 * 5. Enforces payload size and field length limits.
 * 6. Enforces server-side sender & recipient block checks (`users/{uid}`, `user_blocks`, `blocks`).
 * 7. Enforces server-side recipient notification preferences (`notification_preferences/{uid}`).
 * 8. Never creates notifications for pseudo-recipients (`guest`, `all_community_users`).
 * 9. Uses cursor-paginated recipient selection and bounded batch writes for broadcasts.
 * 10. Provides idempotent handling for duplicate requests and retries.
 * 11. Never leaks secrets or stack traces in error responses, and never reports false success.
 */

import crypto from "crypto";
import type express from "express";
import { getAdminFirestore } from "./firebaseAdmin.ts";
import {
  requireAuthenticatedUser,
  requireStaffUser,
  type AuthenticatedServerUser,
  type ServerAuthDependencies,
} from "./authMiddleware.ts";

export type CanonicalNotificationType =
  | "reaction"
  | "comment"
  | "reply"
  | "mention"
  | "follow"
  | "friend_request"
  | "friend_request_accepted"
  | "post_share"
  | "message"
  | "group_activity"
  | "page_activity"
  | "story_interaction"
  | "reel_interaction"
  | "live"
  | "event"
  | "marketplace"
  | "moderation"
  | "security_alert"
  | "system_notification";

export type NotificationPriority = "critical" | "high" | "normal" | "low";

export type NotificationTargetType =
  | "post"
  | "comment"
  | "reply"
  | "story"
  | "reel"
  | "user"
  | "group"
  | "page"
  | "message"
  | "marketplace_item"
  | "system"
  | "live"
  | "event";

export type BroadcastTargetAudience =
  | "all"
  | "verified"
  | "moderators"
  | "citizens"
  | "business"
  | "donors"
  | "premium";

export interface ServerNotificationRecord {
  id: string;
  recipientId: string;
  userId: string;
  actorId: string;
  senderId: string;
  actorName: string;
  senderName: string;
  actorAvatar: string;
  senderAvatar: string;
  type: CanonicalNotificationType;
  targetId: string;
  targetType: NotificationTargetType;
  title: string;
  message: string;
  priority: NotificationPriority;
  read: boolean;
  isRead: boolean;
  isPinned: boolean;
  isSaved: boolean;
  groupKey: string;
  batchCount: number;
  createdAt: string;
  expiresAt: string;
  deliveryChannels: Array<"in_app" | "push" | "banner" | "sound">;
  status: "sent";
  actionData: Record<string, unknown>;
}

export interface PaginatedUserDoc {
  id: string;
  data: Record<string, unknown>;
}

export interface NotificationStoreAdapter {
  getUserDoc: (uid: string) => Promise<{ exists: boolean; data: Record<string, unknown> | null }>;
  isPairBlocked: (uidA: string, uidB: string) => Promise<boolean>;
  getNotificationPreferences: (uid: string) => Promise<Record<string, unknown> | null>;
  getNotificationById: (notifId: string) => Promise<ServerNotificationRecord | null>;
  saveNotification: (record: ServerNotificationRecord) => Promise<void>;
  saveNotificationBatch: (records: ServerNotificationRecord[]) => Promise<void>;
  listUsersPage: (params: {
    pageSize: number;
    cursorId?: string | null;
  }) => Promise<PaginatedUserDoc[]>;
  saveBroadcastAuditLog: (auditEntry: Record<string, unknown>) => Promise<string>;
}

export interface NotificationRouteDependencies {
  authDeps?: ServerAuthDependencies;
  store?: NotificationStoreAdapter;
  nowMs?: () => number;
}

const MAX_PAYLOAD_BYTES = 16 * 1024; // 16 KB
const MAX_TITLE_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_ID_LENGTH = 128;
const MAX_TARGET_ID_LENGTH = 256;
const MAX_ACTOR_NAME_LENGTH = 120;
const MAX_URL_LENGTH = 2048;
const MAX_ACTION_DATA_KEYS = 25;
const MAX_ACTION_DATA_BYTES = 4096;
const DEFAULT_BROADCAST_PAGE_SIZE = 100;
const MAX_BROADCAST_PAGE_SIZE = 200;
const DEFAULT_BROADCAST_MAX_PAGES = 20;
const MAX_BROADCAST_MAX_PAGES = 50;
const WRITE_BATCH_CHUNK_SIZE = 200;
const DEDUP_WINDOW_MS = 30 * 1000; // 30s window for content-based duplicate protection

const FORBIDDEN_PSEUDO_RECIPIENTS: ReadonlySet<string> = new Set([
  "guest",
  "all_community_users",
  "anonymous",
  "system_test_user",
  "null",
  "undefined",
]);

const VALID_PRIORITIES: ReadonlySet<NotificationPriority> = new Set([
  "critical",
  "high",
  "normal",
  "low",
]);

const VALID_TARGET_TYPES: ReadonlySet<NotificationTargetType> = new Set([
  "post",
  "comment",
  "reply",
  "story",
  "reel",
  "user",
  "group",
  "page",
  "message",
  "marketplace_item",
  "system",
  "live",
  "event",
]);

const VALID_BROADCAST_AUDIENCES: ReadonlySet<BroadcastTargetAudience> = new Set([
  "all",
  "verified",
  "moderators",
  "citizens",
  "business",
  "donors",
  "premium",
]);

const CANONICAL_NOTIFICATION_TYPES: ReadonlySet<CanonicalNotificationType> = new Set([
  "reaction",
  "comment",
  "reply",
  "mention",
  "follow",
  "friend_request",
  "friend_request_accepted",
  "post_share",
  "message",
  "group_activity",
  "page_activity",
  "story_interaction",
  "reel_interaction",
  "live",
  "event",
  "marketplace",
  "moderation",
  "security_alert",
  "system_notification",
]);

const LEGACY_TYPE_ALIASES: Readonly<Record<string, CanonicalNotificationType>> = {
  like: "reaction",
  comment_reaction: "reaction",
  story_reaction: "story_interaction",
  comment_reply: "reply",
  comment_mention: "mention",
  story_mention: "mention",
  chat_message: "message",
  story_reply: "message",
  friend_accept: "friend_request_accepted",
  share: "post_share",
  live_start: "live",
  system: "system_notification",
  announcement: "system_notification",
  alert: "system_notification",
  football_match: "system_notification",
  adda: "system_notification",
  Adda: "system_notification",
};

const PRIVILEGED_ACTION_DATA_KEYS: ReadonlySet<string> = new Set([
  "uid",
  "role",
  "isAdmin",
  "isSuperAdmin",
  "isStaff",
  "actorId",
  "senderId",
  "recipientId",
  "userId",
  "__proto__",
  "constructor",
  "prototype",
]);

// Bounded in-memory idempotency cache to complement deterministic Firestore IDs
const recentIdempotencyCache = new Map<
  string,
  { expiresAtMs: number; record: ServerNotificationRecord }
>();

const recentBroadcastIdempotencyCache = new Map<
  string,
  {
    expiresAtMs: number;
    response: {
      success: true;
      duplicated: boolean;
      broadcastId: string;
      deliveredCount: number;
      skippedCount: number;
      pagesProcessed: number;
      auditId: string;
    };
  }
>();

export function clearNotificationIdempotencyCacheForTests(): void {
  recentIdempotencyCache.clear();
  recentBroadcastIdempotencyCache.clear();
}

function assertServerContext(): void {
  if (typeof window !== "undefined") {
    throw new Error("Notification server routes must never execute in a browser context.");
  }
}

function createDefaultStoreAdapter(): NotificationStoreAdapter {
  const db = getAdminFirestore();

  return {
    getUserDoc: async (uid: string) => {
      const snap = await db.collection("users").doc(uid).get();
      return {
        exists: snap.exists,
        data: snap.exists ? ((snap.data() as Record<string, unknown>) ?? {}) : null,
      };
    },

    isPairBlocked: async (uidA: string, uidB: string) => {
      const [ub1, ub2, b1, b2] = await Promise.all([
        db.collection("user_blocks").doc(`${uidA}_${uidB}`).get(),
        db.collection("user_blocks").doc(`${uidB}_${uidA}`).get(),
        db.collection("blocks").doc(`${uidA}_${uidB}`).get(),
        db.collection("blocks").doc(`${uidB}_${uidA}`).get(),
      ]);

      const isActiveBlockDoc = (snap: FirebaseFirestore.DocumentSnapshot): boolean => {
        if (!snap.exists) return false;
        const d = snap.data() as Record<string, unknown> | undefined;
        if (!d) return true;
        if (d.status === "unblocked" || d.active === false) return false;
        return true;
      };

      return (
        isActiveBlockDoc(ub1) ||
        isActiveBlockDoc(ub2) ||
        isActiveBlockDoc(b1) ||
        isActiveBlockDoc(b2)
      );
    },

    getNotificationPreferences: async (uid: string) => {
      const snap = await db.collection("notification_preferences").doc(uid).get();
      if (!snap.exists) return null;
      return (snap.data() as Record<string, unknown>) ?? null;
    },

    getNotificationById: async (notifId: string) => {
      const snap = await db.collection("notifications").doc(notifId).get();
      if (!snap.exists) return null;
      return {
        id: snap.id,
        ...(snap.data() as Omit<ServerNotificationRecord, "id">),
      };
    },

    saveNotification: async (record: ServerNotificationRecord) => {
      const { id, ...rest } = record;
      await db.collection("notifications").doc(id).set(rest);
    },

    saveNotificationBatch: async (records: ServerNotificationRecord[]) => {
      for (let i = 0; i < records.length; i += WRITE_BATCH_CHUNK_SIZE) {
        const chunk = records.slice(i, i + WRITE_BATCH_CHUNK_SIZE);
        const batch = db.batch();
        for (const rec of chunk) {
          const { id, ...rest } = rec;
          batch.set(db.collection("notifications").doc(id), rest);
        }
        await batch.commit();
      }
    },

    listUsersPage: async ({ pageSize, cursorId }) => {
      let queryRef: FirebaseFirestore.Query = db
        .collection("users")
        .orderBy("__name__")
        .limit(pageSize);

      if (cursorId) {
        queryRef = queryRef.startAfter(cursorId);
      }

      const snap = await queryRef.get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: (d.data() as Record<string, unknown>) ?? {},
      }));
    },

    saveBroadcastAuditLog: async (auditEntry: Record<string, unknown>) => {
      const docRef = await db.collection("notification_audit_logs").add(auditEntry);
      return docRef.id;
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function measurePayloadBytes(body: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(body ?? {}), "utf8");
  } catch {
    return MAX_PAYLOAD_BYTES + 1;
  }
}

export function normalizeNotificationType(rawType: unknown): CanonicalNotificationType | null {
  if (typeof rawType !== "string") return null;
  const trimmed = rawType.trim();
  if (!trimmed) return null;

  if (CANONICAL_NOTIFICATION_TYPES.has(trimmed as CanonicalNotificationType)) {
    return trimmed as CanonicalNotificationType;
  }

  const mapped = LEGACY_TYPE_ALIASES[trimmed] ?? LEGACY_TYPE_ALIASES[trimmed.toLowerCase()];
  return mapped ?? null;
}

export function isUserRecordBlocked(profileData: Record<string, unknown> | null | undefined): boolean {
  if (!profileData) return false;
  if (profileData.isBlocked === true || profileData.isBanned === true) {
    return true;
  }
  const rawStatus =
    typeof profileData.status === "string" ? profileData.status.trim().toLowerCase() : "";
  return rawStatus === "banned" || rawStatus === "suspended" || rawStatus === "blocked";
}

function hasBlockedUserInArray(
  profileData: Record<string, unknown> | null | undefined,
  otherUid: string
): boolean {
  if (!profileData) return false;
  const blockedIds = profileData.blockedUserIds;
  if (Array.isArray(blockedIds) && blockedIds.includes(otherUid)) {
    return true;
  }
  const blockedUsers = profileData.blockedUsers;
  if (Array.isArray(blockedUsers) && blockedUsers.includes(otherUid)) {
    return true;
  }
  return false;
}

export function isNotificationAllowedByPreferences(
  type: CanonicalNotificationType,
  priority: NotificationPriority,
  prefs: Record<string, unknown> | null | undefined
): boolean {
  // Security alerts can never be disabled
  if (type === "security_alert") {
    return true;
  }

  if (!prefs) {
    return true;
  }

  switch (type) {
    case "reaction":
      return prefs.reactions !== false;
    case "comment":
      return prefs.comments !== false;
    case "reply":
      return prefs.replies !== false;
    case "friend_request":
    case "friend_request_accepted":
      return prefs.friendRequests !== false;
    case "follow":
      return prefs.followers !== false;
    case "mention":
      return prefs.mentions !== false;
    case "message":
      return prefs.messages !== false;
    case "group_activity":
      return prefs.groups !== false;
    case "page_activity":
      return prefs.pages !== false;
    case "marketplace":
      return prefs.marketplace !== false;
    case "story_interaction":
    case "reel_interaction":
      return prefs.storiesAndReels !== false;
    case "live":
      return prefs.liveStreams !== false;
    case "event":
      return prefs.events !== false;
    case "moderation":
      return prefs.moderationAlerts !== false;
    case "post_share":
      return prefs.reactions !== false && prefs.comments !== false;
    case "system_notification": {
      if (priority === "critical") return true;
      if (prefs.systemNotifications === false || prefs.announcements === false) {
        return false;
      }
      if (prefs.inAppBannerEnabled === false && prefs.pushEnabled === false) {
        return false;
      }
      return true;
    }
    default:
      return true;
  }
}

function computeDeliveryChannels(
  type: CanonicalNotificationType,
  prefs: Record<string, unknown> | null | undefined
): Array<"in_app" | "push" | "banner" | "sound"> {
  const channels: Array<"in_app" | "push" | "banner" | "sound"> = ["in_app"];
  if (!prefs) {
    return ["in_app", "push", "banner", "sound"];
  }

  if (type === "security_alert") {
    return ["in_app", "push", "banner", "sound"];
  }

  if (prefs.pushEnabled !== false) channels.push("push");
  if (prefs.inAppBannerEnabled !== false) channels.push("banner");
  if (prefs.soundEnabled !== false) channels.push("sound");

  return channels;
}

function defaultTitleForType(type: CanonicalNotificationType): string {
  const titles: Record<CanonicalNotificationType, string> = {
    reaction: "নতুন রিয়েকশন",
    comment: "নতুন কমেন্ট",
    reply: "কমেন্টের রিপ্লাই",
    mention: "আপনাকে মেনশন করা হয়েছে",
    follow: "নতুন ফলোয়ার",
    friend_request: "ফ্রেন্ড রিকোয়েস্ট",
    friend_request_accepted: "ফ্রেন্ড রিকোয়েস্ট গ্রহণ করা হয়েছে",
    post_share: "পোস্ট শেয়ার",
    message: "নতুন মেসেজ",
    group_activity: "গ্রুপ আপডেট",
    page_activity: "পেজ আপডেট",
    story_interaction: "স্টোরি ইন্টারঅ্যাকশন",
    reel_interaction: "রিল ইন্টারঅ্যাকশন",
    live: "লাইভ ভিডিও",
    event: "ইভেন্ট রিমাইন্ডার",
    marketplace: "মার্কেটপ্লেস আপডেট",
    moderation: "মডারেশন অ্যালার্ট",
    security_alert: "নিরাপত্তা সতর্কতা",
    system_notification: "সিস্টেম নোটিফিকেশন",
  };
  return titles[type] || "নতুন নোটিফিকেশন";
}

function sanitizeActionData(
  rawActionData: unknown
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (rawActionData === undefined || rawActionData === null) {
    return { ok: true, data: {} };
  }

  if (!isPlainObject(rawActionData)) {
    return { ok: false, error: "actionData must be a plain object." };
  }

  const keys = Object.keys(rawActionData);
  if (keys.length > MAX_ACTION_DATA_KEYS) {
    return {
      ok: false,
      error: `actionData exceeds maximum allowed keys (${MAX_ACTION_DATA_KEYS}).`,
    };
  }

  const serializedBytes = measurePayloadBytes(rawActionData);
  if (serializedBytes > MAX_ACTION_DATA_BYTES) {
    return {
      ok: false,
      error: `actionData exceeds maximum allowed size (${MAX_ACTION_DATA_BYTES} bytes).`,
    };
  }

  const sanitized: Record<string, unknown> = {};
  for (const key of keys) {
    if (PRIVILEGED_ACTION_DATA_KEYS.has(key)) {
      // Strictly strip privileged or identity-spoofing keys
      continue;
    }
    const val = rawActionData[key];
    if (
      val === null ||
      typeof val === "boolean" ||
      (typeof val === "number" && Number.isFinite(val))
    ) {
      sanitized[key] = val;
    } else if (typeof val === "string") {
      if (val.length > MAX_URL_LENGTH) {
        return {
          ok: false,
          error: `actionData field "${key}" exceeds maximum string length.`,
        };
      }
      sanitized[key] = val;
    } else if (Array.isArray(val)) {
      if (val.length > 20) {
        return {
          ok: false,
          error: `actionData array "${key}" exceeds maximum length.`,
        };
      }
      sanitized[key] = val
        .filter(
          (item) =>
            typeof item === "string" ||
            (typeof item === "number" && Number.isFinite(item)) ||
            typeof item === "boolean"
        )
        .slice(0, 20);
    }
  }

  return { ok: true, data: sanitized };
}

function matchesTargetAudience(
  userData: Record<string, unknown>,
  audience: BroadcastTargetAudience
): boolean {
  switch (audience) {
    case "all":
      return true;
    case "verified":
      return userData.isVerified === true || userData.verified === true;
    case "moderators": {
      const role = typeof userData.role === "string" ? userData.role.trim().toLowerCase() : "";
      return (
        role === "moderator" ||
        role === "admin" ||
        role === "super_admin" ||
        role === "editor" ||
        role === "staff"
      );
    }
    case "citizens": {
      const role = typeof userData.role === "string" ? userData.role.trim().toLowerCase() : "user";
      return role === "user" || role === "citizen" || role === "";
    }
    case "business":
      return (
        userData.accountType === "business" ||
        userData.isMerchant === true ||
        userData.role === "merchant"
      );
    case "donors":
      return Boolean(userData.bloodGroup) || userData.isBloodDonor === true;
    case "premium":
      return userData.isPremium === true || userData.isVerified === true;
    default:
      return true;
  }
}

/**
 * Handler for `POST /api/notifications/dispatch`
 */
export async function handleNotificationDispatch(
  req: { headers?: Record<string, unknown>; body?: unknown },
  res: Pick<express.Response, "status">,
  deps?: NotificationRouteDependencies
): Promise<void> {
  assertServerContext();

  // 1. Authenticate caller via Phase 1C middleware (also checks sender account block status)
  const authUser: AuthenticatedServerUser | null = await requireAuthenticatedUser(
    req,
    res,
    deps?.authDeps
  );
  if (!authUser) {
    return;
  }

  // 2. Enforce payload structure and size constraints
  if (!isPlainObject(req.body)) {
    res.status(400).json({
      error: "Request body must be a valid JSON object.",
      code: "MALFORMED_PAYLOAD",
    });
    return;
  }

  const payloadBytes = measurePayloadBytes(req.body);
  if (payloadBytes > MAX_PAYLOAD_BYTES) {
    res.status(413).json({
      error: "Notification payload exceeds maximum allowed size (16 KB).",
      code: "PAYLOAD_TOO_LARGE",
    });
    return;
  }

  const body = req.body;

  // 3. Validate recipientId
  const rawRecipientId =
    typeof body.recipientId === "string"
      ? body.recipientId.trim()
      : typeof body.userId === "string"
        ? body.userId.trim()
        : "";

  if (
    !rawRecipientId ||
    rawRecipientId.length > MAX_ID_LENGTH ||
    !/^[A-Za-z0-9_.:@-]{1,128}$/.test(rawRecipientId) ||
    FORBIDDEN_PSEUDO_RECIPIENTS.has(rawRecipientId) ||
    FORBIDDEN_PSEUDO_RECIPIENTS.has(rawRecipientId.toLowerCase())
  ) {
    res.status(400).json({
      error: "A valid target recipientId is required.",
      code: "INVALID_RECIPIENT",
    });
    return;
  }

  // 4. Validate and normalize notification type
  const canonicalType = normalizeNotificationType(body.type);
  if (!canonicalType) {
    res.status(400).json({
      error: "Invalid or unsupported notification type.",
      code: "INVALID_NOTIFICATION_TYPE",
    });
    return;
  }

  // 5. Validate title & message
  if (body.title !== undefined && body.title !== null && typeof body.title !== "string") {
    res.status(400).json({
      error: "Notification title must be a string.",
      code: "INVALID_TITLE",
    });
    return;
  }

  const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
  if (rawTitle.length > MAX_TITLE_LENGTH) {
    res.status(400).json({
      error: `Notification title must not exceed ${MAX_TITLE_LENGTH} characters.`,
      code: "TITLE_TOO_LONG",
    });
    return;
  }

  if (typeof body.message !== "string") {
    res.status(400).json({
      error: "Notification message is required and must be a string.",
      code: "INVALID_MESSAGE",
    });
    return;
  }

  const rawMessage = body.message.trim();
  if (!rawMessage || rawMessage.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({
      error: `Notification message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`,
      code: "INVALID_MESSAGE",
    });
    return;
  }

  // 6. Validate targetId, targetType, priority, and actionData
  if (body.targetId !== undefined && body.targetId !== null && typeof body.targetId !== "string") {
    res.status(400).json({
      error: "targetId must be a string.",
      code: "INVALID_TARGET_ID",
    });
    return;
  }
  const targetId =
    typeof body.targetId === "string" && body.targetId.trim()
      ? body.targetId.trim()
      : "general";
  if (targetId.length > MAX_TARGET_ID_LENGTH) {
    res.status(400).json({
      error: `targetId must not exceed ${MAX_TARGET_ID_LENGTH} characters.`,
      code: "INVALID_TARGET_ID",
    });
    return;
  }

  let targetType: NotificationTargetType = "system";
  if (body.targetType !== undefined && body.targetType !== null) {
    if (
      typeof body.targetType !== "string" ||
      !VALID_TARGET_TYPES.has(body.targetType.trim() as NotificationTargetType)
    ) {
      res.status(400).json({
        error: "Invalid targetType.",
        code: "INVALID_TARGET_TYPE",
      });
      return;
    }
    targetType = body.targetType.trim() as NotificationTargetType;
  }

  let priority: NotificationPriority =
    canonicalType === "security_alert" ? "critical" : "normal";
  if (body.priority !== undefined && body.priority !== null) {
    if (
      typeof body.priority !== "string" ||
      !VALID_PRIORITIES.has(body.priority.trim() as NotificationPriority)
    ) {
      res.status(400).json({
        error: "Invalid notification priority.",
        code: "INVALID_PRIORITY",
      });
      return;
    }
    priority = body.priority.trim() as NotificationPriority;
  }

  // Non-staff cannot escalate non-security notifications to critical priority
  if (!authUser.isStaff && canonicalType !== "security_alert" && priority === "critical") {
    priority = "normal";
  }

  const sanitizedActionDataResult = sanitizeActionData(body.actionData);
  if ("error" in sanitizedActionDataResult) {
    res.status(400).json({
      error: sanitizedActionDataResult.error,
      code: "INVALID_ACTION_DATA",
    });
    return;
  }
  const actionData = sanitizedActionDataResult.data;

  // Validate optional client idempotencyKey
  let clientIdempotencyKey = "";
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    if (
      typeof body.idempotencyKey !== "string" ||
      body.idempotencyKey.trim().length === 0 ||
      body.idempotencyKey.trim().length > MAX_ID_LENGTH
    ) {
      res.status(400).json({
        error: "Invalid idempotencyKey format.",
        code: "INVALID_IDEMPOTENCY_KEY",
      });
      return;
    }
    clientIdempotencyKey = body.idempotencyKey.trim();
  }

  const isSelfRecipient = rawRecipientId === authUser.uid;
  const isSelfTestNotification = isSelfRecipient && actionData.isTest === true;

  // 7. Enforce role restrictions for privileged notification types
  if (
    (canonicalType === "moderation" || canonicalType === "system_notification") &&
    !authUser.isStaff &&
    !isSelfTestNotification
  ) {
    res.status(403).json({
      error: "Only authorized staff can dispatch system or moderation notifications.",
      code: "INSUFFICIENT_ROLE_FOR_NOTIFICATION_TYPE",
    });
    return;
  }

  if (canonicalType === "security_alert" && !isSelfRecipient && !authUser.isStaff) {
    res.status(403).json({
      error: "Cannot dispatch security alerts to another user without staff privileges.",
      code: "INSUFFICIENT_ROLE_FOR_NOTIFICATION_TYPE",
    });
    return;
  }

  // 8. Prevent self-notifications for standard social interactions
  if (
    isSelfRecipient &&
    canonicalType !== "security_alert" &&
    !isSelfTestNotification
  ) {
    res.status(200).json({
      status: "skipped",
      skippedReason: "SELF_NOTIFICATION",
      notification: null,
    });
    return;
  }

  try {
    const store = deps?.store ?? createDefaultStoreAdapter();
    const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();

    // 9. Fetch sender & recipient documents on the server
    const [senderDoc, recipientDoc] = await Promise.all([
      store.getUserDoc(authUser.uid),
      isSelfRecipient ? Promise.resolve(null) : store.getUserDoc(rawRecipientId),
    ]);

    if (!senderDoc.exists || !senderDoc.data || isUserRecordBlocked(senderDoc.data)) {
      res.status(403).json({
        error: "Sender account is restricted from sending notifications.",
        code: "USER_BLOCKED",
      });
      return;
    }

    const effectiveRecipientDoc = isSelfRecipient ? senderDoc : recipientDoc!;
    if (!effectiveRecipientDoc.exists || !effectiveRecipientDoc.data) {
      res.status(404).json({
        error: "Recipient user not found.",
        code: "RECIPIENT_NOT_FOUND",
      });
      return;
    }

    if (isUserRecordBlocked(effectiveRecipientDoc.data)) {
      res.status(403).json({
        error: "Cannot dispatch notifications to a blocked or suspended recipient.",
        code: "RECIPIENT_BLOCKED",
      });
      return;
    }

    // 10. Check bidirectional user-to-user block relationship
    if (!isSelfRecipient) {
      const arrayBlocked =
        hasBlockedUserInArray(effectiveRecipientDoc.data, authUser.uid) ||
        hasBlockedUserInArray(senderDoc.data, rawRecipientId);

      const docBlocked = arrayBlocked
        ? true
        : await store.isPairBlocked(authUser.uid, rawRecipientId);

      if (arrayBlocked || docBlocked) {
        res.status(403).json({
          error: "Notification delivery denied due to block status.",
          code: "RECIPIENT_BLOCKED",
        });
        return;
      }
    }

    // 11. Check recipient notification preferences on the server
    const prefs = await store.getNotificationPreferences(rawRecipientId);
    if (!isNotificationAllowedByPreferences(canonicalType, priority, prefs)) {
      res.status(200).json({
        status: "skipped",
        skippedReason: "PREFERENCE_OPT_OUT",
        notification: null,
      });
      return;
    }

    // Apply message preview privacy if recipient enabled it
    let finalMessage = rawMessage;
    if (canonicalType === "message" && prefs?.messagePreviewPrivacy === true) {
      finalMessage = "আপনাকে একটি ব্যক্তিগত বার্তা পাঠিয়েছেন।";
    }

    const finalTitle = rawTitle || defaultTitleForType(canonicalType);

    // 12. Resolve authoritative sender display name and avatar (never allow spoofing another UID)
    const profileDisplayName =
      typeof senderDoc.data.displayName === "string" && senderDoc.data.displayName.trim()
        ? senderDoc.data.displayName.trim()
        : typeof senderDoc.data.name === "string" && senderDoc.data.name.trim()
          ? senderDoc.data.name.trim()
          : "";

    const fallbackClientName =
      typeof body.actorName === "string" && body.actorName.trim()
        ? body.actorName.trim().slice(0, MAX_ACTOR_NAME_LENGTH)
        : typeof body.senderName === "string" && body.senderName.trim()
          ? body.senderName.trim().slice(0, MAX_ACTOR_NAME_LENGTH)
          : "একজন ব্যবহারকারী";

    const authoritativeActorName = (profileDisplayName || fallbackClientName).slice(
      0,
      MAX_ACTOR_NAME_LENGTH
    );

    const profileAvatar =
      typeof senderDoc.data.photoURL === "string" && senderDoc.data.photoURL.trim()
        ? senderDoc.data.photoURL.trim()
        : typeof senderDoc.data.avatar === "string" && senderDoc.data.avatar.trim()
          ? senderDoc.data.avatar.trim()
          : "";

    const fallbackClientAvatar =
      typeof body.actorAvatar === "string" && body.actorAvatar.trim()
        ? body.actorAvatar.trim().slice(0, MAX_URL_LENGTH)
        : typeof body.senderAvatar === "string" && body.senderAvatar.trim()
          ? body.senderAvatar.trim().slice(0, MAX_URL_LENGTH)
          : "";

    const authoritativeActorAvatar = (profileAvatar || fallbackClientAvatar).slice(
      0,
      MAX_URL_LENGTH
    );

    // 13. Idempotency / duplicate protection
    const timeBucket = Math.floor(nowMs / DEDUP_WINDOW_MS);
    const dedupSource = clientIdempotencyKey
      ? `key:${authUser.uid}:${rawRecipientId}:${clientIdempotencyKey}`
      : `content:${authUser.uid}:${rawRecipientId}:${canonicalType}:${targetId}:${targetType}:${finalMessage}:${timeBucket}`;

    const digest = crypto.createHash("sha256").update(dedupSource).digest("hex").slice(0, 28);
    const notifId = `notif_${digest}`;

    const cachedEntry = recentIdempotencyCache.get(notifId);
    if (cachedEntry && cachedEntry.expiresAtMs > nowMs) {
      res.status(200).json({
        status: "duplicate",
        duplicated: true,
        notification: cachedEntry.record,
      });
      return;
    }

    const existingRecord = await store.getNotificationById(notifId);
    if (existingRecord) {
      recentIdempotencyCache.set(notifId, {
        expiresAtMs: nowMs + DEDUP_WINDOW_MS,
        record: existingRecord,
      });
      res.status(200).json({
        status: "duplicate",
        duplicated: true,
        notification: existingRecord,
      });
      return;
    }

    // 14. Construct authoritative notification record (strictly binding actorId/senderId to authUser.uid)
    const createdAtIso = new Date(nowMs).toISOString();
    const expiresAtIso = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    const deliveryChannels = computeDeliveryChannels(canonicalType, prefs);

    const record: ServerNotificationRecord = {
      id: notifId,
      recipientId: rawRecipientId,
      userId: rawRecipientId,
      actorId: authUser.uid,
      senderId: authUser.uid,
      actorName: authoritativeActorName,
      senderName: authoritativeActorName,
      actorAvatar: authoritativeActorAvatar,
      senderAvatar: authoritativeActorAvatar,
      type: canonicalType,
      targetId,
      targetType,
      title: finalTitle,
      message: finalMessage,
      priority,
      read: false,
      isRead: false,
      isPinned: false,
      isSaved: false,
      groupKey: `${canonicalType}_${targetId}`,
      batchCount: 1,
      createdAt: createdAtIso,
      expiresAt: expiresAtIso,
      deliveryChannels,
      status: "sent",
      actionData,
    };

    await store.saveNotification(record);

    recentIdempotencyCache.set(notifId, {
      expiresAtMs: nowMs + DEDUP_WINDOW_MS,
      record,
    });

    res.status(201).json({
      status: "sent",
      duplicated: false,
      notification: record,
    });
  } catch {
    res.status(500).json({
      error: "Failed to dispatch notification.",
      code: "NOTIFICATION_DELIVERY_FAILED",
    });
  }
}

/**
 * Handler for `POST /api/admin/notifications/broadcast`
 *
 * Authorization policy: `requireStaffUser` (`super_admin`, `admin`, `editor`, `staff`, `moderator`),
 * matching `firestore.rules` (`isStaff()`), `server.ts`, and admin notification consoles.
 */
export async function handleAdminNotificationBroadcast(
  req: { headers?: Record<string, unknown>; body?: unknown },
  res: Pick<express.Response, "status">,
  deps?: NotificationRouteDependencies
): Promise<void> {
  assertServerContext();

  // 1. Authenticate and require staff role via Phase 1C middleware
  const staffUser: AuthenticatedServerUser | null = await requireStaffUser(
    req,
    res,
    deps?.authDeps
  );
  if (!staffUser) {
    return;
  }

  // 2. Enforce payload structure and size constraints
  if (!isPlainObject(req.body)) {
    res.status(400).json({
      error: "Request body must be a valid JSON object.",
      code: "MALFORMED_PAYLOAD",
    });
    return;
  }

  const payloadBytes = measurePayloadBytes(req.body);
  if (payloadBytes > MAX_PAYLOAD_BYTES) {
    res.status(413).json({
      error: "Broadcast payload exceeds maximum allowed size (16 KB).",
      code: "PAYLOAD_TOO_LARGE",
    });
    return;
  }

  const body = req.body;

  // 3. Validate title & message
  if (typeof body.title !== "string" || !body.title.trim()) {
    res.status(400).json({
      error: "Broadcast title is required.",
      code: "INVALID_TITLE",
    });
    return;
  }
  const title = body.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    res.status(400).json({
      error: `Broadcast title must not exceed ${MAX_TITLE_LENGTH} characters.`,
      code: "TITLE_TOO_LONG",
    });
    return;
  }

  if (typeof body.message !== "string" || !body.message.trim()) {
    res.status(400).json({
      error: "Broadcast message is required.",
      code: "INVALID_MESSAGE",
    });
    return;
  }
  const message = body.message.trim();
  if (message.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({
      error: `Broadcast message must not exceed ${MAX_MESSAGE_LENGTH} characters.`,
      code: "INVALID_MESSAGE",
    });
    return;
  }

  // 4. Validate priority & targetAudience
  let priority: NotificationPriority = "high";
  if (body.priority !== undefined && body.priority !== null) {
    if (
      typeof body.priority !== "string" ||
      !VALID_PRIORITIES.has(body.priority.trim() as NotificationPriority)
    ) {
      res.status(400).json({
        error: "Invalid broadcast priority.",
        code: "INVALID_PRIORITY",
      });
      return;
    }
    priority = body.priority.trim() as NotificationPriority;
  }

  let targetAudience: BroadcastTargetAudience = "all";
  if (body.targetAudience !== undefined && body.targetAudience !== null) {
    if (
      typeof body.targetAudience !== "string" ||
      !VALID_BROADCAST_AUDIENCES.has(body.targetAudience.trim() as BroadcastTargetAudience)
    ) {
      res.status(400).json({
        error: "Invalid targetAudience value.",
        code: "INVALID_TARGET_AUDIENCE",
      });
      return;
    }
    targetAudience = body.targetAudience.trim() as BroadcastTargetAudience;
  }

  // Optional fields: deepLink, imageUrl, reason, pageSize, maxPages, idempotencyKey
  let deepLink = "";
  if (body.deepLink !== undefined && body.deepLink !== null) {
    if (typeof body.deepLink !== "string" || body.deepLink.length > 512) {
      res.status(400).json({
        error: "Invalid deepLink.",
        code: "INVALID_DEEP_LINK",
      });
      return;
    }
    deepLink = body.deepLink.trim();
  }

  let imageUrl = "";
  if (body.imageUrl !== undefined && body.imageUrl !== null) {
    if (typeof body.imageUrl !== "string" || body.imageUrl.length > MAX_URL_LENGTH) {
      res.status(400).json({
        error: "Invalid imageUrl.",
        code: "INVALID_IMAGE_URL",
      });
      return;
    }
    imageUrl = body.imageUrl.trim();
  }

  let reason = "Official Broadcast";
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== "string" || body.reason.length > 500) {
      res.status(400).json({
        error: "Invalid broadcast reason.",
        code: "INVALID_REASON",
      });
      return;
    }
    reason = body.reason.trim() || "Official Broadcast";
  }

  let pageSize = DEFAULT_BROADCAST_PAGE_SIZE;
  if (body.pageSize !== undefined && body.pageSize !== null) {
    if (
      typeof body.pageSize !== "number" ||
      !Number.isInteger(body.pageSize) ||
      body.pageSize < 1 ||
      body.pageSize > MAX_BROADCAST_PAGE_SIZE
    ) {
      res.status(400).json({
        error: `pageSize must be an integer between 1 and ${MAX_BROADCAST_PAGE_SIZE}.`,
        code: "INVALID_PAGINATION",
      });
      return;
    }
    pageSize = body.pageSize;
  }

  let maxPages = DEFAULT_BROADCAST_MAX_PAGES;
  if (body.maxPages !== undefined && body.maxPages !== null) {
    if (
      typeof body.maxPages !== "number" ||
      !Number.isInteger(body.maxPages) ||
      body.maxPages < 1 ||
      body.maxPages > MAX_BROADCAST_MAX_PAGES
    ) {
      res.status(400).json({
        error: `maxPages must be an integer between 1 and ${MAX_BROADCAST_MAX_PAGES}.`,
        code: "INVALID_PAGINATION",
      });
      return;
    }
    maxPages = body.maxPages;
  }

  let clientIdempotencyKey = "";
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    if (
      typeof body.idempotencyKey !== "string" ||
      !body.idempotencyKey.trim() ||
      body.idempotencyKey.trim().length > MAX_ID_LENGTH
    ) {
      res.status(400).json({
        error: "Invalid idempotencyKey.",
        code: "INVALID_IDEMPOTENCY_KEY",
      });
      return;
    }
    clientIdempotencyKey = body.idempotencyKey.trim();
  }

  try {
    const store = deps?.store ?? createDefaultStoreAdapter();
    const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
    const timeBucket = Math.floor(nowMs / DEDUP_WINDOW_MS);

    const broadcastKeySource = clientIdempotencyKey
      ? `bcast_key:${staffUser.uid}:${clientIdempotencyKey}`
      : `bcast_content:${staffUser.uid}:${targetAudience}:${title}:${message}:${timeBucket}`;

    const broadcastId = `bcast_${crypto
      .createHash("sha256")
      .update(broadcastKeySource)
      .digest("hex")
      .slice(0, 20)}`;

    const cachedBroadcast = recentBroadcastIdempotencyCache.get(broadcastId);
    if (cachedBroadcast && cachedBroadcast.expiresAtMs > nowMs) {
      res.status(200).json({
        ...cachedBroadcast.response,
        duplicated: true,
      });
      return;
    }

    // 5. Cursor-paginated recipient discovery and validation
    let cursorId: string | null = null;
    let pagesProcessed = 0;
    let deliveredCount = 0;
    let skippedCount = 0;
    const seenRecipientIds = new Set<string>();
    const createdAtIso = new Date(nowMs).toISOString();
    const expiresAtIso = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();

    while (pagesProcessed < maxPages) {
      const pageDocs = await store.listUsersPage({
        pageSize,
        cursorId,
      });

      if (pageDocs.length === 0) {
        break;
      }

      pagesProcessed += 1;
      cursorId = pageDocs[pageDocs.length - 1].id;

      const recordsToSave: ServerNotificationRecord[] = [];

      for (const userDoc of pageDocs) {
        const recipientUid = typeof userDoc.id === "string" ? userDoc.id.trim() : "";

        // Never target empty IDs, pseudo-recipients, or duplicate IDs
        if (
          !recipientUid ||
          FORBIDDEN_PSEUDO_RECIPIENTS.has(recipientUid) ||
          FORBIDDEN_PSEUDO_RECIPIENTS.has(recipientUid.toLowerCase()) ||
          seenRecipientIds.has(recipientUid)
        ) {
          skippedCount += 1;
          continue;
        }
        seenRecipientIds.add(recipientUid);

        // Skip blocked/banned/suspended accounts
        if (isUserRecordBlocked(userDoc.data)) {
          skippedCount += 1;
          continue;
        }

        // Check audience filter
        if (!matchesTargetAudience(userDoc.data, targetAudience)) {
          skippedCount += 1;
          continue;
        }

        // Respect user-level block lists
        if (hasBlockedUserInArray(userDoc.data, staffUser.uid)) {
          skippedCount += 1;
          continue;
        }
        if (recipientUid !== staffUser.uid) {
          const pairBlocked = await store.isPairBlocked(staffUser.uid, recipientUid);
          if (pairBlocked) {
            skippedCount += 1;
            continue;
          }
        }

        // Respect recipient notification preferences
        const prefs = await store.getNotificationPreferences(recipientUid);
        if (!isNotificationAllowedByPreferences("system_notification", priority, prefs)) {
          skippedCount += 1;
          continue;
        }

        const notifId = `${broadcastId}_${recipientUid}`;
        const deliveryChannels = computeDeliveryChannels("system_notification", prefs);

        const actionData: Record<string, unknown> = {
          isBroadcast: true,
          broadcastId,
          targetAudience,
        };
        if (deepLink) actionData.deepLink = deepLink;
        if (imageUrl) actionData.imageUrl = imageUrl;

        recordsToSave.push({
          id: notifId,
          recipientId: recipientUid,
          userId: recipientUid,
          actorId: staffUser.uid,
          senderId: staffUser.uid,
          actorName: "আমাদের পুঠিয়া (অ্যাডমিন)",
          senderName: "আমাদের পুঠিয়া (অ্যাডমিন)",
          actorAvatar: "https://cdn-icons-png.flaticon.com/512/9322/9322127.png",
          senderAvatar: "https://cdn-icons-png.flaticon.com/512/9322/9322127.png",
          type: "system_notification",
          targetId: broadcastId,
          targetType: "system",
          title,
          message,
          priority,
          read: false,
          isRead: false,
          isPinned: false,
          isSaved: false,
          groupKey: `system_notification_${broadcastId}`,
          batchCount: 1,
          createdAt: createdAtIso,
          expiresAt: expiresAtIso,
          deliveryChannels,
          status: "sent",
          actionData,
        });
      }

      if (recordsToSave.length > 0) {
        await store.saveNotificationBatch(recordsToSave);
        deliveredCount += recordsToSave.length;
      }

      if (pageDocs.length < pageSize) {
        break;
      }
    }

    const auditId = await store.saveBroadcastAuditLog({
      broadcastId,
      adminId: staffUser.uid,
      adminRole: staffUser.role,
      title,
      message,
      targetAudience,
      recipientCount: deliveredCount,
      skippedCount,
      pagesProcessed,
      priority,
      reason,
      timestamp: createdAtIso,
    });

    const responsePayload = {
      success: true as const,
      duplicated: false,
      broadcastId,
      deliveredCount,
      skippedCount,
      pagesProcessed,
      auditId,
    };

    recentBroadcastIdempotencyCache.set(broadcastId, {
      expiresAtMs: nowMs + DEDUP_WINDOW_MS,
      response: responsePayload,
    });

    res.status(200).json(responsePayload);
  } catch {
    res.status(500).json({
      error: "Failed to execute notification broadcast.",
      code: "BROADCAST_DELIVERY_FAILED",
    });
  }
}
