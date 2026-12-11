import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { geminiClient } from './geminiClient.js';
import {
  analyzeRetrievedLiveEvidence,
  calculateSourceReliability,
  classifyStatementAndTemporal,
  cleanSearchQuery,
  decodeHtmlEntities,
  detectInputLanguage,
  expandMultilingualKeywords,
  extractClaimComponents,
  extractDomain,
  extractEntities,
  extractProposition,
  searchDDG,
  searchGoogleNews,
  searchWikipediaWithSummary,
  type LanguageDetectionResult,
  type RealtimeVerificationOutput,
} from './realtimeVerifier.js';
import type {
  AiAnalysisStatus,
  ClaimClassificationStatus,
  ConfirmationLevel,
  EvidenceStance,
  ImageContextStatus,
  TemporalClassification,
  TimelineData,
  VerifiedSource,
  VerificationVerdict,
  VerificationVerdictLabel,
} from '../../src/types/index.js';

export interface ImageClaimContext {
  extractedText?: string;
  cleanedReadableText?: string;
  importantHeadlines?: string[];
  detectedDates?: string[];
  decorativeText?: string[];
  sceneType?: string;
  visualContext?: string;
  skipAi?: boolean;
}

const imageContextStorage = new AsyncLocalStorage<ImageClaimContext>();

export function runWithImageClaimContext<T>(ctx: ImageClaimContext, fn: () => Promise<T>): Promise<T> {
  return imageContextStorage.run(ctx, fn);
}

export function getActiveImageClaimContext(): ImageClaimContext | undefined {
  return imageContextStorage.getStore();
}

export interface RawImageClaimCandidate {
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
  mergedVariants?: string[];
}

export interface ImageClaimVerificationResult extends RealtimeVerificationOutput {
  underlyingClaimVerdict?: VerificationVerdict;
  underlyingClaimVerdictLabel?: string;
  imageContextStatus?: ImageContextStatus;
  imageContextLabel?: string;
  imageContextExplanation?: string;
  timeline?: TimelineData;
}

const DECORATIVE_CHROME_REGEX =
  /^(?:breaking(?:\s+news)?|just\s+in|latest(?:\s+news|\s+updates?)?|live(?:\s+updates?)?|exclusive|flash(?:\s+news)?|news\s+alert|alert|watch(?:\s+live|\s+now)?|read\s+more|click\s+here|subscribe(?:\s+now)?|follow\s+us|share|like\s+and\s+share|file\s+photo|courtesy(?:\s*:\s*.*)?|source(?:\s*:\s*.*)?|advertisement|sponsored|scroll\s+down|swipe\s+left|trending(?:\s+now)?|viral(?:\s+post)?|తెలుగు\s+వార్తలు|తాజా\s+వార్తలు|బ్రేకింగ్\s+న్యూస్|ताज़ा\s+खबर|ब्रेकिंग\s+न्यूज़|பிரேக்கிங்\s+நியூஸ்)$/i;

const STANDALONE_DATE_REGEX =
  /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?:\d{1,2}[-/.\s]+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{2,4})?(?:\s+\d{1,2}:\d{2}(?:\s*(?:am|pm))?(?:\s*(?:ist|utc|gmt))?)?$|^(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4})(?:\s+\d{1,2}:\d{2}(?:\s*(?:am|pm))?(?:\s*(?:ist|utc|gmt))?)?$|^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?(?:\s*(?:ist|utc|gmt))?)$/i;

const DANGLING_END_WORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from',
  'and', 'or', 'but', 'that', 'which', 'who', 'whom', 'whose', 'as', 'into',
  'about', 'after', 'before', 'between', 'during', 'under', 'over', 'is', 'was',
  'are', 'were', 'has', 'have', 'had', 'will', 'would', 'should', 'could',
]);

const CLAIM_PREFIX_REGEX =
  /^(?:breaking(?:\s+news)?|just\s+in|latest(?:\s+news)?|exclusive|flash|live(?:\s+update)?|update|alert|watch|fact\s+check|rumou?r)\s*[:\-–—|]\s*/i;

const CLAIM_FILLER_TOKENS = new Set([
  'the', 'a', 'an', 'is', 'was', 'are', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as', 'that', 'this', 'these', 'those',
  'and', 'or', 'but', 'it', 'its', 'his', 'her', 'their', 'our', 'your',
  'breaking', 'news', 'latest', 'update', 'updates', 'report', 'reports', 'reported', 'reportedly',
  'veteran', 'legendary', 'famous', 'renowned', 'noted', 'popular', 'star', 'eminent', 'senior',
  'industrialist', 'businessman', 'tycoon', 'leader', 'cricketer', 'player', 'actor', 'politician',
  'official', 'officially', 'today', 'now', 'currently', 'just', 'age', 'aged', 'old', 'years',
]);

const PREDICATE_SYNONYM_GROUPS: Record<string, string[]> = {
  die: ['die', 'died', 'dies', 'dead', 'death', 'demise', 'passed away', 'passes away', 'pass away', 'passed on', 'breathed his last', 'breathed her last', 'no more', 'obituary', 'funeral', 'condolences', 'chanipoyaru', 'chanipoyadu', 'maraninchadu', 'maranincharu', 'mrutyuvu', 'మరణం', 'మరణించారు', 'నిధనం', 'மரணம்', 'निधन'],
  appoint: ['appoint', 'appointed', 'named', 'name', 'becomes', 'became', 'become', 'elected', 'selected', 'chosen', 'take over', 'takes over', 'took over', 'leads', 'leading', 'new', 'niyamimpabaddaru', 'niyamakamu', 'ennukobaddaru'],
  captain: ['captain', 'skipper', 'captaincy', 'skippers', 'leadership'],
  announce: ['announce', 'announced', 'announces', 'announcement', 'declare', 'declared', 'declares', 'confirmed', 'confirms', 'unveiled', 'prakatana', 'prakatincharu', 'prakatinchindi'],
  launch: ['launch', 'launched', 'launches', 'liftoff', 'blast off', 'blasted off'],
  land: ['land', 'landed', 'lands', 'landing', 'touchdown', 'touched down'],
  ban: ['ban', 'banned', 'bans', 'prohibit', 'prohibited', 'abolish', 'abolished', 'demonetise', 'demonetised', 'demonetized', 'curfew', 'nishedham', 'nishedhincharu', 'raddu'],
  win: ['win', 'won', 'wins', 'victory', 'champion', 'champions', 'title', 'gelichindi', 'gelichadu', 'gelicharu'],
  flood: ['flood', 'floods', 'flooding', 'submerged', 'inundated', 'deluge', 'heavy rain', 'cyclone', 'varadalu', 'varshalu', 'bhaari varshalu', 'వరదలు', 'వర్షాలు'],
  protest: ['protest', 'protests', 'rally', 'agitation', 'demonstration', 'march'],
};

const PREDICATE_TOKEN_TO_CANONICAL = new Map<string, string>();
for (const [canon, variants] of Object.entries(PREDICATE_SYNONYM_GROUPS)) {
  for (const v of variants) {
    PREDICATE_TOKEN_TO_CANONICAL.set(v.toLowerCase(), canon);
  }
}

const ABBREVIATION_EXPANSIONS: Record<string, string> = {
  dc: 'delhi capitals',
  rcb: 'royal challengers bengaluru',
  csk: 'chennai super kings',
  mi: 'mumbai indians',
  srh: 'sunrisers hyderabad',
  kkr: 'kolkata knight riders',
  rr: 'rajasthan royals',
  pbks: 'punjab kings',
  lsg: 'lucknow super giants',
  gt: 'gujarat titans',
  pm: 'prime minister',
  cm: 'chief minister',
  ipl: 'indian premier league',
  rbi: 'reserve bank of india',
  isro: 'indian space research organisation',
  who: 'world health organization',
};

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface ParsedLooseDate {
  raw: string;
  year: number;
  month?: number;
  day?: number;
  approxDaysSinceEpoch: number;
  formatted: string;
}

