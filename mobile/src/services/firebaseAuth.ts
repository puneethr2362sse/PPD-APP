import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp, getApps, getApp } from 'firebase/app';
import * as FirebaseAuthModule from 'firebase/auth';
import {
  getAuth,
  initializeAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile as fbUpdateProfile,
  signOut as fbSignOut,
  Auth,
} from 'firebase/auth';
import {
  GoogleSignin,
  statusCodes,
  isSuccessResponse,
  isCancelledResponse,
  isErrorWithCode,
} from '@react-native-google-signin/google-signin';

// Public Firebase Web/Client config for project verifyai-c85c7 (overrideable via EXPO_PUBLIC_FIREBASE_*)
export const firebaseConfig = {
  apiKey:
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY?.trim() ||
    'AIzaSyBEwP1Y_7Dg7l4MfjQxpWpodGXI8Ak6Ho0',
  authDomain:
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || 'verifyai-c85c7.firebaseapp.com',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() || 'verifyai-c85c7',
  storageBucket:
    process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || 'verifyai-c85c7.firebasestorage.app',
  messagingSenderId:
    process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || '758840428332',
  appId:
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID?.trim() ||
    '1:758840428332:web:c6e027c615d0fe5d4fce89',
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

function createMobileAuth(): Auth {
  try {
    const getRNP = (FirebaseAuthModule as any).getReactNativePersistence;
    if (typeof getRNP === 'function') {
      return initializeAuth(app, { persistence: getRNP(AsyncStorage) });
    }
  } catch {
    // Already initialized on hot reload; fall through to getAuth(app)
  }
  return getAuth(app);
}

export const mobileAuth: Auth = createMobileAuth();

let googleConfiguredForClientId: string | null = null;

export function getGoogleWebClientId(): string {
  return (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim();
}

export function isNativeGoogleSignInConfigured(): boolean {
  return Boolean(getGoogleWebClientId());
}

function ensureGoogleConfigured(): { ok: boolean; error?: string } {
  const webClientId = getGoogleWebClientId();
  if (!webClientId) {
    return {
      ok: false,
      error:
        'Google Sign-In is not configured in this build (missing EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID). Please sign in with Email/Password or OTP.',
    };
  }
  if (googleConfiguredForClientId !== webClientId) {
    GoogleSignin.configure({
      webClientId,
      offlineAccess: false,
    });
    googleConfiguredForClientId = webClientId;
  }
  return { ok: true };
}

export interface MobileGoogleFirebaseResult {
  success: boolean;
  cancelled?: boolean;
  idToken?: string;
  uid?: string;
  email?: string;
  name?: string;
  photoUrl?: string;
  error?: string;
}

/**
 * Native Android Google Sign-In -> exchanges genuine Google ID token through Firebase Auth
 * (`GoogleAuthProvider.credential` + `signInWithCredential`) and returns a genuine Firebase ID token.
 */
export async function signInWithGoogleFirebase(): Promise<MobileGoogleFirebaseResult> {
  const configCheck = ensureGoogleConfigured();
  if (!configCheck.ok) {
    return { success: false, error: configCheck.error };
  }

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();

    if (isCancelledResponse(response)) {
      return { success: false, cancelled: true, error: 'Google sign-in was cancelled.' };
    }

    if (!isSuccessResponse(response)) {
      return { success: false, error: 'Google sign-in did not complete.' };
    }

    let googleIdToken = response.data.idToken;
    if (!googleIdToken) {
      try {
        const tokens = await GoogleSignin.getTokens();
        googleIdToken = tokens.idToken;
      } catch {
        // handled below
      }
    }

    if (!googleIdToken) {
      return {
        success: false,
        error:
          'Google Sign-In did not return an ID token. Verify EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and Android SHA-1 in Firebase Console.',
      };
    }

    const credential = GoogleAuthProvider.credential(googleIdToken);
    const firebaseCred = await signInWithCredential(mobileAuth, credential);
    const firebaseIdToken = await firebaseCred.user.getIdToken(true);

    if (!firebaseIdToken) {
      return { success: false, error: 'Failed to obtain Firebase authentication token.' };
    }

    return {
      success: true,
      idToken: firebaseIdToken,
      uid: firebaseCred.user.uid,
      email: firebaseCred.user.email || response.data.user.email || undefined,
      name: firebaseCred.user.displayName || response.data.user.name || undefined,
      photoUrl: firebaseCred.user.photoURL || response.data.user.photo || undefined,
    };
  } catch (err: any) {
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        return { success: false, cancelled: true, error: 'Google sign-in was cancelled.' };
      }
      if (err.code === statusCodes.IN_PROGRESS) {
        return { success: false, error: 'Google sign-in is already in progress.' };
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return {
          success: false,
          error: 'Google Play Services is unavailable or outdated on this device.',
        };
      }
      if (String(err.code) === '10' || /DEVELOPER_ERROR/i.test(String(err.message || ''))) {
        return {
          success: false,
          error:
            'Google Sign-In configuration error (DEVELOPER_ERROR). Confirm package com.verifyai.app, SHA-1 fingerprint, and Web OAuth Client ID.',
        };
      }
    }

    if (err?.code === 'auth/network-request-failed' || /network/i.test(err?.message || '')) {
      return { success: false, error: 'Network error during Google authentication. Check your internet connection.' };
    }

    if (err?.code === 'auth/invalid-credential') {
      return { success: false, error: 'Invalid Google credential returned for Firebase authentication.' };
    }

    return {
      success: false,
      error: err?.message || 'Google authentication failed.',
    };
  }
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string
): Promise<{ success: boolean; uid?: string; idToken?: string; error?: string }> {
  try {
    const cred = await signInWithEmailAndPassword(mobileAuth, email.trim().toLowerCase(), password);
    const idToken = await cred.user.getIdToken();
    return { success: true, uid: cred.user.uid, idToken };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Firebase sign-in failed.' };
  }
}

export async function registerWithFirebaseEmail(
  name: string,
  email: string,
  password: string
): Promise<{ success: boolean; uid?: string; idToken?: string; error?: string }> {
  try {
    const cred = await createUserWithEmailAndPassword(mobileAuth, email.trim().toLowerCase(), password);
    if (name.trim()) {
      await fbUpdateProfile(cred.user, { displayName: name.trim() }).catch(() => {});
    }
    const idToken = await cred.user.getIdToken();
    return { success: true, uid: cred.user.uid, idToken };
  } catch (err: any) {
    if (err?.code === 'auth/email-already-in-use') {
      return signInWithFirebaseEmail(email, password);
    }
    return { success: false, error: err?.message || 'Firebase user creation note.' };
  }
}

export async function signOutFirebaseMobile(): Promise<void> {
  try {
    if (getGoogleWebClientId()) {
      await GoogleSignin.signOut().catch(() => {});
    }
  } catch {
    // ignore if native module isn't configured in unit/Expo Go runtime
  }
  try {
    await fbSignOut(mobileAuth);
  } catch {
    // ignore
  }
}
