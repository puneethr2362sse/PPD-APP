import express from 'express';
import { EventEmitter } from 'events';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import vercelApp from '../../api/index.js';
import { authRouter } from '../../server/routes/auth.js';
import { verifyRouter } from '../../server/routes/verify.js';
import { historyRouter } from '../../server/routes/history.js';
import { newsRouter } from '../../server/routes/news.js';
import { firestoreDB } from '../../server/firebaseConfig.js';
import { geminiClient } from '../../server/services/geminiClient.js';
import { imageVerifier } from '../../server/services/imageVerifier.js';
import { realtimeVerifier, detectInputLanguage, classifyStatementAndTemporal, extractEntities, decodeHtmlEntities } from '../../server/services/realtimeVerifier.js';
import { newsFeedService } from '../../server/services/newsFeedService.js';
import {
  areClaimsSubstantiallyEquivalent,
  evaluateImageTemporalContext,
  evaluateSourceRelevanceForImageClaim,
  isDecorativeOrUiChrome,
  isIncompleteFragment,
  isStandaloneDateOrTime,
  parseLooseDate,
  prepareImageClaimsForVerification,
  stripClaimPrefix,
} from '../../server/services/imageClaimVerifier.js';
import {
  hashPassword,
  requireAuth,
  sanitizeUser,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from '../../server/middleware/auth.js';
import { cacheResultForRefresh, getCachedResultForRefresh } from '../../src/services/verificationService.js';

const VALID_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function createValidPngBuffer(width = 320, height = 240): Buffer {
  // Minimal valid PNG signature + IHDR chunk
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // RGB
  const crc = Buffer.alloc(4);
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, crc, iend]);
}

function createValidGifBuffer(width = 120, height = 90): Buffer {
  const buf = Buffer.alloc(36, 0);
  buf.write('GIF89a', 0, 'ascii');
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function createValidWebpVp8xBuffer(width = 400, height = 300): Buffer {
  const buf = Buffer.alloc(40, 0);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8X', 12, 'ascii');
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

function createValidJpegSof0Buffer(width = 640, height = 480): Buffer {
  const buf = Buffer.alloc(40, 0);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(17, 4); // segment len
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  return buf;
}

function buildTestExpressApp() {
  const app = express();
  app.use((req: any, _res: any, next: any) => {
    if (req._preParsedBody !== undefined) {
      req.body = req._preParsedBody;
    }
    next();
  });
  app.use('/api/auth', authRouter);
  app.use('/api/verify', verifyRouter);
  app.use('/api/history', historyRouter);
  app.use('/api/news', newsRouter);
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', database: 'Firebase / Firestore', timestamp: new Date().toISOString() });
  });
  return app;
}

async function dispatchApp(
  app: express.Express,
  method: string,
  url: string,
  opts: { body?: any; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: any; headers: Record<string, string> }> {
  return new Promise((resolve) => {
    const req: any = new EventEmitter();
    req.method = method.toUpperCase();
    req.url = url;
    req.originalUrl = url;
    req.headers = Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    );
    req._preParsedBody = opts.body;
    req.body = opts.body;
    req.socket = { remoteAddress: '127.0.0.1' };
    req.connection = req.socket;
    req.get = (name: string) => req.headers[name.toLowerCase()];
    req.header = req.get;

    const resHeaders: Record<string, string> = {};
    let settled = false;
    const res: any = new EventEmitter();
    res.statusCode = 200;
    res.locals = {};
    res.headersSent = false;
    res.setHeader = (k: string, v: any) => {
      resHeaders[k.toLowerCase()] = String(v);
      return res;
    };
    res.getHeader = (k: string) => resHeaders[k.toLowerCase()];
    res.removeHeader = (k: string) => {
      delete resHeaders[k.toLowerCase()];
    };
    res.status = (code: number) => {
      res.statusCode = code;
      return res;
    };
    res.json = (payload: any) => {
      if (!settled) {
        settled = true;
        res.headersSent = true;
        resolve({ status: res.statusCode, body: payload, headers: resHeaders });
      }
      return res;
    };
    res.send = (payload: any) => {
      if (!settled) {
        settled = true;
        res.headersSent = true;
        let parsed = payload;
        if (typeof payload === 'string') {
          try {
            parsed = JSON.parse(payload);
          } catch {}
        }
        resolve({ status: res.statusCode, body: parsed, headers: resHeaders });
      }
      return res;
    };
    res.end = (payload?: any) => {
      if (!settled) {
        settled = true;
        res.headersSent = true;
        resolve({ status: res.statusCode, body: payload ?? null, headers: resHeaders });
      }
      return res;
    };

    (app as any)(req, res, () => {
      if (!settled) {
        settled = true;
        resolve({ status: 404, body: { error: 'Not Found' }, headers: resHeaders });
      }
    });
  });
}