const MONTH_NAMES = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function parseLooseDate(input?: string | null): ParsedLooseDate | undefined {
  if (!input || typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed) return undefined;

  // 1. ISO date: 2024-10-09 or 2026-12-10
  const iso = trimmed.match(/\b(19\d{2}|20\d{2})[-/](\d{1,2})(?:[-/](\d{1,2}))?\b/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = iso[3] ? Number(iso[3]) : undefined;
    if (month >= 1 && month <= 12 && (!day || (day >= 1 && day <= 31))) {
      const approxDaysSinceEpoch = year * 365.25 + (month - 1) * 30.44 + (day || 15);
      return {
        raw: trimmed,
        year,
        month,
        day,
        approxDaysSinceEpoch,
        formatted: day ? `${MONTH_NAMES[month]} ${day}, ${year}` : `${MONTH_NAMES[month]} ${year}`,
      };
    }
  }

  // 2. Numeric DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/\b(\d{1,2})[-/](\d{1,2})[-/](19\d{2}|20\d{2})\b/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = Number(dmy[3]);
    const month = second <= 12 ? second : first <= 12 ? first : 0;
    const day = second <= 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const approxDaysSinceEpoch = year * 365.25 + (month - 1) * 30.44 + day;
      return {
        raw: trimmed,
        year,
        month,
        day,
        approxDaysSinceEpoch,
        formatted: `${MONTH_NAMES[month]} ${day}, ${year}`,
      };
    }
  }

  // 3. Day Month Year (e.g. "9 October 2024", "10 Dec 2026") — check before Month+Year-only!
  const dMy = trimmed.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+(19\d{2}|20\d{2})\b/i
  );
  if (dMy) {
    const day = Number(dMy[1]);
    const month = MONTH_MAP[dMy[2].toLowerCase()];
    const year = Number(dMy[3]);
    if (month && day >= 1 && day <= 31) {
      const approxDaysSinceEpoch = year * 365.25 + (month - 1) * 30.44 + day;
      return {
        raw: trimmed,
        year,
        month,
        day,
        approxDaysSinceEpoch,
        formatted: `${MONTH_NAMES[month]} ${day}, ${year}`,
      };
    }
  }

  // 4. Month [Day,] Year (e.g. "December 10, 2026", "Oct 9, 2024", "October 2024")
  const mdy = trimmed.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(19\d{2}|20\d{2})\b/i
  );
  if (mdy) {
    const month = MONTH_MAP[mdy[1].toLowerCase()];
    const day = mdy[2] ? Number(mdy[2]) : undefined;
    const year = Number(mdy[3]);
    if (month) {
      const approxDaysSinceEpoch = year * 365.25 + (month - 1) * 30.44 + (day || 15);
      return {
        raw: trimmed,
        year,
        month,
        day,
        approxDaysSinceEpoch,
        formatted: day ? `${MONTH_NAMES[month]} ${day}, ${year}` : `${MONTH_NAMES[month]} ${year}`,
      };
    }
  }

  // 5. Year only (e.g. "1969", "2024")
  const yr = trimmed.match(/\b(19\d{2}|20\d{2})\b/);
  if (yr) {
    const year = Number(yr[1]);
    return {
      raw: trimmed,
      year,
      approxDaysSinceEpoch: year * 365.25 + 182,
      formatted: String(year),
    };
  }

  return undefined;
}

export function stripClaimPrefix(text: string): string {
  let out = (text || '').trim();
  while (CLAIM_PREFIX_REGEX.test(out)) {
    out = out.replace(CLAIM_PREFIX_REGEX, '').trim();
  }
  return out
    .replace(/\s*\|\s*(?:breaking|live|watch|read\s+more).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isStandaloneDateOrTime(text: string): boolean {
  const cleaned = stripClaimPrefix(text).replace(/[|•·\-–—]+/g, ' ').trim();
  if (!cleaned) return true;
  if (STANDALONE_DATE_REGEX.test(cleaned)) return true;
  // Also reject pure "Published: Dec 10, 2026" or "Date: 10 Dec 2026"
  if (/^(?:date|dated|published|updated|on|time)\s*[:-]?\s*/i.test(cleaned)) {
    const rest = cleaned.replace(/^(?:date|dated|published|updated|on|time)\s*[:-]?\s*/i, '').trim();
    if (STANDALONE_DATE_REGEX.test(rest)) return true;
  }
  return false;
}

export function isDecorativeOrUiChrome(text: string, decorativeList: string[] = []): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  if (DECORATIVE_CHROME_REGEX.test(trimmed)) return true;
  if (DECORATIVE_CHROME_REGEX.test(stripClaimPrefix(trimmed))) return true;
  if (/^[@#][A-Za-z0-9_.-]+$/.test(trimmed)) return true;
  if (decorativeList.some((d) => d.trim().toLowerCase() === trimmed.toLowerCase())) return true;
  return false;
}

export function isIncompleteFragment(text: string): boolean {
  const cleaned = stripClaimPrefix(text);
  if (!cleaned) return true;
  if (isStandaloneDateOrTime(cleaned)) return true;

  const hasNonLatin = /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]/.test(cleaned);
  const words = cleaned
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  // Truncated trailing ellipsis with too little context
  if (/(\.\.\.|…)\s*$/.test(cleaned) && words.length < 6) {
    return true;
  }

  // Ends on a dangling preposition/article/auxiliary verb
  if (words.length > 0 && words.length < 10) {
    const lastWord = words[words.length - 1].toLowerCase();
    if (DANGLING_END_WORDS.has(lastWord)) {
      return true;
    }
  }

  // Must have minimum length / token substance
  if (hasNonLatin) {
    return words.length < 2 || cleaned.length < 10;
  }

  if (words.length < 3 || cleaned.length < 14) {
    return true;
  }

  // Check if it is only a bare noun/entity label with no assertion/predicate/number
  const meaningfulNonFiller = words.filter((w) => !CLAIM_FILLER_TOKENS.has(w.toLowerCase()));
  if (meaningfulNonFiller.length < 2) {
    return true;
  }

  return false;
}

function normalizeTextForClaimComparison(text: string): {
  tokens: string[];
  tokenSet: Set<string>;
  entities: string[];
  canonPredicates: Set<string>;
} {
  let cleaned = stripClaimPrefix(text)
    .toLowerCase()
    // Strip trailing dates like "- December 10, 2026"
    .replace(
      /(?:[-–—|,]\s*)?(?:\d{1,2}\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{2,4})?/gi,
      ' '
    )
    .replace(/\b(?:passed\s+away|passes\s+away|pass\s+away|breathed\s+(?:his|her)\s+last|no\s+more)\b/g, ' die ')
    .replace(/\b(?:appointed\s+as|named\s+as|took\s+over\s+as|sworn\s+in\s+as)\b/g, ' appoint ');

  for (const [abbr, full] of Object.entries(ABBREVIATION_EXPANSIONS)) {
    cleaned = cleaned.replace(new RegExp(`\\b${abbr}\\b`, 'gi'), full);
  }

  const rawWords = cleaned
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const tokens: string[] = [];
  const canonPredicates = new Set<string>();
  for (const w of rawWords) {
    if (CLAIM_FILLER_TOKENS.has(w)) continue;
    const canon = PREDICATE_TOKEN_TO_CANONICAL.get(w);
    if (canon) {
      canonPredicates.add(canon);
      tokens.push(canon);
    } else {
      tokens.push(w);
    }
  }

  const rawEntities = extractEntities(stripClaimPrefix(text))
    .map((e) => e.toLowerCase())
    .filter((e) => !/^\d+$/.test(e) && !CLAIM_FILLER_TOKENS.has(e) && !/[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]/.test(e));
  return {
    tokens,
    tokenSet: new Set(tokens),
    entities: Array.from(new Set(rawEntities)),
    canonPredicates,
  };
}

export function areClaimsSubstantiallyEquivalent(a: string, b: string): boolean {
  const normA = stripClaimPrefix(a).toLowerCase();
  const normB = stripClaimPrefix(b).toLowerCase();
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const repA = normalizeTextForClaimComparison(a);
  const repB = normalizeTextForClaimComparison(b);

  if (repA.tokenSet.size === 0 || repB.tokenSet.size === 0) return false;

  let intersection = 0;
  for (const tok of repA.tokenSet) {
    if (repB.tokenSet.has(tok)) intersection++;
  }

  const minSize = Math.min(repA.tokenSet.size, repB.tokenSet.size);
  const unionSize = new Set([...repA.tokenSet, ...repB.tokenSet]).size;
  const containment = intersection / minSize;
  const jaccard = intersection / unionSize;

  // Check entity compatibility: if both claims have entities, differing entities (e.g. "Axar Patel" vs "KL Rahul" or "LSG" vs "Delhi Capitals") must NOT merge
  const expandEnt = (e: string) => ABBREVIATION_EXPANSIONS[e] || e;
  const entsA = Array.from(new Set(repA.entities.map(expandEnt)));
  const entsB = Array.from(new Set(repB.entities.map(expandEnt)));
  if (entsA.length > 0 && entsB.length > 0) {
    const matchCountA = entsA.filter((ea) => entsB.some((eb) => ea === eb || ea.includes(eb) || eb.includes(ea))).length;
    const matchCountB = entsB.filter((eb) => entsA.some((ea) => ea === eb || ea.includes(eb) || eb.includes(ea))).length;
    if (matchCountA === 0 || matchCountB === 0) return false;
    if (matchCountA < entsA.length && matchCountB < entsB.length) return false;
  }

  // Check for conflicting numerical figures (e.g., "100 crore on day 1" vs "75 crore on day 1")
  const numsA = new Set((a.match(/\b\d+(?:[.,]\d+)?\b/g) || []).filter((n) => !/^(19|20)\d{2}$/.test(n)));
  const numsB = new Set((b.match(/\b\d+(?:[.,]\d+)?\b/g) || []).filter((n) => !/^(19|20)\d{2}$/.test(n)));
  if (numsA.size > 0 && numsB.size > 0) {
    const allMatch =
      numsA.size === numsB.size && [...numsA].every((n) => numsB.has(n));
    if (!allMatch) return false;
  }

  if (containment >= 0.75) return true;
  if (jaccard >= 0.6) return true;

  // Same entity + same canonical predicate + high overlap
  const predOverlap = [...repA.canonPredicates].some((p) => repB.canonPredicates.has(p));
  if (predOverlap && containment >= 0.65) return true;

  return false;
}

function chooseBestClaimText(a: string, b: string): string {
  const cleanA = stripClaimPrefix(a);
  const cleanB = stripClaimPrefix(b);
  // Prefer non-truncated, clearer, slightly more informative claim without breaking-news prefixes
  const score = (s: string, raw: string) => {
    let sc = s.length;
    if (CLAIM_PREFIX_REGEX.test(raw)) sc -= 10;
    if (/(\.\.\.|…)$/.test(s)) sc -= 30;
    return sc;
  };
  return score(cleanA, a) >= score(cleanB, b) ? cleanA : cleanB;
}

export function prepareImageClaimsForVerification(params: {
  rawClaims: RawImageClaimCandidate[];
  factualClaim?: string;
  contentType?: string;
  hasFactualClaim?: boolean;
  decorativeText?: string[];
}): RawImageClaimCandidate[] {
  const decorativeList = params.decorativeText || [];
  const merged: RawImageClaimCandidate[] = [];

  const allCandidates: RawImageClaimCandidate[] = [...params.rawClaims];
  if (params.hasFactualClaim && params.factualClaim?.trim()) {
    allCandidates.unshift({
      text: params.factualClaim.trim(),
      type: (params.contentType as RawImageClaimCandidate['type']) || 'FACTUAL_CLAIM',
      isVerifiable: true,
    });
  }

  for (const candidate of allCandidates) {
    const rawText = (candidate?.text || '').trim();
    if (!rawText) continue;

    // Filter decorative chrome & standalone dates completely
    if (isDecorativeOrUiChrome(rawText, decorativeList) || isStandaloneDateOrTime(rawText)) {
      continue;
    }

    const cleanedText = stripClaimPrefix(rawText);
    if (!cleanedText) continue;

    // Incomplete fragments are never verified as factual claims
    const fragment = isIncompleteFragment(cleanedText);
    if (fragment && candidate.isVerifiable) {
      // Skip tiny/incomplete fragments rather than sending them for web verification
      continue;
    }

    const existingIdx = merged.findIndex((m) => areClaimsSubstantiallyEquivalent(m.text, cleanedText));
    if (existingIdx >= 0) {
      const existing = merged[existingIdx];
      const preferred = chooseBestClaimText(existing.text, rawText);
      const variants = new Set(existing.mergedVariants || [existing.text]);
      variants.add(rawText);
      if (cleanedText !== preferred) variants.add(cleanedText);
      existing.text = preferred;
      existing.isVerifiable = existing.isVerifiable || Boolean(candidate.isVerifiable);
      existing.mergedVariants = Array.from(variants);
      if (!existing.temporalContext && candidate.temporalContext) {
        existing.temporalContext = candidate.temporalContext;
      }
    } else {
      merged.push({
        text: cleanedText,
        type: candidate.type || 'FACTUAL_CLAIM',
        isVerifiable: fragment ? false : typeof candidate.isVerifiable === 'boolean' ? candidate.isVerifiable : true,
        temporalContext: candidate.temporalContext,
        mergedVariants: rawText !== cleanedText ? [rawText] : undefined,
      });
    }
  }

  return merged;
}

// ─── Strict Claim-Specific Source Relevance Scoring ───────────────────────────

interface ImageClaimProfile {
  claim: string;
  entities: string[];
  multiWordEntities: string[][];
  singleEntities: string[];
  topicTokens: string[];
  predicateConcepts: string[];
  years: string[];
}

function buildClaimProfile(claim: string, lang: LanguageDetectionResult): ImageClaimProfile {
  const expanded = expandMultilingualKeywords(claim, lang);
  const isIndicToken = (s: string) => /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]/.test(s);
  const rawEntities = extractEntities(claim);
  const expandedEntities = extractEntities(expanded);
  const allEntities = Array.from(new Set([...rawEntities, ...expandedEntities])).filter(
    (e) => !/^\d+$/.test(e) && !CLAIM_FILLER_TOKENS.has(e.toLowerCase()) && !isIndicToken(e)
  );

  const multiWordEntities: string[][] = [];
  const singleEntities: string[] = [];

  for (const ent of allEntities) {
    const parts = ent
      .toLowerCase()
      .split(/\s+/)
      .filter((p) => p.length >= 2 && !/^(the|of|and|for|in|at|on)$/i.test(p) && !/^\d+$/.test(p));
    if (parts.length >= 2) {
      multiWordEntities.push(parts);
    } else if (parts.length === 1) {
      singleEntities.push(parts[0]);
    }
  }

  const entityTokensSet = new Set([
    ...multiWordEntities.flat(),
    ...singleEntities,
  ]);

  const comp = extractClaimComponents(expanded || claim);
  const topicWords = (expanded || claim)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        !CLAIM_FILLER_TOKENS.has(w) &&
        !entityTokensSet.has(w) &&
        !/^(19|20)\d{2}$/.test(w)
    );

  const predicateConcepts = new Set<string>();
  const lower = (expanded || claim).toLowerCase();
  for (const [canon, variants] of Object.entries(PREDICATE_SYNONYM_GROUPS)) {
    if (variants.some((v) => lower.includes(v.toLowerCase()))) {
      for (const v of variants) predicateConcepts.add(v.toLowerCase());
      predicateConcepts.add(canon);
    }
  }
  if (comp.actionPredicate) predicateConcepts.add(comp.actionPredicate.toLowerCase());
  if (comp.roleAssertion?.role) predicateConcepts.add(comp.roleAssertion.role.toLowerCase());

  return {
    claim,
    entities: allEntities,
    multiWordEntities,
    singleEntities,
    topicTokens: Array.from(new Set(topicWords)),
    predicateConcepts: Array.from(predicateConcepts),
    years: comp.temporalValues.filter((v) => /^(19|20)\d{2}$/.test(v)),
  };
}

