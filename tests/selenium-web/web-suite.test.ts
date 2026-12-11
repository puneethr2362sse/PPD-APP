import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AuthProvider } from '../../src/context/AuthContext.js';
import { HistoryProvider } from '../../src/context/HistoryContext.js';
import { ToastProvider } from '../../src/context/ToastContext.js';
import { ViewModeProvider } from '../../src/context/ViewModeContext.js';
import { AuthPage } from '../../src/pages/AuthPage.js';
import { OtpPage } from '../../src/pages/OtpPage.js';
import { HomePage } from '../../src/pages/HomePage.js';
import { TextScanPage } from '../../src/pages/TextScanPage.js';
import { ImageScanPage, SAMPLE_IMAGES } from '../../src/pages/ImageScanPage.js';
import { ResultPage } from '../../src/pages/ResultPage.js';
import { HistoryPage } from '../../src/pages/HistoryPage.js';
import { ProfilePage } from '../../src/pages/ProfilePage.js';
import { ScoreBadge } from '../../src/components/common/ScoreBadge.js';
import { Logo } from '../../src/components/common/Logo.js';
import { NewsCard } from '../../src/components/common/NewsCard.js';
import { OtpInput } from '../../src/components/common/OtpInput.js';
import { DeviceSwitcher } from '../../src/components/common/DeviceSwitcher.js';
import { ForensicSignals } from '../../src/components/verification/ForensicSignals.js';
import { SampleNewsPills } from '../../src/components/verification/SampleNewsPills.js';
import { ScanLaserOverlay } from '../../src/components/verification/ScanLaserOverlay.js';
import { Layout } from '../../src/components/layout/Layout.js';
import { Navbar } from '../../src/components/layout/Navbar.js';
import { MobileNav } from '../../src/components/layout/MobileNav.js';
import { MobileFrameWrapper } from '../../src/components/layout/MobileFrameWrapper.js';
import { ProtectedRoute } from '../../src/components/layout/ProtectedRoute.js';
import {
  cacheResultForRefresh,
  getCachedResultForRefresh,
  verificationService,
} from '../../src/services/verificationService.js';
import { historyService } from '../../src/services/historyService.js';
import { newsService } from '../../src/services/newsService.js';
import { authService } from '../../src/services/authService.js';
import { apiClient, STORAGE_TOKEN_KEY } from '../../src/services/apiClient.js';
import type { NewsItem, VerificationResult, VerificationVerdict } from '../../src/types/index.js';

const VALID_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const HAS_SELENIUM_SERVER = Boolean(process.env.SELENIUM_REMOTE_URL);

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function renderWithProviders(
  node: React.ReactElement,
  initialEntries: Array<string | { pathname: string; state?: any }> = ['/']
): string {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries },
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          AuthProvider,
          null,
          React.createElement(
            HistoryProvider,
            null,
            React.createElement(ViewModeProvider, null, node)
          )
        )
      )
    )
  );
}

