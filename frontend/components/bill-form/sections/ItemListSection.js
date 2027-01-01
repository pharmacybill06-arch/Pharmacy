import { Collapsible } from '@/components/collapsible.js';
import ThemedText from '@/components/themed-text';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useState } from 'react';
import {
    Pressable,
    View
} from 'react-native';
import ItemRowEditor from '../ItemRowEditor';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

export default function ItemListSection({
  items,
  onUpdate,
}) {
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [removeDialog, setRemoveDialog] = useState({ visible: false, itemId: null });

  const addItem = () => {
    const newItem = {
      id: Date.now().toString(),
      name: '',
      quantity: 1,
      unit: 'tabs',
      rate: 0,
      gstPercent: 5,
    };
    onUpdate([...items, newItem]);
    setExpandedItemId(newItem.id);
  };

  const removeItem = (id) => {
    setRemoveDialog({ visible: true, itemId: id });
  };

  const confirmRemoveItem = () => {
    const id = removeDialog.itemId;
    onUpdate(items.filter((item) => item.id !== id));
    if (expandedItemId === id) {
      setExpandedItemId(null);
    }
    setRemoveDialog({ visible: false, itemId: null });
  };

  const cancelRemoveItem = () => {
    setRemoveDialog({ visible: false, itemId: null });
  };

  const updateItem = (id, updates) => {
    onUpdate(
      items.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  };

  const calculateItemTotal = (item) => {
    if (item.itemTotal !== undefined && item.itemTotal > 0) {
      return item.itemTotal;
    }
    const subtotal = item.quantity * item.rate;
    const afterDiscount = subtotal - (item.discount || 0);
    const gstAmount = (afterDiscount * item.gstPercent) / 100;
    return Math.round((afterDiscount + gstAmount) * 100) / 100;
  };

  return (
    <View style={styles.section}>
      <Collapsible title={`Items (${items.length})`}>
        <View style={styles.itemsContainer}>
          {items.length === 0 ? (
            <ThemedText style={styles.emptyText}>
              Abhi koi item nahi hai. "Add Item" dabayein. to start.
            </ThemedText>
          ) : (
            <View style={styles.itemsTable}>
              <View style={styles.tableHeader}>
                <ThemedText style={[styles.headerCell, { flex: 2 }]}>
                  Item
                </ThemedText>
                <ThemedText style={[styles.headerCell, { flex: 1 }]}>
                  Qty
                </ThemedText>
                <ThemedText style={[styles.headerCell, { flex: 1 }]}>
                  Rate
                </ThemedText>
                <ThemedText style={[styles.headerCell, { flex: 1 }]}>
                  Total
                </ThemedText>
              </View>

              {items.map((item, index) => {
                const itemTotal = calculateItemTotal(item);
                const isExpanded = expandedItemId === item.id;

                return (
                  <View key={item.id} style={styles.itemRow}>
                    <Pressable
                      style={[
                        styles.compactRow,
                        isExpanded && styles.compactRowExpanded,
                      ]}
                      onPress={() =>
                        setExpandedItemId(
                          isExpanded ? null : item.id
                        )
                      }
                    >
                      <View style={styles.compactContent}>
                        <ThemedText
                          style={[styles.cell, { flex: 2 }]}
                         
                        >
                          {item.name || `Item ${index + 1}`}
                        </ThemedText>
                        <ThemedText style={[styles.cell, { flex: 1 }]}>
                          {item.quantity} {item.unit}
                        </ThemedText>
                        <ThemedText style={[styles.cell, { flex: 1 }]}>
                          ₹{item.rate.toFixed(2)}
                        </ThemedText>
                        <ThemedText
                          style={[
                            styles.cell,
                            { flex: 1 },
                            styles.totalCell,
                          ]}
                        >
                          ₹{itemTotal.toFixed(2)}
                        </ThemedText>
                      </View>
                      <ThemedText style={styles.expandIcon}>
                        {isExpanded ? '▼' : '▶'}
                      </ThemedText>
                    </Pressable>

                    {isExpanded && (
                      <ItemRowEditor
                        item={item}
                        onUpdate={(updates) => updateItem(item.id, updates)}
                        onRemove={() => removeItem(item.id)}
                      />
                    )}
                  </View>
                );
              })}
            </View>
          )}

          <Pressable style={styles.addButton} onPress={addItem}>
            <ThemedText style={styles.addButtonText}>+ Add Item</ThemedText>
          </Pressable>
        </View>
      </Collapsible>

      {/* Confirm Dialog for Item Removal */}
      <ConfirmDialog
        visible={removeDialog.visible}
        title="Remove Item?"
        message="Ye item bill se hat jayega. Ye wapas nahi hoga."
        type="danger"
        confirmText="Remove"
        cancelText="Keep"
        onConfirm={confirmRemoveItem}
        onCancel={cancelRemoveItem}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  section: {
    marginBottom: 20,
  },
  itemsContainer: {
    paddingTop: 12,
    gap: 12,
  },
  emptyText: {
    textAlign: 'center',
    opacity: 0.6,
    paddingVertical: 20,
  },
  itemsTable: {
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    alignItems: 'center',
  },
  headerCell: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.textMuted,
  },
  itemRow: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  compactRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: Colors.light.card,
  },
  compactRowExpanded: {
    backgroundColor: Colors.light.surface,
  },
  compactContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cell: {
    fontSize: FontSize.body,
    color: Colors.light.text,
  },
  totalCell: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  expandIcon: {
    marginLeft: 8,
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
  addButton: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    alignItems: 'center',
    marginTop: 8,
  },
  addButtonText: {
    color: Colors.light.primary,
    fontWeight: '600',
    fontSize: FontSize.body,
  },
}));
