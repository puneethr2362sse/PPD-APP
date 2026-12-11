import { VerificationResult } from '../types';
import { apiClient } from './apiClient';
import { getCachedResultForRefresh } from './verificationService';

export const historyService = {
  // Get history for user from Firestore
  async getHistory(userEmail: string): Promise<VerificationResult[]> {
    if (!userEmail) return [];
    try {
      const res = await apiClient.get('/history');
      if (res.success && Array.isArray(res.history)) {
        if (res.history.length > 0) {
          try {
            localStorage.setItem(`verifyai_hist_${userEmail}`, JSON.stringify(res.history));
          } catch {}
          return res.history;
        }
        const local = localStorage.getItem(`verifyai_hist_${userEmail}`);
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
          } catch {}
        }
        return [];
      }
      return [];
    } catch (err) {
      console.warn('Could not fetch history from Firestore, using local cache:', err);
      try {
        const local = localStorage.getItem(`verifyai_hist_${userEmail}`);
        return local ? JSON.parse(local) : [];
      } catch {
        return [];
      }
    }
  },

  // Fetch single scan by ID (supports ResultPage browser refresh)
  async getScanById(id: string, userEmail?: string): Promise<VerificationResult | null> {
    if (!id) return null;
    const sessionCached = getCachedResultForRefresh(id);
    if (sessionCached) return sessionCached;

    try {
      const res = await apiClient.get(`/history/${encodeURIComponent(id)}`);
      if (res.success && res.result) {
        return res.result as VerificationResult;
      }
    } catch {
      // Fallback to localStorage history cache
    }

    if (userEmail) {
      try {
        const local = localStorage.getItem(`verifyai_hist_${userEmail}`);
        if (local) {
          const parsed = JSON.parse(local) as VerificationResult[];
          const found = parsed.find((item) => item.id === id);
          if (found) return found;
        }
      } catch {}
    }

    return null;
  },

  // Delete scan from Firestore
  async deleteRecord(userEmail: string, id: string): Promise<void> {
    if (!userEmail || !id) return;
    try {
      await apiClient.delete(`/history/${encodeURIComponent(id)}`);
    } catch (err) {
      console.warn('Failed to delete scan on server:', err);
    }
  },

  // Clear all scans for user in Firestore
  async clearHistory(userEmail: string): Promise<void> {
    if (!userEmail) return;
    try {
      await apiClient.delete('/history');
    } catch (err) {
      console.warn('Failed to clear history on server:', err);
    }
  },

  // Get user stats
  async getUserStats(userEmail: string): Promise<{
    totalScans: number;
    realCount: number;
    fakeCount: number;
    unverifiedCount: number;
    trustRating: number;
  }> {
    if (!userEmail) {
      return { totalScans: 0, realCount: 0, fakeCount: 0, unverifiedCount: 0, trustRating: 0 };
    }
    try {
      const res = await apiClient.get('/history/stats');
      if (res.success && res.stats) {
        return {
          totalScans: Number(res.stats.totalScans) || 0,
          realCount: Number(res.stats.realCount) || 0,
          fakeCount: Number(res.stats.fakeCount) || 0,
          unverifiedCount: Number(res.stats.unverifiedCount) || 0,
          trustRating: Number(res.stats.trustRating) || 0,
        };
      }
      return { totalScans: 0, realCount: 0, fakeCount: 0, unverifiedCount: 0, trustRating: 0 };
    } catch {
      return { totalScans: 0, realCount: 0, fakeCount: 0, unverifiedCount: 0, trustRating: 0 };
    }
  },
};
