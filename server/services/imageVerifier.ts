import 'dotenv/config';
import { firestoreDB } from '../firebaseConfig.js';
import { realtimeVerifier } from './realtimeVerifier.js';
import { geminiClient } from './geminiClient.js';
import {
  evaluateImageTemporalContext,
  isDecorativeOrUiChrome,
  isIncompleteFragment,
  isStandaloneDateOrTime,
  prepareImageClaimsForVerification,
  runWithImageClaimContext,
  type ImageClaimContext,
  type ImageClaimVerificationResult,
} from './imageClaimVerifier.js';
import type {
  AIGenerationAssessmentResult,
  AiAnalysisStatus,
  ClaimClassificationStatus,
  DetectedClaimVerification,
  ExplainThisImage,
  ForensicSignal,
  ImageAuthenticityVerdict,
  ImageContextStatus,
  ManipulationAssessmentResult,
  TemporalClassification,
  VerifiedSource,
  VerificationVerdict,
} from '../../src/types/index.js';

export interface ImageVerifyInput {
  name: string;
  dataUrl: string;
  email?: string;
  width?: number;
  height?: number;
  userLanguage?: string;
}

export interface ExtractedClaimItem {
  text: string;
  type:
  | 'HEADLINE'
  | 'OPINION'
  | 'PREDICTION'
  | 'RUMOUR'
  | 'ANNOUNCEMENT'
  | 'MEME_JOKE'
  | 'PERSONAL_POST'
  | 'ADVERTISEMENT'
  | 'FACTUAL_CLAIM';
  isVerifiable: boolean;
  temporalContext?: 'past' | 'current' | 'future' | 'unknown';
  temporalClassification?: TemporalClassification;
  verdict?: VerificationVerdict;
  statusLabel?: string;
}

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB raw image

function extractDimensionsFromBuffer(buffer: Buffer, mimeType: string): { width: number; height: number } | undefined {
  try {
    // PNG IHDR (bytes 16..23)
    if (mimeType === 'image/png' && buffer.length >= 24 && buffer.subarray(12, 16).toString('ascii') === 'IHDR') {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }

    // GIF Header (bytes 6..9 little-endian)
    if (mimeType === 'image/gif' && buffer.length >= 10) {
      const width = buffer.readUInt16LE(6);
      const height = buffer.readUInt16LE(8);
      if (width > 0 && height > 0) return { width, height };
    }

    // WEBP VP8X / VP8L / VP8
    if (mimeType === 'image/webp' && buffer.length >= 30) {
      const chunkHeader = buffer.subarray(12, 16).toString('ascii');
      if (chunkHeader === 'VP8X') {
        const width = 1 + buffer.readUIntLE(24, 3);
        const height = 1 + buffer.readUIntLE(27, 3);
        if (width > 0 && height > 0) return { width, height };
      } else if (chunkHeader === 'VP8 ' && buffer.length >= 30) {
        const width = buffer.readUInt16LE(26) & 0x3fff;
        const height = buffer.readUInt16LE(28) & 0x3fff;
        if (width > 0 && height > 0) return { width, height };
      } else if (chunkHeader === 'VP8L' && buffer.length >= 25) {
        const b0 = buffer[21];
        const b1 = buffer[22];
        const b2 = buffer[23];
        const b3 = buffer[24];
        const width = 1 + (((b1 & 0x3f) << 8) | b0);
        const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        if (width > 0 && height > 0) return { width, height };
      }
    }

    // JPEG SOF0/SOF1/SOF2 marker scan
    if (mimeType === 'image/jpeg' && buffer.length >= 4) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
          break;
        }
        if (offset + 3 >= buffer.length) break;
        const segLen = buffer.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // ignore malformed optional header
  }
  return undefined;
}

function verifyMagicBytes(buffer: Buffer, mimeType: string): boolean {
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG';
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isGif =
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a');

  if (mimeType === 'image/jpeg') return isJpeg;
  if (mimeType === 'image/png') return isPng;
  if (mimeType === 'image/webp') return isWebp;
  if (mimeType === 'image/gif') return isGif;
  return false;
}

// Forensic Image Buffer Inspector (Metadata, EXIF, XMP, C2PA Markers)
function inspectImageBuffer(buffer: Buffer, mimeType: string) {
  const isJpeg = mimeType === 'image/jpeg';
  const isPng = mimeType === 'image/png';
  const isWebp = mimeType === 'image/webp';

  let exifFound = false;
  let xmpFound = false;
  let c2paFound = false;
  const softwareTags: string[] = [];
  const exifDetails: Record<string, string> = {};

  const rawBinary = buffer.toString('binary');

  if (isJpeg) {
    exifFound = rawBinary.includes('Exif');
    xmpFound = rawBinary.includes('http://ns.adobe.com/xap/1.0/');
    c2paFound = rawBinary.includes('c2pa') || rawBinary.includes('jumbf');
  } else if (isPng) {
    exifFound = rawBinary.includes('eXIf');
    xmpFound = rawBinary.includes('XML:com.adobe.xmp');
    c2paFound = rawBinary.includes('c2pa') || rawBinary.includes('jumb');
  } else if (isWebp) {
    exifFound = rawBinary.includes('EXIF');
    xmpFound = rawBinary.includes('XMP ');
    c2paFound = rawBinary.includes('c2pa');
  }

  const commonTools = ['Photoshop', 'Midjourney', 'Stable Diffusion', 'DALL-E', 'Canva', 'GIMP', 'Lightroom'];
  for (const tool of commonTools) {
    if (rawBinary.includes(tool)) {
      softwareTags.push(tool);
    }
  }

  if (exifFound) {
    const dtMatch = rawBinary.match(/\b(20\d{2}:\d{2}:\d{2}\s+\d{2}:\d{2}:\d{2})\b/);
    if (dtMatch) {
      exifDetails.embeddedTimestamp = dtMatch[1];
    }
  }

  let summary = '';
  if (c2paFound) {
    summary =
      'C2PA / JUMBF marker bytes detected in container structure (cryptographic signature validation is not implemented). Automated reverse-image search is not configured.';
  } else if (softwareTags.length > 0) {
    summary = `Embedded software metadata tags detected (${softwareTags.join(', ')}). Automated reverse-image search is not configured.`;
  } else if (exifFound) {
    summary =
      'EXIF header container present in file; presence of metadata alone does not prove authenticity. Automated reverse-image search is not configured.';
  } else {
    summary =
      'No embedded EXIF/XMP camera metadata found (missing metadata does not prove an image is fake; messaging and social platforms commonly strip metadata). Automated reverse-image search is not configured.';
  }

  return {
    format: mimeType.replace('image/', '').toUpperCase(),
    fileSizeKB: Math.round(buffer.length / 1024),
    fileSizeBytes: buffer.length,
    dimensions: extractDimensionsFromBuffer(buffer, mimeType),
    metadataFound: exifFound || xmpFound || c2paFound || softwareTags.length > 0,
    exifFound,
    xmpFound,
    c2paFound,
    c2paValidated: false,
    exifDetails: Object.keys(exifDetails).length > 0 ? exifDetails : undefined,
    softwareTags,
    reverseSearchStatus: 'NOT_CONFIGURED' as const,
    reverseSearchLabel: 'NOT CONFIGURED',
    summary,
    limitations:
      'Reverse-image search requires an external provider and is NOT CONFIGURED. C2PA cryptographic validation is not implemented. Missing metadata does not indicate manipulation, and embedded metadata does not prove authenticity.',
  };
}

