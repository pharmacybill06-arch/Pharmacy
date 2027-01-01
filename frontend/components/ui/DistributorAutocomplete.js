import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, TextInput, ScrollView, Pressable, ActivityIndicator, Keyboard } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { distributorApi } from '@/services/api';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Debounce hook
 */
function useDebounce(value, delay) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);
    
    return () => clearTimeout(handler);
  }, [value, delay]);
  
  return debouncedValue;
}

/**
 * Autocomplete Suggestion Item
 */
const SuggestionItem = React.memo(({ item, onSelect, isSelected }) => (
  <Pressable
    style={[styles.suggestionItem, isSelected && styles.suggestionItemSelected]}
    onPress={() => onSelect(item)}
  >
    <View style={styles.avatarContainer}>
      <ThemedText style={styles.avatarText}>
        {item.name?.charAt(0)?.toUpperCase() || 'D'}
      </ThemedText>
    </View>
    <View style={styles.suggestionContent}>
      <ThemedText style={styles.suggestionName}>
        {item.name}
      </ThemedText>
      {item.gstin && (
        <ThemedText style={styles.suggestionGstin}>
          GSTIN: {item.gstin}
        </ThemedText>
      )}
      {item.phone && !item.gstin && (
        <ThemedText style={styles.suggestionGstin}>
          Ph: {item.phone}
        </ThemedText>
      )}
    </View>
    {item._count?.bills > 0 && (
      <View style={styles.billCountBadge}>
        <ThemedText style={styles.billCountText}>{item._count.bills} bills</ThemedText>
      </View>
    )}
  </Pressable>
));

SuggestionItem.displayName = 'SuggestionItem';

/**
 * Add New Distributor Item
 */
const AddNewItem = React.memo(({ query, onPress }) => (
  <Pressable style={styles.addNewItem} onPress={onPress}>
    <View style={styles.addNewIcon}>
      <MaterialIcons name="add" size={20} color={Colors.light.primary} />
    </View>
    <ThemedText style={styles.addNewText}>
      Add "{query}" as new distributor
    </ThemedText>
  </Pressable>
));

AddNewItem.displayName = 'AddNewItem';

/**
 * DistributorAutocomplete Component
 * Shows distributor suggestions while typing
 */
