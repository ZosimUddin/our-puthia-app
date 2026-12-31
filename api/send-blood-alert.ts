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
const VALID_BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
const SUPER_ADMIN_EMAIL_ALLOWLIST = new Set([
  "mdzosimuddin31@gmail.com",
]);
const PRIVILEGED_ROLES = new Set(["super_admin", "admin", "editor", "staff", "moderator"]);

const RATE_WINDOW_MS = 30 * 60 * 1000;
const REQUEST_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_USER_ALERTS_PER_WINDOW = 4;
const MAX_STAFF_ALERTS_PER_WINDOW = 25;
const MAX_IP_ALERTS_PER_WINDOW = 20;
const MAX_RECIPIENTS_PER_BLAST = 40;
const MAX_TRACKER_ENTRIES = 2000;

const userHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();
const requestCooldowns = new Map<string, number>();

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

interface ServiceAccountCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface DonorRecipient {
  email: string;
  name: string;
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

function isRequestOnCooldown(requestId?: string): boolean {
  if (!requestId) return false;
  const now = Date.now();
  if (requestCooldowns.size > MAX_TRACKER_ENTRIES) {
    for (const [k, ts] of requestCooldowns.entries()) {
      if (now - ts >= REQUEST_COOLDOWN_MS) requestCooldowns.delete(k);
    }
  }
  const prev = requestCooldowns.get(requestId);
  if (prev && now - prev < REQUEST_COOLDOWN_MS) {
    return true;
  }
  requestCooldowns.set(requestId, now);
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

function sanitizeText(value: unknown, fallback: string, maxLen = 160): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

async function verifyCallerToken(
  idToken: string,
  creds: ServiceAccountCreds,
  accessToken: string
): Promise<{ uid: string; email: string; isStaff: boolean; isBlocked: boolean } | null> {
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
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
  };

  const tokenUser = lookupData.users?.[0];
  if (!tokenUser?.localId || tokenUser.disabled) return null;

  const uid = tokenUser.localId;
  const email = (tokenUser.email || "").trim().toLowerCase();
  const isAllowlistedAdmin = Boolean(tokenUser.emailVerified && SUPER_ADMIN_EMAIL_ALLOWLIST.has(email));

  let isStaff = isAllowlistedAdmin;
  let isBlocked = false;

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
      if (PRIVILEGED_ROLES.has(role)) {
        isStaff = true;
      }
    }
  } catch {
    // Non-fatal; allowlisted super admins still succeed
  }

  return { uid, email, isStaff, isBlocked };
}

async function getEmailHubBloodConfig(
  creds: ServiceAccountCreds,
  accessToken: string
): Promise<{ enabled: boolean; subject: string; buttonText: string }> {
  const defaults = {
    enabled: true,
    subject: "",
    buttonText: "আমি রক্ত দিতে চাই",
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
    return {
      enabled: getFieldBool(data.fields, "bloodAlertEmailEnabled", true),
      subject: getFieldString(data.fields, "bloodAlertSubject").trim(),
      buttonText: getFieldString(data.fields, "bloodAlertButtonText").trim() || defaults.buttonText,
    };
  } catch {
    return defaults;
  }
}

async function runFirestoreBloodGroupQuery(
  creds: ServiceAccountCreds,
  accessToken: string,
  collectionId: "blood_donors" | "users",
  bloodGroup: string,
  rowLimit: number
): Promise<Array<{ id: string; fields: Record<string, any> }>> {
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
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: "bloodGroup" },
            op: "EQUAL",
            value: { stringValue: bloodGroup },
          },
        },
        limit: rowLimit,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.warn(`[BloodAlert] Firestore ${collectionId} query warning (${res.status}):`, errText.slice(0, 160));
    return [];
  }

  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, any> } }>;
  const docs: Array<{ id: string; fields: Record<string, any> }> = [];
  for (const row of rows) {
    if (row.document?.fields) {
      const id = row.document.name.split("/").pop() || "";
      docs.push({ id, fields: row.document.fields });
    }
  }
  return docs;
}

