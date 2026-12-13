import { Router, Response } from 'express';
import { DatabaseUnavailableError, firestoreDB } from '../firebaseConfig.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';

export const historyRouter = Router();

// All history endpoints require authenticated user identity
historyRouter.use(requireAuth);

function handleHistoryDbError(res: Response, err: any, fallbackMessage: string): void {
  if (err instanceof DatabaseUnavailableError || err?.code === 'DATABASE_UNAVAILABLE') {
    res.status(503).json({ success: false, error: 'History database is unavailable in this environment.' });
    return;
  }
  console.error('[History Route] Database error:', err?.message || 'Unknown error');
  res.status(503).json({ success: false, error: fallbackMessage });
}

// 1. GET USER HISTORY
historyRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot access another user\'s scan history.' });
    return;
  }

  try {
    const scans = await firestoreDB.getScansByUserAsync(authEmail);
    res.json({ success: true, history: scans });
  } catch (err: any) {
    handleHistoryDbError(res, err, 'Unable to fetch scan history right now.');
  }
});

// 2. GET USER STATS (Real persisted user verification metrics; never fabricates confidence scores)
historyRouter.get('/stats', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot access another user\'s stats.' });
    return;
  }

  try {
    const allScans = await firestoreDB.getScansByUserAsync(authEmail);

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
  } catch (err: any) {
    handleHistoryDbError(res, err, 'Unable to compute user stats right now.');
  }
});

// 3. GET SINGLE SCAN BY ID (Supports Result Page refresh without trusting arbitrary email)
historyRouter.get('/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ success: false, error: 'Scan ID is required.' });
    return;
  }

  try {
    const scan = await firestoreDB.getScanByIdForUserAsync(id, authEmail);
    if (!scan) {
      res.status(404).json({ success: false, error: 'Scan record not found.' });
      return;
    }

    res.json({ success: true, result: scan });
  } catch (err: any) {
    handleHistoryDbError(res, err, 'Unable to retrieve scan record right now.');
  }
});

// 4. DELETE SINGLE SCAN
historyRouter.delete('/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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

  try {
    const success = await firestoreDB.deleteScanAsync(id, authEmail);
    res.json({ success, message: success ? 'Scan deleted.' : 'Scan not found.' });
  } catch (err: any) {
    handleHistoryDbError(res, err, 'Unable to delete scan right now.');
  }
});

// 5. CLEAR ALL USER SCANS
historyRouter.delete('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const requestedEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';

  if (requestedEmail && requestedEmail !== authEmail) {
    res.status(403).json({ success: false, error: 'Cannot clear another user\'s history.' });
    return;
  }

  try {
    const count = await firestoreDB.clearUserScansAsync(authEmail);
    res.json({ success: true, clearedCount: count });
  } catch (err: any) {
    handleHistoryDbError(res, err, 'Unable to clear scan history right now.');
  }
});
