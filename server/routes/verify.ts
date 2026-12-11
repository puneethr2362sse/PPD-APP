import { Router, Response } from 'express';
import { firestoreDB } from '../firebaseConfig.js';
import { realtimeVerifier } from '../services/realtimeVerifier.js';
import { imageVerifier } from '../services/imageVerifier.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';

export const verifyRouter = Router();

const MAX_TEXT_LENGTH = 20000;
const MAX_IMAGE_BASE64_LENGTH = 14 * 1024 * 1024;

function formatScanTimestamp(date: Date = new Date()): string {
  const timeStr = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `Today, ${timeStr}`;
}

// Require authenticated user identity for verification endpoints
verifyRouter.use(requireAuth);

// 1. TEXT VERIFICATION ENDPOINT (Real-time Web Search & Multilingual Grounding)
verifyRouter.post('/text', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const { text, claim, email } = req.body || {};

  if (typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== authEmail) {
    res.status(403).json({ success: false, error: 'Authenticated user does not match requested email.' });
    return;
  }

  const rawText = typeof text === 'string' ? text : typeof claim === 'string' ? claim : '';
  if (!rawText || !rawText.trim()) {
    res.status(400).json({ success: false, error: 'Text content is required for verification.' });
    return;
  }

  const cleanText = rawText.trim();
  if (cleanText.length > MAX_TEXT_LENGTH) {
    res.status(413).json({
      success: false,
      error: `Text input exceeds maximum allowed length of ${MAX_TEXT_LENGTH} characters.`,
    });
    return;
  }

  try {
    const analysis = await realtimeVerifier.verifyClaim(cleanText);

    const preview = cleanText.length > 90 ? cleanText.substring(0, 87) + '...' : cleanText;
    const partialFailure =
      analysis.aiAnalysisStatus !== undefined &&
      analysis.aiAnalysisStatus !== 'SUCCESS' &&
      analysis.aiAnalysisStatus !== 'SKIPPED';

    const scanRecord = {
      id: 'scan_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      userEmail: authEmail,
      type: 'TEXT' as const,
      timestamp: new Date().toISOString(),
      formattedDate: formatScanTimestamp(new Date()),
      ...(typeof analysis.score === 'number' ? { score: analysis.score } : {}),
      ...(typeof analysis.confidence === 'number' ? { confidence: analysis.confidence } : {}),
      scoreUnavailableReason: analysis.scoreUnavailableReason,
      verdict: analysis.verdict,
      verdictLabel: analysis.verdictLabel,
      claimStatus: analysis.claimStatus,
      claimStatusLabel: analysis.claimStatusLabel,
      detectedLanguage: analysis.detectedLanguage,
      statementType: analysis.statementType,
      temporalClassification: analysis.temporalClassification,
      confirmationLevel: analysis.confirmationLevel,
      timeline: analysis.timeline,
      claim: cleanText,
      originalClaim: cleanText,
      preview,
      fullContent: cleanText,
      explanation: analysis.explanation,
      reasoning: analysis.reasoning,
      directAnswer: analysis.directAnswer,
      queryType: analysis.queryType,
      isLiveWebVerified: analysis.isLiveWebVerified,
      searchTimestamp: analysis.searchTimestamp,
      aiAnalysisStatus: analysis.aiAnalysisStatus,
      aiNotice: analysis.aiNotice,
      partialFailure,
      evidenceLimitations: analysis.evidenceLimitations,
      signals: analysis.signals,
      supportingEvidence: analysis.supportingEvidence,
      contradictingEvidence: analysis.contradictingEvidence,
      contextualEvidence: analysis.contextualEvidence,
      sources: analysis.sources,
    };

    await firestoreDB.addScanAsync(scanRecord as any);

    res.json({
      success: true,
      partialFailure,
      aiAnalysisStatus: analysis.aiAnalysisStatus,
      result: scanRecord,
    });
  } catch (err: any) {
    console.error('[Verify Route] Text verification error:', err?.message || 'Unknown error');
    res.status(503).json({
      success: false,
      error: 'Live verification is currently unavailable. Please try again.',
    });
  }
});

// 2. IMAGE VERIFICATION ENDPOINT (Explain This Image + 4 Modules + Multi-Claim Verification)
verifyRouter.post('/image', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const authEmail = req.authUser!.email;
  const { name, dataUrl, width, height, email } = req.body || {};

  if (typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== authEmail) {
    res.status(403).json({ success: false, error: 'Authenticated user does not match requested email.' });
    return;
  }

  if (!dataUrl || typeof dataUrl !== 'string') {
    res.status(400).json({ success: false, error: 'Image data is required for verification.' });
    return;
  }

  if (dataUrl.length > MAX_IMAGE_BASE64_LENGTH) {
    res.status(413).json({ success: false, error: 'Image file is too large. Maximum supported image size is 10MB.' });
    return;
  }

  const parsedWidth = typeof width === 'number' && Number.isFinite(width) && width > 0 ? Math.round(width) : undefined;
  const parsedHeight = typeof height === 'number' && Number.isFinite(height) && height > 0 ? Math.round(height) : undefined;

  try {
    const scanRecord = await imageVerifier.verifyImage({
      name: typeof name === 'string' ? name : 'uploaded_image.png',
      dataUrl,
      width: parsedWidth,
      height: parsedHeight,
      email: authEmail,
    });

    res.json({
      success: true,
      partialFailure: Boolean(scanRecord.partialFailure),
      aiAnalysisStatus: scanRecord.aiAnalysisStatus,
      result: scanRecord,
    });
  } catch (err: any) {
    const msg = err?.message || 'Image verification failed.';
    const isTooLarge = /large/i.test(msg);
    const isClientErr = /format|encoding|corrupted|required|header/i.test(msg);
    const isRateLimit = /quota|rate limit/i.test(msg);
    const isConfigErr = /not configured/i.test(msg);
    const statusCode = isTooLarge ? 413 : isClientErr ? 400 : isRateLimit ? 429 : isConfigErr ? 503 : 500;

    res.status(statusCode).json({
      success: false,
      error: isConfigErr || isClientErr || isTooLarge || isRateLimit ? msg : 'Image verification failed.',
    });
  }
});