export interface SourceRelevanceEvaluation {
  isRelevant: boolean;
  relevanceScore: number;
  matchedEntities: string[];
  matchedPredicate: boolean;
  relevanceReason: string;
}

export function evaluateSourceRelevanceForImageClaim(
  source: VerifiedSource,
  claim: string,
  lang?: LanguageDetectionResult
): SourceRelevanceEvaluation {
  const detectedLang = lang || detectInputLanguage(claim);
  const profile = buildClaimProfile(claim, detectedLang);

  const title = (source.headline || source.title || source.name || '').toLowerCase();
  const snippet = (source.snippet || '').toLowerCase();
  const body = (source.evidenceText || '').toLowerCase();
  const combined = `${title} ${snippet} ${body}`.trim();

  if (!combined) {
    return {
      isRelevant: false,
      relevanceScore: 0,
      matchedEntities: [],
      matchedPredicate: false,
      relevanceReason: 'Empty source text.',
    };
  }

  // 1. Strict Subject / Entity Matching
  // For multi-word entities (e.g. "Ratan Tata", "Delhi Capitals", "KL Rahul"),
  // ALL significant parts of the entity must appear (so "Tata Communications" never matches "Ratan Tata").
  const matchedEntities: string[] = [];
  for (const parts of profile.multiWordEntities) {
    const phrase = parts.join(' ');
    const hasPhrase = combined.includes(phrase);
    const hasAllParts = parts.every((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(combined) || (p.length >= 4 && combined.includes(p)));
    // Also support common acronym if applicable (e.g. "Delhi Capitals" -> "dc" only if "delhi" or "capitals" or ipl context)
    if (hasPhrase || hasAllParts) {
      matchedEntities.push(parts.join(' '));
    }
  }

  const roleEquivalentMap: Record<string, string[]> = {
    pm: ['prime minister', 'government', 'centre', 'central government', 'pmo'],
    'prime minister': ['pm', 'government', 'centre', 'central government', 'pmo'],
    cm: ['chief minister', 'state government', 'government'],
    'chief minister': ['cm', 'state government', 'government'],
  };

  for (const single of profile.singleEntities) {
    // Skip single token if it is already covered as a subset of a multi-word entity that failed to match
    const isPartOfFailedMultiWord =
      profile.multiWordEntities.some((parts) => parts.includes(single)) &&
      !matchedEntities.some((m) => m.includes(single));
    if (isPartOfFailedMultiWord) continue;

    const alreadyCovered = matchedEntities.some((m) => m.includes(single));
    if (alreadyCovered) continue;

    const eqTerms = roleEquivalentMap[single] || [];
    if (
      (single.length >= 2 && combined.includes(single)) ||
      eqTerms.some((t) => combined.includes(t))
    ) {
      matchedEntities.push(single);
    }
  }

  // Also check roleEquivalentMap for multi-word role entities like "Prime Minister"
  if (matchedEntities.length === 0) {
    for (const parts of profile.multiWordEntities) {
      const phrase = parts.join(' ');
      const eqTerms = roleEquivalentMap[phrase] || [];
      if (eqTerms.some((t) => combined.includes(t))) {
        matchedEntities.push(phrase);
      }
    }
  }

  const entityMatchGroupCount = (() => {
    // Collapse synonymous abbreviation + expansion (e.g. "PM" & "Prime Minister", "DC" & "Delhi Capitals")
    const expandedToKey = (ent: string) => ABBREVIATION_EXPANSIONS[ent] || ent;
    const distinctKeys = new Set<string>();
    for (const parts of profile.multiWordEntities) distinctKeys.add(parts.join(' '));
    for (const s of profile.singleEntities) {
      if (!profile.multiWordEntities.some((parts) => parts.includes(s))) {
        distinctKeys.add(expandedToKey(s));
      }
    }
    return distinctKeys.size;
  })();

  const totalEntityTargets = entityMatchGroupCount;

  const isRoleTitleOnlyClaim =
    totalEntityTargets > 0 &&
    profile.entities.every((e) => /^(?:pm|prime minister|cm|chief minister|president|minister|government)$/i.test(e));

  const isAccreditedFactCheckDebunk =
    /\b(?:fact.?check|pib\.gov\.in|altnews|boomlive|snopes|politifact|afp|reuters)\b/i.test(`${source.name} ${source.url}`) &&
    /\b(?:fake|false|hoax|debunk|misleading|untrue|fabricated|no such)\b/i.test(combined);

  if (totalEntityTargets > 0 && matchedEntities.length === 0) {
    // Allow accredited fact-checks debunking a role-title claim's core event/topic (e.g. PIB Fact Check on "PM announces national curfew")
    const preTopicHits = profile.topicTokens.filter((t) => combined.includes(t) || (t.length >= 6 && combined.includes(t.slice(0, t.length - 2))));
    if (!(isRoleTitleOnlyClaim && isAccreditedFactCheckDebunk && preTopicHits.length >= 2)) {
      return {
        isRelevant: false,
        relevanceScore: 0,
        matchedEntities: [],
        matchedPredicate: false,
        relevanceReason: `Unrelated subject: source does not match primary claim entity (${profile.entities.join(', ')}).`,
      };
    }
    matchedEntities.push(...profile.entities.map((e) => e.toLowerCase()));
  }

  // 2. Event / Action / Claim Predicate Matching (stem-friendly for agglutinative Indic scripts & English inflection)
  const matchesTopicToken = (tok: string) => {
    if (combined.includes(tok)) return true;
    if (/[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]/.test(tok) && tok.length >= 6) {
      return combined.includes(tok.slice(0, tok.length - 2));
    }
    if (/^[a-z]+$/.test(tok) && tok.length >= 6) {
      return combined.includes(tok.slice(0, tok.length - 2));
    }
    return false;
  };
  const predicateHits = profile.predicateConcepts.filter((p) => matchesTopicToken(p));
  const topicHits = profile.topicTokens.filter((t) => matchesTopicToken(t));
  const matchedPredicate = predicateHits.length > 0 || topicHits.length > 0;

  // If the claim asserts a specific event/topic beyond the entity name,
  // reject articles about the same entity on an unrelated topic (e.g. "Ratan Tata stray dogs" for death claim)
  if ((profile.predicateConcepts.length > 0 || profile.topicTokens.length > 0) && !matchedPredicate) {
    return {
      isRelevant: false,
      relevanceScore: 8,
      matchedEntities,
      matchedPredicate: false,
      relevanceReason: 'Entity matched, but source discusses an unrelated event or topic.',
    };
  }

  // If multiple distinct entities exist (e.g. "KL Rahul" + "Delhi Capitals"),
  // allow 1 entity match ONLY when the source strongly matches the core event/predicate (e.g. "Axar Patel named Delhi Capitals captain"),
  // otherwise reject weak single-entity tangents.
  if (totalEntityTargets >= 2 && matchedEntities.length < 2) {
    const strongEventMatch = predicateHits.length >= 1 && (topicHits.length >= 1 || matchedEntities.length >= 1);
    if (!strongEventMatch) {
      return {
        isRelevant: false,
        relevanceScore: 10,
        matchedEntities,
        matchedPredicate: false,
        relevanceReason: `Partial entity match only (${matchedEntities.join(', ')}) without strong event/predicate match.`,
      };
    }
  }

  // If claim has multiple non-entity topic terms and no canonical predicate synonym hit, require >= 2 topic hits if >= 3 exist
  if (predicateHits.length === 0 && profile.topicTokens.length >= 3 && topicHits.length < 2) {
    return {
      isRelevant: false,
      relevanceScore: 10,
      matchedEntities,
      matchedPredicate: false,
      relevanceReason: 'Weak topic overlap; insufficient semantic match to the asserted claim.',
    };
  }

  // 3. Compute Composite Relevance Score (0 - 100)
  const entityRatio = totalEntityTargets > 0 ? Math.min(1, matchedEntities.length / totalEntityTargets) : 0.6;
  const topicDenominator = Math.min(4, Math.max(1, profile.topicTokens.length));
  const topicRatio = Math.min(1, (topicHits.length + (predicateHits.length > 0 ? 1 : 0)) / topicDenominator);
  const titleBonus =
    (matchedEntities.some((e) => title.includes(e)) ||
      (matchedEntities.length > 0 && (predicateHits.some((p) => title.includes(p)) || topicHits.some((t) => title.includes(t)))))
      ? 15
      : 0;
  const bodyBonus = source.contentInspected ? 12 : 0;
  const yearBonus = profile.years.some((y) => combined.includes(y)) ? 5 : 0;

  const relevanceScore = Math.min(
    100,
    Math.round(entityRatio * 35 + topicRatio * 33 + titleBonus + bodyBonus + yearBonus)
  );

  const isRelevant = relevanceScore >= 30;
  return {
    isRelevant,
    relevanceScore,
    matchedEntities,
    matchedPredicate,
    relevanceReason: isRelevant
      ? `Matches entity (${matchedEntities.join(', ') || 'topic'}) and claim predicate (${[...predicateHits.slice(0, 2), ...topicHits.slice(0, 2)].join(', ')}).`
      : 'Low overall claim relevance.',
  };
}

// ─── Honest HTML Body Retrieval (Distinguishes Real Body vs Redirect/Snippet) ─

function extractPubDateFromHtml(html: string): string | undefined {
  const metaMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|pubdate|publishdate|publish_date|date|DC\.date\.issued|og:updated_time)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:article:published_time|pubdate|publishdate|date)["']/i);
  if (metaMatch?.[1]) return metaMatch[1].trim();
  const jsonLdMatch = html.match(/"datePublished"\s*:\s*"([^"]+)"/i);
  if (jsonLdMatch?.[1]) return jsonLdMatch[1].trim();
  const timeMatch = html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  if (timeMatch?.[1]) return timeMatch[1].trim();
  return undefined;
}

