import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { imageVerifier } from '../server/services/imageVerifier.js';
import {
  realtimeVerifier,
  detectInputLanguage,
  classifyStatementAndTemporal,
  analyzeRetrievedLiveEvidence,
} from '../server/services/realtimeVerifier.js';
import { geminiClient } from '../server/services/geminiClient.js';
import { firestoreDB } from '../server/firebaseConfig.js';
import {
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  requireAuth,
  sanitizeUser,
} from '../server/middleware/auth.js';
import { cacheResultForRefresh, getCachedResultForRefresh } from '../src/services/verificationService.js';
import { AuthProvider } from '../src/context/AuthContext.js';
import { HistoryProvider } from '../src/context/HistoryContext.js';
import { ToastProvider } from '../src/context/ToastContext.js';
import { ResultPage } from '../src/pages/ResultPage.js';
import { ImageScanPage } from '../src/pages/ImageScanPage.js';
import { TextScanPage } from '../src/pages/TextScanPage.js';
import { HistoryPage } from '../src/pages/HistoryPage.js';
import { ScoreBadge } from '../src/components/common/ScoreBadge.js';
import type { VerificationResult, VerifiedSource } from '../src/types/index.js';

// Valid 1x1 PNG (68 bytes)
const VALID_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function mockGeminiJson(payload: any) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  } as any;
}

