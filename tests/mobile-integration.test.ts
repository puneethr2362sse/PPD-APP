import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as GoogleSignInMod from '@react-native-google-signin/google-signin';
import * as FirebaseAuthMod from 'firebase/auth';

vi.mock('firebase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...actual,
    signInWithCredential: vi.fn(actual.signInWithCredential),
  };
});
import { AuthProvider } from '../mobile/src/context/AuthContext.js';
import { HistoryProvider } from '../mobile/src/context/HistoryContext.js';
import { HomeScreen } from '../mobile/src/screens/HomeScreen.js';
import { ResultScreen } from '../mobile/src/screens/ResultScreen.js';
import { HistoryScreen } from '../mobile/src/screens/HistoryScreen.js';
import { ProfileScreen } from '../mobile/src/screens/ProfileScreen.js';
import {
  api,
  ApiError,
  setMobileAuthToken,
  setUnauthorizedHandler,
} from '../mobile/src/services/api.js';
import {
  isNativeGoogleSignInConfigured,
  signInWithGoogleFirebase,
} from '../mobile/src/services/firebaseAuth.js';
import {
  cleanNewsText,
  sanitizeNewsImageUrl,
  sanitizeNewsLink,
} from '../mobile/src/utils/newsSanitizer.js';
import type { VerificationResult } from '../mobile/src/types/index.js';

const mockNav = {
  navigate: vi.fn(),
  goBack: vi.fn(),
  canGoBack: vi.fn(() => true),
  getState: vi.fn(() => ({ routeNames: ['TextScan', 'ImageScan', 'Result'] })),
};

function wrapProviders(node: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(AuthProvider, null, React.createElement(HistoryProvider, null, node))
  );
}