export default function DistributorAutocomplete({
  userId,
  value,
  onChangeText,
  onDistributorSelect,
  onAddNew,
  placeholder = 'Search or add distributor',
  style,
  inputStyle,
  disabled = false,
  selectedDistributor = null,
}) {
  const [query, setQuery] = useState(value || '');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef(null);
  
  const debouncedQuery = useDebounce(query, 300);

  // Search distributors when query changes
  useEffect(() => {
    const searchDistributors = async () => {
      if (!userId || debouncedQuery.length < 2) {
        setResults([]);
        setShowSuggestions(false);
        return;
      }
      
      setIsSearching(true);
      try {
        const response = await distributorApi.searchDistributors(userId, debouncedQuery);
        if (response.success) {
          setResults(response.data || []);
          setShowSuggestions(true);
        }
      } catch (error) {
        console.error('Distributor search error:', error);
        setResults([]);
      } finally {
        setIsSearching(false);
      }
    };
    
    searchDistributors();
  }, [debouncedQuery, userId]);

  // Sync external value with internal query
  useEffect(() => {
    if (value !== undefined && value !== query) {
      setQuery(value);
    }
  }, [value]);

  const handleTextChange = useCallback((text) => {
    setQuery(text);
    onChangeText?.(text);
    
    // Clear selection if user types something different
    if (selectedDistributor && text !== selectedDistributor.name) {
      onDistributorSelect?.(null);
    }
  }, [onChangeText, selectedDistributor, onDistributorSelect]);

  const handleDistributorSelect = useCallback((distributor) => {
    setQuery(distributor.name);
    onChangeText?.(distributor.name);
    onDistributorSelect?.(distributor);
    setShowSuggestions(false);
    setResults([]);
    Keyboard.dismiss();
  }, [onChangeText, onDistributorSelect]);

  const handleAddNew = useCallback(() => {
    onAddNew?.(query);
    setShowSuggestions(false);
    Keyboard.dismiss();
  }, [query, onAddNew]);

  const handleFocus = useCallback(() => {
    if (results.length > 0 && query?.length >= 2) {
      setShowSuggestions(true);
    }
  }, [results, query]);

  const handleBlur = useCallback(() => {
    // Delay hiding to allow tap on suggestion
    setTimeout(() => {
      setShowSuggestions(false);
    }, 200);
  }, []);

  return (
    <View style={[styles.container, style]}>
      <View style={styles.inputContainer}>
        <TextInput
          ref={inputRef}
          style={[styles.input, inputStyle, disabled && styles.inputDisabled]}
          value={query}
          onChangeText={handleTextChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          placeholderTextColor={Colors.light.placeholder}
          editable={!disabled}
        />
        {isSearching && (
          <ActivityIndicator 
            size="small" 
            color={Colors.light.primary} 
            style={styles.spinner}
          />
        )}
        {selectedDistributor && !isSearching && (
          <View style={styles.selectedIcon}>
            <MaterialIcons name="check-circle" size={20} color={Colors.light.success} />
          </View>
        )}
      </View>
      
      {/* Suggestions dropdown — a plain ScrollView, not a FlatList, since this is often
          nested inside a parent ScrollView (e.g. the bill-header edit modal) and a
          VirtualizedList in that position trips RN's "VirtualizedLists should never be
          nested inside plain ScrollViews" warning. Results are a short, capped list, so
          virtualization buys nothing here anyway. */}
      {showSuggestions && (
        <View style={styles.suggestionsContainer}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={styles.suggestionsList}
            nestedScrollEnabled
          >
            {results.map((item, index) => (
              <SuggestionItem
                key={item.id}
                item={item}
                onSelect={handleDistributorSelect}
                isSelected={index === selectedIndex}
              />
            ))}
            {results.length === 0 && !isSearching && query.length >= 2 && (
              <ThemedText style={styles.emptyText}>
                Koi distributor nahi mila
              </ThemedText>
            )}
            {query.length >= 2 && !isSearching && (
              <AddNewItem query={query} onPress={handleAddNew} />
            )}
          </ScrollView>
        </View>
      )}
      
      {/* Selected distributor info */}
      {selectedDistributor && (
        <View style={styles.selectedInfo}>
          <ThemedText style={styles.selectedLabel}>Selected:</ThemedText>
          <ThemedText style={styles.selectedName}>{selectedDistributor.name}</ThemedText>
          {selectedDistributor.gstin && (
            <ThemedText style={styles.selectedGstin}>GSTIN: {selectedDistributor.gstin}</ThemedText>
          )}
        </View>
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  container: {
    position: 'relative',
    zIndex: 100,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  inputDisabled: {
    backgroundColor: Colors.light.lightGray,
    color: Colors.light.textMuted,
  },
  spinner: {
    marginRight: 12,
  },
  selectedIcon: {
    marginRight: 12,
  },
  suggestionsContainer: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderTopWidth: 0,
    borderBottomLeftRadius: Radius.md,
    borderBottomRightRadius: Radius.md,
    maxHeight: 250,
    zIndex: 999,
  },
  suggestionsList: {
    maxHeight: 250,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
  },
  suggestionItemSelected: {
    backgroundColor: Colors.light.primaryLight,
  },
  avatarContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  suggestionContent: {
    flex: 1,
  },
  suggestionName: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  suggestionGstin: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  billCountBadge: {
    backgroundColor: Colors.light.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  billCountText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  addNewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  addNewIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  addNewText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.primary,
    flex: 1,
  },
  emptyText: {
    fontSize: FontSize.body,
    fontWeight: '500',
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingVertical: 16,
  },
  selectedInfo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 4,
    gap: 4,
  },
  selectedLabel: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  selectedName: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.success,
  },
  selectedGstin: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
  },
}));
