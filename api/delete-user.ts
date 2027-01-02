import crypto from "node:crypto";

const DEFAULT_PROJECT_ID = "our-puthia-45c6e";
const DEFAULT_DATABASE_ID = "(default)";
const DEFAULT_FIREBASE_WEB_API_KEY = "AIzaSyAEZ2x5TuIztbTW1MJLVW0DilEraAihNMM";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_AUTH_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/identitytoolkit",
].join(" ");

const SUPER_ADMIN_EMAIL_ALLOWLIST = new Set<string>([
  "mdzosimuddin31@gmail.com",
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SAFE_UID_REGEX = /^[A-Za-z0-9_:@.\-]{1,128}$/;

interface ServiceAccountCreds {
  projectId: string;
  databaseId: string;
  clientEmail: string;
  privateKey: string;
}

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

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
  const databaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() || DEFAULT_DATABASE_ID;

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
          databaseId,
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
      const parsed = JSON.parse(
        Buffer.from(rawBase64, "base64").toString("utf8").trim()
      );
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
          databaseId,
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
      databaseId,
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
    throw new Error(
      `Google OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    throw new Error("Missing access_token in Google OAuth response");
  }

  cachedAccessToken = tokenData.access_token;
  cachedTokenExpiresAt = nowMs + (tokenData.expires_in || 3600) * 1000;
  return cachedAccessToken;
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

function sendJson(res: any, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(payload));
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

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

async function verifyFirebaseIdToken(
  req: any,
  apiKey: string
): Promise<{ caller?: VerifiedCaller; error?: string; status?: number }> {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return {
      status: 401,
      error: "অনুমতি নেই। অনুগ্রহ করে পুনরায় লগইন করুন।",
    };
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    return {
      status: 401,
      error: "অনুমতি টোকেন খালি। অনুগ্রহ করে পুনরায় লগইন করুন।",
    };
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!lookupRes.ok) {
    return {
      status: 401,
      error: "লগইন সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।",
    };
  }

  const data = (await lookupRes.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      disabled?: boolean;
    }>;
  };
  const userInfo = data.users?.[0];
  if (!userInfo?.localId || userInfo.disabled) {
    return {
      status: 401,
      error: "অবৈধ বা নিষ্ক্রিয় ব্যবহারকারী সেশন।",
    };
  }

  return {
    caller: {
      uid: userInfo.localId,
      email: (userInfo.email || "").trim().toLowerCase(),
      emailVerified: userInfo.emailVerified === true,
      idToken,
    },
  };
}

function getFirestoreDocUrl(
  projectId: string,
  databaseId: string,
  collectionPath: string,
  docId: string
): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
}

async function fetchFirestoreUserDoc(
  projectId: string,
  databaseId: string,
  uid: string,
  bearerToken: string
): Promise<Record<string, any> | null> {
  const res = await fetch(getFirestoreDocUrl(projectId, databaseId, "users", uid), {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const data = (await res.json()) as { fields?: Record<string, any> };
  return data.fields || null;
}

async function isCallerSuperAdmin(
  projectId: string,
  databaseId: string,
  caller: VerifiedCaller
): Promise<boolean> {
  const fields = await fetchFirestoreUserDoc(
    projectId,
    databaseId,
    caller.uid,
    caller.idToken
  );

  // Respect blocked/banned/suspended flags if the user doc exists
  if (fields) {
    const isBlocked = fields.isBlocked?.booleanValue === true;
    const isBanned = fields.isBanned?.booleanValue === true;
    const status = (fields.status?.stringValue || "active").toLowerCase();
    if (
      isBlocked ||
      isBanned ||
      status === "banned" ||
      status === "suspended" ||
      status === "blocked"
    ) {
      return false;
    }
  }

  const isAllowlistedEmail = SUPER_ADMIN_EMAIL_ALLOWLIST.has(caller.email);
  if (isAllowlistedEmail) {
    return caller.emailVerified === true;
  }

  const role = fields?.role?.stringValue || "user";
  return role === "super_admin";
}

interface AuthLookupResult {
  localId: string;
  email: string;
}

async function lookupAuthUser(
  creds: ServiceAccountCreds,
  accessToken: string,
  query: { localId?: string; email?: string }
): Promise<AuthLookupResult | null> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/accounts:lookup`;
  const payload = query.localId
    ? { localId: [query.localId] }
    : { email: [query.email] };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `IdentityToolkit lookup failed (${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as {
    users?: Array<{ localId?: string; email?: string }>;
  };
  const found = data.users?.[0];
  if (!found?.localId) return null;
  return {
    localId: found.localId,
    email: (found.email || "").trim().toLowerCase(),
  };
}

async function deleteAuthUserByUid(
  creds: ServiceAccountCreds,
  accessToken: string,
  localId: string
): Promise<void> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/accounts:delete`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ localId }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (errText.includes("USER_NOT_FOUND")) {
      return;
    }
    throw new Error(
      `IdentityToolkit delete failed (${res.status}): ${errText.slice(0, 200)}`
    );
  }
}

