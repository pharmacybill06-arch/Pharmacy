import React, { useState } from 'react';
import { View, Pressable } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Card from './Card';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * CollapsibleSection Component
 * Card with collapsible header
 */
export default function CollapsibleSection({
  title,
  icon,
  children,
  defaultExpanded = true,
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  return (
    <Card style={styles.card}>
      {/* Header */}
      <Pressable
        style={styles.header}
        onPress={() => setIsExpanded(!isExpanded)}
      >
        <View style={styles.headerLeft}>
          <View style={styles.iconContainer}>
            <MaterialIcons name={icon} size={20} color={Colors.light.primary} />
          </View>
          <ThemedText style={styles.title}>{title}</ThemedText>
        </View>
        <MaterialIcons
          name={isExpanded ? 'expand-less' : 'expand-more'}
          size={20}
          color={Colors.light.textMuted}
        />
      </Pressable>

      {/* Content */}
      {isExpanded && <View style={styles.content}>{children}</View>}
    </Card>
  );
}

const styles = themedStyles(() => ({
  card: {
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconContainer: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  title: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
  },
  content: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.light.lightGray,
  },
}));
