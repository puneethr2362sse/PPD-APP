import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { Timestamp } from 'firebase-admin/firestore';
import {
  getFirebaseAdminStatus,
  getFirestoreClient,
  isServerlessProductionRuntime,
} from './services/firebaseAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  userEmails: 'user_emails',
  userHandles: 'user_handles',
  otps: 'otps',
  scans: 'scans',
  news: 'news',
} as const;

export class DatabaseConflictError extends Error {
  public readonly code: 'EMAIL_ALREADY_EXISTS' | 'USERID_ALREADY_EXISTS' | 'OTP_INVALID_OR_CONSUMED';

  constructor(
    code: 'EMAIL_ALREADY_EXISTS' | 'USERID_ALREADY_EXISTS' | 'OTP_INVALID_OR_CONSUMED',
    message: string
  ) {
    super(message);
    this.name = 'DatabaseConflictError';
    this.code = code;
  }
}

export class DatabaseUnavailableError extends Error {
  public readonly code = 'DATABASE_UNAVAILABLE';

  constructor(message = 'Persistent Cloud Firestore is not configured for this production environment.') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

function isTestRuntime(): boolean {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

// Data directory for local dev or isolated Vitest runs (never writes test state to server/data/firestore_store.json)
function getStoragePath(): string {
  const explicit = (process.env.VERIFYAI_LOCAL_DB_PATH || '').trim();
  if (explicit) {
    const dir = path.dirname(explicit);
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } catch {
      // handled on save
    }
    return explicit;
  }

  if (isTestRuntime()) {
    const testDir = path.join(os.tmpdir(), 'verifyai_test_data');
    try {
      if (!fs.existsSync(testDir)) {
        fs.mkdirSync(testDir, { recursive: true });
      }
      return path.join(testDir, `firestore_test_${process.pid}.json`);
    } catch {
      return path.join(os.tmpdir(), `firestore_test_${process.pid}.json`);
    }
  }

  try {
    const localDir = path.join(__dirname, 'data');
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const testFile = path.join(localDir, '.write_test');
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
    return path.join(localDir, 'firestore_store.json');
  } catch (_e) {
    const tmpDir = path.join(os.tmpdir(), 'verifyai_data');
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
      }
      return path.join(tmpDir, 'firestore_store.json');
    } catch (_err) {
      return path.join(os.tmpdir(), 'firestore_store.json');
    }
  }
}

const FIRESTORE_STORE_PATH = getStoragePath();

// Collections interface
export interface FirestoreCollections {
  users: Record<string, any>;
  otps: Record<string, any>;
  scans: Record<string, any>;
  news: Record<string, any>;
}

