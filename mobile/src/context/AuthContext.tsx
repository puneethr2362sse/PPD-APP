import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { User, OTPState } from '../types';
import { api, clearMobileAuthToken, setMobileAuthToken } from '../services/api';

const STORAGE_SESSION_KEY = 'verifyai_mobile_session';
const STORAGE_OTP_KEY = 'verifyai_mobile_otp';

interface AuthContextType {
  currentUser: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  pendingOTP: OTPState | null;
  loginWithPassword: (email: string, password: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  loginWithGoogle: (email?: string, name?: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  startRegister: (name: string, email: string, password: string, phone?: string) => Promise<{ success: boolean; error?: string; otpState?: OTPState }>;
  verifyOTP: (code: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  resendOTP: () => Promise<{ success: boolean; error?: string; otpState?: OTPState }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [pendingOTP, setPendingOTP] = useState<OTPState | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Restore native session on mount
  useEffect(() => {
    async function loadSession() {
      try {
        const storedUser = await AsyncStorage.getItem(STORAGE_SESSION_KEY);
        const storedOtp = await AsyncStorage.getItem(STORAGE_OTP_KEY);
        if (storedUser) {
          setCurrentUser(JSON.parse(storedUser));
        }
        if (storedOtp) {
          setPendingOTP(JSON.parse(storedOtp));
        }
      } catch (err) {
        console.warn('Error loading mobile session:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadSession();
  }, []);

  // Direct login with email + password
  const loginWithPassword = async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    try {
      const res = await api.post('/auth/login', { email: cleanEmail, password });
      if (res.success && res.user) {
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Login failed.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Incorrect email or password.' };
    }
  };

  // Direct login with Google
  const loginWithGoogle = async (email?: string, name?: string) => {
    const cleanEmail = email?.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Please enter your Google account email to sign in.' };
    }

    try {
      const res = await api.post('/auth/google', {
        email: cleanEmail,
        name: name?.trim() || cleanEmail.split('@')[0],
      });
      if (res.success && res.user) {
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Google login failed.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Google authentication failed.' };
    }
  };

  // Initial registration (generates 4-digit OTP)
  const startRegister = async (name: string, email: string, password: string, phone?: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    if (!cleanName) {
      return { success: false, error: 'Full name is required.' };
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password || password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    const cleanUserId = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || ('user_' + Math.random().toString(36).substring(2, 6));

    try {
      const res = await api.post('/auth/register', {
        name: cleanName,
        userId: cleanUserId,
        email: cleanEmail,
        password,
        phone: phone?.trim() || undefined,
      });

      if (res.success && res.otpState) {
        setPendingOTP(res.otpState);
        await AsyncStorage.setItem(STORAGE_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error || 'Registration failed.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Registration failed. Please check connection.' };
    }
  };

  const verifyOTP = async (code: string) => {
    if (!pendingOTP) {
      return { success: false, error: 'OTP session expired. Please restart.' };
    }

    try {
      const res = await api.post('/auth/verify-otp', {
        email: pendingOTP.email,
        code: code.trim(),
      });

      if (res.success && res.user) {
        setCurrentUser(res.user);
        setPendingOTP(null);
        await setMobileAuthToken(res.token);
        await AsyncStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(res.user));
        await AsyncStorage.removeItem(STORAGE_OTP_KEY);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error || 'Incorrect OTP entered.' };
    } catch (err: any) {
      return { success: false, error: err.message || 'Incorrect OTP entered.' };
    }
  };

  const resendOTP = async () => {
    if (!pendingOTP) {
      return { success: false, error: 'No active session.' };
    }
    try {
      const res = await api.post('/auth/resend-otp', { email: pendingOTP.email });
      if (res.success && res.otpState) {
        setPendingOTP(res.otpState);
        await AsyncStorage.setItem(STORAGE_OTP_KEY, JSON.stringify(res.otpState));
        return { success: true, otpState: res.otpState };
      }
      return { success: false, error: res.error };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const logout = async () => {
    setCurrentUser(null);
    setPendingOTP(null);
    await clearMobileAuthToken();
    await AsyncStorage.removeItem(STORAGE_SESSION_KEY);
    await AsyncStorage.removeItem(STORAGE_OTP_KEY);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        isLoading,
        pendingOTP,
        loginWithPassword,
        loginWithGoogle,
        startRegister,
        verifyOTP,
        resendOTP,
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