async function fetchImagePageEvidence(url: string): Promise<{
  text: string;
  pubDate?: string;
  contentInspected: boolean;
  finalUrl?: string;
}> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.7',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { text: '', contentInspected: false };

    const finalUrl = res.url || url;
    const finalDomain = extractDomain(finalUrl);

    const contentType = (res.headers?.get?.('content-type') || 'text/html').toLowerCase();
    if (!/text\/html|application\/xhtml\+xml|text\/plain|application\/xml|text\/xml/i.test(contentType)) {
      return { text: '', contentInspected: false, finalUrl };
    }

    const raw = await res.text();
    if (!raw) return { text: '', contentInspected: false, finalUrl };

    // Do NOT count Google News RSS redirect wrapper shells as inspected article bodies
    if (finalDomain.includes('news.google.com') && !/<article[^>]*>[\s\S]{250,}<\/article>/i.test(raw)) {
      return { text: '', contentInspected: false, finalUrl };
    }

    // Do NOT count raw RSS/XML echo responses as full article bodies
    if (/^\s*<\?xml|^\s*<rss\b/i.test(raw)) {
      return { text: '', contentInspected: false, finalUrl };
    }

    const pubDate = extractPubDateFromHtml(raw);
    const stripped = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

    const isBoilerplateOrBlocked = (txt: string) => {
      if (/^(?:access denied|403 forbidden|just a moment|checking your browser|enable javascript|please enable cookies|subscribe to read)/i.test(txt)) {
        return true;
      }
      const hasIndic = /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]/.test(txt);
      const minWords = hasIndic ? 15 : 22;
      return txt.split(/\s+/).length < minWords;
    };

    const articleMatch = stripped.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
    if (articleMatch) {
      const text = decodeHtmlEntities(articleMatch[1]);
      if (text.length >= 160 && !isBoilerplateOrBlocked(text)) {
        return { text: text.slice(0, 14000), pubDate, contentInspected: true, finalUrl };
      }
    }

    const mainMatch = stripped.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    if (mainMatch) {
      const text = decodeHtmlEntities(mainMatch[1]);
      if (text.length >= 160 && !isBoilerplateOrBlocked(text)) {
        return { text: text.slice(0, 14000), pubDate, contentInspected: true, finalUrl };
      }
    }

    // Extract substantive <p> paragraphs
    const paragraphs: string[] = [];
    const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let pm;
    while ((pm = pRegex.exec(stripped)) !== null) {
      const pText = decodeHtmlEntities(pm[1]);
      if (pText.length >= 40) paragraphs.push(pText);
    }
    const paraJoined = paragraphs.join(' ').trim();
    if (paraJoined.length >= 200 && !isBoilerplateOrBlocked(paraJoined)) {
      return { text: paraJoined.slice(0, 14000), pubDate, contentInspected: true, finalUrl };
    }

    const fullText = decodeHtmlEntities(stripped.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (fullText.length >= 240 && !isBoilerplateOrBlocked(fullText)) {
      return { text: fullText.slice(0, 12000), pubDate, contentInspected: true, finalUrl };
    }

    return { text: '', pubDate, contentInspected: false, finalUrl };
  } catch {
    return { text: '', contentInspected: false };
  }
}

// ─── Claim-Specific Search + Hydration ───────────────────────────────────────

