import AsyncStorage from '@react-native-async-storage/async-storage';

// Deployed Production Backend (overridable via EXPO_PUBLIC_API_BASE_URL)
const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || 'https://app-eight-woad-32.vercel.app/api').replace(/\/$/, '');
export const MOBILE_TOKEN_KEY = 'verifyai_mobile_auth_token_v1';

export async function setMobileAuthToken(token?: string): Promise<void> {
  try {
    if (token) {
      await AsyncStorage.setItem(MOBILE_TOKEN_KEY, token);
    }
  } catch {
    // ignore storage errors
  }
}

export async function clearMobileAuthToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(MOBILE_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const token = await AsyncStorage.getItem(MOBILE_TOKEN_KEY);
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {
    // ignore
  }
  return {};
}

export const api = {
  async get<T = any>(endpoint: string, params?: Record<string, string>): Promise<T> {
    let url = `${API_BASE_URL}${endpoint}`;
    if (params) {
      const search = new URLSearchParams(params).toString();
      url += `?${search}`;
    }

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          ...authHeaders,
        },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    } catch (err: any) {
      console.warn(`[Mobile API] Error GET ${endpoint}:`, err.message);
      throw err;
    }
  },

  async post<T = any>(endpoint: string, body: any): Promise<T> {
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    } catch (err: any) {
      console.warn(`[Mobile API] Error POST ${endpoint}:`, err.message);
      throw err;
    }
  },

  async delete<T = any>(endpoint: string, params?: Record<string, string>): Promise<T> {
    let url = `${API_BASE_URL}${endpoint}`;
    if (params) {
      const search = new URLSearchParams(params).toString();
      url += `?${search}`;
    }

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(url, {
        method: 'DELETE',
        headers: {
          ...authHeaders,
        },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    } catch (err: any) {
      console.warn(`[Mobile API] Error DELETE ${endpoint}:`, err.message);
      throw err;
    }
  }
};
