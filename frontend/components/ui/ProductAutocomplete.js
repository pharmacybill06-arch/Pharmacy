import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  FlatList,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Keyboard,
  Modal,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import BottomInsetSpacer from '@/components/ui/BottomInsetSpacer';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useProductSearch, useProductAutofill } from '@/hooks/useProducts';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Autocomplete Suggestion Item
 */
const SuggestionItem = React.memo(({ item, onSelect, isSelected }) => (
  <Pressable
    style={[styles.suggestionItem, isSelected && styles.suggestionItemSelected]}
    onPress={() => onSelect(item)}
  >
    <View style={styles.suggestionContent}>
      <ThemedText style={styles.suggestionName}>
        {item.name}
      </ThemedText>
      {item.manufacturer && (
        <ThemedText style={styles.suggestionManufacturer}>
          {item.manufacturer}
        </ThemedText>
      )}
    </View>
    <View style={styles.suggestionPrice}>
      {item.defaultRate && (
        <ThemedText style={styles.suggestionRate}>₹{item.defaultRate}</ThemedText>
      )}
      {item.usageCount > 0 && (
        <View style={styles.usageBadge}>
          <ThemedText style={styles.usageText}>{item.usageCount}×</ThemedText>
        </View>
      )}
    </View>
  </Pressable>
));

SuggestionItem.displayName = 'SuggestionItem';

/**
 * ProductAutocomplete Component
 * Shows product suggestions while typing
 */
