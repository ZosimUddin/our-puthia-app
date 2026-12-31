import crypto from "node:crypto";

const DEFAULT_PROJECT_ID = "our-puthia-45c6e";
const RESEND_API_ENDPOINT = "https://api.resend.com/emails";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_AUTH_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Bounded in-memory rate limiters (per email & per IP)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_EMAIL_REQUESTS_PER_WINDOW = 5;
const MAX_IP_REQUESTS_PER_WINDOW = 20;
const MAX_TRACKER_ENTRIES = 2000;

const emailHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

interface ServiceAccountCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizePrivateKey(rawKey: string): string {
  let trimmed = rawKey.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/\\n/g, "\n");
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
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error("Missing access_token in Google OAuth response");
  }

  cachedAccessToken = tokenData.access_token;
  cachedTokenExpiresAt = nowMs + ((tokenData.expires_in || 3600) * 1000);
  return cachedAccessToken;
}

async function lookupFirebaseUser(
  creds: ServiceAccountCreds,
  accessToken: string,
  email: string
): Promise<{ exists: boolean; disabled: boolean; displayName: string }> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/accounts:lookup`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: [email] }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`IdentityToolkit lookup failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    users?: Array<{ displayName?: string; disabled?: boolean }>;
  };

  const user = data.users?.[0];
  if (!user) {
    return { exists: false, disabled: false, displayName: "ব্যবহারকারী" };
  }

  return {
    exists: true,
    disabled: Boolean(user.disabled),
    displayName: user.displayName?.trim() || "ব্যবহারকারী",
  };
}

async function generateFirebasePasswordResetLink(
  creds: ServiceAccountCreds,
  accessToken: string,
  email: string
): Promise<string> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/accounts:sendOobCode`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      requestType: "PASSWORD_RESET",
      email,
      continueUrl: "https://ourputhia.com/login",
      canHandleCodeInApp: false,
      returnOobLink: true,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`IdentityToolkit sendOobCode failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { oobLink?: string };
  if (!data.oobLink) {
    throw new Error("Missing oobLink in IdentityToolkit response");
  }
  return data.oobLink;
}

function toBrandedActionUrl(rawLink: string): string {
  try {
    const parsed = new URL(rawLink);
    const target = new URL("https://ourputhia.com/auth/action");
    for (const key of ["mode", "oobCode", "apiKey", "continueUrl", "lang"]) {
      const val = parsed.searchParams.get(key);
      if (val) target.searchParams.set(key, val);
    }
    if (!target.searchParams.get("lang")) {
      target.searchParams.set("lang", "bn");
    }
    return target.toString();
  } catch {
    return rawLink;
  }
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

function buildFromCandidates(rawFrom?: string): { candidates: string[]; domain: string } {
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

  const domain = emailPart.includes("@") ? emailPart.split("@")[1] : "ourputhia.com";
  const utf8Display = `${namePart} <${emailPart}>`;
  const asciiDisplay = `Our Puthia <${emailPart}>`;
  const rfc2047Display = /[^\x00-\x7F]/.test(namePart)
    ? `=?UTF-8?B?${Buffer.from(namePart, "utf8").toString("base64")}?= <${emailPart}>`
    : utf8Display;

  const candidates = Array.from(new Set([utf8Display, asciiDisplay, emailPart, rfc2047Display]));
  return { candidates, domain };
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
    if (parts.length > 0) {
      return sanitize(parts.join(": "));
    }
  } catch {
    // Plain text fallback
  }
  return sanitize(rawBody);
}

