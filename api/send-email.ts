import crypto from "node:crypto";

const DEFAULT_PROJECT_ID = "our-puthia-45c6e";
const DEFAULT_FIREBASE_WEB_API_KEY = "AIzaSyAEZ2x5TuIztbTW1MJLVW0DilEraAihNMM";
const RESEND_API_ENDPOINT = "https://api.resend.com/emails";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_AUTH_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/datastore",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SUPER_ADMIN_EMAIL_ALLOWLIST = new Set([
  "mdzosimuddin31@gmail.com",
]);
const PRIVILEGED_ROLES = new Set(["super_admin", "admin", "editor", "staff", "moderator"]);
const VALID_EMAIL_TYPES = new Set([
  "verify_email",
  "welcome",
  "security_alert",
  "profile_reminder",
  "announcement",
]);

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_USER_REQUESTS_PER_WINDOW = 8;
const MAX_STAFF_REQUESTS_PER_WINDOW = 40;
const MAX_IP_REQUESTS_PER_WINDOW = 30;
const MAX_BROADCAST_RECIPIENTS = 50;
const MAX_TRACKER_ENTRIES = 2000;

const userHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

interface ServiceAccountCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface EmailHubConfig {
  senderName: string;
  senderEmail: string;
  replyToEmail: string;
  supportEmail: string;
  websiteUrl: string;
  welcomeEmailEnabled: boolean;
  subjectTemplate: string;
  includeStarBonus: boolean;
  welcomeBonusStars: number;
  verificationEmailEnabled: boolean;
  verificationSubject: string;
  verificationButtonText: string;
  securityAlertEmailEnabled: boolean;
  securityAlertSubject: string;
  securityAlertButtonText: string;
  profileReminderEmailEnabled: boolean;
  profileReminderSubject: string;
  profileReminderButtonText: string;
  announcementEmailEnabled: boolean;
  announcementDefaultTitle: string;
  announcementDefaultDetails: string;
  announcementButtonText: string;
}

interface CallerContext {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  isStaff: boolean;
  isBlocked: boolean;
  welcomeEmailSent: boolean;
}

function isRateLimited(store: Map<string, number[]>, key: string, maxHits: number): boolean {
  const now = Date.now();
  if (store.size > MAX_TRACKER_ENTRIES) {
    for (const [k, timestamps] of store.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) store.delete(k);
      else store.set(k, fresh);
    }
  }
  const existing = (store.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (existing.length >= maxHits) {
    store.set(key, existing);
    return true;
  }
  existing.push(now);
  store.set(key, existing);
  return false;
}

function stripWrappingQuotes(value?: string): string {
  const trimmed = (value || "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function sanitizeSingleLine(value: unknown, fallback: string, maxLen = 160): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function sanitizeMultiline(value: unknown, fallback: string, maxLen = 2000): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHttpUrl(rawUrl: unknown, fallback = "https://ourputhia.com"): string {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:") return parsed.toString().replace(/\/$/, "");
    if (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
      return parsed.toString().replace(/\/$/, "");
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

function isSyntheticPhoneEmail(email?: string | null): boolean {
  if (!email) return true;
  const lower = email.trim().toLowerCase();
  return lower.endsWith("@puthiadiary.com") || lower.endsWith("@ourputhia.com");
}

function normalizePrivateKey(rawKey: string): string {
  return stripWrappingQuotes(rawKey).replace(/\\n/g, "\n");
}

function resolveServiceAccountFromEnv(): ServiceAccountCreds | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith("{")
        ? rawJson
        : Buffer.from(rawJson, "base64").toString("utf8").trim();
      const parsed = JSON.parse(jsonText);
      const projectId =
        parsed.project_id ||
        parsed.projectId ||
        process.env.FIREBASE_PROJECT_ID?.trim() ||
        process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
        DEFAULT_PROJECT_ID;
      const clientEmail = parsed.client_email || parsed.clientEmail;
      const privateKey = parsed.private_key || parsed.privateKey;
      if (clientEmail && privateKey) {
        return {
          projectId: String(projectId).trim(),
          clientEmail: String(clientEmail).trim(),
          privateKey: normalizePrivateKey(String(privateKey)),
        };
      }
    } catch {
      return null;
    }
  }

  const rawBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
  if (rawBase64) {
    try {
      const parsed = JSON.parse(Buffer.from(rawBase64, "base64").toString("utf8").trim());
      const projectId =
        parsed.project_id ||
        parsed.projectId ||
        process.env.FIREBASE_PROJECT_ID?.trim() ||
        process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
        DEFAULT_PROJECT_ID;
      const clientEmail = parsed.client_email || parsed.clientEmail;
      const privateKey = parsed.private_key || parsed.privateKey;
      if (clientEmail && privateKey) {
        return {
          projectId: String(projectId).trim(),
          clientEmail: String(clientEmail).trim(),
          privateKey: normalizePrivateKey(String(privateKey)),
        };
      }
    } catch {
      return null;
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (clientEmail && privateKey) {
    const projectId =
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      DEFAULT_PROJECT_ID;
    return {
      projectId,
      clientEmail,
      privateKey: normalizePrivateKey(privateKey),
    };
  }

  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function getGoogleAccessToken(creds: ServiceAccountCreds): Promise<string> {
  const nowMs = Date.now();
  if (cachedAccessToken && nowMs < cachedTokenExpiresAt - 60_000) {
    return cachedAccessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: GOOGLE_AUTH_SCOPES,
      aud: GOOGLE_TOKEN_ENDPOINT,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(`Google OAuth failed (${tokenRes.status}): ${errText.slice(0, 180)}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error("Missing access_token in Google OAuth response");
  }

  cachedAccessToken = tokenData.access_token;
  cachedTokenExpiresAt = nowMs + (tokenData.expires_in || 3600) * 1000;
  return cachedAccessToken;
}

function getFieldString(fields: Record<string, any> | undefined, key: string): string {
  const val = fields?.[key];
  if (!val) return "";
  if (typeof val.stringValue === "string") return val.stringValue;
  return "";
}

function getFieldBool(fields: Record<string, any> | undefined, key: string, defaultVal = false): boolean {
  const val = fields?.[key];
  if (!val) return defaultVal;
  if (typeof val.booleanValue === "boolean") return val.booleanValue;
  return defaultVal;
}

function getFieldNumber(fields: Record<string, any> | undefined, key: string, defaultVal = 0): number {
  const val = fields?.[key];
  if (!val) return defaultVal;
  if (val.integerValue !== undefined) return Number(val.integerValue) || defaultVal;
  if (val.doubleValue !== undefined) return Number(val.doubleValue) || defaultVal;
  return defaultVal;
}

async function verifyCallerToken(
  idToken: string,
  creds: ServiceAccountCreds,
  accessToken: string
): Promise<CallerContext | null> {
  const webApiKey =
    stripWrappingQuotes(process.env.FIREBASE_WEB_API_KEY) ||
    stripWrappingQuotes(process.env.VITE_FIREBASE_API_KEY) ||
    DEFAULT_FIREBASE_WEB_API_KEY;

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!lookupRes.ok) return null;
  const lookupData = (await lookupRes.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      displayName?: string;
      emailVerified?: boolean;
      disabled?: boolean;
    }>;
  };

  const tokenUser = lookupData.users?.[0];
  if (!tokenUser?.localId || tokenUser.disabled) return null;

  const uid = tokenUser.localId;
  const email = (tokenUser.email || "").trim().toLowerCase();
  const isAllowlistedAdmin = Boolean(tokenUser.emailVerified && SUPER_ADMIN_EMAIL_ALLOWLIST.has(email));

  let isStaff = isAllowlistedAdmin;
  let isBlocked = false;
  let displayName = tokenUser.displayName?.trim() || "সম্মানিত নাগরিক";
  let welcomeEmailSent = false;

  try {
    const userDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      creds.projectId
    )}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
    const userDocRes = await fetch(userDocUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userDocRes.ok) {
      const userDoc = (await userDocRes.json()) as { fields?: Record<string, any> };
      const role = getFieldString(userDoc.fields, "role").toLowerCase();
      isBlocked = getFieldBool(userDoc.fields, "isBlocked", false);
      welcomeEmailSent = getFieldBool(userDoc.fields, "welcomeEmailSent", false);
      const profileName = getFieldString(userDoc.fields, "name").trim();
      if (profileName) displayName = profileName;
      if (PRIVILEGED_ROLES.has(role)) {
        isStaff = true;
      }
    }
  } catch {
    // Non-fatal; allowlisted super admins still succeed
  }

  return {
    uid,
    email,
    displayName,
    emailVerified: Boolean(tokenUser.emailVerified),
    isStaff,
    isBlocked,
    welcomeEmailSent,
  };
}

async function markWelcomeEmailSent(
  creds: ServiceAccountCreds,
  accessToken: string,
  uid: string
): Promise<void> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      creds.projectId
    )}/databases/(default)/documents/users/${encodeURIComponent(uid)}?updateMask.fieldPaths=welcomeEmailSent`;
    await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          welcomeEmailSent: { booleanValue: true },
        },
      }),
    });
  } catch {
    // Non-fatal
  }
}

