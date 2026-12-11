import * as fs from 'fs';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';

// ==========================================
// 1. EMULATOR SUITE TEST CONFIGURATION
// ==========================================
const PROJECT_ID = 'our-puthia-audit-test';
const RULES_PATH = './firestore.rules';
const FIREBASE_JSON_PATH = './firebase.json';

async function runEmulatorTestSuite(): Promise<boolean> {
  console.log('\n==================================================');
  console.log('1. ATTEMPTING FIREBASE EMULATOR SUITE UNIT TESTS');
  console.log('==================================================');

  let testEnv: RulesTestEnvironment | null = null;
  let rulesContent = '';

  try {
    rulesContent = fs.readFileSync(RULES_PATH, 'utf8');
  } catch (e) {
    console.error(`[ERROR] Unable to read ${RULES_PATH}:`, e);
    return false;
  }

  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  }

  try {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: rulesContent,
        host: '127.0.0.1',
        port: 8080
      }
    });

    console.log(`[EMULATOR SUCCESS] Connected to Firestore Emulator at ${process.env.FIRESTORE_EMULATOR_HOST}`);

    const unauthenticatedDb = testEnv.unauthenticatedContext().firestore();
    const profileRef = unauthenticatedDb.collection('users').doc('user_alice_123');
    await profileRef.get();
    console.log('  [PASS] Public user profile read allowed in emulator');

    await testEnv.cleanup();
    return true;
  } catch (err: any) {
    console.log(`[EMULATOR STATUS] Firebase Local Emulator Suite daemon is NOT active or unreachable.`);
    console.log(`[REASON] ${err?.message || err}`);
    console.log(`LIVE EMULATOR TEST: NOT RUN`);
    if (testEnv) {
      try { await testEnv.cleanup(); } catch {}
    }
    return false;
  }
}