function buildPasswordResetEmailHtml(displayName: string, resetLink: string): string {
  const safeName = escapeHtml(displayName || "ব্যবহারকারী");
  const safeLink = escapeHtml(resetLink);

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>আমাদের পুঠিয়া | পাসওয়ার্ড পরিবর্তনের অনুরোধ</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f3f6f4; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f3f6f4; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);">
          <tr>
            <td style="padding: 24px 28px 18px; border-bottom: 1px solid #eef2ef; background-color: #ffffff;">
              <p style="margin: 0; font-size: 14px; font-weight: 800; color: #0e7a46;">আমাদের পুঠিয়া</p>
              <h1 style="margin: 6px 0 0; font-size: 24px; font-weight: 900; color: #0f172a; line-height: 1.3;">পাসওয়ার্ড রিসেট করুন</h1>
            </td>
          </tr>

          <tr>
            <td style="padding: 26px 28px 24px;">
              <p style="margin: 0 0 14px; font-size: 16px; font-weight: 700; color: #0f172a;">
                প্রিয় ${safeName},
              </p>

              <p style="margin: 0 0 14px; font-size: 15px; color: #334155;">
                আপনার <strong>Our Puthia</strong> অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তনের অনুরোধ পাওয়া গেছে।
              </p>

              <p style="margin: 0 0 22px; font-size: 15px; color: #334155;">
                আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করতে নিচের বাটনে ক্লিক করে নতুন পাসওয়ার্ড সেট করুন।
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #edf7f1; border: 1px solid #ccebd8; border-radius: 16px; margin: 0 0 24px;">
                <tr>
                  <td align="center" style="padding: 22px 18px;">
                    <p style="margin: 0 0 14px; font-size: 15px; font-weight: 800; color: #0f172a;">
                      পাসওয়ার্ড পরিবর্তন করতে
                    </p>
                    <a href="${safeLink}" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 32px; border-radius: 10px;">
                      পাসওয়ার্ড রিসেট করুন
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 10px; font-size: 15px; font-weight: 800; color: #0f172a;">
                নিরাপত্তা সংক্রান্ত গুরুত্বপূর্ণ তথ্য:
              </p>
              <ul style="margin: 0 0 22px; padding-left: 20px; font-size: 14px; color: #334155;">
                <li style="margin-bottom: 6px;">এই অনুরোধ আপনি না করে থাকলে ইমেইলটি উপেক্ষা করুন।</li>
                <li style="margin-bottom: 6px;">আপনার পাসওয়ার্ড বা রিসেট লিংক অন্য কারও সঙ্গে শেয়ার করবেন না।</li>
                <li>নিরাপত্তার জন্য রিসেট লিংকটি সীমিত সময়ের জন্য কার্যকর থাকবে।</li>
              </ul>

              <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">ধন্যবাদান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #0f172a;">আমাদের পুঠিয়া টিম</p>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8faf9; padding: 18px 28px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #475569;">
                আমাদের পুঠিয়া | Our Puthia
              </p>
              <p style="margin: 0; font-size: 12px;">
                <a href="https://ourputhia.com" target="_blank" style="color: #0e7a46; text-decoration: none; font-weight: 600;">https://ourputhia.com</a>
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