describe('VerifyAI Comprehensive Repair & Improvement Suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    geminiClient.resetState();
    process.env.GEMINI_API_KEY = originalEnv.GEMINI_API_KEY || 'test-gemini-key';
  });

  afterEach(() => {
    geminiClient.resetState();
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  // =========================================================================
  // PART 1: IMAGE VERIFICATION TESTS (15 Scenarios)
  // =========================================================================
  describe('Image Verification Scenarios (15 Tests)', () => {
    it('IMG-01: Genuine photograph returns Explain This Image + LIKELY_GENUINE_PHOTOGRAPH without fabricating claims', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'An outdoor street scene during daytime.',
          overview: {
            visualSummary: 'An outdoor street scene with pedestrians and trees.',
            sceneType: 'PHOTOGRAPH',
            objectsAndSubjects: ['pedestrians', 'trees', 'paved street'],
            context: 'Daytime outdoor photograph',
          },
          aiGeneration: {
            status: 'UNLIKELY_AI',
            assessment: 'LIKELY_GENUINE_PHOTOGRAPH',
            label: 'Likely Genuine Photograph',
            observations: 'Natural optical depth, consistent shadows, organic foliage.',
            conclusion: 'Visual characteristics resemble a genuine camera photograph.',
          },
          manipulation: {
            status: 'NO_VISIBLE_EDITS',
            assessment: 'ORDINARY_ADJUSTMENTS',
            label: 'No Deceptive Manipulation Observed',
            observations: 'Consistent exposure across frame.',
            conclusion: 'No compositing artifacts observed.',
          },
          extractedText: '',
          cleanedReadableText: '',
          detectedLanguage: 'None',
          importantHeadlines: [],
          detectedDates: [],
          isExtractionIncomplete: false,
          contentType: 'PHOTO_ONLY',
          hasFactualClaim: false,
          factualClaim: '',
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'street.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.overview.sceneType).toBe('PHOTOGRAPH');
      expect(res.imageModules.aiGeneration.assessment).toBe('LIKELY_GENUINE_PHOTOGRAPH');
      expect(res.imageModules.provenance.reverseSearchStatus).toBe('NOT_CONFIGURED');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 1, height: 1 });
      expect(res.imageModules.claimVerification.status).toBe('NO_CLAIM_DETECTED');
      expect(res.score).toBeUndefined();
      expect(res.confidence).toBeUndefined();
    });

    it('IMG-02: AI-generated image distinguishes visual observations from non-forensic conclusion', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Synthetic digital portrait with symmetrical reflections and distorted fingers.',
          overview: {
            visualSummary: 'Portrait of an unidentified person with synthetic lighting.',
            sceneType: 'DIGITAL_ART',
            objectsAndSubjects: ['portrait subject'],
            context: 'Generated portrait',
          },
          aiGeneration: {
            status: 'POSSIBLE_AI',
            assessment: 'LIKELY_AI_GENERATED',
            label: 'Likely AI-Generated',
            observations: 'Asymmetrical hand geometry and repetitive background texture.',
            conclusion: 'Visual anomalies strongly suggest AI synthesis, though visual check is not certified forensics.',
          },
          manipulation: {
            status: 'NO_VISIBLE_EDITS',
            assessment: 'NORMAL_DESIGN_EDITING',
            label: 'Normal Digital Rendering',
            observations: 'Uniform synthetic rendering across image.',
            conclusion: 'No post-capture compositing detected.',
          },
          extractedText: '',
          detectedLanguage: 'None',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'ai_portrait.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageModules.aiGeneration.assessment).toBe('LIKELY_AI_GENERATED');
      expect(res.imageModules.aiGeneration.limitations).toMatch(/not a validated forensic AI detector/i);
      expect(res.imageAuthenticity).toBe('POSSIBLE_AI');
    });

    it('IMG-03: Edited photograph flags manipulation separately from claim verification', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Photograph with mismatched lighting on an inserted object.',
          overview: {
            visualSummary: 'Outdoor plaza with an added foreground structure.',
            sceneType: 'PHOTOGRAPH',
            objectsAndSubjects: ['plaza', 'inserted object'],
            context: 'Edited visual',
          },
          aiGeneration: {
            status: 'UNLIKELY_AI',
            assessment: 'LIKELY_GENUINE_PHOTOGRAPH',
            label: 'Photographic Base',
            observations: 'Background matches optical photography.',
          },
          manipulation: {
            status: 'POSSIBLE_EDIT',
            assessment: 'POSSIBLE_MANIPULATION',
            label: 'Possible Compositing',
            observations: 'Hard cutout edge and shadow direction mismatch on foreground object.',
            conclusion: 'Possible digital compositing observed.',
          },
          extractedText: '',
          detectedLanguage: 'None',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'edited.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageModules.manipulation.assessment).toBe('POSSIBLE_MANIPULATION');
      expect(res.imageAuthenticity).toBe('EDITED');
    });

    it('IMG-04: Screenshot containing news headline extracts text, overview, and verifies headline', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'News graphic showing an ISRO mission announcement.',
          overview: {
            visualSummary: 'Digital news card quoting ISRO mission update.',
            sceneType: 'NEWS_IMAGE',
            objectsAndSubjects: ['news banner', 'headline text'],
            context: 'Social media news graphic',
          },
          aiGeneration: {
            status: 'INCONCLUSIVE',
            assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
            label: 'Digital News Graphic',
            observations: 'Clean vector typography and layout.',
          },
          manipulation: {
            status: 'NO_VISIBLE_EDITS',
            assessment: 'NORMAL_DESIGN_EDITING',
            label: 'Normal Design / Template',
            observations: 'Standard news overlay template.',
          },
          extractedText: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
          cleanedReadableText: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
          detectedLanguage: 'English',
          importantHeadlines: ['ISRO Chandrayaan-3 landed near the lunar south pole in August 2023'],
          detectedDates: ['August 2023'],
          isExtractionIncomplete: false,
          hasFactualClaim: true,
          factualClaim: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
          claims: [
            {
              text: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
              type: 'HEADLINE',
              isVerifiable: true,
              temporalContext: 'past',
            },
          ],
        })
      );

      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        claimStatus: 'CURRENTLY_SUPPORTED',
        explanation: 'ISRO confirmed Chandrayaan-3 landed near the lunar south pole on August 23, 2023.',
        claim: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
        originalClaim: 'ISRO Chandrayaan-3 landed near the lunar south pole in August 2023',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [{ name: 'ISRO', url: 'https://www.isro.gov.in/ch3', domain: 'isro.gov.in', contentInspected: true }],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [{ name: 'ISRO', url: 'https://www.isro.gov.in/ch3', domain: 'isro.gov.in', contentInspected: true }],
      });

      const res = await imageVerifier.verifyImage({ name: 'news_card.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.overview.sceneType).toBe('NEWS_IMAGE');
      expect(res.explainThisImage?.extractedText.detectedDates).toContain('August 2023');
      expect(res.verdict).toBe('TRUE');
      expect(res.imageModules.manipulation.assessment).toBe('NORMAL_DESIGN_EDITING');
    });

    it('IMG-05: Screenshot containing multiple claims verifies ALL claims individually', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Screenshot showing three separate news headlines.',
          overview: {
            visualSummary: 'News aggregator screenshot with 3 headlines.',
            sceneType: 'SCREENSHOT',
            objectsAndSubjects: ['three news headlines'],
            context: 'Mobile screenshot',
          },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Screenshot', observations: 'UI screenshot.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal UI Screenshot', observations: 'Clean UI.' },
          extractedText: '1. India won 2024 T20 World Cup. 2. RBI banned 500 rupee notes. 3. IPL 2027 mega auction date rumor.',
          detectedLanguage: 'English',
          hasFactualClaim: true,
          factualClaim: 'India won 2024 T20 World Cup',
          claims: [
            { text: 'India won 2024 T20 World Cup', type: 'HEADLINE', isVerifiable: true, temporalContext: 'past' },
            { text: 'RBI banned 500 rupee notes', type: 'HEADLINE', isVerifiable: true, temporalContext: 'current' },
            { text: 'IPL 2027 mega auction date rumor', type: 'RUMOUR', isVerifiable: true, temporalContext: 'future' },
          ],
        })
      );

      const spy = vi.spyOn(realtimeVerifier, 'verifyClaim');
      spy.mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        explanation: 'India won the 2024 ICC T20 World Cup.',
        claim: 'India won 2024 T20 World Cup',
        originalClaim: 'India won 2024 T20 World Cup',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [{ name: 'ICC', url: 'https://icc-cricket.com/t20' }],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [{ name: 'ICC', url: 'https://icc-cricket.com/t20' }],
      });
      spy.mockResolvedValueOnce({
        verdict: 'FALSE',
        verdictLabel: 'FALSE / CONTRADICTED',
        explanation: 'RBI confirmed 500 rupee notes remain legal tender.',
        claim: 'RBI banned 500 rupee notes',
        originalClaim: 'RBI banned 500 rupee notes',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [{ name: 'PIB Fact Check', url: 'https://pib.gov.in/500' }],
        contextualEvidence: [],
        sources: [{ name: 'PIB Fact Check', url: 'https://pib.gov.in/500' }],
      });
      spy.mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'No official IPL 2027 schedule confirmed.',
        claim: 'IPL 2027 mega auction date rumor',
        originalClaim: 'IPL 2027 mega auction date rumor',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });

      const res = await imageVerifier.verifyImage({ name: 'multi.png', dataUrl: VALID_1X1_PNG });
      expect(spy).toHaveBeenCalledTimes(3);
      expect(res.explainThisImage?.claimsDetected).toHaveLength(3);
      expect(res.explainThisImage?.claimsDetected[0].verdict).toBe('TRUE');
      expect(res.explainThisImage?.claimsDetected[1].verdict).toBe('FALSE');
      expect(res.explainThisImage?.claimsDetected[2].verdict).toBe('UNVERIFIED');
      expect(res.verdict).toBe('PARTLY_TRUE');
    });

    it('IMG-06: Image containing Telugu text preserves original Telugu script and cleaned text', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Telugu news ticker screenshot.',
          overview: { visualSummary: 'Telugu news banner', sceneType: 'NEWS_IMAGE', objectsAndSubjects: ['Telugu text'], context: 'News broadcast' },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'News Graphic', observations: 'Standard broadcast font.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Template', observations: 'Clean graphic.' },
          extractedText: 'కెఎల్ రాహుల్ ఢిల్లీ క్యాపిటల్స్ కెప్టెన్',
          cleanedReadableText: 'కెఎల్ రాహుల్ ఢిల్లీ క్యాపిటల్స్ కెప్టెన్',
          detectedLanguage: 'Telugu',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'telugu.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.extractedText.detectedLanguage).toBe('Telugu');
      expect(res.explainThisImage?.extractedText.originalText).toContain('కెఎల్ రాహుల్');
    });

    it('IMG-07: Image containing Tamil text preserves Tamil script', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Tamil social media post.',
          overview: { visualSummary: 'Tamil text card', sceneType: 'POSTER', objectsAndSubjects: ['Tamil text'], context: 'Social post' },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Poster', observations: 'Vector text.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Design', observations: 'No edits.' },
          extractedText: 'கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் கேப்டன்',
          cleanedReadableText: 'கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் கேப்டன்',
          detectedLanguage: 'Tamil',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'tamil.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.extractedText.detectedLanguage).toBe('Tamil');
      expect(res.explainThisImage?.extractedText.originalText).toContain('ராகுல்');
    });

    it('IMG-08: Image containing Hindi text preserves Hindi script', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Hindi news graphic.',
          overview: { visualSummary: 'Hindi text banner', sceneType: 'NEWS_IMAGE', objectsAndSubjects: ['Hindi text'], context: 'News' },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Graphic', observations: 'Clean graphic.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Design', observations: 'No edits.' },
          extractedText: 'दिल्ली में भारी बारिश की चेतावनी',
          cleanedReadableText: 'दिल्ली में भारी बारिश की चेतावनी',
          detectedLanguage: 'Hindi',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'hindi.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.extractedText.detectedLanguage).toBe('Hindi');
      expect(res.explainThisImage?.extractedText.originalText).toContain('दिल्ली');
    });

    it('IMG-09: Romanized Telugu screenshot is detected and verified accurately', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'WhatsApp forward screenshot in Romanized Telugu.',
          overview: { visualSummary: 'Text post reading "KL Rahul DC captain ayyadu"', sceneType: 'SCREENSHOT', objectsAndSubjects: ['chat bubble'], context: 'Messaging screenshot' },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Screenshot', observations: 'UI screenshot.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Screenshot', observations: 'Standard chat UI.' },
          extractedText: 'KL Rahul DC captain ayyadu',
          cleanedReadableText: 'KL Rahul DC captain ayyadu',
          detectedLanguage: 'Romanized Telugu',
          hasFactualClaim: true,
          factualClaim: 'KL Rahul DC captain ayyadu',
          claims: [{ text: 'KL Rahul DC captain ayyadu', type: 'FACTUAL_CLAIM', isVerifiable: true, temporalContext: 'current' }],
        })
      );

      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        detectedLanguage: 'Mixed (Romanized Telugu + English)',
        explanation: 'Could not confirm current captaincy without official team release.',
        claim: 'KL Rahul DC captain ayyadu',
        originalClaim: 'KL Rahul DC captain ayyadu',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });

      const res = await imageVerifier.verifyImage({ name: 'whatsapp.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.extractedText.detectedLanguage).toBe('Romanized Telugu');
      expect(res.explainThisImage?.claimsDetected[0].text).toBe('KL Rahul DC captain ayyadu');
    });

    it('IMG-10: Image without readable text reports noClaimExplanation instead of manufacturing a claim', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'A mountain landscape at sunrise.',
          overview: { visualSummary: 'Mountain peaks under orange sky.', sceneType: 'PHOTOGRAPH', objectsAndSubjects: ['mountains', 'clouds'], context: 'Nature photo' },
          aiGeneration: { status: 'UNLIKELY_AI', assessment: 'LIKELY_GENUINE_PHOTOGRAPH', label: 'Nature Photo', observations: 'Organic textures.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'ORDINARY_ADJUSTMENTS', label: 'No edits', observations: 'Consistent lighting.' },
          extractedText: '',
          detectedLanguage: 'None',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'mountain.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.claimsDetected).toHaveLength(0);
      expect(res.explainThisImage?.noClaimExplanation).toMatch(/does not contain a verifiable factual claim/i);
      expect(res.verdict).toBe('UNVERIFIED');
    });

    it('IMG-11: Corrupted image (mismatched magic bytes or truncated) is rejected cleanly', async () => {
      const fakePng = 'data:image/png;base64,' + Buffer.from('THIS_IS_NOT_A_REAL_PNG_HEADER_BYTES_1234567890').toString('base64');
      await expect(imageVerifier.verifyImage({ name: 'corrupt.png', dataUrl: fakePng })).rejects.toThrow(/Corrupted image payload/i);
    });

    it('IMG-12: Unsupported image format is rejected cleanly', async () => {
      const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
      await expect(imageVerifier.verifyImage({ name: 'vector.svg', dataUrl: svg })).rejects.toThrow(/Unsupported image format/i);
    });

    it('IMG-13: Oversized image (>10MB) is rejected cleanly', async () => {
      const huge = 'data:image/png;base64,' + 'A'.repeat(14 * 1024 * 1024 + 10);
      await expect(imageVerifier.verifyImage({ name: 'huge.png', dataUrl: huge })).rejects.toThrow(/too large/i);
    });

    it('IMG-14: Gemini quota exhausted sets partialFailure=true, QUOTA_EXHAUSTED, and preserves provenance audit', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => 'RESOURCE_EXHAUSTED: FreeTier quota exceeded',
      } as any);

      const res = await imageVerifier.verifyImage({ name: 'quota.png', dataUrl: VALID_1X1_PNG });
      expect(res.aiAnalysisStatus).toBe('QUOTA_EXHAUSTED');
      expect(res.partialFailure).toBe(true);
      expect(res.imageModules.aiGeneration.available).toBe(false);
      expect(res.imageModules.provenance.format).toBe('PNG');
      expect(res.verdict).toBe('UNVERIFIED');
    });

    it('IMG-15: Insufficient evidence for extracted image claim returns UNVERIFIED without hardcoded score', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'Graphic claiming unverified local rumor.',
          overview: { visualSummary: 'Text poster', sceneType: 'POSTER', objectsAndSubjects: ['text'], context: 'Poster' },
          aiGeneration: { status: 'INCONCLUSIVE', assessment: 'INCONCLUSIVE', label: 'Inconclusive', observations: 'Low res.' },
          manipulation: { status: 'INCONCLUSIVE', assessment: 'INCONCLUSIVE', label: 'Inconclusive', observations: 'Compressed.' },
          extractedText: 'Secret underground city opened yesterday',
          detectedLanguage: 'English',
          hasFactualClaim: true,
          factualClaim: 'Secret underground city opened yesterday',
          claims: [{ text: 'Secret underground city opened yesterday', type: 'FACTUAL_CLAIM', isVerifiable: true }],
        })
      );

      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'No credible sources corroborate this assertion.',
        claim: 'Secret underground city opened yesterday',
        originalClaim: 'Secret underground city opened yesterday',
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });

      const res = await imageVerifier.verifyImage({ name: 'unverified.png', dataUrl: VALID_1X1_PNG });
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.score).toBeUndefined();
      expect(res.confidence).toBeUndefined();
    });
  });

  // =========================================================================
  // PART 2: TEXT VERIFICATION TESTS (13 Scenarios)
  // =========================================================================
  describe('Text Verification Scenarios (13 Tests)', () => {
    it('TXT-01: Clearly supported claim returns TRUE with supporting evidence and no arbitrary score', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        if (String(url).includes('generativelanguage')) {
          return mockGeminiJson({
            verdict: 'TRUE',
            verdictLabel: 'TRUE / SUPPORTED',
            claimStatus: 'CURRENTLY_SUPPORTED',
            detectedLanguage: 'English',
            statementType: 'HISTORICAL_CLAIM',
            temporalClassification: 'HISTORICAL_EVENT',
            confirmationLevel: 'OFFICIALLY_CONFIRMED',
            supportingIndices: [1],
            contradictingIndices: [],
            contextualIndices: [],
            explanation: 'ISRO successfully landed Chandrayaan-3 near the lunar south pole on August 23, 2023.',
          });
        }
        return {
          ok: true,
          text: async () =>
            '<rss><channel><item><title>ISRO Chandrayaan-3 lands on Moon</title><link>https://isro.gov.in/ch3</link><description>ISRO confirmed Chandrayaan-3 soft landing on August 23, 2023.</description></item></channel></rss>',
        } as any;
      });

      const res = await realtimeVerifier.verifyClaim('ISRO landed Chandrayaan-3 on the Moon in 2023');
      expect(res.verdict).toBe('TRUE');
      expect(res.supportingEvidence.length).toBeGreaterThan(0);
      expect(res.score).toBeUndefined();
    });

    it('TXT-02: Clearly contradicted claim returns FALSE with contradicting evidence', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        if (String(url).includes('generativelanguage')) {
          return mockGeminiJson({
            verdict: 'FALSE',
            verdictLabel: 'FALSE / CONTRADICTED',
            claimStatus: 'FALSE_CONTRADICTED',
            supportingIndices: [],
            contradictingIndices: [1],
            explanation: 'PIB Fact Check and RBI confirmed 500 rupee notes have not been banned.',
          });
        }
        return {
          ok: true,
          text: async () =>
            '<rss><channel><item><title>PIB Fact Check: 500 rupee notes ban claim is fake</title><link>https://pib.gov.in/fc</link><description>RBI confirmed 500 rupee notes remain legal tender.</description></item></channel></rss>',
        } as any;
      });

      const res = await realtimeVerifier.verifyClaim('RBI banned all 500 rupee notes today');
      expect(res.verdict).toBe('FALSE');
      expect(res.contradictingEvidence.length).toBeGreaterThan(0);
    });

    it('TXT-03: Partially true claim returns PARTLY_TRUE', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        if (String(url).includes('generativelanguage')) {
          return mockGeminiJson({
            verdict: 'PARTLY_TRUE',
            verdictLabel: 'PARTLY TRUE',
            claimStatus: 'PARTLY_TRUE',
            supportingIndices: [1],
            contradictingIndices: [2],
            explanation: 'The film broke opening records, though independent trackers dispute the 100-crore figure.',
          });
        }
        return {
          ok: true,
          text: async () =>
            '<rss><channel><item><title>Film sets opening record</title><link>https://example.com/1</link><description>Producers report strong opening.</description></item><item><title>Trade trackers estimate 75 crore</title><link>https://example.com/2</link><description>Trade trackers cite 75 crore rather than 100 crore.</description></item></channel></rss>',
        } as any;
      });

      const res = await realtimeVerifier.verifyClaim('Film X made 100 crore and broke opening records');
      expect(res.verdict).toBe('PARTLY_TRUE');
    });

    it('TXT-04: Misleading claim returns MISLEADING / OUT OF CONTEXT', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        if (String(url).includes('generativelanguage')) {
          return mockGeminiJson({
            verdict: 'MISLEADING',
            verdictLabel: 'MISLEADING / OUT OF CONTEXT',
            claimStatus: 'MISLEADING_WRONG_CONTEXT',
            temporalClassification: 'HISTORICAL_EVENT',
            timeline: { eventDate: '2020', publicationDate: '2020', temporalStatus: 'past' },
            explanation: 'This video is from 2020 and is being recirculated out of context as breaking news.',
          });
        }
        return {
          ok: true,
          text: async () =>
            '<rss><channel><item><title>Old 2020 video shared as breaking news</title><link>https://altnews.in/old-2020</link><description>Fact check: video dates back to 2020.</description></item></channel></rss>',
        } as any;
      });

      const res = await realtimeVerifier.verifyClaim('Breaking flood video happening right now in city');
      expect(res.verdict).toBe('MISLEADING');
      expect(res.temporalClassification).toBe('HISTORICAL_EVENT');
    });

    it('TXT-05: Historical claim classifies as HISTORICAL_EVENT', () => {
      const cls = classifyStatementAndTemporal('India won the Cricket World Cup in 2011');
      expect(cls.temporalClassification).toBe('HISTORICAL_EVENT');
      expect(cls.temporalStatus).toBe('past');
    });

    it('TXT-06: Future scheduled event distinguishes FUTURE_SCHEDULED', () => {
      const cls = classifyStatementAndTemporal('India and Bangladesh will co-host the 2031 Cricket World Cup officially scheduled by ICC');
      expect(cls.temporalClassification).toBe('FUTURE_SCHEDULED');
      expect(cls.temporalStatus).toBe('future');
    });

    it('TXT-07: Future prediction ("KL Rahul will become Delhi Capitals captain in IPL 2027") is never reported as already true', async () => {
      const res = analyzeRetrievedLiveEvidence('KL Rahul will become Delhi Capitals captain in IPL 2027', [
        {
          name: 'KL Rahul joins Delhi Capitals for IPL 2025',
          url: 'https://espncricinfo.com/kl-rahul-dc',
          snippet: 'KL Rahul was bought by Delhi Capitals in IPL auction.',
          evidenceText: 'KL Rahul joined Delhi Capitals for IPL 2025.',
          reliability: 95,
        },
      ]);
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.temporalClassification).toBe('PREDICTION_SPECULATION');
      expect(res.confirmationLevel).toBe('PREDICTION_SPECULATION');
    });

    it('TXT-08: Rumour is classified as RUMOUR and remains UNVERIFIED without official confirmation', () => {
      const cls = classifyStatementAndTemporal('Unconfirmed rumour says star player is retiring tomorrow');
      expect(cls.temporalClassification).toBe('RUMOUR');
      expect(cls.statementType).toBe('RUMOUR');
    });

    it('TXT-09: Romanized Telugu claim ("KL Rahul DC captain ayyadu") is detected as Romanized Telugu, not English', () => {
      const lang = detectInputLanguage('KL Rahul DC captain ayyadu');
      expect(lang.isRomanizedTelugu).toBe(true);
      expect(lang.primaryLanguage).toContain('Romanized Telugu');
    });

    it('TXT-10: Mixed-language claim is detected and processed properly', () => {
      const lang = detectInputLanguage('Hyderabad lo heavy rains valla repu schools holiday iccharu');
      expect(lang.isRomanizedTelugu).toBe(true);
      expect(lang.isMixed).toBe(true);
    });

    it('TXT-11: Tamil claim is detected as Tamil and Unicode terms are preserved in relevance scoring', async () => {
      const lang = detectInputLanguage('கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் கேப்டன்');
      expect(lang.primaryLanguage).toBe('Tamil');
      expect(lang.rssEdition).toBe('ta');

      const sources: VerifiedSource[] = [
        {
          name: 'BBC Tamil Sports',
          url: 'https://bbc.com/tamil/sports',
          snippet: 'கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் அணிக்காக விளையாடுகிறார்.',
          evidenceText: 'கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் கேப்டன் குறித்த அதிகாரப்பூர்వ அறிவிப்பு.',
          reliability: 95,
        },
      ];
      const evalRes = analyzeRetrievedLiveEvidence('கேஎல் ராகுல் டெல்லி கேபிடல்ஸ் கேப்டன்', sources);
      expect(evalRes.detectedLanguage).toBe('Tamil');
    });

    it('TXT-12: Insufficient evidence returns UNVERIFIED / INSUFFICIENT EVIDENCE with limitations', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        text: async () => '',
        json: async () => ({}),
      } as any);

      const res = await realtimeVerifier.verifyClaim('Unverified obscure village claim 99881');
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.score).toBeUndefined();
      expect(res.evidenceLimitations?.length).toBeGreaterThan(0);
    });

    it('TXT-13: Unrelated search results sharing a year or keyword are filtered out', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        if (String(url).includes('wikipedia')) {
          return {
            ok: true,
            json: async () => ({
              query: {
                search: [
                  { title: '2027 Cricket World Cup', snippet: 'Hosted in 2027 in Africa.' },
                ],
              },
            }),
          } as any;
        }
        return { ok: true, text: async () => '' } as any;
      });

      const res = await realtimeVerifier.verifyClaim('Saveetha university waived all tuition fees for 2027');
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.sources.some((s) => s.name.includes('Cricket'))).toBe(false);
    });
  });

  // =========================================================================
  // PART 3: SECURITY & PRIVACY TESTS
  // =========================================================================
  describe('Security, Auth Token & Privacy Controls', () => {
    it('SEC-AUTH-01: password hashing uses scrypt and verifies safely without plaintext', () => {
      const hash = hashPassword('MyStrongPass#99');
      expect(hash.startsWith('scrypt:')).toBe(true);
      expect(hash).not.toContain('MyStrongPass#99');
      expect(verifyPassword('MyStrongPass#99', hash)).toBe(true);
      expect(verifyPassword('WrongPass', hash)).toBe(false);
    });

    it('SEC-AUTH-02: signed auth tokens reject tampering and verify authentic users', () => {
      const token = signAuthToken({ id: 'u1', email: 'alice@example.com', userId: 'alice' });
      const verified = verifyAuthToken(token);
      expect(verified?.email).toBe('alice@example.com');

      const tampered = token.slice(0, -4) + 'XXXX';
      expect(verifyAuthToken(tampered)).toBeNull();
    });

    it('SEC-AUTH-03: requireAuth rejects unauthenticated requests with 401', () => {
      const req: any = { headers: {} };
      let statusCode = 0;
      let body: any = null;
      const res: any = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(payload: any) {
          body = payload;
        },
      };
      const next = vi.fn();

      requireAuth(req, res, next);
      expect(statusCode).toBe(401);
      expect(body.success).toBe(false);
      expect(next).not.toHaveBeenCalled();
    });

    it('SEC-AUTH-04: sanitizeUser strips password and passwordHash', () => {
      const safe = sanitizeUser({ id: '1', email: 'a@b.com', password: 'secret', passwordHash: 'scrypt:1:2' });
      expect(safe).toEqual({ id: '1', email: 'a@b.com' });
    });

    it('SEC-PRIV-05: firestoreDB strips raw data:image base64 URLs on persistence', async () => {
      const saved = await firestoreDB.addScanAsync({
        id: 'scan_privacy_test_1',
        userEmail: 'privacy@example.com',
        type: 'IMAGE',
        timestamp: new Date().toISOString(),
        formattedDate: 'Today, 11:00 PM',
        verdict: 'UNVERIFIED',
        preview: 'test.png',
        imageUrl: VALID_1X1_PNG,
        explanation: 'Test',
        signals: [],
      });

      expect(saved.imageUrl).toBeUndefined();
      expect(saved.imagePreviewUnavailable).toBe(true);
      firestoreDB.deleteScan('scan_privacy_test_1', 'privacy@example.com');
    });
  });

  // =========================================================================
  // PART 4: FRONTEND COMPONENT & FLOW TESTS
  // =========================================================================
  describe('Frontend Rendering, Result Page, History & Copy Report', () => {
    const sampleImageResult: VerificationResult = {
      id: 'scan_ui_img_1',
      userEmail: 'tester@example.com',
      type: 'IMAGE',
      timestamp: new Date().toISOString(),
      formattedDate: 'Today, 10:00 PM',
      verdict: 'PARTLY_TRUE',
      verdictLabel: 'PARTLY TRUE',
      imageAuthenticity: 'NOT_VERIFIED',
      imageAuthenticityLabel: 'IMAGE AUTHENTICITY: NOT VERIFIED',
      imageDescription: 'Screenshot of two news headlines',
      preview: 'news_screenshot.png',
      imageUrl: VALID_1X1_PNG,
      explanation: 'One headline is supported while the second is contradicted.',
      aiAnalysisStatus: 'SUCCESS',
      evidenceLimitations: ['Reverse-image search is NOT CONFIGURED.'],
      signals: [{ name: 'OCR Check', status: 'passed', detail: 'Extracted 2 claims.' }],
      supportingEvidence: [{ name: 'BBC News', url: 'https://bbc.com/story', domain: 'bbc.com', contentInspected: true }],
      contradictingEvidence: [{ name: 'PIB Fact Check', url: 'https://pib.gov.in/fake', domain: 'pib.gov.in', contentInspected: true }],
      sources: [
        { name: 'BBC News', url: 'https://bbc.com/story', domain: 'bbc.com', contentInspected: true },
        { name: 'PIB Fact Check', url: 'https://pib.gov.in/fake', domain: 'pib.gov.in', contentInspected: true },
      ],
      explainThisImage: {
        overview: {
          visualSummary: 'Mobile screenshot displaying two breaking news cards.',
          sceneType: 'SCREENSHOT',
          objectsAndSubjects: ['headline banners'],
          context: 'News app screenshot',
        },
        extractedText: {
          originalText: 'Headline A. Headline B.',
          cleanedReadableText: 'Headline A. Headline B.',
          detectedLanguage: 'English',
          importantHeadlines: ['Headline A', 'Headline B'],
          detectedDates: ['2025'],
          isIncomplete: false,
        },
        claimsDetected: [
          {
            id: 'c1',
            text: 'Headline A',
            type: 'HEADLINE',
            isVerifiable: true,
            verdict: 'TRUE',
            verdictLabel: 'TRUE / SUPPORTED',
            explanation: 'Confirmed by BBC.',
          },
          {
            id: 'c2',
            text: 'Headline B',
            type: 'HEADLINE',
            isVerifiable: true,
            verdict: 'FALSE',
            verdictLabel: 'FALSE / CONTRADICTED',
            explanation: 'Debunked by PIB.',
          },
        ],
      },
      imageModules: {
        imageDescription: 'Mobile screenshot displaying two breaking news cards.',
        aiGeneration: {
          status: 'INCONCLUSIVE',
          assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
          label: 'Digital Screenshot',
          observations: 'UI typography.',
          conclusion: 'Screen capture.',
          limitations: 'Not a certified detector.',
          available: true,
        },
        manipulation: {
          status: 'NO_VISIBLE_EDITS',
          assessment: 'NORMAL_DESIGN_EDITING',
          label: 'Normal UI Layout',
          observations: 'Standard UI.',
          conclusion: 'No deceptive compositing.',
          limitations: 'Visual only.',
          available: true,
        },
        provenance: {
          dimensions: { width: 1080, height: 1920 },
          format: 'PNG',
          fileSizeKB: 120,
          metadataFound: false,
          reverseSearchStatus: 'NOT_CONFIGURED',
          reverseSearchLabel: 'NOT CONFIGURED',
          summary: 'No EXIF metadata; reverse search NOT CONFIGURED.',
        },
        claimVerification: {
          extractedText: 'Headline A. Headline B.',
          detectedLanguage: 'English',
          status: 'PARTLY_TRUE',
          label: 'Partly True',
          evidenceSummary: 'Mixed claim verdicts.',
          sources: [],
        },
      },
    };

    it('FE-01: ResultPage renders all 11 sections in order, preview, OCR, multiple claims, and separate authenticity badge', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: [{ pathname: '/result', state: { result: sampleImageResult } }] },
          React.createElement(
            AuthProvider,
            null,
            React.createElement(
              HistoryProvider,
              null,
              React.createElement(
                ToastProvider,
                null,
                React.createElement(
                  Routes,
                  null,
                  React.createElement(Route, { path: '/result', element: React.createElement(ResultPage) })
                )
              )
            )
          )
        )
      );

      expect(html).toContain('1. Uploaded Image Preview');
      expect(html).toContain('2. Explain This Image');
      expect(html).toContain('3. Extracted Text (OCR)');
      expect(html).toContain('4. Claims Detected');
      expect(html).toContain('5. Image Authenticity Assessment');
      expect(html).toContain('6. AI-Generated Image Assessment');
      expect(html).toContain('7. Manipulation Assessment');
      expect(html).toContain('8. Source and Provenance');
      expect(html).toContain('9. Claim-by-Claim Verification');
      expect(html).toContain('10. Supporting and Contradicting Evidence');
      expect(html).toContain('11. Sources and Limitations');
      expect(html).toContain('Headline A');
      expect(html).toContain('Headline B');
      expect(html).toContain('IMAGE AUTHENTICITY: NOT VERIFIED');
      expect(html).toContain('CLAIM VERDICT: PARTLY TRUE');
      expect(html).not.toContain('Claim Verified');
    });

    it('FE-02: ResultPage renders failed Gemini quota state cleanly without crashing', () => {
      const failedResult: VerificationResult = {
        ...sampleImageResult,
        id: 'scan_ui_failed',
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        aiAnalysisStatus: 'QUOTA_EXHAUSTED',
        partialFailure: true,
        aiNotice: 'Gemini Vision AI daily free-tier quota is currently exhausted.',
        sources: [],
        supportingEvidence: [],
        contradictingEvidence: [],
      };

      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: [{ pathname: '/result', state: { result: failedResult } }] },
          React.createElement(
            AuthProvider,
            null,
            React.createElement(
              HistoryProvider,
              null,
              React.createElement(
                ToastProvider,
                null,
                React.createElement(
                  Routes,
                  null,
                  React.createElement(Route, { path: '/result', element: React.createElement(ResultPage) })
                )
              )
            )
          )
        )
      );

      expect(html).toContain('QUOTA EXHAUSTED');
      expect(html).toContain('No supporting evidence retrieved');
    });

    it('FE-03: ImageScanPage, TextScanPage, HistoryPage, and ScoreBadge render cleanly without fabricated scores', () => {
      const imgPageHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AuthProvider,
            null,
            React.createElement(
              HistoryProvider,
              null,
              React.createElement(ToastProvider, null, React.createElement(ImageScanPage))
            )
          )
        )
      );
      expect(imgPageHtml).toContain('Choose File or Drag &amp; Drop Image Here');

      const txtPageHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AuthProvider,
            null,
            React.createElement(
              HistoryProvider,
              null,
              React.createElement(ToastProvider, null, React.createElement(TextScanPage))
            )
          )
        )
      );
      expect(txtPageHtml).toContain('Run Fact-Check Scan');

      const histHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AuthProvider,
            null,
            React.createElement(
              HistoryProvider,
              null,
              React.createElement(ToastProvider, null, React.createElement(HistoryPage))
            )
          )
        )
      );
      expect(histHtml).toContain('Verification History');

      const badgeHtml = renderToStaticMarkup(
        React.createElement(ScoreBadge, { verdict: 'UNVERIFIED', size: 'sm' })
      );
      expect(badgeHtml).toContain('UNVERIFIED');
      expect(badgeHtml).not.toContain('/100');
    });

    it('FE-04: Result refresh cache stores and retrieves scan records by ID safely', () => {
      const store: Record<string, string> = {};
      vi.stubGlobal('sessionStorage', {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      });

      cacheResultForRefresh(sampleImageResult);
      const restored = getCachedResultForRefresh('scan_ui_img_1');
      expect(restored?.id).toBe('scan_ui_img_1');
      expect(restored?.explainThisImage?.claimsDetected).toHaveLength(2);
    });
  });

  // =========================================================================
  // PART 5: TARGETED IMAGE VISION FALLBACK & OPERATION SEPARATION TESTS
  // =========================================================================
  describe('Targeted Vision Fallback, Timeout & Operation Separation', () => {
    // Minimal valid JPEG with SOF0 dimensions (16x12) > 32 bytes
    const MINIMAL_JPEG_BYTES = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
      0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x0c, 0x00, 0x10, 0x01, 0x01, 0x11,
      0x00, 0xff, 0xd9,
    ]);
    const VALID_JPEG_DATAURL = `data:image/jpeg;base64,${MINIMAL_JPEG_BYTES.toString('base64')}`;

    it('VIS-FIX-01: Vision request falls back to next model on AbortError timeout instead of breaking loop', async () => {
      const modelsTried: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        const u = String(url);
        const match = u.match(/models\/([^:]+):/);
        if (match) modelsTried.push(match[1]);

        if (u.includes('gemini-2.5-flash:')) {
          const abortErr = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
          throw abortErr;
        }
        return mockGeminiJson({
          verdict: 'ok',
        });
      });

      const res = await geminiClient.generateContent('Describe image', {
        isVision: true,
        responseMimeType: 'application/json',
        timeoutMs: 25000,
      });

      expect(res.success).toBe(true);
      expect(modelsTried.length).toBeGreaterThanOrEqual(2);
      expect(res.modelUsed).toBe('gemini-2.5-flash-lite');
    });

    it('VIS-FIX-02: Timeout error message accurately reflects configured timeout duration', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      });

      const res = await geminiClient.generateContent('Check timeout text', {
        isVision: true,
        timeoutMs: 25000,
      });

      expect(res.success).toBe(false);
      expect(res.failureReason).toBe('TIMEOUT');
      expect(res.errorMessage).toContain('25 seconds');
    });

    it('VIS-FIX-03: Supports JPEG image format and parses SOF0 dimensions from binary buffer', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        mockGeminiJson({
          imageDescription: 'A JPEG photograph.',
          overview: { visualSummary: 'JPEG scene', sceneType: 'PHOTOGRAPH', objectsAndSubjects: ['scene'], context: 'Photo' },
          aiGeneration: { status: 'UNLIKELY_AI', assessment: 'LIKELY_GENUINE_PHOTOGRAPH', label: 'Genuine Photo', observations: 'Coherent.' },
          manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'ORDINARY_ADJUSTMENTS', label: 'No edits', observations: 'Coherent.' },
          extractedText: '',
          detectedLanguage: 'None',
          hasFactualClaim: false,
          claims: [],
        })
      );

      const res = await imageVerifier.verifyImage({ name: 'photo.jpg', dataUrl: VALID_JPEG_DATAURL });
      expect(res.imageModules.provenance.format).toBe('JPEG');
      expect(res.imageModules.provenance.dimensions).toEqual({ width: 16, height: 12 });
    });

    it('VIS-FIX-04: Primary Vision failure recovers OCR & claim verification via focused OCR call even when visual assessment fails', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
        const u = String(url);
        const bodyStr = typeof init?.body === 'string' ? init.body : '';

        if (u.includes('generativelanguage')) {
          // Primary monolithic Vision prompt fails with timeout
          if (bodyStr.includes('forensic vision, image explanation, and multilingual claim extraction engine')) {
            throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
          }
          // Focused OCR call succeeds
          if (bodyStr.includes('Extract ALL visible text and factual claims')) {
            return mockGeminiJson({
              extractedText: 'ISRO launched Chandrayaan-3 in 2023',
              cleanedReadableText: 'ISRO launched Chandrayaan-3 in 2023',
              detectedLanguage: 'English',
              importantHeadlines: ['ISRO launched Chandrayaan-3 in 2023'],
              detectedDates: ['2023'],
              isExtractionIncomplete: false,
              hasFactualClaim: true,
              factualClaim: 'ISRO launched Chandrayaan-3 in 2023',
              claims: [{ text: 'ISRO launched Chandrayaan-3 in 2023', type: 'HEADLINE', isVerifiable: true }],
            });
          }
          // Focused Visual/Authenticity call fails
          if (bodyStr.includes('Describe what is visible in this image objectively')) {
            throw new Error('Socket closed');
          }
        }
        return { ok: true, text: async () => '' } as any;
      });

      const verifySpy = vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        claimStatus: 'CURRENTLY_SUPPORTED',
        explanation: 'ISRO launched Chandrayaan-3 on July 14, 2023.',
        claim: 'ISRO launched Chandrayaan-3 in 2023',
        originalClaim: 'ISRO launched Chandrayaan-3 in 2023',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [{ name: 'ISRO', url: 'https://www.isro.gov.in/ch3', domain: 'isro.gov.in', contentInspected: true }],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [{ name: 'ISRO', url: 'https://www.isro.gov.in/ch3', domain: 'isro.gov.in', contentInspected: true }],
      });

      const res = await imageVerifier.verifyImage({ name: 'isro_banner.png', dataUrl: VALID_1X1_PNG });

      expect(verifySpy).toHaveBeenCalledWith('ISRO launched Chandrayaan-3 in 2023');
      expect(res.verdict).toBe('TRUE');
      expect(res.partialFailure).toBe(true);
      expect(res.imageModules.claimVerification.extractedText).toContain('Chandrayaan-3');
      expect(res.imageModules.aiGeneration.available).toBe(false);
      expect(res.imageModules.manipulation.available).toBe(false);
      expect(res.sources[0].url).toBe('https://www.isro.gov.in/ch3');
    });

    it('VIS-FIX-05: When OCR fails while visual description succeeds, description is preserved and OCR reports unavailable without inventing text', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
        const u = String(url);
        const bodyStr = typeof init?.body === 'string' ? init.body : '';

        if (u.includes('generativelanguage')) {
          if (bodyStr.includes('forensic vision, image explanation, and multilingual claim extraction engine')) {
            throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
          }
          if (bodyStr.includes('Extract ALL visible text and factual claims')) {
            throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
          }
          if (bodyStr.includes('Describe what is visible in this image objectively')) {
            return mockGeminiJson({
              imageDescription: 'An outdoor crowd near a stage.',
              overview: { visualSummary: 'Crowd near stage', sceneType: 'PHOTOGRAPH', objectsAndSubjects: ['crowd', 'stage'], context: 'Event photo' },
              aiGeneration: { status: 'UNLIKELY_AI', assessment: 'LIKELY_GENUINE_PHOTOGRAPH', label: 'Genuine Photo', observations: 'Natural lighting.' },
              manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'ORDINARY_ADJUSTMENTS', label: 'No edits', observations: 'Coherent.' },
            });
          }
        }
        return { ok: true, text: async () => '' } as any;
      });

      const res = await imageVerifier.verifyImage({ name: 'crowd.png', dataUrl: VALID_1X1_PNG });

      expect(res.partialFailure).toBe(true);
      expect(res.imageDescription).toContain('outdoor crowd');
      expect(res.imageModules.aiGeneration.available).toBe(true);
      expect(res.explainThisImage?.extractedText.originalText).toBe('');
      expect(res.explainThisImage?.extractedText.extractionNote).toMatch(/unavailable|timed out/i);
      expect(res.verdict).toBe('UNVERIFIED');
    });
  });
});
