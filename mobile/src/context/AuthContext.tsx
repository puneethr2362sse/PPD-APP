import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { User, OTPState } from '../types';
import {
  api,
  ApiError,
  clearMobileAuthToken,
  getMobileAuthToken,
  setMobileAuthToken,
  setUnauthorizedHandler,
} from '../services/api';
import {
  registerWithFirebaseEmail,
  signInWithFirebaseEmail,
  signInWithGoogleFirebase,
  signOutFirebaseMobile,
} from '../services/firebaseAuth';

const STORAGE_SESSION_KEY = 'verifyai_mobile_session';
const STORAGE_OTP_KEY = 'verifyai_mobile_otp';

interface AuthContextType {
  currentUser: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  pendingOTP: OTPState | null;
  loginWithPassword: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; user?: User; error?: string; passwordResetRequired?: boolean }>;
  loginWithGoogle: () => Promise<{
    success: boolean;
    cancelled?: boolean;
    user?: User;
    error?: string;
  }>;
  loginWithOtp: (
    email: string
  ) => Promise<{ success: boolean; error?: string; otpState?: OTPState }>;
  startRegister: (
    name: string,
    userId: string,
    email: string,
    password: string,
    phone?: string
  ) => Promise<{ success: boolean; error?: string; otpState?: OTPState }>;
  verifyOTP: (code: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  resendOTP: () => Promise<{ success: boolean; error?: string; otpState?: OTPState }>;
  updateProfile: (updates: {
    name?: string;
    userId?: string;
    phone?: string;
    photoUrl?: string;
  }) => Promise<{ success: boolean; user?: User; error?: string }>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [pendingOTP, setPendingOTP] = useState<OTPState | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const regPasswordRef = useRef<string | null>(null);

  const clearLocalSession = useCallback(async () => {
    setCurrentUser(null);
    await clearMobileAuthToken();
    await AsyncStorage.removeItem(STORAGE_SESSION_KEY).catch(() => {});
  }, []);

  const logout = useCallback(async () => {
    regPasswordRef.current = null;
    setCurrentUser(null);
    setPendingOTP(null);
    await signOutFirebaseMobile();
    await clearMobileAuthToken();
    await AsyncStorage.removeItem(STORAGE_SESSION_KEY).catch(() => {});
    await AsyncStorage.removeItem(STORAGE_OTP_KEY).catch(() => {});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clearLocalSession();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearLocalSession]);

  // Restore & validate native session on mount
  useEffect(() => {
    let mounted = true;
    async function loadSession() {
      try {
        const [storedUserRaw, storedOtpRaw, token] = await Promise.all([
          AsyncStorage.getItem(STORAGE_SESSION_KEY),
          AsyncStorage.getItem(STORAGE_OTP_KEY),
          getMobileAuthToken(),
        ]);

        if (storedOtpRaw && mounted) {
          try {
            const parsedOtp = JSON.parse(storedOtpRaw) as OTPState;
            if (parsedOtp?.expiresAt && Date.now() <= parsedOtp.expiresAt) {
              setPendingOTP(parsedOtp);
            } else {
              await AsyncStorage.removeItem(STORAGE_OTP_KEY);
            }
          } catch {
            await AsyncStorage.removeItem(STORAGE_OTP_KEY);
          }
        }

        if (!token) {
          await AsyncStorage.removeItem(STORAGE_SESSION_KEY);
          if (mounted) setCurrentUser(null);
          return;
        }

        let cachedUser: User | null = null;
        if (storedUserRaw) {
          try {
            cachedUser = JSON.parse(storedUserRaw);
          } catch {
            await AsyncStorage.removeItem(STORAGE_SESSION_KEY);
          }
        }

        try {
          const res = await api.get<{ success: boolean; user?: User }>('/auth/me');
          if (mounted && res.success && res.user) {
            setCurrentUser(res.user);
            await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
            return;
          }
        } catch (err: any) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
            await clearLocalSession();
            return;
          }
          // Offline or transient 5xx: retain cached session when JWT token is present locally
          if (mounted && cachedUser) {
            setCurrentUser(cachedUser);
            return;
          }
        }
      } catch (err) {
        console.warn('Error loading mobile session:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    void loadSession();
    return () => {
      mounted = false;
    };
  }, [clearLocalSession]);

  // Direct login with email + password (verifies Firebase Client Auth when present + Backend Session JWT)
  const loginWithPassword = async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    // Attempt Firebase client authentication so firebaseIdToken can sync or verify cleanly
    const fbRes = await signInWithFirebaseEmail(cleanEmail, password).catch(() => ({
      success: false as const,
      idToken: undefined,
    }));

    try {
      const res = await api.post(
        '/auth/login',
        {
          email: cleanEmail,
          password,
          ...(fbRes.success && fbRes.idToken ? { firebaseIdToken: fbRes.idToken } : {}),
        },
        { skipUnauthorizedNotify: true }
      );

      if (res.success && res.user && res.token) {
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Login failed.' };
    } catch (err: any) {
      const passwordResetRequired =
        err instanceof ApiError &&
        err.status === 403 &&
        /password reset/i.test(err.message);
      return {
        success: false,
        error: err?.message || 'Incorrect email or password.',
        passwordResetRequired,
      };
    }
  };

  // Native Google Sign-In -> Firebase ID Token -> Backend /api/auth/google
  const loginWithGoogle = async () => {
    const fbRes = await signInWithGoogleFirebase();
    if (fbRes.cancelled) {
      return { success: false, cancelled: true, error: fbRes.error };
    }
    if (!fbRes.success || !fbRes.idToken) {
      return { success: false, error: fbRes.error || 'Google authentication was not completed.' };
    }

    try {
      const res = await api.post(
        '/auth/google',
        { idToken: fbRes.idToken },
        { skipUnauthorizedNotify: true }
      );
      if (res.success && res.user && res.token) {
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Google authentication failed.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Google authentication failed.' };
    }
  };

  // Passwordless OTP login
  const loginWithOtp = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter your registered email address.' };
    }

    try {
      regPasswordRef.current = null;
      const res = await api.post(
        '/auth/login-otp',
        { email: cleanEmail },
        { skipUnauthorizedNotify: true }
      );
      if (res.success && res.otpState) {
        setPendingOTP(res.otpState);
        await AsyncStorage.setItem(STORAGE_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Failed to send login OTP.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not initiate OTP login.' };
    }
  };

  // Initial registration (collects Name, User ID, Email, Password, Phone & sends 4-digit OTP)
  const startRegister = async (
    name: string,
    userId: string,
    email: string,
    password: string,
    phone?: string
  ) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanUserId = userId.trim();

    if (!cleanName) {
      return { success: false, error: 'Full name is required.' };
    }
    if (!cleanUserId || !/^[a-zA-Z0-9_-]{3,30}$/.test(cleanUserId)) {
      return {
        success: false,
        error: 'User ID must be 3-30 characters (letters, numbers, underscores, or hyphens).',
      };
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    try {
      const res = await api.post(
        '/auth/register',
        {
          name: cleanName,
          userId: cleanUserId,
          email: cleanEmail,
          password,
          phone: phone?.trim() || undefined,
        },
        { skipUnauthorizedNotify: true }
      );

      if (res.success && res.otpState) {
        regPasswordRef.current = password;
        setPendingOTP(res.otpState);
        await AsyncStorage.setItem(STORAGE_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Registration failed.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Registration failed. Please check connection.' };
    }
  };

  const verifyOTP = async (code: string) => {
    if (!pendingOTP) {
      return { success: false, error: 'OTP session expired. Please request a new code.' };
    }
    if (Date.now() > pendingOTP.expiresAt) {
      setPendingOTP(null);
      await AsyncStorage.removeItem(STORAGE_OTP_KEY).catch(() => {});
      return { success: false, error: 'OTP code has expired. Please request a new code.' };
    }

    let firebaseIdToken: string | undefined;
    if (pendingOTP.purpose === 'register' && regPasswordRef.current) {
      const fbRes = await registerWithFirebaseEmail(
        pendingOTP.tempName || 'User',
        pendingOTP.email,
        regPasswordRef.current
      ).catch(() => ({ success: false as const, idToken: undefined }));
      if (fbRes.success && fbRes.idToken) {
        firebaseIdToken = fbRes.idToken;
      }
    }

    try {
      const res = await api.post(
        '/auth/verify-otp',
        {
          email: pendingOTP.email,
          code: code.trim(),
          ...(firebaseIdToken ? { firebaseIdToken } : {}),
          ...(pendingOTP.tempUserId ? { userId: pendingOTP.tempUserId } : {}),
        },
        { skipUnauthorizedNotify: true }
      );

      if (res.success && res.user && res.token) {
        regPasswordRef.current = null;
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Incorrect OTP entered.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Incorrect OTP entered.' };
    }
  };

  const resendOTP = async () => {
    if (!pendingOTP) {
      return { success: false, error: 'No active verification session. Please restart.' };
    }
    try {
      const res = await api.post(
        '/auth/resend-otp',
        { email: pendingOTP.email },
        { skipUnauthorizedNotify: true }
      );
      if (res.success && res.otpState) {
        setPendingOTP(res.otpState);
        await AsyncStorage.setItem(STORAGE_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Failed to resend OTP.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to resend OTP.' };
    }
  };

  const updateProfile = async (updates: {
    name?: string;
    userId?: string;
    phone?: string;
    photoUrl?: string;
  }) => {
    try {
      const res = await api.put<{ success: boolean; user?: User; error?: string }>(
        '/auth/profile',
        updates
      );
      if (res.success && res.user) {
        setCurrentUser(res.user);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Failed to update profile.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update profile.' };
    }
  };

  const refreshProfile = useCallback(async () => {
    try {
      const res = await api.get<{ success: boolean; user?: User }>('/auth/me');
      if (res.success && res.user) {
        setCurrentUser(res.user);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
      }
    } catch {
      // handled gracefully by api unauthorized handler or offline fallback
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        isLoading,
        pendingOTP,
        loginWithPassword,
        loginWithGoogle,
        loginWithOtp,
        startRegister,
        verifyOTP,
        resendOTP,
        updateProfile,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
