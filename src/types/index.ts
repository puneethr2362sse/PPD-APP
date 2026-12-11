export interface User {
  id: string; // Internal unique Firebase UID / database ID
  userId?: string; // User-chosen public User ID (e.g. puneeth123)
  name: string;
  email: string;
  phone?: string;
  photoUrl?: string;
  authProvider?: string;
  customDisplayName?: boolean;
  customPhoto?: boolean;
  createdAt: string;
  lastLoginAt: string;
}

export interface OTPState {
  email: string;
  code: string;
  expiresAt: number;
  purpose: 'login' | 'register';
  tempName?: string;
  tempUserId?: string;
  tempPhone?: string;
}

export type ScanType = 'TEXT' | 'IMAGE';

export type VerificationVerdict =
  | 'TRUE'
  | 'FALSE'
  | 'PARTLY_TRUE'
  | 'MISLEADING'
  | 'UNVERIFIED'
  | 'REAL'
  | 'FAKE';

export type VerificationVerdictLabel =
  | 'TRUE / SUPPORTED'
  | 'FALSE / CONTRADICTED'
  | 'PARTLY TRUE'
  | 'MISLEADING / OUT OF CONTEXT'
  | 'UNVERIFIED / INSUFFICIENT EVIDENCE'
  | "YES, IT'S TRUE"
  | "NO, IT'S NOT TRUE"
  | 'NOT ENOUGH EVIDENCE';

export type ImageAuthenticityVerdict =
  | 'LIKELY_AI_GENERATED'
  | 'POSSIBLE_AI_GENERATED'
  | 'LIKELY_GENUINE'
  | 'POSSIBLE_MANIPULATION'
  | 'NORMAL_DESIGN_EDITING'
  | 'INCONCLUSIVE'
  | 'UNAVAILABLE'
  // Legacy compatibility values
  | 'AUTHENTIC'
  | 'POSSIBLE_AI'
  | 'EDITED'
  | 'NOT_VERIFIED';

export type AIGenerationAssessmentResult =
  | 'LIKELY_AI_GENERATED'
  | 'POSSIBLE_AI_GENERATED'
  | 'LIKELY_GENUINE_PHOTOGRAPH'
  | 'DIGITAL_GRAPHIC_ILLUSTRATION'
  | 'INCONCLUSIVE'
  | 'UNAVAILABLE';

export type ManipulationAssessmentResult =
  | 'NORMAL_DESIGN_EDITING'
  | 'ORDINARY_ADJUSTMENTS'
  | 'POSSIBLE_MANIPULATION'
  | 'POTENTIALLY_MISLEADING'
  | 'CONFIRMED_MANIPULATION'
  | 'INCONCLUSIVE'
  | 'UNAVAILABLE';

export type TemporalClassification =
  | 'HISTORICAL_EVENT'
  | 'CURRENT_EVENT'
  | 'FUTURE_SCHEDULED'
  | 'PREDICTION_SPECULATION'
  | 'RUMOUR'
  | 'ANNOUNCEMENT'
  | 'OFFICIAL_CONFIRMATION'
  | 'UNKNOWN';

export type ConfirmationLevel =
  | 'OFFICIALLY_CONFIRMED'
  | 'REPORTED_NOT_CONFIRMED'
  | 'SCHEDULED_FUTURE'
  | 'PREDICTION_SPECULATION'
  | 'CONTRADICTED'
  | 'INSUFFICIENT_EVIDENCE';

export type StatementCategory =
  | 'DIRECT_QUESTION'
  | 'NEWS_CLAIM'
  | 'HISTORICAL_CLAIM'
  | 'CURRENT_EVENT'
  | 'PREDICTION'
  | 'FUTURE_SCHEDULED'
  | 'OPINION'
  | 'RUMOUR'
  | 'UNVERIFIABLE_STATEMENT'
  | 'FACTUAL_CLAIM';

export type AiAnalysisStatus =
  | 'SUCCESS'
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMIT_TRANSIENT'
  | 'TIMEOUT'
  | 'INVALID_API_KEY'
  | 'INVALID_RESPONSE'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'MODELS_UNAVAILABLE'
  | 'NO_API_KEY'
  | 'UNAVAILABLE'
  | 'SKIPPED';

export type EvidenceStance = 'SUPPORTING' | 'CONTRADICTING' | 'CONTEXTUAL' | 'UNRELATED';

export interface VerifiedSource {
  name: string;
  title?: string;
  url: string;
  domain?: string;
  pubDate?: string;
  headline?: string;
  reliability?: number;
  snippet?: string;
  /** Extracted page content used for verification; titles are metadata only. */
  evidenceText?: string;
  relevanceScore?: number;
  relevanceReason?: string;
  stance?: EvidenceStance;
  contentInspected?: boolean;
  matchedEntities?: string[];
  matchedPredicate?: boolean;
}

