import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VerificationVerdict } from '../types';

interface ScoreBadgeProps {
  score?: number;
  verdict?: VerificationVerdict;
  size?: 'sm' | 'md' | 'lg';
}

function resolveVerdictAppearance(verdict?: VerificationVerdict, score?: number) {
  const isTrue = verdict === 'TRUE' || verdict === 'REAL';
  const isFalse = verdict === 'FALSE' || verdict === 'FAKE';
  const isPartly = verdict === 'PARTLY_TRUE';
  const isMisleading = verdict === 'MISLEADING';
  const hasScore = typeof score === 'number' && !isNaN(score);

  if (isTrue) {
    return {
      shortLabel: 'TRUE',
      fullLabel: 'TRUE / SUPPORTED',
      color: '#10b981',
      textColor: '#34d399',
      bgTint: 'rgba(16, 185, 129, 0.15)',
      borderTint: 'rgba(16, 185, 129, 0.35)',
      iconSm: 'checkmark-circle' as const,
      iconLg: 'shield-checkmark' as const,
      subtext: 'Evidence aligned with retrieved sources.',
      hasScore,
    };
  }
  if (isFalse) {
    return {
      shortLabel: 'FALSE',
      fullLabel: 'FALSE / CONTRADICTED',
      color: '#f43f5e',
      textColor: '#fb7185',
      bgTint: 'rgba(244, 63, 94, 0.15)',
      borderTint: 'rgba(244, 63, 94, 0.35)',
      iconSm: 'close-circle' as const,
      iconLg: 'alert-circle' as const,
      subtext: 'Contradicted by retrieved fact-check or reporting.',
      hasScore,
    };
  }
  if (isPartly) {
    return {
      shortLabel: 'PARTLY TRUE',
      fullLabel: 'PARTLY TRUE',
      color: '#f59e0b',
      textColor: '#fcd34d',
      bgTint: 'rgba(245, 158, 11, 0.15)',
      borderTint: 'rgba(245, 158, 11, 0.35)',
      iconSm: 'alert-circle' as const,
      iconLg: 'alert-circle' as const,
      subtext: 'Mixed findings across evaluated claims.',
      hasScore,
    };
  }
  if (isMisleading) {
    return {
      shortLabel: 'MISLEADING',
      fullLabel: 'MISLEADING / OUT OF CONTEXT',
      color: '#f97316',
      textColor: '#fdba74',
      bgTint: 'rgba(249, 115, 22, 0.15)',
      borderTint: 'rgba(249, 115, 22, 0.35)',
      iconSm: 'warning' as const,
      iconLg: 'warning' as const,
      subtext: 'Fact and presentation context diverge.',
      hasScore,
    };
  }
  return {
    shortLabel: 'UNVERIFIED',
    fullLabel: 'UNVERIFIED / INSUFFICIENT EVIDENCE',
    color: '#94a3b8',
    textColor: '#cbd5e1',
    bgTint: 'rgba(148, 163, 184, 0.14)',
    borderTint: 'rgba(148, 163, 184, 0.3)',
    iconSm: 'help-circle' as const,
    iconLg: 'help-circle' as const,
    subtext: 'Insufficient verified evidence retrieved to confirm or refute.',
    hasScore,
  };
}

export const ScoreBadge: React.FC<ScoreBadgeProps> = ({
  score,
  verdict,
  size = 'md',
}) => {
  const ui = resolveVerdictAppearance(verdict, score);

  if (size === 'sm') {
    return (
      <View
        style={[
          styles.badgeSm,
          { backgroundColor: ui.bgTint, borderColor: ui.borderTint },
        ]}
      >
        <Ionicons name={ui.iconSm} size={12} color={ui.color} />
        <Text style={[styles.badgeSmText, { color: ui.textColor }]}>
          {ui.hasScore ? `${score}/100 ${ui.shortLabel}` : ui.shortLabel}
        </Text>
      </View>
    );
  }

  if (size === 'md') {
    return (
      <View
        style={[
          styles.badgeMd,
          { backgroundColor: ui.bgTint, borderColor: ui.borderTint },
        ]}
      >
        <View style={[styles.iconBoxMd, { backgroundColor: ui.bgTint }]}>
          <Ionicons name={ui.iconLg} size={22} color={ui.color} />
        </View>
        <View style={styles.badgeMdContent}>
          {ui.hasScore && (
            <Text style={[styles.scoreTextMd, { color: ui.color }]}>
              {score}/100
            </Text>
          )}
          <Text style={[styles.verdictTextMd, { color: ui.textColor }]}>
            {ui.fullLabel}
          </Text>
        </View>
      </View>
    );
  }

  // Large Hero for Result
  return (
    <View
      style={[
        styles.heroCard,
        { backgroundColor: ui.bgTint, borderColor: ui.borderTint },
      ]}
    >
      <View style={[styles.heroIconBox, { backgroundColor: ui.bgTint }]}>
        <Ionicons name={ui.iconLg} size={42} color={ui.color} />
      </View>

      {ui.hasScore && (
        <Text style={[styles.heroScore, { color: ui.color }]}>
          {score}/100
        </Text>
      )}

      <Text style={[styles.heroVerdict, { color: ui.textColor }]}>
        {ui.fullLabel}
      </Text>

      <Text style={styles.heroSubtext}>
        {ui.subtext}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badgeSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  badgeSmReal: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: 'rgba(16, 185, 129, 0.4)',
  },
  badgeSmFake: {
    backgroundColor: 'rgba(244, 63, 94, 0.15)',
    borderColor: 'rgba(244, 63, 94, 0.4)',
  },
  badgeSmText: {
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  badgeMd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  badgeMdReal: {
    backgroundColor: '#0c221c',
    borderColor: 'rgba(16, 185, 129, 0.4)',
  },
  badgeMdFake: {
    backgroundColor: '#260d16',
    borderColor: 'rgba(244, 63, 94, 0.4)',
  },
  iconBoxMd: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeMdContent: {
    flexDirection: 'column',
  },
  scoreTextMd: {
    fontSize: 20,
    fontWeight: '900',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  verdictTextMd: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  heroCard: {
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    marginVertical: 12,
  },
  heroCardReal: {
    backgroundColor: '#0a1d18',
    borderColor: 'rgba(16, 185, 129, 0.5)',
    shadowColor: '#10b981',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 8,
  },
  heroCardFake: {
    backgroundColor: '#240a12',
    borderColor: 'rgba(244, 63, 94, 0.5)',
    shadowColor: '#f43f5e',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 8,
  },
  heroIconBox: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  heroScore: {
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: -1,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  heroVerdict: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1,
    marginTop: 4,
  },
  heroSubtext: {
    fontSize: 12,
    color: '#cbd5e1',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 18,
    paddingHorizontal: 10,
  },
});
