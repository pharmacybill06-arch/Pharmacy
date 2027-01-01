import React, { useState, useRef, useEffect } from 'react';
import {
  Pressable,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { authApi } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useStatusBar } from '@/hooks/use-status-bar';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

const OTP_LENGTH = 6;

export default function OtpScreen() {
  useStatusBar('light');
  const router = useRouter();
  const { phone, isNewUser, devOtp } = useLocalSearchParams();
  const { login } = useAuth();
  
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState('');
  const [resendTimer, setResendTimer] = useState(30);
  const [canResend, setCanResend] = useState(false);
  
  const inputRefs = useRef([]);

  // Timer for resend OTP
  useEffect(() => {
    let interval;
    if (resendTimer > 0 && !canResend) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    } else if (resendTimer === 0) {
      setCanResend(true);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  // Auto-focus first input
  useEffect(() => {
    setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 500);
  }, []);

  const handleOtpChange = (text, index) => {
    // Only allow numbers
    const digit = text.replace(/\D/g, '').slice(-1);
    
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);
    setError('');

    // Move to next input
    if (digit && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    // Auto-verify when all digits entered
    if (digit && index === OTP_LENGTH - 1) {
      const fullOtp = newOtp.join('');
      if (fullOtp.length === OTP_LENGTH) {
        handleVerifyOtp(fullOtp);
      }
    }
  };

  const handleKeyPress = (e, index) => {
    if (e.nativeEvent.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (otpString = null) => {
    const fullOtp = otpString || otp.join('');
    
    if (fullOtp.length !== OTP_LENGTH) {
      setError('Poora 6 digit ka OTP bharein');
      return;
    }

    // Check if name is needed for new users
    if (isNewUser === 'true' && !name.trim()) {
      setError('Apna naam bharein');
      return;
    }

    if (isNewUser === 'true' && !shopName.trim()) {
      setError('Pharmacy ka naam bharein');
      return;
    }

    setIsLoading(true);

    try {
      const response = await authApi.verifyOtp(phone, fullOtp, name || null, shopName || null);
      
      if (response.success) {
        // Store user in auth context
        const ok = await login(response.user, response.token);
        if (!ok) throw new Error('Login nahi hua. Dobara try karein.');
        
        // Navigate to main app
        router.replace('/(tabs)');
        // New shop: address, logo and colour next. Skippable, and later in More.
        if (response.isNewUser) router.push({ pathname: '/branding', params: { setup: '1' } });
      }
    } catch (err) {
      setError(err.message || 'OTP galat hai. Dobara try karein.');
      // Clear OTP inputs on error
      setOtp(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!canResend) return;

    setIsResending(true);
    setError('');

    try {
      const response = await authApi.resendOtp(phone);
      
      if (response.success) {
        setCanResend(false);
        setResendTimer(30);
        setOtp(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
        // Show dev OTP in console for testing
        if (response.devOtp) {
          console.log('New OTP:', response.devOtp);
        }
      }
    } catch (err) {
      setError(err.message || 'OTP dobara nahi bheja gaya');
    } finally {
      setIsResending(false);
    }
  };

  const formatPhone = (phoneNumber) => {
    if (!phoneNumber) return '';
    return `+91 ${phoneNumber.slice(0, 5)} ${phoneNumber.slice(5)}`;
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.body}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardView}
        >
          <View style={styles.content}>
            <ScrollView
              contentContainerStyle={{ flexGrow: 1, minHeight: '100%', paddingBottom: 48 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Back Button */}
              <TouchableOpacity
                style={styles.backButton}
                onPress={() => router.back()}
              >
                <MaterialIcons name="arrow-back" size={24} color={Colors.light.white} />
              </TouchableOpacity>

              {/* Header Section */}
              <View style={styles.headerSection}>
                <View style={styles.iconContainer}>
                  <MaterialIcons name="sms" size={40} color={Colors.light.white} />
                </View>
                <Text style={styles.title}>Verify OTP</Text>
                <Text style={styles.subtitle}>
                  6 digit ka code yahan bheja hai:
                </Text>
                <Text style={styles.phoneNumber}>{formatPhone(phone)}</Text>
              </View>

              {/* OTP Form Section */}
              <View style={styles.formSection}>
                <View style={styles.card}>
                  {/* Dev OTP hint - only in development */}
                  {devOtp && (
                    <View style={styles.devHint}>
                      <MaterialIcons name="info" size={16} color={Colors.light.primary} />
                      <Text style={styles.devHintText}>Dev OTP: {devOtp}</Text>
                    </View>
                  )}

                  {/* Name input for new users */}
                  {isNewUser === 'true' && (
                    <View style={styles.nameInputContainer}>
                    <Text style={styles.nameLabel}>Your Name</Text>
                    <TextInput
                      style={styles.nameInput}
                      placeholder="Enter your name"
                      placeholderTextColor={Colors.light.placeholder}
                      value={name}
                      onChangeText={(text) => {
                        setName(text);
                        setError('');
                      }}
                      editable={!isLoading}
                    />
                  </View>
                )}

                {isNewUser === 'true' && (
                    <View style={styles.nameInputContainer}>
                    <Text style={styles.nameLabel}>Pharmacy Name *</Text>
                    <TextInput
                      style={styles.nameInput}
                      placeholder="Shree Tek Chand Pharma"
                      placeholderTextColor={Colors.light.placeholder}
                      value={shopName}
                      onChangeText={(text) => {
                        setShopName(text);
                        setError('');
                      }}
                      editable={!isLoading}
                    />
                  </View>
                )}

                {/* OTP Input */}
                <Text style={styles.otpLabel}>Enter OTP</Text>
                <View style={styles.otpContainer}>
                  {otp.map((digit, index) => (
                    <TextInput
                      key={index}
                      ref={(ref) => (inputRefs.current[index] = ref)}
                      style={[
                        styles.otpInput,
                        digit && styles.otpInputFilled,
                        error && styles.otpInputError,
                      ]}
                      value={digit}
                      onChangeText={(text) => handleOtpChange(text, index)}
                      onKeyPress={(e) => handleKeyPress(e, index)}
                      keyboardType="number-pad"
                      maxLength={1}
                      editable={!isLoading}
                      selectTextOnFocus
                    />
                  ))}
                </View>

                {error ? (
                  <View style={styles.errorContainer}>
                    <MaterialIcons name="error" size={16} color={Colors.light.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                {/* Verify Button */}
                <Pressable
                  style={({ pressed }) => [
                    styles.verifyButton,
                    pressed && styles.verifyButtonPressed,
                    isLoading && styles.verifyButtonDisabled
                  ]}
                  onPress={() => handleVerifyOtp()}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color={Colors.light.white} size="small" />
                  ) : (
                    <>
                      <Text style={styles.verifyButtonText}>Verify</Text>
                      <MaterialIcons name="check-circle" size={20} color={Colors.light.white} />
                    </>
                  )}
                </Pressable>

                {/* Resend OTP */}
                <View style={styles.resendContainer}>
                  <Text style={styles.resendText}>Code nahi mila? </Text>
                  {canResend ? (
                    <TouchableOpacity 
                      onPress={handleResendOtp}
                      disabled={isResending}
                    >
                      {isResending ? (
                        <ActivityIndicator size="small" color={Colors.light.primary} />
                      ) : (
                        <Text style={styles.resendLink}>Resend OTP</Text>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.timerText}>
                      Resend in {resendTimer}s
                    </Text>
                  )}
                </View>
              </View>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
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
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Platform.OS === 'ios' ? 0 : 16,
    borderWidth: 1,
    borderColor: Colors.light.onPrimaryTint,
  },
  headerSection: {
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 24,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.onPrimaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: Colors.light.onPrimaryTint,
  },
  title: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.white,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: FontSize.body,
    color: Colors.light.onPrimaryMuted,
    fontWeight: '500',
  },
  phoneNumber: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.white,
    marginTop: 4,
  },
  formSection: {
    flex: 1,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
  },
  devHint: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primaryLight,
    padding: 14,
    borderRadius: Radius.md,
    marginBottom: 20,
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  devHintText: {
    color: Colors.light.primary,
    fontSize: FontSize.body,
    fontWeight: '600',
  },
  nameInputContainer: {
    marginBottom: 20,
  },
  nameLabel: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginBottom: 8,
  },
  nameInput: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: FontSize.heading,
    color: Colors.light.text,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    fontWeight: '500',
  },
  otpLabel: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
    marginBottom: 12,
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  otpInput: {
    flex: 1,
    aspectRatio: 1,
    maxWidth: 52,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    fontSize: FontSize.title,
    fontWeight: '800',
    textAlign: 'center',
    textAlignVertical: 'center',
    paddingVertical: 0,
    color: Colors.light.text,
  },
  otpInputFilled: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryLight,
  },
  otpInputError: {
    borderColor: Colors.light.danger,
    backgroundColor: Colors.light.dangerLight,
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
  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
    paddingVertical: 14,
    marginTop: 24,
    gap: 8,
  },
  verifyButtonPressed: {
    backgroundColor: Colors.light.primaryDark,
  },
  verifyButtonDisabled: {
    backgroundColor: Colors.light.primaryDisabled,
  },
  verifyButtonText: {
    color: Colors.light.white,
    fontSize: FontSize.heading,
    fontWeight: '700',
  },
  resendContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  resendText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  resendLink: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  timerText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
}));