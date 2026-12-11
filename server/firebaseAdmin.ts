/**
 * Server-Only Firebase Admin SDK Foundation (Phase 1B)
 *
 * Responsibilities:
 * - Provides lazy, idempotent (singleton) initialization of Firebase Admin App, Auth, and Firestore.
 * - Reads service-account credentials strictly from server-side environment variables.
 * - Fails closed in production if credentials are missing or invalid without leaking secrets.
 * - Provides clear, actionable configuration diagnostics in development without logging secret values.
 * - Must NEVER be imported by client-side (`src/*`) browser code.
 *
 * Security & Identity Policy Notes (for downstream server auth phases):
 * - Do NOT enforce `email_verified === true` globally across all users: phone-registered accounts
 *   authenticate via synthetic `@puthiadiary.com` (and legacy `@ourputhia.com`) emails where
 *   `email_verified` is `false`.
 * - Do enforce `email_verified === true` strictly when granting elevated privileges via the
 *   Super Admin email allowlist (`SUPER_ADMIN_EMAIL_ALLOWLIST`).
 */

import {
   initializeApp,
  getApps,
  getApp,
  cert,
  type App,
  type ServiceAccount,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

const DEFAULT_PROJECT_ID = "our-puthia-45c6e";
const DEFAULT_DATABASE_ID = "(default)";

/**
 * Explicit allowlist of Super Admin email addresses.
 * Downstream auth verification MUST require `decodedToken.email_verified === true`
 * before granting `super_admin` privileges via this allowlist.
 */
export const SUPER_ADMIN_EMAIL_ALLOWLIST: ReadonlySet<string> = new Set([
  "mdzosimuddin31@gmail.com",
  "mdzosimuddin47@gmail.com",
  "josimuddinadds@gmail.com",
]);

/**
 * Checks whether an email belongs to a phone-based synthetic account (`@puthiadiary.com`
 * or legacy `@ourputhia.com`). These accounts do not have verified emails and must NOT
 * be rejected by a blanket `email_verified` gate.
 */
export function isSyntheticPhoneAuthEmail(email: string | undefined | null): boolean {
  if (!email || typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  return (
    normalized.endsWith("@puthiadiary.com") ||
    normalized.endsWith("@ourputhia.com")
  );
}

export type FirebaseAdminErrorCode =
  | "BROWSER_CONTEXT_FORBIDDEN"
  | "MISSING_CREDENTIALS"
  | "INVALID_CREDENTIALS"
  | "INITIALIZATION_FAILED";

export class FirebaseAdminConfigError extends Error {
  public readonly code: FirebaseAdminErrorCode;
  public readonly statusCode: number;

  constructor(code: FirebaseAdminErrorCode, message: string, statusCode = 503) {
    super(message);
    this.name = "FirebaseAdminConfigError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type CredentialSource =
  | "service_account_json"
  | "service_account_base64"
  | "service_account_env"
  | "unconfigured"
  | "invalid";

export interface FirebaseAdminStatus {
  configured: boolean;
  initialized: boolean;
  credentialSource: CredentialSource;
  projectId: string;
  databaseId: string;
  diagnosticMessage?: string;
}

interface ResolvedCredentials {
  source: Exclude<CredentialSource, "unconfigured" | "invalid">;
  projectId: string;
  databaseId: string;
  serviceAccount: ServiceAccount;
}

let cachedApp: App | null = null;
let cachedAuth: Auth | null = null;
let cachedFirestore: Firestore | null = null;

function assertServerRuntime(): void {
  if (typeof window !== "undefined") {
    throw new FirebaseAdminConfigError(
      "BROWSER_CONTEXT_FORBIDDEN",
      "[FirebaseAdmin] Firebase Admin SDK is server-only and must never be executed in a browser environment.",
      500
    );
  }
}

function isProductionEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production";
}

/**
 * Normalizes a PEM private key from environment variables without logging or exposing its contents.
 */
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

function isValidPemPrivateKey(key: string): boolean {
  return (
    key.includes("-----BEGIN PRIVATE KEY-----") &&
    key.includes("-----END PRIVATE KEY-----")
  );
}

function resolveProjectId(
  env: NodeJS.ProcessEnv = process.env,
  parsedProjectId?: string
): string {
  const candidate =
    parsedProjectId?.trim() ||
    env.FIREBASE_PROJECT_ID?.trim() ||
    env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_PROJECT_ID;
  return candidate;
}

function resolveDatabaseId(env: NodeJS.ProcessEnv = process.env): string {
  const candidate = env.FIREBASE_DATABASE_ID?.trim();
  return candidate || DEFAULT_DATABASE_ID;
}

function parseServiceAccountObject(
  rawJson: string,
  sourceLabel: "FIREBASE_SERVICE_ACCOUNT_JSON" | "FIREBASE_SERVICE_ACCOUNT_BASE64",
  env: NodeJS.ProcessEnv
): ResolvedCredentials {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new FirebaseAdminConfigError(
      "INVALID_CREDENTIALS",
      isProductionEnv(env)
        ? `[FirebaseAdmin] Invalid ${sourceLabel} format.`
        : `[FirebaseAdmin] Failed to parse ${sourceLabel} as valid JSON. Ensure the environment variable contains a valid service-account JSON object (do not log its value).`
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new FirebaseAdminConfigError(
      "INVALID_CREDENTIALS",
      `[FirebaseAdmin] ${sourceLabel} did not resolve to a JSON object.`
    );
  }

  const rawProjectId =
    (typeof parsed.project_id === "string" ? parsed.project_id : undefined) ||
    (typeof parsed.projectId === "string" ? parsed.projectId : undefined);
  const rawClientEmail =
    (typeof parsed.client_email === "string" ? parsed.client_email : undefined) ||
    (typeof parsed.clientEmail === "string" ? parsed.clientEmail : undefined);
  const rawPrivateKey =
    (typeof parsed.private_key === "string" ? parsed.private_key : undefined) ||
    (typeof parsed.privateKey === "string" ? parsed.privateKey : undefined);

  const missingFields: string[] = [];
  if (!rawProjectId?.trim()) missingFields.push("project_id");
  if (!rawClientEmail?.trim()) missingFields.push("client_email");
  if (!rawPrivateKey?.trim()) missingFields.push("private_key");

  if (missingFields.length > 0) {
    throw new FirebaseAdminConfigError(
      "INVALID_CREDENTIALS",
      `[FirebaseAdmin] ${sourceLabel} is missing required field(s): ${missingFields.join(", ")}.`
    );
  }

  const normalizedKey = normalizePrivateKey(rawPrivateKey!);
  if (!isValidPemPrivateKey(normalizedKey)) {
    throw new FirebaseAdminConfigError(
      "INVALID_CREDENTIALS",
      `[FirebaseAdmin] ${sourceLabel} contains a malformed PEM private_key.`
    );
  }

  const projectId = resolveProjectId(env, rawProjectId);
  const databaseId = resolveDatabaseId(env);

  return {
    source:
      sourceLabel === "FIREBASE_SERVICE_ACCOUNT_BASE64"
        ? "service_account_base64"
        : "service_account_json",
    projectId,
    databaseId,
    serviceAccount: {
      projectId,
      clientEmail: rawClientEmail!.trim(),
      privateKey: normalizedKey,
    },
  };
}

/**
 * Resolves and validates Firebase Admin service-account credentials from `process.env`.
 * Never includes secret values in thrown errors.
 */
function resolveCredentialsFromEnv(
  env: NodeJS.ProcessEnv = process.env
): ResolvedCredentials {
  assertServerRuntime();

  const rawJson = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    // Support either direct JSON string (`{...}`) or base64-encoded JSON in FIREBASE_SERVICE_ACCOUNT_JSON
    if (rawJson.startsWith("{")) {
      return parseServiceAccountObject(
        rawJson,
        "FIREBASE_SERVICE_ACCOUNT_JSON",
        env
      );
    }
    try {
      const decoded = Buffer.from(rawJson, "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) {
        return parseServiceAccountObject(
          decoded,
          "FIREBASE_SERVICE_ACCOUNT_JSON",
          env
        );
      }
    } catch {
      // Fall through to standard parse error below
    }
    throw new FirebaseAdminConfigError(
      "INVALID_CREDENTIALS",
      isProductionEnv(env)
        ? "[FirebaseAdmin] Invalid FIREBASE_SERVICE_ACCOUNT_JSON configuration."
        : "[FirebaseAdmin] FIREBASE_SERVICE_ACCOUNT_JSON must be a valid JSON object string or base64-encoded JSON object."
    );
  }

  const rawBase64 = env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
  if (rawBase64) {
    let decoded = "";
    try {
      decoded = Buffer.from(rawBase64, "base64").toString("utf8").trim();
    } catch {
      throw new FirebaseAdminConfigError(
        "INVALID_CREDENTIALS",
        "[FirebaseAdmin] FIREBASE_SERVICE_ACCOUNT_BASE64 could not be base64-decoded."
      );
    }
    return parseServiceAccountObject(
      decoded,
      "FIREBASE_SERVICE_ACCOUNT_BASE64",
      env
    );
  }

  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKeyRaw = env.FIREBASE_PRIVATE_KEY?.trim();

  if (clientEmail || privateKeyRaw) {
    const missingDiscrete: string[] = [];
    if (!clientEmail) missingDiscrete.push("FIREBASE_CLIENT_EMAIL");
    if (!privateKeyRaw) missingDiscrete.push("FIREBASE_PRIVATE_KEY");

    if (missingDiscrete.length > 0) {
      throw new FirebaseAdminConfigError(
        "INVALID_CREDENTIALS",
        `[FirebaseAdmin] Incomplete discrete service-account configuration; missing: ${missingDiscrete.join(", ")}.`
      );
    }

    const normalizedKey = normalizePrivateKey(privateKeyRaw!);
    if (!isValidPemPrivateKey(normalizedKey)) {
      throw new FirebaseAdminConfigError(
        "INVALID_CREDENTIALS",
        "[FirebaseAdmin] FIREBASE_PRIVATE_KEY is not a valid PEM private key. Ensure '\\n' newlines are preserved."
      );
    }

    const projectId = resolveProjectId(env);
    const databaseId = resolveDatabaseId(env);

    return {
      source: "service_account_env",
      projectId,
      databaseId,
      serviceAccount: {
        projectId,
        clientEmail: clientEmail!,
        privateKey: normalizedKey,
      },
    };
  }

  const prodMessage =
    "[FirebaseAdmin] Server service-account credentials are not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON or (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).";
  const devMessage =
    "[FirebaseAdmin] Missing Firebase Admin credentials in environment. Configure either FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_SERVICE_ACCOUNT_BASE64) or discrete variables (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) in your server environment.";

  throw new FirebaseAdminConfigError(
    "MISSING_CREDENTIALS",
    isProductionEnv(env) ? prodMessage : devMessage
  );
}

/**
 * Inspects whether Firebase Admin credentials are configured and valid without throwing or logging secrets.
 */
export function getFirebaseAdminStatus(
  env: NodeJS.ProcessEnv = process.env
): FirebaseAdminStatus {
  assertServerRuntime();

  const projectId = resolveProjectId(env);
  const databaseId = resolveDatabaseId(env);
  const hasExistingApp = cachedApp !== null || getApps().length > 0;

  try {
    const resolved = resolveCredentialsFromEnv(env);
    return {
      configured: true,
      initialized: hasExistingApp,
      credentialSource: resolved.source,
      projectId: resolved.projectId,
      databaseId: resolved.databaseId,
    };
  } catch (err) {
    const configErr =
      err instanceof FirebaseAdminConfigError ? err : undefined;
    return {
      configured: false,
      initialized: hasExistingApp,
      credentialSource:
        configErr?.code === "MISSING_CREDENTIALS" ? "unconfigured" : "invalid",
      projectId,
      databaseId,
      diagnosticMessage:
        err instanceof Error
          ? err.message
          : "[FirebaseAdmin] Unknown configuration error.",
    };
  }
}

/**
 * Returns true if valid Firebase Admin credentials are present in the environment.
 */
export function isFirebaseAdminConfigured(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return getFirebaseAdminStatus(env).configured;
}

/**
 * Lazily initializes and returns the singleton Firebase Admin `App` instance.
 * Guarantees idempotent initialization across reloads and repeated calls.
 * Fails closed with `FirebaseAdminConfigError` if credentials are missing or invalid.
 */
export function getAdminApp(): App {
  assertServerRuntime();

  if (cachedApp) {
    return cachedApp;
  }

  const existingApps = getApps();
  if (existingApps.length > 0) {
    cachedApp = getApp();
    return cachedApp;
  }

  const resolved = resolveCredentialsFromEnv(process.env);

  try {
    cachedApp = initializeApp({
      credential: cert(resolved.serviceAccount),
      projectId: resolved.projectId,
    });
    return cachedApp;
  } catch (err) {
    if (err instanceof FirebaseAdminConfigError) {
      throw err;
    }
    throw new FirebaseAdminConfigError(
      "INITIALIZATION_FAILED",
      "[FirebaseAdmin] Failed to initialize Firebase Admin App with provided service-account credentials."
    );
  }
}

/**
 * Returns the singleton Firebase Admin `Auth` service instance.
 */
export function getAdminAuth(): Auth {
  assertServerRuntime();

  if (cachedAuth) {
    return cachedAuth;
  }

  const app = getAdminApp();
  cachedAuth = getAuth(app);
  return cachedAuth;
}

/**
 * Returns the singleton Firebase Admin `Firestore` service instance targeting
 * the configured database (`(default)` unless overridden by `FIREBASE_DATABASE_ID`).
 */
export function getAdminFirestore(): Firestore {
  assertServerRuntime();

  if (cachedFirestore) {
    return cachedFirestore;
  }

  const app = getAdminApp();
  const databaseId = resolveDatabaseId(process.env);

  cachedFirestore =
    databaseId && databaseId !== DEFAULT_DATABASE_ID
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  return cachedFirestore;
}

/**
 * Resets cached module references for isolated unit testing.
 */
export function resetFirebaseAdminCacheForTesting(): void {
  cachedApp = null;
  cachedAuth = null;
  cachedFirestore = null;
}
