import AsyncStorage from '@react-native-async-storage/async-storage';

// Deployed Production Backend (overridable via EXPO_PUBLIC_API_BASE_URL)
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://app-eight-woad-32.vercel.app/api'
).replace(/\/$/, '');

export const MOBILE_TOKEN_KEY = 'verifyai_mobile_auth_token_v1';

const DEFAULT_TIMEOUT_MS = 25_000;
const VERIFY_TIMEOUT_MS = 58_000;

export class ApiError extends Error {
  public readonly status: number;
  public readonly isNetworkError: boolean;

  constructor(message: string, status = 0, isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function getMobileAuthToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(MOBILE_TOKEN_KEY);
  } catch {
    return null;
  }
}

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
  const token = await getMobileAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseErrorResponse(res: Response): Promise<string> {
  const fallback =
    res.status === 413
      ? 'Payload is too large for the server. Please pick a smaller image.'
      : res.status === 504
        ? 'Verification timed out on the server. Please try again.'
        : `Request failed (HTTP ${res.status}).`;

  try {
    if (typeof res.text === 'function') {
      const rawText = await res.text();
      if (!rawText) return fallback;
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
          return parsed.error.trim();
        }
        if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
          return parsed.message.trim();
        }
      } catch {
        if (
          rawText.length < 220 &&
          !rawText.includes('<!DOCTYPE') &&
          !rawText.includes('<html')
        ) {
          return rawText.trim();
        }
      }
    } else if (typeof res.json === 'function') {
      const parsed = await res.json();
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    }
  } catch {
    // ignore body read errors
  }
  return fallback;
}

function getTimeoutForEndpoint(endpoint: string): number {
  return endpoint.startsWith('/verify') ? VERIFY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

async function request<T = any>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  endpoint: string,
  options: {
    params?: Record<string, string>;
    body?: any;
    skipUnauthorizedNotify?: boolean;
  } = {}
): Promise<T> {
  let url = `${API_BASE_URL}${endpoint}`;
  if (options.params) {
    const search = new URLSearchParams(options.params).toString();
    if (search) url += `?${search}`;
  }

  const controller = new AbortController();
  const timeoutMs = getTimeoutForEndpoint(endpoint);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const authHeaders = await getAuthHeaders();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...authHeaders,
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    if (!res.ok) {
      const msg = await parseErrorResponse(res);
      if (res.status === 401 && !options.skipUnauthorizedNotify && authHeaders.Authorization) {
        unauthorizedHandler?.();
      }
      throw new ApiError(msg, res.status, false);
    }

    if (typeof res.text === 'function') {
      const rawText = await res.text();
      if (!rawText) return {} as T;
      try {
        return JSON.parse(rawText) as T;
      } catch {
        throw new ApiError('Server returned an unexpected non-JSON response.', res.status, false);
      }
    }
    if (typeof res.json === 'function') {
      return (await res.json()) as T;
    }
    return {} as T;
  } catch (err: any) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check your connection and try again.', 0, true);
    }
    throw new ApiError(
      err?.message || 'Unable to reach VerifyAI server. Check your internet connection.',
      0,
      true
    );
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get<T = any>(endpoint: string, params?: Record<string, string>): Promise<T> {
    return request<T>('GET', endpoint, { params });
  },

  post<T = any>(
    endpoint: string,
    body: any,
    options?: { skipUnauthorizedNotify?: boolean }
  ): Promise<T> {
    return request<T>('POST', endpoint, {
      body,
      skipUnauthorizedNotify: options?.skipUnauthorizedNotify,
    });
  },

  put<T = any>(endpoint: string, body: any): Promise<T> {
    return request<T>('PUT', endpoint, { body });
  },

  delete<T = any>(endpoint: string, params?: Record<string, string>): Promise<T> {
    return request<T>('DELETE', endpoint, { params });
  },
};
