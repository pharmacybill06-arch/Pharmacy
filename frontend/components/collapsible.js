import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useState } from 'react';
import { LayoutAnimation, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Colors, FontSize } from '@/constants/theme';


export function Collapsible({ children, title }) {
  const [isOpen, setOpen] = useState(false);

  const toggleCollapsible = useCallback(() => {
    if (Platform.OS !== 'web') {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setOpen(!isOpen);
  }, [isOpen]);

  return (
    <View>
      <Pressable
        style={styles.heading}
        onPress={toggleCollapsible}>
        <MaterialIcons
          name={isOpen ? 'expand-more' : 'chevron-forward-outline'}
          size={20}
          color={Colors.light.text}
          style={{ marginRight: 8 }}
        />
        <Text style={styles.title}>{title}</Text>
      </Pressable>
      {isOpen && <View style={styles.content}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  title: {
    fontSize: FontSize.heading,
    fontWeight: '600',
    color: Colors.light.text,
  },
  content: {
    marginLeft: 24,
    marginBottom: 12,
  },
});
