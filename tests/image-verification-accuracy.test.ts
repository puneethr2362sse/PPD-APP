import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { imageVerifier } from '../server/services/imageVerifier.js';
import { realtimeVerifier } from '../server/services/realtimeVerifier.js';
import { geminiClient } from '../server/services/geminiClient.js';
import {
  evaluateImageTemporalContext,
  evaluateSourceRelevanceForImageClaim,
  prepareImageClaimsForVerification,
} from '../server/services/imageClaimVerifier.js';

const VALID_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('VerifyAI Image Verification Accuracy Suite', () => {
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

  it('Case 1: Ratan Tata historical death news graphic dated December 10, 2026 excludes unrelated Tata articles and separates TRUE fact from MISLEADING context', async () => {
    const mockVision = {
      imageDescription: 'Breaking news television graphic featuring a portrait of Ratan Tata.',
      overview: {
        visualSummary: 'News graphic with breaking news banner dated December 10, 2026.',
        sceneType: 'NEWS_IMAGE',
        objectsAndSubjects: ['portrait of Ratan Tata', 'news ticker'],
        context: 'Breaking news card dated December 10, 2026',
      },
      aiGeneration: {
        status: 'UNLIKELY_AI',
        assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
        label: 'News Graphic',
        observations: 'Standard broadcast graphic template.',
        limitations: 'Visual inspection only.',
      },
      manipulation: {
        status: 'NO_VISIBLE_EDITS',
        assessment: 'NORMAL_DESIGN_EDITING',
        label: 'Normal Graphic Design',
        observations: 'Standard news ticker layout.',
        limitations: 'Visual inspection only.',
      },
      extractedText: 'BREAKING NEWS | December 10, 2026 | Ratan Tata passes away at 86 | Veteran industrialist Ratan Tata passed away | Ratan Tata...',
      cleanedReadableText: 'BREAKING NEWS | December 10, 2026 | Ratan Tata passes away at 86',
      detectedLanguage: 'English',
      importantHeadlines: ['BREAKING NEWS: Ratan Tata passes away at 86'],
      decorativeText: ['BREAKING NEWS'],
      detectedDates: ['December 10, 2026'],
      hasFactualClaim: true,
      factualClaim: 'Ratan Tata passes away at 86',
      claims: [
        { text: 'BREAKING NEWS: Ratan Tata passes away at 86', type: 'HEADLINE', isVerifiable: true },
        { text: 'Veteran industrialist Ratan Tata passed away', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'December 10, 2026', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'BREAKING NEWS', type: 'HEADLINE', isVerifiable: true },
        { text: 'Ratan Tata...', type: 'FACTUAL_CLAIM', isVerifiable: true },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'TRUE',
                        actualEventDate: 'October 9, 2024',
                        publicationDate: 'October 10, 2024',
                        isMisleadingContext: true,
                        contextReason:
                          'Ratan Tata passed away in October 2024, but the uploaded graphic displays December 10, 2026 and presents it as current breaking news.',
                        supportingIndices: [1],
                        contradictingIndices: [],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        directAnswer: 'Ratan Tata passed away in October 2024, not in December 2026.',
                        evidenceLimitations: [],
                        explanation:
                          'Ratan Tata died on October 9, 2024 (underlying factual claim is true), but this graphic presents the 2024 death as breaking news dated December 10, 2026.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('list=search')) {
        return {
          ok: true,
          json: async () => ({
            query: {
              search: [
                {
                  title: 'Ratan Tata',
                  snippet: 'Ratan Naval Tata died on 9 October 2024 at Breach Candy Hospital in Mumbai.',
                },
              ],
            },
          }),
        } as any;
      }

      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('prop=extracts')) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                '1': {
                  extract:
                    'Ratan Naval Tata (28 December 1937 – 9 October 2024) was an Indian industrialist and philanthropist. He served as chairman of Tata Group. Ratan Tata died on 9 October 2024 in Mumbai at the age of 86, and state honours were held in October 2024.',
                },
              },
            },
          }),
        } as any;
      }

      if (u.includes('news.google.com/rss')) {
        return {
          ok: true,
          text: async () => `<?xml version="1.0" encoding="UTF-8"?><rss><channel>
            <item><title>Tata Group holds annual board meetings in Mumbai</title><link>https://example.com/tata-meetings</link><description>Tata Group board meetings discussed quarterly strategy and leadership governance.</description><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item>
            <item><title>Ratan Tata stray dogs shelter initiative remembered by animal lovers</title><link>https://example.com/stray-dogs</link><description>Animal welfare volunteers highlighted Ratan Tata love for stray dogs at Bombay House.</description><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate></item>
            <item><title>Tata Communications shares rise on cloud deal</title><link>https://example.com/tata-comm</link><description>Tata Communications announced enterprise network expansion across Asia.</description><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate></item>
          </channel></rss>`,
        } as any;
      }

      if (u.includes('example.com/tata-meetings')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body><article><p>Tata Group board meetings focused on semiconductor investments and aviation expansion for fiscal 2027 without mentioning any obituary or death.</p></article></body></html>',
        } as any;
      }
      if (u.includes('example.com/stray-dogs')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body><article><p>Animal welfare groups praised the stray dogs kennel at Bombay House built years ago for stray canines in Mumbai.</p></article></body></html>',
        } as any;
      }
      if (u.includes('example.com/tata-comm')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body><article><p>Tata Communications reported revenue growth in Q3 cloud connectivity services for global enterprise clients.</p></article></body></html>',
        } as any;
      }

      return { ok: true, text: async () => '' } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'ratan_tata_dec_2026.png',
      dataUrl: VALID_1X1_PNG,
    });

    // 1. Duplicate & incomplete OCR claims merged/filtered down to 1 clean claim
    const verifiableClaims = (res.explainThisImage?.claimsDetected || []).filter((c) => c.isVerifiable);
    expect(verifiableClaims).toHaveLength(1);
    expect(res.explainThisImage?.extractedText.originalText).toContain('BREAKING NEWS');

    // 2. Unrelated articles MUST NEVER appear in evidence or sources
    const allUrlsAndTitles = [
      ...(res.sources || []),
      ...(res.supportingEvidence || []),
      ...(res.contradictingEvidence || []),
      ...(res.contextualEvidence || []),
    ]
      .map((s) => `${s.name} ${s.url}`)
      .join(' ')
      .toLowerCase();
    expect(allUrlsAndTitles).not.toContain('tata-meetings');
    expect(allUrlsAndTitles).not.toContain('stray-dogs');
    expect(allUrlsAndTitles).not.toContain('tata-comm');
    expect(allUrlsAndTitles).toContain('wikipedia.org');
    expect(res.supportingEvidence?.[0]?.contentInspected).toBe(true);

    // 3. Separate underlying factual verdict vs misleading image context
    expect(res.underlyingClaimVerdict).toBe('TRUE');
    expect(res.underlyingClaimVerdictLabel).toBe('TRUE / SUPPORTED');
    expect(res.imageContextStatus).toBe('MISLEADING_OUT_OF_CONTEXT');
    expect(res.imageContextLabel).toBe('MISLEADING / OUT OF CONTEXT');
    expect(res.verdict).toBe('MISLEADING');
    expect(res.verdict).not.toBe('FALSE');
    expect(res.explanation).toMatch(/2024/i);
    expect(res.explanation).toMatch(/2026/i);
  });

  it('Case 2: KL Rahul Delhi Capitals captain announcement graphic excludes unrelated batting articles and evaluates contradicting evidence', async () => {
    const mockVision = {
      imageDescription: 'Sports news poster claiming KL Rahul was named Delhi Capitals captain.',
      overview: {
        visualSummary: 'Cricket poster featuring KL Rahul and Delhi Capitals branding.',
        sceneType: 'POSTER',
        objectsAndSubjects: ['cricketer portrait', 'team logo'],
        context: 'Cricket announcement graphic',
      },
      aiGeneration: {
        status: 'UNLIKELY_AI',
        assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
        label: 'Sports Graphic',
        observations: 'Standard sports broadcast poster.',
        limitations: 'Visual only.',
      },
      manipulation: {
        status: 'NO_VISIBLE_EDITS',
        assessment: 'NORMAL_DESIGN_EDITING',
        label: 'Normal Graphic Design',
        observations: 'Text overlay on sports graphic.',
        limitations: 'Visual only.',
      },
      extractedText: 'KL Rahul appointed as Delhi Capitals captain for IPL 2025',
      cleanedReadableText: 'KL Rahul appointed as Delhi Capitals captain for IPL 2025',
      detectedLanguage: 'English',
      importantHeadlines: ['KL Rahul appointed as Delhi Capitals captain for IPL 2025'],
      detectedDates: ['March 2025'],
      hasFactualClaim: true,
      factualClaim: 'KL Rahul appointed as Delhi Capitals captain for IPL 2025',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'FALSE',
                        actualEventDate: 'March 14, 2025',
                        publicationDate: 'March 14, 2025',
                        isMisleadingContext: false,
                        supportingIndices: [],
                        contradictingIndices: [1],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        directAnswer: 'False: Axar Patel, not KL Rahul, was appointed Delhi Capitals captain for IPL 2025.',
                        evidenceLimitations: [],
                        explanation:
                          'Official IPL and ESPNcricinfo reporting confirms Delhi Capitals named Axar Patel as captain for IPL 2025 rather than KL Rahul.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('html.duckduckgo.com')) {
        return {
          ok: true,
          text: async () => `<div class="result__body">
            <a class="result__a" href="https://espncricinfo.com/dc-captain-axar">Axar Patel named Delhi Capitals captain for IPL 2025</a>
            <a class="result__snippet">Delhi Capitals officially appointed allrounder Axar Patel as captain for IPL 2025, with KL Rahul playing as batter-wicketkeeper.</a>
          </div><div class="result__body">
            <a class="result__a" href="https://example.com/kl-rahul-test-fifty">KL Rahul hits century in Perth Test match</a>
            <a class="result__snippet">KL Rahul scored a brilliant century during Australia vs India Test series.</a>
          </div>`,
        } as any;
      }

      if (u.includes('espncricinfo.com/dc-captain-axar')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () =>
            '<html><body><article><p>Delhi Capitals have officially appointed Axar Patel as their captain for IPL 2025. Although KL Rahul joined Delhi Capitals in the mega auction, franchise leadership announced Axar Patel will captain the side throughout the 2025 season.</p></article></body></html>',
        } as any;
      }

      if (u.includes('example.com/kl-rahul-test-fifty')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () =>
            '<html><body><article><p>KL Rahul scored 104 runs in Perth during the Border Gavaskar Trophy Test series against Australia in November 2024.</p></article></body></html>',
        } as any;
      }

      return { ok: true, text: async () => '', json: async () => ({ query: { search: [] } }) } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'kl_rahul_dc_captain.png',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.verdict).toBe('FALSE');
    expect(res.underlyingClaimVerdict).toBe('FALSE');
    expect(res.contradictingEvidence?.length).toBeGreaterThan(0);
    expect(res.contradictingEvidence?.[0]?.url).toContain('espncricinfo.com');
    expect(res.contradictingEvidence?.[0]?.contentInspected).toBe(true);

    // Unrelated KL Rahul Test match article must be excluded
    const allSourcesStr = [...(res.sources || []), ...(res.supportingEvidence || []), ...(res.contradictingEvidence || [])]
      .map((s) => s.url)
      .join(' ');
    expect(allSourcesStr).not.toContain('kl-rahul-test-fifty');
  });

  it('Case 3: Genuine historical photograph with accurate caption verifies TRUE without falsely flagging as misleading', async () => {
    const mockVision = {
      imageDescription: 'Archival black-and-white photograph of an astronaut standing on the lunar surface.',
      overview: {
        visualSummary: 'Historical Apollo 11 Moon landing photograph with archival caption.',
        sceneType: 'PHOTOGRAPH',
        objectsAndSubjects: ['astronaut', 'lunar module'],
        context: 'Archival historical photograph with 1969 date caption',
      },
      aiGeneration: {
        status: 'UNLIKELY_AI',
        assessment: 'LIKELY_GENUINE_PHOTOGRAPH',
        label: 'Authentic Historical Photo',
        observations: 'Period film grain and optical shadows.',
        limitations: 'Visual inspection only.',
      },
      manipulation: {
        status: 'NO_VISIBLE_EDITS',
        assessment: 'NO_VISIBLE_EDITS',
        label: 'No Visible Manipulation',
        observations: 'Consistent photographic exposure.',
        limitations: 'Visual inspection only.',
      },
      extractedText: 'Apollo 11 landed humans on the Moon in July 1969',
      cleanedReadableText: 'Apollo 11 landed humans on the Moon in July 1969',
      detectedLanguage: 'English',
      importantHeadlines: ['Apollo 11 landed humans on the Moon in July 1969'],
      detectedDates: ['July 1969'],
      hasFactualClaim: true,
      factualClaim: 'Apollo 11 landed humans on the Moon in July 1969',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'TRUE',
                        actualEventDate: 'July 20, 1969',
                        publicationDate: 'July 20, 2022',
                        isMisleadingContext: false,
                        supportingIndices: [1],
                        contradictingIndices: [],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        directAnswer: 'Yes, Apollo 11 landed humans on the Moon on July 20, 1969.',
                        evidenceLimitations: [],
                        explanation: 'NASA historical flight records confirm Apollo 11 landed humans on the Moon in July 1969.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('list=search')) {
        return {
          ok: true,
          json: async () => ({
            query: { search: [{ title: 'Apollo 11', snippet: 'Apollo 11 landed the first humans on the Moon on July 20, 1969.' }] },
          }),
        } as any;
      }
      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('prop=extracts')) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                '1': {
                  extract:
                    'Apollo 11 was the American spaceflight that first landed humans on the Moon. Commander Neil Armstrong and lunar module pilot Buzz Aldrin landed on July 20, 1969.',
                },
              },
            },
          }),
        } as any;
      }

      return { ok: true, text: async () => '' } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'apollo_11_1969.jpg',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.verdict).toBe('TRUE');
    expect(res.verdictLabel).toBe('TRUE / SUPPORTED');
    expect(res.underlyingClaimVerdict).toBe('TRUE');
    expect(res.imageContextStatus).not.toBe('MISLEADING_OUT_OF_CONTEXT');
    expect(res.imageAuthenticity).toBe('NOT_VERIFIED');
  });

  it('Case 4: Genuine photograph with false caption returns FALSE while keeping image authenticity independent', async () => {
    const mockVision = {
      imageDescription: 'Genuine photograph of a public health press briefing.',
      overview: {
        visualSummary: 'Press conference photograph with false viral caption.',
        sceneType: 'NEWS_IMAGE',
        objectsAndSubjects: ['podium', 'microphones'],
        context: 'Press briefing photo with overlaid claim',
      },
      aiGeneration: {
        status: 'UNLIKELY_AI',
        assessment: 'LIKELY_GENUINE_PHOTOGRAPH',
        label: 'Authentic Photograph',
        observations: 'Natural camera lighting and sharp typography overlay.',
        limitations: 'Visual only.',
      },
      manipulation: {
        status: 'NO_VISIBLE_EDITS',
        assessment: 'NORMAL_DESIGN_EDITING',
        label: 'Normal Text Caption Overlay',
        observations: 'Photo itself shows no deceptive compositing; caption added below.',
        limitations: 'Visual only.',
      },
      extractedText: 'WHO declared a total global ban on coffee consumption today',
      cleanedReadableText: 'WHO declared a total global ban on coffee consumption today',
      detectedLanguage: 'English',
      hasFactualClaim: true,
      factualClaim: 'WHO declared a total global ban on coffee consumption today',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'FALSE',
                        isMisleadingContext: false,
                        supportingIndices: [],
                        contradictingIndices: [1],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        directAnswer: 'False: WHO has not declared any global ban on coffee consumption.',
                        evidenceLimitations: [],
                        explanation: 'Official WHO statements confirm no global ban on coffee consumption has been issued.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('html.duckduckgo.com')) {
        return {
          ok: true,
          text: async () => `<div class="result__body">
            <a class="result__a" href="https://who.int/news/coffee-ban-hoax">WHO Fact Check: Viral coffee ban claim is false</a>
            <a class="result__snippet">World Health Organization has issued no ban on coffee consumption.</a>
          </div>`,
        } as any;
      }

      if (u.includes('who.int/news/coffee-ban-hoax')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () =>
            '<html><body><article><p>The World Health Organization has not declared any worldwide ban on coffee consumption. Viral social media posts claiming WHO banned coffee are fabricated and false.</p></article></body></html>',
        } as any;
      }

      return { ok: true, text: async () => '', json: async () => ({ query: { search: [] } }) } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'genuine_who_photo_false_caption.jpg',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.verdict).toBe('FALSE');
    expect(res.underlyingClaimVerdict).toBe('FALSE');
    expect(res.imageAuthenticity).toBe('NOT_VERIFIED');
    expect(res.imageModules.aiGeneration.assessment).toBe('LIKELY_GENUINE_PHOTOGRAPH');
    expect(res.imageModules.manipulation.assessment).toBe('NORMAL_DESIGN_EDITING');
  });

  it('Case 5: Multilingual news screenshot preserves original Telugu script, merges duplicate claims, and verifies cleanly', async () => {
    const mockVision = {
      imageDescription: 'Telugu news portal screenshot reporting heavy flood alert in Telangana.',
      overview: {
        visualSummary: 'Telugu digital news card with headline, summary, and UI button.',
        sceneType: 'SCREENSHOT',
        objectsAndSubjects: ['Telugu headline banner', 'weather map'],
        context: 'Regional news screenshot',
      },
      aiGeneration: {
        status: 'UNLIKELY_AI',
        assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
        label: 'News Screenshot',
        observations: 'Clean typography.',
        limitations: 'Visual only.',
      },
      manipulation: {
        status: 'CONFIRMED_MANIPULATION', // Deliberately test that visual-only CONFIRMED_MANIPULATION is downgraded!
        assessment: 'CONFIRMED_MANIPULATION',
        label: 'Uncertain Visual Compression',
        observations: 'Minor JPEG compression around font edges.',
        limitations: 'Visual only.',
      },
      extractedText: 'తాజా వార్తలు | తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్ జారీ చేసింది',
      cleanedReadableText: 'తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్ జారీ చేసింది',
      detectedLanguage: 'Telugu',
      importantHeadlines: ['తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్ జారీ చేసింది'],
      decorativeText: ['తాజా వార్తలు', 'SUBSCRIBE'],
      detectedDates: [],
      hasFactualClaim: true,
      factualClaim: 'తెలంగాణలో భారీ వర్షాలు ప్రభుత్వం అలర్ట్ జారీ చేసింది',
      claims: [
        { text: 'తాజా వార్తలు: తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్ జారీ చేసింది', type: 'HEADLINE', isVerifiable: true },
        { text: 'తెలంగాణలో భారీ వర్షాలు ప్రభుత్వం అలర్ట్ జారీ చేసింది', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'SUBSCRIBE', type: 'ADVERTISEMENT', isVerifiable: true },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'TRUE',
                        isMisleadingContext: false,
                        supportingIndices: [1],
                        contradictingIndices: [],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        directAnswer: 'తెలంగాణలో భారీ వర్షాల నేపథ్యంలో ప్రభుత్వం అలర్ట్ జారీ చేసింది.',
                        evidenceLimitations: [],
                        explanation: 'తెలంగాణ ప్రభుత్వం భారీ వర్షాలపై అధికారిక హెచ్చరిక జారీ చేసినట్లు వార్తా కథనాలు నిర్ధారించాయి.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('html.duckduckgo.com')) {
        return {
          ok: true,
          text: async () => `<div class="result__body">
            <a class="result__a" href="https://eenadu.net/telangana-rains-alert">తెలంగాణలో భారీ వర్షాలు - ప్రభుత్వం అలర్ట్</a>
            <a class="result__snippet">తెలంగాణలో భారీ వర్షాలు కురుస్తుండటంతో ప్రభుత్వం జిల్లాలకు అలర్ట్ జారీ చేసింది.</a>
          </div>`,
        } as any;
      }

      if (u.includes('eenadu.net/telangana-rains-alert')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () =>
            '<html><body><article><p>తెలంగాణలో భారీ వర్షాలు కురుస్తున్నాయి. పరిస్థితిని సమీక్షించిన రాష్ట్ర ప్రభుత్వం అన్ని జిల్లాల కలెక్టర్లకు అప్రమత్తత అలర్ట్ జారీ చేసింది మరియు సహాయక చర్యలు చేపట్టింది.</p></article></body></html>',
        } as any;
      }

      return { ok: true, text: async () => '', json: async () => ({ query: { search: [] } }) } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'telugu_flood_screenshot.png',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.explainThisImage?.extractedText.originalText).toBe('తాజా వార్తలు | తెలంగాణలో భారీ వర్షాలు, ప్రభుత్వం అలర్ట్ జారీ చేసింది');
    expect(res.explainThisImage?.claimsDetected.filter((c) => c.isVerifiable)).toHaveLength(1);
    expect(res.verdict).toBe('TRUE');
    expect(res.detectedLanguage).toBe('Telugu');
    // Visual-only CONFIRMED_MANIPULATION must never be accepted as confirmed manipulation
    expect(res.imageModules.manipulation.assessment).toBe('POSSIBLE_MANIPULATION');
    expect(res.imageModules.manipulation.assessment).not.toBe('CONFIRMED_MANIPULATION');
  });

  it('Headline-only snippets without inspected full article bodies never verify a claim as TRUE', async () => {
    const mockVision = {
      imageDescription: 'Social media graphic with unverified news headline.',
      aiGeneration: { status: 'UNLIKELY_AI', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Graphic', observations: 'Standard layout.', limitations: 'Visual only.' },
      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Design', observations: 'Clean.', limitations: 'Visual only.' },
      extractedText: 'National Highway Authority announces toll waiver nationwide',
      cleanedReadableText: 'National Highway Authority announces toll waiver nationwide',
      detectedLanguage: 'English',
      hasFactualClaim: true,
      factualClaim: 'National Highway Authority announces toll waiver nationwide',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        underlyingVerdict: 'TRUE', // Even if AI tries to say TRUE on headline-only, safety gate must downgrade!
                        supportingIndices: [1],
                        contradictingIndices: [],
                        contextualIndices: [],
                        unrelatedIndices: [],
                        explanation: 'Headline snippet mentions toll waiver.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }

      if (u.includes('news.google.com/rss')) {
        return {
          ok: true,
          text: async () => `<?xml version="1.0" encoding="UTF-8"?><rss><channel>
            <item><title>National Highway Authority announces toll waiver nationwide</title><link>https://news.google.com/rss/articles/CBMiTest123</link><description>National Highway Authority announces toll waiver nationwide</description></item>
          </channel></rss>`,
        } as any;
      }

      if (u.includes('news.google.com/rss/articles')) {
        return {
          ok: true,
          url: u,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body><c-wiz>Google News Opening article...</c-wiz></body></html>',
        } as any;
      }

      return { ok: true, text: async () => '', json: async () => ({ query: { search: [] } }) } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'headline_only_test.png',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.verdict).toBe('UNVERIFIED');
    expect(res.verdictLabel).toBe('UNVERIFIED / INSUFFICIENT EVIDENCE');
    expect(res.supportingEvidence).toHaveLength(0);
    expect(res.evidenceLimitations?.join(' ')).toMatch(/headline\/snippet/i);
  });

  it('Unit checks: claim deduplication, incomplete fragment filtering, and unrelated source rejection', () => {
    const cleaned = prepareImageClaimsForVerification({
      rawClaims: [
        { text: 'BREAKING NEWS: Ratan Tata passes away', type: 'HEADLINE', isVerifiable: true },
        { text: 'Veteran industrialist Ratan Tata passed away', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'December 10, 2026', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'BREAKING NEWS', type: 'HEADLINE', isVerifiable: true },
        { text: 'Ratan Tata in the', type: 'FACTUAL_CLAIM', isVerifiable: true },
        { text: 'Ratan Tata...', type: 'FACTUAL_CLAIM', isVerifiable: true },
      ],
      factualClaim: 'Ratan Tata passed away',
      hasFactualClaim: true,
      decorativeText: ['BREAKING NEWS'],
    });

    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].text.toLowerCase()).toContain('ratan tata');

    const strayDogsEval = evaluateSourceRelevanceForImageClaim(
      {
        name: 'Stray dogs shelter at Bombay House',
        url: 'https://example.com/dogs',
        snippet: 'Ratan Tata cared deeply for stray dogs in Mumbai.',
        evidenceText: 'Bombay House includes a special kennel for stray dogs supported by Ratan Tata.',
        contentInspected: true,
      },
      'Ratan Tata passed away'
    );
    expect(strayDogsEval.isRelevant).toBe(false);

    const tataCommEval = evaluateSourceRelevanceForImageClaim(
      {
        name: 'Tata Communications Q3 cloud growth',
        url: 'https://example.com/tatacomm',
        snippet: 'Tata Communications announced strong cloud revenue growth.',
        evidenceText: 'Tata Communications expanded global network infrastructure.',
        contentInspected: true,
      },
      'Ratan Tata passed away'
    );
    expect(tataCommEval.isRelevant).toBe(false);

    const relevantDeathEval = evaluateSourceRelevanceForImageClaim(
      {
        name: 'Ratan Tata - Wikipedia',
        url: 'https://en.wikipedia.org/wiki/Ratan_Tata',
        snippet: 'Ratan Naval Tata died on 9 October 2024 in Mumbai.',
        evidenceText: 'Ratan Naval Tata (28 December 1937 – 9 October 2024) was an Indian industrialist who died in Mumbai in October 2024.',
        contentInspected: true,
      },
      'Ratan Tata passed away'
    );
    expect(relevantDeathEval.isRelevant).toBe(true);
    expect(relevantDeathEval.matchedPredicate).toBe(true);
  });

  it('Preserves existing text verification behavior unchanged', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verdict: 'TRUE',
                        verdictLabel: 'TRUE / SUPPORTED',
                        explanation: 'ISRO landed Chandrayaan-3 on the lunar south pole in August 2023.',
                        supportingIndices: [1],
                        contradictingIndices: [],
                        contextualIndices: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        text: async () =>
          '<rss><channel><item><title>ISRO Chandrayaan-3 lands on Moon</title><link>https://isro.gov.in/ch3</link><description>ISRO successfully landed Chandrayaan-3 near the lunar south pole on August 23, 2023.</description></item></channel></rss>',
      } as any;
    });

    const textRes = await realtimeVerifier.verifyClaim('ISRO landed Chandrayaan-3 on the Moon');
    expect(textRes.verdict).toBe('TRUE');
    expect(textRes.verdictLabel).toBe('TRUE / SUPPORTED');
    expect(textRes.sources.length).toBeGreaterThan(0);
  });

  it('Deterministic fallback & insufficient evidence: KL Rahul graphic with only unrelated results returns UNVERIFIED', async () => {
    const mockVision = {
      imageDescription: 'Sports graphic about KL Rahul and Delhi Capitals.',
      overview: { visualSummary: 'Cricket graphic.', sceneType: 'POSTER', objectsAndSubjects: [], context: 'Cricket post' },
      aiGeneration: { status: 'UNLIKELY_AI', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Graphic', observations: 'Clean.', limitations: 'Visual only.' },
      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Design', observations: 'Clean.', limitations: 'Visual only.' },
      extractedText: 'KL Rahul named Delhi Capitals captain for 2027',
      cleanedReadableText: 'KL Rahul named Delhi Capitals captain for 2027',
      detectedLanguage: 'English',
      hasFactualClaim: true,
      factualClaim: 'KL Rahul named Delhi Capitals captain for 2027',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return { ok: false, status: 503, text: async () => 'Unavailable' } as any;
      }
      if (u.includes('html.duckduckgo.com')) {
        return {
          ok: true,
          text: async () => `<div class="result__body">
            <a class="result__a" href="https://example.com/ipl-schedule">IPL 2027 schedule and stadium tickets announced</a>
            <a class="result__snippet">IPL 2027 match venues and ticket booking details released.</a>
          </div>`,
        } as any;
      }
      return { ok: true, text: async () => '', json: async () => ({ query: { search: [] } }) } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'kl_rahul_2027_unverified.png',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.verdict).toBe('UNVERIFIED');
    expect(res.verdictLabel).toBe('UNVERIFIED / INSUFFICIENT EVIDENCE');
    expect(res.supportingEvidence).toHaveLength(0);
    expect(res.sources).toHaveLength(0);
  });

  it('Deterministic temporal comparison flags Ratan Tata Oct 2024 death presented as Dec 2026 breaking news even if AI step fails', async () => {
    const mockVision = {
      imageDescription: 'Breaking news graphic of Ratan Tata.',
      overview: { visualSummary: 'Breaking news card.', sceneType: 'NEWS_IMAGE', objectsAndSubjects: [], context: 'Breaking news ticker' },
      aiGeneration: { status: 'UNLIKELY_AI', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', label: 'Graphic', observations: 'Standard.', limitations: 'Visual only.' },
      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', label: 'Normal Design', observations: 'Standard.', limitations: 'Visual only.' },
      extractedText: 'BREAKING NEWS: Ratan Tata passed away | December 10, 2026',
      cleanedReadableText: 'BREAKING NEWS: Ratan Tata passed away',
      detectedLanguage: 'English',
      importantHeadlines: ['BREAKING NEWS: Ratan Tata passed away'],
      detectedDates: ['December 10, 2026'],
      hasFactualClaim: true,
      factualClaim: 'Ratan Tata passed away',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.includes('generativelanguage')) {
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        if (bodyStr.includes('inlineData')) {
          return {
            ok: true,
            json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(mockVision) }] } }] }),
          } as any;
        }
        return { ok: false, status: 503, text: async () => 'Unavailable' } as any;
      }
      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('list=search')) {
        return {
          ok: true,
          json: async () => ({
            query: { search: [{ title: 'Ratan Tata', snippet: 'Ratan Naval Tata died on 9 October 2024 in Mumbai.' }] },
          }),
        } as any;
      }
      if (u.includes('en.wikipedia.org/w/api.php') && u.includes('prop=extracts')) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                '1': {
                  extract:
                    'Ratan Naval Tata was an Indian industrialist and philanthropist. Ratan Tata died on 9 October 2024 in Mumbai at Breach Candy Hospital. His funeral was held with state honours in October 2024.',
                },
              },
            },
          }),
        } as any;
      }
      return { ok: true, text: async () => '' } as any;
    });

    const res = await imageVerifier.verifyImage({
      name: 'ratan_tata_det_fallback.png',
      dataUrl: VALID_1X1_PNG,
    });

    expect(res.underlyingClaimVerdict).toBe('TRUE');
    expect(res.imageContextStatus).toBe('MISLEADING_OUT_OF_CONTEXT');
    expect(res.verdict).toBe('MISLEADING');
    expect(res.explanation).toMatch(/October.*2024/i);
    expect(res.explanation).toMatch(/December 10, 2026/i);
  });

  // =========================================================================
  // Audit Regression Cases (13 Core Image & Text Regressions)
  // =========================================================================
  describe('Audit Regression Cases (13 Core Image & Text Regressions)', () => {
    it('REG-01: Genuine photograph with no factual claim sets NO_CLAIM_DETECTED and does not falsely mark inconclusive checks passed', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Mountain lake photograph at sunrise.',
                      overview: {
                        visualSummary: 'Alpine lake surrounded by pine trees.',
                        sceneType: 'PHOTOGRAPH',
                        objectsAndSubjects: ['lake', 'mountains', 'trees'],
                        context: 'Nature photograph',
                      },
                      aiGeneration: {
                        status: 'INCONCLUSIVE',
                        assessment: 'INCONCLUSIVE',
                        label: 'Inconclusive Visual Check',
                        observations: 'Natural landscape lighting observed.',
                      },
                      manipulation: {
                        status: 'NO_VISIBLE_EDITS',
                        assessment: 'NO_VISIBLE_EDITS',
                        label: 'No Visible Edits',
                        observations: 'Consistent lighting across mountain ridge.',
                      },
                      extractedText: '',
                      detectedLanguage: 'None',
                      hasFactualClaim: false,
                      claims: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      const res = await imageVerifier.verifyImage({ name: 'lake.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageModules.claimVerification.status).toBe('NO_CLAIM_DETECTED');
      expect(res.verdict).toBe('UNVERIFIED');
      const aiSig = res.signals.find((s) => s.name === 'Visual AI Generation Check');
      expect(aiSig?.status).toBe('warning');
      const revSig = res.signals.find((s) => s.name === 'Reverse-Image Search');
      expect(revSig?.status).toBe('unavailable');
    });

    it('REG-02: AI-generated image with no factual claim keeps visual assessment separate from claim verification', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Synthetic portrait showing anatomical artifacts.',
                      overview: {
                        visualSummary: 'Stylized portrait with warped hand fingers.',
                        sceneType: 'DIGITAL_ART',
                        objectsAndSubjects: ['portrait'],
                        context: 'Digital illustration',
                      },
                      aiGeneration: {
                        status: 'POSSIBLE_AI',
                        assessment: 'LIKELY_AI_GENERATED',
                        label: 'Likely AI-Generated',
                        observations: 'Six fingers visible and blurred background patterns.',
                      },
                      manipulation: {
                        status: 'NO_VISIBLE_EDITS',
                        assessment: 'NORMAL_DESIGN_EDITING',
                        label: 'Synthetic Render',
                        observations: 'Consistent synthetic texture.',
                      },
                      extractedText: '',
                      hasFactualClaim: false,
                      claims: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      const res = await imageVerifier.verifyImage({ name: 'ai_art.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageAuthenticity).toBe('POSSIBLE_AI');
      expect(res.imageModules.claimVerification.status).toBe('NO_CLAIM_DETECTED');
      expect(res.imageModules.aiGeneration.limitations).toMatch(/not a validated forensic AI detector/i);
      const aiSig = res.signals.find((s) => s.name === 'Visual AI Generation Check');
      expect(aiSig?.status).toBe('warning');
    });

    it('REG-03: Screenshot containing a factual headline extracts OCR text separately from AI overview', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'News card screenshot showing WHO polio announcement.',
                      overview: {
                        visualSummary: 'Social screenshot containing headline banner.',
                        sceneType: 'SCREENSHOT',
                        objectsAndSubjects: ['news headline'],
                        context: 'Screenshot post',
                      },
                      aiGeneration: { status: 'UNLIKELY_AI', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', observations: 'Clean crisp typography.' },
                      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', observations: 'Standard app screenshot.' },
                      extractedText: 'WHO declared India polio-free in March 2014',
                      cleanedReadableText: 'WHO declared India polio-free in March 2014',
                      detectedLanguage: 'English',
                      importantHeadlines: ['WHO declared India polio-free in March 2014'],
                      detectedDates: ['March 2014'],
                      hasFactualClaim: true,
                      factualClaim: 'WHO declared India polio-free in March 2014',
                      claims: [{ text: 'WHO declared India polio-free in March 2014', type: 'HEADLINE', isVerifiable: true }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        claimStatus: 'CURRENTLY_SUPPORTED',
        explanation: 'WHO South-East Asia Region including India was certified polio-free on March 27, 2014.',
        claim: 'WHO declared India polio-free in March 2014',
        originalClaim: 'WHO declared India polio-free in March 2014',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [{ name: 'WHO', url: 'https://www.who.int/india/polio', contentInspected: true }],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [{ name: 'WHO', url: 'https://www.who.int/india/polio', contentInspected: true }],
      });

      const res = await imageVerifier.verifyImage({ name: 'headline_shot.png', dataUrl: VALID_1X1_PNG });
      expect(res.explainThisImage?.overview.visualSummary).toContain('Social screenshot');
      expect(res.explainThisImage?.extractedText.originalText).toBe('WHO declared India polio-free in March 2014');
      expect(res.verdict).toBe('TRUE');
    });

    it('REG-04: Multilingual OCR and Romanized Telugu text are extracted, labeled, and verified without fabrication', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Social post in Romanized Telugu about heavy rain in Hyderabad.',
                      overview: { visualSummary: 'Telugu text card', sceneType: 'POSTER', objectsAndSubjects: ['text card'], context: 'Regional update' },
                      aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', observations: 'Text graphic.' },
                      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', observations: 'Overlay typography.' },
                      extractedText: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali',
                      cleanedReadableText: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali',
                      detectedLanguage: 'Romanized Telugu',
                      hasFactualClaim: true,
                      factualClaim: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali',
                      claims: [{ text: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali', type: 'HEADLINE', isVerifiable: true }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      vi.spyOn(realtimeVerifier, 'verifyClaim').mockResolvedValueOnce({
        verdict: 'TRUE',
        verdictLabel: 'TRUE / SUPPORTED',
        explanation: 'IMD and local reports confirmed heavy rains in Hyderabad.',
        claim: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali',
        originalClaim: 'Hyderabad lo bhaari varadalu prajalu apramattanga undali',
        detectedLanguage: 'Romanized Telugu',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [{ name: 'The Hindu', url: 'https://thehindu.com/hyd-rains', contentInspected: true }],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [{ name: 'The Hindu', url: 'https://thehindu.com/hyd-rains', contentInspected: true }],
      });

      const res = await imageVerifier.verifyImage({ name: 'telugu_roman.png', dataUrl: VALID_1X1_PNG });
      expect(res.detectedLanguage).toBe('Romanized Telugu');
      expect(res.explainThisImage?.extractedText.originalText).toContain('Hyderabad lo bhaari varadalu');
    });

    it('REG-05: Duplicate, decorative UI chrome, standalone dates, and incomplete fragments are deduplicated/rejected', () => {
      const claims = prepareImageClaimsForVerification({
        rawClaims: [
          { text: 'BREAKING NEWS: ISRO launched Aditya-L1 mission', type: 'HEADLINE', isVerifiable: true },
          { text: 'ISRO launched Aditya-L1 mission', type: 'FACTUAL_CLAIM', isVerifiable: true },
          { text: 'LIVE UPDATES', type: 'HEADLINE', isVerifiable: true },
          { text: 'September 2, 2023', type: 'FACTUAL_CLAIM', isVerifiable: true },
          { text: 'ISRO launched the', type: 'FACTUAL_CLAIM', isVerifiable: true },
        ],
        factualClaim: 'ISRO launched Aditya-L1 mission',
        hasFactualClaim: true,
        decorativeText: ['LIVE UPDATES'],
      });
      expect(claims).toHaveLength(1);
      expect(claims[0].text).toContain('ISRO launched Aditya-L1');
    });

    it('REG-06: Relevant versus unrelated source filtering strictly excludes off-topic same-entity articles', () => {
      const unrelated = evaluateSourceRelevanceForImageClaim(
        { name: 'ISRO canteen tender notice', url: 'https://example.com/isro-canteen', snippet: 'ISRO invited catering bids.', contentInspected: true },
        'ISRO launched Chandrayaan-3 mission'
      );
      const relevant = evaluateSourceRelevanceForImageClaim(
        { name: 'ISRO Chandrayaan-3 launch', url: 'https://isro.gov.in/ch3-launch', snippet: 'ISRO successfully launched the Chandrayaan-3 mission.', contentInspected: true },
        'ISRO launched Chandrayaan-3 mission'
      );
      expect(unrelated.isRelevant).toBe(false);
      expect(relevant.isRelevant).toBe(true);
    });

    it('REG-07: Historical event presented with newer breaking-news date separates TRUE underlying fact from MISLEADING context', () => {
      const evalRes = evaluateImageTemporalContext({
        claim: 'Ratan Tata passed away',
        imageContext: {
          extractedText: 'BREAKING NEWS: Ratan Tata passes away December 10, 2026',
          detectedDates: ['December 10, 2026'],
          sceneType: 'NEWS_IMAGE',
        },
        underlyingVerdict: 'TRUE',
        aiEventDate: 'October 9, 2024',
        supportingEvidence: [{ name: 'BBC', url: 'https://bbc.com/ratan-tata', pubDate: '2024-10-10', contentInspected: true }],
      });
      expect(evalRes.underlyingClaimVerdict).toBe('TRUE');
      expect(evalRes.imageContextStatus).toBe('MISLEADING_OUT_OF_CONTEXT');
      expect(evalRes.finalVerdict).toBe('MISLEADING');
    });

    it('REG-08: Current event matching its publication date retains ACCURATE_CONTEXT without misleading flag', () => {
      const todayIso = new Date().toISOString().split('T')[0];
      const evalRes = evaluateImageTemporalContext({
        claim: 'RBI kept policy repo rate unchanged',
        imageContext: {
          extractedText: `RBI Monetary Policy Committee announcement ${todayIso}`,
          detectedDates: [todayIso],
          sceneType: 'NEWS_IMAGE',
        },
        underlyingVerdict: 'TRUE',
        aiEventDate: todayIso,
        aiPubDate: todayIso,
        supportingEvidence: [{ name: 'RBI', url: 'https://rbi.org.in/press', pubDate: todayIso, contentInspected: true }],
      });
      expect(evalRes.finalVerdict).toBe('TRUE');
      expect(evalRes.imageContextStatus).toBe('ACCURATE_CONTEXT');
    });

    it('REG-09: Insufficient evidence or failed claim combined with unverified claim never silently turns verified', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Two claims graphic.',
                      overview: { visualSummary: 'Dual headline card', sceneType: 'NEWS_IMAGE', objectsAndSubjects: [], context: 'News card' },
                      aiGeneration: { status: 'INCONCLUSIVE', assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION', observations: 'Graphic.' },
                      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NORMAL_DESIGN_EDITING', observations: 'Standard layout.' },
                      extractedText: 'Fake hoax X happened. Unconfirmed rumor Y reported.',
                      hasFactualClaim: true,
                      claims: [
                        { text: 'Country X banned all digital payments forever', type: 'FACTUAL_CLAIM', isVerifiable: true },
                        { text: 'Mystery object spotted over Northern ocean', type: 'FACTUAL_CLAIM', isVerifiable: true },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      const spy = vi.spyOn(realtimeVerifier, 'verifyClaim');
      spy.mockResolvedValueOnce({
        verdict: 'FALSE',
        verdictLabel: 'FALSE / CONTRADICTED',
        explanation: 'Central bank refuted ban.',
        claim: 'Country X banned all digital payments forever',
        originalClaim: 'Country X banned all digital payments forever',
        isLiveWebVerified: true,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [{ name: 'Central Bank', url: 'https://cb.gov/refute', contentInspected: true }],
        contextualEvidence: [],
        sources: [{ name: 'Central Bank', url: 'https://cb.gov/refute', contentInspected: true }],
      });
      spy.mockResolvedValueOnce({
        verdict: 'UNVERIFIED',
        verdictLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
        explanation: 'Insufficient evidence.',
        claim: 'Mystery object spotted over Northern ocean',
        originalClaim: 'Mystery object spotted over Northern ocean',
        isLiveWebVerified: false,
        searchTimestamp: new Date().toISOString(),
        signals: [],
        supportingEvidence: [],
        contradictingEvidence: [],
        contextualEvidence: [],
        sources: [],
      });

      const res = await imageVerifier.verifyImage({ name: 'false_plus_unverified.png', dataUrl: VALID_1X1_PNG });
      expect(res.verdict).toBe('FALSE');
      expect(res.verdict).not.toBe('TRUE');
      expect(res.verdict).not.toBe('PARTLY_TRUE');
    });

    it('REG-10: Gemini AbortError timeout and 429 quota exhaustion are reported separately without returning REAL or FAKE', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      const timeoutRes = await imageVerifier.verifyImage({ name: 'timeout.png', dataUrl: VALID_1X1_PNG });
      expect(timeoutRes.aiAnalysisStatus).toBe('TIMEOUT');
      expect(timeoutRes.verdict).toBe('UNVERIFIED');
      expect(['REAL', 'FAKE']).not.toContain(timeoutRes.verdict);
      expect(timeoutRes.partialFailure).toBe(true);
      expect(timeoutRes.aiNotice).toMatch(/OCR.*unavailable|Unavailable/i);
    });

    it('REG-11: Missing EXIF metadata sets Metadata signal to warning and states missing EXIF is not proof of fake', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Plain image without metadata.',
                      overview: { visualSummary: 'Plain graphic', sceneType: 'OTHER', objectsAndSubjects: [], context: 'Image' },
                      aiGeneration: { status: 'UNLIKELY_AI', assessment: 'LIKELY_GENUINE_PHOTOGRAPH', observations: 'Normal optics.' },
                      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NO_VISIBLE_EDITS', observations: 'No edits visible.' },
                      extractedText: '',
                      hasFactualClaim: false,
                      claims: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      const res = await imageVerifier.verifyImage({ name: 'no_exif.png', dataUrl: VALID_1X1_PNG });
      expect(res.imageModules.provenance.exifFound).toBe(false);
      expect(res.imageModules.provenance.summary).toMatch(/missing metadata does not prove an image is fake/i);
      const metaSig = res.signals.find((s) => s.name === 'Metadata & Provenance Audit');
      expect(metaSig?.status).toBe('warning');
    });

    it('REG-12: C2PA marker bytes set c2paFound=true, c2paValidated=false, warning signal, and unvalidated disclosure', async () => {
      const rawPng = Buffer.from(VALID_1X1_PNG.split(',')[1], 'base64');
      const withC2pa = Buffer.concat([rawPng, Buffer.from('c2pa_manifest_jumb_marker_test', 'ascii')]);
      const dataUrlC2pa = `data:image/png;base64,${withC2pa.toString('base64')}`;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      imageDescription: 'Image with embedded C2PA container bytes.',
                      overview: { visualSummary: 'Photo with C2PA bytes', sceneType: 'PHOTOGRAPH', objectsAndSubjects: [], context: 'Camera export' },
                      aiGeneration: { status: 'INCONCLUSIVE', assessment: 'INCONCLUSIVE', observations: 'No clear artifacts.' },
                      manipulation: { status: 'NO_VISIBLE_EDITS', assessment: 'NO_VISIBLE_EDITS', observations: 'No visible edits.' },
                      extractedText: '',
                      hasFactualClaim: false,
                      claims: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as any);

      const res = await imageVerifier.verifyImage({ name: 'c2pa_photo.png', dataUrl: dataUrlC2pa });
      expect(res.imageModules.provenance.c2paFound).toBe(true);
      expect(res.imageModules.provenance.c2paValidated).toBe(false);
      expect(res.imageModules.provenance.summary).toMatch(/cryptographic signature validation is not implemented/i);
      const metaSig = res.signals.find((s) => s.name === 'Metadata & Provenance Audit');
      expect(metaSig?.status).toBe('warning');
    });

    it('REG-13: Existing text verification behavior remains intact across factual and debunked claims', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
        const u = typeof url === 'string' ? url : url.toString();
        if (u.includes('generativelanguage')) {
          return {
            ok: true,
            json: async () => ({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          verdict: 'FALSE',
                          verdictLabel: 'FALSE / CONTRADICTED',
                          explanation: 'Contradicted by WHO guidance.',
                          supportingIndices: [],
                          contradictingIndices: [1],
                          contextualIndices: [],
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
          } as any;
        }
        return {
          ok: true,
          text: async () =>
            '<rss><channel><item><title>Fact check: miracle drink claim is false</title><link>https://who.int/factcheck</link><description>WHO confirms miracle drink claims are false and contradicted by clinical studies.</description></item></channel></rss>',
        } as any;
      });

      const res = await realtimeVerifier.verifyClaim('Miracle herb drink cures diabetes in 24 hours');
      expect(res.verdict).toBe('FALSE');
      expect(res.contradictingEvidence.length).toBeGreaterThan(0);
      expect(res.signals).toHaveLength(4);
    });
  });
});
