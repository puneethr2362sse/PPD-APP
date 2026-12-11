import { User, OTPState } from '../types';
import { apiClient, STORAGE_TOKEN_KEY } from './apiClient';
import {
  signInWithGooglePopup,
  signInWithFirebaseEmail,
  registerWithFirebaseEmail,
  signOutFirebase,
} from './firebaseAuth';

const STORAGE_SESSION_KEY = 'verifyai_active_session_v1';
const STORAGE_PENDING_OTP_KEY = 'verifyai_pending_otp_v1';

function saveSession(user: User, token?: string): void {
  localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(user));
  if (token) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
  }
  localStorage.removeItem(STORAGE_PENDING_OTP_KEY);
}

export const authService = {
  getCurrentUser(): User | null {
    const session = localStorage.getItem(STORAGE_SESSION_KEY);
    if (!session) return null;
    try {
      return JSON.parse(session);
    } catch {
      localStorage.removeItem(STORAGE_SESSION_KEY);
      return null;
    }
  },

  getAuthToken(): string | null {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
  },

  // 1. Login with Email + Password (Real Firebase Authentication + Backend Session Token)
  async loginWithPassword(
    email: string,
    password: string
  ): Promise<{ success: boolean; user?: User; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    const fbRes = await signInWithFirebaseEmail(cleanEmail, password);

    try {
      const res = await apiClient.post('/auth/login', {
        email: cleanEmail,
        password,
        firebaseIdToken: fbRes.user?.idToken,
      });

      if (res.success && res.user) {
        const fullUser: User = {
          ...res.user,
          id: fbRes.user?.id || res.user.id,
          userId: res.user.userId || res.user.id,
        };
        saveSession(fullUser, res.token);
        return { success: true, user: fullUser };
      }
      return { success: false, error: res.error || fbRes.error || 'Login failed.' };
    } catch (err: any) {
      return { success: false, error: fbRes.error || err.message || 'Incorrect email or password.' };
    }
  },

  // 2. Sign in with Google (Firebase Authentication + Backend Session Token)
  async loginWithGoogle(): Promise<{ success: boolean; user?: User; error?: string; cancelled?: boolean }> {
    try {
      const googleResult = await signInWithGooglePopup();

      if (googleResult.cancelled) {
        return { success: false, cancelled: true, error: 'Google sign-in was cancelled.' };
      }

      if (!googleResult.success || !googleResult.email || !googleResult.idToken) {
        return { success: false, error: googleResult.error || 'Google authentication was not completed.' };
      }

      const res = await apiClient.post('/auth/google', {
        idToken: googleResult.idToken,
      });

      if (res.success && res.user) {
        saveSession(res.user, res.token);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Google authentication failed.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Google authentication error.' };
    }
  },

  // 3. Initiate Registration (Collects Name, User ID, Email, Password, Phone & triggers 4-digit OTP)
  async initiateRegistration(
    name: string,
    userId: string,
    email: string,
    password: string,
    phone?: string
  ): Promise<{ success: boolean; error?: string; otpState?: OTPState }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanUserId = userId.trim();

    if (!cleanName) {
      return { success: false, error: 'Full name is required.' };
    }

    if (!cleanUserId) {
      return { success: false, error: 'User ID is required. Please choose a User ID.' };
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    try {
      const res = await apiClient.post('/auth/register', {
        name: cleanName,
        userId: cleanUserId,
        email: cleanEmail,
        password,
        phone: phone?.trim() || undefined,
      });

      if (res.success && res.otpState) {
        // Keep password in-memory only via sessionStorage for Firebase creation during OTP confirm, never in localStorage
        try {
          sessionStorage.setItem('verifyai_reg_pw_tmp', password);
        } catch {}
        localStorage.setItem(STORAGE_PENDING_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Registration failed.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Registration failed.' };
    }
  },

  getPendingOTP(): OTPState | null {
    const stored = localStorage.getItem(STORAGE_PENDING_OTP_KEY);
    if (!stored) return null;
    try {
      const otp: OTPState = JSON.parse(stored);
      if (Date.now() > otp.expiresAt) {
        localStorage.removeItem(STORAGE_PENDING_OTP_KEY);
        return null;
      }
      return otp;
    } catch {
      return null;
    }
  },

  async resendOTP(): Promise<{ success: boolean; error?: string; otpState?: OTPState }> {
    const pending = this.getPendingOTP();
    if (!pending) {
      return { success: false, error: 'No active verification session. Please restart.' };
    }

    try {
      const res = await apiClient.post('/auth/resend-otp', { email: pending.email });
      if (res.success && res.otpState) {
        localStorage.setItem(STORAGE_PENDING_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Failed to resend OTP.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  async verifyOTP(enteredCode: string): Promise<{ success: boolean; user?: User; error?: string }> {
    const pending = this.getPendingOTP();
    if (!pending) {
      return { success: false, error: 'OTP has expired or is invalid. Please request a new code.' };
    }

    let fbIdToken: string | undefined;
    let fbUid: string | undefined;
    let regPassword: string | null = null;
    try {
      regPassword = sessionStorage.getItem('verifyai_reg_pw_tmp');
    } catch {}

    if (regPassword) {
      try {
        const fbRes = await registerWithFirebaseEmail(
          pending.tempName || 'User',
          pending.email,
          regPassword,
          pending.tempPhone,
          pending.tempUserId
        );
        if (fbRes.success && fbRes.user) {
          fbUid = fbRes.user.id;
          fbIdToken = fbRes.user.idToken;
        }
      } catch (e) {
        console.warn('Firebase user creation note:', e);
      }
    }

    try {
      const res = await apiClient.post('/auth/verify-otp', {
        email: pending.email,
        code: enteredCode.trim(),
        firebaseIdToken: fbIdToken,
        userId: pending.tempUserId,
      });

      try {
        sessionStorage.removeItem('verifyai_reg_pw_tmp');
      } catch {}

      if (res.success && res.user) {
        const fullUser: User = {
          ...res.user,
          id: fbUid || res.user.id,
          userId: pending.tempUserId || res.user.userId || pending.email.split('@')[0],
        };
        saveSession(fullUser, res.token);
        return { success: true, user: fullUser };
      }
      return { success: false, error: res.error || 'Incorrect OTP entered.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Incorrect OTP entered.' };
    }
  },

  async updateProfile(updates: {
    name?: string;
    userId?: string;
    phone?: string;
    photoUrl?: string;
  }): Promise<{ success: boolean; user?: User; error?: string }> {
    const current = this.getCurrentUser();
    if (!current) {
      return { success: false, error: 'No active session to update.' };
    }

    if (updates.name !== undefined && !updates.name.trim()) {
      return { success: false, error: 'Display Name cannot be empty.' };
    }

    if (updates.userId !== undefined && !updates.userId.trim()) {
      return { success: false, error: 'User ID (handle) cannot be empty.' };
    }

    try {
      const res = await apiClient.put('/auth/profile', {
        name: updates.name?.trim(),
        userId: updates.userId?.trim(),
        phone: updates.phone !== undefined ? updates.phone.trim() : undefined,
        photoUrl: updates.photoUrl !== undefined ? updates.photoUrl.trim() : undefined,
      });

      if (res.success && res.user) {
        const merged: User = {
          ...current,
          ...res.user,
          name: res.user.name || updates.name?.trim() || current.name,
          userId: res.user.userId || updates.userId?.trim() || current.userId,
          phone: res.user.phone !== undefined ? res.user.phone : updates.phone,
          photoUrl: res.user.photoUrl !== undefined ? res.user.photoUrl : updates.photoUrl,
        };
        localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(merged));
        return { success: true, user: merged };
      }
      return { success: false, error: res.error || 'Failed to update profile.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to update profile.' };
    }
  },

  logout(): void {
    signOutFirebase();
    localStorage.removeItem(STORAGE_SESSION_KEY);
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_PENDING_OTP_KEY);
    try {
      sessionStorage.removeItem('verifyai_reg_pw_tmp');
    } catch {}
  },
};