async function searchAndFilterForImageClaim(
  claim: string,
  lang: LanguageDetectionResult
): Promise<VerifiedSource[]> {
  const cleanQ = cleanSearchQuery(claim);
  if (!cleanQ) return [];

  const expandedQuery = cleanSearchQuery(expandMultilingualKeywords(claim, lang));
  const profile = buildClaimProfile(claim, lang);
  const prop = extractProposition(expandedQuery || claim);

  const entityTopicQuery = cleanSearchQuery(
    `${profile.entities.slice(0, 3).join(' ')} ${profile.topicTokens.slice(0, 4).join(' ')}`
  );
  const factCheckQuery = cleanSearchQuery(
    `${entityTopicQuery || expandedQuery || cleanQ} fact check`
  );
  const subjectAngle =
    prop.subject && prop.claimedValue ? cleanSearchQuery(`${prop.subject} ${prop.claimedValue}`) : '';

  const searchQueries = Array.from(
    new Set([cleanQ, expandedQuery, entityTopicQuery, subjectAngle, factCheckQuery].filter((q) => q.length >= 3))
  );

  const wikiQueries = Array.from(
    new Set(
      [
        cleanQ,
        entityTopicQuery,
        profile.entities[0] || '',
        profile.entities.slice(0, 2).join(' '),
      ]
        .map(cleanSearchQuery)
        .filter((q) => q.length >= 2 && !/^\d{4}$/.test(q))
    )
  );

  const ddgPromises = searchQueries.slice(0, 4).map((q) => searchDDG(q));
  const newsPromises: Array<Promise<VerifiedSource[]>> = searchQueries
    .slice(0, 2)
    .map((q) => searchGoogleNews(q, 'en'));
  if (lang.rssEdition !== 'en') {
    newsPromises.push(searchGoogleNews(cleanQ, lang.rssEdition));
  }
  const wikiPromises = wikiQueries.slice(0, 3).map((q) => searchWikipediaWithSummary(q));

  const groups = await Promise.all([...ddgPromises, ...newsPromises, ...wikiPromises]);

  const seenUrls = new Set<string>();
  const rawCombined: VerifiedSource[] = [];
  for (const group of groups) {
    for (const item of group) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      rawCombined.push(item);
    }
  }

  // Pre-filter obvious unrelated items before expensive page fetching, keeping top 15 candidates
  const preScored = rawCombined
    .map((src) => ({
      src,
      pre: evaluateSourceRelevanceForImageClaim(src, claim, lang),
    }))
    .sort((a, b) => {
      // Prioritize items that already match entity + predicate in title/snippet, or Wikipedia/fact-checks
      if (a.pre.isRelevant !== b.pre.isRelevant) return a.pre.isRelevant ? -1 : 1;
      return (b.pre.relevanceScore + (b.src.reliability || 0) * 0.1) - (a.pre.relevanceScore + (a.src.reliability || 0) * 0.1);
    });

  // Hydrate top candidates (prioritizing direct links and pre-relevant items)
  const toHydrate = preScored.slice(0, 14).map((x) => x.src);

  const hydrated = await Promise.all(
    toHydrate.map(async (source) => {
      if (source.evidenceText && source.evidenceText.trim().length >= 200 && source.contentInspected) {
        return source;
      }
      const page = await fetchImagePageEvidence(source.url);
      if (page.contentInspected && page.text) {
        const finalUrl = page.finalUrl || source.url;
        return {
          ...source,
          url: finalUrl,
          domain: source.domain || extractDomain(finalUrl),
          reliability: source.reliability || calculateSourceReliability(source.name, finalUrl),
          evidenceText: page.text,
          pubDate: source.pubDate || page.pubDate,
          contentInspected: true,
        };
      }
      return {
        ...source,
        contentInspected: Boolean(source.contentInspected),
      };
    })
  );

  // Strict post-hydration relevance filtering: NEVER allow unrelated sources through
  const strictlyRelevant: VerifiedSource[] = [];
  for (const source of hydrated) {
    const evalRel = evaluateSourceRelevanceForImageClaim(source, claim, lang);
    if (!evalRel.isRelevant) continue;
    strictlyRelevant.push({
      ...source,
      name: decodeHtmlEntities(source.name),
      snippet: decodeHtmlEntities(source.snippet || ''),
      relevanceScore: evalRel.relevanceScore,
      relevanceReason: evalRel.relevanceReason,
      matchedEntities: evalRel.matchedEntities,
      matchedPredicate: evalRel.matchedPredicate,
    });
  }

  return strictlyRelevant
    .sort((a, b) => {
      // Prefer inspected full bodies over headline-only snippets, then relevance & reliability
      const inspDiff = (b.contentInspected ? 1 : 0) - (a.contentInspected ? 1 : 0);
      if (inspDiff !== 0) return inspDiff;
      const scoreA = (a.relevanceScore || 0) * 0.75 + (a.reliability || 50) * 0.25;
      const scoreB = (b.relevanceScore || 0) * 0.75 + (b.reliability || 50) * 0.25;
      return scoreB - scoreA;
    })
    .slice(0, 10);
}

// ─── Temporal & Image Context Evaluation ──────────────────────────────────────

function extractEventDateFromEvidence(sources: VerifiedSource[], claim: string): ParsedLooseDate | undefined {
  const claimLower = claim.toLowerCase();
  const isDeathClaim = /\b(died|death|passed away|passes away|demise)\b/i.test(claimLower);

  for (const s of sources) {
    const text = `${s.evidenceText || ''} ${s.snippet || ''} ${s.name || ''}`;
    if (isDeathClaim) {
      const deathMatch = text.match(
        /\b(?:died|passed away|demise|death)[^.]{0,60}?\b((?:\d{1,2}\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:\d{1,2},?\s+)?(19\d{2}|20\d{2})|(?:19\d{2}|20\d{2}))\b/i
      );
      if (deathMatch) {
        const parsed = parseLooseDate(deathMatch[1]);
        if (parsed) return parsed;
      }
    }

    // Check explicit Month Day, Year or Month Year in inspected text
    const dateInText = text.match(
      /\b(?:\d{1,2}\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:\d{1,2},?\s+)?(19\d{2}|20\d{2})\b/i
    );
    if (dateInText) {
      const parsed = parseLooseDate(dateInText[0]);
      if (parsed) return parsed;
    }

    if (s.pubDate) {
      const parsedPub = parseLooseDate(s.pubDate);
      if (parsedPub) return parsedPub;
    }
  }
  return undefined;
}