async function getEmailHubConfig(
  creds: ServiceAccountCreds,
  accessToken: string
): Promise<EmailHubConfig> {
  const defaults: EmailHubConfig = {
    senderName: "আমাদের পুঠিয়া টিম",
    senderEmail: "support@ourputhia.com",
    replyToEmail: "support@ourputhia.com",
    supportEmail: "support@ourputhia.com",
    websiteUrl: "https://ourputhia.com",
    welcomeEmailEnabled: true,
    subjectTemplate: "আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম! 💚",
    includeStarBonus: true,
    welcomeBonusStars: 20,
    verificationEmailEnabled: true,
    verificationSubject: "আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টের ইমেইল যাচাই করুন ✉️",
    verificationButtonText: "ইমেইল ভেরিফাই করুন",
    securityAlertEmailEnabled: true,
    securityAlertSubject: "সতর্কতা: আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টে নতুন বা নিরাপত্তা কার্যক্রম 🛡️",
    securityAlertButtonText: "অ্যাকাউন্টের নিরাপত্তা দেখুন",
    profileReminderEmailEnabled: true,
    profileReminderSubject: "আপনার “আমাদের পুঠিয়া” প্রোফাইল সম্পূর্ণ করুন 👤💚",
    profileReminderButtonText: "আমার প্রোফাইল সম্পূর্ণ করুন",
    announcementEmailEnabled: true,
    announcementDefaultTitle: "আমাদের পুঠিয়া পোর্টালে নতুন নাগরিক সেবা ও ফিচার সংযোজন",
    announcementDefaultDetails:
      "সম্মানিত নাগরিকগণের সুবিধার জন্য 'আমাদের পুঠিয়া' প্ল্যাটফর্মে নতুন নাগরিক সেবা যুক্ত করা হয়েছে।",
    announcementButtonText: "ওয়েবসাইটে দেখুন",
  };

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      creds.projectId
    )}/databases/(default)/documents/site_settings/email_config`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return defaults;
    const data = (await res.json()) as { fields?: Record<string, any> };
    const f = data.fields;
    return {
      senderName: sanitizeSingleLine(getFieldString(f, "senderName"), defaults.senderName, 80),
      senderEmail: getFieldString(f, "senderEmail").trim() || defaults.senderEmail,
      replyToEmail: getFieldString(f, "replyToEmail").trim() || defaults.replyToEmail,
      supportEmail: getFieldString(f, "supportEmail").trim() || defaults.supportEmail,
      websiteUrl: sanitizeHttpUrl(getFieldString(f, "websiteUrl"), defaults.websiteUrl),
      welcomeEmailEnabled: getFieldBool(f, "welcomeEmailEnabled", defaults.welcomeEmailEnabled),
      subjectTemplate: sanitizeSingleLine(getFieldString(f, "subjectTemplate"), defaults.subjectTemplate, 180),
      includeStarBonus: getFieldBool(f, "includeStarBonus", defaults.includeStarBonus),
      welcomeBonusStars: getFieldNumber(f, "welcomeBonusStars", defaults.welcomeBonusStars),
      verificationEmailEnabled: getFieldBool(f, "verificationEmailEnabled", defaults.verificationEmailEnabled),
      verificationSubject: sanitizeSingleLine(getFieldString(f, "verificationSubject"), defaults.verificationSubject, 180),
      verificationButtonText: sanitizeSingleLine(getFieldString(f, "verificationButtonText"), defaults.verificationButtonText, 60),
      securityAlertEmailEnabled: getFieldBool(f, "securityAlertEmailEnabled", defaults.securityAlertEmailEnabled),
      securityAlertSubject: sanitizeSingleLine(getFieldString(f, "securityAlertSubject"), defaults.securityAlertSubject, 180),
      securityAlertButtonText: sanitizeSingleLine(getFieldString(f, "securityAlertButtonText"), defaults.securityAlertButtonText, 60),
      profileReminderEmailEnabled: getFieldBool(f, "profileReminderEmailEnabled", defaults.profileReminderEmailEnabled),
      profileReminderSubject: sanitizeSingleLine(getFieldString(f, "profileReminderSubject"), defaults.profileReminderSubject, 180),
      profileReminderButtonText: sanitizeSingleLine(getFieldString(f, "profileReminderButtonText"), defaults.profileReminderButtonText, 60),
      announcementEmailEnabled: getFieldBool(f, "announcementEmailEnabled", defaults.announcementEmailEnabled),
      announcementDefaultTitle: sanitizeSingleLine(getFieldString(f, "announcementDefaultTitle"), defaults.announcementDefaultTitle, 180),
      announcementDefaultDetails: sanitizeMultiline(getFieldString(f, "announcementDefaultDetails"), defaults.announcementDefaultDetails, 2000),
      announcementButtonText: sanitizeSingleLine(getFieldString(f, "announcementButtonText"), defaults.announcementButtonText, 60),
    };
  } catch {
    return defaults;
  }
}

async function generateFirebaseEmailVerificationLink(
  creds: ServiceAccountCreds,
  accessToken: string,
  email: string,
  websiteUrl: string
): Promise<string> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/accounts:sendOobCode`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      requestType: "VERIFY_EMAIL",
      email,
      continueUrl: `${websiteUrl}/profile`,
      canHandleCodeInApp: false,
      returnOobLink: true,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`IdentityToolkit verify link failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as { oobLink?: string };
  if (!data.oobLink) {
    throw new Error("Missing oobLink in IdentityToolkit response");
  }

  try {
    const parsed = new URL(data.oobLink);
    const target = new URL(`${websiteUrl}/auth/action`);
    for (const key of ["mode", "oobCode", "apiKey", "continueUrl", "lang"]) {
      const val = parsed.searchParams.get(key);
      if (val) target.searchParams.set(key, val);
    }
    if (!target.searchParams.get("lang")) {
      target.searchParams.set("lang", "bn");
    }
    return target.toString();
  } catch {
    return data.oobLink;
  }
}

async function lookupAuthEmailsByUids(
  creds: ServiceAccountCreds,
  accessToken: string,
  uids: string[]
): Promise<Map<string, { email: string; displayName?: string }>> {
  const result = new Map<string, { email: string; displayName?: string }>();
  const uniqueUids = Array.from(new Set(uids.filter((u) => u && u !== "guest"))).slice(0, 100);
  for (let i = 0; i < uniqueUids.length; i += 25) {
    const chunk = uniqueUids.slice(i, i + 25);
    try {
      const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
        creds.projectId
      )}/accounts:lookup`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: chunk }),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        users?: Array<{ localId?: string; email?: string; displayName?: string; disabled?: boolean }>;
      };
      for (const u of data.users || []) {
        if (u.localId && !u.disabled && u.email) {
          result.set(u.localId, { email: u.email.trim().toLowerCase(), displayName: u.displayName });
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }
  return result;
}

