import 'dotenv/config';
import { geminiClient } from './geminiClient.js';
import {
  getActiveImageClaimContext,
  verifyImageClaimWithContext,
  type ImageClaimContext,
} from './imageClaimVerifier.js';
import type {
  AiAnalysisStatus,
  ClaimClassificationStatus,
  ConfirmationLevel,
  EvidenceStance,
  ForensicSignal,
  StatementCategory,
  TemporalClassification,
  VerifiedSource,
  VerificationVerdict,
  VerificationVerdictLabel,
} from '../../src/types/index.js';

export type { VerifiedSource, VerificationVerdict, VerificationVerdictLabel };
export type VerificationSignal = ForensicSignal;
export type ClaimStatus = ClaimClassificationStatus;
export type ClaimStatusLabel = string;

export interface EvidenceEvaluationResult {
  verdict: VerificationVerdict;
  verdictLabel: VerificationVerdictLabel;
  claimStatus: ClaimStatus;
  claimStatusLabel: ClaimStatusLabel;
  detectedLanguage?: string;
  statementType?: StatementCategory;
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
  timeline?: {
    eventDate?: string;
    publicationDate?: string;
    currentStatus?: string;
    temporalStatus?: 'past' | 'current' | 'future' | 'unknown';
    temporalClassification?: TemporalClassification;
    confirmationLevel?: ConfirmationLevel;
  };
  score?: number;
  confidence?: number;
  scoreUnavailableReason?: string;
  directAnswer?: string;
  reasoning?: string;
  explanation: string;
  supportingIndices?: number[];
  contradictingIndices?: number[];
  contextualIndices?: number[];
  evidenceLimitations?: string[];
}

export interface RealtimeVerificationOutput {
  verdict: VerificationVerdict;
  verdictLabel: VerificationVerdictLabel;
  claimStatus?: ClaimStatus;
  claimStatusLabel?: ClaimStatusLabel;
  detectedLanguage?: string;
  statementType?: StatementCategory;
  temporalClassification?: TemporalClassification;
  confirmationLevel?: ConfirmationLevel;
  timeline?: {
    eventDate?: string;
    publicationDate?: string;
    currentStatus?: string;
    temporalStatus?: 'past' | 'current' | 'future' | 'unknown';
    temporalClassification?: TemporalClassification;
    confirmationLevel?: ConfirmationLevel;
  };
  score?: number;
  confidence?: number;
  scoreUnavailableReason?: string;
  directAnswer?: string;
  reasoning?: string;
  queryType?: 'question' | 'claim' | string;
  explanation: string;
  claim: string;
  originalClaim: string;
  isLiveWebVerified: boolean;
  searchTimestamp: string;
  aiAnalysisStatus?: AiAnalysisStatus;
  aiNotice?: string;
  evidenceLimitations?: string[];
  signals: VerificationSignal[];
  supportingEvidence: VerifiedSource[];
  contradictingEvidence: VerifiedSource[];
  contextualEvidence: VerifiedSource[];
  sources: VerifiedSource[];
}

// ─── Authoritative domain classifications ───────────────────────────────────
const OFFICIAL_GOV_DOMAINS = [
  'gov.in', 'nic.in', 'pib.gov.in', 'isro.gov.in', 'rbi.org.in', 'who.int', 'cdc.gov',
  'gov', 'gov.uk', 'nasa.gov', 'un.org', 'mohfw.gov.in', 'eci.gov.in', 'mea.gov.in',
  'whitehouse.gov', 'icc-cricket.com', 'bcci.tv', 'olympics.com', 'fifa.com', 'europa.eu',
];

const ACCREDITED_NEWS_DOMAINS = [
  'reuters.com', 'apnews.com', 'thehindu.com', 'bbc.com', 'bbc.co.uk',
  'indianexpress.com', 'timesofindia.indiatimes.com', 'ndtv.com',
  'hindustantimes.com', 'bloomberg.com', 'deccanherald.com', 'ptinews.com', 'ani.in',
  'economictimes.indiatimes.com', 'livemint.com', 'business-standard.com',
  'forbes.com', 'wsj.com', 'nytimes.com', 'theguardian.com', 'wikipedia.org',
  'espncricinfo.com', 'cricinfo.com', 'cricbuzz.com', 'britannica.com',
  'snopes.com', 'factcheck.org', 'politifact.com', 'altnews.in', 'boomlive.in',
  'eenadu.net', 'sakshi.com', 'andhrajyothy.com', 'telanganatoday.com', 'dinamalar.com',
];

// ─── Multilingual & Romanized Telugu Understanding ──────────────────────────
const ROMANIZED_TELUGU_MARKERS = new Set([
  'ayyadu', 'ayyaru', 'ayindi', 'ayindhi', 'avuthadu', 'avutundi', 'avuthundi', 'avutaru',
  'undhi', 'undi', 'unnaru', 'unna', 'unnadi', 'ledu', 'ledhu', 'leru', 'kadu', 'kaadu',
  'chepparu', 'cheppadu', 'cheppindi', 'cheppindhi', 'gelichindi', 'gelichadu', 'gelicharu',
  'kottindi', 'kottadu', 'kottaru', 'annaru', 'annadu', 'annadhi', 'pettaru', 'pettadu',
  'vachindi', 'vachadu', 'vacharu', 'poyindi', 'poyadu', 'poyaru', 'jarigindi', 'jarigindhi',
  'repu', 'ninna', 'eeroju', 'eroju', 'entha', 'ela', 'enduku', 'evaru', 'ekkada',
  'chala', 'chaala', 'manchi', 'gurinchi', 'kosam', 'ippudu', 'appudu', 'kaani', 'kani',
  'mariyu', 'selavu', 'selavulu', 'varshalu', 'prabhutvam', 'nijama', 'nijam', 'abaddam',
  'abaddham', 'inka', 'malli', 'emiti', 'enti', 'ante', 'antey', 'chestunnaru', 'chestaru',
  'icharu', 'ichadu', 'teesukunnaru', 'marcharu', 'aagipoyindi',
]);

const ROMANIZED_TELUGU_TO_ENGLISH: Record<string, string> = {
  ayyadu: 'became',
  ayindi: 'became happened',
  ayyaru: 'became',
  avuthadu: 'will become',
  avutundi: 'will happen',
  avuthundi: 'will happen',
  gelichindi: 'won',
  gelichadu: 'won',
  gelicharu: 'won',
  kottindi: 'crossed scored',
  chepparu: 'announced said',
  annaru: 'said announced',
  selavu: 'holiday',
  selavulu: 'holidays',
  varshalu: 'heavy rains',
  prabhutvam: 'government',
  repu: 'tomorrow',
  ninna: 'yesterday',
  eeroju: 'today',
  eroju: 'today',
  nijama: 'is it true',
  ledu: 'no not',
  kadu: 'not',
  kaadu: 'not',
  undhi: 'is there',
  undi: 'is there',
};

const COMMON_ABBREVIATIONS: Record<string, string> = {
  DC: 'Delhi Capitals',
  RCB: 'Royal Challengers Bengaluru',
  CSK: 'Chennai Super Kings',
  MI: 'Mumbai Indians',
  SRH: 'Sunrisers Hyderabad',
  KKR: 'Kolkata Knight Riders',
  RR: 'Rajasthan Royals',
  PBKS: 'Punjab Kings',
  LSG: 'Lucknow Super Giants',
  GT: 'Gujarat Titans',
  PM: 'Prime Minister',
  CM: 'Chief Minister',
  IPL: 'Indian Premier League',
  ISRO: 'ISRO Indian Space Research Organisation',
  RBI: 'Reserve Bank of India',
  WHO: 'World Health Organization',
};

export interface LanguageDetectionResult {
  primaryLanguage: string;
  scriptType: 'telugu' | 'tamil' | 'hindi' | 'latin' | 'mixed';
  isRomanizedTelugu: boolean;
  isMixed: boolean;
  rssEdition: 'te' | 'ta' | 'hi' | 'en';
}

export function detectInputLanguage(text: string): LanguageDetectionResult {
  const hasTelugu = /[\u0C00-\u0C7F]/.test(text);
  const hasTamil = /[\u0B80-\u0BFF]/.test(text);
  const hasHindi = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);

  const scriptCount = [hasTelugu, hasTamil, hasHindi, hasLatin].filter(Boolean).length;
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const teluguRomanHits = tokens.filter((t) => ROMANIZED_TELUGU_MARKERS.has(t)).length;
  const isRomanizedTelugu = !hasTelugu && teluguRomanHits >= 1;

  if (hasTelugu) {
    return {
      primaryLanguage: hasLatin ? 'Mixed (Telugu + English)' : 'Telugu',
      scriptType: hasLatin ? 'mixed' : 'telugu',
      isRomanizedTelugu: false,
      isMixed: hasLatin,
      rssEdition: 'te',
    };
  }
  if (hasTamil) {
    return {
      primaryLanguage: hasLatin ? 'Mixed (Tamil + English)' : 'Tamil',
      scriptType: hasLatin ? 'mixed' : 'tamil',
      isRomanizedTelugu: false,
      isMixed: hasLatin,
      rssEdition: 'ta',
    };
  }
  if (hasHindi) {
    return {
      primaryLanguage: hasLatin ? 'Mixed (Hindi + English)' : 'Hindi',
      scriptType: hasLatin ? 'mixed' : 'hindi',
      isRomanizedTelugu: false,
      isMixed: hasLatin,
      rssEdition: 'hi',
    };
  }
  if (isRomanizedTelugu) {
    return {
      primaryLanguage: tokens.length > teluguRomanHits + 1 ? 'Mixed (Romanized Telugu + English)' : 'Romanized Telugu',
      scriptType: 'latin',
      isRomanizedTelugu: true,
      isMixed: tokens.length > teluguRomanHits + 1,
      rssEdition: 'en',
    };
  }
  return {
    primaryLanguage: scriptCount > 1 ? 'Mixed' : 'English',
    scriptType: 'latin',
    isRomanizedTelugu: false,
    isMixed: scriptCount > 1,
    rssEdition: 'en',
  };
}

