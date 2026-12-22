import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useStatusBar } from '@/hooks/use-status-bar';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * Reusable AppBar Component
 * White bar with the screen title, an optional back arrow and one optional action
 */
export default function AppBar({
  title,
  onBack,
  rightIcon,
  onRightPress,
}) {
  useStatusBar('dark');
  return (
    <View style={styles.appBar}>
      {onBack && (
        <Pressable
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.iconButtonPressed,
          ]}
          onPress={onBack}
        >
          <MaterialIcons name="chevron-left" size={24} color={Colors.light.text} />
        </Pressable>
      )}
      
      <ThemedText style={styles.title}>
        {title}
      </ThemedText>
      
      {rightIcon && (
        <Pressable
          style={({ pressed }) => [
            styles.rightIconButton,
            pressed && styles.iconButtonPressed,
          ]}
          onPress={onRightPress}
        >
          <MaterialIcons name={rightIcon} size={24} color={Colors.light.text} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  appBar: {
    minHeight: 60,
    paddingVertical: 8,
    backgroundColor: Colors.light.card,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
    marginRight: 4,
  },
  iconButtonPressed: {
    opacity: 0.6,
    backgroundColor: Colors.light.lightGray,
  },
  title: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.text,
    flex: 1,
  },
  rightIconButton: {
    width: 38,
    height: 38,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
});
