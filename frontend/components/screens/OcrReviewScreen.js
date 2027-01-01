import React from 'react';
import { View, ScrollView, Pressable, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import Card from '@/components/ui/Card';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * OcrReviewScreen
 * Shows OCR extracted text with confidence score
 * IMPORTANT: Do not change OCR text data
 */
export default function OcrReviewScreen({
  extractedText,
  confidence = 92,
  onContinue,
  onEditManually,
  onBack,
  onCopyText,
}) {
  const insets = useSafeAreaInsets();
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar
          title="OCR Review"
          onBack={onBack}
        />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Status Pill */}
          <View style={styles.statusPill}>
            <MaterialIcons name="auto-awesome" size={16} color={Colors.light.primary} />
            <ThemedText style={styles.statusText}>
              AI Parsed • {confidence}% confidence
            </ThemedText>
          </View>

          {/* Extracted Text Card */}
          <Card style={styles.textCard}>
            {/* Header with Copy Button */}
            <View style={styles.cardHeader}>
              <ThemedText style={styles.cardTitle}>Extracted Text</ThemedText>
              <Pressable
                style={({ pressed }) => [
                  styles.copyButton,
                  pressed && styles.copyButtonPressed,
                ]}
                onPress={onCopyText}
              >
                <MaterialIcons name="content-copy" size={20} color={Colors.light.text} />
              </Pressable>
            </View>

            {/* Text Content */}
            <View style={styles.textContent}>
              <ScrollView
                style={styles.textScrollView}
                nestedScrollEnabled
                showsVerticalScrollIndicator={true}
              >
                <ThemedText style={styles.extractedText}>
                  {extractedText || 'No text extracted'}
                </ThemedText>
              </ScrollView>
            </View>
          </Card>

          {/* Bottom Spacer for Sticky Actions */}
          <View style={styles.bottomSpacer} />
        </ScrollView>

        {/* Sticky Bottom Actions */}
        <View style={[styles.stickyActions, { paddingBottom: 16 + insets.bottom }]}>
          <PrimaryButton
            title="Continue"
            icon="check"
            onPress={onContinue}
          />
          
          <View style={styles.buttonSpacer} />
          
          <SecondaryButton
            title="Edit Manually"
            icon="edit"
            onPress={onEditManually}
          />
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 160, // Space for sticky actions
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primaryLight,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignSelf: 'flex-start',
    marginBottom: 16,
  },
  statusText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.primary,
    marginLeft: 6,
  },
  textCard: {
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: FontSize.body,
    fontWeight: '800',
    color: Colors.light.text,
  },
  copyButton: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyButtonPressed: {
    opacity: 0.6,
  },
  textContent: {
    backgroundColor: Colors.light.lightGray,
    borderRadius: Radius.sm,
    padding: 12,
    minHeight: 200,
    maxHeight: 400,
  },
  textScrollView: {
    flex: 1,
  },
  extractedText: {
    fontSize: FontSize.body,
    fontWeight: '400',
    color: Colors.light.text,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  bottomSpacer: {
    height: 20,
  },
  stickyActions: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.light.card,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  buttonSpacer: {
    height: 10,
  },
}));