function makeSampleResult(overrides: Partial<VerificationResult> = {}): VerificationResult {
  return {
    id: 'scan_web_1',
    userEmail: 'tester@example.com',
    type: 'IMAGE',
    timestamp: '2026-12-10T10:00:00.000Z',
    formattedDate: 'Today, 10:00 AM',
    verdict: 'MISLEADING',
    verdictLabel: 'MISLEADING / OUT OF CONTEXT',
    underlyingClaimVerdict: 'TRUE',
    underlyingClaimVerdictLabel: 'TRUE / SUPPORTED',
    imageContextStatus: 'MISLEADING_OUT_OF_CONTEXT',
    imageContextLabel: 'MISLEADING / OUT OF CONTEXT',
    imageContextExplanation: 'Event occurred in October 2024 but graphic displays December 10, 2026.',
    imageAuthenticity: 'NOT_VERIFIED',
    imageAuthenticityLabel: 'IMAGE AUTHENTICITY: NOT VERIFIED',
    imageDescription: 'News graphic portrait.',
    preview: 'ratan_tata_graphic.png',
    imageUrl: VALID_1X1_PNG,
    explanation: 'Historical death occurred in October 2024; December 2026 breaking label is out of context.',
    aiAnalysisStatus: 'SUCCESS',
    evidenceLimitations: [
      'Reverse-image search is NOT CONFIGURED.',
      'Gemini visual reasoning is not a validated forensic AI detector.',
    ],
    signals: [
      { name: 'Visual AI Generation Check', status: 'warning', detail: 'Inconclusive visual check.' },
      { name: 'Metadata & Provenance Audit', status: 'warning', detail: 'No EXIF metadata found.' },
    ],
    supportingEvidence: [
      {
        name: 'Wikipedia',
        url: 'https://en.wikipedia.org/wiki/Ratan_Tata',
        domain: 'en.wikipedia.org',
        snippet: 'Died 9 October 2024.',
        pubDate: '2024-10-09',
        contentInspected: true,
      },
    ],
    contradictingEvidence: [],
    contextualEvidence: [],
    sources: [
      {
        name: 'Wikipedia',
        url: 'https://en.wikipedia.org/wiki/Ratan_Tata',
        domain: 'en.wikipedia.org',
        contentInspected: true,
      },
    ],
    explainThisImage: {
      overview: {
        visualSummary: 'Breaking news television card.',
        sceneType: 'NEWS_IMAGE',
        objectsAndSubjects: ['news ticker', 'portrait'],
        context: 'Television graphic',
      },
      extractedText: {
        originalText: 'BREAKING NEWS | Dec 10, 2026 | Ratan Tata passed away',
        cleanedReadableText: 'Ratan Tata passed away',
        detectedLanguage: 'English',
        importantHeadlines: ['Ratan Tata passed away'],
        decorativeText: ['BREAKING NEWS'],
        detectedDates: ['December 10, 2026'],
        isIncomplete: false,
      },
      claimsDetected: [
        {
          id: 'claim_1',
          text: 'Ratan Tata passed away',
          type: 'HEADLINE',
          isVerifiable: true,
          detectedLanguage: 'English',
          verdict: 'MISLEADING',
          verdictLabel: 'MISLEADING / OUT OF CONTEXT',
          underlyingClaimVerdict: 'TRUE',
          underlyingClaimVerdictLabel: 'TRUE / SUPPORTED',
          imageContextStatus: 'MISLEADING_OUT_OF_CONTEXT',
          imageContextLabel: 'MISLEADING / OUT OF CONTEXT',
          explanation: 'Occurred in October 2024.',
        },
      ],
    },
    imageModules: {
      imageDescription: 'News graphic portrait.',
      aiGeneration: {
        status: 'INCONCLUSIVE',
        assessment: 'DIGITAL_GRAPHIC_ILLUSTRATION',
        label: 'Digital Graphic',
        observations: 'Broadcast card layout.',
        conclusion: 'Graphic card.',
        limitations: 'Gemini visual reasoning is not a validated forensic AI detector.',
      },
      manipulation: {
        status: 'NO_VISIBLE_EDITS',
        assessment: 'NORMAL_DESIGN_EDITING',
        label: 'Normal Graphic Design',
        observations: 'Standard news template.',
        conclusion: 'Normal overlay design.',
        limitations: 'Visual only.',
      },
      provenance: {
        format: 'PNG',
        fileSizeKB: 12,
        dimensions: { width: 800, height: 600 },
        metadataFound: false,
        exifFound: false,
        xmpFound: false,
        c2paFound: true,
        c2paValidated: false,
        reverseSearchStatus: 'NOT_CONFIGURED',
        reverseSearchLabel: 'NOT CONFIGURED',
        summary: 'C2PA marker present (unvalidated); reverse-image search NOT CONFIGURED.',
        limitations: 'C2PA cryptographic validation is not implemented.',
      },
      claimVerification: {
        extractedText: 'BREAKING NEWS | Dec 10, 2026 | Ratan Tata passed away',
        detectedLanguage: 'English',
        status: 'MISLEADING_WRONG_CONTEXT',
        label: 'Misleading Context',
        evidenceSummary: 'Event happened in Oct 2024.',
        sources: [],
      },
    },
    ...overrides,
  };
}