export function expandMultilingualKeywords(text: string, lang: LanguageDetectionResult): string {
  const words = text.split(/\s+/).filter(Boolean);
  const expanded: string[] = [];
  for (const raw of words) {
    const cleanAlpha = raw.replace(/[^\p{L}\p{N}]/gu, '');
    const lower = cleanAlpha.toLowerCase();
    if (lang.isRomanizedTelugu && ROMANIZED_TELUGU_TO_ENGLISH[lower]) {
      expanded.push(ROMANIZED_TELUGU_TO_ENGLISH[lower]);
    } else if (COMMON_ABBREVIATIONS[cleanAlpha]) {
      expanded.push(COMMON_ABBREVIATIONS[cleanAlpha]);
    } else {
      expanded.push(raw);
    }
  }
  return expanded.join(' ');
}

// ─── Utility helpers ─────────────────────────────────────────────────────────

export function extractDomain(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return 'web-source';
  }
}

export function calculateSourceReliability(sourceName: string, url: string): number {
  const domain = extractDomain(url);
  const nameLower = (sourceName || '').toLowerCase();
  if (OFFICIAL_GOV_DOMAINS.some((d) => domain.endsWith(d) || domain.includes('.' + d))) return 99;
  if (ACCREDITED_NEWS_DOMAINS.some((d) => domain.includes(d) || nameLower.includes(d.split('.')[0]))) return 95;
  if (/reuters|associated press|bbc|pti|the hindu|indian express|times of india|ndtv|bloomberg|forbes|wikipedia|guardian|britannica|snopes|factcheck|politifact|eenadu|sakshi/i.test(nameLower)) return 94;
  return 85;
}

