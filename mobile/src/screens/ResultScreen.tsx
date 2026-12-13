import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  Share,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { VerificationResult, VerifiedSource } from '../types';
import { ScoreBadge } from '../components/ScoreBadge';
import { ForensicSignals } from '../components/ForensicSignals';

function renderSourceList(
  title: string,
  accentColor: string,
  items: VerifiedSource[],
  onOpenUrl: (url?: string) => void
) {
  if (!items || items.length === 0) return null;
  return (
    <View style={styles.evidenceGroup}>
      <Text style={[styles.evidenceGroupTitle, { color: accentColor }]}>
        {title} ({items.length})
      </Text>
      {items.map((src, idx) => (
        <TouchableOpacity
          key={`${src.url || src.name}_${idx}`}
          style={styles.sourceItem}
          activeOpacity={src.url ? 0.75 : 1}
          onPress={() => onOpenUrl(src.url)}
          disabled={!src.url}
        >
          <View style={styles.sourceTopRow}>
            <Text style={styles.sourceName} numberOfLines={1}>
              {src.name || src.domain || 'Source'}
            </Text>
            <View
              style={[
                styles.inspectedBadge,
                src.contentInspected ? styles.inspectedYes : styles.inspectedSnippet,
              ]}
            >
              <Text
                style={[
                  styles.inspectedText,
                  { color: src.contentInspected ? '#34d399' : '#fbbf24' },
                ]}
              >
                {src.contentInspected ? 'Body Inspected' : 'Headline / Snippet'}
              </Text>
            </View>
          </View>
          {!!src.title && (
            <Text style={styles.sourceTitle} numberOfLines={2}>
              {src.title}
            </Text>
          )}
          {!!src.snippet && (
            <Text style={styles.sourceSnippet} numberOfLines={2}>
              {src.snippet}
            </Text>
          )}
          <View style={styles.sourceMetaRow}>
            <Text style={styles.sourceDate}>{src.pubDate || src.domain || ''}</Text>
            {!!src.url && (
              <View style={styles.openLinkRow}>
                <Text style={styles.openLinkText}>Open Source</Text>
                <Ionicons name="open-outline" size={12} color="#38bdf8" />
              </View>
            )}
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export const ResultScreen: React.FC<{ navigation: any; route: any }> = ({
  navigation,
  route,
}) => {
  const result: VerificationResult | undefined = route?.params?.result;

  if (!result) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>No Active Scan Result</Text>
          <TouchableOpacity
            style={styles.returnBtn}
            onPress={() => navigation.navigate('HomeTab')}
          >
            <Text style={styles.returnBtnText}>Return to Home</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const handleBack = () => {
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
    } else {
      navigation?.navigate?.('HomeTab');
    }
  };

  const handleShare = async () => {
    try {
      const scoreSuffix = typeof result.score === 'number' ? ` (${result.score}/100)` : '';
      await Share.share({
        message: `[VerifyAI Result] Verdict: ${result.verdictLabel || result.verdict}${scoreSuffix}\nClaim: ${result.preview}\nExplanation: ${result.explanation}`,
      });
    } catch {
      // ignore cancelled share
    }
  };

  const handleOpenUrl = async (url?: string) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Cannot Open Link', 'Unable to open external source URL on this device.');
      }
    } catch {
      Alert.alert('Cannot Open Link', 'Unable to open external source URL.');
    }
  };

  const handleScanAnother = () => {
    const targetScreen = result.type === 'IMAGE' ? 'ImageScan' : 'TextScan';
    const routeNames: string[] = navigation.getState?.()?.routeNames || [];
    if (routeNames.includes(targetScreen)) {
      navigation.navigate(targetScreen);
    } else {
      navigation.navigate(result.type === 'IMAGE' ? 'ImageTab' : 'TextTab');
    }
  };

  const isTrueVerdict = result.verdict === 'TRUE' || result.verdict === 'REAL';
  const supporting = result.supportingEvidence || [];
  const contradicting = result.contradictingEvidence || [];
  const contextual = result.contextualEvidence || [];
  const fallbackSources =
    supporting.length === 0 && contradicting.length === 0 && contextual.length === 0
      ? result.sources || []
      : [];

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Top bar */}
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.iconBtn} onPress={handleBack}>
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.screenTitle}>Verification Report</Text>

          <TouchableOpacity style={styles.iconBtn} onPress={() => void handleShare()}>
            <Ionicons name="share-outline" size={20} color="#06b6d4" />
          </TouchableOpacity>
        </View>

        {/* Hero Score Badge */}
        <ScoreBadge score={result.score} verdict={result.verdict} size="lg" />

        {/* Partial failure / AI notice banner */}
        {!!result.aiNotice && (
          <View style={styles.noticeCard}>
            <Ionicons name="information-circle" size={18} color="#fbbf24" />
            <Text style={styles.noticeText}>{result.aiNotice}</Text>
          </View>
        )}

        {/* Independent Image & Context Assessments (when present) */}
        {(result.underlyingClaimVerdictLabel ||
          result.imageContextLabel ||
          result.imageAuthenticityLabel) && (
          <View style={styles.card}>
            <Text style={styles.payloadTitle}>Independent Assessments</Text>

            {!!result.underlyingClaimVerdictLabel && (
              <View style={styles.assessmentRow}>
                <Text style={styles.assessmentLabel}>Underlying Claim</Text>
                <Text style={styles.assessmentVal}>{result.underlyingClaimVerdictLabel}</Text>
              </View>
            )}

            {!!result.imageContextLabel && (
              <View style={styles.assessmentRow}>
                <Text style={styles.assessmentLabel}>Presentation Context</Text>
                <Text style={[styles.assessmentVal, { color: '#fdba74' }]}>
                  {result.imageContextLabel}
                </Text>
                {!!result.imageContextExplanation && (
                  <Text style={styles.assessmentSub}>{result.imageContextExplanation}</Text>
                )}
              </View>
            )}

            {!!result.imageAuthenticityLabel && (
              <View style={styles.assessmentRow}>
                <Text style={styles.assessmentLabel}>Image Authenticity</Text>
                <Text style={styles.assessmentVal}>{result.imageAuthenticityLabel}</Text>
              </View>
            )}
          </View>
        )}

        {/* Reasoning Card */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Ionicons
              name={isTrueVerdict ? 'checkmark-circle' : 'alert-circle'}
              size={18}
              color={
                isTrueVerdict
                  ? '#10b981'
                  : result.verdict === 'UNVERIFIED'
                    ? '#94a3b8'
                    : '#f43f5e'
              }
            />
            <Text style={styles.cardHeaderTitle}>Verification Summary</Text>
          </View>

          <Text style={styles.reasonText}>{result.explanation}</Text>

          <View style={styles.metaRow}>
            <Text style={styles.metaTime}>{result.formattedDate}</Text>
            {typeof result.confidence === 'number' ? (
              <Text style={styles.metaConf}>Confidence: {result.confidence}%</Text>
            ) : (
              <Text style={styles.metaTime}>{result.verdictLabel || result.verdict}</Text>
            )}
          </View>
        </View>

        {/* Evidence Limitations */}
        {Array.isArray(result.evidenceLimitations) && result.evidenceLimitations.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.payloadTitle}>Evidence Limitations</Text>
            {result.evidenceLimitations.map((lim, idx) => (
              <View key={idx} style={styles.limitationRow}>
                <Ionicons name="alert-outline" size={14} color="#fbbf24" />
                <Text style={styles.limitationText}>{lim}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Evidence & Sources */}
        {(supporting.length > 0 ||
          contradicting.length > 0 ||
          contextual.length > 0 ||
          fallbackSources.length > 0) && (
          <View style={styles.card}>
            <Text style={styles.payloadTitle}>Retrieved Evidence & Sources</Text>
            {renderSourceList('Supporting Evidence', '#34d399', supporting, handleOpenUrl)}
            {renderSourceList('Contradicting Evidence', '#fb7185', contradicting, handleOpenUrl)}
            {renderSourceList('Contextual Information', '#38bdf8', contextual, handleOpenUrl)}
            {renderSourceList('Retrieved Sources', '#cbd5e1', fallbackSources, handleOpenUrl)}
          </View>
        )}

        {/* Payload preview */}
        <View style={styles.card}>
          <Text style={styles.payloadTitle}>Analyzed {result.type} Payload</Text>

          {result.type === 'IMAGE' && result.imageUrl ? (
            <View style={styles.imagePreviewWrapper}>
              <Image
                source={{ uri: result.imageUrl }}
                style={styles.payloadImage}
                resizeMode="contain"
              />
              <Text style={styles.imageCaption} numberOfLines={1}>
                {result.preview}
              </Text>
            </View>
          ) : result.type === 'IMAGE' && result.imagePreviewUnavailable ? (
            <View style={styles.textPayloadBox}>
              <Text style={styles.payloadText}>
                {result.preview} — Raw Base64 image bytes are omitted from cloud history storage for privacy and size efficiency.
              </Text>
            </View>
          ) : (
            <View style={styles.textPayloadBox}>
              <Text style={styles.payloadText}>{result.fullContent || result.preview}</Text>
            </View>
          )}
        </View>

        {/* Forensic Signals */}
        {Array.isArray(result.signals) && result.signals.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.payloadTitle}>Signal Breakdown</Text>
            <ForensicSignals signals={result.signals} />
          </View>
        )}

        {/* Action buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.scanAgainBtn} onPress={handleScanAnother}>
            <Ionicons name="refresh" size={16} color="#FFFFFF" />
            <Text style={styles.scanAgainText}>Scan Another</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.historyBtn}
            onPress={() => navigation.navigate('HistoryTab')}
          >
            <Ionicons name="time" size={16} color="#090D16" />
            <Text style={styles.historyBtnText}>View History</Text>
          </TouchableOpacity>
        </View>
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
    paddingVertical: 12,
    paddingBottom: 32,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyText: {
    fontSize: 16,
    color: '#94a3b8',
    marginBottom: 16,
  },
  returnBtn: {
    backgroundColor: '#06b6d4',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
  },
  returnBtnText: {
    color: '#090D16',
    fontWeight: '800',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#0F1626',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    color: '#fde68a',
    lineHeight: 17,
  },
  card: {
    backgroundColor: '#0F1626',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  cardHeaderTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#38bdf8',
    textTransform: 'uppercase',
  },
  assessmentRow: {
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  assessmentLabel: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  assessmentVal: {
    fontSize: 13,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  assessmentSub: {
    fontSize: 12,
    color: '#cbd5e1',
    marginTop: 4,
    lineHeight: 17,
  },
  reasonText: {
    fontSize: 13,
    color: '#cbd5e1',
    lineHeight: 19,
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingTop: 10,
  },
  metaTime: {
    fontSize: 11,
    color: '#64748b',
  },
  metaConf: {
    fontSize: 11,
    color: '#06b6d4',
    fontWeight: '700',
  },
  payloadTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#94a3b8',
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  limitationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 6,
  },
  limitationText: {
    flex: 1,
    fontSize: 12,
    color: '#cbd5e1',
    lineHeight: 17,
  },
  evidenceGroup: {
    marginBottom: 12,
    gap: 8,
  },
  evidenceGroupTitle: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  sourceItem: {
    backgroundColor: '#090D16',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    gap: 5,
  },
  sourceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sourceName: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
    flex: 1,
  },
  inspectedBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  inspectedYes: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  inspectedSnippet: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  inspectedText: {
    fontSize: 9,
    fontWeight: '700',
  },
  sourceTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#e2e8f0',
    lineHeight: 17,
  },
  sourceSnippet: {
    fontSize: 11,
    color: '#94a3b8',
    lineHeight: 16,
  },
  sourceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sourceDate: {
    fontSize: 10,
    color: '#64748b',
  },
  openLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  openLinkText: {
    fontSize: 10,
    color: '#38bdf8',
    fontWeight: '700',
  },
  imagePreviewWrapper: {
    backgroundColor: '#090D16',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  payloadImage: {
    width: '100%',
    height: 180,
  },
  imageCaption: {
    padding: 8,
    fontSize: 11,
    color: '#94a3b8',
    textAlign: 'center',
  },
  textPayloadBox: {
    backgroundColor: '#090D16',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  payloadText: {
    fontSize: 12,
    color: '#cbd5e1',
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  scanAgainBtn: {
    flex: 1,
    height: 48,
    backgroundColor: '#1e293b',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  scanAgainText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  historyBtn: {
    flex: 1.2,
    height: 48,
    backgroundColor: '#06b6d4',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  historyBtnText: {
    color: '#090D16',
    fontSize: 13,
    fontWeight: '800',
  },
});