export function evaluateImageTemporalContext(params: {
  claim: string;
  imageContext: ImageClaimContext;
  underlyingVerdict: VerificationVerdict;
  aiEventDate?: string | null;
  aiPubDate?: string | null;
  aiIsMisleadingContext?: boolean;
  aiContextReason?: string | null;
  supportingEvidence: VerifiedSource[];
}): {
  finalVerdict: VerificationVerdict;
  finalVerdictLabel: VerificationVerdictLabel;
  underlyingClaimVerdict: VerificationVerdict;
  underlyingClaimVerdictLabel: string;
  imageContextStatus: ImageContextStatus;
  imageContextLabel: string;
  imageContextExplanation?: string;
  claimStatus: ClaimClassificationStatus;
  timeline: TimelineData;
} {
  const combinedImageText = [
    params.imageContext.extractedText || '',
    params.imageContext.cleanedReadableText || '',
    ...(params.imageContext.importantHeadlines || []),
    params.imageContext.visualContext || '',
  ]
    .join(' ')
    .trim();

  const hasBreakingNewsCue =
    /\b(breaking(\s+news)?|just\s+in|latest\s+news|live\s+now|flash\s+news|news\s+alert|happening\s+now|today|tonight|this\s+morning|right\s+now)\b/i.test(
      combinedImageText
    ) ||
    /(?:తాజా\s+వార్తలు|బ్రేకింగ్|ताज़ा\s+खबर|ब्रेकिंग|பிரேக்கிங்)/i.test(combinedImageText);

  const hasHistoricalOrTributeCue =
    /\b(on\s+this\s+day|anniversary|death\s+anniversary|birth\s+anniversary|remembering|in\s+memoriam|tribute|throwback|flashback|archive|historical|history|years?\s+ago|retrospective|memorial)\b/i.test(
      combinedImageText
    );

  // Parse image displayed date (from detectedDates or combined text)
  let imageDateParsed: ParsedLooseDate | undefined;
  for (const d of params.imageContext.detectedDates || []) {
    const p = parseLooseDate(d);
    if (p) {
      imageDateParsed = p;
      break;
    }
  }

  // Parse actual event date (from AI or retrieved supporting sources)
  const actualEventParsed =
    parseLooseDate(params.aiEventDate) ||
    extractEventDateFromEvidence(params.supportingEvidence, params.claim);

  const sourcePubParsed =
    parseLooseDate(params.aiPubDate) ||
    params.supportingEvidence.map((s) => parseLooseDate(s.pubDate)).find(Boolean);

  const today = new Date();
  const todayDays = today.getFullYear() * 365.25 + today.getMonth() * 30.44 + today.getDate();

  const underlyingLabelMap: Record<VerificationVerdict, string> = {
    TRUE: 'TRUE / SUPPORTED',
    REAL: 'TRUE / SUPPORTED',
    FALSE: 'FALSE / CONTRADICTED',
    FAKE: 'FALSE / CONTRADICTED',
    PARTLY_TRUE: 'PARTLY TRUE',
    MISLEADING: 'MISLEADING / OUT OF CONTEXT',
    UNVERIFIED: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
  };

  const underlyingVerdict = params.underlyingVerdict;
  const underlyingClaimVerdictLabel = underlyingLabelMap[underlyingVerdict] || 'UNVERIFIED / INSUFFICIENT EVIDENCE';

  // If underlying claim is NOT true, don't override FALSE/PARTLY_TRUE/UNVERIFIED as historical-as-breaking
  if (underlyingVerdict !== 'TRUE') {
    const isFalse = underlyingVerdict === 'FALSE';
    const isPartly = underlyingVerdict === 'PARTLY_TRUE';
    const isMisleading = underlyingVerdict === 'MISLEADING';
    return {
      finalVerdict: underlyingVerdict,
      finalVerdictLabel: isFalse
        ? 'FALSE / CONTRADICTED'
        : isPartly
          ? 'PARTLY TRUE'
          : isMisleading
            ? 'MISLEADING / OUT OF CONTEXT'
            : 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      underlyingClaimVerdict: underlyingVerdict,
      underlyingClaimVerdictLabel,
      imageContextStatus: isMisleading ? 'MISLEADING_OUT_OF_CONTEXT' : 'UNVERIFIED_CONTEXT',
      imageContextLabel: isMisleading ? 'MISLEADING / OUT OF CONTEXT' : 'CLAIM NOT SUPPORTED',
      imageContextExplanation: params.aiContextReason || undefined,
      claimStatus: isFalse
        ? 'FALSE_CONTRADICTED'
        : isPartly
          ? 'PARTLY_TRUE'
          : isMisleading
            ? 'MISLEADING_WRONG_CONTEXT'
            : 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
      timeline: {
        eventDate: actualEventParsed?.formatted || params.aiEventDate || undefined,
        publicationDate: sourcePubParsed?.formatted || params.aiPubDate || undefined,
        imageDisplayedDate: imageDateParsed?.formatted || params.imageContext.detectedDates?.[0],
        temporalStatus: actualEventParsed && actualEventParsed.approxDaysSinceEpoch < todayDays - 45 ? 'past' : 'unknown',
      },
    };
  }

  // Underlying factual claim IS TRUE — now carefully evaluate whether image presentation/context is misleading!
  const isEventHistoricallyOld = Boolean(
    actualEventParsed && todayDays - actualEventParsed.approxDaysSinceEpoch >= 45
  );

  // Check discrepancy between image displayed date and actual event date
  const dateGapDays =
    imageDateParsed && actualEventParsed
      ? imageDateParsed.approxDaysSinceEpoch - actualEventParsed.approxDaysSinceEpoch
      : 0;

  const imageDisplaysSignificantlyNewerDate = Boolean(
    imageDateParsed &&
      actualEventParsed &&
      dateGapDays >= 45 &&
      // Ensure the image date wasn't explicitly part of a historical/tribute/anniversary post
      !hasHistoricalOrTributeCue
  );

  const isNewsGraphicScene =
    params.imageContext.sceneType === 'NEWS_IMAGE' ||
    params.imageContext.sceneType === 'POSTER' ||
    params.imageContext.sceneType === 'SCREENSHOT' ||
    hasBreakingNewsCue;

  const isHistoricalPresentedAsBreaking =
    !hasHistoricalOrTributeCue &&
    (imageDisplaysSignificantlyNewerDate ||
      (isEventHistoricallyOld && hasBreakingNewsCue) ||
      (Boolean(params.aiIsMisleadingContext) && isEventHistoricallyOld && isNewsGraphicScene));

  if (isHistoricalPresentedAsBreaking) {
    const eventStr = actualEventParsed?.formatted || params.aiEventDate || 'an earlier date';
    const imageDateStr = imageDateParsed?.formatted || params.imageContext.detectedDates?.[0];
    const contextExplanation = imageDateStr
      ? `The underlying event occurred in ${eventStr}, but the uploaded graphic displays ${imageDateStr} and presents it as current breaking news.`
      : `The underlying event occurred in ${eventStr}, but the uploaded image presents this historical event as current breaking news.`;

    return {
      finalVerdict: 'MISLEADING',
      finalVerdictLabel: 'MISLEADING / OUT OF CONTEXT',
      underlyingClaimVerdict: 'TRUE',
      underlyingClaimVerdictLabel: 'TRUE / SUPPORTED',
      imageContextStatus: 'MISLEADING_OUT_OF_CONTEXT',
      imageContextLabel: 'MISLEADING / OUT OF CONTEXT',
      imageContextExplanation: params.aiContextReason || contextExplanation,
      claimStatus: 'MISLEADING_WRONG_CONTEXT',
      timeline: {
        eventDate: actualEventParsed?.formatted || params.aiEventDate || undefined,
        publicationDate: sourcePubParsed?.formatted || params.aiPubDate || undefined,
        imageDisplayedDate: imageDateStr,
        isHistoricalAsBreaking: true,
        currentStatus: 'Historical event presented out of temporal context as current breaking news.',
        temporalStatus: 'past',
        temporalClassification: 'HISTORICAL_EVENT',
        confirmationLevel: 'OFFICIALLY_CONFIRMED',
      },
    };
  }

  // Genuine historical photograph / accurate caption / current news matching date
  const isHistoricalContext = isEventHistoricallyOld;
  return {
    finalVerdict: 'TRUE',
    finalVerdictLabel: 'TRUE / SUPPORTED',
    underlyingClaimVerdict: 'TRUE',
    underlyingClaimVerdictLabel: 'TRUE / SUPPORTED',
    imageContextStatus: isHistoricalContext ? 'HISTORICAL_CONTEXT' : 'ACCURATE_CONTEXT',
    imageContextLabel: isHistoricalContext ? 'ACCURATE HISTORICAL CONTEXT' : 'ACCURATE CONTEXT',
    imageContextExplanation: isHistoricalContext
      ? `Historical event (${actualEventParsed?.formatted || params.aiEventDate}) presented accurately without misleading current-news framing.`
      : undefined,
    claimStatus: 'CURRENTLY_SUPPORTED',
    timeline: {
      eventDate: actualEventParsed?.formatted || params.aiEventDate || undefined,
      publicationDate: sourcePubParsed?.formatted || params.aiPubDate || undefined,
      imageDisplayedDate: imageDateParsed?.formatted || params.imageContext.detectedDates?.[0],
      isHistoricalAsBreaking: false,
      currentStatus: isHistoricalContext ? 'Confirmed historical event' : 'Confirmed current fact',
      temporalStatus: isHistoricalContext ? 'past' : 'current',
      temporalClassification: isHistoricalContext ? 'HISTORICAL_EVENT' : 'CURRENT_EVENT',
      confirmationLevel: 'OFFICIALLY_CONFIRMED',
    },
  };
}

// ─── AI Evidence Evaluation for Image Claims ─────────────────────────────────

interface AiImageClaimEval {
  underlyingVerdict: VerificationVerdict;
  explanation: string;
  directAnswer?: string;
  actualEventDate?: string | null;
  publicationDate?: string | null;
  isMisleadingContext?: boolean;
  contextReason?: string | null;
  supportingIndices: number[];
  contradictingIndices: number[];
  contextualIndices: number[];
  unrelatedIndices: number[];
  evidenceLimitations: string[];
  detectedLanguage?: string;
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
}