export default function ProductAutocomplete({
  userId,
  value,
  onChangeText,
  onProductSelect,
  placeholder = 'Enter product name',
  style,
  inputStyle,
  disabled = false,
}) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef(null);
  
  const {
    query,
    results,
    isSearching,
    search,
    clearSearch,
  } = useProductSearch(userId, {
    debounceMs: 200,
    minChars: 2,
    maxResults: 8,
  });

  const { autofillFromProduct } = useProductAutofill();

  // Sync external value with internal query
  useEffect(() => {
    if (value !== query) {
      search(value);
    }
  }, [value]);

  // Show/hide suggestions based on results
  useEffect(() => {
    if (results.length > 0 && query.length >= 2) {
      setShowSuggestions(true);
      setSelectedIndex(-1);
    } else {
      setShowSuggestions(false);
    }
  }, [results, query]);

  const handleTextChange = useCallback((text) => {
    onChangeText?.(text);
    search(text);
  }, [onChangeText, search]);

  const handleProductSelect = useCallback((product) => {
    const autofillData = autofillFromProduct(product);
    
    // Update the text field with product name
    onChangeText?.(product.name);
    
    // Notify parent about selection with autofill data
    onProductSelect?.(product, autofillData);
    
    // Hide suggestions and clear search
    setShowSuggestions(false);
    clearSearch();
    
    // Dismiss keyboard
    Keyboard.dismiss();
  }, [onChangeText, onProductSelect, autofillFromProduct, clearSearch]);

  const handleFocus = useCallback(() => {
    if (results.length > 0 && value?.length >= 2) {
      setShowSuggestions(true);
    }
  }, [results, value]);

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
          value={value}
          onChangeText={handleTextChange}
          placeholder={placeholder}
          placeholderTextColor={Colors.light.placeholder}
          onFocus={handleFocus}
          onBlur={handleBlur}
          editable={!disabled}
          autoCapitalize="words"
          autoCorrect={false}
        />
        {isSearching && (
          <ActivityIndicator
            size="small"
            color={Colors.light.icon}
            style={styles.loader}
          />
        )}
      </View>

      {/* Suggestions Dropdown */}
      {showSuggestions && results.length > 0 && (
        <View style={styles.suggestionsContainer}>
          <View style={styles.suggestionsHeader}>
            <MaterialIcons name="search" size={16} color={Colors.light.textMuted} />
            <ThemedText style={styles.suggestionsTitle}>
              Suggestions ({results.length})
            </ThemedText>
          </View>
          {/* A plain ScrollView, not a FlatList — this dropdown is often nested inside a
              parent ScrollView (e.g. bill-item edit modals), and a VirtualizedList in
              that position trips RN's "VirtualizedLists should never be nested inside
              plain ScrollViews" warning. Suggestions are capped at a handful of items,
              so virtualization buys nothing here anyway. */}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.suggestionsList}
            nestedScrollEnabled
          >
            {results.map((item, index) => (
              <SuggestionItem
                key={item.id}
                item={item}
                onSelect={handleProductSelect}
                isSelected={index === selectedIndex}
              />
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

/**
 * ProductAutocompleteModal Component
 * Full-screen modal version for better mobile UX
 */
export function ProductAutocompleteModal({
  visible,
  onClose,
  userId,
  onProductSelect,
  initialValue = '',
}) {
  const [value, setValue] = useState(initialValue);
  
  const {
    results,
    isSearching,
    search,
    clearSearch,
  } = useProductSearch(userId, {
    debounceMs: 150,
    minChars: 1,
    maxResults: 20,
  });

  const { autofillFromProduct } = useProductAutofill();

  useEffect(() => {
    if (visible) {
      setValue(initialValue);
      search(initialValue);
    } else {
      clearSearch();
    }
  }, [visible, initialValue]);

  const handleTextChange = useCallback((text) => {
    setValue(text);
    search(text);
  }, [search]);

  const handleSelect = useCallback((product) => {
    const autofillData = autofillFromProduct(product);
    onProductSelect?.(product, autofillData);
    onClose();
  }, [onProductSelect, autofillFromProduct, onClose]);

  const handleCreateNew = useCallback(() => {
    // Pass the current value as a new product
    onProductSelect?.({ name: value, isNew: true }, { name: value });
    onClose();
  }, [value, onProductSelect, onClose]);

  const renderItem = useCallback(({ item }) => (
    <Pressable
      style={styles.modalItem}
      onPress={() => handleSelect(item)}
    >
      <View style={styles.modalItemContent}>
        <ThemedText style={styles.modalItemName}>{item.name}</ThemedText>
        {item.manufacturer && (
          <ThemedText style={styles.modalItemSub}>{item.manufacturer}</ThemedText>
        )}
      </View>
      <View style={styles.modalItemRight}>
        {item.defaultRate && (
          <ThemedText style={styles.modalItemRate}>₹{item.defaultRate}</ThemedText>
        )}
        <MaterialIcons name="chevron-right" size={16} color={Colors.light.iconMuted} />
      </View>
    </Pressable>
  ), [handleSelect]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.modalContainer}>
        {/* Header */}
        <View style={styles.modalHeader}>
          <Pressable style={styles.modalCloseBtn} onPress={onClose}>
            <MaterialIcons name="close" size={24} color={Colors.light.text} />
          </Pressable>
          <ThemedText style={styles.modalTitle}>Select Product</ThemedText>
          <View style={styles.modalCloseBtn} />
        </View>

        {/* Search Input */}
        <View style={styles.modalSearchContainer}>
          <MaterialIcons name="search" size={20} color={Colors.light.textMuted} />
          <TextInput
            style={styles.modalSearchInput}
            value={value}
            onChangeText={handleTextChange}
            placeholder="Search products..."
            placeholderTextColor={Colors.light.placeholder}
            autoFocus
            autoCapitalize="words"
            autoCorrect={false}
          />
          {isSearching && (
            <ActivityIndicator size="small" color={Colors.light.icon} />
          )}
          {value.length > 0 && !isSearching && (
            <Pressable onPress={() => handleTextChange('')}>
              <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
            </Pressable>
          )}
        </View>

        {/* Results List */}
        <FlatList
          data={results}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.modalList}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            value.length > 0 && (
              <Pressable style={styles.createNewItem} onPress={handleCreateNew}>
                <MaterialIcons name="add-circle" size={24} color={Colors.light.primary} />
                <View style={styles.createNewContent}>
                  <ThemedText style={styles.createNewText}>
                    Use "{value}"
                  </ThemedText>
                  <ThemedText style={styles.createNewSub}>
                    Naya product banega
                  </ThemedText>
                </View>
              </Pressable>
            )
          }
          ListEmptyComponent={
            value.length >= 2 && !isSearching && (
              <View style={styles.emptyResults}>
                <MaterialIcons name="search" size={48} color={Colors.light.textMuted} />
                <ThemedText style={styles.emptyText}>
                  Koi product nahi mila: "{value}"
                </ThemedText>
              </View>
            )
          }
        />
        <BottomInsetSpacer />
      </View>
    </Modal>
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
  },
  input: {
    flex: 1,
    backgroundColor: Colors.light.lightGray,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  inputDisabled: {
    backgroundColor: Colors.light.surface,
    color: Colors.light.textMuted,
  },
  loader: {
    position: 'absolute',
    right: 12,
  },
  suggestionsContainer: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    marginTop: 4,
    maxHeight: 280,
    zIndex: 1000,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  suggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
    gap: 6,
  },
  suggestionsTitle: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  suggestionsList: {
    maxHeight: 240,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.surface,
  },
  suggestionItemSelected: {
    backgroundColor: Colors.light.primaryLight,
  },
  suggestionContent: {
    flex: 1,
  },
  suggestionName: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  suggestionManufacturer: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 1,
  },
  suggestionPrice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  suggestionRate: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.success,
  },
  usageBadge: {
    backgroundColor: Colors.light.lightGray,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  usageText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  
  // Modal styles
  modalContainer: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.light.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
  },
  modalCloseBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalSearchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.lightGray,
    gap: 10,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: FontSize.heading,
    color: Colors.light.text,
    fontWeight: '500',
  },
  modalList: {
    padding: 12,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    padding: 14,
    borderRadius: Radius.md,
    marginBottom: 8,
  },
  modalItemContent: {
    flex: 1,
  },
  modalItemName: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.text,
  },
  modalItemSub: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  modalItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalItemRate: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.success,
  },
  createNewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primaryLight,
    padding: 14,
    borderRadius: Radius.sm,
    marginBottom: 12,
    gap: 12,
  },
  createNewContent: {
    flex: 1,
  },
  createNewText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  createNewSub: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  emptyResults: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginTop: 12,
    textAlign: 'center',
  },
}));
