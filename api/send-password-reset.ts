import { initializeApp, getApps, getApp, cert, type ServiceAccount } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const DEFAULT_PROJECT_ID = "our-puthia-45c6e";
const RESEND_API_ENDPOINT = "https://api.resend.com/emails";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Bounded in-memory rate limiters (per email & per IP)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_EMAIL_REQUESTS_PER_WINDOW = 5;
const MAX_IP_REQUESTS_PER_WINDOW = 20;
const MAX_TRACKER_ENTRIES = 2000;

const emailHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();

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

function resolveServiceAccountFromEnv(): { projectId: string; serviceAccount: ServiceAccount } | null {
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
          projectId,
          serviceAccount: {
            projectId,
            clientEmail: String(clientEmail).trim(),
            privateKey: normalizePrivateKey(String(privateKey)),
          },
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
          projectId,
          serviceAccount: {
            projectId,
            clientEmail: String(clientEmail).trim(),
            privateKey: normalizePrivateKey(String(privateKey)),
          },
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
      serviceAccount: {
        projectId,
        clientEmail,
        privateKey: normalizePrivateKey(privateKey),
      },
    };
  }

  return null;
}

function getOrInitAdminAuth() {
  const existingApps = getApps();
  if (existingApps.length > 0) {
    return getAuth(getApp());
  }
  const creds = resolveServiceAccountFromEnv();
  if (!creds) return null;
  const app = initializeApp({
    credential: cert(creds.serviceAccount),
    projectId: creds.projectId,
  });
  return getAuth(app);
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

export default async function handler(req: any, res: any) {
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

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const adminAuth = getOrInitAdminAuth();

  if (!resendApiKey || !adminAuth) {
    return sendJson(res, 503, {
      ok: false,
      fallbackToClientFirebase: true,
      reason: "server_mailer_unconfigured",
    });
  }

  try {
    let displayName = "ব্যবহারকারী";
    try {
      const userRecord = await adminAuth.getUserByEmail(rawEmail);
      if (userRecord.disabled) {
        // Silent 200 prevents account status enumeration
        return sendJson(res, 200, { ok: true, sent: true });
      }
      if (userRecord.displayName?.trim()) {
        displayName = userRecord.displayName.trim();
      }
    } catch (lookupErr: any) {
      if (lookupErr?.code === "auth/user-not-found") {
        // Silent 200 prevents email enumeration
        return sendJson(res, 200, { ok: true, sent: true });
      }
      throw lookupErr;
    }

    const rawResetLink = await adminAuth.generatePasswordResetLink(rawEmail, {
      url: "https://ourputhia.com/login",
      handleCodeInApp: false,
    });
    const resetLink = toBrandedActionUrl(rawResetLink);

    const fromAddress =
      process.env.RESEND_FROM_EMAIL?.trim() || "আমাদের পুঠিয়া <support@ourputhia.com>";
    const replyToAddress =
      process.env.RESEND_REPLY_TO?.trim() || "support@ourputhia.com";

    const resendRes = await fetch(RESEND_API_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [rawEmail],
        reply_to: replyToAddress,
        subject: "আমাদের পুঠিয়া | পাসওয়ার্ড পরিবর্তনের অনুরোধ",
        html: buildPasswordResetEmailHtml(displayName, resetLink),
        text: buildPasswordResetEmailText(displayName, resetLink),
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => "");
      console.error("[Resend] API delivery failed:", resendRes.status, errText.slice(0, 300));
      return sendJson(res, 502, {
        ok: false,
        fallbackToClientFirebase: true,
        reason: "resend_delivery_failed",
      });
    }

    return sendJson(res, 200, {
      ok: true,
      sent: true,
      provider: "resend",
    });
  } catch (err: any) {
    console.error("[SendPasswordReset] Error:", err?.code || err?.message || err);
    return sendJson(res, 500, {
      ok: false,
      fallbackToClientFirebase: true,
      reason: "internal_error",
    });
  }
}