async function evaluateImageClaimWithAI(
  claim: string,
  candidateSources: VerifiedSource[],
  langInfo: LanguageDetectionResult,
  imageContext: ImageClaimContext
): Promise<{ result: AiImageClaimEval | null; status: AiAnalysisStatus; notice?: string }> {
  const evidenceBlock = candidateSources
    .map((s, idx) => {
      const text = (s.evidenceText || '').trim() || (s.snippet || '').trim();
      const inspectionNote = s.contentInspected
        ? 'Full article body retrieved and inspected'
        : 'Headline/snippet only (full article body NOT retrieved)';
      return `[Source ${idx + 1}]
Title: ${s.name}
Domain: ${s.domain || ''}
Published Date: ${s.pubDate || 'Unknown'}
Inspection Status: ${inspectionNote}
URL: ${s.url}
Content:
${text}`;
    })
    .join('\n\n---\n\n');

  const todayIso = new Date().toISOString().split('T')[0];
  const datesDisplayed = (imageContext.detectedDates || []).join(', ') || 'None detected';
  const headlines = (imageContext.importantHeadlines || []).join(' | ') || 'None';

  const prompt = `You are VerifyAI's strict, claim-specific, temporal-aware image claim verifier.
Current Date: ${todayIso}
Detected Language: ${langInfo.primaryLanguage}

IMAGE CONTEXT:
- Scene Type: ${imageContext.sceneType || 'Unknown'}
- Dates Displayed Inside Image: ${datesDisplayed}
- Prominent Headlines in Image: ${headlines}
- Full OCR Text in Image: ${(imageContext.cleanedReadableText || imageContext.extractedText || '').slice(0, 600) || '(none)'}

CLAIM TO VERIFY:
"${claim}"

RETRIEVED CANDIDATE EVIDENCE (${candidateSources.length} sources):
${evidenceBlock}

STRICT RULES:
1. EVALUATE ONLY THIS SPECIFIC CLAIM against ACTUAL CONTENT retrieved above. Never invent sources, dates, or facts.
2. STRICT EVIDENCE RELEVANCE:
   - Put a source in "supportingIndices" ONLY if its content directly confirms the claim's exact subject AND event/predicate.
   - Put a source in "contradictingIndices" ONLY if its content directly refutes or debunks the claim.
   - Put a source in "contextualIndices" ONLY if it discusses the same subject & event background/dates without directly confirming or refuting.
   - Put ANY article about a different topic (e.g. corporate meetings, unrelated company news, stray dogs, player stats unrelated to the asserted appointment) into "unrelatedIndices". NEVER put unrelated articles in supportingIndices or contradictingIndices.
3. HEADLINE-ONLY RULE:
   - Do NOT count "Headline/snippet only" sources as full article verification. If NO source with "Full article body retrieved and inspected" confirms the claim, return "UNVERIFIED" for underlyingVerdict (unless an authoritative fact-check explicitly debunks the claim as FALSE).
4. TEMPORAL & CONTEXT EVALUATION:
   - Extract "actualEventDate" (when the real event actually happened, e.g. "October 9, 2024" or "October 2024").
   - Compare "actualEventDate", retrieved source "Published Date", and "Dates Displayed Inside Image" (${datesDisplayed}).
   - Determine "isMisleadingContext": true ONLY if the image presents a historical/older event as current breaking news or stamps a much newer date (e.g. December 2026) on an older event (e.g. October 2024) without anniversary/tribute/archive framing. Do NOT mark genuine historical photos with accurate captions or tributes as misleading.
   - IMPORTANT: Report the underlying factual truth in "underlyingVerdict" ("TRUE" if the historical fact actually happened, "FALSE" if contradicted, "PARTLY_TRUE" if mixed, "UNVERIFIED" if insufficient). Do NOT mark a true historical fact as "FALSE" just because the image presentation is misleading!

Output ONLY valid JSON:
{
  "underlyingVerdict": "TRUE" | "FALSE" | "PARTLY_TRUE" | "UNVERIFIED",
  "actualEventDate": "string or null",
  "publicationDate": "string or null",
  "isMisleadingContext": boolean,
  "contextReason": "string or null",
  "supportingIndices": [1],
  "contradictingIndices": [],
  "contextualIndices": [],
  "unrelatedIndices": [],
  "detectedLanguage": "${langInfo.primaryLanguage}",
  "temporalClassification": "HISTORICAL_EVENT" | "CURRENT_EVENT" | "FUTURE_SCHEDULED" | "PREDICTION_SPECULATION" | "RUMOUR" | "ANNOUNCEMENT" | "OFFICIAL_CONFIRMATION" | "UNKNOWN",
  "confirmationLevel": "OFFICIALLY_CONFIRMED" | "REPORTED_NOT_CONFIRMED" | "SCHEDULED_FUTURE" | "PREDICTION_SPECULATION" | "CONTRADICTED" | "INSUFFICIENT_EVIDENCE",
  "directAnswer": "string (1 concise sentence)",
  "evidenceLimitations": ["string"],
  "explanation": "string (1-3 concise sentences explaining the underlying factual verdict, relevant dates, and whether the image context is accurate or misleading)"
}`;

  const res = await geminiClient.generateContent(prompt, {
    responseMimeType: 'application/json',
    temperature: 0.0,
  });

  if (!res.success || !res.data || typeof res.data !== 'object') {
    return {
      result: null,
      status: (res.failureReason as AiAnalysisStatus) || 'UNAVAILABLE',
      notice: res.errorMessage || 'AI claim evaluation unavailable; deterministic evidence evaluation applied.',
    };
  }

  const d = res.data;
  const rawV = String(d.underlyingVerdict || d.verdict || '').toUpperCase();
  let underlyingVerdict: VerificationVerdict = 'UNVERIFIED';
  if (rawV.includes('PARTLY')) underlyingVerdict = 'PARTLY_TRUE';
  else if (rawV === 'TRUE' || rawV.includes('SUPPORT')) underlyingVerdict = 'TRUE';
  else if (rawV === 'FALSE' || rawV.includes('CONTRADICT')) underlyingVerdict = 'FALSE';

  const toNumArr = (arr: any) =>
    Array.isArray(arr) ? arr.filter((x) => typeof x === 'number' && Number.isInteger(x)) : [];

  return {
    result: {
      underlyingVerdict,
      explanation: decodeHtmlEntities(String(d.explanation || 'Evaluated from retrieved relevant evidence.')),
      directAnswer: d.directAnswer ? decodeHtmlEntities(String(d.directAnswer)) : undefined,
      actualEventDate: d.actualEventDate ? String(d.actualEventDate) : null,
      publicationDate: d.publicationDate ? String(d.publicationDate) : null,
      isMisleadingContext: Boolean(d.isMisleadingContext),
      contextReason: d.contextReason ? decodeHtmlEntities(String(d.contextReason)) : null,
      supportingIndices: toNumArr(d.supportingIndices),
      contradictingIndices: toNumArr(d.contradictingIndices),
      contextualIndices: toNumArr(d.contextualIndices),
      unrelatedIndices: toNumArr(d.unrelatedIndices),
      evidenceLimitations: Array.isArray(d.evidenceLimitations) ? d.evidenceLimitations.map(String) : [],
      detectedLanguage: d.detectedLanguage ? String(d.detectedLanguage) : langInfo.primaryLanguage,
      temporalClassification: d.temporalClassification,
      confirmationLevel: d.confirmationLevel,
    },
    status: 'SUCCESS',
  };
}

// ─── Main Image Claim Verification Entrypoint ─────────────────────────────────