// ==========================================
// 2. ACTUAL FIRESTORE.RULES SOURCE ASSERTIONS
// ==========================================
export function verifyActualRulesFileStructure(): { passed: number; failed: number } {
  console.log('\n==================================================');
  console.log('2. VERIFYING ACTUAL firestore.rules & firebase.json');
  console.log('==================================================\n');

  const rulesSource = fs.readFileSync(RULES_PATH, 'utf8');
  const firebaseJson = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8'));

  const assertions: Array<{ name: string; pass: boolean }> = [
    {
      name: 'Source Unification: firebase.json points to "firestore.rules"',
      pass: firebaseJson?.firestore?.rules === 'firestore.rules'
    },
    {
      name: 'Core Helper: isNotBlocked() enforces isBlocked, isBanned, and status checks',
      pass:
        rulesSource.includes('function isNotBlocked()') &&
        rulesSource.includes("getUserData().get('isBlocked', false) != true") &&
        rulesSource.includes("getUserData().get('isBanned', false) != true") &&
        rulesSource.includes("!(getUserData().get('status', 'active') in ['banned', 'suspended', 'blocked'])")
    },
    {
      name: 'Core Helper: isSuperAdmin() requires email_verified == true on allowlisted email branch',
      pass:
        rulesSource.includes('function isSuperAdmin()') &&
        rulesSource.includes("request.auth.token.get('email_verified', false) == true") &&
        rulesSource.includes("'mdzosimuddin31@gmail.com'")
    },
    {
      name: 'Core Helper: isSignedIn() does not globally require email_verified for phone users',
      pass: /function\s+isSignedIn\(\)\s*\{\s*return\s+request\.auth\s*!=\s*null;\s*\}/.test(rulesSource)
    },
    {
      name: 'Core Helper: isSuperAdmin(), isAdmin(), and isStaff() require isNotBlocked()',
      pass:
        /function\s+isSuperAdmin\(\)\s*\{\s*return\s+isSignedIn\(\)\s*&&\s*isNotBlocked\(\)/.test(rulesSource) &&
        /function\s+isAdmin\(\)\s*\{\s*return\s+isSignedIn\(\)\s*&&\s*isNotBlocked\(\)/.test(rulesSource) &&
        /function\s+isStaff\(\)\s*\{\s*return\s+isSignedIn\(\)\s*&&\s*isNotBlocked\(\)/.test(rulesSource)
    },
    {
      name: 'Notifications Rule: client-side create is strictly disabled (allow create: if false;)',
      pass: /match\s+\/notifications\/\{id\}[\s\S]*?allow\s+create:\s*if\s+false;/.test(rulesSource)
    },
    {
      name: 'Notifications Rule: supports both userId and recipientId for recipient access',
      pass:
        rulesSource.includes("resource.data.get('userId', '') == request.auth.uid") &&
        rulesSource.includes("resource.data.get('recipientId', '') == request.auth.uid")
    },
    {
      name: 'Notifications Rule: restricts recipient updates to permitted state fields only',
      pass:
        rulesSource.includes("incoming().diff(existing()).affectedKeys().hasOnly([") &&
        rulesSource.includes("'read', 'isRead', 'isPinned', 'isSaved', 'actionStatus', 'updatedAt'")
    },
    {
      name: 'Notifications Rule: enforces immutability of identity & content fields on update',
      pass:
        rulesSource.includes("incoming().get('userId', null) == existing().get('userId', null)") &&
        rulesSource.includes("incoming().get('recipientId', null) == existing().get('recipientId', null)") &&
        rulesSource.includes("incoming().get('actorId', null) == existing().get('actorId', null)") &&
        rulesSource.includes("incoming().get('senderId', null) == existing().get('senderId', null)") &&
        rulesSource.includes("incoming().get('type', null) == existing().get('type', null)") &&
        rulesSource.includes("incoming().get('title', null) == existing().get('title', null)") &&
        rulesSource.includes("incoming().get('message', null) == existing().get('message', null)")
    },
    {
      name: 'Notification Preferences Rule: enforces securityAlerts == true on create/update and staff-only delete',
      pass:
        /match\s+\/notification_preferences\/\{userId\}[\s\S]*?incoming\(\)\.get\('securityAlerts',\s*true\)\s*==\s*true/.test(rulesSource) &&
        /match\s+\/notification_preferences\/\{userId\}[\s\S]*?allow\s+delete:\s*if\s+isStaff\(\);/.test(rulesSource)
    },
    {
      name: 'Gallery Rules: photo_albums, videos, and gallery_items enforce staff/owner writes and valid IDs',
      pass:
        /match\s+\/photo_albums\/\{albumId\}[\s\S]*?affectedKeys\(\)\.hasOnly\(\['views',\s*'likes',\s*'comments'\]\)/.test(rulesSource) &&
        /match\s+\/videos\/\{videoId\}[\s\S]*?createdByUid/.test(rulesSource) &&
        /match\s+\/gallery_items\/\{itemId\}[\s\S]*?allow\s+create,\s*update,\s*delete:\s*if\s+isValidId\(itemId\)\s*&&\s*isStaff\(\);/.test(rulesSource)
    }
  ];

  let passed = 0;
  let failed = 0;
  for (const a of assertions) {
    if (a.pass) {
      console.log(`[PASS] ${a.name}`);
      passed++;
    } else {
      console.error(`[FAIL] ${a.name}`);
      failed++;
    }
  }

  return { passed, failed };
}

// ==========================================
// 3. STRUCTURAL LOGIC SIMULATION ENGINE
// ==========================================
export interface Auth {
  uid: string;
  token?: {
    email?: string;
    email_verified?: boolean;
  };
}

export interface UserProfile {
  role?: string;
  permissions?: string[];
  isBlocked?: boolean;
  isBanned?: boolean;
  status?: string;
  phone?: string;
}

export interface TestContext {
  auth: Auth | null;
  dbUsers: Record<string, UserProfile>;
  path: string;
  action: 'read' | 'create' | 'update' | 'delete';
  resourceData?: Record<string, any> | null;
  requestResourceData?: Record<string, any>;
  parentData?: Record<string, any>;
}

const SUPER_ADMIN_EMAILS = [
  'mdzosimuddin31@gmail.com',
  'mdzosimuddin47@gmail.com',
  'josimuddinadds@gmail.com'
];

const PERMITTED_NOTIFICATION_UPDATE_KEYS = new Set([
  'read',
  'isRead',
  'isPinned',
  'isSaved',
  'actionStatus',
  'updatedAt'
]);

const VALID_NOTIFICATION_ACTION_STATUSES = new Set([
  'pending',
  'accepted',
  'declined',
  'following'
]);

function isSignedIn(ctx: TestContext): boolean {
  return ctx.auth !== null;
}

function getUserData(ctx: TestContext): UserProfile {
  if (!ctx.auth) return {};
  return ctx.dbUsers[ctx.auth.uid] || {};
}

function existsUser(ctx: TestContext): boolean {
  if (!ctx.auth) return false;
  return ctx.dbUsers[ctx.auth.uid] !== undefined;
}

function isNotBlocked(ctx: TestContext): boolean {
  if (!isSignedIn(ctx)) return false;
  if (!existsUser(ctx)) return true;
  const u = getUserData(ctx);
  if (u.isBlocked === true) return false;
  if (u.isBanned === true) return false;
  const status = u.status ?? 'active';
  if (['banned', 'suspended', 'blocked'].includes(status)) return false;
  return true;
}

function isSuperAdmin(ctx: TestContext): boolean {
  if (!isSignedIn(ctx) || !isNotBlocked(ctx)) return false;
  const email = ctx.auth?.token?.email;
  const emailVerified = ctx.auth?.token?.email_verified === true;
  const isAllowlistedEmail = Boolean(email && SUPER_ADMIN_EMAILS.includes(email));

  if (isAllowlistedEmail && emailVerified) {
    return true;
  }

  if (existsUser(ctx) && getUserData(ctx).role === 'super_admin') {
    if (isAllowlistedEmail && !emailVerified) {
      return false;
    }
    return true;
  }

  return false;
}

function isAdmin(ctx: TestContext): boolean {
  if (!isSignedIn(ctx) || !isNotBlocked(ctx)) return false;
  return isSuperAdmin(ctx) || (existsUser(ctx) && getUserData(ctx).role === 'admin');
}

function isStaff(ctx: TestContext): boolean {
  if (!isSignedIn(ctx) || !isNotBlocked(ctx)) return false;
  const role = getUserData(ctx).role || 'user';
  return isAdmin(ctx) || (existsUser(ctx) && ['editor', 'staff', 'moderator'].includes(role));
}

function computeAffectedKeys(
  existingDoc: Record<string, any>,
  incomingDoc: Record<string, any>
): string[] {
  const allKeys = new Set([...Object.keys(existingDoc), ...Object.keys(incomingDoc)]);
  const changed: string[] = [];
  for (const key of allKeys) {
    const inExisting = Object.prototype.hasOwnProperty.call(existingDoc, key);
    const inIncoming = Object.prototype.hasOwnProperty.call(incomingDoc, key);
    if (!inExisting || !inIncoming) {
      changed.push(key);
    } else if (JSON.stringify(existingDoc[key]) !== JSON.stringify(incomingDoc[key])) {
      changed.push(key);
    }
  }
  return changed;
}

export function evaluateFirestoreRules(ctx: TestContext): boolean {
  const { path, action, auth, parentData = {} } = ctx;
  const resourceExists = ctx.resourceData !== null && ctx.resourceData !== undefined;
  const resourceData: Record<string, any> = ctx.resourceData || {};
  const requestResourceData: Record<string, any> = ctx.requestResourceData || {};
  const uid = auth?.uid || '';

  // Match /users/{userId}
  if (path.startsWith('/users/')) {
    const parts = path.split('/');
    const targetUserId = parts[2];

    if (parts.length >= 5 && parts[3] === 'favorites') {
      return isSignedIn(ctx) && uid === targetUserId;
    }

    if (action === 'read') return true;
    if (action === 'create') {
      if (!isSignedIn(ctx) || uid !== targetUserId) return false;
      if (isStaff(ctx)) return true;

      const roleInReq = requestResourceData.role;
      const isBlockedInReq = requestResourceData.isBlocked;
      const permissionsInReq = requestResourceData.permissions;

      if (roleInReq && roleInReq !== 'user') return false;
      if (isBlockedInReq === true) return false;
      if (permissionsInReq && Array.isArray(permissionsInReq) && permissionsInReq.length > 0) return false;
      return true;
    }
    if (action === 'update') {
      if (isStaff(ctx)) return true;
      if (!isSignedIn(ctx) || uid !== targetUserId) return false;

      if ('role' in requestResourceData && requestResourceData.role !== (resourceData.role ?? 'user')) return false;
      if ('isBlocked' in requestResourceData && requestResourceData.isBlocked !== (resourceData.isBlocked ?? false)) return false;
      if ('permissions' in requestResourceData && JSON.stringify(requestResourceData.permissions) !== JSON.stringify(resourceData.permissions ?? [])) return false;
      return true;
    }
    if (action === 'delete') return isAdmin(ctx);
  }

  // Match /user_permissions/{uid}
  if (path.startsWith('/user_permissions/')) {
    const parts = path.split('/');
    const targetUid = parts[2];
    if (action === 'read') return isSignedIn(ctx) && (uid === targetUid || isStaff(ctx));
    return isStaff(ctx);
  }

  // Match /conversations/{convId}/messages
  if (path.includes('/conversations/')) {
    const participants: string[] = parentData.participants || resourceData.participants || [];
    const isParticipant = isSignedIn(ctx) && participants.includes(uid);

    if (action === 'read') return isParticipant || isStaff(ctx);
    if (action === 'create' || action === 'update') {
      return isParticipant && (requestResourceData.senderId === uid || requestResourceData.authorId === uid || isStaff(ctx));
    }
    if (action === 'delete') return isStaff(ctx);
  }

  // Match /calls/{callId}
  if (path.startsWith('/calls/')) {
    const callerId = resourceData.callerId || parentData.callerId;
    const receiverId = resourceData.receiverId || parentData.receiverId;
    const isCallParticipant = isSignedIn(ctx) && (uid === callerId || uid === receiverId);

    if (action === 'read') return isCallParticipant || isStaff(ctx);
    if (action === 'create' || action === 'update') return isSignedIn(ctx) && (isCallParticipant || isStaff(ctx));
    if (action === 'delete') return isStaff(ctx);
  }

  // Match /notifications/{id}
  if (path.startsWith('/notifications/')) {
    const isRecipient =
      isSignedIn(ctx) &&
      isNotBlocked(ctx) &&
      resourceExists &&
      ((resourceData.userId ?? '') === uid || (resourceData.recipientId ?? '') === uid);

    if (action === 'read') {
      return (
        isSignedIn(ctx) &&
        (!resourceExists ||
          (resourceData.userId ?? '') === uid ||
          (resourceData.recipientId ?? '') === uid ||
          isStaff(ctx))
      );
    }

    if (action === 'create') {
      return false;
    }

    if (action === 'update') {
      if (!resourceExists) return false;
      if (isStaff(ctx)) return true;
      if (!isRecipient) return false;

      // Simulate merged document as Firestore evaluates request.resource.data on update
      const incoming = { ...resourceData, ...requestResourceData };
      const affectedKeys = computeAffectedKeys(resourceData, incoming);

      if (affectedKeys.some((k) => !PERMITTED_NOTIFICATION_UPDATE_KEYS.has(k))) {
        return false;
      }

      // Immutable identity and content fields check
      const immutableFields = [
        'userId',
        'recipientId',
        'actorId',
        'senderId',
        'type',
        'title',
        'message'
      ];
      for (const field of immutableFields) {
        if ((incoming[field] ?? null) !== (resourceData[field] ?? null)) {
          return false;
        }
      }

      // Type checks on permitted mutable state fields
      if ('read' in incoming && typeof incoming.read !== 'boolean') return false;
      if ('isRead' in incoming && typeof incoming.isRead !== 'boolean') return false;
      if ('isPinned' in incoming && typeof incoming.isPinned !== 'boolean') return false;
      if ('isSaved' in incoming && typeof incoming.isSaved !== 'boolean') return false;
      if (
        'actionStatus' in incoming &&
        (typeof incoming.actionStatus !== 'string' ||
          !VALID_NOTIFICATION_ACTION_STATUSES.has(incoming.actionStatus))
      ) {
        return false;
      }
      if (
        'updatedAt' in incoming &&
        typeof incoming.updatedAt !== 'number' &&
        !(typeof incoming.updatedAt === 'string' && incoming.updatedAt.length <= 64)
      ) {
        return false;
      }

      return true;
    }

    if (action === 'delete') {
      if (!resourceExists) return false;
      return isStaff(ctx) || isRecipient;
    }
  }

  // Match /notification_preferences/{userId}
  if (path.startsWith('/notification_preferences/')) {
    const parts = path.split('/');
    const targetUserId = parts[2];

    if (action === 'read') {
      return isSignedIn(ctx) && (uid === targetUserId || isStaff(ctx));
    }

    if (action === 'create' || action === 'update') {
      if (!isSignedIn(ctx) || !isNotBlocked(ctx)) return false;
      if (uid !== targetUserId && !isStaff(ctx)) return false;

      const incoming =
        action === 'update' && resourceExists
          ? { ...resourceData, ...requestResourceData }
          : { ...requestResourceData };

      const securityAlertsVal = 'securityAlerts' in incoming ? incoming.securityAlerts : true;
      if (securityAlertsVal !== true) return false;
      if ('securityAlerts' in incoming && incoming.securityAlerts !== true) return false;
      return true;
    }

    if (action === 'delete') {
      return isStaff(ctx);
    }
  }

  // Match /admin_audit_logs/{id}
  if (path.startsWith('/admin_audit_logs/')) {
    if (action === 'read') return isStaff(ctx);
    if (action === 'create') return isStaff(ctx);
    if (action === 'update' || action === 'delete') return false;
  }

  // Match /audit_logs/{id}
  if (path.startsWith('/audit_logs/')) {
    if (action === 'read') return isStaff(ctx);
    if (action === 'create') {
      const actorUid = requestResourceData.actorUid;
      return isSignedIn(ctx) && actorUid === uid;
    }
    if (action === 'update' || action === 'delete') return false;
  }

  // Match /site_settings/{id} or /banners/{id} or /ads/{id}
  if (path.startsWith('/site_settings/') || path.startsWith('/banners/') || path.startsWith('/ads/')) {
    const parts = path.split('/');
    if (action === 'read') return true;
    if (path.startsWith('/site_settings/') && parts[2] === 'footer') {
      return isSuperAdmin(ctx);
    }
    return isStaff(ctx);
  }

  // Match /complaints/{id}
  if (path.startsWith('/complaints/')) {
    const ownerUid = resourceData.userId || resourceData.uid || resourceData.authorId;
    if (action === 'read') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid);
    if (action === 'create') return isSignedIn(ctx) && (!requestResourceData.userId || requestResourceData.userId === uid);
    if (action === 'update') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid && (JSON.stringify(requestResourceData) === JSON.stringify(resourceData) || requestResourceData.status === resourceData.status));
    if (action === 'delete') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid);
  }

  // Match /feedbacks/{id}
  if (path.startsWith('/feedbacks/')) {
    const ownerUid = resourceData.userId;
    if (action === 'read') return isStaff(ctx);
    if (action === 'create') return isSignedIn(ctx) && requestResourceData.userId === uid;
    if (action === 'update') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid && JSON.stringify(requestResourceData) === JSON.stringify(resourceData));
    if (action === 'delete') return isStaff(ctx);
  }

  // Match /corrections/{id}
  if (path.startsWith('/corrections/')) {
    const ownerUid = resourceData.userId;
    if (action === 'read') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid);
    if (action === 'create') return isSignedIn(ctx) && requestResourceData.userId === uid && requestResourceData.status === 'pending';
    if (action === 'update') return isStaff(ctx) || (isSignedIn(ctx) && ownerUid === uid && JSON.stringify(requestResourceData) === JSON.stringify(resourceData));
    if (action === 'delete') return isStaff(ctx);
  }

  const isValidId = (id: string) =>
    typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);

  // Match /photo_albums/{albumId}
  if (path.startsWith('/photo_albums/')) {
    const albumId = path.split('/')[2] || '';
    if (action === 'read') return true;
    if (!isValidId(albumId)) return false;

    if (action === 'create') {
      if (isStaff(ctx)) return true;
      return (
        isSignedIn(ctx) &&
        isNotBlocked(ctx) &&
        (requestResourceData.createdByUid ?? '') === uid &&
        typeof requestResourceData.title === 'string' &&
        requestResourceData.title.length >= 1 &&
        requestResourceData.title.length <= 300
      );
    }

    if (action === 'update') {
      if (isStaff(ctx)) return true;
      if (
        isSignedIn(ctx) &&
        isNotBlocked(ctx) &&
        resourceExists &&
        (resourceData.createdByUid ?? '') === uid
      ) {
        return true;
      }
      if (!resourceExists) return false;
      const incoming = { ...resourceData, ...requestResourceData };
      const affectedKeys = computeAffectedKeys(resourceData, incoming);
      const allowedPublicKeys = new Set(['views', 'likes', 'comments']);
      if (affectedKeys.some((k) => !allowedPublicKeys.has(k))) return false;
      return (
        (incoming.title ?? '') === (resourceData.title ?? '') &&
        (incoming.status ?? 'approved') === (resourceData.status ?? 'approved') &&
        JSON.stringify(incoming.photos ?? []) === JSON.stringify(resourceData.photos ?? [])
      );
    }

    if (action === 'delete') {
      return (
        isStaff(ctx) ||
        (isSignedIn(ctx) && isNotBlocked(ctx) && resourceExists && (resourceData.createdByUid ?? '') === uid)
      );
    }
  }

  // Match /videos/{videoId}
  if (path.startsWith('/videos/')) {
    const videoId = path.split('/')[2] || '';
    if (action === 'read') return true;
    if (!isValidId(videoId)) return false;
    if (action === 'create') {
      return isStaff(ctx) || (isSignedIn(ctx) && isNotBlocked(ctx) && (requestResourceData.createdByUid ?? '') === uid);
    }
    if (action === 'update' || action === 'delete') {
      return (
        isStaff(ctx) ||
        (isSignedIn(ctx) && isNotBlocked(ctx) && resourceExists && (resourceData.createdByUid ?? '') === uid)
      );
    }
  }

  // Match /gallery_items/{itemId}
  if (path.startsWith('/gallery_items/')) {
    const itemId = path.split('/')[2] || '';
    if (action === 'read') return true;
    return isValidId(itemId) && isStaff(ctx);
  }

  return false;
}

