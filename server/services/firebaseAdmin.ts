import { App, cert, getApp, getApps, initializeApp, ServiceAccount } from 'firebase-admin/app';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

export interface FirebaseAdminConfigStatus {
  configured: boolean;
  emulator: boolean;
  initialized: boolean;
  projectId?: string;
  source: 'service-account-json' | 'discrete-env' | 'emulator' | 'test-injected' | 'none';
  error?: string;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'verifyai-c85c7';

let cachedFirestore: Firestore | null = null;
let settingsApplied = false;
let initError: string | undefined;
let testInjectedFirestore: Firestore | null | undefined = undefined;

function isTestRuntime(): boolean {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

function normalizePrivateKey(rawKey?: string): string | undefined {
  if (!rawKey || typeof rawKey !== 'string') return undefined;
  let cleaned = rawKey.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1);
  }
  cleaned = cleaned.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
  return cleaned.trim() || undefined;
}

function resolveProjectId(parsedServiceAccount?: Record<string, any>): string | undefined {
  const candidates = [
    parsedServiceAccount?.project_id,
    parsedServiceAccount?.projectId,
    process.env.FIREBASE_PROJECT_ID,
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
    process.env.VITE_FIREBASE_PROJECT_ID,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function resolveCredentialSource(): {
  source: FirebaseAdminConfigStatus['source'];
  projectId?: string;
  serviceAccount?: ServiceAccount;
  error?: string;
} {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, any>;
      const projectId = resolveProjectId(parsed) || DEFAULT_FIREBASE_PROJECT_ID;
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const privateKey = normalizePrivateKey(parsed.private_key);
      if (!clientEmail || !privateKey) {
        return {
          source: 'service-account-json',
          projectId,
          error: 'FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.',
        };
      }
      return {
        source: 'service-account-json',
        projectId,
        serviceAccount: { projectId, clientEmail, privateKey },
      };
    } catch (err: any) {
      return {
        source: 'service-account-json',
        error: `Invalid FIREBASE_SERVICE_ACCOUNT_JSON: ${err?.message || 'parse error'}`,
      };
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  const projectId = resolveProjectId();

  if (clientEmail && privateKey) {
    const effectiveProjectId = projectId || DEFAULT_FIREBASE_PROJECT_ID;
    return {
      source: 'discrete-env',
      projectId: effectiveProjectId,
      serviceAccount: {
        projectId: effectiveProjectId,
        clientEmail,
        privateKey,
      },
    };
  }

  if (clientEmail || privateKey) {
    return {
      source: 'discrete-env',
      projectId,
      error: 'Incomplete Firebase Admin credentials: both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY are required.',
    };
  }

  if ((process.env.FIRESTORE_EMULATOR_HOST || '').trim()) {
    return {
      source: 'emulator',
      projectId: projectId || DEFAULT_FIREBASE_PROJECT_ID,
    };
  }

  return { source: 'none', projectId };
}

export function isServerlessProductionRuntime(): boolean {
  return (
    !isTestRuntime() &&
    (process.env.VERCEL === '1' ||
      process.env.VERCEL === 'true' ||
      Boolean(process.env.VERCEL_ENV) ||
      process.env.NODE_ENV === 'production')
  );
}

export function hasFirebaseAdminConfig(): boolean {
  if (testInjectedFirestore !== undefined) {
    return Boolean(testInjectedFirestore);
  }
  if (isTestRuntime() && process.env.ALLOW_FIRESTORE_IN_TESTS !== 'true') {
    return false;
  }
  const resolved = resolveCredentialSource();
  return Boolean((resolved.serviceAccount || resolved.source === 'emulator') && !resolved.error);
}

/**
 * Returns the singleton Cloud Firestore client backed by Firebase Admin SDK,
 * or null if credentials are not configured (or running isolated unit tests).
 */
export function getFirestoreClient(): Firestore | null {
  if (testInjectedFirestore !== undefined) {
    return testInjectedFirestore;
  }

  // Never touch real Cloud Firestore from unit/integration tests unless explicitly injected or opted in.
  if (isTestRuntime() && process.env.ALLOW_FIRESTORE_IN_TESTS !== 'true') {
    return null;
  }

  if (cachedFirestore) {
    return cachedFirestore;
  }

  const resolved = resolveCredentialSource();
  if (resolved.error) {
    initError = resolved.error;
    return null;
  }
  if (resolved.source === 'none') {
    initError = undefined;
    return null;
  }

  try {
    let app: App;
    if (getApps().length > 0) {
      app = getApp();
    } else if (resolved.serviceAccount) {
      app = initializeApp({
        credential: cert(resolved.serviceAccount),
        projectId: resolved.projectId,
      });
    } else {
      app = initializeApp({
        projectId: resolved.projectId || DEFAULT_FIREBASE_PROJECT_ID,
      });
    }

    const db = getFirestore(app);
    if (!settingsApplied) {
      try {
        db.settings({ ignoreUndefinedProperties: true });
      } catch {
        // Ignore if settings were already applied during a warm module reload
      }
      settingsApplied = true;
    }

    cachedFirestore = db;
    initError = undefined;
    return cachedFirestore;
  } catch (err: any) {
    initError = err?.message || 'Failed to initialize Firebase Admin SDK.';
    console.error('[FirebaseAdmin] Initialization error:', initError);
    return null;
  }
}

export function getFirebaseAdminStatus(): FirebaseAdminConfigStatus {
  if (testInjectedFirestore !== undefined) {
    return {
      configured: Boolean(testInjectedFirestore),
      emulator: false,
      initialized: Boolean(testInjectedFirestore),
      projectId: resolveProjectId() || DEFAULT_FIREBASE_PROJECT_ID,
      source: testInjectedFirestore ? 'test-injected' : 'none',
    };
  }

  const resolved = resolveCredentialSource();
  const blockedInTest = isTestRuntime() && process.env.ALLOW_FIRESTORE_IN_TESTS !== 'true';
  return {
    configured: !blockedInTest && Boolean((resolved.serviceAccount || resolved.source === 'emulator') && !resolved.error),
    emulator: resolved.source === 'emulator',
    initialized: Boolean(cachedFirestore),
    projectId: resolved.projectId,
    source: blockedInTest ? 'none' : resolved.source,
    ...(initError || resolved.error ? { error: initError || resolved.error } : {}),
  };
}

/**
 * Test-only hook to inject a mock or emulator Firestore instance without mutating env vars.
 */
export function __setFirestoreClientForTests(db: Firestore | null | undefined): void {
  testInjectedFirestore = db;
}

export function __resetFirebaseAdminForTests(): void {
  cachedFirestore = null;
  settingsApplied = false;
  initError = undefined;
  testInjectedFirestore = undefined;
}
