import React from 'react';
import { View, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * BillUploadScreen
 * Allows user to upload bill via gallery or camera
 * IMPORTANT: Keep existing upload/scan handlers exactly the same
 */
export default function BillUploadScreen({
  onPickImage,
  onTakePhoto,
  onPickFile,
  onPickPdf,
}) {
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar title="Scan Bill" />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header Section */}
          <View style={styles.headerSection}>
            <View style={styles.headerIconContainer}>
              <MaterialIcons name="description" size={24} color={Colors.light.primary} />
            </View>
            <ThemedText style={styles.headerTitle}>
              Upload Distributor Bill
            </ThemedText>
            <ThemedText style={styles.headerSubtitle}>
              Medicine, batch, qty aur expiry apne aap bhar jayenge
            </ThemedText>
          </View>

          {/* Main Upload Card with Visual Elements */}
          <Pressable
            style={({ pressed }) => [
              styles.uploadCard,
              pressed && styles.uploadCardPressed,
            ]}
            onPress={() => {
              console.log('[BillUploadScreen] Upload card pressed - opening gallery');
              onPickImage();
            }}
          >
            <View style={styles.uploadCardContent}>
              <View style={styles.uploadIconContainer}>
                <MaterialIcons name="cloud-upload" size={48} color={Colors.light.primary} />
              </View>
              <ThemedText style={styles.uploadTitle}>
                Bill Photos
              </ThemedText>
              <ThemedText style={styles.uploadSubtitle}>
                Ek ya zyada photo chunein (JPG, PNG)
              </ThemedText>
              <View style={styles.fileTypeHint}>
                <MaterialIcons name="check-circle" size={16} color={Colors.light.success} />
                <ThemedText style={styles.hintText}>Kai page ek saath chun sakte hain</ThemedText>
              </View>
            </View>
          </Pressable>

          {/* CTA Buttons */}
          <View style={styles.buttonsContainer}>
            <Pressable
              style={({ pressed }) => [
                styles.cameraButton,
                pressed && styles.cameraButtonPressed,
              ]}
              onPress={() => {
                console.log('[BillUploadScreen] Take Photo button pressed');
                onTakePhoto();
              }}
            >
              <MaterialIcons name="photo-camera" size={24} color={Colors.light.white} />
              <View style={styles.buttonTextContainer}>
                <ThemedText style={styles.buttonTitle}>Take Photo</ThemedText>
                <ThemedText style={styles.buttonSubtitle}>Ek ya zyada page</ThemedText>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.white} />
            </Pressable>
            
            <View style={styles.dividerContainer}>
              <View style={styles.divider} />
              <ThemedText style={styles.dividerText}>OR</ThemedText>
              <View style={styles.divider} />
            </View>
            
            <Pressable
              style={({ pressed }) => [
                styles.galleryButton,
                pressed && styles.galleryButtonPressed,
              ]}
              onPress={onPickImage}
            >
              <MaterialIcons name="image" size={24} color={Colors.light.primary} />
              <View style={styles.buttonTextContainer}>
                <ThemedText style={styles.galleryButtonTitle}>Choose from Gallery</ThemedText>
                <ThemedText style={styles.galleryButtonSubtitle}>Kai photo ek saath</ThemedText>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.primary} />
            </Pressable>

            <View style={styles.dividerContainer}>
              <View style={styles.divider} />
              <ThemedText style={styles.dividerText}>OR</ThemedText>
              <View style={styles.divider} />
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.galleryButton,
                pressed && styles.galleryButtonPressed,
              ]}
              onPress={onPickFile}
            >
              <MaterialIcons name="attach-file" size={24} color={Colors.light.primary} />
              <View style={styles.buttonTextContainer}>
                <ThemedText style={styles.galleryButtonTitle}>Import CSV / Excel</ThemedText>
                <ThemedText style={styles.galleryButtonSubtitle}>.csv ya .xlsx file</ThemedText>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.primary} />
            </Pressable>

            <View style={styles.dividerContainer}>
              <View style={styles.divider} />
              <ThemedText style={styles.dividerText}>OR</ThemedText>
              <View style={styles.divider} />
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.galleryButton,
                pressed && styles.galleryButtonPressed,
              ]}
              onPress={onPickPdf}
            >
              <MaterialIcons name="description" size={24} color={Colors.light.primary} />
              <View style={styles.buttonTextContainer}>
                <ThemedText style={styles.galleryButtonTitle}>Import PDF Bill</ThemedText>
                <ThemedText style={styles.galleryButtonSubtitle}>.pdf bill</ThemedText>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.primary} />
            </Pressable>
          </View>

          {/* Helper Text with Tips */}
          <View style={styles.tipsContainer}>
            <ThemedText style={styles.tipsTitle}>Tips</ThemedText>
            <View style={styles.tipItem}>
              <View style={styles.tipBullet} />
              <ThemedText style={styles.tipText}>Roshni achhi ho, bill par parchhai na pade</ThemedText>
            </View>
            <View style={styles.tipItem}>
              <View style={styles.tipBullet} />
              <ThemedText style={styles.tipText}>Bill seedha rakhein aur poora frame bharein</ThemedText>
            </View>
            <View style={styles.tipItem}>
              <View style={styles.tipBullet} />
              <ThemedText style={styles.tipText}>Saara text saaf dikhna chahiye</ThemedText>
            </View>
            <View style={styles.tipItem}>
              <View style={styles.tipBullet} />
              <ThemedText style={styles.tipText}>CSV/Excel ki pehli row me column ke naam hon</ThemedText>
            </View>
          </View>
        </ScrollView>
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
    paddingBottom: 32,
  },

  // Header Section
  headerSection: {
    alignItems: 'center',
    marginBottom: 16,
    paddingTop: 8,
  },
  headerIconContainer: {
    width: 48,
    height: 48,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  headerTitle: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  headerSubtitle: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    textAlign: 'center',
  },

  // Upload Card
  uploadCard: {
    width: '100%',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    marginBottom: 16,
  },
  uploadCardPressed: {
    backgroundColor: Colors.light.primaryLight,
    borderColor: Colors.light.primary,
  },
  uploadCardContent: {
    alignItems: 'center',
    width: '100%',
  },
  uploadIconContainer: {
    marginBottom: 16,
  },
  uploadTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 6,
  },
  uploadSubtitle: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginBottom: 12,
  },
  fileTypeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.successLight,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.md,
    marginTop: 8,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
  },
  hintText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.success,
  },

  // Buttons Container
  buttonsContainer: {
    width: '100%',
    marginBottom: 24,
  },
  cameraButton: {
    width: '100%',
    minHeight: 64,
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 16,
  },
  cameraButtonPressed: {
    backgroundColor: Colors.light.primaryDark,
  },
  buttonTextContainer: {
    flex: 1,
  },
  buttonTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.white,
  },
  buttonSubtitle: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.onPrimaryMuted,
    marginTop: 2,
  },

  // Divider
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 12,
    gap: 12,
  },
  divider: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.light.border,
  },
  dividerText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },

  // Gallery Button
  galleryButton: {
    width: '100%',
    minHeight: 64,
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 16,
  },
  galleryButtonPressed: {
    backgroundColor: Colors.light.primaryLight,
  },
  galleryButtonTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  galleryButtonSubtitle: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginTop: 2,
  },

  // Tips Container
  tipsContainer: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  tipsTitle: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 14,
  },
  tipItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
    gap: 10,
  },
  tipBullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.accent,
    marginTop: 6,
    flexShrink: 0,
  },
  tipText: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    flex: 1,
  },
}));
