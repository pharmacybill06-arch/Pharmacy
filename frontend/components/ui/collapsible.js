import { useState } from 'react';
import { StyleSheet, TouchableOpacity, Text, View } from 'react-native';

import { IconSymbol } from '@/components/ui/icon-symbol.js';
import { Colors, FontSize } from '@/constants/theme';

export function Collapsible({ children, title }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <View>
      <TouchableOpacity
        style={styles.heading}
        onPress={() => setIsOpen((value) => !value)}
        activeOpacity={0.8}>
        <IconSymbol
          name="chevron.right"
          size={20}
          weight="medium"
          color={Colors.light.textMuted}
          style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}
        />

        <Text style={styles.title}>{title}</Text>
      </TouchableOpacity>
      {isOpen && <View style={styles.content}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: FontSize.heading,
    fontWeight: '600',
    color: Colors.light.text,
  },
  content: {
    marginTop: 6,
    marginLeft: 24,
  },
});
