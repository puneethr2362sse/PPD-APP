export interface User {
  id: string;
  userId?: string;
  name: string;
  email: string;
  phone?: string;
  photoUrl?: string;
  authProvider?: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface UserStats {
  totalScans: number;
  realCount: number;
  fakeCount: number;
  unverifiedCount: number;
  trustRating: number;
}

export interface OTPState {
  email: string;
  code?: string;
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

export interface ForensicSignal {
  name: string;
  status: 'passed' | 'failed' | 'warning' | 'unavailable';
  score?: number;
  detail: string;
}

export interface VerifiedSource {
  name: string;
  title?: string;
  url?: string;
  domain?: string;
  pubDate?: string;
  reliability?: number;
  snippet?: string;
  contentInspected?: boolean;
  stance?: string;
}

export interface VerificationResult {
  id: string;
  userEmail: string;
  type: ScanType;
  timestamp: string;
  formattedDate: string;
  score?: number;
  scoreUnavailableReason?: string;
  verdict: VerificationVerdict;
  verdictLabel?: string;
  underlyingClaimVerdict?: VerificationVerdict;
  underlyingClaimVerdictLabel?: string;
  imageContextStatus?: string;
  imageContextLabel?: string;
  imageContextExplanation?: string;
  compoundVerdict?: string;
  imageAuthenticity?: string;
  imageAuthenticityLabel?: string;
  imageDescription?: string;
  claim?: string;
  originalClaim?: string;
  preview: string;
  fullContent?: string;
  imageUrl?: string;
  imagePreviewUnavailable?: boolean;
  imageDimensions?: { width: number; height: number };
  explanation: string;
  reasoning?: string;
  confidence?: number;
  aiAnalysisStatus?: string;
  aiNotice?: string;
  partialFailure?: boolean;
  evidenceLimitations?: string[];
  signals: ForensicSignal[];
  supportingEvidence?: VerifiedSource[];
  contradictingEvidence?: VerifiedSource[];
  contextualEvidence?: VerifiedSource[];
  sources?: VerifiedSource[];
  explainThisImage?: any;
  imageModules?: any;
  timeline?: any;
  claimStatus?: string;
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
