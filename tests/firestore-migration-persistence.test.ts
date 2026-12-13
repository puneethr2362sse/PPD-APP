import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PassThrough, Readable } from 'stream';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DatabaseConflictError,
  FIRESTORE_COLLECTIONS,
  firestoreDB,
} from '../server/firebaseConfig.js';
import {
  __resetFirebaseAdminForTests,
  __setFirestoreClientForTests,
} from '../server/services/firebaseAdmin.js';
import { hashPassword, signAuthToken, verifyPassword } from '../server/middleware/auth.js';
import { authRouter } from '../server/routes/auth.js';
import { historyRouter } from '../server/routes/history.js';
import { verifyRouter } from '../server/routes/verify.js';
import { buildMigrationPlan, runMigration } from '../scripts/migrateToFirestore.js';

// ============================================================================
// In-Memory Cloud Firestore Admin Simulator (with true Transaction isolation)
// ============================================================================
class MockDocSnap {
  constructor(
    public readonly id: string,
    private readonly raw: Record<string, any> | undefined,
    public readonly ref: any
  ) {}
  get exists(): boolean {
    return this.raw !== undefined;
  }
  data(): Record<string, any> | undefined {
    return this.raw ? structuredClone(this.raw) : undefined;
  }
}

class InMemoryFirestore {
  public collections = new Map<string, Map<string, Record<string, any>>>();
  public failNextOpWith: Error | null = null;
  private txChain: Promise<any> = Promise.resolve();

  private getColMap(name: string): Map<string, Record<string, any>> {
    let m = this.collections.get(name);
    if (!m) {
      m = new Map();
      this.collections.set(name, m);
    }
    return m;
  }

  private checkFailure() {
    if (this.failNextOpWith) {
      const err = this.failNextOpWith;
      this.failNextOpWith = null;
      throw err;
    }
  }

  collection(name: string) {
    const self = this;
    const makeDocRef = (id: string) => ({
      id,
      _colName: name,
      async get() {
        self.checkFailure();
        const raw = self.getColMap(name).get(id);
        return new MockDocSnap(id, raw, this);
      },
      async set(data: Record<string, any>, opts?: { merge?: boolean }) {
        self.checkFailure();
        const col = self.getColMap(name);
        if (opts?.merge && col.has(id)) {
          col.set(id, { ...col.get(id), ...structuredClone(data) });
        } else {
          col.set(id, structuredClone(data));
        }
      },
      async delete() {
        self.checkFailure();
        self.getColMap(name).delete(id);
      },
    });

    const makeQuery = (
      filters: Array<{ field: string; val: any }> = [],
      order?: { field: string; dir: 'asc' | 'desc' },
      lim?: number
    ) => ({
      where(field: string, _op: string, val: any) {
        return makeQuery([...filters, { field, val }], order, lim);
      },
      orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
        return makeQuery(filters, { field, dir }, lim);
      },
      limit(n: number) {
        return makeQuery(filters, order, n);
      },
      async get() {
        self.checkFailure();
        const col = self.getColMap(name);
        let rows: Array<{ id: string; data: Record<string, any> }> = [];
        for (const [id, doc] of col.entries()) {
          const matches = filters.every((f) => doc[f.field] === f.val);
          if (matches) rows.push({ id, data: doc });
        }
        if (order) {
          rows.sort((a, b) => {
            const av = String(a.data[order.field] || '');
            const bv = String(b.data[order.field] || '');
            return order.dir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
          });
        }
        if (typeof lim === 'number') rows = rows.slice(0, lim);
        const docs = rows.map((r) => new MockDocSnap(r.id, r.data, makeDocRef(r.id)));
        return { empty: docs.length === 0, docs };
      },
    });

