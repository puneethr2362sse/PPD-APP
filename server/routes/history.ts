import { Router, Response } from 'express';
import { firestoreDB } from '../firebaseConfig.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';

export const historyRouter = Router();

// All history endpoints require authenticated user identity
historyRouter.use(requireAuth);

// 1. GET USER HISTORY
historyRouter.get('/', (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot access another user\'s scan history.' });
    return;
  }

  const scans = firestoreDB.getScansByUser(authEmail);
  res.json({ success: true, history: scans });
});

// 2. GET USER STATS (Real persisted user verification metrics; never fabricates confidence scores)
historyRouter.get('/stats', (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot access another user\'s stats.' });
    return;
  }

  const allScans = firestoreDB.getScansByUser(authEmail);

  const userScans = allScans.filter(
    (s: any) =>
      !s.isSample &&
      !s.isDemo &&
      !String(s.id).startsWith('scan_puneeth_') &&
      !String(s.id).startsWith('sample_')
  );

  const totalScans = userScans.length;
  const realCount = userScans.filter((s: any) => s.verdict === 'REAL' || s.verdict === 'TRUE').length;
  const fakeCount = userScans.filter((s: any) => s.verdict === 'FAKE' || s.verdict === 'FALSE').length;
  const unverifiedCount = userScans.filter(
    (s: any) => s.verdict === 'UNVERIFIED' || s.verdict === 'NOT ENOUGH EVIDENCE'
  ).length;

  // Compute trustRating only from scans that explicitly carry a measured numeric confidence
  const scoredScans = userScans.filter((s: any) => typeof s.confidence === 'number' && !isNaN(s.confidence));
  const trustRating =
    scoredScans.length > 0
      ? Math.round(scoredScans.reduce((sum: number, s: any) => sum + s.confidence, 0) / scoredScans.length)
      : 0;

  res.json({
    success: true,
    stats: {
      totalScans,
      realCount,
      fakeCount,
      unverifiedCount,
      trustRating,
    },
  });
});

// 3. GET SINGLE SCAN BY ID (Supports Result Page refresh without trusting arbitrary email)
historyRouter.get('/:id', (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ success: false, error: 'Scan ID is required.' });
    return;
  }

  const scan = firestoreDB.getScanByIdForUser(id, authEmail);
  if (!scan) {
    res.status(404).json({ success: false, error: 'Scan record not found.' });
    return;
  }

  res.json({ success: true, result: scan });
});

// 4. DELETE SINGLE SCAN
historyRouter.delete('/:id', (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const id = String(req.params.id || '').trim();
  const rawEmail = req.query.email;
  const requestedEmail = (
    typeof rawEmail === 'string' ? rawEmail : Array.isArray(rawEmail) ? String(rawEmail[0]) : ''
  )
    .trim()
    .toLowerCase();

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot delete another user\'s scan.' });
    return;
  }

  const success = firestoreDB.deleteScan(id, authEmail);
  res.json({ success, message: success ? 'Scan deleted.' : 'Scan not found.' });
});

// 5. CLEAR ALL USER SCANS
historyRouter.delete('/', (req: AuthenticatedRequest, res: Response): void => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot clear another user\'s history.' });
    return;
  }

  const count = firestoreDB.clearUserScans(authEmail);
  res.json({ success: true, clearedCount: count });
});
