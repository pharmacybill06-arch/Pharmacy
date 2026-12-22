import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import DateField from '@/components/ui/DateField';
import { useEnrichedProductList, useProductCRUD } from '@/hooks/useProducts';
import { productApi, distributorApi } from '@/services/api';
import { ddmmyyyyToIso } from '@/utils/dateFormat';
import { useToast } from '@/contexts/ToastContext';
import { useRouter } from 'expo-router';
import { Colors, FontSize, Radius } from '@/constants/theme';
import { getExpiryColors, NO_DATE_LABEL } from '@/utils/expiryStatus';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Batch row — used inside an expanded product card
 */
function BatchRow({ batch, onReturn }) {
  const color = getExpiryColors(batch.daysLeft).accent;
  const canReturn = !!onReturn && !!batch.batchId && !batch.isArchived && Number(batch.quantity) > 0;
  return (
    <View style={[styles.batchRow, batch.isArchived && styles.batchRowArchived]}>
      <View style={styles.batchRowTop}>
        <ThemedText style={[styles.batchNumber, batch.matchedSearch && styles.batchNumberHighlight]}>
          Batch {batch.batchNumber || '—'}
        </ThemedText>
        {batch.isArchived && (
          <View style={styles.archivedTag}>
            <ThemedText style={styles.archivedTagText}>Archived</ThemedText>
          </View>
        )}
      </View>
      <View style={styles.batchRowMeta}>
        <ThemedText style={styles.batchMetaText}>Qty {batch.quantity ?? '—'}</ThemedText>
        <ThemedText style={styles.batchMetaDot}>·</ThemedText>
        {batch.daysLeft !== null ? (
          <ThemedText style={[styles.batchMetaText, { color }]}>
            Exp: {batch.expiryDate} · {batch.daysLeft}d left
          </ThemedText>
        ) : (
          <ThemedText style={[styles.batchMetaText, { color }]}>
            {batch.expiryDate ? `Exp: ${batch.expiryDate}` : NO_DATE_LABEL}
          </ThemedText>
        )}
      </View>
      <View style={styles.batchRowMeta}>
        <ThemedText style={styles.batchMetaTextMuted}>
          {batch.distributorName || 'Unknown distributor'}
        </ThemedText>
        {batch.invoiceNumber && (
          <>
            <ThemedText style={styles.batchMetaDot}>·</ThemedText>
            <ThemedText style={styles.batchMetaTextMuted}>
              Inv #{batch.invoiceNumber}{batch.invoiceDate ? ` · ${batch.invoiceDate}` : ''}
            </ThemedText>
          </>
        )}
      </View>
      {canReturn && (
        <Pressable onPress={() => onReturn(batch)} hitSlop={6} style={styles.returnBatchBtn}>
          <MaterialIcons name="assignment-return" size={16} color={Colors.light.primary} />
          <ThemedText style={styles.returnBatchText}>Return this batch</ThemedText>
        </Pressable>
      )}
    </View>
  );
}

/**
 * Product card — new redesigned layout with expand-in-place batch list
 */
const ProductCard = React.memo(({ item, expanded, onToggleExpand, onEdit, onLongPress, onSell, onIdentify, onReturnBatch, mergeMode, selected, onToggleSelect }) => {
  const color = getExpiryColors(item.daysToEarliestExpiry).accent;
  const searchMatch = item.batches.find((b) => b.matchedSearch);

  return (
    <Card style={[styles.productCardInner, mergeMode && selected && styles.productCardSelected]} noPadding>
      <Pressable
        onPress={() => (mergeMode ? onToggleSelect(item) : onToggleExpand(item.id))}
        onLongPress={() => !mergeMode && onLongPress(item)}
        style={({ pressed }) => pressed && styles.pressedOverlay}
      >
        <View style={styles.cardTopRow}>
          {mergeMode && (
            <MaterialIcons
              name={selected ? 'check-box' : 'check-box-outline-blank'}
              size={24}
              color={selected ? Colors.light.primary : Colors.light.iconMuted}
              style={styles.mergeCheckbox}
            />
          )}
          <View style={styles.cardTextCol}>
            <ThemedText style={styles.productName}>
              {item.name}
            </ThemedText>
            {item.daysToEarliestExpiry !== null ? (
              <ThemedText style={[styles.expiryLine, { color }]}>
                Exp: {item.earliestExpiry} · {item.daysToEarliestExpiry}d left
              </ThemedText>
            ) : (
              <ThemedText style={[styles.expiryLine, { color }]}>
                {item.earliestExpiry ? `Exp: ${item.earliestExpiry}` : NO_DATE_LABEL}
              </ThemedText>
            )}
            <ThemedText style={styles.distributorLine}>
              {item.distributors.length === 1
                ? item.distributors[0]
                : item.distributors.length > 1
                ? `${item.distributors.length} distributors`
                : 'No distributor on record'}
            </ThemedText>
            {searchMatch && (
              <View style={styles.matchTag}>
                <ThemedText style={styles.matchTagText}>
                  Invoice #{searchMatch.invoiceNumber} · {searchMatch.distributorName} · {searchMatch.invoiceDate || ''}
                </ThemedText>
              </View>
            )}
          </View>
          <View style={styles.cardRightCol}>
            <View style={styles.batchBadge}>
              <ThemedText style={styles.batchBadgeText}>{item.batchCount}</ThemedText>
              <ThemedText style={styles.batchBadgeLabel}>batch{item.batchCount === 1 ? '' : 'es'}</ThemedText>
            </View>
          </View>
        </View>
        {!mergeMode && (
          <View style={styles.cardActions}>
            {/* Sell straight from the list — the counter path is never more than a tap away */}
            <Pressable onPress={() => onSell?.(item)} hitSlop={4} style={styles.cardActionButton}>
              <MaterialIcons name="shopping-cart" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.cardActionText}>Sell</ThemedText>
            </Pressable>
            {/* "What is this?" — for products auto-created from a garbled OCR name */}
            <Pressable onPress={() => onIdentify?.(item)} hitSlop={4} style={styles.cardActionButton}>
              <MaterialIcons name="auto-awesome" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.cardActionText}>Identify</ThemedText>
            </Pressable>
            <Pressable onPress={() => onEdit(item)} hitSlop={4} style={styles.cardActionButton}>
              <MaterialIcons name="edit" size={16} color={Colors.light.primary} />
              <ThemedText style={styles.cardActionText}>Edit</ThemedText>
            </Pressable>
            <MaterialIcons
              name={expanded ? 'expand-less' : 'expand-more'}
              size={24}
              color={Colors.light.iconMuted}
              style={styles.cardChevron}
            />
          </View>
        )}
      </Pressable>

      {expanded && !mergeMode && (
        <View style={styles.batchListContainer}>
          {item.batches.map((b, idx) => (
            <BatchRow key={`${b.billId}-${idx}`} batch={b} onReturn={(batch) => onReturnBatch?.(item, batch)} />
          ))}
        </View>
      )}
    </Card>
  );
});

