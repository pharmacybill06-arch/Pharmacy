import React, { useState } from 'react';
import { Pressable, View, Text, TouchableOpacity, TextInput, ActivityIndicator, ScrollView, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { authApi } from '../../services/api';
import Toast from '../ui/Toast';
import ConfirmDialog from '../ui/ConfirmDialog';
import { formatDDMMYYYY } from '@/utils/dateFormat';
import { useStatusBar } from '@/hooks/use-status-bar';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

export default function ProfileScreen() {
  useStatusBar('light');
  const router = useRouter();
  const { user, logout, updateUser } = useAuth();
  
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [isSaving, setIsSaving] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });
  const [confirmLogout, setConfirmLogout] = useState(false);

  const showToast = (message, type = 'info', title = '') => {
    setToast({ visible: true, message, type, title });
  };

  const hideToast = () => {
    setToast({ ...toast, visible: false });
  };

  const handleSave = async () => {
    if (!name.trim()) {
      showToast('Naam bharein', 'error', 'Error');
      return;
    }

    setIsSaving(true);
    try {
      const response = await authApi.updateProfile(user.id, { name, email: email || null });
      
      if (response.success) {
        await updateUser({ name, email: email || null });
        setIsEditing(false);
        showToast('Profile update ho gaya', 'success', 'Success');
      }
    } catch (error) {
      showToast(error.message || 'Profile update nahi hua', 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  const [savingGst, setSavingGst] = useState(false);
  const toggleNetRateGst = async (value) => {
    setSavingGst(true);
    try {
      await authApi.updateProfile(user.id, { netRateExcludesGst: value });
      await updateUser({ netRateExcludesGst: value });
    } catch (error) {
      showToast(error.message || 'Setting save nahi hui', 'error', 'Error');
    } finally {
      setSavingGst(false);
    }
  };

  const handleLogout = () => {
    setConfirmLogout(true);
  };

  const confirmLogoutAction = async () => {
    setConfirmLogout(false);
    setIsLoggingOut(true);
    await logout();
    if (router.canDismiss()) router.dismissAll(); // no screen of this shop stays open under login
    router.replace('/auth/login');
  };

  const formatPhone = (phone) => {
    if (!phone) return 'Not available';
    return `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerContent}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
          >
            <MaterialIcons name="arrow-back" size={24} color={Colors.light.white} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => setIsEditing(!isEditing)}
          >
            <MaterialIcons 
              name={isEditing ? 'close' : 'edit'} 
              size={24} 
              color={Colors.light.white} 
            />
          </TouchableOpacity>
        </View>
        
        {/* Avatar */}
        <View style={styles.avatarContainer}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(user?.name || user?.phone || 'U').charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.userName}>{user?.name || 'User'}</Text>
          <Text style={styles.userPhone}>{formatPhone(user?.phone)}</Text>
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Profile Card */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Personal Information</Text>
          
          {/* Name Field */}
          <View style={styles.fieldContainer}>
            <View style={styles.fieldIcon}>
              <MaterialIcons name="person-outline" size={20} color={Colors.light.primary} />
            </View>
            <View style={styles.fieldContent}>
              <Text style={styles.fieldLabel}>Name</Text>
              {isEditing ? (
                <TextInput
                  style={styles.fieldInput}
                  value={name}
                  onChangeText={setName}
                  placeholder="Enter your name"
                  placeholderTextColor={Colors.light.placeholder}
                />
              ) : (
                <Text style={styles.fieldValue}>{user?.name || 'Not set'}</Text>
              )}
            </View>
          </View>

          {/* Phone Field */}
          <View style={styles.fieldContainer}>
            <View style={styles.fieldIcon}>
              <MaterialIcons name="call" size={20} color={Colors.light.primary} />
            </View>
            <View style={styles.fieldContent}>
              <Text style={styles.fieldLabel}>Mobile Number</Text>
              <Text style={styles.fieldValue}>{formatPhone(user?.phone)}</Text>
              <Text style={styles.fieldHint}>Phone number badla nahi ja sakta</Text>
            </View>
          </View>

          {/* Email Field */}
          <View style={[styles.fieldContainer, styles.lastField]}>
            <View style={styles.fieldIcon}>
              <MaterialIcons name="mail-outline" size={20} color={Colors.light.primary} />
            </View>
            <View style={styles.fieldContent}>
              <Text style={styles.fieldLabel}>Email (Optional)</Text>
              {isEditing ? (
                <TextInput
                  style={styles.fieldInput}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Enter your email"
                  placeholderTextColor={Colors.light.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              ) : (
                <Text style={styles.fieldValue}>{user?.email || 'Not set'}</Text>
              )}
            </View>
          </View>

          {/* Save Button */}
          {isEditing && (
            <Pressable
              style={({ pressed }) => [styles.saveButton, pressed && styles.saveButtonPressed, isSaving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator color={Colors.light.white} size="small" />
              ) : (
                <>
                  <MaterialIcons name="check" size={20} color={Colors.light.white} />
                  <Text style={styles.saveButtonText}>Save Changes</Text>
                </>
              )}
            </Pressable>
          )}
        </View>

        {/* Bill settings */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Bill Settings</Text>
          <View style={styles.settingRow}>
            <View style={styles.fieldContent}>
              <Text style={styles.settingLabel}>Net rate GST ke bina dikhao</Text>
              <Text style={styles.settingHint}>GST registration ke baad on karein. Abhi net rate me GST juda hai.</Text>
            </View>
            <Switch
              accessibilityLabel="Net rate GST ke bina dikhao"
              value={user?.netRateExcludesGst === true}
              onValueChange={toggleNetRateGst}
              disabled={savingGst}
              trackColor={{ false: Colors.light.borderStrong, true: Colors.light.primary }}
              thumbColor={Colors.light.white}
            />
          </View>
        </View>

        {/* Stats Card */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Account Stats</Text>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statNumber}>0</Text>
              <Text style={styles.statLabel}>Bills Uploaded</Text>
            </View>
            <View style={styles.statItem}>
              <Text style={styles.statNumber}>
                {user?.createdAt ? formatDDMMYYYY(user.createdAt) : 'N/A'}
              </Text>
              <Text style={styles.statLabel}>Member Since</Text>
            </View>
          </View>
        </View>

        {/* Logout Button */}
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={handleLogout}
          disabled={isLoggingOut}
        >
          {isLoggingOut ? (
            <ActivityIndicator color={Colors.light.danger} size="small" />
          ) : (
            <>
              <MaterialIcons name="logout" size={24} color={Colors.light.danger} />
              <Text style={styles.logoutButtonText}>Logout</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={styles.bottomPadding} />
      </ScrollView>

      {/* Toast Notifications */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        title={toast.title}
        onHide={hideToast}
        duration={3000}
      />

      {/* Confirm Logout Dialog */}
      <ConfirmDialog
        visible={confirmLogout}
        title="Logout"
        message="Logout karna hai?"
        type="danger"
        confirmText="Logout"
        cancelText="Cancel"
        onConfirm={confirmLogoutAction}
        onCancel={() => setConfirmLogout(false)}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  header: {
    paddingBottom: 16,
    backgroundColor: Colors.light.primary,
    overflow: 'hidden',
    position: 'relative',
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.onPrimaryTint,
  },
  editButton: {
    width: 42,
    height: 42,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.onPrimaryTint,
  },
  avatarContainer: {
    alignItems: 'center',
    marginTop: 8,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: Colors.light.onPrimaryTint,
  },
  avatarText: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.white,
  },
  userName: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.white,
    marginTop: 14,
  },
  userPhone: {
    fontSize: FontSize.body,
    color: Colors.light.onPrimaryMuted,
    marginTop: 4,
    fontWeight: '500',
  },
  content: {
    flex: 1,
    paddingTop: 16,
    paddingHorizontal: 16,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  sectionTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 18,
  },
  fieldContainer: {
    flexDirection: 'row',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
  },
  lastField: {
    borderBottomWidth: 0,
  },
  fieldIcon: {
    width: 42,
    height: 42,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  fieldContent: {
    flex: 1,
    justifyContent: 'center',
  },
  fieldLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginBottom: 4,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  fieldValue: {
    fontSize: FontSize.heading,
    color: Colors.light.text,
    fontWeight: '500',
  },
  fieldInput: {
    fontSize: FontSize.heading,
    color: Colors.light.text,
    fontWeight: '500',
    paddingVertical: 6,
    paddingHorizontal: 0,
    borderBottomWidth: 2,
    borderBottomColor: Colors.light.primary,
  },
  fieldHint: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 3,
    fontStyle: 'italic',
  },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  settingLabel: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  settingHint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 4 },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
    paddingVertical: 15,
    marginTop: 18,
    gap: 8,
  },
  saveButtonPressed: {
    backgroundColor: Colors.light.primaryDark,
  },
  saveButtonDisabled: {
    backgroundColor: Colors.light.primaryDisabled,
  },
  saveButtonText: {
    color: Colors.light.white,
    fontSize: FontSize.heading,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 16,
    alignItems: 'center',
  },
  statItem: { flexGrow: 1, alignItems: 'center' },
  statNumber: {
    fontSize: FontSize.heading,
    fontWeight: '800',
    color: Colors.light.primary,
    marginBottom: 6,
  },
  statLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    paddingVertical: 16,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.dangerBorder,
    gap: 10,
  },
  logoutButtonText: {
    color: Colors.light.danger,
    fontSize: FontSize.heading,
    fontWeight: '700',
  },
  bottomPadding: {
    height: 20,
  },
}));