    return {
      doc: makeDocRef,
      where(field: string, _op: string, val: any) {
        return makeQuery([{ field, val }]);
      },
      orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
        return makeQuery([], { field, dir });
      },
      async get() {
        return makeQuery().get();
      },
    };
  }

  batch() {
    const self = this;
    const ops: Array<() => void> = [];
    return {
      set(ref: any, data: Record<string, any>, opts?: { merge?: boolean }) {
        ops.push(() => {
          const col = self.getColMap(ref._colName);
          if (opts?.merge && col.has(ref.id)) {
            col.set(ref.id, { ...col.get(ref.id), ...structuredClone(data) });
          } else {
            col.set(ref.id, structuredClone(data));
          }
        });
      },
      delete(ref: any) {
        ops.push(() => {
          self.getColMap(ref._colName).delete(ref.id);
        });
      },
      async commit() {
        self.checkFailure();
        for (const op of ops) op();
      },
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const run = async () => {
      this.checkFailure();
      const stagedWrites: Array<() => void> = [];
      let writeStarted = false;

      const tx = {
        async get(target: any) {
          if (writeStarted) {
            throw new Error('Firestore transactions require all reads to execute before all writes.');
          }
          return target.get();
        },
        set(ref: any, data: Record<string, any>, opts?: { merge?: boolean }) {
          writeStarted = true;
          stagedWrites.push(() => {
            const col = thisMap(ref._colName);
            if (opts?.merge && col.has(ref.id)) {
              col.set(ref.id, { ...col.get(ref.id), ...structuredClone(data) });
            } else {
              col.set(ref.id, structuredClone(data));
            }
          });
        },
        delete(ref: any) {
          writeStarted = true;
          stagedWrites.push(() => {
            thisMap(ref._colName).delete(ref.id);
          });
        },
      };

      const thisMap = (colName: string) => this.getColMap(colName);
      const result = await fn(tx);
      for (const op of stagedWrites) op();
      return result;
    };

    const next = this.txChain.then(run, run);
    this.txChain = next.catch(() => {});
    return next;
  }
}

async function dispatchExpress(
  app: express.Express,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: any } = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const rawBody = opts.body !== undefined ? JSON.stringify(opts.body) : '';
    const req: any = new Readable({
      read() {
        if (rawBody) this.push(rawBody);
        this.push(null);
      },
    });
    req.url = url;
    req.originalUrl = url;
    req.method = method.toUpperCase();
    req.headers = {
      'content-type': 'application/json',
      ...(rawBody ? { 'content-length': String(Buffer.byteLength(rawBody)) } : {}),
      ...opts.headers,
    };
    const fakeSocket: any = new PassThrough();
    fakeSocket.remoteAddress = '127.0.0.1';
    req.socket = fakeSocket;
    req.connection = req.socket;

    const chunks: Buffer[] = [];
    const res: any = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      setHeader(k: string, v: string) {
        this.headers[k.toLowerCase()] = v;
      },
      getHeader(k: string) {
        return this.headers[k.toLowerCase()];
      },
      removeHeader(k: string) {
        delete this.headers[k.toLowerCase()];
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
      send(payload: any) {
        let parsed = payload;
        if (typeof payload === 'string') {
          try {
            parsed = JSON.parse(payload);
          } catch {
            parsed = payload;
          }
        }
        resolve({ status: this.statusCode, body: parsed });
        return this;
      },
      write(chunk: any) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        return true;
      },
      end(chunk?: any) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed: any = raw;
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          // keep text
        }
        resolve({ status: this.statusCode, body: parsed });
      },
    };

    app(req, res, (err: any) => {
      if (err) reject(err);
    });
  });
}

function buildTestApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '16mb' }));
  app.use('/api/auth', authRouter);
  app.use('/api/history', historyRouter);
  app.use('/api/verify', verifyRouter);
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      database: 'Firebase / Firestore',
      persistence: firestoreDB.getDatabaseHealth(),
    });
  });
  return app;
}

