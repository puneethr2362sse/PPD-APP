import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Image,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useHistory } from '../context/HistoryContext';
import { ScoreBadge } from '../components/ScoreBadge';
import { api } from '../services/api';
import { NewsItem } from '../types';
import {
  cleanNewsText,
  sanitizeNewsImageUrl,
  sanitizeNewsLink,
} from '../utils/newsSanitizer';

export const HomeScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { currentUser } = useAuth();
  const { stats, refreshHistory, isRefreshing } = useHistory();
  const [trendingNews, setTrendingNews] = useState<NewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState('');
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});

  const loadNews = useCallback(async () => {
    setNewsLoading(true);
    setNewsError('');
    try {
      const res = await api.get('/news');
      if (res.success && Array.isArray(res.news)) {
        setTrendingNews(res.news);
      } else {
        setNewsError('Could not load live news feed.');
      }
    } catch (err: any) {
      setNewsError(err?.message || 'Unable to load live news.');
    } finally {
      setNewsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNews();
  }, [loadNews]);

  const handleRefresh = useCallback(async () => {
    await Promise.all([refreshHistory(), loadNews()]);
  }, [refreshHistory, loadNews]);

  const unverifiedOrOtherCount = Math.max(
    0,
    stats.totalScans - stats.realCount - stats.fakeCount
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#06b6d4"
            colors={['#06b6d4']}
          />
        }
      >
        {/* Top Header */}
        <View style={styles.topHeader}>
          <View>
            <Text style={styles.greetingSub}>VerifyAI Core • Cloud Firestore</Text>
            <Text style={styles.greetingMain}>
              Hello,{' '}
              <Text style={styles.nameHighlight}>
                {currentUser?.name || 'Investigator'}
              </Text>
            </Text>
          </View>

          <TouchableOpacity
            style={styles.avatarBtn}
            onPress={() => navigation.navigate('ProfileTab')}
          >
            <Text style={styles.avatarText}>
              {(currentUser?.name || 'V').charAt(0).toUpperCase()}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Stats Grid (4 reconciled counters matching web dashboard) */}
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Total Scans</Text>
            <Text style={styles.statValue}>{stats.totalScans}</Text>
          </View>

          <View style={[styles.statCard, styles.statCardReal]}>
            <Text style={[styles.statLabel, { color: '#34d399' }]}>Real Verified</Text>
            <Text style={[styles.statValue, { color: '#10b981' }]}>{stats.realCount}</Text>
          </View>

          <View style={[styles.statCard, styles.statCardFake]}>
            <Text style={[styles.statLabel, { color: '#fb7185' }]}>Fakes Flagged</Text>
            <Text style={[styles.statValue, { color: '#f43f5e' }]}>{stats.fakeCount}</Text>
          </View>

          <View style={[styles.statCard, styles.statCardOther]}>
            <Text style={[styles.statLabel, { color: '#fbbf24' }]}>Unverified / Other</Text>
            <Text style={[styles.statValue, { color: '#f59e0b' }]}>
              {unverifiedOrOtherCount}
            </Text>
          </View>
        </View>

        {/* Workspace Cards */}
        <Text style={styles.sectionTitle}>Verification Workspaces</Text>

        <View style={styles.workspaces}>
          {/* Text Scan Card */}
          <TouchableOpacity
            style={styles.workspaceCard}
            onPress={() => navigation.navigate('TextScan')}
            activeOpacity={0.8}
          >
            <View style={styles.workspaceTop}>
              <View
                style={[styles.workspaceIconBox, { backgroundColor: 'rgba(6, 182, 212, 0.15)' }]}
              >
                <Ionicons name="document-text" size={24} color="#06b6d4" />
              </View>
              <Ionicons name="arrow-forward" size={18} color="#64748b" />
            </View>

            <Text style={styles.workspaceTitle}>Text & News Verification</Text>
            <Text style={styles.workspaceDesc}>
              Paste viral messages, headlines, or claims to check live web evidence and context.
            </Text>

            <View style={styles.workspaceFooter}>
              <Text style={styles.workspaceBadge}>Live Multilingual Fact-Check</Text>
            </View>
          </TouchableOpacity>

          {/* Image Scan Card */}
          <TouchableOpacity
            style={styles.workspaceCard}
            onPress={() => navigation.navigate('ImageScan')}
            activeOpacity={0.8}
          >
            <View style={styles.workspaceTop}>
              <View
                style={[styles.workspaceIconBox, { backgroundColor: 'rgba(99, 102, 241, 0.15)' }]}
              >
                <Ionicons name="image" size={24} color="#818cf8" />
              </View>
              <Ionicons name="arrow-forward" size={18} color="#64748b" />
            </View>

            <Text style={styles.workspaceTitle}>Image &amp; Deepfake Forensics</Text>
            <Text style={styles.workspaceDesc}>
              Upload or capture photos for OCR claim extraction, temporal context checks, and provenance inspection.
            </Text>

            <View style={styles.workspaceFooter}>
              <Text style={[styles.workspaceBadge, { color: '#818cf8' }]}>
                Camera & Photo Gallery
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Trending News Section */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Live Trending News</Text>
          <TouchableOpacity onPress={() => void loadNews()} disabled={newsLoading}>
            <Ionicons name="refresh" size={16} color="#06b6d4" />
          </TouchableOpacity>
        </View>

        {newsLoading && trendingNews.length === 0 ? (
          <View style={styles.newsStateCard}>
            <ActivityIndicator color="#06b6d4" size="small" />
            <Text style={styles.newsStateText}>Fetching live news headlines...</Text>
          </View>
        ) : newsError && trendingNews.length === 0 ? (
          <View style={styles.newsStateCard}>
            <Text style={styles.newsErrorText}>{newsError}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void loadNews()}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.newsList}>
            {trendingNews.map((news) => {
              const cleanTitle = cleanNewsText(news.title);
              const cleanSummary = cleanNewsText(news.summary);
              const cleanSource = cleanNewsText(news.source) || 'News Wire';
              const cleanCategory = cleanNewsText(news.category || 'News').toUpperCase();
              const validImageUrl = !brokenImageIds[news.id]
                ? sanitizeNewsImageUrl(news.imageUrl)
                : undefined;
              const articleLink = sanitizeNewsLink(news.link);

              const handleOpenArticle = async () => {
                if (!articleLink) return;
                try {
                  const supported = await Linking.canOpenURL(articleLink);
                  if (supported) {
                    await Linking.openURL(articleLink);
                  } else {
                    Alert.alert('Unavailable', 'Cannot open article link on this device.');
                  }
                } catch {
                  Alert.alert('Unavailable', 'Failed to open article link.');
                }
              };

              return (
                <View key={news.id} style={styles.newsCard}>
                  <View style={styles.newsHeader}>
                    <Text style={styles.newsCategory}>{cleanCategory}</Text>
                    {news.verifiedVerdict ? (
                      <ScoreBadge score={news.score} verdict={news.verifiedVerdict} size="sm" />
                    ) : (
                      <View style={styles.rssPill}>
                        <Text style={styles.rssPillText}>LIVE RSS</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.newsBodyRow}>
                    {validImageUrl ? (
                      <Image
                        source={{ uri: validImageUrl }}
                        style={styles.newsThumb}
                        resizeMode="cover"
                        onError={() =>
                          setBrokenImageIds((prev) => ({ ...prev, [news.id]: true }))
                        }
                      />
                    ) : (
                      <View style={styles.newsThumbPlaceholder}>
                        <Ionicons name="newspaper-outline" size={22} color="#64748b" />
                      </View>
                    )}

                    <View style={styles.newsTextCol}>
                      <Text style={styles.newsTitle}>{cleanTitle}</Text>
                      {!!cleanSummary && cleanSummary !== cleanTitle && (
                        <Text style={styles.newsSummary} numberOfLines={3}>
                          {cleanSummary}
                        </Text>
                      )}
                    </View>
                  </View>

                  <View style={styles.newsFooter}>
                    <Text style={styles.newsSource} numberOfLines={1}>
                      {cleanSource} • {news.timeAgo}
                    </Text>

                    <View style={styles.newsActions}>
                      {!!articleLink && (
                        <TouchableOpacity
                          style={styles.readArticleBtn}
                          onPress={() => void handleOpenArticle()}
                        >
                          <Text style={styles.readArticleText}>Read</Text>
                          <Ionicons name="open-outline" size={11} color="#94a3b8" />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.verifyClaimBtn}
                        onPress={() =>
                          navigation.navigate('TextScan', {
                            prefilledText: cleanNewsText(news.claimText) || cleanTitle,
                          })
                        }
                      >
                        <Text style={styles.verifyClaimText}>Verify Claim</Text>
                        <Ionicons name="arrow-forward" size={12} color="#06b6d4" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    paddingBottom: 32,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  greetingSub: {
    fontSize: 11,
    color: '#06b6d4',
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  greetingMain: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 2,
  },
  nameHighlight: {
    color: '#38bdf8',
  },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: '#0F1626',
    borderWidth: 1.5,
    borderColor: '#06b6d4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 24,
  },
  statCard: {
    width: '48.5%',
    backgroundColor: '#0F1626',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  statCardReal: {
    borderColor: 'rgba(16, 185, 129, 0.3)',
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  statCardFake: {
    borderColor: 'rgba(244, 63, 94, 0.3)',
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
  },
  statCardOther: {
    borderColor: 'rgba(245, 158, 11, 0.3)',
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94a3b8',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 12,
    marginTop: 4,
  },
  workspaces: {
    gap: 12,
    marginBottom: 24,
  },
  workspaceCard: {
    backgroundColor: '#0F1626',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  workspaceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  workspaceIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspaceTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 6,
  },
  workspaceDesc: {
    fontSize: 12,
    color: '#94a3b8',
    lineHeight: 18,
    marginBottom: 14,
  },
  workspaceFooter: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingTop: 10,
  },
  workspaceBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#06b6d4',
  },
  newsStateCard: {
    backgroundColor: '#0F1626',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    gap: 10,
  },
  newsStateText: {
    fontSize: 12,
    color: '#94a3b8',
  },
  newsErrorText: {
    fontSize: 12,
    color: '#fb7185',
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(6, 182, 212, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.35)',
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#38bdf8',
  },
  newsList: {
    gap: 12,
  },
  newsCard: {
    backgroundColor: '#0F1626',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  newsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  newsCategory: {
    fontSize: 10,
    fontWeight: '800',
    color: '#38bdf8',
  },
  rssPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.25)',
  },
  rssPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#38bdf8',
  },
  newsBodyRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  newsThumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: '#090D16',
  },
  newsThumbPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: '#090D16',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newsTextCol: {
    flex: 1,
  },
  newsTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    lineHeight: 20,
    marginBottom: 4,
  },
  newsSummary: {
    fontSize: 11,
    color: '#94a3b8',
    lineHeight: 16,
  },
  newsFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingTop: 10,
  },
  newsSource: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    flex: 1,
    marginRight: 8,
  },
  newsActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  readArticleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  readArticleText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94a3b8',
  },
  verifyClaimBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  verifyClaimText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#06b6d4',
  },
});
