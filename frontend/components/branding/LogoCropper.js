import React, { useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedText } from '@/components/themed-text';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import { Colors, FontSize, Radius } from '@/constants/theme';

const MAX_ZOOM = 10; // times the size at which the picture fills the square

/** Keep the picture over the square; a side smaller than the square stays centred. */
function place(pos, shown, frame) {
  return shown <= frame ? (frame - shown) / 2 : Math.min(0, Math.max(frame - shown, pos));
}

/**
 * Pick a square out of a picture: drag to move, two fingers or + / - to zoom.
 * onDone gets the square in fractions of the picture: x and size of its width, y of its height.
 */
export default function LogoCropper({ image, busy, onCancel, onDone }) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const frame = Math.round(Math.min(window.width - 32, window.height - insets.top - insets.bottom - 320, 420));
  const { width: W, height: H } = image;
  const fill = frame / Math.min(W, H);
  const min = frame / Math.max(W, H);
  const max = fill * MAX_ZOOM;

  const [view, setView] = useState(() => ({ scale: fill, x: place((frame - W * fill) / 2, W * fill, frame), y: place((frame - H * fill) / 2, H * fill, frame) }));
  const current = useRef(view);
  current.current = view;

  /** Zoom to `scale`, keeping the point fx,fy of the square where it is, then move by dx,dy. */
  const move = (from, scale, fx, fy, dx = 0, dy = 0) => {
    const s = Math.min(max, Math.max(min, scale));
    const k = s / from.scale;
    setView({
      scale: s,
      x: place(fx - (fx - from.x) * k + dx, W * s, frame),
      y: place(fy - (fy - from.y) * k + dy, H * s, frame),
    });
  };
  const moveRef = useRef(move);
  moveRef.current = move;

  const pan = useMemo(() => {
    let start = null; // { view, touches, x, y, gap }
    const read = (e) => {
      const t = e.nativeEvent.touches;
      const two = t.length > 1;
      return {
        touches: two ? 2 : 1,
        x: two ? (t[0].pageX + t[1].pageX) / 2 : t[0]?.pageX ?? e.nativeEvent.pageX,
        y: two ? (t[0].pageY + t[1].pageY) / 2 : t[0]?.pageY ?? e.nativeEvent.pageY,
        gap: two ? Math.max(1, Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY)) : 1,
      };
    };
    const begin = (e) => { start = { view: current.current, ...read(e) }; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: begin,
      onPanResponderMove: (e) => {
        const now = read(e);
        if (!start || now.touches !== start.touches) { begin(e); return; } // a finger came or went
        moveRef.current(start.view, start.view.scale * (now.gap / start.gap), frame / 2, frame / 2, now.x - start.x, now.y - start.y);
      },
    });
  }, [frame]);

  const zoom = (by) => move(view, view.scale * by, frame / 2, frame / 2);

  return (
    <Modal visible animationType="slide" onRequestClose={busy ? undefined : onCancel} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <ThemedText style={styles.title}>Crop Logo</ThemedText>
        <ThemedText style={styles.help}>Photo ko khiskayein aur zoom karein, taaki sirf logo box ke andar rahe.</ThemedText>

        <View style={styles.middle}>
          <View testID="crop-frame" style={[styles.frame, { width: frame, height: frame }]} {...pan.panHandlers}>
            <Image
              source={{ uri: image.uri }}
              // A very long picture is too big for the phone's graphics memory at full size
              resizeMethod="resize"
              resizeMode="stretch"
              style={{ position: 'absolute', left: view.x, top: view.y, width: W * view.scale, height: H * view.scale }}
            />
          </View>
          <View style={styles.zoomRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" style={styles.zoomBtn} onPress={() => zoom(1 / 1.3)}>
              <MaterialIcons name="remove" size={24} color={Colors.light.text} />
            </Pressable>
            <ThemedText style={styles.zoomText}>Zoom</ThemedText>
            <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" style={styles.zoomBtn} onPress={() => zoom(1.3)}>
              <MaterialIcons name="add" size={24} color={Colors.light.text} />
            </Pressable>
          </View>
        </View>

        <View style={styles.buttons}>
          <PrimaryButton
            title="Use This Logo"
            loading={busy}
            onPress={() => onDone({ x: -view.x / (W * view.scale), y: -view.y / (H * view.scale), size: frame / (W * view.scale) })}
          />
          <SecondaryButton title="Cancel" onPress={onCancel} disabled={busy} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.light.surface, paddingHorizontal: 16 },
  title: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.text },
  help: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 4 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  frame: { overflow: 'hidden', backgroundColor: Colors.light.white, borderWidth: 1, borderColor: Colors.light.borderStrong },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  zoomBtn: {
    width: 48, height: 48, borderRadius: Radius.sm, borderWidth: 1, borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.card, alignItems: 'center', justifyContent: 'center',
  },
  zoomText: { fontSize: FontSize.body, color: Colors.light.textMuted },
  buttons: { gap: 8 },
});