async function findBroadcastRecipients(
  creds: ServiceAccountCreds,
  accessToken: string,
  filterIncompleteOnly: boolean,
  maxCount: number
): Promise<Array<{ email: string; name: string }>> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/databases/(default)/documents:runQuery`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "users" }],
        limit: 180,
      },
    }),
  });

  if (!res.ok) {
    return [];
  }

  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, any> } }>;
  const candidates: Array<{ uid: string; email: string; name: string }> = [];
  const needLookup: string[] = [];

  for (const row of rows) {
    const f = row.document?.fields;
    if (!f || !row.document?.name) continue;
    const uid = row.document.name.split("/").pop() || "";
    if (!uid) continue;
    if (getFieldBool(f, "isBlocked", false)) continue;

    // Respect email notification opt-out if explicitly disabled
    const notifMap = f.notificationSettings?.mapValue?.fields;
    if (notifMap && getFieldBool(notifMap, "notifEmail", true) === false) continue;

    if (filterIncompleteOnly) {
      const hasPhoto = Boolean(getFieldString(f, "photoURL").trim() || getFieldString(f, "avatarUrl").trim());
      const hasVillage = Boolean(getFieldString(f, "village").trim());
      const hasBio = Boolean(getFieldString(f, "bio").trim());
      const hasOccupation = Boolean(getFieldString(f, "occupation").trim());
      const alreadyComplete = hasPhoto && hasVillage && hasBio && hasOccupation;
      if (alreadyComplete) continue;
    }

    const email = getFieldString(f, "email").trim().toLowerCase();
    const name = getFieldString(f, "name").trim() || getFieldString(f, "displayName").trim() || "সম্মানিত নাগরিক";

    if (email && EMAIL_REGEX.test(email) && !isSyntheticPhoneEmail(email)) {
      candidates.push({ uid, email, name });
    } else {
      needLookup.push(uid);
      candidates.push({ uid, email: "", name });
    }
  }

  const authMap = needLookup.length > 0 ? await lookupAuthEmailsByUids(creds, accessToken, needLookup) : new Map();
  const unique = new Map<string, { email: string; name: string }>();

  for (const c of candidates) {
    let resolvedEmail = c.email;
    let resolvedName = c.name;
    if (!resolvedEmail) {
      const authInfo = authMap.get(c.uid);
      if (authInfo?.email) {
        resolvedEmail = authInfo.email;
        if (resolvedName === "সম্মানিত নাগরিক" && authInfo.displayName) {
          resolvedName = authInfo.displayName;
        }
      }
    }
    if (!resolvedEmail || !EMAIL_REGEX.test(resolvedEmail) || isSyntheticPhoneEmail(resolvedEmail)) continue;
    if (!unique.has(resolvedEmail)) {
      unique.set(resolvedEmail, { email: resolvedEmail, name: resolvedName });
    }
    if (unique.size >= maxCount) break;
  }

  return Array.from(unique.values());
}

function buildFromCandidates(rawFrom?: string, customSenderName?: string): string[] {
  const trimmed = stripWrappingQuotes(rawFrom);
  let emailPart = "support@ourputhia.com";
  let namePart = sanitizeSingleLine(customSenderName, "আমাদের পুঠিয়া", 60);

  if (trimmed) {
    const angleMatch = trimmed.match(/^(.*)<([^>]+)>$/);
    if (angleMatch) {
      const parsedName = stripWrappingQuotes(angleMatch[1]);
      const parsedEmail = stripWrappingQuotes(angleMatch[2]);
      if (parsedEmail && EMAIL_REGEX.test(parsedEmail)) emailPart = parsedEmail;
      if (parsedName && !customSenderName) namePart = parsedName;
    } else if (EMAIL_REGEX.test(trimmed)) {
      emailPart = trimmed;
    }
  }

  const utf8Display = `${namePart} <${emailPart}>`;
  const asciiDisplay = `Our Puthia <${emailPart}>`;
  const rfc2047Display = /[^\x00-\x7F]/.test(namePart)
    ? `=?UTF-8?B?${Buffer.from(namePart, "utf8").toString("base64")}?= <${emailPart}>`
    : utf8Display;

  return Array.from(new Set([utf8Display, asciiDisplay, emailPart, rfc2047Display]));
}

function extractSafeResendError(rawBody: string): string {
  const sanitize = (msg: string) =>
    msg
      .replace(/re_[A-Za-z0-9_]+/g, "[key]")
      .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);

  try {
    const parsed = JSON.parse(rawBody);
    const parts = [parsed?.name, parsed?.message].filter((v) => typeof v === "string" && v.trim());
    if (parts.length > 0) return sanitize(parts.join(": "));
  } catch {
    // Plain text fallback
  }
  return sanitize(rawBody);
}

async function sendViaResend(
  resendApiKey: string,
  fromCandidates: string[],
  replyToAddress: string | undefined,
  toEmail: string,
  subject: string,
  html: string,
  text: string
): Promise<{ ok: boolean; status: number; error: string }> {
  const sendAttempt = (fromHeader: string, includeReplyTo = true) =>
    fetch(RESEND_API_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "our-puthia-mailer/1.0",
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [toEmail],
        ...(includeReplyTo && replyToAddress ? { reply_to: [replyToAddress] } : {}),
        subject,
        html,
        text,
      }),
    });

  let res = await sendAttempt(fromCandidates[0], true);
  for (let i = 1; i < fromCandidates.length && (res.status === 400 || res.status === 422); i++) {
    res = await sendAttempt(fromCandidates[i], true);
  }
  if (res.status === 422 && replyToAddress) {
    res = await sendAttempt(fromCandidates[1] || fromCandidates[0], false);
  }

  if (res.ok) {
    return { ok: true, status: res.status, error: "" };
  }
  const errText = await res.text().catch(() => "");
  return { ok: false, status: res.status, error: extractSafeResendError(errText) };
}

function buildVerificationEmailContent(params: {
  name: string;
  email: string;
  verifyLink: string;
  cfg: EmailHubConfig;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name);
  const safeEmail = escapeHtml(params.email);
  const safeLink = escapeHtml(params.verifyLink);
  const safeBtn = escapeHtml(params.cfg.verificationButtonText);
  const safeSender = escapeHtml(params.cfg.senderName);
  const safeUrl = escapeHtml(params.cfg.websiteUrl);
  const subject = params.cfg.verificationSubject;

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f3f6f4; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f3f6f4; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 22px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 60%, #004d33 100%); padding: 28px 28px 24px; text-align: center; color: #ffffff;">
              <p style="margin: 0; font-size: 13px; font-weight: 800; color: #a7f3d0;">আমাদের পুঠিয়া • অ্যাকাউন্ট নিরাপত্তা</p>
              <h1 style="margin: 8px 0 0; font-size: 24px; font-weight: 900; color: #ffffff;">✉️ ইমেইল ঠিকানা যাচাই করুন</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px;">
              <p style="margin: 0 0 12px; font-size: 16px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</p>
              <p style="margin: 0 0 14px; font-size: 15px; color: #334155;">
                “আমাদের পুঠিয়া” পোর্টালে আপনার ইমেইল ঠিকানা (<strong>${safeEmail}</strong>) যাচাই করার জন্য নিচের বাটনে ক্লিক করুন।
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #edf7f1; border: 1px solid #ccebd8; border-radius: 16px; margin: 22px 0;">
                <tr>
                  <td align="center" style="padding: 22px 18px;">
                    <a href="${safeLink}" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 34px; border-radius: 12px;">
                      ✅ ${safeBtn}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 16px; font-size: 13px; color: #475569;">
                আপনি যদি এই অ্যাকাউন্ট তৈরি বা ইমেইল পরিবর্তনের অনুরোধ না করে থাকেন, তাহলে এই বার্তাটি উপেক্ষা করুন।
              </p>
              <p style="margin: 0 0 4px; font-size: 14px; color: #64748b;">শুভেচ্ছান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #007a55;">${safeSender}</p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <a href="${safeUrl}" target="_blank" style="color: #0e7a46; text-decoration: none; font-weight: 700;">${safeUrl}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `প্রিয় ${params.name},