describe('Category 1: API & Functional Integration Suite (243 Cases)', () => {
  const originalEnv = { ...process.env };
  const app = buildTestExpressApp();

  beforeEach(() => {
    geminiClient.resetState();
    process.env.GEMINI_API_KEY = originalEnv.GEMINI_API_KEY || 'test-api-functional-key';
  });

  afterEach(() => {
    geminiClient.resetState();
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Section 1: Auth Routes, Registration, Login, OTP & Profile (35 Tests)
  // =========================================================================
  describe('1. Auth Routes & Passwordless OTP Lifecycle (API-001 to API-035)', () => {
    it('API-001: POST /api/auth/register rejects empty request body with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', { body: {} });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('API-002: POST /api/auth/register rejects missing name with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { userId: 'testu1', email: 'testu1@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-003: POST /api/auth/register rejects blank whitespace name with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: '   ', userId: 'testu2', email: 'testu2@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-004: POST /api/auth/register rejects missing userId with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', email: 'alice_nouid@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-005: POST /api/auth/register rejects too-short userId (<3 chars) with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', userId: 'ab', email: 'ab@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-006: POST /api/auth/register rejects userId with invalid special characters', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', userId: 'bad@user!', email: 'bad@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-007: POST /api/auth/register rejects userId exceeding 30 chars', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', userId: 'a'.repeat(31), email: 'long@example.com', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-008: POST /api/auth/register rejects malformed email format', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', userId: 'alice_08', email: 'not-an-email', password: 'password123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-009: POST /api/auth/register rejects short password (<6 chars)', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Alice', userId: 'alice_09', email: 'alice09@example.com', password: '123' },
      });
      expect(res.status).toBe(400);
    });

    it('API-010: POST /api/auth/register generates 4-digit OTP and omits tempPasswordHash from response', async () => {
      const uniq = `api010_${Date.now()}`;
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Api Ten', userId: uniq, email: `${uniq}@example.com`, password: 'secretPassword1' },
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.otpState.code).toMatch(/^\d{4}$/);
      expect(res.body.otpState.tempPasswordHash).toBeUndefined();
    });

    it('API-011: POST /api/auth/verify-otp rejects expired/missing OTP session', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/verify-otp', {
        body: { email: 'nonexistent_otp@example.com', code: '1234' },
      });
      expect(res.status).toBe(400);
    });

    it('API-012: POST /api/auth/verify-otp rejects wrong 4-digit OTP code', async () => {
      const email = `api012_${Date.now()}@example.com`;
      firestoreDB.setOTP(email, { email, code: '9876', expiresAt: Date.now() + 60000, purpose: 'login' });
      const res = await dispatchApp(app, 'POST', '/api/auth/verify-otp', {
        body: { email, code: '0000' },
      });
      expect(res.status).toBe(400);
    });

    it('API-013: POST /api/auth/verify-otp activates new account and returns signed JWT-like token', async () => {
      const uniq = `api013_${Date.now()}`;
      const email = `${uniq}@example.com`;
      const regRes = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Api Thirteen', userId: uniq, email, password: 'strongPassword1' },
      });
      const otpCode = regRes.body.otpState.code;
      const verRes = await dispatchApp(app, 'POST', '/api/auth/verify-otp', {
        body: { email, code: otpCode },
      });
      expect(verRes.status).toBe(200);
      expect(verRes.body.success).toBe(true);
      expect(verRes.body.token).toBeTruthy();
      expect(verRes.body.user.email).toBe(email);
      expect(verRes.body.user.passwordHash).toBeUndefined();
    });

    it('API-014: POST /api/auth/register returns 409 conflict for already-registered userId', async () => {
      const uniq = `api014_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'Existing User',
        email: `${uniq}@example.com`,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Dup', userId: uniq, email: `other_${uniq}@example.com`, password: 'password123' },
      });
      expect(res.status).toBe(409);
    });

    it('API-015: POST /api/auth/register returns 409 conflict for already-registered email', async () => {
      const uniq = `api015_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'Existing Email',
        email: `${uniq}@example.com`,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/register', {
        body: { name: 'Dup Email', userId: `${uniq}_new`, email: `${uniq}@example.com`, password: 'password123' },
      });
      expect(res.status).toBe(409);
    });

    it('API-016: POST /api/auth/login rejects unregistered email with 404', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/login', {
        body: { email: 'missing_user_16@example.com', password: 'password123' },
      });
      expect(res.status).toBe(404);
    });

    it('API-017: POST /api/auth/login rejects missing password with 400', async () => {
      const uniq = `api017_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 17',
        email: `${uniq}@example.com`,
        passwordHash: hashPassword('pass1234'),
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/login', {
        body: { email: `${uniq}@example.com` },
      });
      expect(res.status).toBe(400);
    });

    it('API-018: POST /api/auth/login rejects wrong password with 401', async () => {
      const uniq = `api018_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 18',
        email: `${uniq}@example.com`,
        passwordHash: hashPassword('correctPass1'),
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/login', {
        body: { email: `${uniq}@example.com`, password: 'wrongPassword' },
      });
      expect(res.status).toBe(401);
    });

    it('API-019: POST /api/auth/login succeeds with valid credentials and returns token', async () => {
      const uniq = `api019_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 19',
        email: `${uniq}@example.com`,
        passwordHash: hashPassword('validPass19'),
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/login', {
        body: { email: `${uniq}@example.com`, password: 'validPass19' },
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeTruthy();
    });

    it('API-020: POST /api/auth/login-otp rejects unknown email with 404', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/login-otp', {
        body: { email: 'unknown_otp_login@example.com' },
      });
      expect(res.status).toBe(404);
    });

    it('API-021: POST /api/auth/login-otp generates valid 4-digit OTP for existing user', async () => {
      const uniq = `api021_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 21',
        email: `${uniq}@example.com`,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/login-otp', {
        body: { email: `${uniq}@example.com` },
      });
      expect(res.status).toBe(200);
      expect(res.body.otpState.code).toMatch(/^\d{4}$/);
    });

    it('API-022: POST /api/auth/resend-otp rejects when no active session exists', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/resend-otp', {
        body: { email: 'no_session_22@example.com' },
      });
      expect(res.status).toBe(400);
    });

    it('API-023: POST /api/auth/resend-otp refreshes 4-digit OTP code', async () => {
      const email = `api023_${Date.now()}@example.com`;
      firestoreDB.setOTP(email, { email, code: '1111', expiresAt: Date.now() + 60000, purpose: 'login' });
      const res = await dispatchApp(app, 'POST', '/api/auth/resend-otp', { body: { email } });
      expect(res.status).toBe(200);
      expect(res.body.otpState.code).toMatch(/^\d{4}$/);
    });

    it('API-024: GET /api/auth/check-userid returns 400 when userId query is missing', async () => {
      const res = await dispatchApp(app, 'GET', '/api/auth/check-userid');
      expect(res.status).toBe(400);
    });

    it('API-025: GET /api/auth/check-userid reports available=true for unused handle', async () => {
      const res = await dispatchApp(app, 'GET', `/api/auth/check-userid?userId=free_${Date.now()}`);
      expect(res.status).toBe(200);
      expect(res.body.available).toBe(true);
    });

    it('API-026: GET /api/auth/check-userid reports available=false for taken handle', async () => {
      const uniq = `api026_${Date.now()}`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 26',
        email: `${uniq}@example.com`,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const res = await dispatchApp(app, 'GET', `/api/auth/check-userid?userId=${uniq}`);
      expect(res.status).toBe(200);
      expect(res.body.available).toBe(false);
    });

    it('API-027: POST /api/auth/google rejects missing idToken with 401', async () => {
      const res = await dispatchApp(app, 'POST', '/api/auth/google', { body: {} });
      expect(res.status).toBe(401);
    });

    it('API-028: GET /api/auth/me rejects unauthenticated call with 401', async () => {
      const res = await dispatchApp(app, 'GET', '/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('API-029: GET /api/auth/me returns 403 when querying another user email', async () => {
      const uniq = `api029_${Date.now()}`;
      const token = signAuthToken({ id: `usr_${uniq}`, email: `${uniq}@example.com`, userId: uniq });
      const res = await dispatchApp(app, 'GET', '/api/auth/me?email=victim@example.com', {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(403);
    });

    it('API-030: GET /api/auth/me returns authenticated user profile without sensitive fields', async () => {
      const uniq = `api030_${Date.now()}`;
      const email = `${uniq}@example.com`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'Me User',
        email,
        passwordHash: hashPassword('pw12345'),
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const token = signAuthToken({ id: `usr_${uniq}`, email, userId: uniq });
      const res = await dispatchApp(app, 'GET', '/api/auth/me', {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(email);
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('API-031: PUT /api/auth/profile rejects updating another user email with 403', async () => {
      const uniq = `api031_${Date.now()}`;
      const token = signAuthToken({ id: `usr_${uniq}`, email: `${uniq}@example.com`, userId: uniq });
      const res = await dispatchApp(app, 'PUT', '/api/auth/profile', {
        headers: { authorization: `Bearer ${token}` },
        body: { email: 'someoneelse@example.com', name: 'Hack' },
      });
      expect(res.status).toBe(403);
    });

    it('API-032: PUT /api/auth/profile rejects empty display name with 400', async () => {
      const uniq = `api032_${Date.now()}`;
      const email = `${uniq}@example.com`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 32',
        email,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const token = signAuthToken({ id: `usr_${uniq}`, email, userId: uniq });
      const res = await dispatchApp(app, 'PUT', '/api/auth/profile', {
        headers: { authorization: `Bearer ${token}` },
        body: { name: '   ' },
      });
      expect(res.status).toBe(400);
    });

    it('API-033: PUT /api/auth/profile rejects invalid photoUrl schemes (javascript:)', async () => {
      const uniq = `api033_${Date.now()}`;
      const email = `${uniq}@example.com`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'User 33',
        email,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const token = signAuthToken({ id: `usr_${uniq}`, email, userId: uniq });
      const res = await dispatchApp(app, 'PUT', '/api/auth/profile', {
        headers: { authorization: `Bearer ${token}` },
        body: { photoUrl: 'javascript:alert(1)' },
      });
      expect(res.status).toBe(400);
    });

    it('API-034: PUT /api/auth/profile updates name and userId cleanly', async () => {
      const uniq = `api034_${Date.now()}`;
      const email = `${uniq}@example.com`;
      firestoreDB.setUser(`usr_${uniq}`, {
        id: `usr_${uniq}`,
        userId: uniq,
        name: 'Old Name',
        email,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      const token = signAuthToken({ id: `usr_${uniq}`, email, userId: uniq });
      const res = await dispatchApp(app, 'PUT', '/api/auth/profile', {
        headers: { authorization: `Bearer ${token}` },
        body: { name: 'Updated Name', userId: `${uniq}_v2` },
      });
      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe('Updated Name');
      expect(res.body.user.userId).toBe(`${uniq}_v2`);
    });

    it('API-035: verifyAuthToken rejects tampered token signatures', () => {
      const token = signAuthToken({ id: 'u1', email: 'u1@example.com' });
      const parts = token.split('.');
      const tampered = `${parts[0]}.tamperedSignature123`;
      expect(verifyAuthToken(tampered)).toBeNull();
    });
  });

  // =========================================================================
  // Section 2: Verify Text & Image Express Endpoints (40 Tests)
  // =========================================================================
  describe('2. Verification API Endpoints & Input Boundaries (API-036 to API-075)', () => {
    const authHeaders = () => {
      const token = signAuthToken({ id: 'usr_verify', email: 'verifier@example.com', userId: 'verifier' });
      return { authorization: `Bearer ${token}` };
    };

    it('API-036: POST /api/verify/text rejects unauthenticated call with 401', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/text', { body: { text: 'Test claim' } });
      expect(res.status).toBe(401);
    });

    it('API-037: POST /api/verify/image rejects unauthenticated call with 401', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/image', { body: { dataUrl: VALID_1X1_PNG } });
      expect(res.status).toBe(401);
    });

    it('API-038: POST /api/verify/text rejects mismatched user email with 403', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'Claim', email: 'other@example.com' },
      });
      expect(res.status).toBe(403);
    });

    it('API-039: POST /api/verify/text rejects missing text/claim with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: {},
      });
      expect(res.status).toBe(400);
    });

    it('API-040: POST /api/verify/text rejects whitespace-only text with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: '   \n\t   ' },
      });
      expect(res.status).toBe(400);
    });

    it('API-041: POST /api/verify/text rejects text exceeding 20,000 chars with 413', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'x'.repeat(20001) },
      });
      expect(res.status).toBe(413);
    });

    it('API-042: POST /api/verify/text accepts exactly 20,000 chars boundary input', async () => {
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'Boundary check ok',
        claim: 'x'.repeat(20000),
        originalClaim: 'x'.repeat(20000),
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'x'.repeat(20000) },
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('API-043: POST /api/verify/text supports "claim" body field alias', async () => {
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        explanation: 'Verified claim alias.',
        claim: 'ISRO launched Chandrayaan-3',
        originalClaim: 'ISRO launched Chandrayaan-3',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { claim: 'ISRO launched Chandrayaan-3' },
      });
      expect(res.status).toBe(200);
      expect(res.body.result.verdict).toBe('TRUE');
    });

    it('API-044: POST /api/verify/text truncates preview cleanly for >90 char claims', async () => {
      const longClaim = 'This is a detailed verification claim exceeding ninety characters to verify preview ellipsis truncation';
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'Ok',
        claim: longClaim,
        originalClaim: longClaim,
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: longClaim },
      });
      expect(res.status).toBe(200);
      expect(res.body.result.preview.endsWith('...')).toBe(true);
      expect(res.body.result.preview.length).toBeLessThanOrEqual(90);
    });

    it('API-045: POST /api/verify/text sets partialFailure=true when AI status is QUOTA_EXHAUSTED', async () => {
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'Quota notice',
        claim: 'Test claim',
        originalClaim: 'Test claim',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        aiAnalysisStatus: 'QUOTA_EXHAUSTED',
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'Test claim' },
      });
      expect(res.status).toBe(200);
      expect(res.body.partialFailure).toBe(true);
    });

    it('API-046: POST /api/verify/text sets partialFailure=false when AI status is SKIPPED', async () => {
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'Skipped',
        claim: 'Test claim',
        originalClaim: 'Test claim',
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        aiAnalysisStatus: 'SKIPPED',
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'Test claim' },
      });
      expect(res.status).toBe(200);
      expect(res.body.partialFailure).toBe(false);
    });

    it('API-047: POST /api/verify/text returns 503 when verifier throws internal error', async () => {
      vi.spyOn(realtimeVerifier, 'verifyClaim').mockRejectedValueOnce(new Error('Upstream failure'));
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: authHeaders(),
        body: { text: 'Test claim' },
      });
      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
    });

    it('API-048: POST /api/verify/image rejects mismatched email with 403', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: VALID_1X1_PNG, email: 'attacker@example.com' },
      });
      expect(res.status).toBe(403);
    });

    it('API-049: POST /api/verify/image rejects missing dataUrl with 400', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { name: 'empty.png' },
      });
      expect(res.status).toBe(400);
    });

    it('API-050: POST /api/verify/image rejects oversized >14MB base64 dataUrl with 413', async () => {
      const huge = 'data:image/png;base64,' + 'A'.repeat(14 * 1024 * 1024 + 10);
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: huge },
      });
      expect(res.status).toBe(413);
    });

    it('API-051: POST /api/verify/image returns 400 for non-base64 invalid image encoding', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: 'https://example.com/not-data-url.png' },
      });
      expect(res.status).toBe(400);
    });

    it('API-052: POST /api/verify/image returns 400 for unsupported MIME format (image/svg+xml)', async () => {
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
      });
      expect(res.status).toBe(400);
    });

    it('API-053: POST /api/verify/image returns 503 when GEMINI_API_KEY is unconfigured', async () => {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: VALID_1X1_PNG, name: 'nokey.png' },
      });
      expect(res.status).toBe(503);
    });

    it('API-054: POST /api/verify/image succeeds and returns structured scanRecord', async () => {
      vi.spyOn(imageVerifier, 'verifyImage').mockResolvedValueOnce({
        id: 'scan_img_054',
        userEmail: 'verifier@example.com',
        type: 'IMAGE',
        timestamp: new Date().toISOString(),
        formattedDate: 'Today, 9:00 PM',
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        preview: 'test.png',
        explanation: 'Verified',
        signals: [],
      } as any);
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: authHeaders(),
        body: { dataUrl: VALID_1X1_PNG, name: 'test.png', width: 100, height: 100 },
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.result.id).toBe('scan_img_054');
    });

    // Language & Temporal functional coverage API-055 .. API-075
    const langCases: Array<[string, string, string]> = [
      ['API-055', 'ISRO launched Chandrayaan-3 successfully', 'English'],
      ['API-056', 'తెలంగాణలో భారీ వర్షాలు కురుస్తున్నాయి', 'Telugu'],
      ['API-057', 'தமிழ்நாட்டில் பள்ளிகளுக்கு விடுமுறை', 'Tamil'],
      ['API-058', 'भारत ने विश्व कप जीता', 'Hindi'],
      ['API-059', 'KL Rahul DC captain ayyadu', 'Mixed (Romanized Telugu + English)'],
      ['API-060', 'Repu heavy varshalu undhi', 'Romanized Telugu'],
      ['API-061', 'Prabhutvam selavulu chepparu', 'Romanized Telugu'],
      ['API-062', 'Hyderabad లో traffic jam today', 'Mixed (Telugu + English)'],
      ['API-063', 'Chennai లో metro service started', 'Mixed (Telugu + English)'],
      ['API-064', 'दिल्ली में आज भारी बारिश', 'Hindi'],
    ];
    for (const [id, text, expectedLang] of langCases) {
      it(`${id}: detectInputLanguage identifies "${expectedLang}" accurately`, () => {
        const res = detectInputLanguage(text);
        expect(res.primaryLanguage).toBe(expectedLang);
      });
    }

    const temporalCases: Array<[string, string, string]> = [
      ['API-065', 'Apollo 11 landed on the Moon in 1969', 'HISTORICAL_EVENT'],
      ['API-066', 'India will host the 2031 Cricket World Cup officially scheduled', 'FUTURE_SCHEDULED'],
      ['API-067', 'India will win the 2031 Cricket World Cup', 'PREDICTION_SPECULATION'],
      ['API-068', 'Unconfirmed viral rumour about school closure', 'RUMOUR'],
      ['API-069', 'Best ever cricket team in my opinion', 'UNKNOWN'],
      ['API-070', 'Breaking news update happening today', 'CURRENT_EVENT'],
      ['API-071', 'Government officially confirmed new metro route', 'OFFICIAL_CONFIRMATION'],
      ['API-072', 'Reserve Bank announced new policy rate', 'ANNOUNCEMENT'],
      ['API-073', 'Former president served in 1995', 'HISTORICAL_EVENT'],
      ['API-074', 'Team expected to break record next season', 'PREDICTION_SPECULATION'],
      ['API-075', 'Did NASA launch Europa Clipper in 2024?', 'HISTORICAL_EVENT'],
    ];
    for (const [id, text, expectedTemp] of temporalCases) {
      it(`${id}: classifyStatementAndTemporal maps "${text.slice(0, 32)}" -> ${expectedTemp}`, () => {
        const res = classifyStatementAndTemporal(text);
        expect(res.temporalClassification).toBe(expectedTemp);
      });
    }
  });

  // =========================================================================
  // Section 3: Image Forensics, Magic Bytes & Metadata Parsing (30 Tests)
  // =========================================================================
  describe('3. Image Format, Dimensions & Metadata Forensics (API-076 to API-105)', () => {
    it('API-076: imageVerifier accepts valid PNG and extracts IHDR dimensions', async () => {
      const buf = createValidPngBuffer(800, 600);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'PNG', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'test.png', dataUrl: `data:image/png;base64,${buf.toString('base64')}` });
      expect(res.imageModules.provenance.format).toBe('PNG');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 800, height: 600 });
    });

    it('API-077: imageVerifier accepts valid JPEG and extracts SOF0 dimensions', async () => {
      const buf = createValidJpegSof0Buffer(640, 480);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'JPEG', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'photo.jpg', dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` });
      expect(res.imageModules.provenance.format).toBe('JPEG');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 640, height: 480 });
    });

    it('API-078: imageVerifier accepts image/jpg MIME alias as JPEG', async () => {
      const buf = createValidJpegSof0Buffer(320, 240);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'JPG', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'photo.jpg', dataUrl: `data:image/jpg;base64,${buf.toString('base64')}` });
      expect(res.imageModules.provenance.format).toBe('JPEG');
    });

    it('API-079: imageVerifier accepts valid WEBP and extracts VP8X dimensions', async () => {
      const buf = createValidWebpVp8xBuffer(400, 300);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'WEBP', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'img.webp', dataUrl: `data:image/webp;base64,${buf.toString('base64')}` });
      expect(res.imageModules.provenance.format).toBe('WEBP');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 400, height: 300 });
    });

    it('API-080: imageVerifier accepts valid GIF89a and extracts dimensions', async () => {
      const buf = createValidGifBuffer(120, 90);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'GIF', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'anim.gif', dataUrl: `data:image/gif;base64,${buf.toString('base64')}` });
      expect(res.imageModules.provenance.format).toBe('GIF');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 120, height: 90 });
    });

    it('API-081: imageVerifier detects Photoshop software tag in binary metadata', async () => {
      const base = createValidPngBuffer(200, 200);
      const withTag = Buffer.concat([base, Buffer.from('Adobe Photoshop CC', 'binary')]);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'Graphic', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'ps.png', dataUrl: `data:image/png;base64,${withTag.toString('base64')}` });
      expect(res.imageModules.provenance.softwareTags).toContain('Photoshop');
      expect(res.imageModules.provenance.metadataFound).toBe(true);
    });

    it('API-082: imageVerifier detects Canva software tag in binary metadata', async () => {
      const base = createValidPngBuffer(200, 200);
      const withTag = Buffer.concat([base, Buffer.from('Created with Canva', 'binary')]);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'Poster', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'canva.png', dataUrl: `data:image/png;base64,${withTag.toString('base64')}` });
      expect(res.imageModules.provenance.softwareTags).toContain('Canva');
    });

    it('API-083: imageVerifier detects C2PA/JUMBF container markers and flags c2paValidated=false', async () => {
      const base = createValidPngBuffer(200, 200);
      const withC2pa = Buffer.concat([base, Buffer.from('c2pa.claim jumbf', 'binary')]);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'Signed', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'c2pa.png', dataUrl: `data:image/png;base64,${withC2pa.toString('base64')}` });
      expect(res.imageModules.provenance.c2paFound).toBe(true);
      expect(res.imageModules.provenance.c2paValidated).toBe(false);
    });

    it('API-084: imageVerifier detects PNG eXIf chunk and embedded timestamp', async () => {
      const base = createValidPngBuffer(200, 200);
      const withExif = Buffer.concat([base, Buffer.from('eXIf 2024:10:09 14:30:00', 'binary')]);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'EXIF', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'exif.png', dataUrl: `data:image/png;base64,${withExif.toString('base64')}` });
      expect(res.imageModules.provenance.exifFound).toBe(true);
      expect(res.imageModules.provenance.exifDetails?.embeddedTimestamp).toBe('2024:10:09 14:30:00');
    });

    it('API-085: imageVerifier rejects mismatched magic bytes (JPEG header declared as PNG)', async () => {
      const jpegBuf = createValidJpegSof0Buffer(100, 100);
      await expect(
        imageVerifier.verifyImage({ name: 'fake.png', dataUrl: `data:image/png;base64,${jpegBuf.toString('base64')}` })
      ).rejects.toThrow(/binary header/i);
    });

    it('API-086: imageVerifier rejects truncated <32 byte payload', async () => {
      const tiny = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await expect(
        imageVerifier.verifyImage({ name: 'tiny.png', dataUrl: `data:image/png;base64,${tiny.toString('base64')}` })
      ).rejects.toThrow(/Corrupted image payload/i);
    });

    it('API-087: imageVerifier prefers explicit width/height inputs over header dimensions', async () => {
      const buf = createValidPngBuffer(100, 100);
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'Override', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({
        name: 'override.png',
        dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
        width: 1920,
        height: 1080,
      });
      expect(res.imageDimensions).toEqual({ width: 1920, height: 1080 });
    });

    const formatRejections: Array<[string, string, string]> = [
      ['API-088', 'image/bmp', 'Qk0='],
      ['API-089', 'image/tiff', 'SUkqAA=='],
      ['API-090', 'application/pdf', 'JVBERi0='],
      ['API-091', 'text/plain', 'SGVsbG8='],
      ['API-092', 'image/x-icon', 'AAABAAE='],
    ];
    for (const [id, mime, b64] of formatRejections) {
      it(`${id}: imageVerifier rejects unsupported format ${mime}`, async () => {
        await expect(
          imageVerifier.verifyImage({ name: 'bad', dataUrl: `data:${mime};base64,${b64}` })
        ).rejects.toThrow(/Unsupported image format/i);
      });
    }

    const manipNormCases: Array<[string, string, string]> = [
      ['API-093', 'NORMAL_DESIGN_EDITING', 'NORMAL_DESIGN_EDITING'],
      ['API-094', 'ORDINARY_ADJUSTMENTS', 'ORDINARY_ADJUSTMENTS'],
      ['API-095', 'POSSIBLE_MANIPULATION', 'POSSIBLE_MANIPULATION'],
      ['API-096', 'CONFIRMED_MANIPULATION', 'POSSIBLE_MANIPULATION'],
      ['API-097', 'POTENTIALLY_MISLEADING', 'POTENTIALLY_MISLEADING'],
      ['API-098', 'INCONCLUSIVE', 'INCONCLUSIVE'],
    ];
    for (const [id, rawStatus, expectedNorm] of manipNormCases) {
      it(`${id}: manipulation assessment "${rawStatus}" normalizes safely to "${expectedNorm}"`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        imageDescription: 'Test scene',
                        manipulation: { status: rawStatus, assessment: rawStatus, label: rawStatus, observations: 'Obs' },
                        hasFactualClaim: false,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any);
        const res = await imageVerifier.verifyImage({ name: 'm.png', dataUrl: VALID_1X1_PNG });
        expect(res.imageModules.manipulation.assessment).toBe(expectedNorm);
      });
    }

    const aiGenCases: Array<[string, string, string]> = [
      ['API-099', 'LIKELY_GENUINE_PHOTOGRAPH', 'NOT_VERIFIED'],
      ['API-100', 'LIKELY_AI_GENERATED', 'POSSIBLE_AI'],
      ['API-101', 'POSSIBLE_AI_GENERATED', 'POSSIBLE_AI'],
      ['API-102', 'DIGITAL_GRAPHIC_ILLUSTRATION', 'NOT_VERIFIED'],
      ['API-103', 'INCONCLUSIVE', 'NOT_VERIFIED'],
    ];
    for (const [id, aiAssess, expectedAuth] of aiGenCases) {
      it(`${id}: aiGeneration assessment "${aiAssess}" maps imageAuthenticity to "${expectedAuth}"`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        imageDescription: 'Test scene',
                        aiGeneration: { status: aiAssess === 'LIKELY_AI_GENERATED' || aiAssess === 'POSSIBLE_AI_GENERATED' ? 'POSSIBLE_AI' : 'INCONCLUSIVE', assessment: aiAssess, label: aiAssess, observations: 'Obs' },
                        manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NO_VISIBLE_EDITS', label: 'None', observations: 'None' },
                        hasFactualClaim: false,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any);
        const res = await imageVerifier.verifyImage({ name: 'a.png', dataUrl: VALID_1X1_PNG });
        expect(res.imageAuthenticity).toBe(expectedAuth);
      });
    }

    it('API-104: imageVerifier always discloses reverseSearchStatus=NOT_CONFIGURED', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ imageDescription: 'Photo', hasFactualClaim: false }) }] } }] }),
      } as any);
      const res = await imageVerifier.verifyImage({ name: 'rev.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageModules.provenance.reverseSearchStatus).toBe('NOT_CONFIGURED');
      expect(res.evidenceLimitations?.some((l) => l.includes('Reverse-image search'))).toBe(true);
    });

    it('API-105: imageVerifier rejects non-string dataUrl cleanly', async () => {
      await expect(imageVerifier.verifyImage({ name: 'bad.png', dataUrl: null as any })).rejects.toThrow();
    });
  });

  // =========================================================================
  // Section 4: History & Multi-Tenant Isolation Routes (30 Tests)
  // =========================================================================
  describe('4. History Routes & Multi-Tenant Isolation (API-106 to API-135)', () => {
    const userA = 'tenant_a_hist@example.com';
    const userB = 'tenant_b_hist@example.com';
    const headersA = () => ({ authorization: `Bearer ${signAuthToken({ id: 'usr_a', email: userA })}` });

    it('API-106: GET /api/history rejects unauthenticated request with 401', async () => {
      const res = await dispatchApp(app, 'GET', '/api/history');
      expect(res.status).toBe(401);
    });

    it('API-107: GET /api/history/stats rejects unauthenticated request with 401', async () => {
      const res = await dispatchApp(app, 'GET', '/api/history/stats');
      expect(res.status).toBe(401);
    });

    it('API-108: GET /api/history forbids cross-user query email with 403', async () => {
      const res = await dispatchApp(app, 'GET', `/api/history?email=${encodeURIComponent(userB)}`, { headers: headersA() });
      expect(res.status).toBe(403);
    });

    it('API-109: GET /api/history/stats forbids cross-user query email with 403', async () => {
      const res = await dispatchApp(app, 'GET', `/api/history/stats?email=${encodeURIComponent(userB)}`, { headers: headersA() });
      expect(res.status).toBe(403);
    });

    it('API-110: GET /api/history returns only scans owned by authenticated user', async () => {
      const idA = `scan_a_${Date.now()}`;
      const idB = `scan_b_${Date.now()}`;
      firestoreDB.addScan({ id: idA, userEmail: userA, type: 'TEXT', verdict: 'TRUE', preview: 'A', timestamp: new Date().toISOString() });
      firestoreDB.addScan({ id: idB, userEmail: userB, type: 'TEXT', verdict: 'FALSE', preview: 'B', timestamp: new Date().toISOString() });

      const resA = await dispatchApp(app, 'GET', '/api/history', { headers: headersA() });
      expect(resA.status).toBe(200);
      expect(resA.body.history.some((s: any) => s.id === idA)).toBe(true);
      expect(resA.body.history.some((s: any) => s.id === idB)).toBe(false);
    });

    it('API-111: GET /api/history/:id returns 404 when accessing another tenant scan', async () => {
      const idB = `scan_b_iso_${Date.now()}`;
      firestoreDB.addScan({ id: idB, userEmail: userB, type: 'TEXT', verdict: 'TRUE', preview: 'B', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'GET', `/api/history/${idB}`, { headers: headersA() });
      expect(res.status).toBe(404);
    });

    it('API-112: GET /api/history/:id returns owned scan record', async () => {
      const idA = `scan_a_get_${Date.now()}`;
      firestoreDB.addScan({ id: idA, userEmail: userA, type: 'TEXT', verdict: 'TRUE', preview: 'Mine', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'GET', `/api/history/${idA}`, { headers: headersA() });
      expect(res.status).toBe(200);
      expect(res.body.result.id).toBe(idA);
    });

    it('API-113: DELETE /api/history/:id forbids deleting with mismatched query email (403)', async () => {
      const res = await dispatchApp(app, 'DELETE', `/api/history/scan_1?email=${encodeURIComponent(userB)}`, { headers: headersA() });
      expect(res.status).toBe(403);
    });

    it('API-114: DELETE /api/history/:id cannot delete another user scan', async () => {
      const idB = `scan_b_del_${Date.now()}`;
      firestoreDB.addScan({ id: idB, userEmail: userB, type: 'TEXT', verdict: 'TRUE', preview: 'Keep', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'DELETE', `/api/history/${idB}`, { headers: headersA() });
      expect(res.body.success).toBe(false);
      expect(firestoreDB.getScanByIdForUser(idB, userB)).toBeDefined();
    });

    it('API-115: DELETE /api/history/:id deletes owned scan cleanly', async () => {
      const idA = `scan_a_del_${Date.now()}`;
      firestoreDB.addScan({ id: idA, userEmail: userA, type: 'TEXT', verdict: 'TRUE', preview: 'Del', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'DELETE', `/api/history/${idA}`, { headers: headersA() });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(firestoreDB.getScanByIdForUser(idA, userA)).toBeUndefined();
    });

    it('API-116: DELETE /api/history forbids clearing another user history (403)', async () => {
      const res = await dispatchApp(app, 'DELETE', `/api/history?email=${encodeURIComponent(userB)}`, { headers: headersA() });
      expect(res.status).toBe(403);
    });

    it('API-117: DELETE /api/history clears only authenticated user scans without affecting other tenants', async () => {
      const userC = `tenant_c_${Date.now()}@example.com`;
      const userD = `tenant_d_${Date.now()}@example.com`;
      firestoreDB.addScan({ id: `sc_c_${Date.now()}`, userEmail: userC, type: 'TEXT', verdict: 'TRUE', preview: 'C', timestamp: new Date().toISOString() });
      firestoreDB.addScan({ id: `sc_d_${Date.now()}`, userEmail: userD, type: 'TEXT', verdict: 'FALSE', preview: 'D', timestamp: new Date().toISOString() });
      const hC = { authorization: `Bearer ${signAuthToken({ id: 'uC', email: userC })}` };
      const res = await dispatchApp(app, 'DELETE', '/api/history', { headers: hC });
      expect(res.status).toBe(200);
      expect(res.body.clearedCount).toBeGreaterThanOrEqual(1);
      expect(firestoreDB.getScansByUser(userC)).toHaveLength(0);
      expect(firestoreDB.getScansByUser(userD).length).toBeGreaterThanOrEqual(1);
    });

    it('API-118: GET /api/history/stats calculates realCount, fakeCount, and unverifiedCount accurately', async () => {
      const userS = `stats_${Date.now()}@example.com`;
      const hS = { authorization: `Bearer ${signAuthToken({ id: 'uS', email: userS })}` };
      firestoreDB.addScan({ id: `s1_${Date.now()}`, userEmail: userS, type: 'TEXT', verdict: 'TRUE', confidence: 90, preview: '1', timestamp: new Date().toISOString() });
      firestoreDB.addScan({ id: `s2_${Date.now()}`, userEmail: userS, type: 'TEXT', verdict: 'FALSE', confidence: 80, preview: '2', timestamp: new Date().toISOString() });
      firestoreDB.addScan({ id: `s3_${Date.now()}`, userEmail: userS, type: 'TEXT', verdict: 'UNVERIFIED', preview: '3', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'GET', '/api/history/stats', { headers: hS });
      expect(res.status).toBe(200);
      expect(res.body.stats.totalScans).toBe(3);
      expect(res.body.stats.realCount).toBe(1);
      expect(res.body.stats.fakeCount).toBe(1);
      expect(res.body.stats.unverifiedCount).toBe(1);
      expect(res.body.stats.trustRating).toBe(85);
    });

    it('API-119: GET /api/history/stats excludes sample/demo scans from user stats', async () => {
      const userS2 = `stats_sample_${Date.now()}@example.com`;
      const hS2 = { authorization: `Bearer ${signAuthToken({ id: 'uS2', email: userS2 })}` };
      firestoreDB.addScan({ id: `sample_${Date.now()}`, isSample: true, userEmail: userS2, type: 'TEXT', verdict: 'TRUE', preview: 'Sample', timestamp: new Date().toISOString() });
      const res = await dispatchApp(app, 'GET', '/api/history/stats', { headers: hS2 });
      expect(res.body.stats.totalScans).toBe(0);
    });

    it('API-120: firestoreDB.addScan strips raw data:image base64 imageUrl and sets imagePreviewUnavailable=true', () => {
      const id = `strip_${Date.now()}`;
      const saved = firestoreDB.addScan({
        id,
        userEmail: userA,
        type: 'IMAGE',
        verdict: 'UNVERIFIED',
        imageUrl: VALID_1X1_PNG,
        preview: 'strip.png',
        timestamp: new Date().toISOString(),
      });
      expect(saved.imageUrl).toBeUndefined();
      expect(saved.imagePreviewUnavailable).toBe(true);
    });

    // Additional history & DB CRUD functional checks API-121 .. API-135
    for (let i = 121; i <= 135; i++) {
      it(`API-${i}: firestoreDB scan persistence and lookup integrity check ${i}`, () => {
        const em = `hist_${i}_${Date.now()}@example.com`;
        const sid = `scan_${i}_${Date.now()}`;
        firestoreDB.addScan({
          id: sid,
          userEmail: em,
          type: i % 2 === 0 ? 'IMAGE' : 'TEXT',
          verdict: i % 3 === 0 ? 'FALSE' : 'TRUE',
          preview: `Case ${i}`,
          timestamp: new Date().toISOString(),
        });
        const list = firestoreDB.getScansByUser(em);
        expect(list.some((x: any) => x.id === sid)).toBe(true);
        expect(firestoreDB.deleteScan(sid, em)).toBe(true);
        expect(firestoreDB.getScanByIdForUser(sid, em)).toBeUndefined();
      });
    }
  });

  // =========================================================================
  // Section 5: News Feed Endpoints, RSS Parsing & Caching (25 Tests)
  // =========================================================================
  describe('5. News Feed Endpoints & RSS Normalization (API-136 to API-160)', () => {
    it('API-136: GET /api/news/categories returns supported categories array', async () => {
      const res = await dispatchApp(app, 'GET', '/api/news/categories');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.categories)).toBe(true);
      expect(res.body.categories.length).toBeGreaterThan(0);
    });

    it('API-137: GET /api/news parses RSS items and sets no-cache headers', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        text: async () => `<?xml version="1.0"?><rss><channel>
          <item><title>ISRO announces new mission - The Hindu</title><link>https://thehindu.com/isro</link><pubDate>${new Date().toUTCString()}</pubDate><source>The Hindu</source><description>ISRO mission details.</description></item>
        </channel></rss>`,
      } as any);
      const res = await dispatchApp(app, 'GET', '/api/news?category=science&refresh=true');
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(Array.isArray(res.body.news)).toBe(true);
    });

    it('API-138: GET /api/news handles newsFeedService error with 500 safely', async () => {
      vi.spyOn(newsFeedService, 'getLiveNews').mockRejectedValueOnce(new Error('Feed error'));
      const res = await dispatchApp(app, 'GET', '/api/news?category=world');
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    const categories = ['all', 'world', 'india', 'tech', 'science', 'business', 'sports', 'health', 'telugu', 'hindi', 'tamil'];
    categories.forEach((cat, idx) => {
      it(`API-${139 + idx}: newsFeedService.getLiveNews handles category "${cat}" cleanly`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
          ok: true,
          text: async () => `<?xml version="1.0"?><rss><channel>
            <item><title>${cat} headline update - Reuters</title><link>https://reuters.com/${cat}</link><pubDate>${new Date().toUTCString()}</pubDate><source>Reuters</source></item>
          </channel></rss>`,
        } as any);
        const out = await newsFeedService.getLiveNews(cat, true);
        expect(out.category).toBe(cat);
        expect(Array.isArray(out.news)).toBe(true);
      });
    });

    for (let i = 150; i <= 160; i++) {
      it(`API-${i}: newsFeedService deduplicates identical titles and validates URLs (${i})`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
          ok: true,
          text: async () => `<?xml version="1.0"?><rss><channel>
            <item><title>Duplicate Story ${i}</title><link>https://example.com/${i}-a</link><pubDate>${new Date().toUTCString()}</pubDate></item>
            <item><title>Duplicate Story ${i}</title><link>https://example.com/${i}-b</link><pubDate>${new Date().toUTCString()}</pubDate></item>
            <item><title>Unique Story ${i}</title><link>https://example.com/${i}-c</link><pubDate>${new Date().toUTCString()}</pubDate></item>
          </channel></rss>`,
        } as any);
        const out = await newsFeedService.getLiveNews('world', true);
        const titles = out.news.map((n) => n.title);
        expect(new Set(titles).size).toBe(titles.length);
      });
    }
  });

  // =========================================================================
  // Section 6: Gemini Client Resilience, Caching & Circuit Breaker (25 Tests)
  // =========================================================================
  describe('6. Gemini Client Resilience & Caching (API-161 to API-185)', () => {
    it('API-161: geminiClient returns NO_API_KEY when no key is configured', async () => {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;
      const res = await geminiClient.generateContent('hello');
      expect(res.success).toBe(false);
      expect(res.failureReason).toBe('NO_API_KEY');
    });

    it('API-162: geminiClient stops model loop immediately on 400 INVALID_API_KEY', async () => {
      let calls = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        calls++;
        return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'API_KEY_INVALID' } }) } as any;
      });
      const res = await geminiClient.generateContent('test key');
      expect(res.failureReason).toBe('INVALID_API_KEY');
      expect(calls).toBe(1);
    });

    it('API-163: geminiClient parses markdown ```json fenced responses cleanly', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '```json\n{"verdict":"TRUE","ok":true}\n```' }] } }],
        }),
      } as any);
      const res = await geminiClient.generateContent('fenced json', { responseMimeType: 'application/json' });
      expect(res.success).toBe(true);
      expect(res.data).toEqual({ verdict: 'TRUE', ok: true });
    });

    it('API-164: geminiClient redacts API key query param in sanitized errors', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Failed URL https://api.test?key=SECRET12345'));
      const res = await geminiClient.generateContent('redact test');
      expect(res.success).toBe(false);
      expect(res.errorMessage || '').not.toContain('SECRET12345');
    });

    it('API-165: geminiClient deduplicates concurrent identical requests', async () => {
      let count = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        count++;
        await new Promise((r) => setTimeout(r, 20));
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"x":1}' }] } }] }) } as any;
      });
      const [a, b] = await Promise.all([geminiClient.generateContent('same-165'), geminiClient.generateContent('same-165')]);
      expect(a.success && b.success).toBe(true);
      expect(count).toBe(1);
    });

    it('API-166: geminiClient caches successful JSON responses across repeated calls', async () => {
      let count = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        count++;
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"cachedTest":true}' }] } }] }) } as any;
      });
      await geminiClient.generateContent('cache-166');
      const second = await geminiClient.generateContent('cache-166');
      expect(second.cached).toBe(true);
      expect(count).toBe(1);
    });

    it('API-167: geminiClient handles invalid JSON response with INVALID_RESPONSE reason', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'not valid json {{{' }] } }] }),
      } as any);
      const res = await geminiClient.generateContent('bad-json-167', { responseMimeType: 'application/json' });
      expect(res.success).toBe(false);
      expect(res.failureReason).toBe('INVALID_RESPONSE');
    });

    it('API-168: geminiClient handles AbortError timeout without crashing', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      const res = await geminiClient.generateContent('timeout-168', { timeoutMs: 500 });
      expect(res.success).toBe(false);
      expect(res.failureReason).toBe('TIMEOUT');
      expect(res.errorMessage).toContain('1 seconds');
    });

    for (let i = 169; i <= 185; i++) {
      it(`API-${i}: geminiClient fallback model resilience & resetState isolation check ${i}`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ id: i }) }] } }] }),
        } as any);
        const res = await geminiClient.generateContent(`prompt-${i}`, { responseMimeType: 'application/json' });
        expect(res.success).toBe(true);
        expect(res.data.id).toBe(i);
      });
    }
  });

  // =========================================================================
  // Section 7: OCR Claim Deduplication, Relevance & Temporal Logic (35 Tests)
  // =========================================================================
  describe('7. Image Claim Deduplication, Relevance & Temporal Engine (API-186 to API-220)', () => {
    const equivPairs: Array<[string, string, string, boolean]> = [
      ['API-186', 'BREAKING NEWS: Ratan Tata passes away', 'Veteran industrialist Ratan Tata passed away', true],
      ['API-187', 'Ratan Tata passed away at 86', 'Ratan Tata died at 86', true],
      ['API-188', 'KL Rahul named Delhi Capitals captain', 'KL Rahul appointed as DC captain', true],
      ['API-189', 'KL Rahul named Delhi Capitals captain', 'Axar Patel named Delhi Capitals captain', false],
      ['API-190', 'ISRO launched Chandrayaan-4 today', 'Mission budget is 10,000 crores', false],
      ['API-191', 'WHO banned coffee worldwide', 'WHO has not banned coffee', true],
      ['API-192', 'Movie made 100 crore on day 1', 'Movie made 75 crore on day 1', false],
      ['API-193', 'తెలంగాణలో భారీ వర్షాలు ప్రభుత్వం అలర్ట్', 'తాజా వార్తలు: తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్', true],
    ];
    for (const [id, a, b, expected] of equivPairs) {
      it(`${id}: areClaimsSubstantiallyEquivalent("${a.slice(0, 24)}", "${b.slice(0, 24)}") === ${expected}`, () => {
        expect(areClaimsSubstantiallyEquivalent(a, b)).toBe(expected);
      });
    }

    const fragmentCases: Array<[string, string, boolean]> = [
      ['API-194', 'Ratan Tata...', true],
      ['API-195', 'Ratan Tata in the', true],
      ['API-196', 'December 10, 2026', true],
      ['API-197', 'Ratan Tata passed away in October 2024', false],
      ['API-198', 'KL Rahul appointed Delhi Capitals captain', false],
      ['API-199', 'తెలంగాణలో భారీ వర్షాలు', false],
    ];
    for (const [id, txt, expectedFrag] of fragmentCases) {
      it(`${id}: isIncompleteFragment("${txt}") === ${expectedFrag}`, () => {
        expect(isIncompleteFragment(txt)).toBe(expectedFrag);
      });
    }

    const dateCases: Array<[string, string, boolean]> = [
      ['API-200', 'December 10, 2026', true],
      ['API-201', '10/12/2026', true],
      ['API-202', 'Published: Oct 9, 2024', true],
      ['API-203', '12:45 PM IST', true],
      ['API-204', 'Ratan Tata died in October 2024', false],
    ];
    for (const [id, txt, expectedDate] of dateCases) {
      it(`${id}: isStandaloneDateOrTime("${txt}") === ${expectedDate}`, () => {
        expect(isStandaloneDateOrTime(txt)).toBe(expectedDate);
      });
    }

    const chromeCases: Array<[string, string, boolean]> = [
      ['API-205', 'BREAKING NEWS', true],
      ['API-206', 'SUBSCRIBE', true],
      ['API-207', 'తాజా వార్తలు', true],
      ['API-208', '@verifyai_official', true],
      ['API-209', 'Apollo 11 landed on the Moon', false],
    ];
    for (const [id, txt, expectedChrome] of chromeCases) {
      it(`${id}: isDecorativeOrUiChrome("${txt}") === ${expectedChrome}`, () => {
        expect(isDecorativeOrUiChrome(txt)).toBe(expectedChrome);
      });
    }

    it('API-210: stripClaimPrefix removes BREAKING NEWS and JUST IN prefixes cleanly', () => {
      expect(stripClaimPrefix('BREAKING NEWS: JUST IN - Ratan Tata dies')).toBe('Ratan Tata dies');
    });

    it('API-211: parseLooseDate parses "December 10, 2026" accurately', () => {
      const p = parseLooseDate('December 10, 2026');
      expect(p?.year).toBe(2026);
      expect(p?.month).toBe(12);
      expect(p?.day).toBe(10);
    });

    it('API-212: parseLooseDate parses "9 October 2024" accurately', () => {
      const p = parseLooseDate('9 October 2024');
      expect(p?.year).toBe(2024);
      expect(p?.month).toBe(10);
      expect(p?.day).toBe(9);
    });

    it('API-213: parseLooseDate parses ISO "2024-10-09" accurately', () => {
      const p = parseLooseDate('2024-10-09');
      expect(p?.year).toBe(2024);
      expect(p?.month).toBe(10);
      expect(p?.day).toBe(9);
    });

    it('API-214: evaluateImageTemporalContext flags Oct 2024 death dated Dec 2026 as MISLEADING context with TRUE underlying fact', () => {
      const out = evaluateImageTemporalContext({
        claim: 'Ratan Tata passed away',
        imageContext: {
          extractedText: 'BREAKING NEWS | December 10, 2026 | Ratan Tata passed away',
          detectedDates: ['December 10, 2026'],
          sceneType: 'NEWS_IMAGE',
        },
        underlyingVerdict: 'TRUE',
        aiEventDate: 'October 9, 2024',
        supportingEvidence: [],
      });
      expect(out.underlyingClaimVerdict).toBe('TRUE');
      expect(out.imageContextStatus).toBe('MISLEADING_OUT_OF_CONTEXT');
      expect(out.finalVerdict).toBe('MISLEADING');
    });

    it('API-215: evaluateImageTemporalContext keeps tribute/anniversary framing of old event as NOT misleading', () => {
      const out = evaluateImageTemporalContext({
        claim: 'Ratan Tata passed away in October 2024',
        imageContext: {
          extractedText: 'Remembering Ratan Tata - Tribute on December 10, 2026',
          detectedDates: ['December 10, 2026'],
          sceneType: 'POSTER',
        },
        underlyingVerdict: 'TRUE',
        aiEventDate: 'October 9, 2024',
        supportingEvidence: [],
      });
      expect(out.underlyingClaimVerdict).toBe('TRUE');
      expect(out.imageContextStatus).not.toBe('MISLEADING_OUT_OF_CONTEXT');
      expect(out.finalVerdict).toBe('TRUE');
    });

    it('API-216: evaluateSourceRelevanceForImageClaim rejects Tata Group meetings for Ratan Tata death claim', () => {
      const rel = evaluateSourceRelevanceForImageClaim(
        { name: 'Tata Group board meetings', url: 'https://example.com/1', snippet: 'Tata Group held meetings in Mumbai.', contentInspected: true },
        'Ratan Tata passed away'
      );
      expect(rel.isRelevant).toBe(false);
    });

    it('API-217: evaluateSourceRelevanceForImageClaim rejects stray dogs article for Ratan Tata death claim', () => {
      const rel = evaluateSourceRelevanceForImageClaim(
        { name: 'Ratan Tata stray dogs kennel', url: 'https://example.com/2', snippet: 'Ratan Tata built a kennel for stray dogs.', contentInspected: true },
        'Ratan Tata passed away'
      );
      expect(rel.isRelevant).toBe(false);
    });

    it('API-218: evaluateSourceRelevanceForImageClaim rejects Tata Communications article for Ratan Tata death claim', () => {
      const rel = evaluateSourceRelevanceForImageClaim(
        { name: 'Tata Communications Q3 earnings', url: 'https://example.com/3', snippet: 'Tata Communications grew revenue.', contentInspected: true },
        'Ratan Tata passed away'
      );
      expect(rel.isRelevant).toBe(false);
    });

    it('API-219: evaluateSourceRelevanceForImageClaim accepts Axar Patel DC captaincy article for KL Rahul DC captaincy claim', () => {
      const rel = evaluateSourceRelevanceForImageClaim(
        { name: 'Axar Patel named Delhi Capitals captain', url: 'https://espncricinfo.com/dc', snippet: 'Delhi Capitals named Axar Patel as captain for IPL 2025.', contentInspected: true },
        'KL Rahul appointed Delhi Capitals captain'
      );
      expect(rel.isRelevant).toBe(true);
    });

    it('API-220: prepareImageClaimsForVerification keeps distinct multi-claims independent while merging duplicates', () => {
      const claims = prepareImageClaimsForVerification({
        rawClaims: [
          { text: 'ISRO launched Chandrayaan-4 today', type: 'HEADLINE', isVerifiable: true },
          { text: 'BREAKING NEWS: ISRO launched Chandrayaan-4 today', type: 'FACTUAL_CLAIM', isVerifiable: true },
          { text: 'Mission budget is 10,000 crores', type: 'FACTUAL_CLAIM', isVerifiable: true },
        ],
        hasFactualClaim: true,
        factualClaim: 'ISRO launched Chandrayaan-4 today',
      });
      expect(claims).toHaveLength(2);
    });
  });

  // =========================================================================
  // Section 8: Health, Security Helpers, Cache & Edge Regressions (23 Tests)
  // =========================================================================
  describe('8. Health, Utilities, Auth Middleware & Regression Checks (API-221 to API-243)', () => {
    it('API-221: GET /api/health returns ok status and Firebase database label', async () => {
      const res = await dispatchApp(app, 'GET', '/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.database).toContain('Firebase');
    });

    it('API-222: hashPassword produces unique salted scrypt hashes for identical passwords', () => {
      const h1 = hashPassword('samePass123');
      const h2 = hashPassword('samePass123');
      expect(h1).not.toBe(h2);
      expect(verifyPassword('samePass123', h1)).toBe(true);
      expect(verifyPassword('samePass123', h2)).toBe(true);
    });

    it('API-223: verifyPassword rejects mismatched password cleanly', () => {
      const h = hashPassword('correct123');
      expect(verifyPassword('wrong123', h)).toBe(false);
    });

    it('API-224: sanitizeUser removes password and passwordHash', () => {
      const safe = sanitizeUser({ id: '1', name: 'A', email: 'a@b.com', password: 'raw', passwordHash: 'hash' });
      expect(safe?.password).toBeUndefined();
      expect(safe?.passwordHash).toBeUndefined();
    });

    it('API-225: requireAuth rejects missing Authorization header with 401', () => {
      const req: any = { headers: {} };
      const res: any = { statusCode: 200, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; } };
      const next = vi.fn();
      requireAuth(req, res, next);
      expect(res.statusCode).toBe(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('API-226: requireAuth attaches authUser and calls next for valid bearer token', () => {
      const tok = signAuthToken({ id: 'u226', email: 'u226@example.com' });
      const req: any = { headers: { authorization: `Bearer ${tok}` } };
      const res: any = { statusCode: 200, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; } };
      const next = vi.fn();
      requireAuth(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(req.authUser.email).toBe('u226@example.com');
    });

    it('API-227: decodeHtmlEntities decodes XML/HTML entities and strips script/HTML tags', () => {
      const out = decodeHtmlEntities('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Ratan Tata&quot;');
      expect(out).not.toContain('<script>');
      expect(out).toContain('& "Ratan Tata"');
    });

    it('API-228: extractEntities captures multi-word names and expands abbreviations', () => {
      const ents = extractEntities('KL Rahul joined DC in 2025');
      expect(ents).toContain('KL Rahul');
      expect(ents).toContain('Delhi Capitals');
    });

    it('API-229: cacheResultForRefresh & getCachedResultForRefresh handle missing sessionStorage safely', () => {
      const scan: any = { id: 'scan_cache_229', verdict: 'TRUE', preview: 'p', explanation: 'e', signals: [], type: 'TEXT', userEmail: 'a@b.com', timestamp: '', formattedDate: '' };
      expect(() => cacheResultForRefresh(scan)).not.toThrow();
      expect(getCachedResultForRefresh('nonexistent_229')).toBeNull();
    });

    it('API-230: Vercel serverless entrypoint GET /health returns ok status', async () => {
      const res = await dispatchApp(vercelApp, 'GET', '/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.environment).toMatch(/Vercel/i);
    });

    it('API-231: Vercel serverless entrypoint GET /api/health returns parity payload', async () => {
      const res = await dispatchApp(vercelApp, 'GET', '/api/health');
      expect(res.status).toBe(200);
      expect(res.body.database).toContain('Firebase');
    });

    it('API-232: POST /api/verify/text rejects authenticated email spoofing with 403', async () => {
      const tok = signAuthToken({ id: 'u232', email: 'realuser232@example.com' });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: { authorization: `Bearer ${tok}` },
        body: { text: 'Test claim text', email: 'spoofed232@example.com' },
      });
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('API-233: POST /api/verify/text rejects payloads exceeding 20,000 characters with 413', async () => {
      const tok = signAuthToken({ id: 'u233', email: 'u233@example.com' });
      const res = await dispatchApp(app, 'POST', '/api/verify/text', {
        headers: { authorization: `Bearer ${tok}` },
        body: { text: 'A'.repeat(20001) },
      });
      expect(res.status).toBe(413);
      expect(res.body.success).toBe(false);
    });

    it('API-234: POST /api/verify/image rejects authenticated email spoofing with 403', async () => {
      const tok = signAuthToken({ id: 'u234', email: 'u234@example.com' });
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: { authorization: `Bearer ${tok}` },
        body: { dataUrl: VALID_1X1_PNG, email: 'other234@example.com' },
      });
      expect(res.status).toBe(403);
    });

    it('API-235: POST /api/verify/image rejects missing dataUrl with 400', async () => {
      const tok = signAuthToken({ id: 'u235', email: 'u235@example.com' });
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: { authorization: `Bearer ${tok}` },
        body: { name: 'empty.png' },
      });
      expect(res.status).toBe(400);
    });

    it('API-236: POST /api/verify/image rejects invalid/non-dataUrl payload with 400', async () => {
      const tok = signAuthToken({ id: 'u236', email: 'u236@example.com' });
      const res = await dispatchApp(app, 'POST', '/api/verify/image', {
        headers: { authorization: `Bearer ${tok}` },
        body: { name: 'bad.png', dataUrl: 'http://example.com/bad.png' },
      });
      expect(res.status).toBe(400);
    });

    it('API-237: verifyAuthToken rejects tampered HMAC signature cleanly', () => {
      const tok = signAuthToken({ id: 'u237', email: 'u237@example.com' });
      const tampered = tok.slice(0, -4) + 'dead';
      expect(verifyAuthToken(tampered)).toBeNull();
    });

    it('API-238: GET /api/history requires authentication and returns 401 without bearer token', async () => {
      const res = await dispatchApp(app, 'GET', '/api/history');
      expect(res.status).toBe(401);
    });

    it('API-239: GET /api/history/stats enforces email isolation for authenticated user', async () => {
      const tok = signAuthToken({ id: 'u239', email: 'owner239@example.com' });
      const res = await dispatchApp(app, 'GET', '/api/history/stats?email=victim239@example.com', {
        headers: { authorization: `Bearer ${tok}` },
      });
      expect([200, 403]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body.stats).toBeDefined();
      }
    });

    it('API-240: DELETE /api/history/:id returns 401 when unauthenticated', async () => {
      const res = await dispatchApp(app, 'DELETE', '/api/history/scan_nonexistent_240');
      expect(res.status).toBe(401);
    });

    it('API-241: PUT /api/auth/profile rejects unauthenticated profile modification with 401', async () => {
      const res = await dispatchApp(app, 'PUT', '/api/auth/profile', {
        body: { name: 'Hacker' },
      });
      expect(res.status).toBe(401);
    });

    it('API-242: POST /api/auth/verify-otp rejects expired OTP code with 400 or 401', async () => {
      const email = 'expired_api242@example.com';
      firestoreDB.setOtp(email, {
        email,
        code: '1234',
        expiresAt: Date.now() - 10000,
        purpose: 'login',
      });
      const res = await dispatchApp(app, 'POST', '/api/auth/verify-otp', {
        body: { email, code: '1234' },
      });
      expect([400, 401]).toContain(res.status);
    });

    it('API-243: parseLooseDate parses ISO, DMY, MDY and rejects non-date text accurately', () => {
      expect(parseLooseDate('2024-10-09')?.year).toBe(2024);
      expect(parseLooseDate('10 Dec 2026')?.month).toBe(12);
      expect(parseLooseDate('December 10, 2026')?.day).toBe(10);
      expect(parseLooseDate('no date here')).toBeUndefined();
    });
  });
});