async function lookupAuthEmailsByUids(
  creds: ServiceAccountCreds,
  accessToken: string,
  uids: string[]
): Promise<Map<string, { email: string; displayName?: string }>> {
  const result = new Map<string, { email: string; displayName?: string }>();
  if (uids.length === 0) return result;

  const uniqueUids = Array.from(new Set(uids.filter((u) => u && u !== "guest"))).slice(0, 60);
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

async function findMatchingDonorRecipients(
  creds: ServiceAccountCreds,
  accessToken: string,
  bloodGroup: string,
  callerEmail: string,
  includeSelf: boolean
): Promise<DonorRecipient[]> {
  const [donorDocs, userDocs] = await Promise.all([
    runFirestoreBloodGroupQuery(creds, accessToken, "blood_donors", bloodGroup, 100),
    runFirestoreBloodGroupQuery(creds, accessToken, "users", bloodGroup, 150),
  ]);

  const userByUid = new Map<string, { email: string; name: string; isBlocked: boolean; isBloodDonor: boolean }>();
  for (const doc of userDocs) {
    const email = getFieldString(doc.fields, "email").trim().toLowerCase();
    const name = getFieldString(doc.fields, "name") || getFieldString(doc.fields, "displayName");
    const isBlocked = getFieldBool(doc.fields, "isBlocked", false);
    const isBloodDonor = getFieldBool(doc.fields, "isBloodDonor", false);
    userByUid.set(doc.id, { email, name, isBlocked, isBloodDonor });
  }

  const candidateRecords: Array<{ email: string; name: string; uid?: string }> = [];
  const uidsNeedingLookup: string[] = [];

  for (const donor of donorDocs) {
    if (getFieldBool(donor.fields, "isAvailable", true) === false) continue;
    const uid = getFieldString(donor.fields, "userId") || donor.id;
    const directEmail = getFieldString(donor.fields, "email").trim().toLowerCase();
    const userMatch = uid && uid !== "guest" ? userByUid.get(uid) : undefined;
    if (userMatch?.isBlocked) continue;

    const name = getFieldString(donor.fields, "name") || userMatch?.name || "রক্তদাতা";
    const resolvedEmail = directEmail || userMatch?.email || "";

    if (resolvedEmail && EMAIL_REGEX.test(resolvedEmail) && !isSyntheticPhoneEmail(resolvedEmail)) {
      candidateRecords.push({ email: resolvedEmail, name });
    } else if (uid && uid !== "guest") {
      uidsNeedingLookup.push(uid);
      candidateRecords.push({ email: "", name, uid });
    }
  }

  for (const [uid, u] of userByUid.entries()) {
    if (u.isBlocked || !u.isBloodDonor) continue;
    if (u.email && EMAIL_REGEX.test(u.email) && !isSyntheticPhoneEmail(u.email)) {
      candidateRecords.push({ email: u.email, name: u.name || "রক্তদাতা" });
    } else {
      uidsNeedingLookup.push(uid);
      candidateRecords.push({ email: "", name: u.name || "রক্তদাতা", uid });
    }
  }

  const authEmailMap = await lookupAuthEmailsByUids(creds, accessToken, uidsNeedingLookup);
  const uniqueRecipients = new Map<string, DonorRecipient>();

  for (const rec of candidateRecords) {
    let email = rec.email;
    let name = rec.name;
    if (!email && rec.uid) {
      const authInfo = authEmailMap.get(rec.uid);
      if (authInfo) {
        email = authInfo.email;
        if ((!name || name === "রক্তদাতা") && authInfo.displayName) {
          name = authInfo.displayName;
        }
      }
    }

    if (!email || !EMAIL_REGEX.test(email) || isSyntheticPhoneEmail(email)) continue;
    if (!includeSelf && callerEmail && email === callerEmail) continue;

    if (!uniqueRecipients.has(email)) {
      uniqueRecipients.set(email, { email, name: name || "রক্তদাতা" });
    }
    if (uniqueRecipients.size >= MAX_RECIPIENTS_PER_BLAST) break;
  }

  return Array.from(uniqueRecipients.values());
}

function buildFromCandidates(rawFrom?: string): string[] {
  const trimmed = stripWrappingQuotes(rawFrom);
  let emailPart = "support@ourputhia.com";
  let namePart = "আমাদের পুঠিয়া";

  if (trimmed) {
    const angleMatch = trimmed.match(/^(.*)<([^>]+)>$/);
    if (angleMatch) {
      const parsedName = stripWrappingQuotes(angleMatch[1]);
      const parsedEmail = stripWrappingQuotes(angleMatch[2]);
      if (parsedEmail && EMAIL_REGEX.test(parsedEmail)) emailPart = parsedEmail;
      if (parsedName) namePart = parsedName;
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

function buildBloodAlertEmailHtml(params: {
  donorName: string;
  bloodGroup: string;
  patientName: string;
  units: string;
  hospital: string;
  neededTime: string;
  contactName: string;
  contactPhone: string;
  reason: string;
  isEmergency: boolean;
  buttonText: string;
}): string {
  const safeDonor = escapeHtml(params.donorName || "সম্মানিত রক্তদাতা");
  const safeGroup = escapeHtml(params.bloodGroup);
  const safePatient = escapeHtml(params.patientName);
  const safeUnits = escapeHtml(params.units);
  const safeHospital = escapeHtml(params.hospital);
  const safeTime = escapeHtml(params.neededTime);
  const safeContact = escapeHtml(params.contactName);
  const safePhone = escapeHtml(params.contactPhone);
  const cleanTel = params.contactPhone.replace(/[^\d+]/g, "");
  const safeReason = escapeHtml(params.reason);
  const safeButton = escapeHtml(params.buttonText || "আমি রক্ত দিতে চাই");
  const badgeText = params.isEmergency
    ? `🚨 জরুরি রক্তের প্রয়োজন (${safeGroup})`
    : `🩸 রক্তের প্রয়োজন (${safeGroup})`;

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>জরুরি রক্তদান অ্যালার্ট — আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f5f5; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8f5f5; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 22px; overflow: hidden; border: 1px solid #fecdd3; box-shadow: 0 10px 28px rgba(190, 18, 60, 0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #b91c1c 0%, #dc2626 60%, #991b1b 100%); padding: 26px 28px; color: #ffffff;">
              <p style="margin: 0; font-size: 13px; font-weight: 800; color: #fecaca;">আমাদের পুঠিয়া • ব্লাড ডোনার নেটওয়ার্ক</p>
              <h1 style="margin: 8px 0 0; font-size: 24px; font-weight: 900; color: #ffffff; line-height: 1.3;">${badgeText}</h1>
            </td>
          </tr>

          <tr>
            <td style="padding: 26px 28px 24px;">
              <p style="margin: 0 0 12px; font-size: 16px; font-weight: 800; color: #0f172a;">
                প্রিয় ${safeDonor},
              </p>

              <p style="margin: 0 0 18px; font-size: 15px; color: #334155;">
                পুঠিয়ায় একজন রোগীর জন্য জরুরি ভিত্তিতে <strong style="color: #dc2626;">${safeGroup}</strong> গ্রুপের রক্তের প্রয়োজন হয়েছে। আপনার এক ব্যাগ রক্ত বাঁচাতে পারে একটি মূল্যবান জীবন।
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 16px; margin: 0 0 22px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size: 14px; color: #1e293b;">
                      <tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b; width: 38%;">রক্তের গ্রুপ:</td>
                        <td style="padding: 5px 0; font-weight: 900; color: #dc2626; font-size: 16px;">${safeGroup} (${safeUnits})</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b;">রোগীর নাম:</td>
                        <td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safePatient}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b;">হাসপাতাল / স্থান:</td>
                        <td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeHospital}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b;">প্রয়োজনের সময়:</td>
                        <td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeTime}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b;">যোগাযোগ:</td>
                        <td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeContact}${safePhone ? ` (${safePhone})` : ""}</td>
                      </tr>
                      ${
                        safeReason
                          ? `<tr>
                        <td style="padding: 5px 0; font-weight: 700; color: #64748b; vertical-align: top;">বিবরণ:</td>
                        <td style="padding: 5px 0; color: #334155;">${safeReason}</td>
                      </tr>`
                          : ""
                      }
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 22px;">
                <tr>
                  <td align="center">
                    ${
                      cleanTel.length >= 6
                        ? `<a href="tel:${escapeHtml(cleanTel)}" style="display: inline-block; background-color: #dc2626; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 13px 26px; border-radius: 12px; margin: 4px 6px;">📞 সরাসরি কল করুন</a>`
                        : ""
                    }
                    <a href="https://ourputhia.com/blood-donor" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 13px 26px; border-radius: 12px; margin: 4px 6px;">🩸 ${safeButton}</a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 12px; font-size: 13px; color: #475569; background-color: #f8fafc; padding: 12px 14px; border-radius: 12px; border: 1px solid #e2e8f0;">
                আপনি আমাদের পুঠিয়া ব্লাড ডোনার নেটওয়ার্কে <strong>${safeGroup}</strong> গ্রুপের রক্তদাতা হিসেবে যুক্ত থাকায় এই জরুরি বার্তাটি পেয়েছেন। বর্তমানে রক্তদানে অক্ষম হলে প্রোফাইল থেকে প্রাপ্যতা বন্ধ রাখতে পারেন।
              </p>

              <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">মানবতার পাশে থাকার জন্য ধন্যবাদ,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #0f172a;">আমাদের পুঠিয়া টিম</p>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8faf9; padding: 16px 28px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #475569;">আমাদের পুঠিয়া | Our Puthia</p>
              <p style="margin: 0; font-size: 12px;">
                <a href="https://ourputhia.com/blood-donor" target="_blank" style="color: #0e7a46; text-decoration: none; font-weight: 600;">https://ourputhia.com/blood-donor</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildBloodAlertEmailText(params: {
  donorName: string;
  bloodGroup: string;
  patientName: string;
  units: string;
  hospital: string;
  neededTime: string;
  contactName: string;
  contactPhone: string;
  reason: string;
}): string {
  return `প্রিয় ${params.donorName || "রক্তদাতা"},

পুঠিয়ায় জরুরি ভিত্তিতে ${params.bloodGroup} গ্রুপের রক্তের প্রয়োজন (${params.units})।

রোগীর নাম: ${params.patientName}
হাসপাতাল / স্থান: ${params.hospital}
প্রয়োজনের সময়: ${params.neededTime}
যোগাযোগ: ${params.contactName}${params.contactPhone ? ` (${params.contactPhone})` : ""}
${params.reason ? `বিবরণ: ${params.reason}\n` : ""}
রক্তদানে আগ্রহী হলে অনুগ্রহ করে সরাসরি কল করুন অথবা ভিজিট করুন:
https://ourputhia.com/blood-donor

ধন্যবাদান্তে,
আমাদের পুঠিয়া টিম`;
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

  const resendApiKey = stripWrappingQuotes(process.env.RESEND_API_KEY);
  const serviceAccount = resolveServiceAccountFromEnv();
  if (!resendApiKey || !serviceAccount) {
    return sendJson(res, 503, {
      ok: false,
      error: "সার্ভার ইমেইল কনফিগারেশন এখনো সম্পন্ন হয়নি।",
      reason: "server_mailer_unconfigured",
    });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const idToken =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
  if (!idToken) {
    return sendJson(res, 401, {
      ok: false,
      error: "জরুরি রক্তদান অ্যালার্ট পাঠাতে অনুগ্রহ করে লগইন করুন।",
    });
  }

  let accessToken = "";
  try {
    accessToken = await getGoogleAccessToken(serviceAccount);
  } catch (err: any) {
    console.error("[BloodAlert:oauth] Error:", err?.message || err);
    return sendJson(res, 500, { ok: false, error: "সার্ভার অথেনটিকেশন ব্যর্থ হয়েছে।" });
  }

  const caller = await verifyCallerToken(idToken, serviceAccount, accessToken);
  if (!caller) {
    return sendJson(res, 401, {
      ok: false,
      error: "আপনার সেশনটি যাচাই করা যায়নি। পুনরায় লগইন করুন।",
    });
  }
  if (caller.isBlocked) {
    return sendJson(res, 403, { ok: false, error: "এই অ্যাকাউন্ট থেকে অ্যালার্ট পাঠানো সীমিত করা হয়েছে।" });
  }

  const body = parseBody(req);
  const mode = body.mode === "test" ? "test" : "broadcast";
  if (mode === "test" && !caller.isStaff) {
    return sendJson(res, 403, { ok: false, error: "শুধুমাত্র অ্যাডমিন টেস্ট অ্যালার্ট পাঠাতে পারেন।" });
  }

  const rawBloodGroup = typeof body.bloodGroup === "string" ? body.bloodGroup.trim().toUpperCase() : "";
  if (!VALID_BLOOD_GROUPS.has(rawBloodGroup)) {
    return sendJson(res, 400, { ok: false, error: "সঠিক রক্তের গ্রুপ নির্বাচন করুন।" });
  }

  const rawRequestId =
    typeof body.requestId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(body.requestId.trim())
      ? body.requestId.trim()
      : "";

  const clientIp = getClientIp(req);
  if (mode === "broadcast") {
    const userLimit = caller.isStaff ? MAX_STAFF_ALERTS_PER_WINDOW : MAX_USER_ALERTS_PER_WINDOW;
    if (isRateLimited(ipHits, clientIp, MAX_IP_ALERTS_PER_WINDOW) || isRateLimited(userHits, caller.uid, userLimit)) {
      return sendJson(res, 429, {
        ok: false,
        error: "অতিরিক্ত রক্তদান অ্যালার্ট পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
      });
    }
    if (rawRequestId && isRequestOnCooldown(rawRequestId)) {
      return sendJson(res, 200, {
        ok: true,
        sentCount: 0,
        deduped: true,
        message: "এই আবেদনের জন্য ইতিমধ্যে রক্তদাতাদের অ্যালার্ট পাঠানো হয়েছে।",
      });
    }
  }

  const bloodHubConfig = await getEmailHubBloodConfig(serviceAccount, accessToken);
  if (mode === "broadcast" && !bloodHubConfig.enabled) {
    return sendJson(res, 200, {
      ok: true,
      sentCount: 0,
      skippedDisabled: true,
    });
  }

  const patientName = sanitizeText(body.patientName, "জরুরি রোগী", 80);
  const units = sanitizeText(body.units, "১ ব্যাগ", 30);
  const hospital = sanitizeText(body.hospital, "পুঠিয়া, রাজশাহী", 140);
  const neededTime = sanitizeText(body.neededTime, "অতি জরুরি", 80);
  const contactName = sanitizeText(body.contactName, "যোগাযোগকারী", 80);
  const contactPhone = sanitizeText(body.contactPhone, "", 30);
  const reason = sanitizeText(body.reason, "", 320);
  const isEmergency = body.urgency === "emergency" || body.urgency === "critical" || body.urgency === "urgent" || body.isEmergency === true;

  const subject =
    bloodHubConfig.subject && bloodHubConfig.subject.includes("{bloodGroup}")
      ? bloodHubConfig.subject.replace(/\{bloodGroup\}/g, rawBloodGroup)
      : `🚨 জরুরি ${rawBloodGroup} রক্তের প্রয়োজন (${hospital}) — আমাদের পুঠিয়া`;

  const fromCandidates = buildFromCandidates(process.env.RESEND_FROM_EMAIL);
  const rawReplyTo = stripWrappingQuotes(process.env.RESEND_REPLY_TO) || "support@ourputhia.com";
  const replyToAddress = EMAIL_REGEX.test(rawReplyTo) ? rawReplyTo : undefined;

  if (mode === "test") {
    const testEmail = typeof body.testEmail === "string" ? body.testEmail.trim().toLowerCase() : "";
    if (!testEmail || testEmail.length > 254 || !EMAIL_REGEX.test(testEmail)) {
      return sendJson(res, 400, { ok: false, error: "সঠিক টেস্ট ইমেইল ঠিকানা দিন।" });
    }
    const testDonorName = sanitizeText(body.donorName, "টেস্ট রক্তদাতা", 80);
    const html = buildBloodAlertEmailHtml({
      donorName: testDonorName,
      bloodGroup: rawBloodGroup,
      patientName,
      units,
      hospital,
      neededTime,
      contactName,
      contactPhone: contactPhone || "01700000000",
      reason: reason || "জরুরি অপারেশনের জন্য রক্ত প্রয়োজন।",
      isEmergency: true,
      buttonText: bloodHubConfig.buttonText,
    });
    const text = buildBloodAlertEmailText({
      donorName: testDonorName,
      bloodGroup: rawBloodGroup,
      patientName,
      units,
      hospital,
      neededTime,
      contactName,
      contactPhone: contactPhone || "01700000000",
      reason: reason || "জরুরি অপারেশনের জন্য রক্ত প্রয়োজন।",
    });

    const delivery = await sendViaResend(resendApiKey, fromCandidates, replyToAddress, testEmail, subject, html, text);
    if (!delivery.ok) {
      return sendJson(res, 502, {
        ok: false,
        reason: `resend_failed_${delivery.status}`,
        ...(delivery.error ? { providerError: delivery.error } : {}),
      });
    }
    return sendJson(res, 200, {
      ok: true,
      mode: "test",
      bloodGroup: rawBloodGroup,
      sentCount: 1,
      provider: "resend",
    });
  }

  try {
    const recipients = await findMatchingDonorRecipients(
      serviceAccount,
      accessToken,
      rawBloodGroup,
      caller.email,
      Boolean(body.includeSelf && caller.isStaff)
    );

    if (recipients.length === 0) {
      return sendJson(res, 200, {
        ok: true,
        mode: "broadcast",
        bloodGroup: rawBloodGroup,
        matchedRecipients: 0,
        sentCount: 0,
        failedCount: 0,
        provider: "resend",
      });
    }

    let sentCount = 0;
    let failedCount = 0;
    let lastError = "";

    for (let i = 0; i < recipients.length; i += 5) {
      const chunk = recipients.slice(i, i + 5);
      const results = await Promise.all(
        chunk.map((recipient) => {
          const html = buildBloodAlertEmailHtml({
            donorName: recipient.name,
            bloodGroup: rawBloodGroup,
            patientName,
            units,
            hospital,
            neededTime,
            contactName,
            contactPhone,
            reason,
            isEmergency,
            buttonText: bloodHubConfig.buttonText,
          });
          const text = buildBloodAlertEmailText({
            donorName: recipient.name,
            bloodGroup: rawBloodGroup,
            patientName,
            units,
            hospital,
            neededTime,
            contactName,
            contactPhone,
            reason,
          });
          return sendViaResend(resendApiKey, fromCandidates, replyToAddress, recipient.email, subject, html, text);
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

    return sendJson(res, 200, {
      ok: true,
      mode: "broadcast",
      bloodGroup: rawBloodGroup,
      matchedRecipients: recipients.length,
      sentCount,
      failedCount,
      ...(sentCount === 0 && lastError ? { providerError: lastError } : {}),
      provider: "resend",
    });
  } catch (err: any) {
    console.error("[BloodAlert:broadcast] Error:", err?.message || err);
    return sendJson(res, 500, {
      ok: false,
      error: "রক্তদাতাদের কাছে ইমেইল অ্যালার্ট পাঠাতে সমস্যা হয়েছে।",
    });
  }
}