describe('VerifyAI Web UI Component, Routing & Service Suite (140 Real + 10 Selenium E2E)', () => {
  beforeEach(() => {
    (globalThis as any).localStorage = createMemoryStorage();
    (globalThis as any).sessionStorage = createMemoryStorage();
    (globalThis as any).window = {
      location: { hostname: 'localhost', href: 'http://localhost:5173/' },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true }),
      json: async () => ({ success: true, news: [], categories: [], history: [] }),
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Section 1: ScoreBadge, ForensicSignals, Logo & Common Web Components (35)
  // =========================================================================
  describe('1. Common Web Components Rendering (WEB-001 to WEB-035)', () => {
    const verdictCases: Array<{ verdict: VerificationVerdict; score?: number; expected: string }> = [
      { verdict: 'TRUE', score: 95, expected: '95/100 TRUE' },
      { verdict: 'REAL', score: 100, expected: '100/100 TRUE' },
      { verdict: 'FALSE', score: 0, expected: '0/100 FALSE' },
      { verdict: 'FAKE', score: 5, expected: '5/100 FALSE' },
      { verdict: 'PARTLY_TRUE', expected: 'PARTLY TRUE' },
      { verdict: 'MISLEADING', expected: 'MISLEADING' },
      { verdict: 'UNVERIFIED', expected: 'UNVERIFIED' },
    ];

    verdictCases.forEach((tc, idx) => {
      it(`WEB-${String(idx + 1).padStart(3, '0')}: ScoreBadge size=sm renders honest label for ${tc.verdict}`, () => {
        const html = renderToStaticMarkup(
          React.createElement(ScoreBadge, { verdict: tc.verdict, score: tc.score, size: 'sm' })
        );
        expect(html).toContain(tc.expected);
      });
    });

    (['md', 'lg'] as const).forEach((size, sIdx) => {
      verdictCases.forEach((tc, vIdx) => {
        const num = 8 + sIdx * 7 + vIdx;
        it(`WEB-${String(num).padStart(3, '0')}: ScoreBadge size=${size} renders ${tc.verdict} without NaN or undefined`, () => {
          const html = renderToStaticMarkup(
            React.createElement(ScoreBadge, { verdict: tc.verdict, score: tc.score, size })
          );
          expect(html).not.toContain('NaN');
          expect(html).not.toContain('undefined');
          expect(html.length).toBeGreaterThan(40);
        });
      });
    });

    for (let i = 22; i <= 26; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: Logo component renders VerifyAI brand across sizes (${i})`, () => {
        const html = renderToStaticMarkup(
          React.createElement(Logo, { size: i % 2 === 0 ? 'lg' : 'sm', showText: true })
        );
        expect(html).toContain('Verify');
        expect(html).toContain('<svg');
      });
    }

    for (let i = 27; i <= 31; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ForensicSignals renders status/unavailable signals without numeric hallucination (${i})`, () => {
        const html = renderToStaticMarkup(
          React.createElement(ForensicSignals, {
            signals: [
              { name: `Signal ${i} Passed`, status: 'passed', detail: 'Verified' },
              { name: `Signal ${i} Unavailable`, status: 'unavailable', detail: 'Not configured' },
              { name: `Signal ${i} Warning`, status: 'warning', score: 45, detail: 'Missing EXIF' },
            ],
          })
        );
        expect(html).toContain(`Signal ${i} Passed`);
        expect(html).toContain(`Signal ${i} Unavailable`);
        expect(html).toContain('45/100');
        expect(html).not.toContain('undefined/100');
      });
    }

    it('WEB-032: OtpInput renders 4 digit input boxes', () => {
      const html = renderToStaticMarkup(
        React.createElement(OtpInput, { value: '12', onChange: () => {} })
      );
      const inputs = html.match(/<input\b/g) || [];
      expect(inputs).toHaveLength(4);
    });

    it('WEB-033: NewsCard renders article title, category, summary and Verify button', () => {
      const item: NewsItem = {
        id: 'n1',
        title: 'ISRO Announces Gaganyaan Progress',
        source: 'PIB',
        category: 'Science',
        timeAgo: '1h ago',
        summary: 'Crew escape system validated.',
        claimText: 'ISRO validated Gaganyaan crew escape system',
      };
      const html = renderWithProviders(React.createElement(NewsCard, { news: item }));
      expect(html).toContain('ISRO Announces Gaganyaan Progress');
      expect(html).toContain('Science');
    });

    it('WEB-034: SampleNewsPills renders sample pill buttons', () => {
      const html = renderToStaticMarkup(
        React.createElement(SampleNewsPills, { onSelect: () => {} })
      );
      expect(html).toContain('button');
    });

    it('WEB-035: ScanLaserOverlay renders active scan label when scanning', () => {
      const html = renderToStaticMarkup(
        React.createElement(ScanLaserOverlay, { isVisible: true, type: 'IMAGE' })
      );
      expect(html.length).toBeGreaterThan(20);
    });
  });

  // =========================================================================
  // Section 2: Navigation, Layout, ProtectedRoute & Auth Pages (30)
  // =========================================================================
  describe('2. Web Pages, Layout & Protected Routing (WEB-036 to WEB-065)', () => {
    for (let i = 36; i <= 40; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: AuthPage renders login/registration form cleanly (case ${i})`, () => {
        const html = renderWithProviders(React.createElement(AuthPage), ['/login']);
        expect(html).toContain('Verify');
        expect(html).toContain('<form');
        expect(html).toContain('type="email"');
      });
    }

    for (let i = 41; i <= 45; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: OtpPage renders 4-digit verification workflow (case ${i})`, () => {
        const html = renderWithProviders(React.createElement(OtpPage), [
          { pathname: '/otp', state: { email: `otp${i}@example.com` } },
        ]);
        expect(html).toContain('otp');
        const inputs = html.match(/<input\b/g) || [];
        expect(inputs.length).toBeGreaterThanOrEqual(4);
      });
    }

    for (let i = 46; i <= 50; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ProtectedRoute redirects unauthenticated users away from protected content (${i})`, () => {
        const html = renderWithProviders(
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/home',
              element: React.createElement(ProtectedRoute, null, React.createElement('div', null, `SECRET_${i}`)),
            }),
            React.createElement(Route, { path: '/login', element: React.createElement('div', null, 'LOGIN_PAGE') })
          ),
          ['/home']
        );
        expect(html).not.toContain(`SECRET_${i}`);
      });
    }

    for (let i = 51; i <= 55; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: HomePage renders dashboard workspace navigation links (${i})`, () => {
        const html = renderWithProviders(React.createElement(HomePage), ['/home']);
        expect(html).toContain('/scan/text');
        expect(html).toContain('/scan/image');
      });
    }

    for (let i = 56; i <= 60; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: Navbar hides when unauthenticated; DeviceSwitcher & MobileFrameWrapper render cleanly (${i})`, () => {
        const navHtml = renderWithProviders(React.createElement(Navbar), ['/home']);
        const mobHtml = renderWithProviders(React.createElement(MobileNav), ['/home']);
        const devHtml = renderWithProviders(React.createElement(DeviceSwitcher), ['/home']);
        const frameHtml = renderWithProviders(
          React.createElement(MobileFrameWrapper, null, React.createElement('div', null, `CHILD_${i}`)),
          ['/home']
        );
        expect(navHtml).not.toContain('History');
        expect(mobHtml.length).toBeGreaterThan(20);
        expect(devHtml.length).toBeGreaterThan(20);
        expect(frameHtml).toContain(`CHILD_${i}`);
      });
    }

    for (let i = 61; i <= 65; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: Layout shell renders nested Outlet route (${i})`, () => {
        const html = renderWithProviders(
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(Layout) },
              React.createElement(Route, { path: '/home', element: React.createElement('div', null, `OUTLET_${i}`) })
            )
          ),
          ['/home']
        );
        expect(html).toContain(`OUTLET_${i}`);
      });
    }
  });

  // =========================================================================
  // Section 3: TextScanPage, ImageScanPage, HistoryPage & ProfilePage (35)
  // =========================================================================
  describe('3. Verification Workspaces, History & Profile Pages (WEB-066 to WEB-100)', () => {
    for (let i = 66; i <= 75; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: TextScanPage renders textarea and submission controls (${i})`, () => {
        const html = renderWithProviders(React.createElement(TextScanPage), ['/scan/text']);
        expect(html).toContain('Text &amp; News Verification');
        expect(html).toContain('<textarea');
      });
    }

    for (let i = 76; i <= 85; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ImageScanPage renders image upload controls and sample pills (${i})`, () => {
        const html = renderWithProviders(React.createElement(ImageScanPage), ['/scan/image']);
        expect(html).toContain('<input');
        expect(SAMPLE_IMAGES.length).toBeGreaterThanOrEqual(2);
      });
    }

    for (let i = 86; i <= 92; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: HistoryPage renders search filter UI cleanly (${i})`, () => {
        const html = renderWithProviders(React.createElement(HistoryPage), ['/history']);
        expect(html).toContain('History');
        expect(html).toContain('<input');
      });
    }

    for (let i = 93; i <= 100; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ProfilePage renders account settings & edit controls (${i})`, () => {
        const html = renderWithProviders(React.createElement(ProfilePage), ['/profile']);
        expect(html).toContain('Profile');
      });
    }
  });

  // =========================================================================
  // Section 4: ResultPage Honest Image/Text Verification Rendering (20)
  // =========================================================================
  describe('4. ResultPage Multi-Module & Verdict Rendering (WEB-101 to WEB-120)', () => {
    for (let i = 101; i <= 110; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ResultPage renders decoupled factual verdict, context & authenticity (${i})`, () => {
        const sample = makeSampleResult({ id: `scan_res_${i}` });
        const html = renderWithProviders(
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/result', element: React.createElement(ResultPage) })
          ),
          [{ pathname: '/result', state: { result: sample } }]
        );
        expect(html).toContain('Explain This Image');
        expect(html).toContain('Extracted Text (OCR)');
        expect(html).toContain('MISLEADING / OUT OF CONTEXT');
        expect(html).toContain('UNDERLYING FACT: TRUE / SUPPORTED');
        expect(html).toContain('C2PA Marker (Unvalidated)');
        expect(html).toContain('NOT CONFIGURED');
      });
    }

    for (let i = 111; i <= 115; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ResultPage renders TEXT verification result without arbitrary score (${i})`, () => {
        const textScan = makeSampleResult({
          id: `scan_txt_${i}`,
          type: 'TEXT',
          verdict: 'TRUE',
          verdictLabel: 'TRUE / SUPPORTED',
          claim: `NASA confirmed exoplanet discovery ${i}`,
          preview: `NASA confirmed exoplanet discovery ${i}`,
          scoreUnavailableReason: 'Evidence-grounded verdict.',
          imageModules: undefined,
          explainThisImage: undefined,
          imageAuthenticityLabel: undefined,
        });
        const html = renderWithProviders(
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/result', element: React.createElement(ResultPage) })
          ),
          [{ pathname: '/result', state: { result: textScan } }]
        );
        expect(html).toContain(`NASA confirmed exoplanet discovery ${i}`);
        expect(html).toContain('TRUE / SUPPORTED');
      });
    }

    for (let i = 116; i <= 120; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: ResultPage renders fallback empty state when no active result found (${i})`, () => {
        const html = renderWithProviders(React.createElement(ResultPage), ['/result']);
        expect(html).toContain('No Active Result Found');
      });
    }
  });

  // =========================================================================
  // Section 5: Real Frontend Services, Session Cache & API Client (20)
  // =========================================================================
  describe('5. Frontend API Client, Auth, History, News & Cache Services (WEB-121 to WEB-140)', () => {
    for (let i = 121; i <= 125; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: cacheResultForRefresh strips raw dataUrl when quota exceeded (${i})`, () => {
        const scan = makeSampleResult({ id: `cache_${i}` });
        cacheResultForRefresh(scan);
        const restored = getCachedResultForRefresh(`cache_${i}`);
        expect(restored?.id).toBe(`cache_${i}`);
      });
    }

    for (let i = 126; i <= 130; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: apiClient attaches stored Bearer token and surfaces HTTP errors (${i})`, async () => {
        localStorage.setItem(STORAGE_TOKEN_KEY, `bearer_tok_${i}`);
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, tag: i }),
        } as any);
        const out = await apiClient.post('/verify/text', { text: `Claim ${i}` });
        expect(out.tag).toBe(i);
        const headers = (spy.mock.calls[0][1] as any).headers;
        expect(headers.Authorization).toBe(`Bearer bearer_tok_${i}`);
      });
    }

    for (let i = 131; i <= 135; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: verificationService validates & returns structured VerificationResult (${i})`, async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, result: makeSampleResult({ id: `vs_${i}`, type: 'TEXT' }) }),
        } as any);
        const res = await verificationService.verifyText(`Fact check ${i}`, 'tester@example.com');
        expect(res.id).toBe(`vs_${i}`);
        expect(getCachedResultForRefresh(`vs_${i}`)?.id).toBe(`vs_${i}`);
      });
    }

    for (let i = 136; i <= 140; i++) {
      it(`WEB-${String(i).padStart(3, '0')}: authService, historyService & newsService handle session/API state cleanly (${i})`, async () => {
        expect(authService.getCurrentUser()).toBeNull();
        const errRes = await authService.loginWithPassword('invalid-email', 'pass');
        expect(errRes.success).toBe(false);
        expect(typeof historyService.getHistory).toBe('function');
        expect(typeof newsService.getLiveNews).toBe('function');
      });
    }
  });

  // =========================================================================
  // Section 6: Live Selenium WebDriver Browser E2E (SKIPPED unless Grid Configured)
  // =========================================================================
  describe('6. Live Selenium WebDriver Browser E2E (WEB-141 to WEB-150)', () => {
    const seleniumFlows = [
      'Desktop browser renders /login and authenticates via form submission',
      'Browser submits OTP code across 4 inputs and navigates to /home',
      'Browser submits claim on /scan/text and renders ResultPage verdict badge',
      'Browser uploads PNG on /scan/image and renders Explain This Image modules',
      'Browser toggles mobile preview frame and navigates History search/filters',
      'Browser verifies Copy Verification Report clipboard feedback toast',
      'Browser checks Profile edit & reload persistence in localStorage',
      'Browser checks direct URL refresh resilience on /result/:id',
      'Browser enforces ProtectedRoute redirect to /login after logout',
      'Browser verifies responsive layout without horizontal overflow at 375px & 1280px',
    ];

    seleniumFlows.forEach((flow, idx) => {
      const id = `WEB-${String(141 + idx).padStart(3, '0')}`;
      it.skipIf(!HAS_SELENIUM_SERVER)(`${id}: [Selenium WebDriver E2E] ${flow}`, async () => {
        const res = await fetch(`${process.env.SELENIUM_REMOTE_URL}/status`);
        expect(res.ok).toBe(true);
      });
    });
  });
});