ProductCard.displayName = 'ProductCard';

/**
 * Month-year picker modal (no native picker exists in this app — built inline)
 */
function ExpiryMonthModal({ visible, value, onClose, onSelect }) {
  const now = new Date();
  const [year, setYear] = useState(() => {
    if (value) {
      const [, y] = value.split('-');
      return Number(y);
    }
    return now.getFullYear();
  });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Expiring in</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
            </Pressable>
          </View>
          <View style={styles.yearStepper}>
            <Pressable onPress={() => setYear((y) => y - 1)} hitSlop={8}>
              <MaterialIcons name="chevron-left" size={20} color={Colors.light.primary} />
            </Pressable>
            <ThemedText style={styles.yearText}>{year}</ThemedText>
            <Pressable onPress={() => setYear((y) => y + 1)} hitSlop={8}>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.primary} />
            </Pressable>
          </View>
          <View style={styles.monthGrid}>
            {MONTH_NAMES.map((name, idx) => {
              const mm = String(idx + 1).padStart(2, '0');
              const key = `${mm}-${year}`;
              const isSelected = value === key;
              return (
                <Pressable
                  key={key}
                  style={[styles.monthCell, isSelected && styles.monthCellSelected]}
                  onPress={() => {
                    onSelect(key);
                    onClose();
                  }}
                >
                  <ThemedText style={[styles.monthCellText, isSelected && styles.monthCellTextSelected]}>
                    {name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          {value && (
            <Pressable
              style={styles.modalClearButton}
              onPress={() => {
                onSelect(null);
                onClose();
              }}
            >
              <ThemedText style={styles.modalClearButtonText}>Clear</ThemedText>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Received-on date range modal
 */
function ReceivedRangeModal({ visible, from, to, onClose, onApply }) {
  const [fromLocal, setFromLocal] = useState(from || '');
  const [toLocal, setToLocal] = useState(to || '');

  useEffect(() => {
    if (visible) {
      setFromLocal(from || '');
      setToLocal(to || '');
    }
  }, [visible, from, to]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalKeyboardView} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.modalOverlay} onPress={onClose}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Received on</ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
              </Pressable>
            </View>
            <DateField label="From" value={fromLocal} onChange={setFromLocal} />
            <DateField label="To" value={toLocal} onChange={setToLocal} />
            <View style={styles.modalActionRow}>
              <Pressable
                style={styles.modalClearButton}
                onPress={() => {
                  onApply(null, null);
                  onClose();
                }}
              >
                <ThemedText style={styles.modalClearButtonText}>Clear</ThemedText>
              </Pressable>
              <Pressable
                style={styles.modalApplyButton}
                onPress={() => {
                  onApply(ddmmyyyyToIso(fromLocal), ddmmyyyyToIso(toLocal));
                  onClose();
                }}
              >
                <ThemedText style={styles.modalApplyButtonText}>Apply</ThemedText>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Distributor multi-select modal
 */
function DistributorModal({ visible, distributors, selectedIds, onClose, onApply }) {
  const [localSelected, setLocalSelected] = useState(selectedIds);

  useEffect(() => {
    if (visible) setLocalSelected(selectedIds);
  }, [visible, selectedIds]);

  const toggle = (id) => {
    setLocalSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Distributor</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
            </Pressable>
          </View>
          <ScrollView style={styles.distributorList}>
            {distributors.map((d) => {
              const isSelected = localSelected.includes(d.id);
              return (
                <Pressable key={d.id} style={styles.distributorRow} onPress={() => toggle(d.id)}>
                  <MaterialIcons
                    name={isSelected ? 'check-box' : 'check-box-outline-blank'}
                    size={20}
                    color={isSelected ? Colors.light.primary : Colors.light.iconMuted}
                  />
                  <ThemedText style={styles.distributorRowText}>
                    {d.name}
                  </ThemedText>
                </Pressable>
              );
            })}
            {distributors.length === 0 && (
              <ThemedText style={styles.noDistributorsText}>No Distributors Yet</ThemedText>
            )}
          </ScrollView>
          <View style={styles.modalActionRow}>
            <Pressable
              style={styles.modalClearButton}
              onPress={() => {
                onApply([]);
                onClose();
              }}
            >
              <ThemedText style={styles.modalClearButtonText}>Clear</ThemedText>
            </Pressable>
            <Pressable
              style={styles.modalApplyButton}
              onPress={() => {
                onApply(localSelected);
                onClose();
              }}
            >
              <ThemedText style={styles.modalApplyButtonText}>Apply</ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Merge confirmation — pick which of the two selected products survives.
 * The other is archived (never deleted); its batches move to the survivor.
 */
function MergeConfirmModal({ visible, products, onClose, onConfirm, isMerging }) {
  const [survivorId, setSurvivorId] = useState(null);

  useEffect(() => {
    if (visible && products.length === 2) {
      // Default to whichever has more batches — usually the more "established" entry
      const preferred = products[0].batchCount >= products[1].batchCount ? products[0] : products[1];
      setSurvivorId(preferred.id);
    }
  }, [visible, products]);

  if (products.length !== 2) return null;
  const duplicate = products.find((p) => p.id !== survivorId);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Merge Products</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
            </Pressable>
          </View>
          <ThemedText style={styles.mergeHint}>Kaunsa rakhna hai?</ThemedText>

          {products.map((p) => {
            const isSurvivor = p.id === survivorId;
            return (
              <Pressable
                key={p.id}
                style={[styles.mergeOptionRow, isSurvivor && styles.mergeOptionRowSelected]}
                onPress={() => setSurvivorId(p.id)}
              >
                <MaterialIcons
                  name={isSurvivor ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={isSurvivor ? Colors.light.primary : Colors.light.iconMuted}
                />
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.mergeOptionName} numberOfLines={2}>{p.name}</ThemedText>
                  <ThemedText style={styles.mergeOptionMeta}>
                    {p.batchCount} batch{p.batchCount === 1 ? '' : 'es'}
                  </ThemedText>
                </View>
                {isSurvivor && (
                  <View style={styles.mergeKeepTag}>
                    <ThemedText style={styles.mergeKeepTagText}>Keep</ThemedText>
                  </View>
                )}
              </Pressable>
            );
          })}

          <View style={styles.mergeWarningBox}>
            <MaterialIcons name="info" size={16} color={Colors.light.warning} />
            <ThemedText style={styles.mergeWarningText}>
              "{duplicate?.name}" archive hoga, delete nahi. Uske batch aur kharid ka
              record us product me chala jayega jo aap rakhenge.
            </ThemedText>
          </View>

          <View style={styles.modalActionRow}>
            <Pressable style={styles.modalClearButton} onPress={onClose} disabled={isMerging}>
              <ThemedText style={styles.modalClearButtonText}>Cancel</ThemedText>
            </Pressable>
            <Pressable
              style={styles.modalApplyButton}
              onPress={() => onConfirm(survivorId, duplicate.id)}
              disabled={isMerging}
            >
              <ThemedText style={styles.modalApplyButtonText}>
                {isMerging ? 'Merging…' : 'Merge'}
              </ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const VERDICT_STYLES = {
  match: { icon: 'check-circle', color: Colors.light.success, bg: Colors.light.successLight, title: 'Ye product shayad pehle se hai' },
  unsure: { icon: 'help', color: Colors.light.warning, bg: Colors.light.warningLight, title: 'Milte julte products, aap dekh lein' },
  new: { icon: 'add-circle', color: Colors.light.info, bg: Colors.light.infoLight, title: 'Ye nayi medicine lagti hai' },
};

/**
 * "What is this product?" — AI identification for a catalog entry that was auto-created
 * from a distributor invoice's OCR text (see productIdentifyService on the backend).
 * When OCR misreads a medicine name, syncProductsFromBillItems finds no catalog match and
 * creates a brand-new product, so the pharmacy ends up with a ghost entry like
 * "DURENGE 500 MG TAB" for a drug it has always stocked under its real name.
 *
 * The AI only ever suggests. From here the pharmacist either merges the ghost into the
 * real product, or confirms it is new — optionally accepting the corrected spelling and
 * the salt/manufacturer the AI filled in. Nothing happens without a tap.
 */
function IdentifyProductModal({ visible, product, result, isLoading, error, isApplying, onClose, onMerge, onSaveAsNew }) {
  if (!product) return null;

  const ai = result?.ai;
  const verdict = ai ? VERDICT_STYLES[ai.verdict] || VERDICT_STYLES.unsure : null;
  const correctedName =
    ai?.likelyRealName && ai.likelyRealName.toLowerCase() !== product.name.toLowerCase()
      ? ai.likelyRealName
      : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <ThemedText style={styles.modalTitle}>Identify Product</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={24} color={Colors.light.textMuted} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <ThemedText style={styles.identifySubject} numberOfLines={3}>{product.name}</ThemedText>

            {isLoading && (
              <View style={styles.identifyLoading}>
                <ActivityIndicator size="small" color={Colors.light.primary} />
                <ThemedText style={styles.identifyLoadingText}>
                  Aapki list aur purane bills se mila rahe hain…
                </ThemedText>
              </View>
            )}

            {!!error && !isLoading && (
              <View style={styles.identifyErrorBox}>
                <MaterialIcons name="error" size={16} color={Colors.light.danger} />
                <ThemedText style={styles.identifyErrorText}>{error}</ThemedText>
              </View>
            )}

            {ai && !isLoading && (
              <>
                <View style={[styles.verdictBanner, { backgroundColor: verdict.bg }]}>
                  <MaterialIcons name={verdict.icon} size={20} color={verdict.color} />
                  <ThemedText style={[styles.verdictTitle, { color: verdict.color }]}>{verdict.title}</ThemedText>
                </View>

                {!!ai.reasoning && <ThemedText style={styles.aiReasoning}>{ai.reasoning}</ThemedText>}

                {ai.matches.length > 0 && (
                  <>
                    <ThemedText style={styles.identifySectionLabel}>
                      {ai.matches.length === 1 ? 'Suggested match' : 'Suggested matches'}
                    </ThemedText>
                    {ai.matches.map((match) => (
                      <View key={match.productId} style={styles.matchRow}>
                        <View style={styles.matchRowTop}>
                          <ThemedText style={styles.matchName} numberOfLines={2}>{match.name}</ThemedText>
                          <View
                            style={[
                              styles.confidenceBadge,
                              { backgroundColor: match.confidence >= 0.7 ? Colors.light.successLight : Colors.light.warningLight },
                            ]}
                          >
                            <ThemedText
                              style={[
                                styles.confidenceBadgeText,
                                { color: match.confidence >= 0.7 ? Colors.light.success : Colors.light.warning },
                              ]}
                            >
                              {Math.round(match.confidence * 100)}%
                            </ThemedText>
                          </View>
                        </View>
                        <ThemedText style={styles.matchMeta}>
                          {[match.manufacturer, match.salt, `stock ${match.stock}`].filter(Boolean).join(' · ')}
                        </ThemedText>
                        {!!match.reason && <ThemedText style={styles.matchReason}>{match.reason}</ThemedText>}
                        <Pressable
                          style={styles.mergeIntoButton}
                          onPress={() => onMerge(match)}
                          disabled={isApplying}
                        >
                          <MaterialIcons name="call-merge" size={16} color={Colors.light.primary} />
                          <ThemedText style={styles.mergeIntoButtonText}>
                            {isApplying ? 'Merging…' : `Merge into "${match.name}"`}
                          </ThemedText>
                        </Pressable>
                      </View>
                    ))}
                  </>
                )}

                {/* The AI's corrected spelling would collide with a different catalog entry —
                    that entry IS the product, so offer the merge rather than a failing rename. */}
                {result.nameCollision && (
                  <View style={styles.collisionBox}>
                    <MaterialIcons name="info" size={16} color={Colors.light.warning} />
                    <View style={{ flex: 1 }}>
                      <ThemedText style={styles.collisionText}>
                        "{result.nameCollision.name}" naam ka product pehle se hai. Isi me merge karein.
                      </ThemedText>
                      <Pressable
                        style={styles.collisionMergeButton}
                        onPress={() => onMerge({ productId: result.nameCollision.id, name: result.nameCollision.name })}
                        disabled={isApplying}
                      >
                        <ThemedText style={styles.collisionMergeButtonText}>
                          Merge into "{result.nameCollision.name}"
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>
                )}

                <ThemedText style={styles.identifySectionLabel}>Or keep it separate</ThemedText>
                {(correctedName || ai.salt || ai.manufacturer) && !result.nameCollision ? (
                  <View style={styles.suggestionBox}>
                    <ThemedText style={styles.suggestionIntro}>Save karne par ye jaankari bhi bhar jayegi:</ThemedText>
                    {!!correctedName && (
                      <ThemedText style={styles.suggestionLine}>
                        Name: <ThemedText style={styles.suggestionValue}>{correctedName}</ThemedText>
                      </ThemedText>
                    )}
                    {!!ai.salt && (
                      <ThemedText style={styles.suggestionLine}>
                        Salt: <ThemedText style={styles.suggestionValue}>{ai.salt}</ThemedText>
                      </ThemedText>
                    )}
                    {!!ai.manufacturer && (
                      <ThemedText style={styles.suggestionLine}>
                        Manufacturer: <ThemedText style={styles.suggestionValue}>{ai.manufacturer}</ThemedText>
                      </ThemedText>
                    )}
                  </View>
                ) : (
                  <ThemedText style={styles.identifyHint}>
                    "{product.name}" jaisa hai waisa hi rahega, batch aur stock bhi.
                  </ThemedText>
                )}

                <Pressable
                  style={styles.saveAsNewButton}
                  onPress={() => onSaveAsNew({ name: correctedName, salt: ai.salt, manufacturer: ai.manufacturer })}
                  disabled={isApplying}
                >
                  <MaterialIcons name="bookmark-border" size={16} color={Colors.light.primary} />
                  <ThemedText style={styles.saveAsNewButtonText}>
                    {isApplying
                      ? 'Saving…'
                      : correctedName && !result.nameCollision
                      ? 'Save as a new product (corrected)'
                      : 'Save as a new product'}
                  </ThemedText>
                </Pressable>

                <ThemedText style={styles.aiFootnote}>
                  AI ka sujhav hai, catalog ke {result.candidatesConsidered} naam aur purane bill dekh kar. Merge se
                  pehle asli pack se milayein.
                </ThemedText>
              </>
            )}
          </ScrollView>

          <View style={styles.modalActionRow}>
            <Pressable style={styles.modalClearButton} onPress={onClose} disabled={isApplying}>
              <ThemedText style={styles.modalClearButtonText}>Close</ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Empty State
 */
const EmptyState = ({ hasActiveFilters, onClearFilters, onAddPress }) => (
  <View style={styles.emptyContainer}>
    <View style={styles.emptyIconContainer}>
      <MaterialIcons name="inventory-2" size={48} color={Colors.light.textMuted} />
    </View>
    <ThemedText style={styles.emptyTitle}>
      {hasActiveFilters ? 'No Products Found' : 'No Products Yet'}
    </ThemedText>
    {hasActiveFilters ? (
      <Pressable style={styles.emptyAddButton} onPress={onClearFilters}>
        <ThemedText style={styles.emptyAddButtonText}>Clear Filters</ThemedText>
      </Pressable>
    ) : (
      <>
        <ThemedText style={styles.emptySubtitle}>
          Bill save karne par products apne aap jud jate hain. Khud bhi jod sakte hain.
        </ThemedText>
        <Pressable style={styles.emptyAddButton} onPress={onAddPress}>
          <MaterialIcons name="add" size={20} color={Colors.light.white} />
          <ThemedText style={styles.emptyAddButtonText}>Add Product</ThemedText>
        </Pressable>
      </>
    )}
  </View>
);

/**
 * ProductsListScreen
 * Batch-aware product list: search across name/batch/invoice, distributor +
 * expiry-month + received-date filters, FEFO sort, expand-in-place batch view.
 */
export default function ProductsListScreen({ userId, onBack, onProductPress, onAddPress, onSellPress, refreshKey = 0 }) {
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteDialog, setDeleteDialog] = useState({ visible: false, product: null });
  const [expandedId, setExpandedId] = useState(null);
  const [distributorModalVisible, setDistributorModalVisible] = useState(false);
  const [monthModalVisible, setMonthModalVisible] = useState(false);
  const [rangeModalVisible, setRangeModalVisible] = useState(false);
  const [distributors, setDistributors] = useState([]);

  // Merge Products tool
  const [mergeMode, setMergeMode] = useState(false);
  const [mergeSelection, setMergeSelection] = useState([]); // up to 2 product objects
  const [mergeConfirmVisible, setMergeConfirmVisible] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [mergeCandidateCount, setMergeCandidateCount] = useState(0);

  // "What is this product?" — AI identification for OCR-created catalog entries
  const [identify, setIdentify] = useState({
    visible: false,
    product: null,
    result: null,
    isLoading: false,
    error: null,
    isApplying: false,
  });

  const {
    products,
    pagination,
    distributorIds,
    setDistributorIds,
    expiryMonth,
    setExpiryMonth,
    receivedFrom,
    receivedTo,
    setReceivedRange,
    sort,
    setSort,
    activeFilterCount,
    clearAllFilters,
    isLoading,
    isRefreshing,
    error,
    refresh,
    loadMore,
    updateSearch,
  } = useEnrichedProductList(userId);

  const { deleteProduct, isLoading: isDeleting } = useProductCRUD(userId);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      updateSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, updateSearch]);

  // Fetch distributor options once
  useEffect(() => {
    if (!userId) return;
    distributorApi.getDistributors(userId).then((res) => {
      setDistributors(res.distributors || []);
    }).catch(() => {});
  }, [userId, refreshKey]);

  // Fresh stock when the caller asks for it (first load is done by the hook)
  useEffect(() => {
    if (refreshKey > 0) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  // Heuristic duplicate-name suggestions — surfaced as a banner nudging toward Merge mode,
  // never auto-merged
  useEffect(() => {
    if (!userId) return;
    productApi.getMergeCandidates(userId).then((res) => {
      setMergeCandidateCount(res.suggestions?.length || 0);
    }).catch(() => {});
  }, [userId, products.length]);

  const distributorNameById = useMemo(
    () => new Map(distributors.map((d) => [d.id, d.name])),
    [distributors]
  );

  const handleToggleExpand = useCallback((id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const handleEdit = useCallback(async (item) => {
    try {
      const res = await productApi.getProductById(userId, item.id);
      onProductPress?.(res.product);
    } catch (err) {
      toast.error('Product ki jaankari load nahi hui.');
    }
  }, [userId, onProductPress]);

  const handleLongPress = useCallback((product) => {
    setDeleteDialog({ visible: true, product });
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    const product = deleteDialog.product;
    setDeleteDialog({ visible: false, product: null });
    try {
      await deleteProduct(product.id);
      refresh();
    } catch (err) {
      toast.error('Product delete nahi hua. Dobara try karein.');
    }
  }, [deleteDialog.product, deleteProduct, refresh]);

  const toggleMergeMode = useCallback(() => {
    setMergeMode((prev) => !prev);
    setMergeSelection([]);
    setExpandedId(null);
  }, []);

  const handleToggleSelect = useCallback((product) => {
    setMergeSelection((prev) => {
      const already = prev.find((p) => p.id === product.id);
      if (already) return prev.filter((p) => p.id !== product.id);
      if (prev.length >= 2) return [prev[1], product]; // rolling selection — keep it to 2
      return [...prev, product];
    });
  }, []);

  const handleMergeConfirm = useCallback(async (survivorId, duplicateId) => {
    setIsMerging(true);
    try {
      await productApi.mergeProducts(userId, survivorId, duplicateId);
      setMergeConfirmVisible(false);
      setMergeMode(false);
      setMergeSelection([]);
      refresh();
      toast.success('Duplicate product merge ho gaya.');
    } catch (err) {
      toast.error(err.message || 'Merge nahi hua. Dobara try karein.');
    } finally {
      setIsMerging(false);
    }
  }, [userId, refresh]);

  const handleIdentify = useCallback(async (product) => {
    setIdentify({ visible: true, product, result: null, isLoading: true, error: null, isApplying: false });
    try {
      const res = await productApi.identifyProduct(userId, product.id);
      setIdentify((prev) => (prev.product?.id === product.id ? { ...prev, result: res, isLoading: false } : prev));
    } catch (err) {
      setIdentify((prev) =>
        prev.product?.id === product.id
          ? { ...prev, isLoading: false, error: err.message || 'Abhi ye product pehchana nahi gaya.' }
          : prev
      );
    }
  }, [userId]);

  // The OCR ghost is always the duplicate; the established catalog entry survives.
  const handleIdentifyMerge = useCallback(async (match) => {
    const ghost = identify.product;
    setIdentify((prev) => ({ ...prev, isApplying: true }));
    try {
      await productApi.mergeProducts(userId, match.productId, ghost.id);
      setIdentify({ visible: false, product: null, result: null, isLoading: false, error: null, isApplying: false });
      refresh();
      toast.success(`"${ghost.name}" ab "${match.name}" me merge ho gaya.`);
    } catch (err) {
      setIdentify((prev) => ({ ...prev, isApplying: false }));
      toast.error(err.message || 'Merge nahi hua. Dobara try karein.');
    }
  }, [identify.product, userId, refresh]);

  const handleIdentifySaveAsNew = useCallback(async ({ name, salt, manufacturer }) => {
    const product = identify.product;
    const updates = {};
    if (name) updates.name = name;
    if (salt) updates.salt = salt;
    if (manufacturer) updates.manufacturer = manufacturer;

    // Nothing the AI could add — the product is already saved and correct as it stands.
    if (Object.keys(updates).length === 0) {
      setIdentify({ visible: false, product: null, result: null, isLoading: false, error: null, isApplying: false });
      toast.success(`"${product.name}" alag product rahega.`);
      return;
    }

    setIdentify((prev) => ({ ...prev, isApplying: true }));
    try {
      await productApi.updateProduct(userId, product.id, updates);
      setIdentify({ visible: false, product: null, result: null, isLoading: false, error: null, isApplying: false });
      refresh();
      toast.success(`"${updates.name || product.name}" naam se save ho gaya.`);
    } catch (err) {
      setIdentify((prev) => ({ ...prev, isApplying: false }));
      toast.error(err.message || 'Product save nahi hua. Dobara try karein.');
    }
  }, [identify.product, userId, refresh]);

  const closeIdentify = useCallback(() => {
    setIdentify({ visible: false, product: null, result: null, isLoading: false, error: null, isApplying: false });
  }, []);

  // "Return this batch" -> Purchase Return screen with product + batch (+ its distributor) filled in
  const handleReturnBatch = useCallback(
    (product, batch) => {
      const params = { view: 'new', productId: product.id, batchId: batch.batchId };
      if (batch.distributorId) params.distributorId = batch.distributorId;
      router.push({ pathname: '/purchase-returns', params });
    },
    [router]
  );

  const renderItem = useCallback(
    ({ item }) => (
      <ProductCard
        item={item}
        expanded={expandedId === item.id}
        onToggleExpand={handleToggleExpand}
        onEdit={handleEdit}
        onLongPress={handleLongPress}
        onSell={onSellPress}
        onIdentify={handleIdentify}
        onReturnBatch={handleReturnBatch}
        mergeMode={mergeMode}
        selected={!!mergeSelection.find((p) => p.id === item.id)}
        onToggleSelect={handleToggleSelect}
      />
    ),
    [expandedId, handleToggleExpand, handleEdit, handleLongPress, onSellPress, handleIdentify, handleReturnBatch, mergeMode, mergeSelection, handleToggleSelect]
  );

  const keyExtractor = useCallback((item) => item.id, []);

  const renderFooter = useCallback(() => {
    if (!pagination.hasMore) return null;
    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={Colors.light.primary} />
      </View>
    );
  }, [pagination.hasMore]);

  const hasActiveFilters = activeFilterCount > 0 || !!searchQuery;

  const ListEmptyComponent = useCallback(
    () => (
      <EmptyState
        hasActiveFilters={hasActiveFilters}
        onClearFilters={() => {
          setSearchQuery('');
          clearAllFilters();
        }}
        onAddPress={onAddPress}
      />
    ),
    [hasActiveFilters, clearAllFilters, onAddPress]
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <AppBar title="Products" onBack={onBack} rightIcon="add" onRightPress={onAddPress} />

        <View style={styles.content}>
          {/* Search Bar */}
          <View style={styles.searchBar}>
            <MaterialIcons name="search" size={20} color={Colors.light.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Name, batch or invoice"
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

          {/* Filter chip row */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow} contentContainerStyle={styles.filterRowContent}>
            <Pressable
              style={[styles.filterChip, distributorIds.length > 0 && styles.filterChipActive]}
              onPress={() => setDistributorModalVisible(true)}
            >
              <ThemedText style={[styles.filterChipText, distributorIds.length > 0 && styles.filterChipTextActive]}>
                Distributor{distributorIds.length > 0 ? ` (${distributorIds.length})` : ''}
              </ThemedText>
            </Pressable>
            <Pressable
              style={[styles.filterChip, expiryMonth && styles.filterChipActive]}
              onPress={() => setMonthModalVisible(true)}
            >
              <ThemedText style={[styles.filterChipText, expiryMonth && styles.filterChipTextActive]}>
                Expiring in{expiryMonth ? `: ${expiryMonth}` : ''}
              </ThemedText>
            </Pressable>
            <Pressable
              style={[styles.filterChip, (receivedFrom || receivedTo) && styles.filterChipActive]}
              onPress={() => setRangeModalVisible(true)}
            >
              <ThemedText style={[styles.filterChipText, (receivedFrom || receivedTo) && styles.filterChipTextActive]}>
                Received on
              </ThemedText>
            </Pressable>
            <View style={styles.filterDivider} />
            <Pressable style={[styles.sortChip, sort === 'fefo' && styles.sortChipActive]} onPress={() => setSort('fefo')}>
              <ThemedText style={[styles.sortChipText, sort === 'fefo' && styles.sortChipTextActive]}>Earliest expiry</ThemedText>
            </Pressable>
            <Pressable style={[styles.sortChip, sort === 'name' && styles.sortChipActive]} onPress={() => setSort('name')}>
              <ThemedText style={[styles.sortChipText, sort === 'name' && styles.sortChipTextActive]}>A-Z</ThemedText>
            </Pressable>
          </ScrollView>

          {/* Active filter chips */}
          {(distributorIds.length > 0 || expiryMonth || receivedFrom || receivedTo) && (
            <View style={styles.activeChipsRow}>
              {distributorIds.map((id) => (
                <Pressable
                  key={id}
                  style={styles.activeChip}
                  onPress={() => setDistributorIds(distributorIds.filter((x) => x !== id))}
                >
                  <ThemedText style={styles.activeChipText}>
                    {distributorNameById.get(id) || id}
                  </ThemedText>
                  <MaterialIcons name="close" size={16} color={Colors.light.primary} />
                </Pressable>
              ))}
              {expiryMonth && (
                <Pressable style={styles.activeChip} onPress={() => setExpiryMonth(null)}>
                  <ThemedText style={styles.activeChipText}>Exp {expiryMonth}</ThemedText>
                  <MaterialIcons name="close" size={16} color={Colors.light.primary} />
                </Pressable>
              )}
              {(receivedFrom || receivedTo) && (
                <Pressable style={styles.activeChip} onPress={() => setReceivedRange(null, null)}>
                  <ThemedText style={styles.activeChipText}>Received range</ThemedText>
                  <MaterialIcons name="close" size={16} color={Colors.light.primary} />
                </Pressable>
              )}
              {activeFilterCount >= 2 && (
                <Pressable style={styles.clearAllChip} onPress={clearAllFilters}>
                  <ThemedText style={styles.clearAllChipText}>Clear all</ThemedText>
                </Pressable>
              )}
            </View>
          )}

          {/* Stats Bar */}
          <View style={styles.statsBar}>
            <ThemedText style={styles.statsText}>
              {pagination.total} {pagination.total === 1 ? 'product' : 'products'}
            </ThemedText>
            <Pressable onPress={toggleMergeMode} style={styles.mergeToggle} hitSlop={6}>
              <MaterialIcons name="call-merge" size={16} color={mergeMode ? Colors.light.primary : Colors.light.textMuted} />
              <ThemedText style={[styles.mergeToggleText, mergeMode && styles.mergeToggleTextActive]}>
                {mergeMode ? 'Cancel merge' : 'Merge duplicates'}
              </ThemedText>
            </Pressable>
          </View>

          {!mergeMode && mergeCandidateCount > 0 && (
            <Pressable style={styles.duplicateBanner} onPress={toggleMergeMode}>
              <MaterialIcons name="error-outline" size={16} color={Colors.light.warning} />
              <ThemedText style={styles.duplicateBannerText}>
                {mergeCandidateCount} possible duplicate {mergeCandidateCount === 1 ? 'pair' : 'pairs'} mile, dekhne ke liye tap karein
              </ThemedText>
              <MaterialIcons name="chevron-right" size={16} color={Colors.light.warning} />
            </Pressable>
          )}

          {mergeMode && (
            <View style={styles.mergeModeHint}>
              <ThemedText style={styles.mergeModeHintText}>
                Ek hi dawa ke 2 products chunein ({mergeSelection.length}/2)
              </ThemedText>
            </View>
          )}

          {error && (
            <View style={styles.errorContainer}>
              <MaterialIcons name="error" size={24} color={Colors.light.danger} />
              <ThemedText style={styles.errorText}>{error}</ThemedText>
              <Pressable style={styles.retryButton} onPress={refresh}>
                <ThemedText style={styles.retryText}>Retry</ThemedText>
              </Pressable>
            </View>
          )}

          <FlatList
            style={styles.productList}
            data={products}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={!isLoading ? ListEmptyComponent : null}
            ListFooterComponent={renderFooter}
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            refreshControl={
              <RefreshControl refreshing={isRefreshing} onRefresh={refresh} colors={[Colors.light.primary]} tintColor={Colors.light.primary} />
            }
          />
        </View>

        {mergeMode && mergeSelection.length === 2 && (
          <View style={[styles.mergeActionBar, { bottom: 16 + insets.bottom }]}>
            <ThemedText style={styles.mergeActionBarText}>
              {mergeSelection[0].name} + {mergeSelection[1].name}
            </ThemedText>
            <Pressable style={styles.mergeActionButton} onPress={() => setMergeConfirmVisible(true)}>
              <ThemedText style={styles.mergeActionButtonText}>Merge</ThemedText>
            </Pressable>
          </View>
        )}

        <MergeConfirmModal
          visible={mergeConfirmVisible}
          products={mergeSelection}
          onClose={() => setMergeConfirmVisible(false)}
          onConfirm={handleMergeConfirm}
          isMerging={isMerging}
        />

        <IdentifyProductModal
          visible={identify.visible}
          product={identify.product}
          result={identify.result}
          isLoading={identify.isLoading}
          error={identify.error}
          isApplying={identify.isApplying}
          onClose={closeIdentify}
          onMerge={handleIdentifyMerge}
          onSaveAsNew={handleIdentifySaveAsNew}
        />

        <ConfirmDialog
          visible={deleteDialog.visible}
          title="Delete Product"
          message={`"${deleteDialog.product?.name}" delete karein? Ye wapas nahi hoga.`}
          type="danger"
          confirmText={isDeleting ? 'Deleting...' : 'Delete'}
          cancelText="Cancel"
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteDialog({ visible: false, product: null })}
        />

        <DistributorModal
          visible={distributorModalVisible}
          distributors={distributors}
          selectedIds={distributorIds}
          onClose={() => setDistributorModalVisible(false)}
          onApply={setDistributorIds}
        />
        <ExpiryMonthModal
          visible={monthModalVisible}
          value={expiryMonth}
          onClose={() => setMonthModalVisible(false)}
          onSelect={setExpiryMonth}
        />
        <ReceivedRangeModal
          visible={rangeModalVisible}
          from={receivedFrom}
          to={receivedTo}
          onClose={() => setRangeModalVisible(false)}
          onApply={setReceivedRange}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  returnBatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  returnBatchText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },
  container: { flex: 1, backgroundColor: Colors.light.surface },
  safeArea: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.light.border,
    flexShrink: 0,
  },
  searchInput: { flex: 1, marginLeft: 10, fontSize: FontSize.body, color: Colors.light.text, fontWeight: '500' },

  // flexShrink: 0 pins these to their natural height — without it, Yoga's default
  // flexShrink:1 lets the FlatList below squeeze them when its own content grows,
  // which read as the filter row "collapsing" while data was loading in.
  filterRow: { flexGrow: 0, flexShrink: 0, marginBottom: 8 },
  filterRowContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  filterChipActive: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  filterChipText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  filterChipTextActive: { color: Colors.light.primary },
  filterDivider: { width: 1, height: 20, backgroundColor: Colors.light.border, marginHorizontal: 2 },
  sortChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  sortChipActive: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  sortChipText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  sortChipTextActive: { color: Colors.light.primary, fontWeight: '700' },

  activeChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8, flexShrink: 0 },
  activeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.light.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    maxWidth: 200,
  },
  activeChipText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.primary },
  clearAllChip: { paddingHorizontal: 10, paddingVertical: 5 },
  clearAllChipText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.danger },

  statsBar: { paddingVertical: 6, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 },
  statsText: { fontSize: FontSize.body, color: Colors.light.textMuted, fontWeight: '500' },
  productList: { flex: 1 },
  listContent: { paddingBottom: 100 },

  mergeToggle: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 6 },
  mergeToggleText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  mergeToggleTextActive: { color: Colors.light.primary },

  duplicateBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.warningBorder, padding: 10, marginBottom: 8,
    flexShrink: 0,
  },
  duplicateBannerText: { flex: 1, fontSize: FontSize.small, fontWeight: '600', color: Colors.light.warning },

  mergeModeHint: { paddingHorizontal: 4, paddingBottom: 8, flexShrink: 0 },
  mergeModeHintText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.primary },

  mergeActionBar: {
    position: 'absolute', left: 16, right: 16, bottom: 16,
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Colors.light.card, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.borderStrong,
    paddingVertical: 12, paddingHorizontal: 16,
  },
  mergeActionBarText: { flex: 1, fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  mergeActionButton: { backgroundColor: Colors.light.primary, borderRadius: Radius.sm, paddingHorizontal: 14, paddingVertical: 9 },
  mergeActionButtonText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.white },

  mergeHint: { fontSize: FontSize.body, color: Colors.light.textMuted, marginBottom: 12 },
  mergeOptionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: Radius.md,
    borderWidth: 1.5, borderColor: Colors.light.border, marginBottom: 12,
  },
  mergeOptionRowSelected: { borderColor: Colors.light.primary, backgroundColor: Colors.light.primaryLight },
  mergeOptionName: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  mergeOptionMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  mergeKeepTag: { backgroundColor: Colors.light.primary, borderRadius: Radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  mergeKeepTagText: { fontSize: FontSize.small, fontWeight: '800', color: Colors.light.white, textTransform: 'uppercase' },
  mergeWarningBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md, padding: 10, marginTop: 4,
  },
  mergeWarningText: { flex: 1, fontSize: FontSize.small, color: Colors.light.warning, },

  // "What is this product?" — AI identification
  identifySubject: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, marginBottom: 12 },
  identifyLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20 },
  identifyLoadingText: { flex: 1, fontSize: FontSize.body, color: Colors.light.textMuted, },
  identifyErrorBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: Colors.light.dangerLight,
    borderRadius: Radius.md, padding: 10,
  },
  identifyErrorText: { flex: 1, fontSize: FontSize.small, color: Colors.light.danger, },
  verdictBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: Radius.md, padding: 10 },
  verdictTitle: { flex: 1, fontSize: FontSize.body, fontWeight: '700' },
  aiReasoning: { fontSize: FontSize.body, color: Colors.light.textMuted, marginTop: 10 },
  identifySectionLabel: {
    fontSize: FontSize.small, fontWeight: '800', color: Colors.light.textMuted, textTransform: 'uppercase',
 marginTop: 18, marginBottom: 8,
  },
  identifyHint: { fontSize: FontSize.small, color: Colors.light.textMuted, },
  matchRow: { borderWidth: 1.5, borderColor: Colors.light.border, borderRadius: Radius.md, padding: 12, marginBottom: 12 },
  matchRowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  matchName: { flex: 1, fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  confidenceBadge: { borderRadius: Radius.sm, paddingHorizontal: 7, paddingVertical: 3 },
  confidenceBadgeText: { fontSize: FontSize.small, fontWeight: '800' },
  matchMeta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  matchReason: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 6 },
  mergeIntoButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1, borderColor: Colors.light.primary, backgroundColor: Colors.light.card, borderRadius: Radius.sm, paddingVertical: 10, paddingHorizontal: 8, marginTop: 10,
  },
  mergeIntoButtonText: { flexShrink: 1, fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  collisionBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: Colors.light.warningLight,
    borderRadius: Radius.md, padding: 10, marginTop: 8,
  },
  collisionText: { fontSize: FontSize.small, color: Colors.light.warning, },
  collisionMergeButton: {
    borderWidth: 1, borderColor: Colors.light.primary, backgroundColor: Colors.light.card, borderRadius: Radius.sm, paddingVertical: 8,
    paddingHorizontal: 10, alignItems: 'center', marginTop: 8,
  },
  collisionMergeButtonText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },
  suggestionBox: { backgroundColor: Colors.light.surface, borderRadius: Radius.md, padding: 10 },
  suggestionIntro: { fontSize: FontSize.small, color: Colors.light.textMuted, marginBottom: 6 },
  suggestionLine: { fontSize: FontSize.small, color: Colors.light.textMuted, },
  suggestionValue: { fontWeight: '700', color: Colors.light.text },
  saveAsNewButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1.5, borderColor: Colors.light.primary, borderRadius: Radius.sm, paddingVertical: 11, marginTop: 10,
  },
  saveAsNewButtonText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  aiFootnote: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 14 },

  productCardInner: { padding: 0, borderRadius: Radius.md, marginBottom: 12, overflow: 'hidden' },
  productCardSelected: { borderWidth: 2, borderColor: Colors.light.primary },
  mergeCheckbox: { marginRight: 10, marginTop: 2 },
  pressedOverlay: { opacity: 0.7 },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: 14 },
  cardTextCol: { flex: 1, marginRight: 10 },
  productName: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  expiryLine: { fontSize: FontSize.body, fontWeight: '600', marginTop: 3 },
  distributorLine: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  matchTag: {
    marginTop: 6,
    backgroundColor: Colors.light.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    alignSelf: 'flex-start',
  },
  matchTagText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.warning },
  cardRightCol: { alignItems: 'flex-end', gap: 6 },
  batchBadge: {
    backgroundColor: Colors.light.lightGray,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    minWidth: 56,
  },
  batchBadgeText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  batchBadgeLabel: { fontSize: FontSize.small, color: Colors.light.textMuted, textTransform: 'uppercase' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
  cardActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  cardActionText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },
  cardChevron: { marginLeft: 'auto' },

  batchListContainer: { borderTopWidth: 1, borderTopColor: Colors.light.border, backgroundColor: Colors.light.surface },
  batchRow: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.light.border },
  batchRowArchived: { opacity: 0.55 },
  batchRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  batchNumber: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text },
  batchNumberHighlight: { backgroundColor: Colors.light.warningLight, paddingHorizontal: 4, borderRadius: Radius.sm },
  archivedTag: { backgroundColor: Colors.light.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radius.sm },
  archivedTagText: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase' },
  batchRowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' },
  batchMetaText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  batchMetaTextMuted: { fontSize: FontSize.small, color: Colors.light.textMuted },
  batchMetaDot: { fontSize: FontSize.small, color: Colors.light.textMuted },

  footerLoader: { paddingVertical: 20, alignItems: 'center' },

  emptyContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 32 },
  emptyIconContainer: {
    width: 120,
    height: 120,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  emptyTitle: { fontSize: FontSize.title, fontWeight: '700', color: Colors.light.text, marginBottom: 8, textAlign: 'center' },
  emptySubtitle: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', marginBottom: 24 },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: Radius.sm,
    gap: 8,
  },
  emptyAddButtonText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.white },

  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.dangerLight,
    padding: 12,
    borderRadius: Radius.md,
    marginBottom: 12,
    gap: 8,
    flexShrink: 0,
  },
  errorText: { flex: 1, fontSize: FontSize.body, color: Colors.light.danger },
  retryButton: { paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: Colors.light.danger, borderRadius: Radius.sm },
  retryText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.danger },

  modalKeyboardView: { flex: 1 },
  modalOverlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: Colors.light.card, borderRadius: Radius.md, padding: 20, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  modalActionRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  modalClearButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radius.sm,
    alignItems: 'center',
    backgroundColor: Colors.light.lightGray,
  },
  modalClearButtonText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  modalApplyButton: { flex: 1, paddingVertical: 12, borderRadius: Radius.sm, alignItems: 'center', backgroundColor: Colors.light.primary },
  modalApplyButtonText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.white },

  yearStepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24, marginBottom: 16 },
  yearText: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text, minWidth: 60, textAlign: 'center' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  monthCell: {
    width: '30%',
    paddingVertical: 12,
    borderRadius: Radius.sm,
    alignItems: 'center',
    backgroundColor: Colors.light.lightGray,
    marginBottom: 8,
  },
  monthCellSelected: { backgroundColor: Colors.light.primaryLight },
  monthCellText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  monthCellTextSelected: { color: Colors.light.primary, fontWeight: '700' },

  distributorList: { maxHeight: 320 },
  distributorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  distributorRowText: { fontSize: FontSize.body, color: Colors.light.text, flex: 1 },
  noDistributorsText: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', paddingVertical: 20 },
});