আমাদের পুঠিয়া পোর্টালে আপনার ইমেইল (${params.email}) যাচাই করতে নিচের লিংকে ক্লিক করুন:
${params.verifyLink}

আপনি এই অনুরোধ না করে থাকলে ইমেইলটি উপেক্ষা করুন।

শুভেচ্ছান্তে,
${params.cfg.senderName}
${params.cfg.websiteUrl}`;

  return { subject, html, text };
}

function buildWelcomeEmailContent(params: {
  name: string;
  cfg: EmailHubConfig;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name);
  const safeSender = escapeHtml(params.cfg.senderName);
  const safeSupport = escapeHtml(params.cfg.supportEmail);
  const safeUrl = escapeHtml(params.cfg.websiteUrl);
  const stars = params.cfg.includeStarBonus ? params.cfg.welcomeBonusStars || 20 : 0;
  const subject = params.cfg.subjectTemplate;

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 26px; overflow: hidden; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 55%, #004d33 100%); padding: 38px 28px 32px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 28px; font-weight: 900; color: #ffffff;">🏛️ আমাদের পুঠিয়া</h1>
              <p style="margin: 8px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600;">ঐতিহ্য ও আধুনিকতার ডিজিটাল নাগরিক প্ল্যাটফর্ম</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 28px 26px;">
              <h2 style="margin: 0 0 8px; font-size: 22px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</h2>
              <div style="display: inline-block; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 6px 14px; border-radius: 20px; font-size: 15px; font-weight: 800; color: #047857; margin-bottom: 18px;">
                আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম! 💚
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
                আমাদের সঙ্গে যুক্ত হওয়ার জন্য আপনাকে অসংখ্য ধন্যবাদ। পুঠিয়ার মানুষ, ঐতিহ্য, সংস্কৃতি ও কমিউনিটির সঙ্গে সংযুক্ত থাকার এই যাত্রায় আপনাকে পাশে পেয়ে আমরা আনন্দিত।
              </p>
              ${
                stars > 0
                  ? `<div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 14px; padding: 12px 16px; margin-bottom: 20px; font-size: 14px; font-weight: 700; color: #92400e;">⭐ স্বাগতম উপহার: আপনার অ্যাকাউন্টে ${stars} সিভিক স্টার বোনাস যুক্ত হয়েছে!</div>`
                  : ""
              }
              <table role="presentation" width="100%" style="margin: 24px 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}/profile?edit=true" target="_blank" style="display: inline-block; background-color: #007a55; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 34px; border-radius: 50px;">
                      👉 এখনই প্রোফাইল সম্পন্ন করুন ও সেবা দেখুন
                    </a>
                  </td>
                </tr>
              </table>
              <div style="margin-bottom: 22px; padding-bottom: 18px; border-bottom: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 14px; color: #64748b;">আন্তরিক শুভেচ্ছান্তে,</p>
                <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: #007a55;">${safeSender}</h4>
              </div>
              <p style="margin: 0; font-size: 13px; color: #475569;">
                📧 সাপোর্ট: <a href="mailto:${safeSupport}" style="color: #007a55; text-decoration: none; font-weight: 600;">${safeSupport}</a> • 🌐 <a href="${safeUrl}" target="_blank" style="color: #007a55; text-decoration: none; font-weight: 600;">${safeUrl}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `প্রিয় ${params.name},
আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম! 💚

আমাদের সঙ্গে যুক্ত হওয়ার জন্য আপনাকে অসংখ্য ধন্যবাদ।${stars > 0 ? `\nস্বাগতম উপহার: আপনার অ্যাকাউন্টে ${stars} সিভিক স্টার বোনাস যুক্ত হয়েছে।` : ""}

প্রোফাইল সম্পন্ন করুন: ${params.cfg.websiteUrl}/profile?edit=true

আন্তরিক শুভেচ্ছান্তে,
${params.cfg.senderName}
${params.cfg.websiteUrl}`;

  return { subject, html, text };
}

