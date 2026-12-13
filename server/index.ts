import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth.js';
import { verifyRouter } from './routes/verify.js';
import { historyRouter } from './routes/history.js';
import { newsRouter } from './routes/news.js';
import { firestoreDB } from './firebaseConfig.js';

const app = express();
const PORT = process.env.PORT || 5000;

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

// Request logger
app.use((req, res, next) => {
  console.log(`[VerifyAI Backend] ${req.method} ${req.path}`);
  next();
});

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/verify', verifyRouter);
app.use('/api/history', historyRouter);
app.use('/api/news', newsRouter);

// Health check
app.get('/api/health', (req, res) => {
  const dbHealth = firestoreDB.getDatabaseHealth();
  res.json({
    status: 'ok',
    database: 'Firebase / Firestore',
    persistence: dbHealth,
    timestamp: new Date().toISOString(),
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

// Start listening
const server = app.listen(PORT, () => {
  console.log(`⚡ [VerifyAI] Express API Backend running on http://localhost:${PORT}`);
  console.log(`🔥 [VerifyAI] Connected to Firebase / Firestore Database Layer`);
});

server.on('error', (err: any) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ [VerifyAI Backend Error] Port ${PORT} is already in use by another process.`);
    console.error(`   To find the process using port ${PORT}, run:`);
    console.error(`   Get-NetTCPConnection -LocalPort ${PORT} -State Listen | Select-Object OwningProcess\n`);
  } else {
    console.error(`\n❌ [VerifyAI Backend Error] Server failed to start:`, err.message || err);
  }
});

// Process-level error resilience (prevents external socket drops from crashing server)
process.on('uncaughtException', (err: any) => {
  if (err?.code === 'UND_ERR_SOCKET' || err?.message?.includes('other side closed') || err?.code === 'ECONNRESET' || err?.code === 'ETIMEDOUT') {
    console.warn('[VerifyAI Server] Transient external socket drop safely handled:', err.message || err.code);
    return;
  }
  console.error('[VerifyAI Server] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason: any) => {
  console.warn('[VerifyAI Server] Unhandled Promise Rejection safely handled:', reason?.message || reason);
});