export async function verifyImageClaimWithContext(
  claim: string,
  imageContext: ImageClaimContext = {}
): Promise<ImageClaimVerificationResult> {
  const cleanClaim = stripClaimPrefix((claim || '').trim());
  if (!cleanClaim) throw new Error('Claim text cannot be empty.');

  const langInfo = detectInputLanguage(cleanClaim);
  const temporal = classifyStatementAndTemporal(cleanClaim);

  // 1. Live claim-specific search + hydration + strict relevance filtering
  const relevantSources = await searchAndFilterForImageClaim(cleanClaim, langInfo);

  if (relevantSources.length === 0) {
    const noSourceEval = analyzeRetrievedLiveEvidence(cleanClaim, []);
    return {
      verdict: 'UNVERIFIED',
      verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      underlyingClaimVerdict: 'UNVERIFIED',
      underlyingClaimVerdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      imageContextStatus: 'UNVERIFIED_CONTEXT',
      imageContextLabel: 'INSUFFICIENT EVIDENCE',
      claimStatus: 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
      claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: temporal.statementType,
      temporalClassification: temporal.temporalClassification,
      confirmationLevel: 'INSUFFICIENT_EVIDENCE',
      timeline: {
        imageDisplayedDate: imageContext.detectedDates?.[0],
        temporalStatus: temporal.temporalStatus,
      },
      scoreUnavailableReason: 'No directly relevant evidence retrieved for this claim.',
      directAnswer: noSourceEval.directAnswer,
      explanation: `Insufficient relevant evidence was retrieved to confirm or refute "${cleanClaim}". Any unrelated search results were excluded.`,
      claim: cleanClaim,
      originalClaim: claim.trim(),
      queryType: 'claim',
      isLiveWebVerified: false,
      searchTimestamp: new Date().toISOString(),
      aiAnalysisStatus: 'SKIPPED',
      evidenceLimitations: [
        'No directly relevant article content matched this claim’s subject and event.',
      ],
      signals: [
        { name: 'Claim-to-Evidence Consistency', status: 'warning', detail: 'No relevant evidence retrieved for this claim.' },
        { name: 'Temporal & Context Alignment', status: 'warning', detail: 'Could not determine event date without relevant evidence.' },
      ],
      supportingEvidence: [],
      contradictingEvidence: [],
      contextualEvidence: [],
      sources: [],
    };
  }

  // 2. Deterministic baseline evaluation
  const deterministicEval = analyzeRetrievedLiveEvidence(cleanClaim, relevantSources);
  let underlyingVerdict: VerificationVerdict =
    deterministicEval.verdict === 'MISLEADING' ? 'TRUE' : deterministicEval.verdict;
  let explanation = deterministicEval.explanation;
  let directAnswer = deterministicEval.directAnswer;
  let aiAnalysisStatus: AiAnalysisStatus = 'SKIPPED';
  let aiNotice: string | undefined = undefined;
  let aiEventDate: string | null | undefined = deterministicEval.timeline?.eventDate;
  let aiPubDate: string | null | undefined = deterministicEval.timeline?.publicationDate;
  let aiIsMisleadingContext = deterministicEval.verdict === 'MISLEADING';
  let aiContextReason: string | null | undefined = undefined;
  let temporalClassification = deterministicEval.temporalClassification || temporal.temporalClassification;
  let confirmationLevel = deterministicEval.confirmationLevel;
  const limitations: string[] = [...(deterministicEval.evidenceLimitations || [])];

  let supportingIndices: number[] = [];
  let contradictingIndices: number[] = [];
  let contextualIndices: number[] = [];
  const unrelatedIndices = new Set<number>();

  // 3. AI semantic evaluation on the EXACT relevantSources array (preserving 1-based index alignment)
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const hasReadableContent = relevantSources.some((s) => (s.evidenceText || s.snippet || '').trim().length >= 30);

  if (apiKey && hasReadableContent && !imageContext.skipAi) {
    if (geminiClient.isQuotaExhausted()) {
      aiAnalysisStatus = 'QUOTA_EXHAUSTED';
      aiNotice = 'Gemini API daily free-tier quota is exhausted. Verdict evaluated deterministically from retrieved relevant sources.';
    } else {
      const aiOutcome = await evaluateImageClaimWithAI(cleanClaim, relevantSources, langInfo, imageContext);
      if (aiOutcome.result) {
        aiAnalysisStatus = 'SUCCESS';
        const r = aiOutcome.result;
        underlyingVerdict = r.underlyingVerdict;
        explanation = r.explanation;
        directAnswer = r.directAnswer || directAnswer;
        aiEventDate = r.actualEventDate || aiEventDate;
        aiPubDate = r.publicationDate || aiPubDate;
        aiIsMisleadingContext = Boolean(r.isMisleadingContext);
        aiContextReason = r.contextReason;
        temporalClassification = r.temporalClassification || temporalClassification;
        confirmationLevel = r.confirmationLevel || confirmationLevel;
        supportingIndices = r.supportingIndices;
        contradictingIndices = r.contradictingIndices;
        contextualIndices = r.contextualIndices;
        for (const u of r.unrelatedIndices) unrelatedIndices.add(u - 1);
        limitations.push(...r.evidenceLimitations);
      } else {
        aiAnalysisStatus = aiOutcome.status;
        aiNotice = aiOutcome.notice;
      }
    }
  } else if (!apiKey) {
    aiAnalysisStatus = 'NO_API_KEY';
    aiNotice = 'Gemini API key is not configured; evaluated deterministically from retrieved sources.';
  }

  // 4. Separate Supporting, Contradicting, and Contextual Evidence (NEVER include UNRELATED)
  // If AI was unavailable and deterministicEval returned UNVERIFIED despite strong inspected authoritative evidence
  // matching entity + predicate without contradiction/prediction/opinion, upgrade deterministically.
  if (
    aiAnalysisStatus !== 'SUCCESS' &&
    underlyingVerdict === 'UNVERIFIED' &&
    !temporal.isOpinion &&
    !temporal.isPrediction &&
    deterministicEval.claimStatus !== 'PREDICTION_OR_SPECULATION'
  ) {
    const strongInspected = relevantSources.filter((s) => {
      if (!s.contentInspected || (s.reliability || 0) < 90 || (s.relevanceScore || 0) < 55 || !s.matchedPredicate) {
        return false;
      }
      const txt = `${s.name} ${s.snippet || ''} ${s.evidenceText || ''}`.toLowerCase();
      const hasContradictionCue = /\b(?:fact.?check|debunked|false claim|fake news|is false|is untrue|hoax|denied that|no evidence|did not|was not|rather than)\b/i.test(txt);
      return !hasContradictionCue;
    });
    if (strongInspected.length > 0) {
      underlyingVerdict = 'TRUE';
      confirmationLevel = 'OFFICIALLY_CONFIRMED';
      explanation = `Verified from inspected authoritative reporting (${strongInspected[0].name}) confirming the asserted entities and event.`;
    }
  }

  const supportingSet = new Set(supportingIndices.map((i) => i - 1));
  const contradictingSet = new Set(contradictingIndices.map((i) => i - 1));
  const contextualSet = new Set(contextualIndices.map((i) => i - 1));

  const supportingEvidence: VerifiedSource[] = [];
  const contradictingEvidence: VerifiedSource[] = [];
  const contextualEvidence: VerifiedSource[] = [];
  const relevantFinalSources: VerifiedSource[] = [];

  const seenFinalUrls = new Set<string>();
  const dedupSources = (arr: VerifiedSource[]) => {
    const localSeen = new Set<string>();
    return arr.filter((s) => {
      const k = s.url ? s.url.trim().replace(/\/+$/, '').toLowerCase() : (s.name || '').trim().toLowerCase();
      if (localSeen.has(k)) return false;
      localSeen.add(k);
      return true;
    });
  };

  for (let idx = 0; idx < relevantSources.length; idx++) {
    if (unrelatedIndices.has(idx)) continue; // Strictly exclude unrelated articles

    const src = relevantSources[idx];
    const urlKey = src.url ? src.url.trim().replace(/\/+$/, '').toLowerCase() : (src.name || '').trim().toLowerCase();
    if (seenFinalUrls.has(urlKey)) continue;
    // Re-check deterministic relevance so unrelated articles can never sneak into support/contradict
    const relCheck = evaluateSourceRelevanceForImageClaim(src, cleanClaim, langInfo);
    if (!relCheck.isRelevant) continue;
    seenFinalUrls.add(urlKey);

    let stance: EvidenceStance = 'CONTEXTUAL';
    if (supportingSet.has(idx)) {
      stance = 'SUPPORTING';
    } else if (contradictingSet.has(idx)) {
      stance = 'CONTRADICTING';
    } else if (contextualSet.has(idx)) {
      stance = 'CONTEXTUAL';
    } else if (aiAnalysisStatus !== 'SUCCESS') {
      // Deterministic fallback stance assignment (only when body inspected or explicit fact-check debunk)
      const txt = `${src.name} ${src.snippet || ''} ${src.evidenceText || ''}`.toLowerCase();
      const isDebunk = /\b(?:fact.?check|debunked|false claim|fake news|is false|is untrue|hoax|denied that|no evidence)\b/i.test(txt);
      if (underlyingVerdict === 'FALSE' && isDebunk) {
        stance = 'CONTRADICTING';
      } else if (underlyingVerdict === 'TRUE' && src.contentInspected) {
        stance = 'SUPPORTING';
      } else {
        stance = 'CONTEXTUAL';
      }
    }

    const annotated: VerifiedSource = { ...src, stance };
    relevantFinalSources.push(annotated);

    if (stance === 'SUPPORTING') supportingEvidence.push(annotated);
    else if (stance === 'CONTRADICTING') contradictingEvidence.push(annotated);
    else contextualEvidence.push(annotated);
  }

  const dedupedAll = dedupSources(relevantFinalSources);

  // 5. Enforce Headline-Only Rule: do NOT count headline-only snippets as full verification for TRUE
  const hasInspectedSupporting = supportingEvidence.some((s) => s.contentInspected === true);
  if (underlyingVerdict === 'TRUE' && !hasInspectedSupporting) {
    // Move headline-only supporting candidates to contextualEvidence
    while (supportingEvidence.length > 0) {
      const moved = supportingEvidence.shift()!;
      moved.stance = 'CONTEXTUAL';
      contextualEvidence.push(moved);
    }
    underlyingVerdict = 'UNVERIFIED';
    confirmationLevel = 'INSUFFICIENT_EVIDENCE';
    limitations.push(
      'Only headline/snippet previews were retrieved; full article bodies could not be inspected to verify this claim.'
    );
    explanation = `Only headline or short snippet previews were retrieved for "${cleanClaim}", without inspected full article bodies. Cannot confirm as verified without full-article evidence.`;
  }

  // Also guard against TRUE with zero supporting sources
  if (underlyingVerdict === 'TRUE' && supportingEvidence.length === 0) {
    underlyingVerdict = 'UNVERIFIED';
    confirmationLevel = 'INSUFFICIENT_EVIDENCE';
    limitations.push('No directly supporting source remained after claim-specific relevance filtering.');
    explanation = `No directly supporting article was found for "${cleanClaim}" after filtering unrelated results.`;
  }

  // 6. Temporal & Image Context Comparison
  const temporalContextEval = evaluateImageTemporalContext({
    claim: cleanClaim,
    imageContext,
    underlyingVerdict,
    aiEventDate,
    aiPubDate,
    aiIsMisleadingContext,
    aiContextReason,
    supportingEvidence: supportingEvidence.length > 0 ? supportingEvidence : relevantFinalSources,
  });

  if (
    temporalContextEval.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' &&
    temporalContextEval.imageContextExplanation
  ) {
    const ctxNote = temporalContextEval.imageContextExplanation;
    if (!explanation.toLowerCase().includes('misleading') && !explanation.toLowerCase().includes('out of context')) {
      explanation = `${explanation} ${ctxNote}`.trim();
    }
  }

  const anyHeadlineOnly = relevantFinalSources.some((s) => !s.contentInspected);
  if (anyHeadlineOnly) {
    limitations.push('Sources marked "Headline/snippet only" did not expose full article bodies.');
  }
  if (aiNotice) limitations.push(aiNotice);

  const cappedSources = dedupedAll.slice(0, 5);

  return {
    verdict: temporalContextEval.finalVerdict,
    verdictLabel: temporalContextEval.finalVerdictLabel,
    underlyingClaimVerdict: temporalContextEval.underlyingClaimVerdict,
    underlyingClaimVerdictLabel: temporalContextEval.underlyingClaimVerdictLabel,
    imageContextStatus: temporalContextEval.imageContextStatus,
    imageContextLabel: temporalContextEval.imageContextLabel,
    imageContextExplanation: temporalContextEval.imageContextExplanation,
    claimStatus: temporalContextEval.claimStatus,
    claimStatusLabel: temporalContextEval.finalVerdictLabel,
    detectedLanguage: langInfo.primaryLanguage,
    statementType: temporal.statementType,
    temporalClassification: temporalContextEval.timeline.temporalClassification || temporalClassification,
    confirmationLevel: temporalContextEval.timeline.confirmationLevel || confirmationLevel,
    timeline: temporalContextEval.timeline,
    scoreUnavailableReason: 'VerifyAI reports evidence-grounded verdicts rather than arbitrary numerical percentages.',
    directAnswer,
    explanation,
    claim: cleanClaim,
    originalClaim: claim.trim(),
    queryType: 'claim',
    isLiveWebVerified: relevantFinalSources.length > 0,
    searchTimestamp: new Date().toISOString(),
    aiAnalysisStatus,
    aiNotice,
    evidenceLimitations: Array.from(new Set(limitations)),
    signals: [
      {
        name: 'Claim-Specific Evidence Relevance',
        status:
          temporalContextEval.underlyingClaimVerdict === 'TRUE'
            ? 'passed'
            : temporalContextEval.underlyingClaimVerdict === 'FALSE'
              ? 'failed'
              : 'warning',
        detail: `${relevantFinalSources.length} claim-relevant source(s) retained (${supportingEvidence.length} supporting, ${contradictingEvidence.length} contradicting, ${contextualEvidence.length} contextual).`,
      },
      {
        name: 'Temporal & Image Context Alignment',
        status: temporalContextEval.imageContextStatus === 'MISLEADING_OUT_OF_CONTEXT' ? 'warning' : 'passed',
        detail:
          temporalContextEval.imageContextExplanation ||
          `Context classified as ${temporalContextEval.imageContextLabel}.`,
      },
    ],
    supportingEvidence: supportingEvidence.slice(0, 5),
    contradictingEvidence: contradictingEvidence.slice(0, 5),
    contextualEvidence: contextualEvidence.slice(0, 5),
    sources: cappedSources,
  };
}
