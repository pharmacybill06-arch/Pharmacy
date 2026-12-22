import React, { useState, useRef, useEffect } from 'react';
import {
  Pressable,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { authApi } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { Colors, FontSize, Radius } from '@/constants/theme';

export default function LoginScreen() {
  const router = useRouter();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const { sessionNotice } = useAuth();
  const inputRef = useRef(null);

  const validatePhone = (phone) => {
    const phoneRegex = /^[6-9]\d{9}$/;
    return phoneRegex.test(phone);
  };

  const handleSendOtp = async () => {
    setError('');

    if (!phoneNumber) {
      setError('Mobile number bharein');
      return;
    }

    if (!validatePhone(phoneNumber)) {
      setError('Sahi 10 digit ka mobile number bharein');
      return;
    }

    setIsLoading(true);
    console.log('[LoginScreen] Sending OTP to:', phoneNumber);

    try {
      const response = await authApi.sendOtp(phoneNumber);
      console.log('[LoginScreen] OTP Response:', response);
      
      if (response.success) {
        console.log('[LoginScreen] Navigating to OTP screen');
        // Navigate to OTP screen with phone number
        router.push({
          pathname: '/auth/otp',
          params: { 
            phone: phoneNumber,
            isNewUser: response.isNewUser,
            devOtp: response.devOtp // Only in development
          }
        });
      } else {
        setError(response.message || 'OTP nahi bheja gaya. Dobara try karein.');
      }
    } catch (err) {
      console.error('[LoginScreen] Error:', err);
      setError(err.message || 'OTP nahi bheja gaya. Dobara try karein.');
    } finally {
      setIsLoading(false);
    }
  };

  const formatPhoneNumber = (text) => {
    // Remove non-numeric characters
    const cleaned = text.replace(/\D/g, '');
    // Limit to 10 digits
    return cleaned.slice(0, 10);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" />
      <View style={styles.body}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardView}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Logo/Header Section */}
            <View style={styles.headerSection}>
              <View style={styles.iconContainer}>
                <View style={styles.iconInner}>
                  <MaterialIcons name="local-pharmacy" size={40} color={Colors.light.white} />
                </View>
              </View>
              <Text style={styles.appName}>Setu Pharma</Text>
              <Text style={styles.tagline}>Pharmacy bills, stock and khata</Text>
            </View>

            {/* Login Form Section */}
            <View style={styles.formSection}>
              <View style={styles.card}>
                <Text style={styles.welcomeText}>Login</Text>
                <Text style={styles.instructionText}>
                  Apna mobile number bharein
                </Text>

                <View style={styles.inputContainer}>
                  <View style={styles.countryCode}>
                    <Text style={styles.countryCodeText}>+91</Text>
                  </View>
                  <TextInput
                    ref={inputRef}
                    style={styles.input}
                    placeholder="Enter mobile number"
                    placeholderTextColor={Colors.light.placeholder}
                    keyboardType="phone-pad"
                    value={phoneNumber}
                    onChangeText={(text) => {
                      setPhoneNumber(formatPhoneNumber(text));
                      setError('');
                    }}
                    maxLength={10}
                    editable={!isLoading}
                  />
                  {phoneNumber.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setPhoneNumber('')}
                      style={styles.clearButton}
                    >
                      <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                {!error && sessionNotice ? (
                  <View style={styles.errorContainer}>
                    <MaterialIcons name="verified-user" size={16} color={Colors.light.primary} />
                    <Text style={[styles.errorText, { color: Colors.light.primary }]}>{sessionNotice}</Text>
                  </View>
                ) : null}

                {error ? (
                  <View style={styles.errorContainer}>
                    <MaterialIcons name="error" size={16} color={Colors.light.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <Pressable
                  style={({ pressed }) => [
                    styles.sendOtpButton,
                    pressed && styles.sendOtpButtonPressed,
                    (!phoneNumber || isLoading) && styles.sendOtpButtonDisabled
                  ]}
                  onPress={handleSendOtp}
                  disabled={!phoneNumber || isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color={Colors.light.white} size="small" />
                  ) : (
                    <>
                      <Text style={styles.sendOtpButtonText}>Send OTP</Text>
                      <MaterialIcons name="arrow-forward" size={20} color={Colors.light.white} />
                    </>
                  )}
                </Pressable>

                <Text style={styles.termsText}>
                  By continuing, you agree to our{' '}
                  <Text style={styles.linkText}>Terms of Service</Text>
                  {' '}and{' '}
                  <Text style={styles.linkText}>Privacy Policy</Text>
                </Text>
              </View>
            </View>

            {/* Footer */}
            <View style={styles.footer}>
              <Text style={styles.footerText}>
                Login surakshit hai
              </Text>
              <MaterialIcons name="verified-user" size={16} color={Colors.light.onPrimaryMuted} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.primary,
  },
  body: {
    flex: 1,
    backgroundColor: Colors.light.primary,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  headerSection: {
    alignItems: 'center',
    marginTop: 40,
    marginBottom: 24,
  },
  iconContainer: {
    width: 100,
    height: 100,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: Colors.light.onPrimaryTint,
  },
  iconInner: {
    width: 70,
    height: 70,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  appName: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.white,
    marginBottom: 8,
  },
  tagline: {
    fontSize: FontSize.body,
    color: Colors.light.onPrimaryMuted,
    textAlign: 'center',
    fontWeight: '500',
  },
  formSection: {
    flex: 1,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
  },
  welcomeText: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.text,
    marginBottom: 6,
  },
  instructionText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginBottom: 16,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  countryCode: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRightWidth: 1.5,
    borderRightColor: Colors.light.border,
    backgroundColor: Colors.light.lightGray,
  },
  countryCodeText: {
    fontSize: FontSize.heading,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  input: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: FontSize.heading,
    color: Colors.light.text,
    fontWeight: '600',
  },
  clearButton: {
    paddingHorizontal: 12,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: Colors.light.dangerLight,
    paddingVertical: 8,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
  },
  errorText: {
    color: Colors.light.danger,
    fontSize: FontSize.body,
    marginLeft: 6,
    fontWeight: '500',
  },
  sendOtpButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
    paddingVertical: 14,
    marginTop: 24,
    gap: 8,
  },
  sendOtpButtonPressed: {
    backgroundColor: Colors.light.primaryDark,
  },
  sendOtpButtonDisabled: {
    backgroundColor: Colors.light.primaryDisabled,
  },
  sendOtpButtonText: {
    color: Colors.light.white,
    fontSize: FontSize.heading,
    fontWeight: '700',
  },
  termsText: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 24,
  },
  linkText: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 32,
    gap: 8,
  },
  footerText: {
    color: Colors.light.onPrimaryMuted,
    fontSize: FontSize.body,
    fontWeight: '500',
  },
});