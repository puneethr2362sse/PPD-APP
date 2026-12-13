import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from '../server/routes/auth.js';
import { verifyRouter } from '../server/routes/verify.js';
import { historyRouter } from '../server/routes/history.js';
import { newsRouter } from '../server/routes/news.js';
import { firestoreDB } from '../server/firebaseConfig.js';

const app = express();

const ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'https://app-eight-woad-32.vercel.app',
  ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean) : []),
]);

// Middlewares
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+--?puneeth[a-z0-9-]*\.vercel\.app$/i.test(origin) || /^https:\/\/app-[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS policy'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '16mb' }));
app.use(express.urlencoded({ extended: true, limit: '16mb' }));

// Safe request logger & path normalizer for Vercel Serverless
app.use((req, _res, next) => {
  // If Vercel rewrote the subpath into edge headers, normalize req.url
  const forwardedUri = (req.headers['x-forwarded-uri'] || req.headers['x-matched-path'] || req.headers['x-vercel-matched-path']) as string;
  if (forwardedUri && (req.url === '/api/index' || req.url === '/api' || req.url === '/' || req.url.startsWith('/api/index?') || req.url.startsWith('/api?') || req.url.startsWith('/?'))) {
    const queryIdx = req.url.indexOf('?');
    const queryPart = queryIdx !== -1 ? req.url.substring(queryIdx) : '';
    req.url = forwardedUri.includes('?') ? forwardedUri : `${forwardedUri}${queryPart}`;
  }
  // Safe diagnostic log (method & sanitized path only, never log body or headers)
  console.log(`[Vercel Serverless] ${req.method} ${req.path}`);
  next();
});

// API Routes (Mounted on both /api/* and root /* to guarantee matching across all Vercel rewrite modes)
app.use(['/api/auth', '/auth'], authRouter);
app.use(['/api/verify', '/verify'], verifyRouter);
app.use(['/api/history', '/history'], historyRouter);
app.use(['/api/news', '/news'], newsRouter);

// Health check
app.get(['/api/health', '/health'], (_req, res) => {
  const dbHealth = firestoreDB.getDatabaseHealth();
  res.json({
    status: 'ok',
    environment: 'Vercel Serverless / Cloud Functions',
    database: 'Firebase / Firestore',
    persistence: dbHealth,
    timestamp: new Date().toISOString()
  });
});

// Safe error handler (prevents leaking stack traces or internal secrets)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ success: false, error: 'Request payload is too large. Maximum supported image size is 10MB.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ success: false, error: 'Malformed JSON request body.' });
    return;
  }
  if (err?.message?.includes('CORS')) {
    res.status(403).json({ success: false, error: 'Cross-origin request denied.' });
    return;
  }
  res.status(500).json({ success: false, error: 'Internal server error.' });
});

export default app;