export interface ForensicSignal {
  name: string;
  status: 'passed' | 'failed' | 'warning' | 'unavailable';
  score?: number; // Optional; omitted when no defensible numerical metric exists
  detail: string;
}

export type ClaimClassificationStatus =
  | 'CURRENTLY_SUPPORTED'
  | 'HISTORICAL_OUTDATED'
  | 'OFFICIALLY_SCHEDULED_FUTURE'
  | 'PREDICTION_OR_SPECULATION'
  | 'RUMOUR_UNCONFIRMED'
  | 'FALSE_CONTRADICTED'
  | 'PARTLY_TRUE'
  | 'MISLEADING_WRONG_CONTEXT'
  | 'UNVERIFIED_INSUFFICIENT_EVIDENCE'
  | 'SUPPORTED'
  | 'CONTRADICTED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'NO_CLAIM_DETECTED';

export type ImageContextStatus =
  | 'ACCURATE_CONTEXT'
  | 'HISTORICAL_CONTEXT'
  | 'MISLEADING_OUT_OF_CONTEXT'
  | 'UNVERIFIED_CONTEXT';

export interface TimelineData {
  eventDate?: string;
  publicationDate?: string;
  imageDisplayedDate?: string;
  isHistoricalAsBreaking?: boolean;
  currentStatus?: string;
  temporalStatus?: 'past' | 'current' | 'future' | 'unknown';
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
}

export interface DetectedClaimVerification {
  id?: string;
  text: string;
  originalClaim?: string;
  cleanedClaim?: string;
  mergedVariants?: string[];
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
  detectedLanguage?: string;
  temporalContext?: 'past' | 'current' | 'future' | 'unknown';
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
  verdict?: VerificationVerdict;
  verdictLabel?: string;
  underlyingClaimVerdict?: VerificationVerdict;
  underlyingClaimVerdictLabel?: string;
  imageContextStatus?: ImageContextStatus;
  imageContextLabel?: string;
  imageContextExplanation?: string;
  statusLabel?: string;
  claimStatus?: ClaimClassificationStatus;
  explanation?: string;
  supportingEvidence?: VerifiedSource[];
  contradictingEvidence?: VerifiedSource[];
  contextualEvidence?: VerifiedSource[];
  sources?: VerifiedSource[];
  timeline?: TimelineData;
  limitations?: string;
  aiAnalysisStatus?: AiAnalysisStatus;
}

export interface ExplainThisImageOverview {
  visualSummary: string;
  sceneType:
    | 'SCREENSHOT'
    | 'PHOTOGRAPH'
    | 'POSTER'
    | 'INFOGRAPHIC'
    | 'DOCUMENT'
    | 'NEWS_IMAGE'
    | 'MEME'
    | 'DIGITAL_ART'
    | 'OTHER';
  objectsAndSubjects: string[];
  context: string;
  uncertaintyNote?: string;
}

export interface ExplainThisImageText {
  originalText: string;
  cleanedReadableText: string;
  detectedLanguage: string;
  importantHeadlines: string[];
  captions?: string[];
  articleSummaries?: string[];
  decorativeText?: string[];
  detectedDates: string[];
  isIncomplete: boolean;
  extractionNote?: string;
}

export interface ExplainThisImage {
  overview: ExplainThisImageOverview;
  extractedText: ExplainThisImageText;
  claimsDetected: DetectedClaimVerification[];
  noClaimExplanation?: string;
}