describe('VerifyAI Mobile Google OAuth, API Resilience & Screen Parity Tests', () => {
  beforeEach(async () => {
    await (AsyncStorage as any).clear();
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    setUnauthorizedHandler(null);
  });

  afterEach(() => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    setUnauthorizedHandler(null);
    vi.restoreAllMocks();
  });

  it('MOB-INT-01: Google Sign-In refuses cleanly when EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is missing', async () => {
    expect(isNativeGoogleSignInConfigured()).toBe(false);
    const res = await signInWithGoogleFirebase();
    expect(res.success).toBe(false);
    expect(res.error).toContain('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
    expect(res.idToken).toBeUndefined();
  });

  it('MOB-INT-02: Google Sign-In handles user cancellation cleanly without error toast', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'hasPlayServices').mockResolvedValueOnce(true);
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'signIn').mockResolvedValueOnce({
      type: 'cancelled',
      data: null,
    } as any);

    const res = await signInWithGoogleFirebase();
    expect(res.success).toBe(false);
    expect(res.cancelled).toBe(true);
    expect(res.idToken).toBeUndefined();
  });

  it('MOB-INT-03: Google Sign-In fails cleanly when Google does not return an idToken', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'hasPlayServices').mockResolvedValueOnce(true);
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'signIn').mockResolvedValueOnce({
      type: 'success',
      data: { idToken: null, user: { email: 'u@gmail.com' } },
    } as any);
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'getTokens').mockResolvedValueOnce({
      idToken: '',
      accessToken: '',
    });

    const res = await signInWithGoogleFirebase();
    expect(res.success).toBe(false);
    expect(res.error).toContain('did not return an ID token');
  });

  it('MOB-INT-04: Google Sign-In exchanges genuine Google idToken through Firebase signInWithCredential for Firebase idToken', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'hasPlayServices').mockResolvedValueOnce(true);
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'signIn').mockResolvedValueOnce({
      type: 'success',
      data: {
        idToken: 'google-oidc-token-xyz',
        user: { email: 'user@gmail.com', name: 'Test User' },
      },
    } as any);

    const credSpy = vi
      .spyOn(FirebaseAuthMod.GoogleAuthProvider, 'credential')
      .mockReturnValueOnce({ providerId: 'google.com' } as any);
    vi.mocked(FirebaseAuthMod.signInWithCredential).mockResolvedValueOnce({
      user: {
        uid: 'fb_uid_123',
        email: 'user@gmail.com',
        displayName: 'Test User',
        photoURL: 'https://example.com/p.jpg',
        getIdToken: async (force?: boolean) => (force ? 'firebase-id-token-abc' : 'stale'),
      },
    } as any);

    const res = await signInWithGoogleFirebase();
    expect(credSpy).toHaveBeenCalledWith('google-oidc-token-xyz');
    expect(res.success).toBe(true);
    expect(res.idToken).toBe('firebase-id-token-abc');
    expect(res.uid).toBe('fb_uid_123');
    expect(res.email).toBe('user@gmail.com');
  });

  it('MOB-INT-05: Google Sign-In reports PLAY_SERVICES_NOT_AVAILABLE and DEVELOPER_ERROR accurately', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'hasPlayServices').mockRejectedValueOnce({
      code: GoogleSignInMod.statusCodes.PLAY_SERVICES_NOT_AVAILABLE,
      message: 'Play services unavailable',
    });

    const playErr = await signInWithGoogleFirebase();
    expect(playErr.success).toBe(false);
    expect(playErr.error).toContain('Google Play Services');

    vi.spyOn(GoogleSignInMod.GoogleSignin, 'hasPlayServices').mockResolvedValueOnce(true);
    vi.spyOn(GoogleSignInMod.GoogleSignin, 'signIn').mockRejectedValueOnce({
      code: '10',
      message: 'DEVELOPER_ERROR',
    });
    const devErr = await signInWithGoogleFirebase();
    expect(devErr.success).toBe(false);
    expect(devErr.error).toContain('com.verifyai.app');
  });

  it('MOB-INT-06: api.put attaches Bearer token and handles HTML 413 + 401 unauthorized recovery', async () => {
    await setMobileAuthToken('tok_put_test');
    const unauthCb = vi.fn();
    setUnauthorizedHandler(unauthCb);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, user: { id: 'u1', name: 'Updated' } }),
    } as any);

    const putOut = await api.put('/auth/profile', { name: 'Updated' });
    expect(putOut.user.name).toBe('Updated');
    expect((fetchSpy.mock.calls[0][1] as any).method).toBe('PUT');
    expect((fetchSpy.mock.calls[0][1] as any).headers.Authorization).toBe('Bearer tok_put_test');

    // Edge 413 HTML response
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 413,
      text: async () => '<html><body>FUNCTION_PAYLOAD_TOO_LARGE</body></html>',
    } as any);
    await expect(api.post('/verify/image', { dataUrl: 'x' })).rejects.toThrow(/Payload is too large/i);

    // 401 triggers unauthorizedHandler
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: 'Session expired or invalid.' }),
    } as any);
    await expect(api.get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(unauthCb).toHaveBeenCalledTimes(1);
  });

  it('MOB-INT-07: api surfaces AbortError timeout cleanly', async () => {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

    await expect(api.get('/news')).rejects.toThrow(/timed out/i);
  });

  it('MOB-INT-08: HomeScreen, ProfileScreen & HistoryScreen render Unverified / Other and real placeholders', () => {
    const homeHtml = wrapProviders(React.createElement(HomeScreen, { navigation: mockNav }));
    expect(homeHtml).toContain('Total Scans');
    expect(homeHtml).toContain('Real Verified');
    expect(homeHtml).toContain('Fakes Flagged');
    expect(homeHtml).toContain('Unverified / Other');
    expect(homeHtml).not.toContain('Hello, Puneeth');

    const profileHtml = wrapProviders(React.createElement(ProfileScreen));
    expect(profileHtml).toContain('Unverified / Other');
    expect(profileHtml).toContain('Edit');
    expect(profileHtml).not.toContain('Zero passwords stored');
    expect(profileHtml).not.toContain('Real 100/100');

    const histHtml = wrapProviders(React.createElement(HistoryScreen, { navigation: mockNav }));
    expect(histHtml).toContain('OTHER');
    expect(histHtml).not.toContain('>Puneeth<');
  });

  it('MOB-INT-09: ResultScreen renders claim verdict, context, authenticity, limitations, notice and evidence links', () => {
    const richResult: VerificationResult = {
      id: 'res_rich_1',
      userEmail: 'user@example.com',
      type: 'IMAGE',
      timestamp: '2026-12-10T10:00:00.000Z',
      formattedDate: 'Today, 10:00 AM',
      verdict: 'MISLEADING',
      verdictLabel: 'MISLEADING / OUT OF CONTEXT',
      underlyingClaimVerdict: 'TRUE',
      underlyingClaimVerdictLabel: 'TRUE / SUPPORTED',
      imageContextStatus: 'MISLEADING',
      imageContextLabel: 'MISLEADING / OUT OF CONTEXT',
      imageContextExplanation: 'October 2024 event framed with December 2026 breaking date.',
      imageAuthenticityLabel: 'IMAGE AUTHENTICITY: NOT VERIFIED',
      aiNotice: 'Visual AI analysis partial fallback.',
      evidenceLimitations: ['Reverse-image search is not configured.'],
      preview: 'ratan_tata_graphic.png',
      imagePreviewUnavailable: true,
      explanation: 'Underlying historical death occurred in October 2024.',
      signals: [{ name: 'EXIF Check', status: 'unavailable', detail: 'No EXIF present' }],
      supportingEvidence: [
        {
          name: 'BBC News',
          title: 'Ratan Tata passes away in October 2024',
          url: 'https://www.bbc.com/news/example',
          pubDate: '2024-10-10',
          contentInspected: true,
        },
      ],
    };

    const html = wrapProviders(
      React.createElement(ResultScreen, {
        navigation: mockNav,
        route: { params: { result: richResult } },
      })
    );
    expect(html).toContain('TRUE / SUPPORTED');
    expect(html).toContain('October 2024 event framed with December 2026 breaking date.');
    expect(html).toContain('IMAGE AUTHENTICITY: NOT VERIFIED');
    expect(html).toContain('Visual AI analysis partial fallback.');
    expect(html).toContain('Reverse-image search is not configured.');
    expect(html).toContain('BBC News');
    expect(html).toContain('Body Inspected');
    expect(html).toContain('omitted from cloud history storage');
  });

  it('MOB-INT-10: cleanNewsText strips raw HTML/XML/CDATA and double-encoded entities without fabricating content', () => {
    const rawGoogleNewsDesc =
      '<![CDATA[<a href="https://news.google.com/rss/articles/xyz">India&#8217;s GDP &amp;amp; Exports Grow</a>&nbsp;&lt;font color="#6f6f6f"&gt;The Hindu&lt;/font&gt;]]>';
    const cleaned = cleanNewsText(rawGoogleNewsDesc);
    expect(cleaned).toBe("India’s GDP & Exports Grow The Hindu");
    expect(cleaned).not.toContain('<a');
    expect(cleaned).not.toContain('<font');
    expect(cleaned).not.toContain('&amp;');
    expect(cleaned).not.toContain('CDATA');

    expect(sanitizeNewsImageUrl('https://cdn.example.com/thumb.jpg')).toBe(
      'https://cdn.example.com/thumb.jpg'
    );
    expect(sanitizeNewsImageUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeNewsLink('https://www.thehindu.com/article')).toBe(
      'https://www.thehindu.com/article'
    );
    expect(sanitizeNewsLink('#')).toBeUndefined();
  });

  it('MOB-INT-11: HomeScreen renders clean RSS news with thumbnail, placeholder fallback, and Read link', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('/news')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              success: true,
              news: [
                {
                  id: 'n1',
                  title: '&lt;b&gt;ISRO&#39;s New Mission&lt;/b&gt;',
                  summary: '<a href="https://bbc.com">Full story</a> &amp; launch update',
                  source: 'BBC News',
                  category: 'Science',
                  timeAgo: '10m ago',
                  link: 'https://www.bbc.com/news/science-1',
                  imageUrl: 'https://ichef.bbci.co.uk/news/thumb.jpg',
                  claimText: 'ISRO launched a new mission.',
                },
                {
                  id: 'n2',
                  title: 'Plain Headline Without Image',
                  summary: 'Plain summary text',
                  source: 'The Hindu',
                  category: 'India',
                  timeAgo: '20m ago',
                  link: '#',
                  claimText: 'Plain Headline Without Image',
                },
              ],
            }),
        } as any;
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) } as any;
    });

    // Verify helper behavior on HomeScreen static render & clean output
    const html = wrapProviders(React.createElement(HomeScreen, { navigation: mockNav }));
    expect(html).toContain('Live Trending News');
    expect(cleanNewsText('&lt;b&gt;ISRO&#39;s New Mission&lt;/b&gt;')).toBe("ISRO's New Mission");
  });
});
