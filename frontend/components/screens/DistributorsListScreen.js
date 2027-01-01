import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  FlatList,
  TextInput,
  Pressable,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import PrimaryButton from '@/components/ui/PrimaryButton';
import { SkeletonList } from '@/components/ui/Skeleton';
import PressableScale from '@/components/ui/PressableScale';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Distributor List Item Component
 */
const DistributorListItem = React.memo(({ item, onPress }) => {
  const formatAmount = (amount) => {
    if (!amount) return '₹0';
    return `₹${parseFloat(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  };

  return (
    <PressableScale
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.distributorCard,
        pressed && styles.distributorCardPressed,
      ]}
    >
      <Card style={styles.distributorCardInner}>
        {/* Top Row: Name + Total Amount */}
        <View style={styles.cardHeader}>
          <View style={styles.nameContainer}>
            <View style={styles.avatarCircle}>
              <ThemedText style={styles.avatarText}>
                {(item.name || 'D').charAt(0).toUpperCase()}
              </ThemedText>
            </View>
            <View style={styles.nameDetails}>
              <ThemedText style={styles.distributorName}>
                {item.name}
              </ThemedText>
              {item.gstin && (
                <ThemedText style={styles.gstinText}>
                  GSTIN: {item.gstin}
                </ThemedText>
              )}
              <ThemedText style={styles.billCount}>
                {item.totalBills || 0} bills • {item.totalProducts || 0} products
              </ThemedText>
            </View>
          </View>
          <ThemedText style={styles.totalAmount}>{formatAmount(item.totalAmount)}</ThemedText>
        </View>

        {/* Bottom Row: Contact Info */}
        <View style={styles.cardFooter}>
          {item.phone && (
            <View style={styles.infoChip}>
              <MaterialIcons name="call" size={16} color={Colors.light.textMuted} />
              <ThemedText style={styles.infoText}>{item.phone}</ThemedText>
            </View>
          )}
          {item.address && (
            <View style={styles.infoChip}>
              <MaterialIcons name="location-on" size={16} color={Colors.light.textMuted} />
              <ThemedText style={styles.infoText}>
                {item.address.substring(0, 30)}
              </ThemedText>
            </View>
          )}
        </View>
      </Card>
    </PressableScale>
  );
});

DistributorListItem.displayName = 'DistributorListItem';

/**
 * Empty State Component
 */
const EmptyState = ({ onAddPress }) => (
  <View style={styles.emptyContainer}>
    <MaterialIcons name="business" size={48} color={Colors.light.textMuted} />
    <ThemedText style={styles.emptyText}>No Distributors Yet</ThemedText>
    <ThemedText style={styles.emptySubtext}>
      Pehla distributor jodein
    </ThemedText>
    <PrimaryButton
      title="Add Distributor"
      icon="add"
      onPress={onAddPress}
      style={styles.emptyButton}
    />
  </View>
);

/**
 * DistributorsListScreen
 * Shows all distributors with search and stats
 */
export default function DistributorsListScreen({
  distributors = [],
  onDistributorPress,
  onAddPress,
  onBack,
  onRefresh,
  loading = false,
  refreshing = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');

  // Filter distributors based on search query
  const filteredDistributors = useCallback(() => {
    if (!searchQuery.trim()) return distributors;
    
    const query = searchQuery.toLowerCase();
    return distributors.filter(
      (dist) =>
        dist.name?.toLowerCase().includes(query) ||
        dist.gstin?.toLowerCase().includes(query) ||
        dist.phone?.includes(query)
    );
  }, [distributors, searchQuery])();

  // Calculate totals
  const totalStats = {
    count: distributors.length,
    totalBills: distributors.reduce((sum, d) => sum + (d.totalBills || 0), 0),
    totalAmount: distributors.reduce((sum, d) => sum + (d.totalAmount || 0), 0),
    totalProducts: distributors.reduce((sum, d) => sum + (d.totalProducts || 0), 0),
  };

  const renderDistributor = useCallback(({ item }) => (
    <DistributorListItem item={item} onPress={onDistributorPress} />
  ), [onDistributorPress]);

  const keyExtractor = useCallback((item) => item.id, []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar 
          title="Distributors" 
          onBack={onBack}
          rightIcon="add"
          onRightPress={onAddPress}
        />

        {/* Stats Bar */}
        <View style={styles.statsBar}>
          <View style={styles.statItem}>
            <ThemedText style={styles.statValue}>{totalStats.count}</ThemedText>
            <ThemedText style={styles.statLabel}>Distributors</ThemedText>
          </View>
          <View style={styles.statItem}>
            <ThemedText style={styles.statValue}>{totalStats.totalBills}</ThemedText>
            <ThemedText style={styles.statLabel}>Total Bills</ThemedText>
          </View>
          <View style={styles.statItem}>
            <ThemedText style={styles.statValue}>{totalStats.totalProducts}</ThemedText>
            <ThemedText style={styles.statLabel}>Products</ThemedText>
          </View>
          <View style={styles.statItem}>
            <ThemedText style={styles.statValue}>
              ₹{(totalStats.totalAmount / 1000).toFixed(1)}K
            </ThemedText>
            <ThemedText style={styles.statLabel}>Total Value</ThemedText>
          </View>
        </View>

        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search distributors..."
              placeholderTextColor={Colors.light.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => setSearchQuery('')}>
                <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
              </Pressable>
            )}
          </View>
        </View>

        {/* Distributors List */}
        {loading && distributors.length === 0 ? (
          <SkeletonList rows={7} />
        ) : distributors.length === 0 ? (
          <EmptyState onAddPress={onAddPress} />
        ) : (
          <FlatList
            data={filteredDistributors}
            renderItem={renderDistributor}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[Colors.light.primary]}
                tintColor={Colors.light.primary}
              />
            }
            ListEmptyComponent={
              <View style={styles.noResultsContainer}>
                <MaterialIcons name="search" size={48} color={Colors.light.textMuted} />
                <ThemedText style={styles.noResultsText}>
                  Koi distributor nahi mila: "{searchQuery}"
                </ThemedText>
              </View>
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeArea: {
    flex: 1,
  },
  statsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    backgroundColor: Colors.light.card,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  statItem: { flexGrow: 1, alignItems: 'center' },
  statValue: {
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  statLabel: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  searchContainer: {
    padding: 16,
    backgroundColor: Colors.light.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: FontSize.body,
    color: Colors.light.text,
    fontWeight: '500',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
  },
  listContent: {
    padding: 16,
  },
  distributorCard: {
    marginBottom: 12,
  },
  distributorCardPressed: {
    opacity: 0.7,
  },
  distributorCardInner: {
    padding: 16,
    borderRadius: Radius.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  nameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  avatarText: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  nameDetails: {
    marginLeft: 12,
    flex: 1,
  },
  distributorName: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
  },
  gstinText: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  totalAmount: {
    marginLeft: 8,
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.success,
  },
  billCount: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 12,
    gap: 8,
  },
  infoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.lightGray,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    gap: 5,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  infoText: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyText: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 8,
  },
  emptyButton: {
    marginTop: 24,
  },
  noResultsContainer: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  noResultsText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginTop: 12,
  },
}));