export function decodeHtmlEntities(str: string): string {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanSearchQuery(raw: string): string {
  return raw
    .replace(/['\u201C\u201D\u2018\u2019]/gu, ' ')
    .replace(/[^\p{L}\p{N}\s\u20B9$\u20AC\xA3%.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ─── 1. LIVE SEARCH: DuckDuckGo HTML Search ──────────────────────────────────
export async function searchDDG(query: string): Promise<VerifiedSource[]> {
  try {
    const cleanQ = cleanSearchQuery(query);
    if (!cleanQ) return [];
    const encoded = encodeURIComponent(cleanQ);
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encoded}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(7000),
    });

    if (!res.ok) return [];

    const html = await res.text();
    const results: VerifiedSource[] = [];

    const resultBlocks = html.split(/<div[^>]*class="[^"]*result__body[^"]*"[^>]*>/i);
    for (let i = 1; i < resultBlocks.length; i++) {
      const block = resultBlocks[i];
      const titleMatch = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const snippetMatch =
        block.match(/<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ||
        block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/span>/i);

      if (titleMatch) {
        let rawUrl = titleMatch[1];
        if (rawUrl.includes('uddg=')) {
          try {
            rawUrl = decodeURIComponent(rawUrl.split('uddg=')[1].split('&')[0]);
          } catch {}
        } else if (rawUrl.startsWith('//')) {
          rawUrl = 'https:' + rawUrl;
        }

        const title = decodeHtmlEntities(titleMatch[2]);
        const snippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]) : '';

        if (title && rawUrl.startsWith('http') && !rawUrl.includes('duckduckgo.com')) {
          results.push({
            name: title,
            headline: title,
            url: rawUrl,
            domain: extractDomain(rawUrl),
            reliability: calculateSourceReliability(title, rawUrl),
            snippet: snippet || title,
            contentInspected: false,
          });
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

// ─── 2. LIVE SEARCH: Google News RSS (English + Regional Languages) ──────────
export async function searchGoogleNews(
  query: string,
  edition: 'en' | 'te' | 'ta' | 'hi' = 'en'
): Promise<VerifiedSource[]> {
  try {
    const cleanQ = cleanSearchQuery(query);
    if (!cleanQ) return [];
    const encoded = encodeURIComponent(cleanQ);

    const localeParam =
      edition === 'te'
        ? 'hl=te&gl=IN&ceid=IN:te'
        : edition === 'ta'
          ? 'hl=ta&gl=IN&ceid=IN:ta'
          : edition === 'hi'
            ? 'hl=hi&gl=IN&ceid=IN:hi'
            : 'hl=en-IN&gl=IN&ceid=IN:en';

    const res = await fetch(`https://news.google.com/rss/search?q=${encoded}&${localeParam}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];

    const xml = await res.text();
    const items = xml.split('<item>');
    const sources: VerifiedSource[] = [];

    for (let i = 1; i < items.length && sources.length < 6; i++) {
      const item = items[i];
      const titleMatch = item.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/) || item.match(/<guid[^>]*>([\s\S]*?)<\/guid>/);
      const pubDateMatch = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const descMatch = item.match(/<description>([\s\S]*?)<\/description>/);
      const sourceMatch = item.match(/<source[^>]*>([\s\S]*?)<\/source>/);

      if (titleMatch && linkMatch) {
        const title = decodeHtmlEntities(titleMatch[1]);
        const link = linkMatch[1].trim();
        const sourceName = sourceMatch ? decodeHtmlEntities(sourceMatch[1]) : 'Google News';
        const pubDate = pubDateMatch ? pubDateMatch[1].trim() : '';
        const desc = descMatch ? decodeHtmlEntities(descMatch[1]) : '';
        const snippet = desc && desc.length > title.length ? desc : title;

        sources.push({
          name: title,
          headline: title,
          url: link,
          domain: extractDomain(link) === 'news.google.com' ? sourceName.toLowerCase().replace(/\s+/g, '') : extractDomain(link),
          pubDate: pubDate || undefined,
          reliability: calculateSourceReliability(sourceName, link),
          snippet,
          evidenceText: snippet,
          contentInspected: false,
        });
      }
    }
    return sources;
  } catch {
    return [];
  }
}

interface WikiSearchQueryData {
  query?: {
    search?: Array<{
      title?: string;
      snippet?: string;
    }>;
  };
}

interface WikiPageQueryData {
  query?: {
    pages?: Record<
      string,
      {
        extract?: string;
      }
    >;
  };
}

interface WikiSummaryData {
  extract?: string;
}

type WikiOpenSearchData = [string, string[], string[], string[]];

// ─── 3. LIVE SEARCH: Wikipedia — Full-Text MediaWiki Search + Summary ────────
export async function searchWikipediaWithSummary(query: string): Promise<VerifiedSource[]> {
  try {
    const cleanQ = cleanSearchQuery(query);
    if (!cleanQ || cleanQ.length < 2) return [];
    const encoded = encodeURIComponent(cleanQ);

    const headers = { 'User-Agent': 'VerifyAI-FactChecker/1.0 (https://verifyai.org; contact@verifyai.org)' };
    const results: VerifiedSource[] = [];
    const seenTitles = new Set<string>();

    try {
      const searchRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&srlimit=4&format=json`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      if (searchRes.ok) {
        const searchData = (await searchRes.json()) as WikiSearchQueryData;
        const items = searchData.query?.search || [];
        for (const item of items) {
          const title = item.title;
          if (title && !seenTitles.has(title.toLowerCase())) {
            seenTitles.add(title.toLowerCase());
            const snippet = decodeHtmlEntities(item.snippet || '');
            const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;

            let extract = snippet;
            let contentInspected = false;
            try {
              const fullRes = await fetch(
                `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=extracts&explaintext=true&format=json`,
                { headers, signal: AbortSignal.timeout(5000) }
              );
              if (fullRes.ok) {
                const fullData = (await fullRes.json()) as WikiPageQueryData;
                const pages = fullData.query?.pages || {};
                const firstPage = Object.values(pages)[0];
                if (firstPage?.extract && firstPage.extract.length > 50) {
                  extract = decodeHtmlEntities(firstPage.extract).slice(0, 8000);
                  contentInspected = true;
                }
              }
            } catch {}

            if (!contentInspected) {
              try {
                const sumRes = await fetch(
                  `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
                  { headers, signal: AbortSignal.timeout(5000) }
                );
                if (sumRes.ok) {
                  const sumData = (await sumRes.json()) as WikiSummaryData;
                  if (sumData.extract && sumData.extract.length > extract.length) {
                    extract = decodeHtmlEntities(sumData.extract);
                    contentInspected = true;
                  }
                }
              } catch {}
            }

            results.push({
              name: decodeHtmlEntities(title) + ' - Wikipedia',
              headline: decodeHtmlEntities(title),
              url: pageUrl,
              domain: 'en.wikipedia.org',
              snippet: snippet || extract.slice(0, 300),
              evidenceText: extract,
              reliability: 96,
              contentInspected,
            });
          }
        }
      }
    } catch {}

    if (results.length === 0) {
      try {
        const openRes = await fetch(
          `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encoded}&limit=3&namespace=0&format=json`,
          { headers, signal: AbortSignal.timeout(5000) }
        );
        if (openRes.ok) {
          const data = (await openRes.json()) as WikiOpenSearchData;
          const titles: string[] = data[1] || [];
          const urls: string[] = data[3] || [];
          for (let i = 0; i < Math.min(titles.length, 2); i++) {
            const title = titles[i];
            const pageUrl = urls[i];
            if (!title || !pageUrl || seenTitles.has(title.toLowerCase())) continue;
            seenTitles.add(title.toLowerCase());
            results.push({
              name: decodeHtmlEntities(title) + ' - Wikipedia',
              headline: decodeHtmlEntities(title),
              url: pageUrl,
              domain: 'en.wikipedia.org',
              snippet: decodeHtmlEntities(title),
              reliability: 94,
              contentInspected: false,
            });
          }
        }
      } catch {}
    }

    return results;
  } catch {
    return [];
  }
}

// ─── 4. Generic Entity Extraction (Latin + Unicode + Abbreviations) ─────────
export function extractEntities(text: string): string[] {
  const entities: string[] = [];

  const multiWordRegex = /\b([A-Z0-9][a-zA-Z0-9]*(?:\s+[A-Z0-9][a-zA-Z0-9]*)+)\b/g;
  let m;
  while ((m = multiWordRegex.exec(text)) !== null) {
    const ent = m[1].trim();
    if (!/^(The|This|That|What|When|Where|Which|Why|How|Yesterday|Today|Tomorrow)$/i.test(ent)) {
      if (!entities.includes(ent)) entities.push(ent);
    }
  }

  const singleWordRegex = /\b([A-Z0-9]{2,}|[A-Z][a-z]{2,})\b/g;
  while ((m = singleWordRegex.exec(text)) !== null) {
    const ent = m[1].trim();
    const isStopWord = /^(The|This|That|What|When|Where|Which|Why|How|Yesterday|Today|Tomorrow|Yes|No|Not|Who|Whom|Whose|Did|Does|Was|Were|Are|Has|Have|Had|Will|Can|Could|Should|Would|And|For|With|From|Into|About|After|Before|Between|Under|Over|City|State|Country|Capital|President|Prime|Minister|Leader|Founder|Creator|Author|Director|Ocean|Sea|River|Lake|Island|Day|Year|Month)$/i.test(ent);
    if (!isStopWord && !entities.some((e) => e.toLowerCase().includes(ent.toLowerCase()))) {
      if (!entities.includes(ent)) entities.push(ent);
    }
    if (COMMON_ABBREVIATIONS[ent] && !entities.includes(COMMON_ABBREVIATIONS[ent])) {
      entities.push(COMMON_ABBREVIATIONS[ent]);
    }
  }

  // Also capture non-Latin script tokens (Telugu, Tamil, Hindi) so multilingual claims retain entity keywords
  const nonLatinTokens = text.match(/[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F]{2,}/g) || [];
  for (const tok of nonLatinTokens) {
    if (!entities.includes(tok)) {
      entities.push(tok);
    }
  }

  if (entities.length === 0) {
    const instRegex = /\b([a-z0-9]+(?:\s+[a-z0-9]+)*\s+(?:college|university|institute|school|hospital|temple|stadium|airport|bank|board))\b/gi;
    let im;
    while ((im = instRegex.exec(text)) !== null) {
      if (!entities.includes(im[1].trim())) entities.push(im[1].trim());
    }
    const locRegex = /\b(?:in|at|near|from)\s+([a-z]{3,})\b/gi;
    let lm;
    while ((lm = locRegex.exec(text)) !== null) {
      if (!/^(the|this|that|your|their|some|each)$/i.test(lm[1])) {
        if (!entities.includes(lm[1].trim())) entities.push(lm[1].trim());
      }
    }
  }

  return entities;
}

// ─── 5. Generic Proposition Extraction ───────────────────────────────────────
export interface FactualProposition {
  type: 'attribute_copula' | 'location_containment' | 'action_event' | 'generic';
  subject?: string;
  attribute?: string;
  claimedValue?: string;
  action?: string;
  entities: string[];
}

export function extractProposition(claim: string): FactualProposition {
  const text = claim.trim().replace(/\.$/, '');
  const entities = extractEntities(text);

  const p1 = text.match(/^(?:the\s+)?([a-z\s]+?)\s+of\s+([A-Za-z0-9\s]+?)\s+(?:is|was|are|were|became)\s+(?:the\s+)?([A-Za-z0-9\s]+)$/i);
  if (p1) return { type: 'attribute_copula', attribute: p1[1].trim().toLowerCase(), subject: p1[2].trim(), claimedValue: p1[3].trim(), entities };

  const p2 = text.match(/^([A-Za-z0-9\s]+?)\s+(?:is|was|became|serves as|acts as)\s+(?:the\s+)?([a-z\s]+?)\s+of\s+([A-Za-z0-9\s]+)$/i);
  if (p2) return { type: 'attribute_copula', attribute: p2[2].trim().toLowerCase(), subject: p2[3].trim(), claimedValue: p2[1].trim(), entities };

  const p3 = text.match(/^([A-Za-z0-9\s]+?)'s\s+([a-z\s]+?)\s+(?:is|was)\s+(?:the\s+)?([A-Za-z0-9\s]+)$/i);
  if (p3) return { type: 'attribute_copula', attribute: p3[2].trim().toLowerCase(), subject: p3[1].trim(), claimedValue: p3[3].trim(), entities };

  const p4 = text.match(/^(?:the\s+)?([A-Za-z0-9\s]+?)\s+(?:is located in|is situated in|is in|stands in)\s+([A-Za-z0-9\s]+)$/i);
  if (p4) return { type: 'location_containment', subject: p4[1].trim(), claimedValue: p4[2].trim(), entities };

  return { type: 'generic', entities };
}

// ─── 6. Generic Claim Component Decomposition & Temporal Classifier ──────────
export interface RoleAssertion {
  person: string;
  role: string;
  organization: string;
}

export interface ClaimComponents {
  entities: string[];
  actionPredicate?: string;
  roleAssertion?: RoleAssertion;
  numericalValues: string[];
  temporalValues: string[];
  relationalTarget?: string;
  qualifiers: string[];
}

export function classifyStatementAndTemporal(claim: string): {
  statementType: StatementCategory;
  temporalClassification: TemporalClassification;
  temporalStatus: 'past' | 'current' | 'future' | 'unknown';
  isOpinion: boolean;
  isPrediction: boolean;
  isFutureScheduled: boolean;
  isRumour: boolean;
  isHistorical: boolean;
} {
  const lower = claim.toLowerCase();
  const currentYear = new Date().getFullYear();

  const years = (lower.match(/\b(19\d{2}|20\d{2})\b/g) || []).map((y) => Number(y));
  const hasFutureYear = years.some((y) => y > currentYear);
  const hasPastYear = years.some((y) => y < currentYear);

  const isQuestion = isQuestionInput(claim);
  const isOpinion =
    /\b(?:best\s+ever|worst\s+ever|greatest\s+of\s+all\s+time|most\s+beautiful|in\s+my\s+opinion|i\s+think|i\s+believe|should\s+be|deserves\s+to\s+win)\b/i.test(lower);
  const isRumour =
    /\b(?:rumou?r|unconfirmed|viral\s+buzz|allegedly|speculated|grapevine|gossip|leaked\s+buzz)\b/i.test(lower);
  const isFutureScheduledPhrase =
    /\b(?:officially\s+scheduled|will\s+host|will\s+co-host|set\s+to\s+take\s+place|scheduled\s+for|confirmed\s+host|officially\s+announced\s+for)\b/i.test(lower);
  const isPredictionPhrase =
    /\b(?:will\s+(?:win|become|be\s+crowned|beat|cross|reach|break)|expected\s+to|predicted\s+to|likely\s+to|forecast|projected\s+to|avuthadu|avutundi|avuthundi)\b/i.test(lower);

  const isPrediction = (isPredictionPhrase || (hasFutureYear && /\bwill\b/i.test(lower))) && !isFutureScheduledPhrase;
  const isFutureScheduled = isFutureScheduledPhrase || (hasFutureYear && /\b(?:olympics|world cup|scheduled|host)\b/i.test(lower) && !isPredictionPhrase);
  const isHistorical = hasPastYear || /\b(?:former|formerly|was\s+the|served\s+as|in\s+history|ancient)\b/i.test(lower);

  let temporalClassification: TemporalClassification = 'UNKNOWN';
  let temporalStatus: 'past' | 'current' | 'future' | 'unknown' = 'unknown';

  if (isRumour) {
    temporalClassification = 'RUMOUR';
    temporalStatus = 'current';
  } else if (isFutureScheduled) {
    temporalClassification = 'FUTURE_SCHEDULED';
    temporalStatus = 'future';
  } else if (isPrediction) {
    temporalClassification = 'PREDICTION_SPECULATION';
    temporalStatus = 'future';
  } else if (/\b(?:officially\s+confirmed|official\s+confirmation)\b/i.test(lower)) {
    temporalClassification = 'OFFICIAL_CONFIRMATION';
    temporalStatus = hasFutureYear ? 'future' : 'current';
  } else if (/\b(?:announced|announces|announcement)\b/i.test(lower)) {
    temporalClassification = 'ANNOUNCEMENT';
    temporalStatus = hasFutureYear ? 'future' : 'current';
  } else if (isHistorical) {
    temporalClassification = 'HISTORICAL_EVENT';
    temporalStatus = 'past';
  } else if (/\b(?:today|currently|now|recently|breaking|this\s+week|this\s+month|ayyadu|ayindi|gelichindi)\b/i.test(lower)) {
    temporalClassification = 'CURRENT_EVENT';
    temporalStatus = 'current';
  }

  let statementType: StatementCategory = 'FACTUAL_CLAIM';
  if (isOpinion) statementType = 'OPINION';
  else if (isRumour) statementType = 'RUMOUR';
  else if (isFutureScheduled) statementType = 'FUTURE_SCHEDULED';
  else if (isPrediction) statementType = 'PREDICTION';
  else if (isHistorical) statementType = 'HISTORICAL_CLAIM';
  else if (isQuestion) statementType = 'DIRECT_QUESTION';
  else if (temporalClassification === 'CURRENT_EVENT') statementType = 'CURRENT_EVENT';

  return {
    statementType,
    temporalClassification,
    temporalStatus,
    isOpinion,
    isPrediction,
    isFutureScheduled,
    isRumour,
    isHistorical,
  };
}

export function extractClaimComponents(claim: string): ClaimComponents {
  const text = claim.trim();
  const textLower = text.toLowerCase();
  const entities = extractEntities(text);

  const numericalValues: string[] = [];
  const numRegex = /(?:\u20B9|\$|\u20AC|\xA3|rs\.?|inr|usd)?\s*(\d+(?:[.,]\d+)?)\s*(?:cr|crore|crores|k|m|million|billion|b|lakh|lakhs|%|percent)?/gi;
  let nMatch;
  while ((nMatch = numRegex.exec(textLower)) !== null) {
    const rawNum = nMatch[0].trim();
    if (rawNum.length > 0 && /\d/.test(rawNum)) {
      if (!numericalValues.includes(rawNum)) numericalValues.push(rawNum);
    }
  }

  const temporalValues: string[] = [];
  const yearMatch = textLower.match(/\b(19\d{2}|20\d{2})\b/g);
  if (yearMatch) for (const y of yearMatch) if (!temporalValues.includes(y)) temporalValues.push(y);
  const dateMatch = textLower.match(/\b(\d{1,2}\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+\d{2,4})?)\b/i);
  if (dateMatch) temporalValues.push(dateMatch[1]);
  const relMatch = textLower.match(/\b(yesterday|today|last week|last month|this year|currently|now|recently|repu|ninna|eeroju)\b/i);
  if (relMatch) temporalValues.push(relMatch[1]);

  const actionRegex = /\b(won|lost|defeated|beat|topped|ranked|founded|created|started|established|invented|discovered|sank|died|killed|married|appointed|resigned|elected|launched|built|acquired|bought|sold|crossed|earned|collected|announced|achieved|scored|completed|signed|joined|left|fired|hired|merged|released|published|directed|produced|starred|acted|received|awarded|banned|blocked|suspended|withdrew|quit|retired|ayyadu|avuthadu|gelichindi|kottindi)\b/i;
  const aMatch = textLower.match(actionRegex);
  const actionPredicate = aMatch ? aMatch[1].toLowerCase() : undefined;

  let roleAssertion: RoleAssertion | undefined;
  const roleMatch = text.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(?:is|was|became|serves as|acts as|appointed as)\s+(?:the\s+)?([a-z\s]+?)\s+of\s+([A-Z0-9][a-z0-9]+(?:\s+[A-Z0-9][a-z0-9]+)*)\b/i);
  if (roleMatch) {
    roleAssertion = { person: roleMatch[1].trim(), role: roleMatch[2].trim(), organization: roleMatch[3].trim() };
  }

  const relRegex = /\b(against|vs\.?|versus|with|by|from|to)\s+([a-z0-9\s]+?)(?:\s+(?:in|at|on|for|during|final|semi-final|match)|$)/i;
  const rMatch = textLower.match(relRegex);
  let relationalTarget: string | undefined;
  if (rMatch) relationalTarget = rMatch[2].trim().replace(/^(the|a|an)\s+/i, '');

  const qualifiers: string[] = [];
  if (/\bfinal\b/i.test(textLower)) qualifiers.push('final');
  if (/\bsemi[- ]?final\b/i.test(textLower)) qualifiers.push('semi-final');
  if (/\bquarter[- ]?final\b/i.test(textLower)) qualifiers.push('quarter-final');
  if (/\bday\s*\d+\b/i.test(textLower)) qualifiers.push('day');
  if (/\bopening\s+day\b/i.test(textLower)) qualifiers.push('opening day');
  if (/\bopening\s+weekend\b/i.test(textLower)) qualifiers.push('opening weekend');
  if (/\blifetime\b/i.test(textLower)) qualifiers.push('lifetime');
  if (/\bworldwide\s+gross\b/i.test(textLower)) qualifiers.push('worldwide gross');
  else if (/\bworldwide\b/i.test(textLower)) qualifiers.push('worldwide');
  if (/\bindia\s+gross\b/i.test(textLower)) qualifiers.push('india gross');
  if (/\bindia\s+net\b|\bindia\s+nett\b/i.test(textLower)) qualifiers.push('india net');
  if (/\bpre[- ]?release\b/i.test(textLower)) qualifiers.push('pre-release');
  if (/\btarget\b|\bexpectation\b|\bprojected\b|\bpredicted\b/i.test(textLower)) qualifiers.push('target/expectation');
  if (/\bcurrent(?:ly)?\b/i.test(textLower)) qualifiers.push('current');
  if (/\bformer(?:ly)?\b/i.test(textLower)) qualifiers.push('former');

  return { entities, actionPredicate, roleAssertion, numericalValues, temporalValues, relationalTarget, qualifiers };
}

// ─── 7. Unicode-Aware Source Relevance Scoring ──────────────────────────────
function calculateSourceRelevance(source: VerifiedSource, claim: string, components: ClaimComponents): number {
  const text = `${source.evidenceText || ''} ${source.snippet || ''} ${source.name || ''}`.toLowerCase();

  const stopWords = new Set([
    'the', 'is', 'at', 'which', 'on', 'a', 'an', 'in', 'and', 'or', 'to', 'for', 'of', 'with', 'by',
    'new', 'has', 'have', 'had', 'was', 'were', 'will', 'be', 'this', 'that', 'from', 'day',
    'its', 'their', 'they', 'what', 'when', 'who', 'where', 'why', 'how', 'did', 'does', 'do',
    'current', 'date', 'tell', 'me', 'about', 'can', 'could', 'would', 'should', 'there',
    ...ROMANIZED_TELUGU_MARKERS,
  ]);

  const claimWords = claim
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stopWords.has(w));

  const genericWords = new Set([
    'announced', 'offically', 'officially', 'students', 'college', 'university', 'people', 'government',
    'against', 'between', 'during', 'country', 'report', 'reports', 'claimed', 'claims', 'update', 'status',
  ]);
  const anchorTerms = claimWords.filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !genericWords.has(w));

  if (anchorTerms.length > 0) {
    const anchorHits = anchorTerms.filter((term) => text.includes(term)).length;
    if (anchorHits === 0) {
      return 0; // Unrelated topic
    }
  }

  let entityHits = 0;
  for (const ent of components.entities) {
    const e = ent.toLowerCase().trim();
    if (e.length >= 2 && text.includes(e)) entityHits++;
  }
  const entityCoverage = components.entities.length ? Math.min(1, entityHits / components.entities.length) : 0;

  const wordHits = claimWords.filter((w) => text.includes(w)).length;
  const wordCoverage = claimWords.length ? Math.min(1, wordHits / claimWords.length) : 0;

  const predicateTerms = [
    components.actionPredicate,
    components.roleAssertion?.role,
    components.roleAssertion?.organization,
    components.relationalTarget,
    ...components.temporalValues,
    ...components.numericalValues,
    ...components.qualifiers,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  const predicateHits = predicateTerms.filter((term) => text.includes(term)).length;
  const predicateCoverage = predicateTerms.length ? Math.min(1, predicateHits / predicateTerms.length) : 0;

  const reliability = Math.max(0, Math.min(100, source.reliability || 0));
  const hasEvidence = (source.evidenceText || source.snippet || '').trim().length >= 40;
  const phraseBonus = text.includes(claim.toLowerCase().trim()) ? 15 : 0;

  return Math.min(
    100,
    entityCoverage * 30 +
      wordCoverage * 30 +
      predicateCoverage * 20 +
      reliability * 0.1 +
      (hasEvidence ? 8 : 0) +
      phraseBonus
  );
}

// ─── 8. Smarter HTML Evidence Fetcher (Extracts PubDate & Content) ───────────
function extractPubDateFromHtml(html: string): string | undefined {
  const metaMatch =
    html.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|pubdate|publishdate|date|DC\.date\.issued|og:updated_time)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:article:published_time|pubdate|publishdate|date)["']/i);
  if (metaMatch?.[1]) return metaMatch[1].trim();
  const timeMatch = html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  if (timeMatch?.[1]) return timeMatch[1].trim();
  return undefined;
}

async function fetchPageEvidence(url: string): Promise<{ text: string; pubDate?: string; contentInspected: boolean }> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VerifyAI/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.7',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return { text: '', contentInspected: false };
    const contentType = res.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml\+xml|text\/plain/i.test(contentType)) {
      return { text: '', contentInspected: false };
    }
    const raw = await res.text();
    const pubDate = extractPubDateFromHtml(raw);

    const stripped = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

    const articleMatch = stripped.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
    if (articleMatch) {
      const text = decodeHtmlEntities(articleMatch[1]);
      if (text.length >= 200) return { text: text.slice(0, 14000), pubDate, contentInspected: true };
    }

    const mainMatch = stripped.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    if (mainMatch) {
      const text = decodeHtmlEntities(mainMatch[1]);
      if (text.length >= 200) return { text: text.slice(0, 14000), pubDate, contentInspected: true };
    }

    const contentMatch = stripped.match(/<div[^>]*(?:id|class)="[^"]*(?:content|article-body|story-body|article-content|mw-content-text|main-content)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (contentMatch) {
      const text = decodeHtmlEntities(contentMatch[1]);
      if (text.length >= 200) return { text: text.slice(0, 14000), pubDate, contentInspected: true };
    }

    const fullText = decodeHtmlEntities(stripped.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (fullText.length >= 120) {
      return { text: fullText.slice(0, 12000), pubDate, contentInspected: true };
    }
    return { text: '', pubDate, contentInspected: false };
  } catch {
    return { text: '', contentInspected: false };
  }
}

async function hydrateSourceEvidence(sources: VerifiedSource[]): Promise<VerifiedSource[]> {
  const candidates = sources.slice(0, 10);
  const hydrated = await Promise.all(
    candidates.map(async (source) => {
      if (source.evidenceText && source.evidenceText.trim().length >= 80 && source.contentInspected) {
        return source;
      }
      if (source.domain?.includes('wikipedia') && source.snippet && source.snippet.trim().length >= 60) {
        return { ...source, evidenceText: source.evidenceText || source.snippet };
      }
      const page = await fetchPageEvidence(source.url);
      if (page.text && page.text.trim().length >= 80) {
        return {
          ...source,
          evidenceText: page.text,
          pubDate: source.pubDate || page.pubDate,
          contentInspected: page.contentInspected,
        };
      }
      if (source.snippet && source.snippet.trim().length >= 30) {
        return { ...source, evidenceText: source.evidenceText || source.snippet, contentInspected: false };
      }
      return source;
    })
  );
  return [...hydrated, ...sources.slice(24)];
}

// ─── 9. Multi-Engine Live Search Aggregator (English + Regional) ────────────
export async function executeLiveWebSearch(query: string): Promise<VerifiedSource[]> {
  const cleanQ = cleanSearchQuery(query);
  if (!cleanQ) return [];

  const lang = detectInputLanguage(query);
  const expandedQuery = cleanSearchQuery(expandMultilingualKeywords(query, lang));
  const prop = extractProposition(expandedQuery || query);
  const components = extractClaimComponents(expandedQuery || query);
  const entities = components.entities;

  const keywords = (expandedQuery || cleanQ).split(/\s+/).filter(
    (w) =>
      w.length > 2 &&
      !/^(the|and|for|with|that|this|from|about|against|into|won|lost|was|were|has|have|did|does|is|are|of|to|in)$/i.test(w)
  );
  const coreQuery = keywords.slice(0, 8).join(' ');

  const subjectAngle =
    prop.subject && prop.claimedValue ? `${prop.subject} ${prop.attribute || ''} ${prop.claimedValue}`.trim() : '';
  const entityAngle = entities.slice(0, 4).join(' ');
  const factCheckAngle = `${coreQuery} fact check`;
  const verifyAngle = `${coreQuery} true or false verified`;
  const roleAngle = components.roleAssertion
    ? `${components.roleAssertion.person} ${components.roleAssertion.role} ${components.roleAssertion.organization}`
    : '';

  const searchQueries = Array.from(
    new Set(
      [cleanQ, expandedQuery, coreQuery, subjectAngle, entityAngle, factCheckAngle, verifyAngle, roleAngle]
        .map(cleanSearchQuery)
        .filter((q) => q.length >= 3)
    )
  );

  const wikiQueries = Array.from(
    new Set(
      [
        cleanQ,
        expandedQuery,
        prop.claimedValue || '',
        prop.subject || '',
        prop.claimedValue && prop.subject ? `${prop.claimedValue} ${prop.subject}` : '',
        ...entities.slice(0, 4),
        roleAngle,
        coreQuery,
      ]
        .map(cleanSearchQuery)
        .filter((q) => q.length >= 2 && !/^\d{4}$/.test(q))
    )
  );

  const ddgPromises = searchQueries.slice(0, 6).map((q) => searchDDG(q));
  const newsPromises: Array<Promise<VerifiedSource[]>> = searchQueries
    .slice(0, 3)
    .map((q) => searchGoogleNews(q, 'en'));
  if (lang.rssEdition !== 'en') {
    newsPromises.push(searchGoogleNews(cleanQ, lang.rssEdition));
  }
  const wikiPromises = wikiQueries.slice(0, 5).map((q) => searchWikipediaWithSummary(q));

  const groups = await Promise.all([...ddgPromises, ...newsPromises, ...wikiPromises]);

  const seenUrls = new Set<string>();
  const combined: VerifiedSource[] = [];
  for (const group of groups) {
    for (const item of group) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      combined.push(item);
    }
  }

  const hydrated = await hydrateSourceEvidence(combined.slice(0, 32));

  const ranked = hydrated
    .map((source) => {
      const relevance = Math.max(
        calculateSourceRelevance(source, query, components),
        expandedQuery && expandedQuery !== cleanQ ? calculateSourceRelevance(source, expandedQuery, components) : 0
      );
      const hasEvidence = (source.evidenceText || source.snippet || '').trim().length >= 40;
      const domain = (source.domain || extractDomain(source.url)).toLowerCase();

      let qualityBonus = 0;
      if (OFFICIAL_GOV_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) qualityBonus += 8;
      if (ACCREDITED_NEWS_DOMAINS.some((d) => domain.includes(d))) qualityBonus += 5;
      if (domain.includes('wikipedia.org')) qualityBonus += 2;

      return {
        ...source,
        relevanceScore: relevance,
        score: relevance > 0 ? relevance * 0.72 + (source.reliability || 50) * 0.23 + qualityBonus + (hasEvidence ? 4 : -8) : 0,
      };
    })
    .filter((s) => (s.relevanceScore || 0) >= 15)
    .sort((a, b) => (b.score || 0) - (a.score || 0));

  const evidence = ranked.filter((s) => (s.evidenceText || s.snippet || '').trim().length >= 30);
  const metadataOnly = ranked.filter((s) => !((s.evidenceText || s.snippet || '').trim().length >= 30));
  return [...evidence, ...metadataOnly].slice(0, 20);
}

// ─── 10. Question vs. Claim Classifier ───────────────────────────────────────
function isQuestionInput(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.endsWith('?')) return true;
  return /^(who|what|when|where|why|how|is|are|was|were|did|does|do|can|will|has|have|which|whose|whom)\b/i.test(t);
}

// ─── 11. Evidence-Grounded AI Reasoning Engine (Multilingual & Temporal) ──────
export interface AiEvaluationOutcome {
  result: EvidenceEvaluationResult | null;
  status: AiAnalysisStatus;
  notice?: string;
}

async function evaluateEvidenceWithAI(
  claim: string,
  liveSources: VerifiedSource[],
  langInfo: LanguageDetectionResult
): Promise<AiEvaluationOutcome> {
  const topSources = liveSources
    .filter((s) => (s.evidenceText || s.snippet || '').trim().length >= 30)
    .sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0))
    .slice(0, 10);

  const evidenceText = topSources
    .map((s, idx) => {
      const text = (s.evidenceText || '').trim() || (s.snippet || '').trim();
      const inspectionNote = s.contentInspected ? 'Full article/extract inspected' : 'Headline/snippet only (full page content unavailable)';
      return `[Source ${idx + 1}]
Title: ${s.name}
Domain: ${s.domain || ''}
Published Date: ${s.pubDate || 'Unknown'}
Inspection Status: ${inspectionNote}
URL: ${s.url}
Actual retrieved content / report:
${text || '(no content retrieved)'}`;
    })
    .join('\n\n---\n\n');

  const todayIso = new Date().toISOString().split('T')[0];

  const systemPrompt = `You are the strict, multilingual, temporal-aware real-time fact verification engine for VerifyAI.
Current Reference Date: ${todayIso}
Detected Input Language Hint: ${langInfo.primaryLanguage}${langInfo.isRomanizedTelugu ? ' (Romanized Telugu — interpret Telugu words accurately, do not misread as English)' : ''}

Your task is to verify the USER'S COMPLETE CLAIM using ONLY the RETRIEVED LIVE EVIDENCE provided below.
Do NOT invent facts, URLs, or publication dates. Rely EXCLUSIVELY on the ACTUAL CONTENT provided.
Search-result titles, headlines, domains, URLs, and metadata alone are NOT sufficient proof unless corroborated by article text; if only headlines/snippets are available, explicitly state that limitation.

VERIFICATION PROTOCOL:
1. MULTILINGUAL UNDERSTANDING:
   - Understand English, Telugu (తెలుగు), Romanized Telugu (e.g., "ayyadu" = became, "avuthadu" = will become, "gelichindi" = won), Tamil (தமிழ்), Hindi (हिन्दी), and mixed-language text directly.
   - Write "explanation" and "directAnswer" in the USER'S INPUT LANGUAGE (${langInfo.primaryLanguage}) when natural and clear (for Romanized Telugu, respond in clear simple English or Telugu-mixed clarity).
2. STATEMENT TYPE & TEMPORAL CLASSIFICATION (CRITICAL):
   - Distinguish: HISTORICAL_EVENT, CURRENT_EVENT, FUTURE_SCHEDULED (officially confirmed for future), PREDICTION_SPECULATION (e.g., "X will become captain in 2027" or "Team will win"), RUMOUR, ANNOUNCEMENT, OFFICIAL_CONFIRMATION, OPINION.
   - NEVER treat a future prediction as already accomplished!
   - NEVER treat an old article as proof of a current situation without checking publicationDate vs eventDate.
   - For subjective opinions or unverifiable statements, return UNVERIFIED / INSUFFICIENT EVIDENCE and state why.
3. EVIDENCE STANCE SEPARATION:
   - Classify retrieved sources by 1-based index into supportingIndices, contradictingIndices, and contextualIndices.
   - Topic adjacency is NOT support: an article mentioning the same person or year about a different topic is UNRELATED.
4. VERDICTS (Choose exactly ONE):
   - "TRUE / SUPPORTED" — reliable evidence supports the claim (verified historical event, confirmed current state, or officially confirmed future schedule).
   - "FALSE / CONTRADICTED" — reliable evidence directly contradicts the claim.
   - "PARTLY TRUE" — some important parts are supported while others are contradicted or inaccurate.
   - "MISLEADING / OUT OF CONTEXT" — true elements presented in a materially misleading way (e.g., old event circulated as breaking news).
   - "UNVERIFIED / INSUFFICIENT EVIDENCE" — insufficient, conflicting, headline-only, unconfirmed prediction/rumour, or subjective opinion.
5. NO ARBITRARY SCORES:
   - Do NOT invent numerical scores or fake confidence probabilities.

Output ONLY valid JSON with no markdown:
{
  "verdict": "TRUE" | "FALSE" | "PARTLY_TRUE" | "MISLEADING" | "UNVERIFIED",
  "verdictLabel": "TRUE / SUPPORTED" | "FALSE / CONTRADICTED" | "PARTLY TRUE" | "MISLEADING / OUT OF CONTEXT" | "UNVERIFIED / INSUFFICIENT EVIDENCE",
  "claimStatus": "CURRENTLY_SUPPORTED" | "HISTORICAL_OUTDATED" | "OFFICIALLY_SCHEDULED_FUTURE" | "PREDICTION_OR_SPECULATION" | "RUMOUR_UNCONFIRMED" | "FALSE_CONTRADICTED" | "PARTLY_TRUE" | "MISLEADING_WRONG_CONTEXT" | "UNVERIFIED_INSUFFICIENT_EVIDENCE",
  "detectedLanguage": "<detected language>",
  "statementType": "DIRECT_QUESTION" | "NEWS_CLAIM" | "HISTORICAL_CLAIM" | "CURRENT_EVENT" | "PREDICTION" | "FUTURE_SCHEDULED" | "OPINION" | "RUMOUR" | "UNVERIFIABLE_STATEMENT" | "FACTUAL_CLAIM",
  "temporalClassification": "HISTORICAL_EVENT" | "CURRENT_EVENT" | "FUTURE_SCHEDULED" | "PREDICTION_SPECULATION" | "RUMOUR" | "ANNOUNCEMENT" | "OFFICIAL_CONFIRMATION" | "UNKNOWN",
  "confirmationLevel": "OFFICIALLY_CONFIRMED" | "REPORTED_NOT_CONFIRMED" | "SCHEDULED_FUTURE" | "PREDICTION_SPECULATION" | "CONTRADICTED" | "INSUFFICIENT_EVIDENCE",
  "supportingIndices": [1],
  "contradictingIndices": [],
  "contextualIndices": [],
  "directAnswer": "<1 short direct sentence>",
  "timeline": {
    "eventDate": "<event date/year if mentioned, else null>",
    "publicationDate": "<evidence publication date if available, else null>",
    "temporalStatus": "past" | "current" | "future" | "unknown"
  },
  "evidenceLimitations": ["<any limitation, e.g., headline-only sources or missing official confirmation>"],
  "explanation": "<1-2 concise sentences stating the verdict, reasoning, and relevant dates/context>"
}`;

  const prompt = `${systemPrompt}\n\nUSER CLAIM:\n"${claim}"\n\nRETRIEVED LIVE EVIDENCE:\n${evidenceText || '(No readable page content was retrieved. Return UNVERIFIED.)'}`;

  const callResult = await geminiClient.generateContent(prompt, {
    responseMimeType: 'application/json',
    temperature: 0.0,
  });

  if (!callResult.success) {
    let notice = 'AI evaluation unavailable. Verdict evaluated via deterministic web evidence cross-referencing.';
    if (callResult.failureReason === 'QUOTA_EXHAUSTED') {
      notice = 'Gemini API daily free-tier quota capacity is currently exhausted. Verdict evaluated via deterministic web evidence cross-referencing.';
    } else if (callResult.failureReason === 'INVALID_API_KEY') {
      notice = 'Configured Gemini API key is invalid or lacks permissions. Falling back to deterministic web evidence cross-referencing.';
    } else if (callResult.failureReason === 'RATE_LIMIT_TRANSIENT') {
      notice = 'Gemini API rate limit reached. Deterministic evidence evaluation applied.';
    } else if (callResult.failureReason === 'INVALID_RESPONSE') {
      notice = 'Gemini API returned malformed output. Deterministic evidence evaluation applied.';
    }
    return {
      result: null,
      status: (callResult.failureReason as AiAnalysisStatus) || 'UNAVAILABLE',
      notice,
    };
  }

  const parsed = callResult.data;
  if (!parsed || typeof parsed !== 'object') {
    return {
      result: null,
      status: 'INVALID_RESPONSE',
      notice: 'AI Engine output could not be parsed. Deterministic evidence evaluation applied.',
    };
  }

  const rawVerdict = String(parsed.verdict || '').toUpperCase();
  const rawLabel = String(parsed.verdictLabel || '').toUpperCase();

  let verdict: VerificationVerdict = 'UNVERIFIED';
  let verdictLabel: VerificationVerdictLabel = 'UNVERIFIED / INSUFFICIENT EVIDENCE';

  if (rawVerdict.includes('PARTLY') || rawLabel.includes('PARTLY')) {
    verdict = 'PARTLY_TRUE';
    verdictLabel = 'PARTLY TRUE';
  } else if (rawVerdict.includes('MISLEAD') || rawLabel.includes('MISLEAD') || rawLabel.includes('CONTEXT')) {
    verdict = 'MISLEADING';
    verdictLabel = 'MISLEADING / OUT OF CONTEXT';
  } else if (rawVerdict === 'TRUE' || rawVerdict.includes('SUPPORT') || rawLabel.includes('SUPPORT')) {
    verdict = 'TRUE';
    verdictLabel = 'TRUE / SUPPORTED';
  } else if (rawVerdict === 'FALSE' || rawVerdict.includes('CONTRADICT') || rawLabel.includes('CONTRADICT')) {
    verdict = 'FALSE';
    verdictLabel = 'FALSE / CONTRADICTED';
  } else {
    verdict = 'UNVERIFIED';
    verdictLabel = 'UNVERIFIED / INSUFFICIENT EVIDENCE';
  }

  const norm = String(parsed.claimStatus || '').toUpperCase();
  const claimStatus: ClaimStatus =
    norm.includes('PREDICT') || norm.includes('SPECULAT')
      ? 'PREDICTION_OR_SPECULATION'
      : norm.includes('RUMOUR') || norm.includes('RUMOR')
        ? 'RUMOUR_UNCONFIRMED'
        : norm.includes('FUTURE') || norm.includes('SCHEDULE')
          ? 'OFFICIALLY_SCHEDULED_FUTURE'
          : norm.includes('HISTORIC') || norm.includes('OUTDATED')
            ? 'HISTORICAL_OUTDATED'
            : norm.includes('PARTLY')
              ? 'PARTLY_TRUE'
              : norm.includes('MISLEAD') || norm.includes('CONTEXT')
                ? 'MISLEADING_WRONG_CONTEXT'
                : norm.includes('CONTRADICT') || norm.includes('FALSE')
                  ? 'FALSE_CONTRADICTED'
                  : verdict === 'TRUE'
                    ? 'CURRENTLY_SUPPORTED'
                    : verdict === 'FALSE'
                      ? 'FALSE_CONTRADICTED'
                      : 'UNVERIFIED_INSUFFICIENT_EVIDENCE';

  const temporalFallback = classifyStatementAndTemporal(claim);

  return {
    result: {
      verdict,
      verdictLabel,
      claimStatus,
      claimStatusLabel: verdictLabel,
      detectedLanguage: parsed.detectedLanguage || langInfo.primaryLanguage,
      statementType: parsed.statementType || temporalFallback.statementType,
      temporalClassification: parsed.temporalClassification || temporalFallback.temporalClassification,
      confirmationLevel: parsed.confirmationLevel || undefined,
      timeline: parsed.timeline
        ? {
            ...parsed.timeline,
            temporalClassification: parsed.temporalClassification || temporalFallback.temporalClassification,
            confirmationLevel: parsed.confirmationLevel,
          }
        : {
            temporalStatus: temporalFallback.temporalStatus,
            temporalClassification: temporalFallback.temporalClassification,
          },
      score: typeof parsed.score === 'number' ? parsed.score : undefined,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : undefined,
      scoreUnavailableReason:
        typeof parsed.score !== 'number'
          ? 'VerifyAI reports evidence-grounded verdicts rather than uncalibrated numerical percentages.'
          : undefined,
      directAnswer: parsed.directAnswer ? decodeHtmlEntities(parsed.directAnswer) : undefined,
      reasoning: parsed.reasoning ? decodeHtmlEntities(parsed.reasoning) : undefined,
      explanation: decodeHtmlEntities(parsed.explanation || 'Evaluated strictly from retrieved live evidence.'),
      supportingIndices: Array.isArray(parsed.supportingIndices) ? parsed.supportingIndices : undefined,
      contradictingIndices: Array.isArray(parsed.contradictingIndices) ? parsed.contradictingIndices : undefined,
      contextualIndices: Array.isArray(parsed.contextualIndices) ? parsed.contextualIndices : undefined,
      evidenceLimitations: Array.isArray(parsed.evidenceLimitations) ? parsed.evidenceLimitations : undefined,
    },
    status: 'SUCCESS',
  };
}

// ─── 12. Deterministic Evidence Reasoner (Fallback & Pre-Check) ─────────────
export function analyzeRetrievedLiveEvidence(
  claim: string,
  liveSources: VerifiedSource[]
): EvidenceEvaluationResult {
  const cleanClaim = claim.trim().replace(/\.+$/, '');
  const langInfo = detectInputLanguage(cleanClaim);
  const temporal = classifyStatementAndTemporal(cleanClaim);
  const expandedClaim = expandMultilingualKeywords(cleanClaim, langInfo);
  const components = extractClaimComponents(expandedClaim);

  const evidenceSources = liveSources
    .filter((s) => (s.evidenceText || s.snippet || '').trim().length >= 30)
    .slice(0, 12);

  // Opinions / subjective statements are not objectively verifiable factual claims
  if (temporal.isOpinion) {
    return {
      verdict: 'UNVERIFIED',
      verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      claimStatus: 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
      claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: 'OPINION',
      temporalClassification: temporal.temporalClassification,
      confirmationLevel: 'INSUFFICIENT_EVIDENCE',
      scoreUnavailableReason: 'Subjective opinions cannot be scored as factual truth.',
      directAnswer: 'Unverified: This statement expresses a subjective opinion rather than an objectively verifiable factual claim.',
      explanation: 'This input expresses a subjective opinion or value judgment and cannot be verified as true or false using factual evidence.',
      evidenceLimitations: ['Statement classified as subjective opinion rather than verifiable fact.'],
    };
  }

  // Unconfirmed future predictions cannot be confirmed as already happened
  if (temporal.isPrediction && evidenceSources.length === 0) {
    return {
      verdict: 'UNVERIFIED',
      verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      claimStatus: 'PREDICTION_OR_SPECULATION',
      claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: 'PREDICTION',
      temporalClassification: 'PREDICTION_SPECULATION',
      confirmationLevel: 'PREDICTION_SPECULATION',
      timeline: {
        temporalStatus: 'future',
        temporalClassification: 'PREDICTION_SPECULATION',
        confirmationLevel: 'PREDICTION_SPECULATION',
      },
      scoreUnavailableReason: 'Future predictions cannot be assigned a factual certainty score.',
      directAnswer: 'Unverified: Future predictions cannot be verified as factual outcomes before they occur.',
      explanation: 'This claim makes a future prediction or speculation, and no official confirmation was found in retrieved sources.',
      evidenceLimitations: ['Claim refers to a future outcome or unconfirmed prediction.'],
    };
  }

  if (evidenceSources.length === 0) {
    return {
      verdict: 'UNVERIFIED',
      verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      claimStatus: 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
      claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: temporal.statementType,
      temporalClassification: temporal.temporalClassification,
      confirmationLevel: 'INSUFFICIENT_EVIDENCE',
      scoreUnavailableReason: 'No verifiable evidence retrieved to calculate a defensible score.',
      directAnswer: `Unverified: Available live evidence is insufficient to verify whether "${cleanClaim}" is accurate.`,
      reasoning: `(1) Claimed: ${cleanClaim}. (2) Evidence states: No readable page content or snippets retrieved. (3) Comparison: Lack of evidence cannot prove or disprove the claim. (4) Choice: UNVERIFIED.`,
      explanation: 'Available live evidence is insufficient to confirm or refute the asserted claim.',
      evidenceLimitations: ['No readable web sources matched the claim entities and context.'],
    };
  }

  const allEvidence = evidenceSources
    .map((s) => `${s.name} ${s.snippet || ''} ${s.evidenceText || ''}`)
    .join('\n')
    .toLowerCase();

  // 1. Check for explicit debunk / fact-check contradiction language
  const hasDebunkSignal = evidenceSources.some((source) => {
    const isFactCheckSource = /\b(?:fact.?check|snopes|politifact|altnews|boomlive|lead stories|full fact|factly|pib)\b/i.test(source.name);
    const title = source.name.toLowerCase();
    const snippet = (source.snippet || '').toLowerCase();
    const isDebunkHeadlineOrSnippet = /\b(?:debunked|false claim|fact.?check.*(?:false|fake|misleading|hoax)|is false|is untrue|hoax|fake news|denied that|no evidence that|fabricated claim)\b/i.test(`${title} ${snippet}`);
    return isFactCheckSource && isDebunkHeadlineOrSnippet;
  });

  if (hasDebunkSignal) {
    const isMisleading = /\b(?:misleading|out of context|old video|old photo|unrelated)\b/i.test(allEvidence);
    const claimStatus: ClaimStatus = isMisleading ? 'MISLEADING_WRONG_CONTEXT' : 'FALSE_CONTRADICTED';
    const verdict: VerificationVerdict = isMisleading ? 'MISLEADING' : 'FALSE';
    const verdictLabel: VerificationVerdictLabel = isMisleading ? 'MISLEADING / OUT OF CONTEXT' : 'FALSE / CONTRADICTED';

    return {
      verdict,
      verdictLabel,
      claimStatus,
      claimStatusLabel: verdictLabel,
      detectedLanguage: langInfo.primaryLanguage,
      statementType: temporal.statementType,
      temporalClassification: temporal.temporalClassification,
      confirmationLevel: 'CONTRADICTED',
      scoreUnavailableReason: 'Verdict determined by authoritative fact-check contradiction rather than an arbitrary numeric score.',
      directAnswer: isMisleading
        ? 'Misleading: Verified reporting confirms this content is circulated out of context or misattributed.'
        : 'False: Authoritative records and fact-checks contradict this claim.',
      reasoning: `(1) Claimed: ${cleanClaim}. (2) Evidence states: Fact-checking organizations report this assertion as false or misleading. (3) Comparison: Contradiction with authoritative reporting. (4) Choice: ${verdict}.`,
      explanation: isMisleading
        ? 'Authoritative reports and fact-checks confirm this claim is misleading or circulated out of its original context.'
        : 'Authoritative reports and verified evidence directly contradict this claim and establish it as false.',
    };
  }

  // 2. Future prediction guard: never mark an unconfirmed future prediction as TRUE or confuse year with quantity
  if (temporal.isPrediction) {
    return {
      verdict: 'UNVERIFIED',
      verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      claimStatus: 'PREDICTION_OR_SPECULATION',
      claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: 'PREDICTION',
      temporalClassification: 'PREDICTION_SPECULATION',
      confirmationLevel: 'PREDICTION_SPECULATION',
      timeline: {
        temporalStatus: 'future',
        temporalClassification: 'PREDICTION_SPECULATION',
        confirmationLevel: 'PREDICTION_SPECULATION',
      },
      directAnswer: 'Unverified: This claim is a future prediction or unconfirmed expectation.',
      explanation: 'Retrieved sources do not establish an official confirmation for this future prediction.',
      evidenceLimitations: ['Future predictions require official confirmation or must wait until the event occurs.'],
    };
  }

  // 3. Numerical & Box-Office discrepancy check
  if (components.numericalValues.length > 0) {
    const isBoxOffice = /\b(?:box[- ]?office|gross|nett?|collection|crore|cr\b|worldwide)\b/i.test(cleanClaim);
    const hasClaimedNumber = components.numericalValues.some((n) => allEvidence.includes(n.toLowerCase()));
    if (!hasClaimedNumber) {
      const foundNumbers = allEvidence.match(/(?:₹|\$|€|£)?\s*\d+(?:\.\d+)?\s*(?:cr|crore|million|billion|lakh)?/gi) || [];
      if (foundNumbers.length > 0 || isBoxOffice) {
        return {
          verdict: 'UNVERIFIED',
          verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
          claimStatus: 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
          claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
          detectedLanguage: langInfo.primaryLanguage,
          statementType: temporal.statementType,
          temporalClassification: temporal.temporalClassification,
          confirmationLevel: 'INSUFFICIENT_EVIDENCE',
          directAnswer: isBoxOffice
            ? `Unverified: The box-office collection figure asserted in "${cleanClaim}" could not be confirmed in authoritative trade records.`
            : `Unverified: The specific numerical figure in "${cleanClaim}" could not be confirmed in the retrieved live reports.`,
          explanation: isBoxOffice
            ? 'The asserted box-office collection figures could not be confirmed in authoritative trade records.'
            : 'The specific numerical figures asserted in this claim could not be confirmed in verified reports.',
          evidenceLimitations: ['Claimed numerical figure was not confirmed in inspected sources.'],
        };
      }
    }
  }

  // 4. Proposition-based support check
  let supportPoints = 0;
  const isFeeClaim = /\b(?:fees?|tuition|waiver|free\s+college|no\s+fees?)\b/i.test(cleanClaim);

  for (const source of evidenceSources) {
    const text = `${source.name} ${source.snippet || ''} ${source.evidenceText || ''}`.toLowerCase();
    const entityMatches = components.entities.filter((e) => text.includes(e.toLowerCase())).length;
    const allEntitiesPresent = components.entities.length > 0 && entityMatches >= components.entities.length;

    if (allEntitiesPresent) {
      if (isFeeClaim) {
        const hasFeeCorroboration = /\b(?:free\s+fees?|fee\s+waiver|waived\s+fees?|zero\s+fees?|no\s+college\s+fees?|100%\s+scholarship)\b/i.test(text);
        if (hasFeeCorroboration) supportPoints += 3;
      } else {
        if (components.roleAssertion) {
          const role = components.roleAssertion.role.toLowerCase();
          const person = components.roleAssertion.person.toLowerCase();
          const org = components.roleAssertion.organization.toLowerCase();
          if (text.includes(role) && text.includes(person) && text.includes(org)) supportPoints += 3;
        }
        if (components.relationalTarget && text.includes(components.relationalTarget.toLowerCase())) {
          supportPoints += 2;
        }
        if (components.actionPredicate && text.includes(components.actionPredicate)) {
          supportPoints += (source.reliability || 0) >= 95 ? 2 : 1;
        }
      }
    }
  }

  if (supportPoints >= 3) {
    const claimStatus: ClaimStatus = temporal.isFutureScheduled ? 'OFFICIALLY_SCHEDULED_FUTURE' : 'CURRENTLY_SUPPORTED';
    return {
      verdict: 'TRUE',
      verdictLabel: 'TRUE / SUPPORTED',
      claimStatus,
      claimStatusLabel: temporal.isFutureScheduled ? 'OFFICIALLY SCHEDULED / FUTURE' : 'TRUE / SUPPORTED',
      detectedLanguage: langInfo.primaryLanguage,
      statementType: temporal.statementType,
      temporalClassification: temporal.temporalClassification,
      confirmationLevel: temporal.isFutureScheduled ? 'SCHEDULED_FUTURE' : 'OFFICIALLY_CONFIRMED',
      timeline: {
        temporalStatus: temporal.temporalStatus,
        temporalClassification: temporal.temporalClassification,
        currentStatus: temporal.isFutureScheduled ? 'Officially scheduled / upcoming' : 'Confirmed fact',
      },
      directAnswer: temporal.isFutureScheduled
        ? 'Officially Scheduled: Verified reporting confirms this future event or announcement.'
        : 'Yes, this is supported by verified reporting across authoritative sources.',
      reasoning: `(1) Claimed: ${cleanClaim}. (2) Evidence states: Multiple accredited sources confirm the entities, actions, and dates asserted in the claim. (3) Comparison: Direct alignment between claim components and live source content. (4) Choice: TRUE.`,
      explanation: temporal.isFutureScheduled
        ? 'Verified reporting confirms this officially scheduled future event or announcement.'
        : temporal.isHistorical
          ? 'Authoritative historical records confirm this event occurred.'
          : 'Authoritative live sources and verified reports corroborate the asserted claim.',
    };
  }

  return {
    verdict: 'UNVERIFIED',
    verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
    claimStatus: 'UNVERIFIED_INSUFFICIENT_EVIDENCE',
    claimStatusLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
    detectedLanguage: langInfo.primaryLanguage,
    statementType: temporal.statementType,
    temporalClassification: temporal.temporalClassification,
    confirmationLevel: 'INSUFFICIENT_EVIDENCE',
    directAnswer: `Unverified: Available live evidence is insufficient to fully confirm or refute "${cleanClaim}".`,
    reasoning: `(1) Claimed: ${cleanClaim}. (2) Evidence states: Retrieved sources reference related topics but do not explicitly prove or disprove all elements. (3) Comparison: Insufficient corroboration. (4) Choice: UNVERIFIED.`,
    explanation: 'Available evidence is insufficient to confirm or refute the asserted claim.',
    evidenceLimitations: ['Retrieved sources did not provide explicit corroboration or contradiction for all claim components.'],
  };
}

function classifyEvidenceStances(
  sources: VerifiedSource[],
  evalResult: EvidenceEvaluationResult
): {
  supportingEvidence: VerifiedSource[];
  contradictingEvidence: VerifiedSource[];
  contextualEvidence: VerifiedSource[];
  annotatedSources: VerifiedSource[];
} {
  const supportingSet = new Set((evalResult.supportingIndices || []).map((i) => i - 1));
  const contradictingSet = new Set((evalResult.contradictingIndices || []).map((i) => i - 1));
  const contextualSet = new Set((evalResult.contextualIndices || []).map((i) => i - 1));

  const supportingEvidence: VerifiedSource[] = [];
  const contradictingEvidence: VerifiedSource[] = [];
  const contextualEvidence: VerifiedSource[] = [];

  const annotatedSources = sources.map((s, idx) => {
    let stance: EvidenceStance = 'CONTEXTUAL';
    if (supportingSet.has(idx)) {
      stance = 'SUPPORTING';
    } else if (contradictingSet.has(idx)) {
      stance = 'CONTRADICTING';
    } else if (contextualSet.has(idx)) {
      stance = 'CONTEXTUAL';
    } else if (evalResult.verdict === 'TRUE' && supportingSet.size === 0) {
      stance = 'SUPPORTING';
    } else if (evalResult.verdict === 'FALSE' && contradictingSet.size === 0) {
      stance = 'CONTRADICTING';
    } else {
      stance = 'CONTEXTUAL';
    }

    const annotated: VerifiedSource = {
      ...s,
      name: decodeHtmlEntities(s.name),
      snippet: decodeHtmlEntities(s.snippet || ''),
      stance,
    };

    if (stance === 'SUPPORTING') supportingEvidence.push(annotated);
    else if (stance === 'CONTRADICTING') contradictingEvidence.push(annotated);
    else contextualEvidence.push(annotated);

    return annotated;
  });

  return { supportingEvidence, contradictingEvidence, contextualEvidence, annotatedSources };
}

// ─── 13. Main Exported Realtime Verifier ─────────────────────────────────────
export const realtimeVerifier = {
  async verifyClaim(
    claim: string,
    options?: { skipAi?: boolean; imageContext?: ImageClaimContext } | string
  ): Promise<RealtimeVerificationOutput> {
    const cleanClaim = (claim || '').trim();
    if (!cleanClaim) throw new Error('Claim text cannot be empty.');

    const activeImageCtx =
      (typeof options === 'object' && options?.imageContext) || getActiveImageClaimContext();
    if (activeImageCtx) {
      return verifyImageClaimWithContext(cleanClaim, {
        ...activeImageCtx,
        skipAi: typeof options === 'object' ? options?.skipAi : activeImageCtx.skipAi,
      });
    }

    const skipAi = typeof options === 'object' ? Boolean(options?.skipAi) : false;
    const isQuestion = isQuestionInput(cleanClaim);
    const langInfo = detectInputLanguage(cleanClaim);
    const temporal = classifyStatementAndTemporal(cleanClaim);

    // Step 1: Fresh multi-source live web search (English + regional feeds when applicable)
    const liveSources = await executeLiveWebSearch(cleanClaim);

    if (liveSources.length === 0) {
      const noSourceEval = analyzeRetrievedLiveEvidence(cleanClaim, []);
      return {
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        claimStatus: noSourceEval.claimStatus,
        claimStatusLabel: noSourceEval.claimStatusLabel,
        detectedLanguage: langInfo.primaryLanguage,
        statementType: temporal.statementType,
        temporalClassification: temporal.temporalClassification,
        confirmationLevel: noSourceEval.confirmationLevel,
        timeline: noSourceEval.timeline,
        scoreUnavailableReason: 'No live web sources retrieved; numerical scoring omitted.',
        directAnswer: noSourceEval.directAnswer,
        explanation: noSourceEval.explanation,
        claim: cleanClaim,
        originalClaim: cleanClaim,
        queryType: isQuestion ? 'question' : 'claim',
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        aiAnalysisStatus: 'SKIPPED',
        evidenceLimitations: [
          'Live search returned zero matching sources.',
          ...(noSourceEval.evidenceLimitations || []),
        ],
        signals: [
          { name: 'Claim-to-Evidence Consistency', status: 'warning', detail: 'Live search returned no verifiable evidence.' },
          { name: 'Primary & Official Registry Alignment', status: 'warning', detail: 'No primary registry records found.' },
          { name: 'Real-Time Live Web Coverage', status: 'warning', detail: 'Zero verifiable sources retrieved.' },
          { name: 'Fact & Entity Match Index', status: 'warning', detail: 'Evidence is insufficient to confirm or refute the claim.' },
        ],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      };
    }

    // Step 2: Conservative deterministic pre-check
    const deterministicEval = analyzeRetrievedLiveEvidence(cleanClaim, liveSources);
    let evalResult = deterministicEval;
    let aiAnalysisStatus: AiAnalysisStatus = 'SKIPPED';
    let aiNotice: string | undefined = undefined;

    // Step 3: Grounded AI semantic reasoning
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    const hasAnyReadableContent = liveSources.some((s) => (s.evidenceText || s.snippet || '').trim().length >= 30);

    console.log(`[RealtimeVerifier] Evaluating claim (chars: ${cleanClaim.length}, lang: ${langInfo.primaryLanguage}) | Sources: ${liveSources.length} | API key configured: ${Boolean(apiKey)}`);

    if (apiKey && hasAnyReadableContent && !skipAi) {
      if (geminiClient.isQuotaExhausted()) {
        aiAnalysisStatus = 'QUOTA_EXHAUSTED';
        aiNotice = 'Gemini API daily free-tier quota capacity is currently exhausted. Verdict evaluated via deterministic web evidence cross-referencing.';
      } else {
        const aiOutcome = await evaluateEvidenceWithAI(cleanClaim, liveSources, langInfo);
        if (aiOutcome.result) {
          evalResult = aiOutcome.result;
          aiAnalysisStatus = 'SUCCESS';
        } else {
          aiAnalysisStatus = aiOutcome.status;
          aiNotice = aiOutcome.notice;
        }
      }
    } else if (!apiKey) {
      aiAnalysisStatus = 'INVALID_API_KEY';
      aiNotice = 'Gemini API key is not configured on the server. Running on deterministic web evidence evaluation.';
    }

    const verdict: VerificationVerdict = evalResult.verdict;
    const verdictLabel: VerificationVerdictLabel =
      evalResult.verdictLabel ||
      (verdict === 'TRUE'
        ? 'TRUE / SUPPORTED'
        : verdict === 'FALSE'
          ? 'FALSE / CONTRADICTED'
          : verdict === 'PARTLY_TRUE'
            ? 'PARTLY TRUE'
            : verdict === 'MISLEADING'
              ? 'MISLEADING / OUT OF CONTEXT'
              : 'UNVERIFIED / INSUFFICIENT EVIDENCE');

    const topSources = liveSources
      .filter((s) => Boolean(s.url && s.name) && (s.relevanceScore || 0) >= 15)
      .slice(0, 5);

    const { supportingEvidence, contradictingEvidence, contextualEvidence, annotatedSources } =
      classifyEvidenceStances(topSources.slice(0, 3), evalResult);

    const limitations: string[] = [...(evalResult.evidenceLimitations || [])];
    const hasHeadlineOnly = annotatedSources.some((s) => !s.contentInspected);
    if (hasHeadlineOnly) {
      limitations.push('Some retrieved results only exposed headlines or snippets; full underlying article text was unavailable.');
    }
    if (aiNotice) {
      limitations.push(aiNotice);
    }

    const topSourceNames = annotatedSources.map((s) => s.name).join(', ');
    const signals: VerificationSignal[] = [
      {
        name: 'Claim-to-Evidence Consistency',
        status: verdict === 'TRUE' ? 'passed' : verdict === 'FALSE' ? 'failed' : 'warning',
        detail:
          verdict === 'TRUE'
            ? `Corroborated by retrieved sources (${topSourceNames || 'Primary records'}).`
            : verdict === 'FALSE'
              ? evalResult.reasoning || 'Contradicted by retrieved reports.'
              : 'Evidence is insufficient or conflicting to reach a definitive factual determination.',
      },
      {
        name: 'Temporal & Context Alignment',
        status: verdict === 'MISLEADING' ? 'warning' : 'passed',
        detail: `Classified as ${evalResult.temporalClassification || temporal.temporalClassification}${evalResult.timeline?.eventDate ? ` (Event: ${evalResult.timeline.eventDate})` : ''}.`,
      },
      {
        name: 'Real-Time Live Web Coverage',
        status: annotatedSources.length >= 2 ? 'passed' : annotatedSources.length === 1 ? 'warning' : 'failed',
        detail: `Retrieved ${annotatedSources.length} relevant source(s)${hasHeadlineOnly ? ' (includes headline/snippet-only entries)' : ' with inspected content'}.`,
      },
      {
        name: 'Fact & Entity Match Index',
        status: verdict === 'FALSE' ? 'failed' : verdict === 'TRUE' ? 'passed' : 'warning',
        detail:
          verdict === 'FALSE'
            ? 'Key factual contradiction detected between claim and retrieved evidence.'
            : verdict === 'TRUE'
              ? 'Essential factual components aligned with retrieved evidence.'
              : 'Evidence is insufficient to confirm or refute the claim.',
      },
    ];

    return {
      verdict,
      verdictLabel,
      claimStatus:
        evalResult.claimStatus ||
        (verdict === 'TRUE' ? 'CURRENTLY_SUPPORTED' : verdict === 'FALSE' ? 'FALSE_CONTRADICTED' : 'UNVERIFIED_INSUFFICIENT_EVIDENCE'),
      claimStatusLabel: evalResult.claimStatusLabel || verdictLabel,
      detectedLanguage: evalResult.detectedLanguage || langInfo.primaryLanguage,
      statementType: evalResult.statementType || temporal.statementType,
      temporalClassification: evalResult.temporalClassification || temporal.temporalClassification,
      confirmationLevel: evalResult.confirmationLevel,
      timeline: evalResult.timeline || {
        temporalStatus: temporal.temporalStatus,
        temporalClassification: temporal.temporalClassification,
      },
      score: evalResult.score,
      confidence: evalResult.confidence,
      scoreUnavailableReason:
        evalResult.scoreUnavailableReason ||
        'VerifyAI reports evidence-based classifications instead of arbitrary confidence percentages.',
      directAnswer: evalResult.directAnswer || undefined,
      reasoning: evalResult.reasoning || undefined,
      queryType: isQuestion ? 'question' : 'claim',
      explanation: evalResult.explanation,
      claim: cleanClaim,
      originalClaim: cleanClaim,
      isLiveWebVerified: true,
      searchTimestamp: new Date().toISOString(),
      aiAnalysisStatus,
      aiNotice,
      evidenceLimitations: Array.from(new Set(limitations)),
      signals,
      supportingEvidence,
      contradictingEvidence,
      contextualEvidence,
      sources: annotatedSources,
    };
  },
};