// ==========================================
// 4. TEST MATRIX (EXISTING + PHASE 1F-A)
// ==========================================
export function buildTestCases() {
  const dbUsers: Record<string, UserProfile> = {
    'user_normal_123': { role: 'user', permissions: [], isBlocked: false, status: 'active' },
    'user_phone_555': { role: 'user', permissions: [], isBlocked: false, status: 'active', phone: '+8801700000000' },
    'staff_editor_456': { role: 'editor', permissions: ['edit_news'], isBlocked: false, status: 'active' },
    'admin_josim_31': { role: 'super_admin', permissions: ['*'], isBlocked: false, status: 'active' },
    'blocked_staff_777': { role: 'editor', permissions: ['edit_news'], isBlocked: true, status: 'active' },
    'banned_admin_888': { role: 'admin', permissions: ['*'], isBlocked: false, isBanned: true, status: 'banned' },
    'suspended_super_999': { role: 'super_admin', permissions: ['*'], isBlocked: false, status: 'suspended' }
  };

  const testCases: Array<{ name: string; ctx: TestContext; expectAllowed: boolean }> = [
    {
      name: 'Attack Vector 1a: Standard user attempts self-role escalation on UPDATE /users/{uid}',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/users/user_normal_123',
        action: 'update',
        resourceData: { role: 'user', name: 'Normal User' },
        requestResourceData: { role: 'admin', name: 'Normal User' }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 1b: Standard user attempts self-role escalation on CREATE /users/{uid}',
      ctx: {
        auth: { uid: 'user_new_999' },
        dbUsers,
        path: '/users/user_new_999',
        action: 'create',
        requestResourceData: { role: 'super_admin', name: 'Attacker' }
      },
      expectAllowed: false
    },
    {
      name: 'Positive Vector 2: Standard user updates valid profile fields (name/bio)',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/users/user_normal_123',
        action: 'update',
        resourceData: { role: 'user', name: 'Old Name' },
        requestResourceData: { role: 'user', name: 'New Name' }
      },
      expectAllowed: true
    },
    {
      name: 'Attack Vector 3: Non-participant user attempts to read private conversation messages',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/conversations/conv_999/messages/msg_1',
        action: 'read',
        parentData: { participants: ['user_other_1', 'user_other_2'] }
      },
      expectAllowed: false
    },
    {
      name: 'Positive Vector 4: Authorized conversation participant sends message',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/conversations/conv_999/messages/msg_1',
        action: 'create',
        parentData: { participants: ['user_normal_123', 'user_other_2'] },
        requestResourceData: { senderId: 'user_normal_123', text: 'Hello' }
      },
      expectAllowed: true
    },
    {
      name: 'Attack Vector 5: Unauthorized user attempts to read another user private notification',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_888',
        action: 'read',
        resourceData: { recipientId: 'user_victim_789', text: 'Private Notification' }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 6a: Attacker attempts to DELETE an entry from audit_logs',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/audit_logs/log_100',
        action: 'delete',
        resourceData: { action: 'USER_BAN' }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 6b: Regular user attempts to CREATE an entry in /admin_audit_logs',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/admin_audit_logs/log_200',
        action: 'create',
        requestResourceData: { action: 'FAKE_ADMIN_ACTION', actorUid: 'user_normal_123' }
      },
      expectAllowed: false
    },
    {
      name: 'Positive Vector 6c: Verified Super Admin CREATES an entry in /admin_audit_logs',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/admin_audit_logs/log_201',
        action: 'create',
        requestResourceData: { action: 'USER_BAN', actorUid: 'admin_josim_31' }
      },
      expectAllowed: true
    },
    {
      name: 'Attack Vector 6d: Regular user attempts to CREATE /audit_logs entry spoofing another actorUid',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/audit_logs/log_202',
        action: 'create',
        requestResourceData: { action: 'USER_LOGIN', actorUid: 'user_victim_789' }
      },
      expectAllowed: false
    },
    {
      name: 'Positive Vector 7: Verified Super Admin updates site_settings',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/site_settings/general',
        action: 'update',
        resourceData: { siteName: 'Our Puthia' },
        requestResourceData: { siteName: 'Our Puthia Updated' }
      },
      expectAllowed: true
    },
    {
      name: 'Attack Vector 8: Regular user attempts to update site_settings',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/site_settings/general',
        action: 'update',
        resourceData: { siteName: 'Our Puthia' },
        requestResourceData: { siteName: 'Hacked Title' }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 9: Non-participant attempts to access WebRTC Call document',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/calls/call_abc',
        action: 'read',
        resourceData: { callerId: 'user_a', receiverId: 'user_b' }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 10: Attacker attempts to modify user_permissions document',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/user_permissions/user_normal_123',
        action: 'update',
        resourceData: { permissions: [] },
        requestResourceData: { permissions: ['ALL_PRIVILEGES'] }
      },
      expectAllowed: false
    },
    {
      name: 'Attack Vector 11: Regular user attempts to modify football match score/data',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/footballMatches/match_101',
        action: 'update',
        resourceData: { scoreA: 1, scoreB: 0 },
        requestResourceData: { scoreA: 5, scoreB: 0 }
      },
      expectAllowed: false
    },
    // ==========================================
    // STEP 5.2.3C.4.3 SCOPED TEST MATRIX (14 SCENARIOS)
    // ==========================================
    {
      name: 'Scenario 1: Anonymous complaints read',
      ctx: { auth: null, dbUsers, path: '/complaints/cmp_1', action: 'read', resourceData: { userId: 'user_normal_123' } },
      expectAllowed: false
    },
    {
      name: 'Scenario 2: Non-owner complaints read',
      ctx: { auth: { uid: 'user_attacker_99' }, dbUsers, path: '/complaints/cmp_1', action: 'read', resourceData: { userId: 'user_normal_123' } },
      expectAllowed: false
    },
    {
      name: 'Scenario 3: Owner complaints read',
      ctx: { auth: { uid: 'user_normal_123' }, dbUsers, path: '/complaints/cmp_1', action: 'read', resourceData: { userId: 'user_normal_123' } },
      expectAllowed: true
    },
    {
      name: 'Scenario 4: Staff complaints read',
      ctx: { auth: { uid: 'staff_editor_456' }, dbUsers, path: '/complaints/cmp_1', action: 'read', resourceData: { userId: 'user_normal_123' } },
      expectAllowed: true
    },
    {
      name: 'Scenario 5: Missing/mismatched feedback UID create',
      ctx: { auth: { uid: 'user_normal_123' }, dbUsers, path: '/feedbacks/fb_1', action: 'create', requestResourceData: { userId: 'user_victim_88', rating: 5, message: 'Test' } },
      expectAllowed: false
    },
    {
      name: 'Scenario 6: Valid feedback create',
      ctx: { auth: { uid: 'user_normal_123' }, dbUsers, path: '/feedbacks/fb_1', action: 'create', requestResourceData: { userId: 'user_normal_123', rating: 5, message: 'Test' } },
      expectAllowed: true
    },
    {
      name: 'Scenario 7: Same owner + same ID + identical payload retry',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/feedbacks/fb_1',
        action: 'update',
        resourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Test' },
        requestResourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Test' }
      },
      expectAllowed: true
    },
    {
      name: 'Scenario 8: Same owner + same ID + changed payload',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/feedbacks/fb_1',
        action: 'update',
        resourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Test' },
        requestResourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Changed Test' }
      },
      expectAllowed: false
    },
    {
      name: 'Scenario 9: Non-owner feedback update',
      ctx: {
        auth: { uid: 'user_attacker_99' },
        dbUsers,
        path: '/feedbacks/fb_1',
        action: 'update',
        resourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Test' },
        requestResourceData: { id: 'fb_1', userId: 'user_normal_123', message: 'Test' }
      },
      expectAllowed: false
    },
    {
      name: 'Scenario 10: Anonymous feedback create',
      ctx: { auth: null, dbUsers, path: '/feedbacks/fb_1', action: 'create', requestResourceData: { rating: 5, message: 'Test' } },
      expectAllowed: false
    },
    {
      name: 'Scenario 11: Permission-denied read cannot be treated as success',
      ctx: { auth: { uid: 'user_normal_123' }, dbUsers, path: '/feedbacks/fb_1', action: 'read' },
      expectAllowed: false
    },
    {
      name: 'Scenario 12: Network interruption after write, identical retry',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/feedbacks/fb_retry_1',
        action: 'update',
        resourceData: { id: 'fb_retry_1', userId: 'user_normal_123', message: 'Offline Item' },
        requestResourceData: { id: 'fb_retry_1', userId: 'user_normal_123', message: 'Offline Item' }
      },
      expectAllowed: true
    },
    {
      name: "Scenario 13: Account switch cannot submit another user's queued item",
      ctx: { auth: { uid: 'user_switched_77' }, dbUsers, path: '/complaints/cmp_queued_1', action: 'create', requestResourceData: { userId: 'user_original_88' } },
      expectAllowed: false
    },
    {
      name: 'Scenario 14: Corrections owner/staff read permissions remain correct',
      ctx: { auth: { uid: 'user_normal_123' }, dbUsers, path: '/corrections/cor_1', action: 'read', resourceData: { userId: 'user_normal_123' } },
      expectAllowed: true
    },
    // ==========================================
    // PHASE 1F-A: CORE HELPER & NOTIFICATION HARDENING TESTS
    // ==========================================
    {
      name: 'Phase 1F-A [1a]: Unverified allowlisted Super Admin email (email_verified: false) is DENIED Super Admin write',
      ctx: {
        auth: { uid: 'spoofed_super_1', token: { email: 'mdzosimuddin31@gmail.com', email_verified: false } },
        dbUsers,
        path: '/site_settings/footer',
        action: 'update',
        resourceData: { copyright: '2026' },
        requestResourceData: { copyright: 'Hacked' }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [1b]: Unverified allowlisted Super Admin email (even with super_admin DB role) is DENIED',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: false } },
        dbUsers,
        path: '/site_settings/footer',
        action: 'update',
        resourceData: { copyright: '2026' },
        requestResourceData: { copyright: 'Hacked' }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [2]: Verified allowlisted Super Admin email (email_verified: true) is ACCEPTED',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/site_settings/footer',
        action: 'update',
        resourceData: { copyright: '2026' },
        requestResourceData: { copyright: '2026 Our Puthia' }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [3]: Ordinary phone-authenticated user (email_verified: false) is NOT globally rejected',
      ctx: {
        auth: { uid: 'user_phone_555', token: { email: '8801700000000@puthiadiary.com', email_verified: false } },
        dbUsers,
        path: '/users/user_phone_555',
        action: 'update',
        resourceData: { role: 'user', name: 'Phone User' },
        requestResourceData: { role: 'user', name: 'Updated Phone User' }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [4a]: Blocked staff user (isBlocked: true) is DENIED staff privileges',
      ctx: {
        auth: { uid: 'blocked_staff_777' },
        dbUsers,
        path: '/site_settings/general',
        action: 'update',
        resourceData: { siteName: 'Our Puthia' },
        requestResourceData: { siteName: 'Blocked Staff Edit' }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [4b]: Banned admin user (isBanned: true / status: banned) is DENIED admin privileges',
      ctx: {
        auth: { uid: 'banned_admin_888' },
        dbUsers,
        path: '/users/user_normal_123',
        action: 'delete',
        resourceData: { role: 'user' }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [4c]: Suspended super_admin user (status: suspended) is DENIED super_admin privileges',
      ctx: {
        auth: { uid: 'suspended_super_999', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/site_settings/footer',
        action: 'update',
        resourceData: { copyright: '2026' },
        requestResourceData: { copyright: 'Suspended Edit' }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [5a]: Notification client-side CREATE is DENIED for standard user',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_client_1',
        action: 'create',
        requestResourceData: {
          userId: 'user_victim_789',
          recipientId: 'user_victim_789',
          actorId: 'user_normal_123',
          type: 'comment',
          title: 'Fake',
          message: 'Injected from client'
        }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [5b]: Notification client-side CREATE is DENIED even for staff/admin (must use Admin SDK API)',
      ctx: {
        auth: { uid: 'admin_josim_31', token: { email: 'mdzosimuddin31@gmail.com', email_verified: true } },
        dbUsers,
        path: '/notifications/notif_client_2',
        action: 'create',
        requestResourceData: {
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'admin_josim_31',
          type: 'system_notification',
          title: 'System',
          message: 'Direct client create'
        }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [5c]: Merge-write to nonexistent notification document is DENIED',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/nonexistent_notif_999',
        action: ' update'.trim() as 'update',
        resourceData: null,
        requestResourceData: { read: true, isRead: true, updatedAt: 1700000000000 }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [6]: Notification recipient can READ using recipientId even when userId is absent',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_legacy_recipient',
        action: 'read',
        resourceData: {
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          type: 'comment',
          title: 'New Comment',
          message: 'Someone commented on your post',
          read: false
        }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [7a]: Notification recipient can UPDATE permitted state fields (read, isRead, isPinned, actionStatus, updatedAt)',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_state_1',
        action: 'update',
        resourceData: {
          id: 'notif_state_1',
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          senderId: 'staff_editor_456',
          type: 'friend_request',
          title: 'Friend Request',
          message: 'Sent you a request',
          read: false,
          isRead: false,
          isPinned: false,
          isSaved: false,
          actionStatus: 'pending'
        },
        requestResourceData: {
          read: true,
          isRead: true,
          isPinned: true,
          isSaved: true,
          actionStatus: 'accepted',
          updatedAt: 1700000005000
        }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [7b]: Notification recipient can UPDATE via markAllAsRead merge payload when immutable fields match existing',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_merge_1',
        action: 'update',
        resourceData: {
          id: 'notif_merge_1',
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          senderId: 'staff_editor_456',
          type: 'reaction',
          title: 'New Reaction',
          message: 'Liked your post',
          read: false,
          isRead: false,
          isPinned: false
        },
        requestResourceData: {
          id: 'notif_merge_1',
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          senderId: 'staff_editor_456',
          type: 'reaction',
          title: 'New Reaction',
          message: 'Liked your post',
          read: true,
          isRead: true,
          isPinned: false,
          updatedAt: 1700000009000
        }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [8a]: Notification recipient CANNOT modify immutable content fields (title/message/type)',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_immut_1',
        action: 'update',
        resourceData: {
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          senderId: 'staff_editor_456',
          type: 'comment',
          title: 'Original Title',
          message: 'Original Message',
          read: false
        },
        requestResourceData: {
          read: true,
          title: 'Tampered Official Notice',
          message: 'Tampered Message'
        }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [8b]: Notification recipient CANNOT modify immutable identity fields (actorId/senderId/userId/recipientId)',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_immut_2',
        action: 'update',
        resourceData: {
          userId: 'user_normal_123',
          recipientId: 'user_normal_123',
          actorId: 'staff_editor_456',
          senderId: 'staff_editor_456',
          type: 'comment',
          title: 'Original Title',
          message: 'Original Message',
          read: false
        },
        requestResourceData: {
          read: true,
          actorId: 'admin_josim_31'
        }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [9]: Other users CANNOT update or delete another user notification',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notifications/notif_victim_1',
        action: 'update',
        resourceData: {
          userId: 'user_victim_789',
          recipientId: 'user_victim_789',
          actorId: 'staff_editor_456',
          type: 'comment',
          title: 'Private',
          message: 'Private text',
          read: false
        },
        requestResourceData: {
          read: true
        }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [10]: Active staff user can READ and DELETE notifications per established policy',
      ctx: {
        auth: { uid: 'staff_editor_456' },
        dbUsers,
        path: '/notifications/notif_victim_1',
        action: 'delete',
        resourceData: {
          userId: 'user_victim_789',
          recipientId: 'user_victim_789',
          actorId: 'user_normal_123',
          type: 'comment',
          title: 'Spam',
          message: 'Spam notification',
          read: false
        }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [11a]: Owner can UPDATE notification_preferences when securityAlerts == true',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notification_preferences/user_normal_123',
        action: 'update',
        resourceData: { pushEnabled: true, securityAlerts: true },
        requestResourceData: { pushEnabled: false, securityAlerts: true }
      },
      expectAllowed: true
    },
    {
      name: 'Phase 1F-A [11b]: Owner CANNOT disable securityAlerts (securityAlerts: false) on notification_preferences',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notification_preferences/user_normal_123',
        action: 'update',
        resourceData: { pushEnabled: true, securityAlerts: true },
        requestResourceData: { pushEnabled: false, securityAlerts: false }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [11c]: Owner CANNOT delete notification_preferences (restricted to staff)',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/notification_preferences/user_normal_123',
        action: 'delete',
        resourceData: { pushEnabled: true, securityAlerts: true }
      },
      expectAllowed: false
    },
    {
      name: 'Phase 1F-A [11d]: Staff CAN delete notification_preferences',
      ctx: {
        auth: { uid: 'staff_editor_456' },
        dbUsers,
        path: '/notification_preferences/user_normal_123',
        action: 'delete',
        resourceData: { pushEnabled: true, securityAlerts: true }
      },
      expectAllowed: true
    },
    // ==========================================
    // GALLERY ALBUMS, VIDEOS & ITEMS SECURITY TESTS
    // ==========================================
    {
      name: 'Gallery [1]: Staff can CREATE and batch-UPDATE photo_albums',
      ctx: {
        auth: { uid: 'staff_editor_456' },
        dbUsers,
        path: '/photo_albums/album_puthia_01',
        action: 'update',
        resourceData: { title: 'পুঠিয়া রাজবাড়ি', status: 'approved', photos: [] },
        requestResourceData: { photos: [{ id: 'p1', url: 'https://example.com/1.jpg', caption: 'Photo 1' }] }
      },
      expectAllowed: true
    },
    {
      name: 'Gallery [2]: Non-owner standard user CANNOT tamper with photo_albums photos or status',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/photo_albums/album_puthia_01',
        action: 'update',
        resourceData: { title: 'পুঠিয়া রাজবাড়ি', status: 'approved', photos: [], createdByUid: 'staff_editor_456' },
        requestResourceData: { photos: [{ id: 'p_evil', url: 'https://evil.com/x.jpg', caption: 'Tampered' }] }
      },
      expectAllowed: false
    },
    {
      name: 'Gallery [3]: Public/unauthenticated viewer CAN increment views/likes on photo_albums',
      ctx: {
        auth: null,
        dbUsers,
        path: '/photo_albums/album_puthia_01',
        action: 'update',
        resourceData: { title: 'পুঠিয়া রাজবাড়ি', status: 'approved', photos: [], views: 10, likes: 2 },
        requestResourceData: { views: 11, likes: 3 }
      },
      expectAllowed: true
    },
    {
      name: 'Gallery [4]: Non-staff user CANNOT write to /gallery_items',
      ctx: {
        auth: { uid: 'user_normal_123' },
        dbUsers,
        path: '/gallery_items/item_1',
        action: 'create',
        requestResourceData: { type: 'photo', title: 'Unauthorized', url: 'https://example.com/1.jpg', isActive: true }
      },
      expectAllowed: false
    },
    {
      name: 'Gallery [5]: Staff CAN create /gallery_items',
      ctx: {
        auth: { uid: 'staff_editor_456' },
        dbUsers,
        path: '/gallery_items/item_1',
        action: 'create',
        requestResourceData: { type: 'photo', title: 'Verified Highlight', url: 'https://example.com/1.jpg', isActive: true }
      },
      expectAllowed: true
    }
  ];

  return testCases;
}

// ==========================================
// 5. TEST SUITE EXECUTOR
// ==========================================
async function main() {
  const emulatorRan = await runEmulatorTestSuite();
  const structureCheck = verifyActualRulesFileStructure();

  console.log('\n==================================================');
  console.log('3. EXECUTING STRUCTURAL SECURITY RULES SUITE');
  console.log('==================================================\n');

  const testCases = buildTestCases();
  let passed = 0;
  let failed = 0;

  for (const t of testCases) {
    const allowed = evaluateFirestoreRules(t.ctx);
    if (allowed === t.expectAllowed) {
      console.log(`[PASS] ${t.name}`);
      passed++;
    } else {
      console.error(`[FAIL] ${t.name} (Expected ${t.expectAllowed ? 'ALLOW' : 'DENY'}, Got ${allowed ? 'ALLOW' : 'DENY'})`);
      failed++;
    }
  }

  const totalPassed = structureCheck.passed + passed;
  const totalFailed = structureCheck.failed + failed;

  console.log('\n==================================================');
  console.log(`SUMMARY: ${structureCheck.passed}/${structureCheck.passed + structureCheck.failed} Source Assertions + ${passed}/${testCases.length} Rule Scenarios Passed.`);
  console.log(`TOTAL PASSED: ${totalPassed} | TOTAL FAILED: ${totalFailed}`);
  console.log(`LIVE EMULATOR TEST: ${emulatorRan ? 'PASSED (Local Host)' : 'NOT RUN'}`);
  console.log('==================================================\n');

  if (totalFailed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