function formatBangladeshTimestamp(date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat("bn-BD", {
      timeZone: "Asia/Dhaka",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
    return `${formatted} (বাংলাদেশ সময়)`;
  } catch {
    return date.toISOString();
  }
}

function parseFriendlyDevice(raw: string): string {
  const ua = String(raw || "").trim();
  if (!ua) return "ওয়েব ব্রাউজার / মোবাইল";
  // If already a clean friendly label (not a raw UA string), keep it
  if (!/Mozilla\/|AppleWebKit\/|KHTML|Gecko\/|Chrome\/|Safari\/|Firefox\/|Edg\//i.test(ua)) {
    return ua.slice(0, 80);
  }

  let os = "অজানা ডিভাইস";
  const androidMatch = ua.match(/Android\s*([0-9]+)?/i);
  if (androidMatch) {
    os = androidMatch[1] ? `Android ${androidMatch[1]} মোবাইল` : "Android মোবাইল";
  } else if (/iPhone/i.test(ua)) {
    os = "iPhone";
  } else if (/iPad/i.test(ua)) {
    os = "iPad";
  } else if (/Windows NT 10/i.test(ua)) {
    os = "Windows 10/11 পিসি";
  } else if (/Windows/i.test(ua)) {
    os = "Windows পিসি";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "Mac কম্পিউটার";
  } else if (/CrOS/i.test(ua)) {
    os = "Chromebook";
  } else if (/Linux/i.test(ua)) {
    os = "Linux কম্পিউটার";
  }

  let browser = "ওয়েব ব্রাউজার";
  if (/Edg\//i.test(ua)) {
    browser = "Microsoft Edge";
  } else if (/OPR\/|Opera/i.test(ua)) {
    browser = "Opera";
  } else if (/SamsungBrowser/i.test(ua)) {
    browser = "Samsung Internet";
  } else if (/Firefox\/|FxiOS/i.test(ua)) {
    browser = "Mozilla Firefox";
  } else if (/FBAN|FBAV|Instagram/i.test(ua)) {
    browser = "ইন-অ্যাপ ব্রাউজার";
  } else if (/Chrome\/|CriOS/i.test(ua)) {
    browser = "Google Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = "Safari";
  }

  return `${os} · ${browser}`;
}

function isPublicIp(ip: string): boolean {
  if (!ip || ip === "unknown" || ip === "::1" || ip === "127.0.0.1") return false;
  if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) return false;
  if (/^(fc|fd|fe80)/i.test(ip)) return false;
  return /^[0-9a-fA-F.:]+$/.test(ip);
}

function decodeHeaderValue(val: unknown): string {
  if (typeof val !== "string" || !val.trim()) return "";
  try {
    return decodeURIComponent(val.trim());
  } catch {
    return val.trim();
  }
}

function countryCodeToName(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!upper) return "";
  if (upper === "BD") return "বাংলাদেশ";
  try {
    const names = new Intl.DisplayNames(["bn"], { type: "region" });
    return names.of(upper) || upper;
  } catch {
    return upper;
  }
}

async function resolveRealtimeLocation(req: any): Promise<{ location: string; ip: string }> {
  const ip = getClientIp(req);
  const cleanIp = ip && ip !== "unknown" ? ip : "";

  // 1. Prefer zero-latency Vercel Edge geo headers (real-time per request)
  const vercelCity = decodeHeaderValue(req.headers?.["x-vercel-ip-city"]);
  const vercelRegion = decodeHeaderValue(req.headers?.["x-vercel-ip-country-region"]);
  const vercelCountryRaw = decodeHeaderValue(req.headers?.["x-vercel-ip-country"]);
  const vercelCountry = countryCodeToName(vercelCountryRaw);

  const headerParts = [vercelCity, vercelRegion && vercelRegion !== vercelCity ? vercelRegion : "", vercelCountry]
    .filter(Boolean);
  if (headerParts.length > 0) {
    return {
      location: headerParts.join(", "),
      ip: cleanIp,
    };
  }

  // 2. Fallback: server-side public IP geolocation lookup (no API key required, 2.5s timeout)
  if (isPublicIp(cleanIp)) {
    try {
      const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (geoRes.ok) {
        const geo = await geoRes.json();
        if (geo?.success !== false) {
          const city = typeof geo?.city === "string" ? geo.city.trim() : "";
          const region = typeof geo?.region === "string" ? geo.region.trim() : "";
          const country =
            typeof geo?.country_code === "string"
              ? countryCodeToName(geo.country_code)
              : typeof geo?.country === "string"
              ? geo.country.trim()
              : "";
          const parts = [city, region && region !== city ? region : "", country].filter(Boolean);
          if (parts.length > 0) {
            return {
              location: parts.join(", "),
              ip: cleanIp,
            };
          }
        }
      }
    } catch {
      // Ignore geolocation lookup timeout/error gracefully
    }
  }

  return {
    location: cleanIp ? "অবস্থান নির্ণয় করা যায়নি" : "অজানা অবস্থান",
    ip: cleanIp,
  };
}

