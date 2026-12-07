import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * Empty block exactly as tall as the phone's bottom system bar (gesture pill or
 * Back/Home/Recents buttons). Put it as the last child of a bottom sheet so its
 * buttons never sit behind the navigation bar. Measured natively, so it is also
 * correct inside a Modal.
 */
export default function BottomInsetSpacer() {
  return <SafeAreaView edges={['bottom']} pointerEvents="none" />;
}