// Initial demo seed for local dev / tests
function getInitialSeedData(): FirestoreCollections {
  return {
    users: {
      usr_puneeth_demo: {
        id: 'usr_puneeth_demo',
        userId: 'puneeth123',
        name: 'Puneeth',
        email: 'puneeth@example.com',
        phone: '+1 (555) 019-2834',
        createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
    },
    otps: {},
    scans: {
      scan_puneeth_1: {
        id: 'scan_puneeth_1',
        userEmail: 'puneeth@example.com',
        type: 'IMAGE',
        timestamp: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
        formattedDate: 'Today, 10:30 PM',
        score: 0,
        verdict: 'FAKE',
        preview: 'viral_breaking_explosion_metro.jpg',
        imageUrl: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=600&auto=format&fit=crop&q=80',
        explanation:
          'Forensic image inspection revealed generative adversarial noise in pixel lattices, inconsistent light diffusion along building contours, and repeated cloned textures in the smoke column.',
        confidence: 97.8,
        signals: [
          { name: 'GAN Synthetic Footprint', status: 'failed', score: 8, detail: 'High probability of synthetic diffusion generator artifacts detected.' },
          { name: 'Lighting & Shadow Coherence', status: 'failed', score: 12, detail: 'Multiple directional shadows inconsistent with single sun angle.' },
          { name: 'Error Level Analysis (ELA)', status: 'failed', score: 15, detail: 'Significant compression variance between subject and background.' },
          { name: 'EXIF Metadata Integrity', status: 'warning', score: 40, detail: 'EXIF headers missing camera firmware serialization tags.' },
        ],
      },
      scan_puneeth_2: {
        id: 'scan_puneeth_2',
        userEmail: 'puneeth@example.com',
        type: 'TEXT',
        timestamp: new Date(Date.now() - 1000 * 60 * 40).toISOString(),
        formattedDate: 'Today, 10:25 PM',
        score: 100,
        verdict: 'REAL',
        preview: 'James Webb Space Telescope detects carbon-bearing molecules in the habitable zone of exoplanet K2-18 b.',
        fullContent:
          "NASA's James Webb Space Telescope has provided unprecedented spectroscopic data revealing carbon-bearing molecules including methane and carbon dioxide in the atmosphere of K2-18 b, an exoplanet 120 light-years away.",
        explanation:
          'Content matches peer-reviewed publication from NASA Astrophysical Journal and verified press releases across Reuters, Science, and Nature News. No sensationalist hyperbole or deceptive linguistic framing detected.',
        confidence: 99.4,
        signals: [
          { name: 'Cross-Source Corroboration', status: 'passed', score: 100, detail: 'Confirmed across 6 Tier-1 international scientific agencies.' },
          { name: 'Linguistic Neutrality', status: 'passed', score: 98, detail: 'Scientific terminology used accurately without clickbait distortion.' },
          { name: 'Historical Claim Consistency', status: 'passed', score: 100, detail: 'Matches official NASA mission logs published in September 2023.' },
          { name: 'Source Attribution', status: 'passed', score: 96, detail: 'Direct quote attribution verified with lead investigator Dr. Nikku Madhusudhan.' },
        ],
        sources: [
          { name: 'NASA Official Mission Bulletin', reliability: 100 },
          { name: 'Astrophysical Journal Letters', reliability: 99 },
          { name: 'Reuters Science Desk', reliability: 95 },
        ],
      },
    },
    news: {
      news_1: {
        id: 'news_1',
        title: 'NASA Confirms Discovery of Water Ice Deposits in Lunar South Pole Craters',
        source: 'NASA Aerospace Wire',
        category: 'Space & Science',
        timeAgo: '18m ago',
        summary: 'Spectral measurements from the Lunar Reconnaissance Orbiter confirm stable deposits of surface water ice in permanently shadowed regions of Shackleton Crater.',
        verifiedVerdict: 'REAL',
        score: 100,
        claimText: "NASA confirmed substantial water ice deposits in permanently shadowed regions of the Moon's south pole via Lunar Reconnaissance Orbiter data.",
        imageUrl: 'https://images.unsplash.com/photo-1614728894747-a83421e2b9c9?w=600&auto=format&fit=crop&q=80',
        tags: ['NASA', 'Lunar Mission', 'Verified Science', 'Astronomy'],
      },
      news_2: {
        id: 'news_2',
        title: 'Viral Claim: "Drinking Boiled Lemon Water with Baking Soda Completely Eliminates Diabetes in 48 Hours"',
        source: 'Social Media Viral Chain',
        category: 'Health Myth',
        timeAgo: '42m ago',
        summary: 'A viral video claiming that a mixture of boiled lemon water and baking soda cures type-2 diabetes in two days has accumulated millions of views on TikTok and WhatsApp.',
        verifiedVerdict: 'FAKE',
        score: 0,
        claimText: 'Miracle cure: Drinking boiled lemon water with baking soda completely cures diabetes in 48 hours without insulin or medication.',
        imageUrl: 'https://images.unsplash.com/photo-1589927986089-35812388d1f4?w=600&auto=format&fit=crop&q=80',
        tags: ['Health Hoax', 'Fact Check', 'Medical Misinformation', 'Viral Claim'],
      },
      news_3: {
        id: 'news_3',
        title: 'Breakthrough in Solid-State Lithium Battery Doubles EV Range to 1,000 Kilometers',
        source: 'MIT Technology Review',
        category: 'Energy & Tech',
        timeAgo: '1h ago',
        summary: 'Researchers demonstrate an inorganic solid electrolyte capable of preventing dendrite formation across 1,000 fast-charging cycles at room temperature.',
        verifiedVerdict: 'REAL',
        score: 100,
        claimText: 'MIT researchers developed a solid-state battery architecture that achieves over 1,000 charge cycles without degradation, potentially doubling EV range.',
        imageUrl: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?w=600&auto=format&fit=crop&q=80',
        tags: ['CleanTech', 'MIT Review', 'Batteries', 'EV Tech'],
      },
      news_4: {
        id: 'news_4',
        title: 'Fabricated Photo of Flooded Eiffel Tower Spreads Across Social Platforms',
        source: 'AFP Fact Check',
        category: 'Media Forensics',
        timeAgo: '2h ago',
        summary: 'An AI-generated visual depicting floodwaters submerging Paris landmarks was widely re-shared as real breaking weather footage.',
        verifiedVerdict: 'FAKE',
        score: 0,
        claimText: 'Paris under 15 feet of flood water with the base of the Eiffel Tower completely submerged.',
        imageUrl: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=600&auto=format&fit=crop&q=80',
        tags: ['Deepfake Photo', 'AI Media', 'Debunked', 'AFP'],
      },
    },
  };
}

export function normalizeUserDocForStorage(id: string, userDoc: any): Record<string, any> {
  const cleanEmail = typeof userDoc?.email === 'string' ? userDoc.email.trim().toLowerCase() : '';
  const rawHandle = typeof userDoc?.userId === 'string' && userDoc.userId.trim() ? userDoc.userId.trim() : id;
  const normalized: Record<string, any> = {
    ...userDoc,
    id,
    email: cleanEmail,
    userId: rawHandle,
    userIdLower: rawHandle.toLowerCase(),
  };
  // Never persist raw plaintext password into Cloud Firestore
  delete normalized.password;
  return normalized;
}

export function sanitizeScanForPersistence(scanDoc: any): any {
  if (!scanDoc || typeof scanDoc !== 'object') return scanDoc;
  const copy = { ...scanDoc };
  if (typeof copy.userEmail === 'string') {
    copy.userEmail = copy.userEmail.trim().toLowerCase();
  }
  // Avoid storing raw Base64 image data URIs in Firestore / JSON store
  if (typeof copy.imageUrl === 'string' && copy.imageUrl.startsWith('data:')) {
    delete copy.imageUrl;
    copy.imagePreviewUnavailable = true;
  }
  return copy;
}

// Persistent Firestore Adapter: Cloud Firestore when configured, isolated local/test JSON store fallback otherwise.
class FirestoreDatabase {
  private localData: FirestoreCollections | null = null;
  private isDirty = false;
  private persistTimer: NodeJS.Timeout | null = null;
  private persistQueue: Promise<void> = Promise.resolve();

  private getActiveFirestore(): Firestore | null {
    return getFirestoreClient();
  }

  private assertWritableMode(): Firestore | null {
    const db = this.getActiveFirestore();
    if (db) return db;
    if (isServerlessProductionRuntime()) {
      throw new DatabaseUnavailableError(
        'Cloud Firestore credentials are not configured for serverless production.'
      );
    }
    return null;
  }

  public getDatabaseHealth(): {
    mode: 'cloud-firestore' | 'local-json-dev' | 'isolated-test-store' | 'unconfigured';
    connected: boolean;
    emulator: boolean;
    projectId?: string;
    error?: string;
  } {
    const adminStatus = getFirebaseAdminStatus();
    if (adminStatus.configured) {
      return {
        mode: 'cloud-firestore',
        connected: Boolean(this.getActiveFirestore()),
        emulator: adminStatus.emulator,
        projectId: adminStatus.projectId,
        ...(adminStatus.error ? { error: adminStatus.error } : {}),
      };
    }

    if (isServerlessProductionRuntime()) {
      return {
        mode: 'unconfigured',
        connected: false,
        emulator: false,
        projectId: adminStatus.projectId,
        error:
          adminStatus.error ||
          'Missing FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY (or FIREBASE_SERVICE_ACCOUNT_JSON).',
      };
    }

    return {
      mode: isTestRuntime() ? 'isolated-test-store' : 'local-json-dev',
      connected: true,
      emulator: false,
    };
  }

  private ensureLocalData(): FirestoreCollections {
    if (this.localData) return this.localData;
    this.localData = this.loadLocalData();
    return this.localData;
  }

  private loadLocalData(): FirestoreCollections {
    try {
      if (fs.existsSync(FIRESTORE_STORE_PATH)) {
        const raw = fs.readFileSync(FIRESTORE_STORE_PATH, 'utf-8');
        if (raw && raw.trim()) {
          return JSON.parse(raw);
        }
      }
    } catch (_err) {
      // Fall back safely to seed if corrupt
    }
    const seed = getInitialSeedData();
    this.persist(seed);
    return seed;
  }

  public __resetLocalTestStore(): void {
    if (!isTestRuntime()) return;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.isDirty = false;
    this.localData = getInitialSeedData();
  }

  public flush() {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.isDirty && this.localData) {
      this.saveToDisk(this.localData);
    }
  }

  public async flushAsync(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.localData) return;
    const snapshot = this.localData;
    this.persistQueue = this.persistQueue.then(() => this.saveToDiskAsync(snapshot));
    await this.persistQueue;
  }

  private persist(dataToPersist?: FirestoreCollections) {
    if (dataToPersist) {
      this.saveToDisk(dataToPersist);
      return;
    }
    this.isDirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      if (this.isDirty && this.localData) {
        this.saveToDisk(this.localData);
      }
    }, 20);
    if (this.persistTimer && typeof this.persistTimer.unref === 'function') {
      this.persistTimer.unref();
    }
  }

  private saveToDisk(dataToPersist: FirestoreCollections) {
    this.isDirty = false;
    const tempPath = `${FIRESTORE_STORE_PATH}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    try {
      const jsonStr = JSON.stringify(dataToPersist, null, 2);
      fs.writeFileSync(tempPath, jsonStr, 'utf-8');
      fs.renameSync(tempPath, FIRESTORE_STORE_PATH);
    } catch (_err) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
      try {
        fs.writeFileSync(FIRESTORE_STORE_PATH, JSON.stringify(dataToPersist, null, 2), 'utf-8');
      } catch (_e) {
        // In-memory store stays operational if FS is read-only
      }
    }
  }

  private async saveToDiskAsync(dataToPersist: FirestoreCollections): Promise<void> {
    this.isDirty = false;
    const tempPath = `${FIRESTORE_STORE_PATH}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    try {
      const jsonStr = JSON.stringify(dataToPersist, null, 2);
      await fs.promises.writeFile(tempPath, jsonStr, 'utf-8');
      await fs.promises.rename(tempPath, FIRESTORE_STORE_PATH);
    } catch (_err) {
      try {
        if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath);
      } catch {
        // ignore
      }
      try {
        await fs.promises.writeFile(FIRESTORE_STORE_PATH, JSON.stringify(dataToPersist, null, 2), 'utf-8');
      } catch (_e) {
        // In-memory store stays operational if FS is read-only
      }
    }
  }

  // =========================================================================
  // Collection: users (Synchronous local/test methods preserved + Async Cloud)
  // =========================================================================

  getUsers(): any[] {
    return Object.values(this.ensureLocalData().users);
  }

  findUserByEmail(email: string): any | undefined {
    const clean = email.trim().toLowerCase();
    return this.getUsers().find((u) => u.email?.toLowerCase() === clean);
  }

  findUserByUserId(userId: string): any | undefined {
    if (!userId) return undefined;
    const clean = userId.trim().toLowerCase();
    return this.getUsers().find(
      (u) =>
        (u.userId && u.userId.trim().toLowerCase() === clean) ||
        (u.id && u.id.trim().toLowerCase() === clean)
    );
  }

  findUserById(id: string): any | undefined {
    return this.ensureLocalData().users[id];
  }

  setUser(id: string, userDoc: any) {
    const store = this.ensureLocalData();
    store.users[id] = { ...userDoc, id };
    this.persist();
    return store.users[id];
  }

  async findUserByIdAsync(id: string): Promise<any | undefined> {
    if (!id) return undefined;
    const db = this.assertWritableMode();
    if (!db) return this.findUserById(id);

    const snap = await db.collection(FIRESTORE_COLLECTIONS.users).doc(id).get();
    return snap.exists ? { ...snap.data(), id: snap.id } : undefined;
  }

  async findUserByEmailAsync(email: string): Promise<any | undefined> {
    const clean = email.trim().toLowerCase();
    if (!clean) return undefined;
    const db = this.assertWritableMode();
    if (!db) return this.findUserByEmail(clean);

    const emailIdxSnap = await db.collection(FIRESTORE_COLLECTIONS.userEmails).doc(clean).get();
    if (emailIdxSnap.exists) {
      const uid = emailIdxSnap.data()?.uid;
      if (typeof uid === 'string' && uid) {
        const byUid = await db.collection(FIRESTORE_COLLECTIONS.users).doc(uid).get();
        if (byUid.exists) return { ...byUid.data(), id: byUid.id };
      }
    }

    const qSnap = await db
      .collection(FIRESTORE_COLLECTIONS.users)
      .where('email', '==', clean)
      .limit(1)
      .get();
    if (!qSnap.empty) {
      const doc = qSnap.docs[0];
      return { ...doc.data(), id: doc.id };
    }
    return undefined;
  }

  async findUserByUserIdAsync(userId: string): Promise<any | undefined> {
    if (!userId) return undefined;
    const clean = userId.trim().toLowerCase();
    if (!clean) return undefined;
    const db = this.assertWritableMode();
    if (!db) return this.findUserByUserId(clean);

    const handleSnap = await db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(clean).get();
    if (handleSnap.exists) {
      const uid = handleSnap.data()?.uid;
      if (typeof uid === 'string' && uid) {
        const byUid = await db.collection(FIRESTORE_COLLECTIONS.users).doc(uid).get();
        if (byUid.exists) return { ...byUid.data(), id: byUid.id };
      }
    }

    const qSnap = await db
      .collection(FIRESTORE_COLLECTIONS.users)
      .where('userIdLower', '==', clean)
      .limit(1)
      .get();
    if (!qSnap.empty) {
      const doc = qSnap.docs[0];
      return { ...doc.data(), id: doc.id };
    }

    const directIdSnap = await db.collection(FIRESTORE_COLLECTIONS.users).doc(userId.trim()).get();
    if (directIdSnap.exists) {
      return { ...directIdSnap.data(), id: directIdSnap.id };
    }

    return undefined;
  }

  async setUserAsync(id: string, userDoc: any): Promise<any> {
    const db = this.assertWritableMode();
    if (!db) {
      const saved = this.setUser(id, userDoc);
      await this.flushAsync();
      return saved;
    }

    const cleanDoc = normalizeUserDocForStorage(id, userDoc);
    const batch = db.batch();
    batch.set(db.collection(FIRESTORE_COLLECTIONS.users).doc(id), cleanDoc, { merge: true });
    if (cleanDoc.email) {
      batch.set(
        db.collection(FIRESTORE_COLLECTIONS.userEmails).doc(cleanDoc.email),
        { uid: id, email: cleanDoc.email, updatedAt: new Date().toISOString() },
        { merge: true }
      );
    }
    if (cleanDoc.userIdLower) {
      batch.set(
        db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(cleanDoc.userIdLower),
        { uid: id, userId: cleanDoc.userId, updatedAt: new Date().toISOString() },
        { merge: true }
      );
    }
    await batch.commit();
    return cleanDoc;
  }

  /**
   * Atomically creates or registers a user while enforcing unique lowercase email and userIdLower,
   * optionally consuming an OTP record inside the same Firestore transaction.
   */
  async createUserWithUniqueCheckAsync(params: {
    uid: string;
    userDoc: any;
    expectedOtp?: { email: string; code: string };
    autoDeduplicateHandleOnOAuth?: boolean;
  }): Promise<any> {
    const db = this.assertWritableMode();
    const { uid, userDoc, expectedOtp, autoDeduplicateHandleOnOAuth } = params;

    if (!db) {
      const store = this.ensureLocalData();
      const cleanEmail = String(userDoc.email || '').trim().toLowerCase();

      if (expectedOtp) {
        const otpKey = expectedOtp.email.trim().toLowerCase();
        const pending = store.otps[otpKey];
        if (!pending || Date.now() > pending.expiresAt || pending.code !== expectedOtp.code.trim()) {
          throw new DatabaseConflictError(
            'OTP_INVALID_OR_CONSUMED',
            'OTP code has expired or is invalid. Please request a new code.'
          );
        }
      }

      const existingEmailOwner = this.findUserByEmail(cleanEmail);
      if (existingEmailOwner && existingEmailOwner.id !== uid) {
        throw new DatabaseConflictError(
          'EMAIL_ALREADY_EXISTS',
          `An account with ${cleanEmail} is already registered.`
        );
      }

      let desiredHandle = String(userDoc.userId || uid).trim();
      const existingHandleOwner = this.findUserByUserId(desiredHandle);
      if (
        existingHandleOwner &&
        existingHandleOwner.id !== uid &&
        existingHandleOwner.email?.toLowerCase() !== cleanEmail
      ) {
        if (autoDeduplicateHandleOnOAuth) {
          desiredHandle = `${desiredHandle}_${Math.random().toString(36).slice(2, 6)}`;
        } else {
          throw new DatabaseConflictError(
            'USERID_ALREADY_EXISTS',
            `The User ID "${desiredHandle}" is already taken. Please choose a different User ID.`
          );
        }
      }

      const saved = this.setUser(uid, { ...userDoc, userId: desiredHandle });
      if (expectedOtp) {
        delete store.otps[expectedOtp.email.trim().toLowerCase()];
        this.persist();
      }
      await this.flushAsync();
      return saved;
    }

    const normalizedBase = normalizeUserDocForStorage(uid, userDoc);
    const cleanEmail = normalizedBase.email;
    const baseHandle = normalizedBase.userId;
    const baseHandleLower = normalizedBase.userIdLower;

    return db.runTransaction(async (tx: Transaction) => {
      // Phase 1: ALL transaction reads first
      const emailLockRef = db.collection(FIRESTORE_COLLECTIONS.userEmails).doc(cleanEmail);
      const handleLockRef = db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(baseHandleLower);
      const userRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(uid);

      const emailQuery = db
        .collection(FIRESTORE_COLLECTIONS.users)
        .where('email', '==', cleanEmail)
        .limit(1);
      const handleQuery = db
        .collection(FIRESTORE_COLLECTIONS.users)
        .where('userIdLower', '==', baseHandleLower)
        .limit(1);

      const otpRef = expectedOtp
        ? db.collection(FIRESTORE_COLLECTIONS.otps).doc(expectedOtp.email.trim().toLowerCase())
        : null;

      const [emailLockSnap, handleLockSnap, emailQuerySnap, handleQuerySnap, otpSnap] =
        await Promise.all([
          tx.get(emailLockRef),
          tx.get(handleLockRef),
          tx.get(emailQuery),
          tx.get(handleQuery),
          otpRef ? tx.get(otpRef) : Promise.resolve(null),
        ]);

      if (expectedOtp) {
        if (!otpSnap || !otpSnap.exists) {
          throw new DatabaseConflictError(
            'OTP_INVALID_OR_CONSUMED',
            'OTP code has expired or is invalid. Please request a new code.'
          );
        }
        const otpData = otpSnap.data() || {};
        if (Date.now() > Number(otpData.expiresAt || 0) || otpData.code !== expectedOtp.code.trim()) {
          throw new DatabaseConflictError(
            'OTP_INVALID_OR_CONSUMED',
            'OTP code has expired or is invalid. Please request a new code.'
          );
        }
      }

      const lockEmailUid = emailLockSnap.exists ? emailLockSnap.data()?.uid : undefined;
      const queryEmailDoc = emailQuerySnap.empty ? undefined : emailQuerySnap.docs[0];
      if ((lockEmailUid && lockEmailUid !== uid) || (queryEmailDoc && queryEmailDoc.id !== uid)) {
        throw new DatabaseConflictError(
          'EMAIL_ALREADY_EXISTS',
          `An account with ${cleanEmail} is already registered.`
        );
      }

      const lockHandleUid = handleLockSnap.exists ? handleLockSnap.data()?.uid : undefined;
      const queryHandleDoc = handleQuerySnap.empty ? undefined : handleQuerySnap.docs[0];
      const handleTakenByOther =
        (lockHandleUid && lockHandleUid !== uid) || (queryHandleDoc && queryHandleDoc.id !== uid);

      let finalHandle = baseHandle;
      let finalHandleLower = baseHandleLower;
      let finalHandleLockRef = handleLockRef;

      if (handleTakenByOther) {
        if (!autoDeduplicateHandleOnOAuth) {
          throw new DatabaseConflictError(
            'USERID_ALREADY_EXISTS',
            `The User ID "${baseHandle}" is already taken. Please choose a different User ID.`
          );
        }
        finalHandle = `${baseHandle}_${uid.slice(-5).replace(/[^a-zA-Z0-9]/g, 'x')}`;
        finalHandleLower = finalHandle.toLowerCase();
        finalHandleLockRef = db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(finalHandleLower);
        const fallbackSnap = await tx.get(finalHandleLockRef);
        if (fallbackSnap.exists && fallbackSnap.data()?.uid !== uid) {
          finalHandle = `${baseHandle}_${Date.now().toString(36)}`;
          finalHandleLower = finalHandle.toLowerCase();
          finalHandleLockRef = db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(finalHandleLower);
        }
      }

      const finalDoc = {
        ...normalizedBase,
        userId: finalHandle,
        userIdLower: finalHandleLower,
      };
      const nowIso = new Date().toISOString();

      // Phase 2: ALL transaction writes after reads
      tx.set(userRef, finalDoc);
      tx.set(emailLockRef, { uid, email: cleanEmail, updatedAt: nowIso });
      tx.set(finalHandleLockRef, { uid, userId: finalHandle, updatedAt: nowIso });
      if (otpRef) {
        tx.delete(otpRef);
      }

      return finalDoc;
    });
  }

  /**
   * Atomically updates user profile fields and swaps user_handles lock doc when handle changes.
   */
  async updateUserProfileTransactionalAsync(params: {
    authEmail: string;
    patch: {
      name?: string;
      customDisplayName?: boolean;
      userId?: string;
      phone?: string;
      clearPhone?: boolean;
      photoUrl?: string;
      clearPhotoUrl?: boolean;
      customPhoto?: boolean;
      lastLoginAt: string;
    };
  }): Promise<any | null> {
    const cleanEmail = params.authEmail.trim().toLowerCase();
    const { patch } = params;
    const db = this.assertWritableMode();

    if (!db) {
      const user = this.findUserByEmail(cleanEmail);
      if (!user) return null;

      if (patch.userId !== undefined) {
        const cleanHandle = patch.userId.trim();
        const existing = this.findUserByUserId(cleanHandle);
        if (existing && existing.id !== user.id && existing.email?.toLowerCase() !== cleanEmail) {
          throw new DatabaseConflictError(
            'USERID_ALREADY_EXISTS',
            `The User ID "@${cleanHandle}" is already taken. Please choose another.`
          );
        }
        user.userId = cleanHandle;
        user.userIdLower = cleanHandle.toLowerCase();
      }
      if (patch.name !== undefined) user.name = patch.name;
      if (patch.customDisplayName !== undefined) user.customDisplayName = patch.customDisplayName;
      if (patch.clearPhone) delete user.phone;
      else if (patch.phone !== undefined) user.phone = patch.phone;
      if (patch.clearPhotoUrl) delete user.photoUrl;
      else if (patch.photoUrl !== undefined) user.photoUrl = patch.photoUrl;
      if (patch.customPhoto !== undefined) user.customPhoto = patch.customPhoto;
      user.lastLoginAt = patch.lastLoginAt;

      const saved = this.setUser(user.id, user);
      await this.flushAsync();
      return saved;
    }

    const existingUser = await this.findUserByEmailAsync(cleanEmail);
    if (!existingUser) return null;

    const uid = existingUser.id;
    return db.runTransaction(async (tx: Transaction) => {
      const userRef = db.collection(FIRESTORE_COLLECTIONS.users).doc(uid);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) return null;

      const current = { ...userSnap.data(), id: userSnap.id } as Record<string, any>;
      const oldHandleLower = String(current.userIdLower || current.userId || uid).trim().toLowerCase();

      let nextHandle = current.userId;
      let nextHandleLower = oldHandleLower;
      let newHandleLockRef: any = null;

      if (patch.userId !== undefined) {
        const cleanHandle = patch.userId.trim();
        const candidateLower = cleanHandle.toLowerCase();
        nextHandle = cleanHandle;
        nextHandleLower = candidateLower;

        if (candidateLower !== oldHandleLower) {
          const candidateLockRef = db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(candidateLower);
          const candidateQuery = db
            .collection(FIRESTORE_COLLECTIONS.users)
            .where('userIdLower', '==', candidateLower)
            .limit(1);
          const [lockSnap, qSnap] = await Promise.all([tx.get(candidateLockRef), tx.get(candidateQuery)]);

          const lockOwner = lockSnap.exists ? lockSnap.data()?.uid : undefined;
          const qOwner = qSnap.empty ? undefined : qSnap.docs[0];
          if (
            (lockOwner && lockOwner !== uid) ||
            (qOwner && qOwner.id !== uid && qOwner.data()?.email?.toLowerCase() !== cleanEmail)
          ) {
            throw new DatabaseConflictError(
              'USERID_ALREADY_EXISTS',
              `The User ID "@${cleanHandle}" is already taken. Please choose another.`
            );
          }
          newHandleLockRef = candidateLockRef;
        }
      }

      const updated: Record<string, any> = {
        ...current,
        userId: nextHandle,
        userIdLower: nextHandleLower,
        lastLoginAt: patch.lastLoginAt,
      };
      if (patch.name !== undefined) updated.name = patch.name;
      if (patch.customDisplayName !== undefined) updated.customDisplayName = patch.customDisplayName;
      if (patch.clearPhone) delete updated.phone;
      else if (patch.phone !== undefined) updated.phone = patch.phone;
      if (patch.clearPhotoUrl) delete updated.photoUrl;
      else if (patch.photoUrl !== undefined) updated.photoUrl = patch.photoUrl;
      if (patch.customPhoto !== undefined) updated.customPhoto = patch.customPhoto;
      delete updated.password;

      tx.set(userRef, updated);
      if (newHandleLockRef) {
        if (oldHandleLower && oldHandleLower !== nextHandleLower) {
          tx.delete(db.collection(FIRESTORE_COLLECTIONS.userHandles).doc(oldHandleLower));
        }
        tx.set(newHandleLockRef, { uid, userId: nextHandle, updatedAt: patch.lastLoginAt });
      }

      return updated;
    });
  }

  // =========================================================================
  // Collection: otps
  // =========================================================================

  getOTP(email: string): any | undefined {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    const record = store.otps[clean];
    if (!record) return undefined;
    if (Date.now() > record.expiresAt) {
      delete store.otps[clean];
      this.persist();
      return undefined;
    }
    return record;
  }

  getOtp(email: string): any | undefined {
    return this.getOTP(email);
  }

  setOTP(email: string, otpDoc: any) {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    store.otps[clean] = { ...otpDoc, email: clean };
    this.persist();
  }

  setOtp(email: string, otpDoc: any) {
    this.setOTP(email, otpDoc);
  }

  deleteOTP(email: string) {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    delete store.otps[clean];
    this.persist();
  }

  deleteOtp(email: string) {
    this.deleteOTP(email);
  }

  async getOTPAsync(email: string): Promise<any | undefined> {
    const clean = email.trim().toLowerCase();
    if (!clean) return undefined;
    const db = this.assertWritableMode();
    if (!db) return this.getOTP(clean);

    const ref = db.collection(FIRESTORE_COLLECTIONS.otps).doc(clean);
    const snap = await ref.get();
    if (!snap.exists) return undefined;

    const record = snap.data() as any;
    if (!record || Date.now() > Number(record.expiresAt || 0)) {
      await ref.delete().catch(() => {});
      return undefined;
    }
    return record;
  }

  async setOTPAsync(email: string, otpDoc: any): Promise<void> {
    const clean = email.trim().toLowerCase();
    const db = this.assertWritableMode();
    if (!db) {
      this.setOTP(clean, otpDoc);
      await this.flushAsync();
      return;
    }

    const expiresAtMs = typeof otpDoc?.expiresAt === 'number' ? otpDoc.expiresAt : Date.now() + 10 * 60 * 1000;
    const payload = {
      ...otpDoc,
      email: clean,
      expiresAt: expiresAtMs,
      expireAt: Timestamp.fromMillis(expiresAtMs),
    };
    await db.collection(FIRESTORE_COLLECTIONS.otps).doc(clean).set(payload);
  }

  async deleteOTPAsync(email: string): Promise<void> {
    const clean = email.trim().toLowerCase();
    const db = this.assertWritableMode();
    if (!db) {
      this.deleteOTP(clean);
      await this.flushAsync();
      return;
    }
    await db.collection(FIRESTORE_COLLECTIONS.otps).doc(clean).delete();
  }

  // =========================================================================
  // Collection: scans
  // =========================================================================

  getScansByUser(email: string): any[] {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    return Object.values(store.scans)
      .filter((scan: any) => scan.userEmail?.toLowerCase() === clean)
      .sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  getScanById(id: string): any | undefined {
    return this.ensureLocalData().scans[id];
  }

  getScanByIdForUser(id: string, email: string): any | undefined {
    const clean = email.trim().toLowerCase();
    const scan = this.ensureLocalData().scans[id];
    if (!scan || scan.userEmail?.toLowerCase() !== clean) return undefined;
    return scan;
  }

  addScan(scanDoc: any) {
    const store = this.ensureLocalData();
    const id = scanDoc.id || 'scan_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
    const sanitized = sanitizeScanForPersistence({ ...scanDoc, id });
    store.scans[id] = sanitized;
    this.persist();
    return store.scans[id];
  }

  deleteScan(id: string, email: string) {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    const scan = store.scans[id];
    if (scan && scan.userEmail?.toLowerCase() === clean) {
      delete store.scans[id];
      this.persist();
      return true;
    }
    return false;
  }

  clearUserScans(email: string) {
    const store = this.ensureLocalData();
    const clean = email.trim().toLowerCase();
    let count = 0;
    for (const [id, scan] of Object.entries(store.scans) as [string, any][]) {
      if (scan.userEmail?.toLowerCase() === clean) {
        delete store.scans[id];
        count++;
      }
    }
    this.persist();
    return count;
  }

  async getScansByUserAsync(email: string): Promise<any[]> {
    const clean = email.trim().toLowerCase();
    if (!clean) return [];
    const db = this.assertWritableMode();
    if (!db) return this.getScansByUser(clean);

    const snap = await db
      .collection(FIRESTORE_COLLECTIONS.scans)
      .where('userEmail', '==', clean)
      .orderBy('timestamp', 'desc')
      .get();

    return snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
  }

  async getScanByIdAsync(id: string): Promise<any | undefined> {
    if (!id) return undefined;
    const db = this.assertWritableMode();
    if (!db) return this.getScanById(id);

    const snap = await db.collection(FIRESTORE_COLLECTIONS.scans).doc(id).get();
    return snap.exists ? { ...snap.data(), id: snap.id } : undefined;
  }

  async getScanByIdForUserAsync(id: string, email: string): Promise<any | undefined> {
    if (!id || !email) return undefined;
    const clean = email.trim().toLowerCase();
    const db = this.assertWritableMode();
    if (!db) return this.getScanByIdForUser(id, clean);

    const snap = await db.collection(FIRESTORE_COLLECTIONS.scans).doc(id).get();
    if (!snap.exists) return undefined;
    const scan = { ...snap.data(), id: snap.id } as any;
    if (scan.userEmail?.toLowerCase() !== clean) return undefined;
    return scan;
  }

  async addScanAsync(scanDoc: any): Promise<any> {
    const db = this.assertWritableMode();
    if (!db) {
      const saved = this.addScan(scanDoc);
      try {
        await this.flushAsync();
      } catch (err) {
        console.error('[FirestoreDB] Failed to persist scan to disk:', (err as any)?.message || err);
      }
      return saved;
    }

    const id =
      scanDoc.id || 'scan_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
    const sanitized = sanitizeScanForPersistence({ ...scanDoc, id });
    await db.collection(FIRESTORE_COLLECTIONS.scans).doc(id).set(sanitized);
    return sanitized;
  }

  async deleteScanAsync(id: string, email: string): Promise<boolean> {
    if (!id || !email) return false;
    const clean = email.trim().toLowerCase();
    const db = this.assertWritableMode();
    if (!db) {
      const ok = this.deleteScan(id, clean);
      await this.flushAsync();
      return ok;
    }

    const ref = db.collection(FIRESTORE_COLLECTIONS.scans).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    const data = snap.data() as any;
    if (data?.userEmail?.toLowerCase() !== clean) return false;
    await ref.delete();
    return true;
  }

  async clearUserScansAsync(email: string): Promise<number> {
    const clean = email.trim().toLowerCase();
    if (!clean) return 0;
    const db = this.assertWritableMode();
    if (!db) {
      const count = this.clearUserScans(clean);
      await this.flushAsync();
      return count;
    }

    const snap = await db
      .collection(FIRESTORE_COLLECTIONS.scans)
      .where('userEmail', '==', clean)
      .get();

    if (snap.empty) return 0;

    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = db.batch();
      for (const doc of docs.slice(i, i + 400)) {
        batch.delete(doc.ref);
      }
      await batch.commit();
    }
    return docs.length;
  }

  // =========================================================================
  // Collection: news (legacy seed helper)
  // =========================================================================

  getTrendingNews(): any[] {
    return Object.values(this.ensureLocalData().news);
  }
}

export const firestoreDB = new FirestoreDatabase();