const VALID_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Cloud Firestore Adapter, Transactions, Cold Starts & Migration Safety', () => {
  let mockDb: InMemoryFirestore;
  let app: express.Express;

  beforeEach(() => {
    __resetFirebaseAdminForTests();
    firestoreDB.__resetLocalTestStore();
    mockDb = new InMemoryFirestore();
    __setFirestoreClientForTests(mockDb as any);
    app = buildTestApp();
  });

  afterEach(() => {
    __resetFirebaseAdminForTests();
    firestoreDB.__resetLocalTestStore();
    vi.restoreAllMocks();
  });

  it('FS-01: Test runtime isolates fallback storage from server/data/firestore_store.json', () => {
    __setFirestoreClientForTests(undefined);
    const health = firestoreDB.getDatabaseHealth();
    expect(health.mode).toBe('isolated-test-store');
    expect(health.connected).toBe(true);

    // Sync compatibility methods remain fully operational
    firestoreDB.setUser('sync_u1', { id: 'sync_u1', email: 'sync@example.com', userId: 'sync_u1' });
    expect(firestoreDB.findUserByEmail('sync@example.com')?.userId).toBe('sync_u1');
  });

  it('FS-02: End-to-end Registration -> OTP -> Verify -> Login -> Profile -> History persists in Cloud Firestore', async () => {
    // 1. Register triggers OTP stored in Cloud Firestore otps collection
    const reg = await dispatchExpress(app, 'POST', '/api/auth/register', {
      body: {
        name: 'Kiran Kumar',
        userId: 'Kiran_Verify',
        email: 'kiran@customdomain.io',
        password: 'StrongPassword123!',
        phone: '+91 9876543210',
      },
    });
    expect(reg.status).toBe(200);
    expect(reg.body.success).toBe(true);
    expect(reg.body.otpState.tempPasswordHash).toBeUndefined();

    const otpDoc = mockDb.collections.get(FIRESTORE_COLLECTIONS.otps)?.get('kiran@customdomain.io');
    expect(otpDoc).toBeDefined();
    expect(otpDoc?.tempPasswordHash).toMatch(/^scrypt:/);

    // 2. Verify OTP creates user + email lock + handle lock and consumes OTP atomically
    const verify = await dispatchExpress(app, 'POST', '/api/auth/verify-otp', {
      body: {
        email: 'kiran@customdomain.io',
        code: otpDoc!.code,
      },
    });
    expect(verify.status).toBe(200);
    expect(verify.body.success).toBe(true);
    expect(verify.body.token).toBeTruthy();
    expect(verify.body.user.passwordHash).toBeUndefined();
    expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.otps)?.has('kiran@customdomain.io')).toBe(false);
    expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.userHandles)?.has('kiran_verify')).toBe(true);

    const token = verify.body.token;

    // 3. Re-login with password works across Cloud Firestore
    const login = await dispatchExpress(app, 'POST', '/api/auth/login', {
      body: { email: 'kiran@customdomain.io', password: 'StrongPassword123!' },
    });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();

    // 4. Update profile handle swaps handle lock cleanly
    const prof = await dispatchExpress(app, 'PUT', '/api/auth/profile', {
      headers: { authorization: `Bearer ${token}` },
      body: { name: 'Kiran Updated', userId: 'Kiran_New_Handle' },
    });
    expect(prof.status).toBe(200);
    expect(prof.body.user.userId).toBe('Kiran_New_Handle');
    expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.userHandles)?.has('kiran_verify')).toBe(false);
    expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.userHandles)?.has('kiran_new_handle')).toBe(true);

    // 5. Image verify persists sanitized scan in Firestore while returning imageUrl in HTTP response
    const imgRes = await dispatchExpress(app, 'POST', '/api/verify/image', {
      headers: { authorization: `Bearer ${token}` },
      body: { name: 'sample.png', dataUrl: VALID_1X1_PNG },
    });
    expect(imgRes.status).toBe(200);
    expect(imgRes.body.result.imageUrl).toBe(VALID_1X1_PNG);
    const storedScan = mockDb.collections.get(FIRESTORE_COLLECTIONS.scans)?.get(imgRes.body.result.id);
    expect(storedScan).toBeDefined();
    expect(storedScan?.imageUrl).toBeUndefined();
    expect(storedScan?.imagePreviewUnavailable).toBe(true);

    // 6. History & stats return persisted records
    const histRes = await dispatchExpress(app, 'GET', '/api/history', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(histRes.status).toBe(200);
    expect(histRes.body.history.some((s: any) => s.id === imgRes.body.result.id)).toBe(true);

    const statsRes = await dispatchExpress(app, 'GET', '/api/history/stats', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.stats.totalScans).toBe(1);
  });

  it('FS-03: Transactional uniqueness blocks concurrent duplicate registrations and handle races', async () => {
    await firestoreDB.setOTPAsync('race1@customdomain.io', {
      email: 'race1@customdomain.io',
      code: '1111',
      expiresAt: Date.now() + 60_000,
      purpose: 'register',
      tempName: 'Race One',
      tempUserId: 'SharedHandle',
      tempPasswordHash: hashPassword('Password123!'),
    });
    await firestoreDB.setOTPAsync('race2@customdomain.io', {
      email: 'race2@customdomain.io',
      code: '2222',
      expiresAt: Date.now() + 60_000,
      purpose: 'register',
      tempName: 'Race Two',
      tempUserId: 'sharedhandle', // case-insensitive collision
      tempPasswordHash: hashPassword('Password123!'),
    });

    const [r1, r2] = await Promise.all([
      dispatchExpress(app, 'POST', '/api/auth/verify-otp', {
        body: { email: 'race1@customdomain.io', code: '1111' },
      }),
      dispatchExpress(app, 'POST', '/api/auth/verify-otp', {
        body: { email: 'race2@customdomain.io', code: '2222' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const usersCount = mockDb.collections.get(FIRESTORE_COLLECTIONS.users)?.size || 0;
    expect(usersCount).toBe(1);
  });

  it('FS-04: Single-use OTP consumption rejects concurrent replay on the same email', async () => {
    await firestoreDB.setOTPAsync('replay@customdomain.io', {
      email: 'replay@customdomain.io',
      code: '4242',
      expiresAt: Date.now() + 60_000,
      purpose: 'register',
      tempName: 'Replay User',
      tempUserId: 'replay_user',
      tempPasswordHash: hashPassword('Password123!'),
    });

    const [a, b] = await Promise.all([
      dispatchExpress(app, 'POST', '/api/auth/verify-otp', {
        body: { email: 'replay@customdomain.io', code: '4242' },
      }),
      dispatchExpress(app, 'POST', '/api/auth/verify-otp', {
        body: { email: 'replay@customdomain.io', code: '4242' },
      }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 400]);
  });

  it('FS-05: Multi-tenant isolation prevents cross-user scan access, deletion, and profile hijacking', async () => {
    await firestoreDB.createUserWithUniqueCheckAsync({
      uid: 'uid_owner_a',
      userDoc: {
        id: 'uid_owner_a',
        userId: 'owner_a',
        email: 'owner.a@custom.org',
        passwordHash: hashPassword('Pass1234!'),
      },
    });
    await firestoreDB.createUserWithUniqueCheckAsync({
      uid: 'uid_owner_b',
      userDoc: {
        id: 'uid_owner_b',
        userId: 'owner_b',
        email: 'owner.b@custom.org',
        passwordHash: hashPassword('Pass1234!'),
      },
    });
    await firestoreDB.addScanAsync({
      id: 'scan_owned_a',
      userEmail: 'owner.a@custom.org',
      type: 'TEXT',
      timestamp: new Date().toISOString(),
      formattedDate: 'Today',
      verdict: 'TRUE',
      preview: 'Owned by A',
      explanation: 'Private',
      signals: [],
    });

    const tokenB = signAuthToken({ id: 'uid_owner_b', email: 'owner.b@custom.org', userId: 'owner_b' });

    const getAFromB = await dispatchExpress(app, 'GET', '/api/history/scan_owned_a', {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(getAFromB.status).toBe(404);

    const delAFromB = await dispatchExpress(app, 'DELETE', '/api/history/scan_owned_a', {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delAFromB.body.success).toBe(false);
    expect(await firestoreDB.getScanByIdAsync('scan_owned_a')).toBeDefined();

    // Attacker B tries to steal owner_a handle via profile update
    const stealHandle = await dispatchExpress(app, 'PUT', '/api/auth/profile', {
      headers: { authorization: `Bearer ${tokenB}` },
      body: { userId: 'OWNER_A' },
    });
    expect(stealHandle.status).toBe(400);
  });

  it('FS-06: Simulates Vercel cold starts across independent app instances sharing Firestore and AUTH_SECRET', async () => {
    process.env.AUTH_SECRET = 'verifyai_test_shared_vercel_secret_32bytes_long';
    try {
      const appInstanceA = buildTestApp();
      const reg = await dispatchExpress(appInstanceA, 'POST', '/api/auth/register', {
        body: {
          name: 'Cold Start User',
          userId: 'cold_start_u',
          email: 'cold@custom.io',
          password: 'ColdPassword99!',
        },
      });
      expect(reg.status).toBe(200);
      const otpCode = reg.body.otpState.code;

      // Second stateless lambda instance receives /verify-otp and saves scan
      const appInstanceB = buildTestApp();
      const verified = await dispatchExpress(appInstanceB, 'POST', '/api/auth/verify-otp', {
        body: { email: 'cold@custom.io', code: otpCode },
      });
      expect(verified.status).toBe(200);
      const jwt = verified.body.token;

      await firestoreDB.addScanAsync({
        id: 'scan_cold_persist_1',
        userEmail: 'cold@custom.io',
        type: 'TEXT',
        timestamp: new Date().toISOString(),
        formattedDate: 'Today',
        verdict: 'MISLEADING',
        preview: 'Historical graphic',
        explanation: 'Context warning',
        signals: [],
      });

      // Third fresh instance reads scan history and stats with JWT issued by instance B
      const appInstanceC = buildTestApp();
      const me = await dispatchExpress(appInstanceC, 'GET', '/api/auth/me', {
        headers: { authorization: `Bearer ${jwt}` },
      });
      expect(me.status).toBe(200);
      expect(me.body.user.userId).toBe('cold_start_u');

      const single = await dispatchExpress(appInstanceC, 'GET', '/api/history/scan_cold_persist_1', {
        headers: { authorization: `Bearer ${jwt}` },
      });
      expect(single.status).toBe(200);
      expect(single.body.result.verdict).toBe('MISLEADING');
    } finally {
      delete process.env.AUTH_SECRET;
    }
  });

  it('FS-07: Firestore failures return clean 503 JSON without crashing Express or falling back to disk', async () => {
    const token = signAuthToken({ id: 'u_err', email: 'err@custom.io' });
    mockDb.failNextOpWith = new Error('PERMISSION_DENIED: Firestore rule blocked read');
    const histErr = await dispatchExpress(app, 'GET', '/api/history', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(histErr.status).toBe(503);
    expect(histErr.body.success).toBe(false);
    expect(JSON.stringify(histErr.body)).not.toContain('PERMISSION_DENIED');

    mockDb.failNextOpWith = new Error('DEADLINE_EXCEEDED');
    const regErr = await dispatchExpress(app, 'POST', '/api/auth/register', {
      body: {
        name: 'Fail User',
        userId: 'fail_user_01',
        email: 'fail@custom.io',
        password: 'Password123!',
      },
    });
    expect(regErr.status).toBe(503);
    expect(regErr.body.success).toBe(false);
  });

  it('FS-08: Migration plan enforces safeguards (no domain-only filter, ambiguity block, scrypt upgrade, no OTPs, idempotent apply)', async () => {
    const syntheticStore = {
      users: {
        // 1. Unknown domain legitimate user with legacy plaintext password -> MUST migrate & upgrade to scrypt
        'QZ6nNzCustomRealUid12345678': {
          id: 'QZ6nNzCustomRealUid12345678',
          userId: 'custom_owner',
          name: 'Custom Owner',
          email: 'real.person@mycompany-unknown.org',
          password: 'LegacyPlainPassword!',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        // 2. Corrupted short password on non-OAuth account -> requires password reset
        'uid_broken_pw_1': {
          id: 'uid_broken_pw_1',
          userId: 'broken_pw_user',
          name: 'Broken Pw',
          email: 'broken@custom.net',
          password: '123',
        },
        // 3. Ambiguous duplicate lowercase email with conflicting handles/ids -> MUST NOT auto-merge
        'dup_id_alpha': {
          id: 'dup_id_alpha',
          userId: 'alpha_handle',
          email: 'shared.ambiguous@corp.io',
          passwordHash: hashPassword('AlphaPass1!'),
        },
        'dup_id_beta': {
          id: 'dup_id_beta',
          userId: 'beta_handle',
          email: 'shared.ambiguous@corp.io',
          passwordHash: hashPassword('BetaPass2!'),
        },
        // 4. Synthetic test noise -> excluded
        'usr_test_99': {
          id: 'usr_test_99',
          userId: 'testu99',
          email: 'testu99@example.com',
          passwordHash: hashPassword('Secret123!'),
        },
        // 5. Demo seed -> excluded unless --include-demo
        'usr_puneeth_demo': {
          id: 'usr_puneeth_demo',
          userId: 'puneeth123',
          email: 'puneeth@example.com',
        },
      },
      otps: {
        'real.person@mycompany-unknown.org': {
          email: 'real.person@mycompany-unknown.org',
          code: '9999',
          expiresAt: Date.now() + 500_000,
          tempPassword: 'ShouldNeverBeMigrated',
        },
      },
      scans: {
        scan_real_img: {
          id: 'scan_real_img',
          userEmail: 'real.person@mycompany-unknown.org',
          type: 'IMAGE',
          verdict: 'MISLEADING',
          imageUrl: VALID_1X1_PNG,
          timestamp: '2026-12-01T10:00:00.000Z',
        },
        scan_orphaned_ambig: {
          id: 'scan_orphaned_ambig',
          userEmail: 'shared.ambiguous@corp.io',
          type: 'TEXT',
          verdict: 'TRUE',
          timestamp: '2026-12-01T09:00:00.000Z',
        },
        scan_puneeth_1: {
          id: 'scan_puneeth_1',
          userEmail: 'puneeth@example.com',
          type: 'IMAGE',
          verdict: 'FAKE',
          timestamp: '2026-12-01T08:00:00.000Z',
        },
      },
      news: {
        news_1: { id: 'news_1', title: 'Static seed' },
      },
    };

    // Write temp JSON file & report path
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verifyai_mig_test_'));
    const tmpSrc = path.join(tmpDir, 'store.json');
    const tmpRep = path.join(tmpDir, 'report.json');
    fs.writeFileSync(tmpSrc, JSON.stringify(syntheticStore));

    try {
      // Dry-run is default: zero Firestore writes
      const dryRes = await runMigration({
        sourcePath: tmpSrc,
        reportPath: tmpRep,
        firestoreClient: mockDb as any,
      });
      expect(dryRes.applied).toBe(false);
      expect(dryRes.usersWritten).toBe(0);
      expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.users)?.size || 0).toBe(0);

      const summary = dryRes.plan.summary;
      expect(summary.accountEligibilityCounts.ELIGIBLE_MIGRATE).toBe(2);
      expect(summary.accountEligibilityCounts.AMBIGUOUS_MANUAL_REVIEW).toBe(1);
      expect(summary.accountEligibilityCounts.EXCLUDED_TEST_SYNTHETIC).toBe(1);
      expect(summary.accountEligibilityCounts.EXCLUDED_DEMO).toBe(1);
      expect(summary.credentialActionCounts.SCRYPT_UPGRADED_FROM_LEGACY).toBe(1);
      expect(summary.credentialActionCounts.PASSWORD_RESET_REQUIRED).toBe(1);
      expect(summary.totals.otpsSkipped).toBe(1);
      expect(summary.scanClassificationCounts.MIGRATE_ELIGIBLE).toBe(1);
      expect(summary.scanClassificationCounts.ORPHANED_OR_AMBIGUOUS).toBe(1);
      expect(summary.scanClassificationCounts.EXCLUDED_DEMO).toBe(1);
      expect(summary.scansSanitizedDataUriCount).toBe(1);

      // Verify zero PII/passwords appear in generated report JSON
      const serializedReport = fs.readFileSync(tmpRep, 'utf8');
      expect(serializedReport).not.toContain('real.person@mycompany-unknown.org');
      expect(serializedReport).not.toContain('LegacyPlainPassword!');
      expect(serializedReport).not.toContain('ShouldNeverBeMigrated');
      expect(serializedReport).not.toContain('shared.ambiguous@corp.io');

      // Apply twice to prove idempotency
      const apply1 = await runMigration({
        dryRun: false,
        sourcePath: tmpSrc,
        reportPath: tmpRep,
        firestoreClient: mockDb as any,
      });
      expect(apply1.applied).toBe(true);
      expect(apply1.usersWritten).toBe(2);
      expect(apply1.scansWritten).toBe(1);

      const apply2 = await runMigration({
        dryRun: false,
        sourcePath: tmpSrc,
        reportPath: tmpRep,
        firestoreClient: mockDb as any,
      });
      expect(apply2.usersWritten).toBe(2);
      expect(apply2.scansWritten).toBe(1);
      expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.users)?.size).toBe(2);
      expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.scans)?.size).toBe(1);
      expect(mockDb.collections.get(FIRESTORE_COLLECTIONS.otps)?.size || 0).toBe(0);

      // Verify migrated plaintext user logs in cleanly with scrypt hash & broken pw requires reset (403)
      const okLogin = await dispatchExpress(app, 'POST', '/api/auth/login', {
        body: { email: 'real.person@mycompany-unknown.org', password: 'LegacyPlainPassword!' },
      });
      expect(okLogin.status).toBe(200);
      expect(okLogin.body.token).toBeTruthy();

      const brokenLogin = await dispatchExpress(app, 'POST', '/api/auth/login', {
        body: { email: 'broken@custom.net', password: '123' },
      });
      expect(brokenLogin.status).toBe(403);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('FS-09: DatabaseConflictError class carries deterministic error codes', () => {
    const err = new DatabaseConflictError('USERID_ALREADY_EXISTS', 'taken');
    expect(err.code).toBe('USERID_ALREADY_EXISTS');
    expect(verifyPassword('abc', hashPassword('abc'))).toBe(true);
  });

  it('FS-10: Production mode (VERCEL=1) without Firestore credentials fails closed instead of falling back to /tmp', async () => {
    __setFirestoreClientForTests(undefined);
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVitest = process.env.VITEST;
    const prevVercel = process.env.VERCEL;
    const prevClientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const prevPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
    const prevSaJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const prevEmulator = process.env.FIRESTORE_EMULATOR_HOST;
    try {
      // Simulate Vercel serverless runtime without test bypass or admin credentials
      delete process.env.VITEST;
      delete process.env.FIREBASE_CLIENT_EMAIL;
      delete process.env.FIREBASE_PRIVATE_KEY;
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      delete process.env.FIRESTORE_EMULATOR_HOST;
      process.env.NODE_ENV = 'production';
      process.env.VERCEL = '1';

      const healthRes = await dispatchExpress(app, 'GET', '/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.persistence.mode).toBe('unconfigured');
      expect(healthRes.body.persistence.connected).toBe(false);

      const tok = signAuthToken({ id: 'prod_u1', email: 'prod@custom.io' });
      const histRes = await dispatchExpress(app, 'GET', '/api/history', {
        headers: { authorization: `Bearer ${tok}` },
      });
      expect(histRes.status).toBe(503);
      expect(histRes.body.success).toBe(false);
    } finally {
      if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
      else delete process.env.NODE_ENV;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
      if (prevClientEmail !== undefined) process.env.FIREBASE_CLIENT_EMAIL = prevClientEmail;
      if (prevPrivateKey !== undefined) process.env.FIREBASE_PRIVATE_KEY = prevPrivateKey;
      if (prevSaJson !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSaJson;
      if (prevEmulator !== undefined) process.env.FIRESTORE_EMULATOR_HOST = prevEmulator;
    }
  });
});
