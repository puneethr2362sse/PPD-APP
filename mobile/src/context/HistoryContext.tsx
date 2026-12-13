import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserStats, VerificationResult } from '../types';
import { api } from '../services/api';
import { useAuth } from './AuthContext';

interface HistoryContextType {
  history: VerificationResult[];
  stats: UserStats;
  isRefreshing: boolean;
  addScan: (record: VerificationResult) => void;
  removeScan: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
  refreshHistory: () => Promise<void>;
}

const EMPTY_STATS: UserStats = {
  totalScans: 0,
  realCount: 0,
  fakeCount: 0,
  unverifiedCount: 0,
  trustRating: 0,
};

function computeStatsFromScans(scans: VerificationResult[]): UserStats {
  const userScans = scans.filter(
    (s: any) =>
      !s?.isSample &&
      !s?.isDemo &&
      !String(s?.id || '').startsWith('scan_puneeth_') &&
      !String(s?.id || '').startsWith('sample_')
  );

  const totalScans = userScans.length;
  const realCount = userScans.filter(
    (s) => s.verdict === 'REAL' || s.verdict === 'TRUE'
  ).length;
  const fakeCount = userScans.filter(
    (s) => s.verdict === 'FAKE' || s.verdict === 'FALSE'
  ).length;
  const unverifiedCount = userScans.filter(
    (s) => s.verdict === 'UNVERIFIED' || (s.verdict as string) === 'NOT ENOUGH EVIDENCE'
  ).length;

  const scoredScans = userScans.filter(
    (s) => typeof s.confidence === 'number' && !isNaN(s.confidence)
  );
  const trustRating =
    scoredScans.length > 0
      ? Math.round(
          scoredScans.reduce((sum, s) => sum + (s.confidence as number), 0) /
            scoredScans.length
        )
      : 0;

  return {
    totalScans,
    realCount,
    fakeCount,
    unverifiedCount,
    trustRating,
  };
}

const HistoryContext = createContext<HistoryContextType | undefined>(undefined);

export const HistoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const [history, setHistory] = useState<VerificationResult[]>([]);
  const [stats, setStats] = useState<UserStats>(EMPTY_STATS);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const userEmail = currentUser?.email?.trim().toLowerCase() || '';

  const refreshHistory = useCallback(async () => {
    if (!userEmail) {
      setHistory([]);
      setStats(EMPTY_STATS);
      return;
    }

    setIsRefreshing(true);
    try {
      const [histRes, statsRes] = await Promise.all([
        api.get('/history'),
        api.get('/history/stats'),
      ]);

      if (histRes.success && Array.isArray(histRes.history)) {
        setHistory(histRes.history);
        await AsyncStorage.setItem(`verifyai_hist_${userEmail}`, JSON.stringify(histRes.history)).catch(
          () => {}
        );
        if (!(statsRes.success && statsRes.stats)) {
          setStats(computeStatsFromScans(histRes.history));
        }
      }

      if (statsRes.success && statsRes.stats) {
        setStats({
          totalScans: Number(statsRes.stats.totalScans) || 0,
          realCount: Number(statsRes.stats.realCount) || 0,
          fakeCount: Number(statsRes.stats.fakeCount) || 0,
          unverifiedCount: Number(statsRes.stats.unverifiedCount) || 0,
          trustRating: Number(statsRes.stats.trustRating) || 0,
        });
      }
    } catch {
      // Offline fallback to cached scan records only
      try {
        const local = await AsyncStorage.getItem(`verifyai_hist_${userEmail}`);
        if (local) {
          const parsed = JSON.parse(local) as VerificationResult[];
          if (Array.isArray(parsed)) {
            setHistory(parsed);
            setStats(computeStatsFromScans(parsed));
          }
        }
      } catch {
        // ignore parse errors
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [userEmail]);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const addScan = (record: VerificationResult) => {
    setHistory((prev) => {
      const deduped = [record, ...prev.filter((item) => item.id !== record.id)];
      setStats(computeStatsFromScans(deduped));
      if (userEmail) {
        void AsyncStorage.setItem(`verifyai_hist_${userEmail}`, JSON.stringify(deduped)).catch(
          () => {}
        );
      }
      return deduped;
    });
  };

  const removeScan = async (id: string) => {
    if (!id) return;
    await api.delete(`/history/${encodeURIComponent(id)}`);
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      setStats(computeStatsFromScans(updated));
      if (userEmail) {
        void AsyncStorage.setItem(`verifyai_hist_${userEmail}`, JSON.stringify(updated)).catch(
          () => {}
        );
      }
      return updated;
    });
    void refreshHistory();
  };

  const clearAll = async () => {
    await api.delete('/history');
    setHistory([]);
    setStats(EMPTY_STATS);
    if (userEmail) {
      await AsyncStorage.removeItem(`verifyai_hist_${userEmail}`).catch(() => {});
    }
  };

  return (
    <HistoryContext.Provider
      value={{
        history,
        stats,
        isRefreshing,
        addScan,
        removeScan,
        clearAll,
        refreshHistory,
      }}
    >
      {children}
    </HistoryContext.Provider>
  );
};

export const useHistory = (): HistoryContextType => {
  const context = useContext(HistoryContext);
  if (!context) {
    throw new Error('useHistory must be used within a HistoryProvider');
  }
  return context;
};