async function deleteFirestoreUserDoc(
  creds: ServiceAccountCreds,
  accessToken: string,
  uid: string
): Promise<boolean> {
  const res = await fetch(
    getFirestoreDocUrl(creds.projectId, creds.databaseId, "users", uid),
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 404) return false;
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Firestore delete failed (${res.status}): ${errText.slice(0, 200)}`
    );
  }
  return true;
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
  const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
  const rawEmail =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!targetUid || !SAFE_UID_REGEX.test(targetUid)) {
    return sendJson(res, 400, {
      ok: false,
      error: "সঠিক ইউজার আইডি (UID) প্রদান করা হয়নি।",
    });
  }

  if (rawEmail && (rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail))) {
    return sendJson(res, 400, {
      ok: false,
      error: "প্রদত্ত ইমেইল ঠিকানাটি সঠিক নয়।",
    });
  }

  const webApiKey =
    process.env.VITE_FIREBASE_API_KEY?.trim() || DEFAULT_FIREBASE_WEB_API_KEY;
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_PROJECT_ID;
  const databaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() || DEFAULT_DATABASE_ID;

  // 1. Verify caller Firebase ID Token
  const { caller, error: authError, status: authStatus } =
    await verifyFirebaseIdToken(req, webApiKey);
  if (!caller) {
    return sendJson(res, authStatus || 401, {
      ok: false,
      error: authError || "অনুমতি নেই।",
    });
  }

  // 2. Enforce Super Admin authorization strictly on the server
  const authorized = await isCallerSuperAdmin(projectId, databaseId, caller);
  if (!authorized) {
    return sendJson(res, 403, {
      ok: false,
      error: "শুধুমাত্র সুপার অ্যাডমিন স্থায়ীভাবে অ্যাকাউন্ট মুছতে পারবেন।",
    });
  }

  // 3. Protect against self-deletion and deleting allowlisted Super Admin accounts
  if (targetUid === caller.uid) {
    return sendJson(res, 400, {
      ok: false,
      error: "আপনি নিজের সুপার অ্যাডমিন অ্যাকাউন্ট এখান থেকে মুছতে পারবেন না।",
    });
  }

  if (rawEmail && SUPER_ADMIN_EMAIL_ALLOWLIST.has(rawEmail)) {
    return sendJson(res, 403, {
      ok: false,
      error: "সুরক্ষিত সুপার অ্যাডমিন অ্যাকাউন্ট মুছে ফেলা যাবে না।",
    });
  }

  // 4. Require server-side service account credentials to delete Firebase Auth user
  const serviceAccount = resolveServiceAccountFromEnv();
  if (!serviceAccount) {
    return sendJson(res, 503, {
      ok: false,
      fallbackToFirestoreOnly: true,
      reason: "server_auth_unconfigured",
      error:
        "সার্ভারে FIREBASE_SERVICE_ACCOUNT_JSON সেট করা না থাকায় শুধু ডাটাবেজ থেকে ডিলিট হবে।",
    });
  }

  try {
    const accessToken = await getGoogleAccessToken(serviceAccount);

    // Check target Firestore document email (authoritative binding when deleting by email fallback)
    const targetDocFields = await fetchFirestoreUserDoc(
      serviceAccount.projectId,
      serviceAccount.databaseId,
      targetUid,
      accessToken
    );
    const docEmail = (targetDocFields?.email?.stringValue || "")
      .trim()
      .toLowerCase();

    if (docEmail && SUPER_ADMIN_EMAIL_ALLOWLIST.has(docEmail)) {
      return sendJson(res, 403, {
        ok: false,
        error: "সুরক্ষিত সুপার অ্যাডমিন অ্যাকাউন্ট মুছে ফেলা যাবে না।",
      });
    }

    // 5. Resolve Firebase Auth account by UID first, then by verified docEmail/rawEmail
    let authUser = await lookupAuthUser(serviceAccount, accessToken, {
      localId: targetUid,
    });

    if (!authUser) {
      const candidateEmail = docEmail || rawEmail;
      if (candidateEmail && EMAIL_REGEX.test(candidateEmail)) {
        authUser = await lookupAuthUser(serviceAccount, accessToken, {
          email: candidateEmail,
        });
      }
    }

    let authDeleted = false;
    let authAlreadyMissing = false;

    if (authUser) {
      if (authUser.localId === caller.uid) {
        return sendJson(res, 400, {
          ok: false,
          error: "আপনি নিজের সুপার অ্যাডমিন অ্যাকাউন্ট মুছতে পারবেন না।",
        });
      }
      if (authUser.email && SUPER_ADMIN_EMAIL_ALLOWLIST.has(authUser.email)) {
        return sendJson(res, 403, {
          ok: false,
          error: "সুরক্ষিত সুপার অ্যাডমিন অ্যাকাউন্ট মুছে ফেলা যাবে না।",
        });
      }

      await deleteAuthUserByUid(serviceAccount, accessToken, authUser.localId);
      authDeleted = true;
    } else {
      authAlreadyMissing = true;
    }

    // 6. Delete Firestore profile document
    const firestoreDeleted = await deleteFirestoreUserDoc(
      serviceAccount,
      accessToken,
      targetUid
    );

    return sendJson(res, 200, {
      ok: true,
      authDeleted,
      authAlreadyMissing,
      firestoreDeleted,
    });
  } catch (err: any) {
    console.error("[DeleteUser] Error:", err?.message || err);
    return sendJson(res, 500, {
      ok: false,
      fallbackToFirestoreOnly: false,
      error: "সার্ভার থেকে অ্যাকাউন্ট মুছতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।",
    });
  }
}