export interface ImageAnalysisModules {
  imageDescription?: string;
  explainThisImage?: ExplainThisImage;
  // Module 1: AI-generated image assessment
  aiGeneration: {
    status:
      | 'INCONCLUSIVE'
      | 'POSSIBLE_AI'
      | 'UNLIKELY_AI'
      | 'LIKELY_AI'
      | 'LIKELY_REAL'
      | 'DIGITAL_GRAPHIC'
      | 'UNCERTAIN'
      | 'UNAVAILABLE';
    assessment?: AIGenerationAssessmentResult;
    label: string;
    observations: string;
    conclusion?: string;
    limitations: string;
    visualCategory?: 'LIKELY_AI' | 'LIKELY_REAL' | 'DIGITAL_GRAPHIC' | 'UNCERTAIN';
    available?: boolean;
  };
  // Module 2: Image manipulation assessment
  manipulation: {
    status:
      | 'INCONCLUSIVE'
      | 'POSSIBLE_EDIT'
      | 'NO_VISIBLE_EDITS'
      | 'NORMAL_DESIGN'
      | 'ORDINARY_EDITING'
      | 'POTENTIALLY_MISLEADING'
      | 'CONFIRMED_MANIPULATION'
      | 'UNAVAILABLE';
    assessment?: ManipulationAssessmentResult;
    label: string;
    observations: string;
    conclusion?: string;
    limitations: string;
    manipulationCategory?:
      | 'NORMAL_DESIGN'
      | 'ORDINARY_EDITING'
      | 'POTENTIALLY_MISLEADING'
      | 'CONFIRMED_MANIPULATION'
      | 'NO_VISIBLE_EDITS';
    available?: boolean;
  };
  // Module 3: Source and provenance verification
  provenance: {
    dimensions?: { width: number; height: number };
    format?: string;
    fileSizeKB?: number;
    fileSizeBytes?: number;
    metadataFound: boolean;
    exifFound?: boolean;
    xmpFound?: boolean;
    c2paFound?: boolean;
    c2paValidated?: boolean;
    exifDetails?: Record<string, string>;
    softwareTags?: string[];
    reverseSearchStatus: 'NOT_CONFIGURED';
    reverseSearchLabel?: string;
    summary: string;
    limitations?: string;
  };
  // Module 4: Image-based claim and news verification (multilingual OCR + web search)
  claimVerification: {
    extractedText?: string;
    cleanedReadableText?: string;
    detectedLanguage?: string;
    importantHeadlines?: string[];
    captions?: string[];
    articleSummaries?: string[];
    decorativeText?: string[];
    detectedDates?: string[];
    isExtractionIncomplete?: boolean;
    extractionNote?: string;
    extractedClaim?: string;
    status: ClaimClassificationStatus;
    detailedStatus?: ClaimClassificationStatus;
    statusLabel?: string;
    label: string;
    evidenceSummary: string;
    underlyingClaimVerdict?: VerificationVerdict;
    underlyingClaimVerdictLabel?: string;
    imageContextStatus?: ImageContextStatus;
    imageContextLabel?: string;
    imageContextExplanation?: string;
    timeline?: TimelineData;
    supportingEvidence?: VerifiedSource[];
    contradictingEvidence?: VerifiedSource[];
    contextualEvidence?: VerifiedSource[];
    sources: VerifiedSource[];
    claims?: DetectedClaimVerification[];
    limitations?: string;
  };
}

export interface VerificationResult {
  id: string;
  userEmail: string;
  type: ScanType;
  timestamp: string; // ISO string
  formattedDate: string; // e.g. "Today, 10:30 PM"
  /** Optional numerical score; omitted when no defensible quantitative scoring exists. */
  score?: number;
  scoreUnavailableReason?: string;
  verdict: VerificationVerdict;
  verdictLabel?: VerificationVerdictLabel | string;
  underlyingClaimVerdict?: VerificationVerdict;
  underlyingClaimVerdictLabel?: string;
  imageContextStatus?: ImageContextStatus;
  imageContextLabel?: string;
  imageContextExplanation?: string;
  compoundVerdict?: string;
  imageAuthenticity?: ImageAuthenticityVerdict;
  imageAuthenticityLabel?: string;
  claimStatus?: ClaimClassificationStatus;
  claimStatusLabel?: string;
  detectedLanguage?: string;
  statementType?: StatementCategory;
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
  imageDescription?: string;
  explainThisImage?: ExplainThisImage;
  timeline?: TimelineData;
  technicalDetails?: {
    modelUsed?: string;
    searchTimestamp?: string;
    rawMimeType?: string;
    fileSizeKB?: number;
    dimensions?: { width: number; height: number };
  };
  claim?: string;
  originalClaim?: string;
  preview: string; // Text snippet or image title
  fullContent?: string;
  imageUrl?: string;
  imagePreviewUnavailable?: boolean;
  imageDimensions?: { width: number; height: number };
  explanation: string;
  reasoning?: string;
  /** Optional confidence metric; omitted when no defensible probability exists. */
  confidence?: number;
  directAnswer?: string;
  queryType?: 'question' | 'claim' | string;
  isLiveWebVerified?: boolean;
  searchTimestamp?: string;
  aiAnalysisStatus?: AiAnalysisStatus;
  aiNotice?: string;
  partialFailure?: boolean;
  evidenceLimitations?: string[];
  signals: ForensicSignal[];
  supportingEvidence?: VerifiedSource[];
  contradictingEvidence?: VerifiedSource[];
  contextualEvidence?: VerifiedSource[];
  sources?: Array<Partial<VerifiedSource> & { name: string }>;
  imageModules?: ImageAnalysisModules;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  category: string;
  timeAgo: string;
  summary: string;
  link?: string;
  pubDate?: string;
  verifiedVerdict?: VerificationVerdict;
  score?: number;
  claimText: string;
  imageUrl?: string;
  tags?: string[];
}