function normalizeAIGenerationAssessment(aiGen: any): AIGenerationAssessmentResult {
  const raw = String(aiGen?.assessment || aiGen?.visualCategory || aiGen?.status || '').toUpperCase().trim();
  if (raw === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (raw === 'UNLIKELY_AI' || raw === 'LIKELY_REAL' || raw === 'LIKELY_GENUINE_PHOTOGRAPH' || raw === 'HUMAN_PHOTOGRAPH') {
    return 'LIKELY_GENUINE_PHOTOGRAPH';
  }
  if (raw === 'LIKELY_AI' || raw === 'LIKELY_AI_GENERATED') return 'LIKELY_AI_GENERATED';
  if (raw === 'POSSIBLE_AI' || raw === 'POSSIBLE_AI_GENERATED') return 'POSSIBLE_AI_GENERATED';
  if (raw.includes('DIGITAL_GRAPHIC') || raw.includes('ILLUSTRATION')) return 'DIGITAL_GRAPHIC_ILLUSTRATION';
  return 'INCONCLUSIVE';
}

function normalizeManipulationAssessment(manip: any): ManipulationAssessmentResult {
  const raw = String(manip?.assessment || manip?.manipulationCategory || manip?.status || '').toUpperCase();
  if (raw === 'UNAVAILABLE') return 'UNAVAILABLE';
  // Never claim CONFIRMED_MANIPULATION based solely on uncertain visual observations
  if (raw.includes('CONFIRMED_MANIPULATION')) return 'POSSIBLE_MANIPULATION';
  if (raw.includes('POTENTIALLY_MISLEADING')) return 'POTENTIALLY_MISLEADING';
  if (raw.includes('POSSIBLE_MANIPULATION') || raw.includes('POSSIBLE_EDIT')) return 'POSSIBLE_MANIPULATION';
  if (raw.includes('ORDINARY_EDIT') || raw.includes('ORDINARY_ADJUST')) return 'ORDINARY_ADJUSTMENTS';
  if (raw.includes('NORMAL_DESIGN') || raw.includes('NO_VISIBLE_EDITS')) return 'NORMAL_DESIGN_EDITING';
  return 'INCONCLUSIVE';
}

function extractFallbackClaimsFromOcrText(ocrText: string): ExtractedClaimItem[] {
  const cleaned = (ocrText || '').trim();
  if (cleaned.length < 15) return [];
  const lines = cleaned
    .split(/\n+|(?<=[.!?।])\s+|\s*\|\s*/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 15 &&
        /\p{L}{2,}/u.test(s) &&
        !isDecorativeOrUiChrome(s) &&
        !isStandaloneDateOrTime(s) &&
        !isIncompleteFragment(s)
    );
  const unique: string[] = [];
  for (const line of lines) {
    if (!unique.some((u) => u.toLowerCase() === line.toLowerCase())) {
      unique.push(line);
    }
    if (unique.length >= 4) break;
  }
  return unique.map((text) => ({
    text,
    type: 'FACTUAL_CLAIM',
    isVerifiable: true,
    temporalContext: 'unknown',
  }));
}

async function runFocusedOcrAndClaimExtraction(mimeType: string, base64Data: string) {
  const ocrPrompt = `Extract ALL visible text and factual claims from this image accurately.
Support English, Telugu (తెలుగు), Romanized Telugu, Tamil (தமிழ்), Hindi (हिन्दी), and mixed-language text.
Separate headlines, photo captions, article summaries, dates, and decorative/UI text (e.g. "BREAKING NEWS", "LIVE", channel logos, watermarks).
Merge duplicate or substantially equivalent headline/summary variations into a single complete claim. Do NOT emit incomplete sentence fragments or standalone dates as claims.
Never invent unreadable text. If no text is visible, return empty strings and claims: [].
Output ONLY valid JSON:
{
  "extractedText": "string",
  "cleanedReadableText": "string",
  "detectedLanguage": "string",
  "importantHeadlines": ["string"],
  "captions": ["string"],
  "articleSummaries": ["string"],
  "decorativeText": ["string"],
  "detectedDates": ["string"],
  "isExtractionIncomplete": boolean,
  "extractionNote": "string or null",
  "contentType": "HEADLINE" | "OPINION" | "PREDICTION" | "RUMOUR" | "ANNOUNCEMENT" | "MEME_JOKE" | "PERSONAL_POST" | "ADVERTISEMENT" | "FACTUAL_CLAIM" | "PHOTO_ONLY",
  "hasFactualClaim": boolean,
  "factualClaim": "string",
  "claims": [
    {
      "text": "string",
      "type": "HEADLINE" | "OPINION" | "PREDICTION" | "RUMOUR" | "ANNOUNCEMENT" | "MEME_JOKE" | "PERSONAL_POST" | "ADVERTISEMENT" | "FACTUAL_CLAIM",
      "isVerifiable": boolean,
      "temporalContext": "past" | "current" | "future" | "unknown"
    }
  ]
}`;

  return geminiClient.generateContent(ocrPrompt, {
    isVision: true,
    responseMimeType: 'application/json',
    temperature: 0.0,
    timeoutMs: 22000,
    inlineData: { mimeType, data: base64Data },
  });
}

async function runFocusedVisualAndAuthenticityAssessment(mimeType: string, base64Data: string) {
  const visualPrompt = `Describe what is visible in this image objectively and inspect visual AI-generation and editing cues.
Never invent identities for unknown people. Never label ordinary screenshots/graphics/text overlays as manipulated.
Output ONLY valid JSON:
{
  "imageDescription": "string",
  "overview": {
    "visualSummary": "string",
    "sceneType": "SCREENSHOT" | "PHOTOGRAPH" | "POSTER" | "INFOGRAPHIC" | "DOCUMENT" | "NEWS_IMAGE" | "MEME" | "DIGITAL_ART" | "OTHER",
    "objectsAndSubjects": ["string"],
    "context": "string",
    "uncertaintyNote": "string or null"
  },
  "aiGeneration": {
    "status": "INCONCLUSIVE" | "POSSIBLE_AI" | "UNLIKELY_AI",
    "assessment": "LIKELY_AI_GENERATED" | "POSSIBLE_AI_GENERATED" | "LIKELY_GENUINE_PHOTOGRAPH" | "DIGITAL_GRAPHIC_ILLUSTRATION" | "INCONCLUSIVE",
    "visualCategory": "LIKELY_AI" | "LIKELY_REAL" | "DIGITAL_GRAPHIC" | "UNCERTAIN",
    "label": "string",
    "observations": "string",
    "conclusion": "string",
    "limitations": "Gemini visual reasoning is not a validated forensic AI detector."
  },
  "manipulation": {
    "status": "INCONCLUSIVE" | "POSSIBLE_EDIT" | "NO_VISIBLE_EDITS",
    "assessment": "NORMAL_DESIGN_EDITING" | "ORDINARY_ADJUSTMENTS" | "POSSIBLE_MANIPULATION" | "POTENTIALLY_MISLEADING" | "CONFIRMED_MANIPULATION" | "INCONCLUSIVE",
    "manipulationCategory": "NORMAL_DESIGN" | "ORDINARY_EDITING" | "POTENTIALLY_MISLEADING" | "CONFIRMED_MANIPULATION" | "NO_VISIBLE_EDITS",
    "label": "string",
    "observations": "string",
    "conclusion": "string",
    "limitations": "Visual inspection cannot replace specialized laboratory forensics."
  }
}`;

  return geminiClient.generateContent(visualPrompt, {
    isVision: true,
    responseMimeType: 'application/json',
    temperature: 0.1,
    timeoutMs: 22000,
    inlineData: { mimeType, data: base64Data },
  });
}

export const imageVerifier = {
  async verifyImage(input: ImageVerifyInput) {
    const { name, dataUrl, email, width, height } = input;
    const cleanEmail = email ? email.trim().toLowerCase() : 'demo@example.com';
    const fileName = (name || 'uploaded_image.png').trim();

    // 1. Validate payload presence and size
    if (!dataUrl || typeof dataUrl !== 'string') {
      throw new Error('Image data is required for verification.');
    }

    if (dataUrl.length > MAX_BASE64_LENGTH) {
      throw new Error('Image file is too large. Maximum supported image size is 10MB.');
    }

    // 2. Parse and validate MIME type and base64 structure
    const match = dataUrl.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) {
      throw new Error('Invalid image encoding. Please provide a standard base64 data URL.');
    }

    const rawMime = match[1].toLowerCase();
    if (!ALLOWED_MIME_TYPES.includes(rawMime)) {
      throw new Error(`Unsupported image format (${rawMime}). Supported formats: JPG, PNG, WEBP, GIF.`);
    }

    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = match[2].replace(/\s+/g, '');

    let buffer: Buffer;
    try {
      buffer = Buffer.from(base64Data, 'base64');
    } catch {
      throw new Error('Failed to decode image data. The file appears to be corrupted.');
    }

    if (buffer.length < 32) {
      throw new Error('Corrupted image payload (empty or invalid image header).');
    }

    if (!verifyMagicBytes(buffer, mimeType)) {
      throw new Error('Corrupted image payload (binary header does not match declared image format).');
    }

    // 3. Genuine technical buffer & metadata inspection (Module 3)
    const provenanceInspection = inspectImageBuffer(buffer, mimeType);
    const resolvedDimensions =
      width && height
        ? { width, height }
        : provenanceInspection.dimensions;

    const provenance = {
      dimensions: resolvedDimensions,
      format: provenanceInspection.format,
      fileSizeKB: provenanceInspection.fileSizeKB,
      fileSizeBytes: provenanceInspection.fileSizeBytes,
      metadataFound: provenanceInspection.metadataFound,
      exifFound: provenanceInspection.exifFound,
      xmpFound: provenanceInspection.xmpFound,
      c2paFound: provenanceInspection.c2paFound,
      c2paValidated: provenanceInspection.c2paValidated,
      exifDetails: provenanceInspection.exifDetails,
      softwareTags: provenanceInspection.softwareTags,
      reverseSearchStatus: provenanceInspection.reverseSearchStatus,
      reverseSearchLabel: provenanceInspection.reverseSearchLabel,
      summary: provenanceInspection.summary,
      limitations: provenanceInspection.limitations,
    };

    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!apiKey) {
      console.warn('[ImageVerifier] No GEMINI_API_KEY or GOOGLE_API_KEY configured in server environment.');
      throw new Error('GEMINI_API_KEY is not configured on the server. Image verification unavailable.');
    }

    console.log(`[ImageVerifier] Analyzing image "${fileName}" (${provenanceInspection.format}, ${provenanceInspection.fileSizeKB} KB)`);

    // 4. Gemini Vision Multimodal Prompt (Explain This Image + 4 Modules + Multi-Claim Multilingual OCR)
    const prompt = `You are VerifyAI's forensic vision, image explanation, and multilingual claim extraction engine.
Inspect this uploaded image (photo, social media screenshot, news graphic, poster, infographic, meme, document).
Support English, Telugu (తెలుగు), Romanized Telugu, Tamil (தமிழ்), Hindi (हिन्दी), and mixed-language content.

Output ONLY valid JSON matching this exact structure:
{
  "imageDescription": "string (concise 1-2 sentence visual summary without guessing unknown identities)",
  "overview": {
    "visualSummary": "string (clear objective description of what is visible in the image)",
    "sceneType": "SCREENSHOT" | "PHOTOGRAPH" | "POSTER" | "INFOGRAPHIC" | "DOCUMENT" | "NEWS_IMAGE" | "MEME" | "DIGITAL_ART" | "OTHER",
    "objectsAndSubjects": ["string (visible objects, generic descriptions of people like 'a speaker at a podium', recognizable landmarks only if obvious, or depicted events)"],
    "context": "string (general visual context, e.g., social media post screenshot, TV news ticker, outdoor photograph)",
    "uncertaintyNote": "string or null (note if people/locations are unknown or visually ambiguous)"
  },
  "aiGeneration": {
    "status": "INCONCLUSIVE" | "POSSIBLE_AI" | "UNLIKELY_AI",
    "assessment": "LIKELY_AI_GENERATED" | "POSSIBLE_AI_GENERATED" | "LIKELY_GENUINE_PHOTOGRAPH" | "DIGITAL_GRAPHIC_ILLUSTRATION" | "INCONCLUSIVE",
    "visualCategory": "LIKELY_AI" | "LIKELY_REAL" | "DIGITAL_GRAPHIC" | "UNCERTAIN",
    "label": "string",
    "observations": "string (specific visual observations: lighting/shadows, anatomy/perspective, repeated patterns, textures, rendering artifacts)",
    "conclusion": "string (clear statement distinguishing visual observations from non-forensic conclusion)",
    "limitations": "Gemini visual reasoning is not a validated forensic AI detector and cannot scientifically confirm AI generation."
  },
  "manipulation": {
    "status": "INCONCLUSIVE" | "POSSIBLE_EDIT" | "NO_VISIBLE_EDITS",
    "assessment": "NORMAL_DESIGN_EDITING" | "ORDINARY_ADJUSTMENTS" | "POSSIBLE_MANIPULATION" | "POTENTIALLY_MISLEADING" | "CONFIRMED_MANIPULATION" | "INCONCLUSIVE",
    "manipulationCategory": "NORMAL_DESIGN" | "ORDINARY_EDITING" | "POTENTIALLY_MISLEADING" | "CONFIRMED_MANIPULATION" | "NO_VISIBLE_EDITS",
    "label": "string",
    "observations": "string (object placement, lighting differences, background consistency, text overlays, cropping/composition, or compositing signs)",
    "conclusion": "string (explicitly distinguish normal graphic design/cropping/text overlays from deceptive manipulation)",
    "limitations": "Visual inspection cannot replace specialized laboratory forensics."
  },
  "extractedText": "string (ALL visible text verbatim in original script/language; empty string if none)",
  "cleanedReadableText": "string (obvious OCR spacing/typo fixes preserving original meaning and language)",
  "detectedLanguage": "string (e.g. English, Telugu, Romanized Telugu, Tamil, Hindi, Mixed, None)",
  "importantHeadlines": ["string (distinct headlines or prominent banners visible in the image)"],
  "captions": ["string (photo captions or sub-captions visible in the image)"],
  "articleSummaries": ["string (body paragraphs or article summary sentences visible in the image)"],
  "decorativeText": ["string (channel names, watermarks, 'BREAKING NEWS', 'LIVE', 'SUBSCRIBE', UI buttons)"],
  "detectedDates": ["string (any dates, timestamps, or years visible in the image)"],
  "isExtractionIncomplete": boolean,
  "extractionNote": "string or null (note if text is blurry, cut off, partially obscured, or absent)",
  "contentType": "HEADLINE" | "OPINION" | "PREDICTION" | "RUMOUR" | "ANNOUNCEMENT" | "MEME_JOKE" | "PERSONAL_POST" | "ADVERTISEMENT" | "FACTUAL_CLAIM" | "PHOTO_ONLY",
  "hasFactualClaim": boolean,
  "factualClaim": "string (primary verifiable claim if any, or empty string)",
  "claims": [
    {
      "text": "string (each distinct, complete factual claim — merge repeated headline/summary variations of the same claim; exclude incomplete fragments, dates, and decorative labels)",
      "type": "HEADLINE" | "OPINION" | "PREDICTION" | "RUMOUR" | "ANNOUNCEMENT" | "MEME_JOKE" | "PERSONAL_POST" | "ADVERTISEMENT" | "FACTUAL_CLAIM",
      "isVerifiable": boolean,
      "temporalContext": "past" | "current" | "future" | "unknown"
    }
  ]
}

CRITICAL RULES:
1. NEVER identify unknown people or invent identities.
2. NEVER mark an image as manipulated merely because it has text overlays, filters, cropping, or normal social/news template design. Never claim CONFIRMED_MANIPULATION from visual observation alone.
3. EXTRACT EVERY DISTINCT CLAIM separately in "claims", but MERGE duplicate or substantially equivalent headline/summary variations of the same assertion into one complete claim.
4. NEVER list incomplete sentence fragments, standalone dates, or decorative UI labels ("BREAKING NEWS", "LIVE", "SUBSCRIBE") as verifiable factual claims.
5. If there is NO verifiable factual claim, set "hasFactualClaim": false and "claims": [] (or mark non-factual items "isVerifiable": false).
6. Preserve Telugu, Romanized Telugu, Tamil, Hindi, and English text faithfully without fabricating unreadable text.`;

    let visionResult: any = null;
    let modelUsed: string | undefined = undefined;
    let aiAnalysisStatus: AiAnalysisStatus = 'SUCCESS';
    let aiNotice: string | undefined = undefined;
    let ocrAvailable = false;
    let visualAvailable = false;
    let ocrFailureNotice: string | undefined = undefined;
    let visualFailureNotice: string | undefined = undefined;

    if (geminiClient.isQuotaExhausted(true)) {
      aiAnalysisStatus = 'QUOTA_EXHAUSTED';
      aiNotice = 'Gemini Vision AI daily free-tier quota is currently exhausted. Container metadata was audited, while visual AI and OCR analysis are unavailable.';
    } else {
      const geminiRes = await geminiClient.generateContent(prompt, {
        isVision: true,
        responseMimeType: 'application/json',
        temperature: 0.1,
        timeoutMs: 25000,
        inlineData: {
          mimeType,
          data: base64Data,
        },
      });

      if (geminiRes.success && geminiRes.data && typeof geminiRes.data === 'object') {
        visionResult = geminiRes.data;
        modelUsed = geminiRes.modelUsed;
        aiAnalysisStatus = 'SUCCESS';
        visualAvailable = Boolean(
          visionResult.imageDescription ||
          visionResult.overview?.visualSummary ||
          visionResult.aiGeneration ||
          visionResult.manipulation
        );
        ocrAvailable =
          visionResult.extractedText !== undefined ||
          visionResult.cleanedReadableText !== undefined ||
          Array.isArray(visionResult.claims);
      } else {
        aiAnalysisStatus = (geminiRes.failureReason as AiAnalysisStatus) || 'UNAVAILABLE';
        const isRecoverableFailure =
          aiAnalysisStatus === 'TIMEOUT' ||
          aiAnalysisStatus === 'NETWORK_ERROR' ||
          aiAnalysisStatus === 'INVALID_RESPONSE' ||
          aiAnalysisStatus === 'SERVER_ERROR' ||
          aiAnalysisStatus === 'MODELS_UNAVAILABLE';

        // Separate OCR + Claim extraction from Visual Description + Authenticity on recoverable failures
        if (isRecoverableFailure && !geminiClient.isQuotaExhausted(true)) {
          const [ocrRes, visualRes] = await Promise.all([
            runFocusedOcrAndClaimExtraction(mimeType, base64Data),
            runFocusedVisualAndAuthenticityAssessment(mimeType, base64Data),
          ]);

          const merged: any = {};
          if (ocrRes.success && ocrRes.data && typeof ocrRes.data === 'object') {
            Object.assign(merged, ocrRes.data);
            ocrAvailable = true;
            modelUsed = modelUsed || ocrRes.modelUsed;
          } else {
            ocrFailureNotice = ocrRes.errorMessage || `OCR extraction unavailable (${ocrRes.failureReason || aiAnalysisStatus}).`;
          }

          if (visualRes.success && visualRes.data && typeof visualRes.data === 'object') {
            Object.assign(merged, visualRes.data);
            visualAvailable = true;
            modelUsed = modelUsed || visualRes.modelUsed;
          } else {
            visualFailureNotice = visualRes.errorMessage || `Visual description & authenticity unavailable (${visualRes.failureReason || aiAnalysisStatus}).`;
          }

          if (ocrAvailable || visualAvailable) {
            visionResult = merged;
            if (ocrAvailable && visualAvailable) {
              aiAnalysisStatus = 'SUCCESS';
            } else {
              aiAnalysisStatus = (ocrRes.failureReason || visualRes.failureReason || aiAnalysisStatus) as AiAnalysisStatus;
              aiNotice = [ocrFailureNotice, visualFailureNotice].filter(Boolean).join(' ');
            }
          }
        }

        if (!visionResult) {
          if (aiAnalysisStatus === 'QUOTA_EXHAUSTED') {
            aiNotice = 'Gemini Vision AI daily free-tier quota is currently exhausted. Completed: File Container & Metadata Audit. Unavailable: Visual AI Inspection and Gemini OCR (no independent offline OCR engine is configured).';
          } else if (aiAnalysisStatus === 'INVALID_API_KEY') {
            aiNotice = 'Gemini API key is invalid or unauthorized. Completed: File Container & Metadata Audit. Unavailable: Visual AI Inspection and Gemini OCR.';
          } else if (aiAnalysisStatus === 'RATE_LIMIT_TRANSIENT') {
            aiNotice = 'Gemini Vision temporary rate limit reached. Completed: File Container & Metadata Audit. Unavailable: Visual AI Inspection and Gemini OCR.';
          } else if (aiAnalysisStatus === 'TIMEOUT') {
            aiNotice = (geminiRes.errorMessage || 'Gemini Vision request timed out.') + ' Completed: File Container & Metadata Audit. Unavailable: Visual AI Inspection and Gemini OCR.';
          } else {
            aiNotice = (geminiRes.errorMessage || 'Vision AI analysis was temporarily unavailable.') + ' Completed: File Container & Metadata Audit. Unavailable: Visual AI Inspection and Gemini OCR.';
          }
        }
      }
    }

    const aiFailed = !ocrAvailable && !visualAvailable;
    const isPartialVisionFailure = (ocrAvailable !== visualAvailable) || aiFailed;

    if (!visionResult) {
      visionResult = {};
    }

    if (!visualAvailable) {
      visionResult.imageDescription =
        visionResult.imageDescription ||
        `Uploaded image file (${provenance.format}, ${provenance.fileSizeKB} KB). ${visualFailureNotice || 'Visual description could not be completed.'}`;
      visionResult.overview = visionResult.overview || {
        visualSummary: `Uploaded ${provenance.format} image (${provenance.fileSizeKB} KB${resolvedDimensions ? `, ${resolvedDimensions.width}×${resolvedDimensions.height}` : ''}). Visual scene description is unavailable (${aiAnalysisStatus}).`,
        sceneType: 'OTHER',
        objectsAndSubjects: [],
        context: visualFailureNotice || 'Visual description unavailable; container metadata was inspected.',
        uncertaintyNote: aiNotice,
      };
      visionResult.aiGeneration = visionResult.aiGeneration || {
        status: 'INCONCLUSIVE' as const,
        assessment: 'UNAVAILABLE' as const,
        visualCategory: 'UNCERTAIN' as const,
        label: `Unavailable (${aiAnalysisStatus})`,
        observations: visualFailureNotice || aiNotice || 'Visual AI check could not be completed. Container metadata was audited.',
        conclusion: 'AI-generation assessment could not be performed.',
        limitations: 'General vision models perform visual observation, not certified forensic detection.',
      };
      visionResult.manipulation = visionResult.manipulation || {
        status: 'INCONCLUSIVE' as const,
        assessment: 'UNAVAILABLE' as const,
        manipulationCategory: 'NO_VISIBLE_EDITS' as const,
        label: `Unavailable (${aiAnalysisStatus})`,
        observations: visualFailureNotice || 'Visual manipulation inspection could not be completed due to Vision AI unavailability.',
        conclusion: 'Manipulation assessment could not be performed.',
        limitations: 'Visual inspection cannot replace specialized forensic laboratory tools.',
      };
    }

    if (!ocrAvailable) {
      visionResult.extractedText = '';
      visionResult.cleanedReadableText = '';
      visionResult.detectedLanguage = 'None';
      visionResult.importantHeadlines = [];
      visionResult.captions = [];
      visionResult.articleSummaries = [];
      visionResult.decorativeText = [];
      visionResult.detectedDates = [];
      visionResult.isExtractionIncomplete = true;
      visionResult.extractionNote = ocrFailureNotice || 'OCR text extraction unavailable because Gemini Vision failed.';
      visionResult.contentType = visionResult.contentType || ('PHOTO_ONLY' as const);
      visionResult.hasFactualClaim = false;
      visionResult.factualClaim = '';
      visionResult.claims = [];
    }

    // Extract any date strings from OCR text if Vision omitted them in detectedDates
    const ocrDatesFromVision = Array.isArray(visionResult.detectedDates) ? [...visionResult.detectedDates] : [];
    const ocrTextForDates = String(visionResult.cleanedReadableText || visionResult.extractedText || '');
    const regexDateMatches = ocrTextForDates.match(
      /\b(?:\d{1,2}\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:19\d{2}|20\d{2})\b/gi
    ) || [];
    for (const dm of regexDateMatches) {
      if (!ocrDatesFromVision.some((d: string) => String(d).toLowerCase() === dm.toLowerCase())) {
        ocrDatesFromVision.push(dm);
      }
    }
    const detectedDates = ocrDatesFromVision.map(String).filter(Boolean);
    const decorativeText: string[] = Array.isArray(visionResult.decorativeText)
      ? visionResult.decorativeText.map(String).filter(Boolean)
      : [];

    // 5. Module 4: Multi-Claim Extraction, Deduplication & Verification
    let rawClaimsInput: ExtractedClaimItem[] =
      Array.isArray(visionResult.claims) && visionResult.claims.length > 0
        ? visionResult.claims
        : visionResult.factualClaim?.trim()
          ? [
            {
              text: visionResult.factualClaim.trim(),
              type: (visionResult.contentType || 'FACTUAL_CLAIM') as ExtractedClaimItem['type'],
              isVerifiable: Boolean(visionResult.hasFactualClaim),
            },
          ]
          : [];

    // If OCR extracted readable headline/factual text but Gemini omitted structured claims, extract claims from OCR text
    if (ocrAvailable && rawClaimsInput.length === 0 && typeof visionResult.extractedText === 'string' && visionResult.extractedText.trim().length >= 15) {
      const hasNonOpinionExplicit = visionResult.hasFactualClaim === false && visionResult.contentType && ['MEME_JOKE', 'PERSONAL_POST', 'ADVERTISEMENT', 'OPINION'].includes(visionResult.contentType);
      if (!hasNonOpinionExplicit) {
        rawClaimsInput = extractFallbackClaimsFromOcrText(visionResult.cleanedReadableText || visionResult.extractedText);
      }
    }

    // Merge duplicate / substantially equivalent claims and filter incomplete fragments & decorative chrome
    const normalizedRawClaims = prepareImageClaimsForVerification({
      rawClaims: rawClaimsInput.map((c) => ({
        text: (c?.text || '').trim(),
        type: c.type || 'FACTUAL_CLAIM',
        isVerifiable: typeof c.isVerifiable === 'boolean' ? c.isVerifiable : true,
        temporalContext: c.temporalContext,
      })),
      factualClaim: visionResult.factualClaim,
      contentType: visionResult.contentType,
      hasFactualClaim: Boolean(visionResult.hasFactualClaim),
      decorativeText,
    });

    const imageContext: ImageClaimContext = {
      extractedText: visionResult.extractedText || '',
      cleanedReadableText: visionResult.cleanedReadableText || visionResult.extractedText || '',
      importantHeadlines: Array.isArray(visionResult.importantHeadlines) ? visionResult.importantHeadlines : [],
      detectedDates,
      decorativeText,
      sceneType: visionResult.overview?.sceneType,
      visualContext: visionResult.overview?.context || visionResult.imageDescription,
    };

    const verifiableClaims = normalizedRawClaims.filter((c) => c.isVerifiable).slice(0, 5);
    const hasClaim = verifiableClaims.length > 0;

    let claimStatus: ClaimClassificationStatus = 'NO_CLAIM_DETECTED';
    let detailedStatus: ClaimClassificationStatus | undefined = undefined;
    let claimStatusLabel: string | undefined = undefined;
    let claimLabel = !ocrAvailable ? 'OCR & Claim Analysis Unavailable' : 'No News Claim Detected';
    let evidenceSummary = !ocrAvailable
      ? ocrFailureNotice || aiNotice || 'OCR text extraction was unavailable to extract claims from this image.'
      : 'No verifiable headline, news assertion, or factual claim was detected in this image.';

    let retrievedSources: VerifiedSource[] = [];
    let supportingEvidence: VerifiedSource[] = [];
    let contradictingEvidence: VerifiedSource[] = [];
    let contextualEvidence: VerifiedSource[] = [];
    let claimTimeline: any = undefined;
    let primaryLiveAnalysisResult: ImageClaimVerificationResult | null = null;
    let overallUnderlyingVerdict: VerificationVerdict | undefined = undefined;
    let overallUnderlyingVerdictLabel: string | undefined = undefined;
    let overallImageContextStatus: ImageContextStatus | undefined = undefined;
    let overallImageContextLabel: string | undefined = undefined;
    let overallImageContextExplanation: string | undefined = undefined;

    const verifiedClaimMap = new Map<string, DetectedClaimVerification>();

    if (hasClaim) {
      const claimResults = await Promise.all(
        verifiableClaims.map(async (item, index) => {
          try {
            const live = (await runWithImageClaimContext(imageContext, () =>
              realtimeVerifier.verifyClaim(item.text)
            )) as ImageClaimVerificationResult;
            return { item, live, index, error: null as Error | null };
          } catch (err: any) {
            return { item, live: null, index, error: err };
          }
        })
      );

      for (const { item, live, index } of claimResults) {
        if (index === 0 && live) {
          primaryLiveAnalysisResult = live;
        }
        if (live) {
          // If live came from verifyImageClaimWithContext it already has separate underlying & context findings.
          // If live came from a mock/test spy without underlyingClaimVerdict, preserve live fields cleanly.
          let claimVerdict = live.verdict;
          let claimVerdictLabel = live.verdictLabel;
          let claimUnderlyingVerdict = live.underlyingClaimVerdict;
          let claimUnderlyingVerdictLabel = live.underlyingClaimVerdictLabel;
          let claimImageContextStatus = live.imageContextStatus;
          let claimImageContextLabel = live.imageContextLabel;
          let claimImageContextExplanation = live.imageContextExplanation;
          let claimFinalStatus = live.claimStatus;
          let claimFinalTimeline = live.timeline;
          let claimExplanation = live.explanation;

          if (!claimUnderlyingVerdict && claimVerdict === 'TRUE' && detectedDates.length > 0 && live.timeline?.eventDate) {
            const ctxCheck = evaluateImageTemporalContext({
              claim: item.text,
              imageContext,
              underlyingVerdict: 'TRUE',
              aiEventDate: live.timeline.eventDate,
              aiPubDate: live.timeline.publicationDate,
              supportingEvidence: live.supportingEvidence || live.sources || [],
            });
            claimVerdict = ctxCheck.finalVerdict;
            claimVerdictLabel = ctxCheck.finalVerdictLabel;
            claimUnderlyingVerdict = ctxCheck.underlyingClaimVerdict;
            claimUnderlyingVerdictLabel = ctxCheck.underlyingClaimVerdictLabel;
            claimImageContextStatus = ctxCheck.imageContextStatus;
            claimImageContextLabel = ctxCheck.imageContextLabel;
            claimImageContextExplanation = ctxCheck.imageContextExplanation;
            claimFinalStatus = ctxCheck.claimStatus;
            claimFinalTimeline = ctxCheck.timeline;
            if (ctxCheck.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' && ctxCheck.imageContextExplanation) {
              claimExplanation = `${claimExplanation} ${ctxCheck.imageContextExplanation}`.trim();
            }
          }

          if (!claimUnderlyingVerdict) {
            claimUnderlyingVerdict =
              claimVerdict === 'MISLEADING' ? 'TRUE' : claimVerdict;
            claimUnderlyingVerdictLabel =
              claimUnderlyingVerdict === 'TRUE'
                ? 'TRUE / SUPPORTED'
                : claimUnderlyingVerdict === 'FALSE'
                  ? 'FALSE / CONTRADICTED'
                  : claimUnderlyingVerdict === 'PARTLY_TRUE'
                    ? 'PARTLY TRUE'
                    : 'UNVERIFIED / INSUFFICIENT EVIDENCE';
          }

          const verifiedItem: DetectedClaimVerification = {
            id: `claim_${index + 1}`,
            text: item.text,
            originalClaim: item.mergedVariants?.[0] || item.text,
            mergedVariants: item.mergedVariants,
            type: item.type,
            isVerifiable: true,
            detectedLanguage: live.detectedLanguage || visionResult.detectedLanguage || undefined,
            temporalContext: claimFinalTimeline?.temporalStatus || item.temporalContext,
            temporalClassification: live.temporalClassification,
            confirmationLevel: live.confirmationLevel,
            verdict: claimVerdict,
            verdictLabel: claimVerdictLabel,
            underlyingClaimVerdict: claimUnderlyingVerdict,
            underlyingClaimVerdictLabel: claimUnderlyingVerdictLabel,
            imageContextStatus: claimImageContextStatus,
            imageContextLabel: claimImageContextLabel,
            imageContextExplanation: claimImageContextExplanation,
            statusLabel: live.claimStatusLabel || claimVerdictLabel,
            claimStatus: claimFinalStatus,
            explanation: claimExplanation,
            supportingEvidence: live.supportingEvidence || [],
            contradictingEvidence: live.contradictingEvidence || [],
            contextualEvidence: live.contextualEvidence || [],
            sources: (live.sources || []).slice(0, 3),
            timeline: claimFinalTimeline,
            limitations: (live.evidenceLimitations || []).join(' ') || undefined,
            aiAnalysisStatus: live.aiAnalysisStatus,
          };
          verifiedClaimMap.set(item.text, verifiedItem);

          for (const s of live.supportingEvidence || []) supportingEvidence.push(s);
          for (const s of live.contradictingEvidence || []) contradictingEvidence.push(s);
          for (const s of live.contextualEvidence || []) contextualEvidence.push(s);
          for (const s of live.sources || []) retrievedSources.push(s);
          if (live.aiNotice && !aiNotice) {
            aiNotice = live.aiNotice;
          }
        } else {
          verifiedClaimMap.set(item.text, {
            id: `claim_${index + 1}`,
            text: item.text,
            originalClaim: item.mergedVariants?.[0] || item.text,
            mergedVariants: item.mergedVariants,
            type: item.type,
            isVerifiable: true,
            detectedLanguage: visionResult.detectedLanguage || undefined,
            temporalContext: item.temporalContext,
            verdict: 'UNVERIFIED',
            verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
            underlyingClaimVerdict: 'UNVERIFIED',
            underlyingClaimVerdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
            imageContextStatus: 'UNVERIFIED_CONTEXT',
            imageContextLabel: 'INSUFFICIENT EVIDENCE',
            statusLabel: 'Search Unavailable',
            explanation: `Attempted to verify claim "${item.text}", but web search retrieval was temporarily unavailable.`,
            supportingEvidence: [],
            contradictingEvidence: [],
            contextualEvidence: [],
            sources: [],
          });
        }
      }

      // Deduplicate aggregated sources by normalized URL
      const dedupByUrl = (arr: VerifiedSource[]) => {
        const seen = new Set<string>();
        return arr.filter((s) => {
          const k = s.url ? s.url.trim().replace(/\/+$/, '').toLowerCase() : (s.name || '').trim().toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      };
      retrievedSources = dedupByUrl(retrievedSources).slice(0, 6);
      supportingEvidence = dedupByUrl(supportingEvidence).slice(0, 5);
      contradictingEvidence = dedupByUrl(contradictingEvidence).slice(0, 5);
      contextualEvidence = dedupByUrl(contextualEvidence).slice(0, 5);
    }

    const processedClaims: DetectedClaimVerification[] = normalizedRawClaims.map((c, idx) => {
      const verified = verifiedClaimMap.get(c.text);
      if (verified) return verified;
      return {
        id: `claim_${idx + 1}`,
        text: c.text,
        originalClaim: c.mergedVariants?.[0] || c.text,
        mergedVariants: c.mergedVariants,
        type: c.type,
        isVerifiable: c.isVerifiable,
        detectedLanguage: visionResult.detectedLanguage || undefined,
        temporalContext: c.temporalContext,
        verdict: c.isVerifiable ? 'UNVERIFIED' : undefined,
        statusLabel: c.isVerifiable ? 'Not Verified' : 'Non-factual / Opinion',
      };
    });

    // Aggregate overall claim verdict across all verified claims
    let verdict: VerificationVerdict = 'UNVERIFIED';
    let verdictLabel = 'UNVERIFIED / INSUFFICIENT EVIDENCE';
    let score: number | undefined = undefined;
    let confidence: number | undefined = undefined;

    if (hasClaim) {
      const verifiedList = Array.from(verifiedClaimMap.values());
      const verdicts = verifiedList.map((v) => v.verdict);
      const underlyingVerdicts = verifiedList.map((v) => v.underlyingClaimVerdict || v.verdict);
      const hasTrue = verdicts.includes('TRUE');
      const hasFalse = verdicts.includes('FALSE');
      const hasPartly = verdicts.includes('PARTLY_TRUE');
      const hasMisleading = verdicts.includes('MISLEADING');
      const allTrue = verifiedList.length > 0 && verifiedList.every((v) => v.verdict === 'TRUE');
      const allFalse = verifiedList.length > 0 && verifiedList.every((v) => v.verdict === 'FALSE');

      const hasUnderlyingTrue = underlyingVerdicts.includes('TRUE');
      const hasUnderlyingFalse = underlyingVerdicts.includes('FALSE');
      const allUnderlyingTrue = underlyingVerdicts.length > 0 && underlyingVerdicts.every((v) => v === 'TRUE');
      const allUnderlyingFalse = underlyingVerdicts.length > 0 && underlyingVerdicts.every((v) => v === 'FALSE');

      if (verifiedList.length === 1) {
        const single = verifiedList[0];
        verdict = single.verdict || 'UNVERIFIED';
        verdictLabel = single.verdictLabel || 'UNVERIFIED / INSUFFICIENT EVIDENCE';
        detailedStatus = single.claimStatus;
        claimStatusLabel = primaryLiveAnalysisResult?.claimStatusLabel || single.verdictLabel;
        claimTimeline = single.timeline;
        overallUnderlyingVerdict = single.underlyingClaimVerdict;
        overallUnderlyingVerdictLabel = single.underlyingClaimVerdictLabel;
        overallImageContextStatus = single.imageContextStatus;
        overallImageContextLabel = single.imageContextLabel;
        overallImageContextExplanation = single.imageContextExplanation;
        if (typeof primaryLiveAnalysisResult?.score === 'number') score = primaryLiveAnalysisResult.score;
        if (typeof primaryLiveAnalysisResult?.confidence === 'number') confidence = primaryLiveAnalysisResult.confidence;
      } else {
        if ((hasTrue && hasFalse) || hasPartly) {
          verdict = 'PARTLY_TRUE';
          verdictLabel = 'PARTLY TRUE';
          detailedStatus = 'PARTLY_TRUE';
        } else if (allTrue) {
          verdict = 'TRUE';
          verdictLabel = 'TRUE / SUPPORTED';
          detailedStatus = primaryLiveAnalysisResult?.claimStatus || 'CURRENTLY_SUPPORTED';
        } else if (allFalse) {
          verdict = 'FALSE';
          verdictLabel = 'FALSE / CONTRADICTED';
          detailedStatus = 'FALSE_CONTRADICTED';
        } else if (hasFalse && !hasTrue) {
          // Ensure a contradicted claim combined with an unverified claim never appears partly verified
          verdict = 'FALSE';
          verdictLabel = 'FALSE / CONTRADICTED';
          detailedStatus = 'FALSE_CONTRADICTED';
        } else if (hasMisleading) {
          verdict = 'MISLEADING';
          verdictLabel = 'MISLEADING / OUT OF CONTEXT';
          detailedStatus = 'MISLEADING_WRONG_CONTEXT';
        } else if (hasTrue) {
          verdict = 'PARTLY_TRUE';
          verdictLabel = 'PARTLY TRUE';
          detailedStatus = 'PARTLY_TRUE';
        } else {
          verdict = 'UNVERIFIED';
          verdictLabel = 'UNVERIFIED / INSUFFICIENT EVIDENCE';
          detailedStatus = 'UNVERIFIED_INSUFFICIENT_EVIDENCE';
        }

        if (allUnderlyingTrue) {
          overallUnderlyingVerdict = 'TRUE';
          overallUnderlyingVerdictLabel = 'TRUE / SUPPORTED';
        } else if (allUnderlyingFalse) {
          overallUnderlyingVerdict = 'FALSE';
          overallUnderlyingVerdictLabel = 'FALSE / CONTRADICTED';
        } else if (hasUnderlyingTrue && hasUnderlyingFalse) {
          overallUnderlyingVerdict = 'PARTLY_TRUE';
          overallUnderlyingVerdictLabel = 'PARTLY TRUE';
        } else if (hasUnderlyingFalse && !hasUnderlyingTrue) {
          overallUnderlyingVerdict = 'FALSE';
          overallUnderlyingVerdictLabel = 'FALSE / CONTRADICTED';
        } else if (hasUnderlyingTrue) {
          overallUnderlyingVerdict = 'PARTLY_TRUE';
          overallUnderlyingVerdictLabel = 'PARTLY TRUE';
        } else {
          overallUnderlyingVerdict = 'UNVERIFIED';
          overallUnderlyingVerdictLabel = 'UNVERIFIED / INSUFFICIENT EVIDENCE';
        }

        const misleadingItem = verifiedList.find((v) => v.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT');
        if (misleadingItem) {
          overallImageContextStatus = 'MISLEADING_OUT_OF_CONTEXT';
          overallImageContextLabel = 'MISLEADING / OUT OF CONTEXT';
          overallImageContextExplanation = misleadingItem.imageContextExplanation;
        } else if (allUnderlyingTrue) {
          overallImageContextStatus = verifiedList[0]?.imageContextStatus || 'ACCURATE_CONTEXT';
          overallImageContextLabel = verifiedList[0]?.imageContextLabel || 'ACCURATE CONTEXT';
        }
      }

      if (verdict === 'TRUE') {
        claimStatus = 'SUPPORTED';
        claimLabel = primaryLiveAnalysisResult?.claimStatusLabel || 'Supported by News Evidence';
      } else if (verdict === 'FALSE') {
        claimStatus = 'CONTRADICTED';
        claimLabel = primaryLiveAnalysisResult?.claimStatusLabel || 'Contradicted by News Evidence';
      } else if (verdict === 'PARTLY_TRUE') {
        claimStatus = 'PARTLY_TRUE';
        claimLabel = 'Partly True / Mixed Claims';
      } else if (verdict === 'MISLEADING') {
        claimStatus = 'MISLEADING_WRONG_CONTEXT';
        claimLabel = 'Misleading Context';
      } else {
        claimStatus = 'INSUFFICIENT_EVIDENCE';
        claimLabel = primaryLiveAnalysisResult?.claimStatusLabel || 'Insufficient Evidence';
      }

      if (verifiedList.length === 1 && verifiedList[0]?.explanation) {
        evidenceSummary = verifiedList[0].explanation;
      } else if (verifiedList.length > 1) {
        evidenceSummary = verifiedList
          .map((c, i) => `Claim ${i + 1} (${c.verdictLabel || c.verdict}): ${c.explanation || c.text}`)
          .join(' ');
      }
    }

    // 6. Synthesize Explain This Image + 4 Modules
    const aiGenAssessment = normalizeAIGenerationAssessment(visionResult.aiGeneration);
    const manipAssessment = normalizeManipulationAssessment(visionResult.manipulation);

    const explainThisImage: ExplainThisImage = {
      overview: {
        visualSummary: visionResult.overview?.visualSummary || visionResult.imageDescription || 'Visual content overview',
        sceneType: visionResult.overview?.sceneType || 'OTHER',
        objectsAndSubjects: Array.isArray(visionResult.overview?.objectsAndSubjects)
          ? visionResult.overview.objectsAndSubjects
          : [],
        context: visionResult.overview?.context || visionResult.imageDescription || 'General uploaded image.',
        uncertaintyNote: visionResult.overview?.uncertaintyNote || undefined,
      },
      extractedText: {
        originalText: visionResult.extractedText || '',
        cleanedReadableText: visionResult.cleanedReadableText || visionResult.extractedText || '',
        detectedLanguage: visionResult.detectedLanguage || 'None',
        importantHeadlines: Array.isArray(visionResult.importantHeadlines) ? visionResult.importantHeadlines : [],
        captions: Array.isArray(visionResult.captions) ? visionResult.captions : undefined,
        articleSummaries: Array.isArray(visionResult.articleSummaries) ? visionResult.articleSummaries : undefined,
        decorativeText: decorativeText.length > 0 ? decorativeText : undefined,
        detectedDates,
        isIncomplete: Boolean(visionResult.isExtractionIncomplete),
        extractionNote:
          visionResult.extractionNote ||
          (!visionResult.extractedText
            ? !ocrAvailable
              ? ocrFailureNotice || 'Text extraction could not run because Vision AI was unavailable.'
              : 'No readable text was detected in this image.'
            : undefined),
      },
      claimsDetected: processedClaims,
      noClaimExplanation: !hasClaim
        ? !ocrAvailable
          ? 'Claim extraction could not be completed because OCR text extraction was unavailable.'
          : 'This image does not contain a verifiable factual claim (for example, it is a visual photograph, graphic, or non-factual post).'
        : undefined,
    };

    const imageModules = {
      imageDescription: visionResult.imageDescription || explainThisImage.overview.visualSummary,
      explainThisImage,
      aiGeneration: {
        status: visionResult.aiGeneration?.status || 'INCONCLUSIVE',
        assessment: !visualAvailable ? ('UNAVAILABLE' as const) : aiGenAssessment,
        visualCategory: visionResult.aiGeneration?.visualCategory || 'UNCERTAIN',
        label: visionResult.aiGeneration?.label || 'Inconclusive Visual Check',
        observations:
          visionResult.aiGeneration?.observations || 'Visual inspection revealed no definitive AI synthesis artifacts.',
        conclusion:
          visionResult.aiGeneration?.conclusion ||
          (!visualAvailable
            ? 'Assessment unavailable due to Vision AI failure.'
            : 'Visual observations are inconclusive; Gemini visual inspection is not a validated forensic AI detector.'),
        limitations:
          'Gemini visual reasoning is not a validated forensic AI detector and cannot scientifically confirm AI generation solely from visual observations.',
        available: visualAvailable,
      },
      manipulation: {
        status: visionResult.manipulation?.status || 'INCONCLUSIVE',
        assessment: !visualAvailable ? ('UNAVAILABLE' as const) : manipAssessment,
        manipulationCategory: visionResult.manipulation?.manipulationCategory || 'NO_VISIBLE_EDITS',
        label: visionResult.manipulation?.label || 'No Obvious Digital Compositing Detected',
        observations:
          visionResult.manipulation?.observations || 'Lighting vectors and boundaries appear visually coherent.',
        conclusion:
          visionResult.manipulation?.conclusion ||
          (!visualAvailable
            ? 'Manipulation assessment unavailable due to Vision AI failure.'
            : 'No deceptive digital compositing confirmed from visual inspection.'),
        limitations:
          'Visual inspection cannot replace specialized forensic laboratory tools. Ordinary cropping, filters, and text overlays are not treated as proof of manipulation.',
        available: visualAvailable,
      },
      provenance,
      claimVerification: {
        extractedText: visionResult.extractedText || undefined,
        cleanedReadableText: visionResult.cleanedReadableText || visionResult.extractedText || undefined,
        detectedLanguage: visionResult.detectedLanguage || undefined,
        importantHeadlines: explainThisImage.extractedText.importantHeadlines,
        captions: explainThisImage.extractedText.captions,
        articleSummaries: explainThisImage.extractedText.articleSummaries,
        decorativeText: explainThisImage.extractedText.decorativeText,
        detectedDates: explainThisImage.extractedText.detectedDates,
        isExtractionIncomplete: explainThisImage.extractedText.isIncomplete,
        extractionNote: explainThisImage.extractedText.extractionNote,
        extractedClaim: verifiableClaims[0]?.text || visionResult.factualClaim || undefined,
        status: claimStatus,
        detailedStatus,
        statusLabel: claimStatusLabel,
        label: claimLabel,
        evidenceSummary,
        underlyingClaimVerdict: overallUnderlyingVerdict,
        underlyingClaimVerdictLabel: overallUnderlyingVerdictLabel,
        imageContextStatus: overallImageContextStatus,
        imageContextLabel: overallImageContextLabel,
        imageContextExplanation: overallImageContextExplanation,
        timeline: claimTimeline,
        supportingEvidence,
        contradictingEvidence,
        contextualEvidence,
        sources: retrievedSources.slice(0, 3),
        claims: processedClaims,
        limitations: !ocrAvailable
          ? ocrFailureNotice || aiNotice
          : Array.from(new Set(processedClaims.map((c) => c.limitations).filter(Boolean))).join(' ') || undefined,
      },
    };

    // 7. Decoupled Image Authenticity Verdict (never mixed with claim truth)
    let imageAuthenticity: ImageAuthenticityVerdict = 'NOT_VERIFIED';
    let imageAuthenticityLabel = 'IMAGE AUTHENTICITY: NOT VERIFIED';

    if (!visualAvailable) {
      imageAuthenticity = 'NOT_VERIFIED';
      imageAuthenticityLabel = 'IMAGE AUTHENTICITY: NOT VERIFIED';
    } else if (imageModules.aiGeneration.status === 'POSSIBLE_AI' || aiGenAssessment === 'LIKELY_AI_GENERATED' || aiGenAssessment === 'POSSIBLE_AI_GENERATED') {
      imageAuthenticity = 'POSSIBLE_AI';
      imageAuthenticityLabel =
        aiGenAssessment === 'LIKELY_AI_GENERATED'
          ? 'IMAGE AUTHENTICITY: LIKELY AI-GENERATED'
          : 'IMAGE AUTHENTICITY: POSSIBLE AI-GENERATED';
    } else if (
      imageModules.manipulation.status === 'POSSIBLE_EDIT' ||
      manipAssessment === 'POSSIBLE_MANIPULATION' ||
      manipAssessment === 'CONFIRMED_MANIPULATION' ||
      manipAssessment === 'POTENTIALLY_MISLEADING'
    ) {
      imageAuthenticity = 'EDITED';
      imageAuthenticityLabel = 'IMAGE AUTHENTICITY: POSSIBLE MANIPULATION';
    } else if (aiGenAssessment === 'DIGITAL_GRAPHIC_ILLUSTRATION' || manipAssessment === 'NORMAL_DESIGN_EDITING') {
      imageAuthenticity = 'NOT_VERIFIED';
      imageAuthenticityLabel = 'IMAGE AUTHENTICITY: NOT VERIFIED';
    } else {
      imageAuthenticity = 'NOT_VERIFIED';
      imageAuthenticityLabel = 'IMAGE AUTHENTICITY: NOT VERIFIED';
    }

    const compoundVerdict =
      overallUnderlyingVerdict &&
      overallImageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' &&
      overallUnderlyingVerdict !== verdict
        ? `FACT: ${overallUnderlyingVerdictLabel || overallUnderlyingVerdict} • CONTEXT: ${overallImageContextLabel || 'MISLEADING / OUT OF CONTEXT'} • ${imageAuthenticityLabel}`
        : `${verdictLabel} • ${imageAuthenticityLabel}`;

    // 8. Honest Forensic Signals (Never mark unverified/inconclusive/not-configured checks as passed)
    const aiGenSignalStatus: ForensicSignal['status'] = !visualAvailable || aiGenAssessment === 'UNAVAILABLE'
      ? 'unavailable'
      : aiGenAssessment === 'LIKELY_AI_GENERATED' ||
          aiGenAssessment === 'POSSIBLE_AI_GENERATED' ||
          imageModules.aiGeneration.status === 'POSSIBLE_AI' ||
          aiGenAssessment === 'INCONCLUSIVE' ||
          imageModules.aiGeneration.status === 'INCONCLUSIVE'
        ? 'warning'
        : 'passed';

    const manipSignalStatus: ForensicSignal['status'] = !visualAvailable || manipAssessment === 'UNAVAILABLE'
      ? 'unavailable'
      : imageModules.manipulation.status === 'INCONCLUSIVE' ||
          manipAssessment === 'INCONCLUSIVE' ||
          imageModules.manipulation.status === 'POSSIBLE_EDIT' ||
          manipAssessment === 'POSSIBLE_MANIPULATION' ||
          manipAssessment === 'POTENTIALLY_MISLEADING'
        ? 'warning'
        : 'passed';

    const provenanceSignalStatus: ForensicSignal['status'] =
      !provenance.metadataFound || (provenance.c2paFound && !provenance.c2paValidated) || (provenance.softwareTags.length > 0 && !provenance.exifFound)
        ? 'warning'
        : 'passed';

    const signals: ForensicSignal[] = [
      {
        name: 'Visual AI Generation Check',
        status: aiGenSignalStatus,
        detail: `${imageModules.aiGeneration.observations} (Visual assessment only; not a certified forensic detector.)`,
      },
      {
        name: 'Visual Manipulation & Compositing',
        status: manipSignalStatus,
        detail: imageModules.manipulation.observations,
      },
      {
        name: 'Metadata & Provenance Audit',
        status: provenanceSignalStatus,
        detail: provenance.summary,
      },
      {
        name: 'Reverse-Image Search',
        status: 'unavailable',
        detail: `${provenance.reverseSearchLabel} — Automated reverse-image lookup requires an external provider and is not configured.`,
      },
      {
        name: 'OCR & Multi-Claim Evidence Grounding',
        status: !ocrAvailable
          ? 'unavailable'
          : verdict === 'FALSE'
            ? 'failed'
            : verdict === 'TRUE'
              ? 'passed'
              : 'warning',
        detail: hasClaim
          ? `Extracted ${verifiableClaims.length} claim(s) (${imageModules.claimVerification.detectedLanguage || 'Multilingual'}). Overall Verdict: ${verdictLabel}.`
          : !ocrAvailable
            ? ocrFailureNotice || aiNotice || 'OCR text extraction was unavailable because Gemini Vision failed (no independent offline OCR engine is configured). File container metadata was audited.'
            : visionResult.extractedText
              ? `Text detected (${imageModules.claimVerification.detectedLanguage || 'Multilingual'}): "${visionResult.extractedText.slice(0, 100)}". No verifiable news claim detected.`
              : 'No verifiable claim or headline found in image.',
      },
    ];

    const explanation =
      hasClaim && evidenceSummary
        ? evidenceSummary
        : aiFailed
          ? `Vision AI analysis could not be completed (${aiNotice || 'service unavailable'}). Container metadata was audited.`
          : !ocrAvailable && visualAvailable
            ? `Visual scene: ${visionResult.imageDescription}. OCR text extraction was unavailable (${ocrFailureNotice || aiNotice || 'service error'}).`
            : visionResult.imageDescription
              ? visionResult.extractedText
                ? `Visual scene: ${visionResult.imageDescription}. Text detected: "${visionResult.extractedText.slice(0, 100)}". No verifiable factual claim or news caption was detected.`
                : `Visual scene: ${visionResult.imageDescription}. No verifiable factual claim or news caption was detected in this image.`
              : 'No verifiable factual claim or headline was detected in this image.';

    const claimLimitations = Array.from(
      new Set(processedClaims.map((c) => c.limitations).filter((x): x is string => Boolean(x)))
    );
    const evidenceLimitations = Array.from(
      new Set([
        'AI-generation and manipulation checks rely on visual inspection and are not cryptographic or laboratory forensics.',
        'Reverse-image search is NOT CONFIGURED.',
        ...claimLimitations,
        ...(aiNotice ? [aiNotice] : []),
      ])
    );

    const scanRecord = {
      id: 'scan_img_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      userEmail: cleanEmail,
      type: 'IMAGE' as const,
      timestamp: new Date().toISOString(),
      formattedDate: `Today, ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`,
      ...(typeof score === 'number' ? { score } : {}),
      ...(typeof confidence === 'number' ? { confidence } : {}),
      scoreUnavailableReason:
        typeof score !== 'number'
          ? 'VerifyAI reports separate image authenticity and evidence-grounded claim verdicts instead of arbitrary numerical percentages.'
          : undefined,
      verdict,
      verdictLabel,
      underlyingClaimVerdict: overallUnderlyingVerdict,
      underlyingClaimVerdictLabel: overallUnderlyingVerdictLabel,
      imageContextStatus: overallImageContextStatus,
      imageContextLabel: overallImageContextLabel,
      imageContextExplanation: overallImageContextExplanation,
      compoundVerdict,
      imageAuthenticity,
      imageAuthenticityLabel,
      claimStatus: detailedStatus,
      claimStatusLabel,
      detectedLanguage: visionResult.detectedLanguage || undefined,
      imageDescription: visionResult.imageDescription || 'Visual content overview',
      explainThisImage,
      timeline: claimTimeline,
      technicalDetails: {
        modelUsed,
        searchTimestamp: new Date().toISOString(),
        rawMimeType: mimeType,
        fileSizeKB: provenanceInspection.fileSizeKB,
        dimensions: resolvedDimensions,
      },
      preview: fileName,
      imageUrl: dataUrl,
      imageDimensions: resolvedDimensions,
      explanation,
      aiAnalysisStatus,
      aiNotice,
      partialFailure: isPartialVisionFailure,
      evidenceLimitations,
      signals,
      supportingEvidence,
      contradictingEvidence,
      contextualEvidence,
      sources: retrievedSources.slice(0, 3),
      imageModules,
    };

    // Await Firestore persistence (sanitizes raw dataUrl before saving to disk)
    await firestoreDB.addScanAsync(scanRecord as any);

    return scanRecord;
  },
};
