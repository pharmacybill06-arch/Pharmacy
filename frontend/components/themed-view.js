import { View } from 'react-native';
import { Colors } from '@/constants/theme';

export function ThemedView({ style, lightColor, darkColor, ...otherProps }) {
  const backgroundColor = lightColor || Colors.light.card;

  return <View style={[{ backgroundColor }, style]} {...otherProps} />;
}

export default ThemedView;
