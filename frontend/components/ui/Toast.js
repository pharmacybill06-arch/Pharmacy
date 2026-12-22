import React, { useEffect, useRef } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  View,
  Pressable,
} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Colors, FontSize, Radius } from '@/constants/theme';

/**
 * Toast Component
 * 
 * @param {boolean} visible - Whether the toast is visible
 * @param {string} message - The message to display
 * @param {string} type - 'success' | 'error' | 'warning' | 'info'
 * @param {number} duration - How long to show the toast (ms)
 * @param {function} onHide - Callback when toast hides
 * @param {string} title - Optional title for the toast
 */
export default function Toast({
  visible,
  message,
  type = 'info',
  duration = 3000,
  onHide,
  title,
}) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();

      // Auto hide
      if (duration > 0) {
        const timer = setTimeout(() => {
          hideToast();
        }, duration);
        return () => clearTimeout(timer);
      }
    }
  }, [visible]);

  const hideToast = () => {
    Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => {
      onHide && onHide();
    });
  };

  const getTypeConfig = () => {
    switch (type) {
      case 'success':
        return {
          icon: 'check-circle',
          backgroundColor: Colors.light.successLight,
          borderColor: Colors.light.success,
          iconColor: Colors.light.success,
          textColor: Colors.light.success,
        };
      case 'error':
        return {
          icon: 'cancel',
          backgroundColor: Colors.light.dangerLight,
          borderColor: Colors.light.danger,
          iconColor: Colors.light.danger,
          textColor: Colors.light.danger,
        };
      case 'warning':
        return {
          icon: 'warning',
          backgroundColor: Colors.light.warningLight,
          borderColor: Colors.light.accent,
          iconColor: Colors.light.accent,
          textColor: Colors.light.warning,
        };
      case 'info':
      default:
        return {
          icon: 'info',
          backgroundColor: Colors.light.infoLight,
          borderColor: Colors.light.info,
          iconColor: Colors.light.info,
          textColor: Colors.light.info,
        };
    }
  };

  if (!visible) return null;

  const config = getTypeConfig();

  return (
    <Animated.View
      style={[
        styles.container,
        {
          opacity,
          backgroundColor: config.backgroundColor,
          borderColor: config.borderColor,
        },
      ]}
    >
      <Pressable style={styles.content} onPress={hideToast}>
        <View style={styles.iconContainer}>
          <MaterialIcons name={config.icon} size={24} color={config.iconColor} />
        </View>
        <View style={styles.textContainer}>
          {title && (
            <Text style={[styles.title, { color: config.textColor }]}>
              {title}
            </Text>
          )}
          <Text style={[styles.message, { color: config.textColor }]}>
            {message}
          </Text>
        </View>
        <Pressable onPress={hideToast} style={styles.closeButton}>
          <MaterialIcons name="close" size={20} color={config.iconColor} />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 50,
    left: 16,
    right: 16,
    borderRadius: Radius.md,
    borderWidth: 1,
    zIndex: 9999,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  iconContainer: {
    marginRight: 14,
  },
  textContainer: {
    flex: 1,
  },
  title: {
    fontSize: FontSize.body,
    fontWeight: '700',
    marginBottom: 3,
  },
  message: {
    fontSize: FontSize.body,
    fontWeight: '500',
  },
  closeButton: {
    padding: 4,
    marginLeft: 8,
  },
});