function buildPasswordResetEmailText(displayName: string, resetLink: string): string {
  const safeName = displayName || "ব্যবহারকারী";
  return `প্রিয় ${safeName},

আপনার Our Puthia অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তনের অনুরোধ পাওয়া গেছে।

আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করতে নিচের লিংকে ক্লিক করে নতুন পাসওয়ার্ড সেট করুন:
${resetLink}

নিরাপত্তা সংক্রান্ত গুরুত্বপূর্ণ তথ্য:
- এই অনুরোধ আপনি না করে থাকলে ইমেইলটি উপেক্ষা করুন।
- আপনার পাসওয়ার্ড বা রিসেট লিংক অন্য কারও সঙ্গে শেয়ার করবেন না।
- নিরাপত্তার জন্য রিসেট লিংকটি সীমিত সময়ের জন্য কার্যকর থাকবে।

ধন্যবাদান্তে,
আমাদের পুঠিয়া টিম
আমাদের পুঠিয়া | Our Puthia
https://ourputhia.com`;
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

  const body = parseBody(req);
  const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!rawEmail || rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
    return sendJson(res, 400, {
      ok: false,
      error: "সঠিক ইমেইল ঠিকানা প্রদান করুন।",
    });
  }

  if (rawEmail.endsWith("@puthiadiary.com") || rawEmail.endsWith("@ourputhia.com")) {
    return sendJson(res, 400, {
      ok: false,
      error: "মোবাইল নম্বর ভিত্তিক অ্যাকাউন্টের জন্য ইমেইল রিসেট প্রযোজ্য নয়।",
    });
  }

  const clientIp = getClientIp(req);
  if (
    isRateLimited(ipHits, clientIp, MAX_IP_REQUESTS_PER_WINDOW) ||
    isRateLimited(emailHits, rawEmail, MAX_EMAIL_REQUESTS_PER_WINDOW)
  ) {
    return sendJson(res, 429, {
      ok: false,
      error: "অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
    });
  }

  const resendApiKey = stripWrappingQuotes(process.env.RESEND_API_KEY);
  const serviceAccount = resolveServiceAccountFromEnv();

  if (!resendApiKey || !serviceAccount) {
    return sendJson(res, 503, {
      ok: false,
      fallbackToClientFirebase: true,
      reason: "server_mailer_unconfigured",
    });
  }

  let step = "oauth";
  try {
    const accessToken = await getGoogleAccessToken(serviceAccount);
    step = "lookup";
    const userInfo = await lookupFirebaseUser(serviceAccount, accessToken, rawEmail);

    if (!userInfo.exists || userInfo.disabled) {
      // Silent 200 prevents account enumeration
      return sendJson(res, 200, { ok: true, sent: true });
    }

    step = "oob_link";
    const rawResetLink = await generateFirebasePasswordResetLink(serviceAccount, accessToken, rawEmail);
    const resetLink = toBrandedActionUrl(rawResetLink);

    step = "resend";
    const { candidates: fromCandidates } = buildFromCandidates(process.env.RESEND_FROM_EMAIL);
    const rawReplyTo = stripWrappingQuotes(process.env.RESEND_REPLY_TO) || "support@ourputhia.com";
    const replyToAddress = EMAIL_REGEX.test(rawReplyTo) ? rawReplyTo : undefined;
    const htmlBody = buildPasswordResetEmailHtml(userInfo.displayName, resetLink);
    const textBody = buildPasswordResetEmailText(userInfo.displayName, resetLink);

    const sendWithResend = (fromHeader: string, includeReplyTo = true) =>
      fetch(RESEND_API_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
          "User-Agent": "our-puthia-mailer/1.0",
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [rawEmail],
          ...(includeReplyTo && replyToAddress ? { reply_to: [replyToAddress] } : {}),
          subject: "আমাদের পুঠিয়া | পাসওয়ার্ড পরিবর্তনের অনুরোধ",
          html: htmlBody,
          text: textBody,
        }),
      });

    let resendRes = await sendWithResend(fromCandidates[0], true);
    for (let i = 1; i < fromCandidates.length && (resendRes.status === 400 || resendRes.status === 422); i++) {
      resendRes = await sendWithResend(fromCandidates[i], true);
    }
    if (resendRes.status === 422 && replyToAddress) {
      resendRes = await sendWithResend(fromCandidates[1] || fromCandidates[0], false);
    }

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => "");
      const providerError = extractSafeResendError(errText);
      console.error("[Resend] API delivery failed:", resendRes.status, errText.slice(0, 300));
      return sendJson(res, 502, {
        ok: false,
        fallbackToClientFirebase: true,
        reason: `resend_failed_${resendRes.status}`,
        ...(providerError ? { providerError } : {}),
      });
    }

    return sendJson(res, 200, {
      ok: true,
      sent: true,
      provider: "resend",
    });
  } catch (err: any) {
    console.error(`[SendPasswordReset:${step}] Error:`, err?.message || err);
    return sendJson(res, 500, {
      ok: false,
      fallbackToClientFirebase: true,
      reason: `step_${step}_error`,
    });
  }
}
