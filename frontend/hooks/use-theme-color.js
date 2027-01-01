import { Colors } from '@/constants/theme';

// Light theme colors only - no theme switching
const LIGHT_COLORS = {
  text: '#11181C',
  background: '#fff',
  get tint() { return Colors.light.primary; },
  icon: '#687076',
  tabIconDefault: '#687076',
  get tabIconSelected() { return Colors.light.primary; },
};

export function useThemeColor(props, colorName) {
  const colorFromProps = props['light'];
  if (colorFromProps) {
    return colorFromProps;
  }
  return LIGHT_COLORS[colorName] || '#fff';
}