function buildSecurityAlertEmailContent(params: {
  name: string;
  time: string;
  device: string;
  location: string;
  ip?: string;
  reason: string;
  cfg: EmailHubConfig;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name);
  const safeTime = escapeHtml(params.time);
  const safeDevice = escapeHtml(params.device);
  const safeLocation = escapeHtml(params.location);
  const safeIp = params.ip ? escapeHtml(params.ip) : "";
  const safeReason = escapeHtml(params.reason);
  const safeBtn = escapeHtml(params.cfg.securityAlertButtonText);
  const safeUrl = escapeHtml(params.cfg.websiteUrl);
  const securityPageUrl = `${safeUrl}/account-security`;
  const subject = params.cfg.securityAlertSubject;

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 24px; overflow: hidden; border: 1px solid #fecaca; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #991b1b 0%, #b91c1c 55%, #7f1d1d 100%); padding: 30px 28px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 900; color: #ffffff;">🛡️ অ্যাকাউন্ট নিরাপত্তা সতর্কতা</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #fecaca; font-weight: 600;">আমাদের পুঠিয়া নিরাপত্তা কেন্দ্র</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px;">
              <p style="margin: 0 0 12px; font-size: 17px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</p>
              <p style="margin: 0 0 18px; font-size: 15px; color: #334155;">${safeReason}</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 16px 18px; margin-bottom: 20px; font-size: 14px; line-height: 1.65;">
                <p style="margin: 0 0 6px;">⏰ <strong>সময়:</strong> ${safeTime}</p>
                <p style="margin: 0 0 6px;">📱 <strong>ডিভাইস:</strong> ${safeDevice}</p>
                <p style="margin: ${safeIp ? "0 0 6px" : "0"};">📍 <strong>অবস্থান:</strong> ${safeLocation}</p>
                ${safeIp ? `<p style="margin: 0;">🌐 <strong>আইপি ঠিকানা:</strong> <span style="font-family: monospace;">${safeIp}</span></p>` : ""}
              </div>
              <p style="margin: 0 0 20px; font-size: 14px; color: #b91c1c; font-weight: 600;">
                এই কাজটি আপনি নিজে করে থাকলে বার্তাটি উপেক্ষা করুন। অন্যথায় দ্রুত পাসওয়ার্ড পরিবর্তন করুন।
              </p>
              <table role="presentation" width="100%" style="margin: 20px 0 24px;">
                <tr>
                  <td align="center">
                    <a href="${securityPageUrl}" target="_blank" style="display: inline-block; background-color: #dc2626; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 32px; border-radius: 50px;">
                      👉 ${safeBtn}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0; font-size: 14px; font-weight: 800; color: #991b1b;">আমাদের পুঠিয়া নিরাপত্তা টিম</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `প্রিয় ${params.name},

${params.reason}

সময়: ${params.time}
ডিভাইস: ${params.device}
অবস্থান: ${params.location}${params.ip ? `\nআইপি ঠিকানা: ${params.ip}` : ""}

আপনি নিজে এই কাজটি না করে থাকলে দ্রুত আপনার অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন করুন:
${params.cfg.websiteUrl}/account-security

আমাদের পুঠিয়া নিরাপত্তা টিম`;

  return { subject, html, text };
}

function buildProfileReminderEmailContent(params: {
  name: string;
  cfg: EmailHubConfig;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name);
  const safeBtn = escapeHtml(params.cfg.profileReminderButtonText);
  const safeSender = escapeHtml(params.cfg.senderName);
  const safeUrl = escapeHtml(params.cfg.websiteUrl);
  const subject = params.cfg.profileReminderSubject;

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 24px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 55%, #004d33 100%); padding: 32px 28px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 900; color: #ffffff;">👤 আপনার প্রোফাইল সম্পূর্ণ করুন</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600;">আমাদের পুঠিয়া নাগরিক কমিউনিটি</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px;">
              <p style="margin: 0 0 12px; font-size: 17px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</p>
              <p style="margin: 0 0 16px; font-size: 15px; color: #334155;">
                “আমাদের পুঠিয়া” পরিবারের সঙ্গে থাকার জন্য ধন্যবাদ! 💚 আপনার প্রোফাইলের কিছু তথ্য (যেমন প্রোফাইল ছবি, গ্রাম, পেশা বা সংক্ষিপ্ত পরিচিতি) এখনো যোগ করা বাকি রয়েছে।
              </p>
              <table role="presentation" width="100%" style="margin: 22px 0 24px;">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}/profile?edit=true" target="_blank" style="display: inline-block; background-color: #007a55; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 34px; border-radius: 50px;">
                      👉 ${safeBtn}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 4px; font-size: 14px; color: #64748b;">শুভেচ্ছান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #007a55;">${safeSender}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `প্রিয় ${params.name},

“আমাদের পুঠিয়া” পরিবারের সঙ্গে থাকার জন্য ধন্যবাদ! আপনার প্রোফাইলের কিছু তথ্য এখনো অসম্পূর্ণ রয়েছে। প্রোফাইল সম্পূর্ণ করতে ভিজিট করুন:
${params.cfg.websiteUrl}/profile?edit=true

শুভেচ্ছান্তে,
${params.cfg.senderName}`;

  return { subject, html, text };
}

function buildAnnouncementEmailContent(params: {
  name: string;
  title: string;
  details: string;
  effectiveDate: string;
  websiteLink: string;
  cfg: EmailHubConfig;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name);
  const safeTitle = escapeHtml(params.title);
  const safeDetailsHtml = escapeHtml(params.details).replace(/\n/g, "<br />");
  const safeDate = escapeHtml(params.effectiveDate);
  const safeBtn = escapeHtml(params.cfg.announcementButtonText);
  const safeSender = escapeHtml(params.cfg.senderName);
  const safeLink = escapeHtml(params.websiteLink);
  const subject = `📢 ঘোষণা: ${params.title} — আমাদের পুঠিয়া`;

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 26px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 55%, #004d33 100%); padding: 32px 28px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 25px; font-weight: 900; color: #ffffff;">📢 আমাদের পুঠিয়া</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600;">গুরুত্বপূর্ণ ওয়েবসাইট আপডেট ও ঘোষণা</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px;">
              <p style="margin: 0 0 12px; font-size: 17px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 20px; margin-bottom: 22px;">
                <p style="margin: 0 0 6px; font-size: 11px; font-weight: 800; color: #007a55; text-transform: uppercase;">ঘোষণার শিরোনাম</p>
                <h3 style="margin: 0 0 12px; font-size: 18px; font-weight: 800; color: #0f172a;">${safeTitle}</h3>
                <div style="font-size: 14px; line-height: 1.75; color: #334155; margin-bottom: 14px;">${safeDetailsHtml}</div>
                <span style="display: inline-block; background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 6px 12px; font-size: 12px; font-weight: 700; color: #047857;">📅 তারিখ: ${safeDate}</span>
              </div>
              <table role="presentation" width="100%" style="margin: 20px 0 24px;">
                <tr>
                  <td align="center">
                    <a href="${safeLink}" target="_blank" style="display: inline-block; background-color: #007a55; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 36px; border-radius: 50px;">
                      👉 ${safeBtn}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 4px; font-size: 14px; color: #64748b;">ধন্যবাদান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #007a55;">${safeSender}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `প্রিয় ${params.name},

ঘোষণার শিরোনাম: ${params.title}

${params.details}

তারিখ: ${params.effectiveDate}
বিস্তারিত দেখুন: ${params.websiteLink}

ধন্যবাদান্তে,
${params.cfg.senderName}`;

  return { subject, html, text };
}

function getClientIp(req: any): string {
  const forwarded = req.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return String(forwarded[0]).trim();
  }
  return req.socket?.remoteAddress || req.ip || "unknown";
}

function parseBody(req: any): Record<string, any> {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (typeof req.body === "object") return req.body;
  return {};
}

function sendJson(res: any, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(payload));
}

const ALLOWED_CORS_ORIGINS = new Set([
  "https://ourputhia.com",
  "https://www.ourputhia.com",
  "https://our-puthia-app.vercel.app",
]);

function applyStrictCors(req: any, res: any): void {
  const origin = req.headers?.origin;
  res.setHeader("Vary", "Origin");
  if (
    typeof origin === "string" &&
    (ALLOWED_CORS_ORIGINS.has(origin) ||
      /^https:\/\/our-puthia-app-[a-z0-9_-]+\.vercel\.app$/.test(origin) ||
      /^http:\/\/localhost:\d+$/.test(origin))
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
}

export default async function handler(req: any, res: any) {
  applyStrictCors(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method Not Allowed" });
  }

  // Enforce authentication header before anything else
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const idToken =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
  if (!idToken) {
    return sendJson(res, 401, {
      ok: false,
      error: "ইমেইল পাঠাতে অনুগ্রহ করে লগইন করুন।",
    });
  }

  const resendApiKey = stripWrappingQuotes(process.env.RESEND_API_KEY);
  const serviceAccount = resolveServiceAccountFromEnv();
  if (!resendApiKey || !serviceAccount) {
    return sendJson(res, 503, {
      ok: false,
      error: "সার্ভার ইমেইল কনফিগারেশন এখনো সম্পন্ন হয়নি।",
      reason: "server_mailer_unconfigured",
    });
  }

  let accessToken = "";
  try {
    accessToken = await getGoogleAccessToken(serviceAccount);
  } catch (err: any) {
    console.error("[SendEmail:oauth] Error:", err?.message || err);
    return sendJson(res, 500, { ok: false, error: "সার্ভার অথেনটিকেশন ব্যর্থ হয়েছে।" });
  }

  const caller = await verifyCallerToken(idToken, serviceAccount, accessToken);
  if (!caller) {
    return sendJson(res, 401, {
      ok: false,
      error: "আপনার সেশন যাচাই করা যায়নি। পুনরায় লগইন করুন।",
    });
  }
  if (caller.isBlocked) {
    return sendJson(res, 403, { ok: false, error: "এই অ্যাকাউন্ট থেকে ইমেইল পাঠানো সীমিত করা হয়েছে।" });
  }

  const body = parseBody(req);
  const emailType = typeof body.type === "string" ? body.type.trim() : "";
  if (!VALID_EMAIL_TYPES.has(emailType)) {
    return sendJson(res, 400, { ok: false, error: "অবৈধ ইমেইল ধরন।" });
  }

  const mode = body.mode === "test" ? "test" : body.mode === "broadcast" ? "broadcast" : "single";
  if (mode === "test" && !caller.isStaff) {
    return sendJson(res, 403, { ok: false, error: "শুধুমাত্র অ্যাডমিন টেস্ট ইমেইল পাঠাতে পারেন।" });
  }
  if ((emailType === "profile_reminder" || emailType === "announcement") && !caller.isStaff) {
    return sendJson(res, 403, { ok: false, error: "শুধুমাত্র অ্যাডমিন এই ইমেইল পাঠাতে পারেন।" });
  }

  const clientIp = getClientIp(req);
  const maxUserHits = caller.isStaff ? MAX_STAFF_REQUESTS_PER_WINDOW : MAX_USER_REQUESTS_PER_WINDOW;
  if (isRateLimited(ipHits, clientIp, MAX_IP_REQUESTS_PER_WINDOW) || isRateLimited(userHits, caller.uid, maxUserHits)) {
    return sendJson(res, 429, {
      ok: false,
      error: "অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
    });
  }

  const cfg = await getEmailHubConfig(serviceAccount, accessToken);
  const rawFromEnv = process.env.RESEND_FROM_EMAIL;
  const fromCandidates = buildFromCandidates(
    rawFromEnv,
    emailType === "security_alert" ? "আমাদের পুঠিয়া নিরাপত্তা টিম" : cfg.senderName
  );
  const rawReplyTo = stripWrappingQuotes(process.env.RESEND_REPLY_TO) || cfg.replyToEmail || "support@ourputhia.com";
  const replyToAddress = EMAIL_REGEX.test(rawReplyTo) ? rawReplyTo : undefined;

  const isTest = mode === "test";
  let targetEmail = caller.email;
  let targetName = sanitizeSingleLine(body.name, caller.displayName || "সম্মানিত নাগরিক", 80);

  if (isTest) {
    const rawTestEmail = typeof body.testEmail === "string" ? body.testEmail.trim().toLowerCase() : "";
    if (!rawTestEmail || rawTestEmail.length > 254 || !EMAIL_REGEX.test(rawTestEmail)) {
      return sendJson(res, 400, { ok: false, error: "সঠিক টেস্ট ইমেইল ঠিকানা দিন।" });
    }
    targetEmail = rawTestEmail;
  }

  try {
    // 1. VERIFY EMAIL
    if (emailType === "verify_email") {
      if (!isTest && !cfg.verificationEmailEnabled) {
        return sendJson(res, 200, { ok: true, sent: false, skippedDisabled: true });
      }
      if (!targetEmail || !EMAIL_REGEX.test(targetEmail) || isSyntheticPhoneEmail(targetEmail)) {
        return sendJson(res, 400, {
          ok: false,
          error: "মোবাইল নম্বর ভিত্তিক অ্যাকাউন্টের জন্য ইমেইল ভেরিফিকেশন প্রযোজ্য নয়।",
        });
      }
      if (!isTest && caller.emailVerified) {
        return sendJson(res, 200, { ok: true, sent: false, alreadyVerified: true });
      }

      const verifyLink = isTest
        ? `${cfg.websiteUrl}/auth/action?mode=verifyEmail&lang=bn`
        : await generateFirebaseEmailVerificationLink(serviceAccount, accessToken, targetEmail, cfg.websiteUrl);

      const content = buildVerificationEmailContent({
        name: targetName,
        email: targetEmail,
        verifyLink,
        cfg,
      });
      const delivery = await sendViaResend(
        resendApiKey,
        fromCandidates,
        replyToAddress,
        targetEmail,
        content.subject,
        content.html,
        content.text
      );
      if (!delivery.ok) {
        return sendJson(res, 502, {
          ok: false,
          reason: `resend_failed_${delivery.status}`,
          ...(delivery.error ? { providerError: delivery.error } : {}),
        });
      }
      return sendJson(res, 200, { ok: true, sent: true, sentCount: 1, provider: "resend" });
    }

    // 2. WELCOME EMAIL
    if (emailType === "welcome") {
      if (!isTest && !cfg.welcomeEmailEnabled) {
        return sendJson(res, 200, { ok: true, sent: false, skippedDisabled: true });
      }
      if (!targetEmail || !EMAIL_REGEX.test(targetEmail) || isSyntheticPhoneEmail(targetEmail)) {
        return sendJson(res, 200, { ok: true, sent: false, skippedSynthetic: true });
      }
      if (!isTest && caller.welcomeEmailSent) {
        return sendJson(res, 200, { ok: true, sent: false, alreadySent: true });
      }

      const content = buildWelcomeEmailContent({ name: targetName, cfg });
      const delivery = await sendViaResend(
        resendApiKey,
        fromCandidates,
        replyToAddress,
        targetEmail,
        content.subject,
        content.html,
        content.text
      );
      if (!delivery.ok) {
        return sendJson(res, 502, {
          ok: false,
          reason: `resend_failed_${delivery.status}`,
          ...(delivery.error ? { providerError: delivery.error } : {}),
        });
      }
      if (!isTest) {
        await markWelcomeEmailSent(serviceAccount, accessToken, caller.uid);
      }
      return sendJson(res, 200, { ok: true, sent: true, sentCount: 1, provider: "resend" });
    }

    // 3. SECURITY ALERT EMAIL
    if (emailType === "security_alert") {
      if (!isTest && !cfg.securityAlertEmailEnabled) {
        return sendJson(res, 200, { ok: true, sent: false, skippedDisabled: true });
      }
      if (!targetEmail || !EMAIL_REGEX.test(targetEmail) || isSyntheticPhoneEmail(targetEmail)) {
        return sendJson(res, 200, { ok: true, sent: false, skippedSynthetic: true });
      }

      const rawUa = typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : "";
      const time = formatBangladeshTimestamp(new Date());
      const providedDevice = sanitizeSingleLine(body.device, "", 160);
      const device = parseFriendlyDevice(providedDevice || rawUa);
      const geo = await resolveRealtimeLocation(req);
      const providedLocation = sanitizeSingleLine(body.location, "", 100);
      const isFakeDefault = providedLocation.includes("পুঠিয়া, রাজশাহী (আনুমানিক)") || providedLocation.includes("পুঠিয়া, রাজশাহী (আনুমানিক)");
      const location = (!isFakeDefault && providedLocation) ? providedLocation : geo.location;
      const reason = sanitizeSingleLine(
        body.reason,
        "আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টে একটি নতুন লগইন বা নিরাপত্তা কার্যক্রম শনাক্ত করা হয়েছে।",
        240
      );

      const content = buildSecurityAlertEmailContent({
        name: targetName,
        time,
        device,
        location,
        ip: geo.ip,
        reason,
        cfg,
      });
      const delivery = await sendViaResend(
        resendApiKey,
        fromCandidates,
        replyToAddress,
        targetEmail,
        content.subject,
        content.html,
        content.text
      );
      if (!delivery.ok) {
        return sendJson(res, 502, {
          ok: false,
          reason: `resend_failed_${delivery.status}`,
          ...(delivery.error ? { providerError: delivery.error } : {}),
        });
      }
      return sendJson(res, 200, { ok: true, sent: true, sentCount: 1, provider: "resend" });
    }

    // 4. PROFILE REMINDER (Admin Test or Broadcast)
    if (emailType === "profile_reminder") {
      if (!isTest && !cfg.profileReminderEmailEnabled) {
        return sendJson(res, 200, { ok: true, sentCount: 0, skippedDisabled: true });
      }

      const recipients = isTest
        ? [{ email: targetEmail, name: targetName }]
        : await findBroadcastRecipients(serviceAccount, accessToken, true, MAX_BROADCAST_RECIPIENTS);

      if (recipients.length === 0) {
        return sendJson(res, 200, { ok: true, matchedRecipients: 0, sentCount: 0, failedCount: 0, provider: "resend" });
      }

      let sentCount = 0;
      let failedCount = 0;
      let lastError = "";
      for (let i = 0; i < recipients.length; i += 5) {
        const chunk = recipients.slice(i, i + 5);
        const results = await Promise.all(
          chunk.map((rec) => {
            const content = buildProfileReminderEmailContent({ name: rec.name, cfg });
            return sendViaResend(
              resendApiKey,
              fromCandidates,
              replyToAddress,
              rec.email,
              content.subject,
              content.html,
              content.text
            );
          })
        );
        for (const r of results) {
          if (r.ok) sentCount++;
          else {
            failedCount++;
            if (r.error) lastError = r.error;
          }
        }
      }

      if (isTest && sentCount === 0) {
        return sendJson(res, 502, { ok: false, reason: "resend_failed", providerError: lastError });
      }
      return sendJson(res, 200, {
        ok: true,
        matchedRecipients: recipients.length,
        sentCount,
        failedCount,
        ...(sentCount === 0 && lastError ? { providerError: lastError } : {}),
        provider: "resend",
      });
    }

    // 5. ANNOUNCEMENT / CAMPAIGN (Admin Test or Broadcast)
    if (!isTest && !cfg.announcementEmailEnabled) {
      return sendJson(res, 200, { ok: true, sentCount: 0, skippedDisabled: true });
    }

    const title = sanitizeSingleLine(body.title, cfg.announcementDefaultTitle, 180);
    const details = sanitizeMultiline(body.details, cfg.announcementDefaultDetails, 2000);
    const effectiveDate = sanitizeSingleLine(
      body.effectiveDate,
      new Date().toLocaleDateString("bn-BD", { timeZone: "Asia/Dhaka" }),
      60
    );
    const websiteLink = sanitizeHttpUrl(body.websiteLink, cfg.websiteUrl);

    const recipients = isTest
      ? [{ email: targetEmail, name: targetName }]
      : await findBroadcastRecipients(serviceAccount, accessToken, false, MAX_BROADCAST_RECIPIENTS);

    if (recipients.length === 0) {
      return sendJson(res, 200, { ok: true, matchedRecipients: 0, sentCount: 0, failedCount: 0, provider: "resend" });
    }

    let sentCount = 0;
    let failedCount = 0;
    let lastError = "";
    for (let i = 0; i < recipients.length; i += 5) {
      const chunk = recipients.slice(i, i + 5);
      const results = await Promise.all(
        chunk.map((rec) => {
          const content = buildAnnouncementEmailContent({
            name: rec.name,
            title,
            details,
            effectiveDate,
            websiteLink,
            cfg,
          });
          return sendViaResend(
            resendApiKey,
            fromCandidates,
            replyToAddress,
            rec.email,
            content.subject,
            content.html,
            content.text
          );
        })
      );
      for (const r of results) {
        if (r.ok) sentCount++;
        else {
          failedCount++;
          if (r.error) lastError = r.error;
        }
      }
    }

    if (isTest && sentCount === 0) {
      return sendJson(res, 502, { ok: false, reason: "resend_failed", providerError: lastError });
    }
    return sendJson(res, 200, {
      ok: true,
      matchedRecipients: recipients.length,
      sentCount,
      failedCount,
      ...(sentCount === 0 && lastError ? { providerError: lastError } : {}),
      provider: "resend",
    });
  } catch (err: any) {
    console.error(`[SendEmail:${emailType}] Error:`, err?.message || err);
    return sendJson(res, 500, {
      ok: false,
      error: "ইমেইল পাঠাতে সার্ভার সমস্যা হয়েছে।",
    });
  }
}
