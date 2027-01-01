import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AppBar from '@/components/ui/AppBar';
import FormInput from '@/components/ui/FormInput';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { brandingApi } from '@/services/api';
import { THEMES, cleanInitials, getBranding, makeInitials } from '@/constants/brandThemes';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';
import ShopLogo, { ShopHeader } from './ShopLogo';
import LogoCropper from './LogoCropper';

const MAX_BYTES = 2 * 1024 * 1024;
const READY_LOGOS = [
  { key: 'circle', label: 'Circle' },
  { key: 'capsule', label: 'Capsule' },
  { key: 'name', label: 'Only name' },
];

/** The shop's name, logo and colour. Also the optional second step of signup (?setup=1). */
export default function BrandingScreen() {
  const router = useRouter();
  const toast = useToast();
  const setup = useLocalSearchParams().setup === '1';
  const { user, updateUser } = useAuth();
  const saved = getBranding(user);

  const [form, setForm] = useState(() => ({
    shopName: user?.shopName || '',
    customInitials: saved.customInitials || '',
    address: saved.address || '',
    phone: saved.phone || '',
    drugLicence: saved.drugLicence || '',
    logoStyle: saved.logoStyle,
    logoPath: saved.logoPath,
    themeColor: saved.themeColor,
  }));
  const [nameError, setNameError] = useState(null);
  const [picked, setPicked] = useState(null); // picture waiting to be cropped
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = (changes) => setForm((f) => ({ ...f, ...changes }));
  const autoInitials = makeInitials(form.shopName || 'Pharmacy');
  const preview = {
    ...form,
    shopName: form.shopName.trim() || 'Pharmacy',
    initials: cleanInitials(form.customInitials) || autoInitials,
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const pickLogo = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return;
      const type = asset.mimeType === 'image/jpg' ? 'image/jpeg' : asset.mimeType;
      if (type && !['image/png', 'image/jpeg'].includes(type)) {
        toast.error('Sirf PNG ya JPG photo chalegi', 'Logo');
      } else if (asset.fileSize > MAX_BYTES) {
        toast.error('Photo 2 MB se badi hai. Chhoti photo chunein.', 'Logo');
      } else if (!asset.width || !asset.height) {
        toast.error('Ye photo nahi khul rahi. Doosri chunein.', 'Logo');
      } else {
        setPicked({ uri: asset.uri, file: asset.file, width: asset.width, height: asset.height, mimeType: type || 'image/jpeg' });
      }
    } catch (e) {
      console.warn('[Branding] Picker failed:', e.message);
      toast.error('Photo nahi khuli. Dobara try karein.', 'Logo');
    }
  };

  const uploadLogo = async (crop) => {
    setUploading(true);
    try {
      const { logoPath, suggestedColor } = await brandingApi.uploadLogo(user.id, picked, crop);
      set({ logoStyle: 'upload', logoPath, themeColor: suggestedColor });
      toast.success(`App ka colour ${THEMES[suggestedColor].label} chuna hai. Neeche se badal sakte hain.`, 'Logo ready');
    } catch (e) {
      // The logo chosen before (or the initials) stays
      toast.error(e.data?.error || 'Logo upload nahi hua. Internet dekh kar dobara try karein.', 'Logo');
    } finally {
      setUploading(false);
      setPicked(null);
    }
  };

  const save = async () => {
    if (!form.shopName.trim()) {
      setNameError('Pharmacy ka naam zaroori hai');
      toast.error('Pharmacy ka naam zaroori hai');
      return;
    }
    setSaving(true);
    try {
      const { branding } = await brandingApi.update(user.id, form);
      toast.success('Pharmacy Branding save ho gayi', 'Saved');
      leave();
      await updateUser({ shopName: branding.shopName, branding });
    } catch (e) {
      toast.error(e.message || 'Save nahi hua. Dobara try karein.');
    } finally {
      setSaving(false);
    }
  };

  const logoTile = (key, label, content, onPress) => {
    const active = form.logoStyle === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="radio"
        accessibilityLabel={`Logo ${label}`}
        accessibilityState={{ checked: active }}
        style={[styles.tile, active && styles.tileActive]}
        onPress={onPress}
      >
        <View style={styles.tileLogo}>{content}</View>
        <ThemedText style={styles.tileLabel}>{label}</ThemedText>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title={setup ? 'Set Up Pharmacy' : 'Pharmacy Branding'} onBack={setup ? undefined : leave} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.preview, { backgroundColor: THEMES[form.themeColor].primary }]}>
            <ShopHeader branding={preview} />
          </View>
          <ThemedText style={styles.help}>App ke upar aur har PDF me aisa dikhega.</ThemedText>

          <ThemedText style={styles.heading}>Pharmacy Details</ThemedText>
          <FormInput
            label="Pharmacy Name"
            required
            value={form.shopName}
            onChangeText={(shopName) => { set({ shopName: shopName.slice(0, 120) }); setNameError(null); }}
            placeholder="Shree Tek Chand Pharma"
            error={nameError}
          />
          <FormInput label="Address (optional)" value={form.address} onChangeText={(address) => set({ address: address.slice(0, 250) })} placeholder="Shop no., bazar, city" />
          <FormInput label="Phone (optional)" value={form.phone} onChangeText={(phone) => set({ phone: phone.slice(0, 40) })} placeholder="PDF me dikhne wala number" keyboardType="phone-pad" />
          <FormInput label="Drug Licence No. (optional)" value={form.drugLicence} onChangeText={(drugLicence) => set({ drugLicence: drugLicence.slice(0, 80) })} placeholder="20B / 21B number" />

          <ThemedText style={styles.heading}>Logo</ThemedText>
          <FormInput
            label="Initials (3 letters tak)"
            value={form.customInitials}
            onChangeText={(text) => set({ customInitials: cleanInitials(text) })}
            placeholder={autoInitials}
          />
          <View style={styles.tiles} accessibilityRole="radiogroup">
            {READY_LOGOS.map(({ key, label }) => logoTile(
              key,
              label,
              key === 'name'
                ? <ThemedText numberOfLines={2} style={[styles.tileName, { color: THEMES[form.themeColor].primary }]}>{preview.shopName}</ThemedText>
                : <ShopLogo branding={{ ...preview, logoStyle: key }} size={44} />,
              () => set({ logoStyle: key }),
            ))}
            {form.logoPath && logoTile('upload', 'My logo', <ShopLogo branding={{ ...preview, logoStyle: 'upload' }} size={48} />, () => set({ logoStyle: 'upload' }))}
          </View>
          <SecondaryButton title={form.logoPath ? 'Change My Logo' : 'Upload My Logo'} icon="file-upload" onPress={pickLogo} />
          <ThemedText style={styles.help}>PNG ya JPG, 2 MB tak</ThemedText>

          <ThemedText style={styles.heading}>App Colour</ThemedText>
          <View style={styles.colours} accessibilityRole="radiogroup">
            {Object.entries(THEMES).map(([key, theme]) => (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={`Colour ${theme.label}`}
                accessibilityState={{ checked: form.themeColor === key }}
                style={styles.colour}
                onPress={() => set({ themeColor: key })}
              >
                <View style={[styles.swatch, { backgroundColor: theme.primary }]}>
                  {form.themeColor === key && <MaterialIcons name="check" size={24} color={Colors.light.white} />}
                </View>
                <ThemedText style={styles.tileLabel}>{theme.label}</ThemedText>
              </Pressable>
            ))}
          </View>
          <ThemedText style={styles.help}>Expiry aur delete ke colours nahi badlenge.</ThemedText>

          <View style={styles.buttons}>
            <PrimaryButton title="Save" icon="check" onPress={save} loading={saving} />
            {setup && <SecondaryButton title="Skip for Now" onPress={leave} disabled={saving} />}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {picked && <LogoCropper image={picked} busy={uploading} onCancel={() => setPicked(null)} onDone={uploadLogo} />}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16, paddingBottom: 32 },
  preview: { flexDirection: 'row', borderRadius: Radius.md, padding: 16, minHeight: 72 },
  help: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 8 },
  heading: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginTop: 24, marginBottom: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  tile: {
    flexGrow: 1, flexBasis: '28%', alignItems: 'center', gap: 8, padding: 8, borderWidth: 2,
    borderColor: Colors.light.border, borderRadius: Radius.md, backgroundColor: Colors.light.card,
  },
  tileActive: { borderColor: Colors.light.primary, backgroundColor: Colors.light.primaryLight },
  tileLogo: { height: 52, alignItems: 'center', justifyContent: 'center' },
  tileName: { fontSize: FontSize.small, fontWeight: '800', textAlign: 'center' },
  tileLabel: { fontSize: FontSize.small, color: Colors.light.textMuted },
  colours: { flexDirection: 'row', justifyContent: 'space-between' },
  colour: { alignItems: 'center', gap: 4, minWidth: 56 },
  swatch: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  buttons: { gap: 8, marginTop: 24 },
}));
