import { StyleSheet, Text } from 'react-native';
import { Colors, FontSize, themedStyles } from '@/constants/theme';

const LINE_HEIGHT_RATIO = 1.4;

/** App text. The line height follows the font size, so small text does not sit in tall lines. */
export function ThemedText({ style, lightColor, darkColor, type = 'default', ...rest }) {
  const flat = StyleSheet.flatten([styles[type] || styles.default, style]);

  return (
    <Text
      style={[
        { color: lightColor || Colors.light.text, lineHeight: Math.round(flat.fontSize * LINE_HEIGHT_RATIO) },
        flat,
      ]}
      {...rest}
    />
  );
}

const styles = themedStyles(() => ({
  default: { fontSize: FontSize.body },
  defaultSemiBold: { fontSize: FontSize.body, fontWeight: '600' },
  title: { fontSize: FontSize.title, fontWeight: '700' },
  subtitle: { fontSize: FontSize.heading, fontWeight: '700' },
  link: { fontSize: FontSize.body, color: Colors.light.primary },
}));

export default ThemedText;
