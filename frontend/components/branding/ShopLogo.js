import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { Colors, FontSize, Radius } from '@/constants/theme';
import { DEFAULT_THEME, THEMES } from '@/constants/brandThemes';
import { getFileUrl } from '@/services/api';

/**
 * The shop's logo. `onColor`: drawn on the shop's own colour (header), so the colours swap.
 * An uploaded logo that is missing or does not load turns into the initials logo.
 * Nothing is drawn for the "name only" style.
 */
export default function ShopLogo({ branding, size = 40, onColor = false }) {
  const [failedPath, setFailedPath] = useState(null);
  const { logoStyle, logoPath, initials } = branding;
  const theme = THEMES[branding.themeColor] || THEMES[DEFAULT_THEME];
  const fill = onColor ? Colors.light.white : theme.primary;
  const ink = onColor ? theme.primary : Colors.light.white;

  if (logoStyle === 'name') return null;
  if (logoStyle === 'upload' && logoPath && failedPath !== logoPath) {
    return (
      <Image
        source={{ uri: getFileUrl(logoPath) }}
        style={{ width: size, height: size, borderRadius: Radius.sm, backgroundColor: Colors.light.white }}
        resizeMode="contain"
        onError={() => setFailedPath(logoPath)}
        accessibilityLabel="Pharmacy logo"
      />
    );
  }

  const letters = Array.from(initials || '').length;
  const text = (scale) => (
    <Text allowFontScaling={false} numberOfLines={1} style={{ color: ink, fontWeight: '800', fontSize: size * scale * (letters > 2 ? 0.8 : 1) }}>
      {initials}
    </Text>
  );
  if (logoStyle === 'capsule') {
    const height = size * 0.8;
    return (
      <View style={[styles.capsule, { width: size * 1.7, height, borderRadius: height / 2, borderColor: fill, backgroundColor: onColor ? theme.primary : theme.tint }]}>
        <View style={[styles.centre, { width: '66%', backgroundColor: fill }]}>{text(0.44)}</View>
      </View>
    );
  }
  return <View style={[styles.centre, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill }]}>{text(0.46)}</View>;
}

/** Logo and name for a bar in the shop's colour. Long names wrap to two lines. */
export function ShopHeader({ branding }) {
  const long = branding.shopName.length > 22;
  return (
    <View style={styles.header}>
      <ShopLogo branding={branding} onColor />
      <ThemedText numberOfLines={2} style={[styles.name, long && styles.nameLong]}>{branding.shopName}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center' },
  capsule: { flexDirection: 'row', borderWidth: 2, overflow: 'hidden' },
  header: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, fontSize: FontSize.title, fontWeight: '800', color: Colors.light.white },
  nameLong: { fontSize: FontSize.heading },
});
