import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useHistory } from '../context/HistoryContext';

export const ProfileScreen: React.FC = () => {
  const { currentUser, updateProfile, logout } = useAuth();
  const { stats } = useHistory();

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameInput, setNameInput] = useState(currentUser?.name || '');
  const [userIdInput, setUserIdInput] = useState(currentUser?.userId || '');
  const [phoneInput, setPhoneInput] = useState(currentUser?.phone || '');
  const [editError, setEditError] = useState('');

  useEffect(() => {
    setNameInput(currentUser?.name || '');
    setUserIdInput(currentUser?.userId || '');
    setPhoneInput(currentUser?.phone || '');
  }, [currentUser]);

  const handleSaveProfile = async () => {
    setEditError('');
    if (!nameInput.trim()) {
      setEditError('Display Name cannot be empty.');
      return;
    }
    if (!userIdInput.trim() || !/^[a-zA-Z0-9_-]{3,30}$/.test(userIdInput.trim())) {
      setEditError('User ID must be 3-30 characters (letters, numbers, underscores, or hyphens).');
      return;
    }

    setSaving(true);
    const res = await updateProfile({
      name: nameInput.trim(),
      userId: userIdInput.trim(),
      phone: phoneInput.trim(),
    });
    setSaving(false);

    if (!res.success) {
      setEditError(res.error || 'Failed to update profile.');
      return;
    }

    setEditing(false);
    Alert.alert('Profile Updated', 'Your VerifyAI profile changes have been saved.');
  };

  const handleLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to log out of VerifyAI?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          await logout();
        },
      },
    ]);
  };

  const displayName = currentUser?.name || 'VerifyAI User';
  const displayHandle = currentUser?.userId ? `@${currentUser.userId}` : 'No handle set';
  const displayEmail = currentUser?.email || 'Not signed in';
  const displayPhone = currentUser?.phone || 'Not provided';
  const unverifiedOrOther = Math.max(
    0,
    stats.totalScans - stats.realCount - stats.fakeCount
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Account Profile</Text>
          <TouchableOpacity
            style={styles.editToggleBtn}
            onPress={() => {
              setEditing(!editing);
              setEditError('');
            }}
          >
            <Ionicons name={editing ? 'close' : 'create-outline'} size={16} color="#38bdf8" />
            <Text style={styles.editToggleText}>{editing ? 'Cancel' : 'Edit'}</Text>
          </TouchableOpacity>
        </View>

        {/* User Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
          </View>

          <Text style={styles.userName}>{displayName}</Text>
          <Text style={styles.userHandle}>{displayHandle}</Text>

          <View style={styles.verifiedBadge}>
            <Ionicons name="shield-checkmark" size={12} color="#06b6d4" />
            <Text style={styles.verifiedText}>
              {currentUser?.authProvider === 'google'
                ? 'Google Firebase Account'
                : 'Verified Account'}
            </Text>
          </View>

          {editing ? (
            <View style={styles.editForm}>
              {!!editError && <Text style={styles.editErrorText}>{editError}</Text>}

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Display Name</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder="Your display name"
                  placeholderTextColor="#475569"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>User ID (Handle)</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={userIdInput}
                  onChangeText={setUserIdInput}
                  placeholder="3-30 chars"
                  placeholderTextColor="#475569"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Phone (Optional)</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={phoneInput}
                  onChangeText={setPhoneInput}
                  placeholder="+91 9876543210"
                  placeholderTextColor="#475569"
                  keyboardType="phone-pad"
                />
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={() => void handleSaveProfile()}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#090D16" />
                ) : (
                  <Text style={styles.saveBtnText}>Save Profile Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.infoList}>
              <View style={styles.infoRow}>
                <Ionicons name="mail-outline" size={14} color="#64748b" />
                <Text style={styles.infoText}>{displayEmail}</Text>
              </View>
              <View style={styles.infoRow}>
                <Ionicons name="call-outline" size={14} color="#64748b" />
                <Text style={styles.infoText}>{displayPhone}</Text>
              </View>
            </View>
          )}
        </View>

        {/* Stats Grid */}
        <Text style={styles.sectionHeader}>Verification Metrics</Text>

        <View style={styles.metricsGrid}>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Your Scans</Text>
            <Text style={styles.metricVal}>{stats.totalScans}</Text>
          </View>

          <View style={[styles.metricCard, styles.metricCardReal]}>
            <Text style={[styles.metricLabel, { color: '#34d399' }]}>Real Verified</Text>
            <Text style={[styles.metricVal, { color: '#10b981' }]}>{stats.realCount}</Text>
          </View>

          <View style={[styles.metricCard, styles.metricCardFake]}>
            <Text style={[styles.metricLabel, { color: '#fb7185' }]}>Fakes Flagged</Text>
            <Text style={[styles.metricVal, { color: '#f43f5e' }]}>{stats.fakeCount}</Text>
          </View>

          <View style={[styles.metricCard, styles.metricCardOther]}>
            <Text style={[styles.metricLabel, { color: '#fbbf24' }]}>Unverified / Other</Text>
            <Text style={[styles.metricVal, { color: '#f59e0b' }]}>{unverifiedOrOther}</Text>
          </View>
        </View>

        {/* Security Overview */}
        <Text style={styles.sectionHeader}>Security Model</Text>

        <View style={styles.securityCard}>
          <View style={styles.secItem}>
            <Ionicons name="lock-closed" size={18} color="#10b981" />
            <View style={styles.secTextCol}>
              <Text style={styles.secTitle}>Authenticated Session Security</Text>
              <Text style={styles.secDesc}>
                Supports Google Firebase OAuth, hashed password credentials, OTP verification, and signed session JWTs.
              </Text>
            </View>
          </View>

          <View style={styles.secDivider} />

          <View style={styles.secItem}>
            <Ionicons name="server" size={18} color="#06b6d4" />
            <View style={styles.secTextCol}>
              <Text style={styles.secTitle}>Firebase Firestore Storage</Text>
              <Text style={styles.secDesc}>
                Your scan history is isolated under your authenticated account; average measured confidence: {stats.trustRating > 0 ? `${stats.trustRating}%` : 'N/A'}.
              </Text>
            </View>
          </View>
        </View>

        {/* Logout Button */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={18} color="#f43f5e" />
          <Text style={styles.logoutText}>Logout of VerifyAI</Text>
        </TouchableOpacity>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  editToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.3)',
  },
  editToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#38bdf8',
  },
  profileCard: {
    backgroundColor: '#0F1626',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 20,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: '#091528',
    borderWidth: 2,
    borderColor: '#06b6d4',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarText: {
    fontSize: 26,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  userName: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  userHandle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94a3b8',
    marginBottom: 8,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(6, 182, 212, 0.25)',
    marginBottom: 14,
  },
  verifiedText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#38bdf8',
  },
  editForm: {
    width: '100%',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingTop: 12,
  },
  editErrorText: {
    color: '#fb7185',
    fontSize: 12,
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  fieldInput: {
    backgroundColor: '#090D16',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    color: '#FFFFFF',
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13,
  },
  saveBtn: {
    backgroundColor: '#06b6d4',
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveBtnText: {
    color: '#090D16',
    fontSize: 13,
    fontWeight: '800',
  },
  infoList: {
    width: '100%',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
    paddingTop: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    fontSize: 12,
    color: '#cbd5e1',
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: '#94a3b8',
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  metricCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#0F1626',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  metricCardReal: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderColor: 'rgba(16, 185, 129, 0.25)',
  },
  metricCardFake: {
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
    borderColor: 'rgba(244, 63, 94, 0.25)',
  },
  metricCardOther: {
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderColor: 'rgba(245, 158, 11, 0.25)',
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94a3b8',
    marginBottom: 4,
  },
  metricVal: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  securityCard: {
    backgroundColor: '#0F1626',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 20,
  },
  secItem: {
    flexDirection: 'row',
    gap: 12,
  },
  secTextCol: {
    flex: 1,
  },
  secTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  secDesc: {
    fontSize: 11,
    color: '#94a3b8',
    lineHeight: 16,
  },
  secDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    marginVertical: 12,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.3)',
    height: 48,
    borderRadius: 16,
  },
  logoutText: {
    color: '#f43f5e',
    fontSize: 13,
    fontWeight: '800',
  },
});
