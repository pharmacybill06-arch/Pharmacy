/**
 * ExpiryActionPanel
 * Surfaces only batches inside the action window (≤90 days).
 * Default view: "review by exception" — items new since last review.
 * Handles qty prompt + Sold / Return / Write-off actions inline.
 */

import React, { useState, useCallback } from 'react';
import { View, Pressable, Modal, TextInput, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { expiryApi } from '@/services/api';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';
import { EXPIRY_COLORS, getExpiryColors, NO_DATE_LABEL } from '@/utils/expiryStatus';

// ─── helpers ─────────────────────────────────────────────────────────────────

function daysLabel(days) {
  if (days == null) return NO_DATE_LABEL;
  if (days < 0) return `${Math.abs(days)}d expired`;
  if (days === 0) return 'Expires today';
  return `${days}d left`;
}

/**
 * Route params for opening Purchase Return prefilled from an expiry-window item.
 * Shared by this panel and the home screen's "Needs Attention" list.
 */
export function buildReturnParams(item) {
  const q = {
    view: 'new',
    reason: item.suggestedReturnReason || 'NEAR_EXPIRY',
    billItemId: item.id,
  };
  if (item.distributorId) q.distributorId = item.distributorId;
  if (item.productId) q.productId = item.productId;
  if (item.batchId) q.batchId = item.batchId;
  if (item.remainingQty != null && item.batchQtyBase != null) {
    // remainingQty is in packs on the bill line; the return screen caps it at stock
    q.qtyBase = String(item.remainingQty * (item.packSize || 1));
  }
  return q;
}

// ─── Qty prompt modal ────────────────────────────────────────────────────────

function QtyModal({ item, onConfirm, onClose }) {
  const [val, setVal] = useState(
    item?.remainingQty != null ? String(item.remainingQty) : ''
  );

  const handleConfirm = () => {
    const n = parseFloat(val);
    if (isNaN(n) || n < 0) return;
    onConfirm(n);
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={() => {}}>
          <ThemedText style={styles.modalTitle}>How many left?</ThemedText>
          <ThemedText style={styles.modalSub} numberOfLines={2}>
            {item?.name}  ·  Batch {item?.batchNumber || 'N/A'}
          </ThemedText>
          <TextInput
            style={styles.qtyInput}
            value={val}
            onChangeText={setVal}
            keyboardType="decimal-pad"
            placeholder="Enter quantity"
            placeholderTextColor={Colors.light.placeholder}
            autoFocus
            selectTextOnFocus
          />
          {val !== '' && parseFloat(val) === 0 && (
            <ThemedText style={styles.modalHint}>
              Qty 0 daalne par ye batch Sold ho jayega.
            </ThemedText>
          )}
          <View style={styles.modalButtons}>
            <Pressable style={styles.modalCancelBtn} onPress={onClose}>
              <ThemedText style={styles.modalCancelText}>Cancel</ThemedText>
            </Pressable>
            <Pressable
              style={[styles.modalConfirmBtn, (!val || isNaN(parseFloat(val))) && styles.modalConfirmBtnDisabled]}
              onPress={handleConfirm}
              disabled={!val || isNaN(parseFloat(val))}
            >
              <ThemedText style={styles.modalConfirmText}>Confirm</ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ─── Action buttons row ───────────────────────────────────────────────────────

function ActionRow({ item, onAction, onReturn, loading }) {
  return (
    <View style={styles.actionRow}>
      {/* Sold / Finished */}
      <Pressable
        style={[styles.actionBtn, styles.actionBtnSold]}
        onPress={() => onAction(item.id, 'sold')}
        disabled={loading}
      >
        <MaterialIcons name="check-circle-outline" size={16} color={Colors.light.primary} />
        <ThemedText style={styles.actionBtnTextSold}>Sold</ThemedText>
      </Pressable>

      {/* Return to distributor — opens Purchase Return (stock + ledger both move).
          No return-window condition: any batch can go back. */}
      <Pressable
        style={[styles.actionBtn, styles.actionBtnReturn]}
        onPress={() => onReturn(item)}
        disabled={loading}
      >
        <MaterialIcons name="assignment-return" size={16} color={Colors.light.primary} />
        <ThemedText style={styles.actionBtnTextReturn}>Return</ThemedText>
      </Pressable>

      {/* Write off */}
      <Pressable
        style={[styles.actionBtn, styles.actionBtnWriteoff]}
        onPress={() => onAction(item.id, 'writeoff')}
        disabled={loading}
      >
        <MaterialIcons name="delete-outline" size={16} color={Colors.light.danger} />
        <ThemedText style={styles.actionBtnTextWriteoff}>Write off</ThemedText>
      </Pressable>
    </View>
  );
}

// ─── Single batch card ────────────────────────────────────────────────────────

const BatchCard = React.memo(({ item, onQtyTap, onAction, onReturn, actionLoading }) => {
  const expiry = getExpiryColors(item.daysUntilExpiry);
  const hasQty = item.remainingQty != null;

  return (
    <View style={[styles.card, { borderLeftColor: expiry.accent }]}>
      {/* Top row */}
      <View style={styles.cardTop}>
        <View style={[styles.urgencyBadge, { backgroundColor: expiry.bg }]}>
          <ThemedText style={[styles.urgencyText, { color: expiry.text }]}>
            {daysLabel(item.daysUntilExpiry)}
          </ThemedText>
        </View>
      </View>

      {/* Name + batch */}
      <ThemedText style={styles.cardName} numberOfLines={2}>
        {item.name}
      </ThemedText>
      <ThemedText style={styles.cardMeta}>
        Batch {item.batchNumber || 'N/A'}  ·  Exp {item.expiryDate}
        {item.distributor ? `  ·  ${item.distributor}` : ''}
      </ThemedText>

      {/* Qty row + value */}
      <View style={styles.cardQtyRow}>
        <Pressable style={styles.qtyTapZone} onPress={() => onQtyTap(item)}>
          <View style={styles.qtyBubble}>
            <MaterialIcons name="layers" size={16} color={Colors.light.primary} />
            <ThemedText style={styles.qtyBubbleText}>
              {hasQty ? `${item.remainingQty} remaining` : 'Enter qty'}
            </ThemedText>
            <MaterialIcons name="edit" size={16} color={Colors.light.primary} />
          </View>
        </Pressable>
      </View>

      {/* Action buttons — only shown after qty is known */}
      {hasQty && item.remainingQty > 0 && (
        <ActionRow item={item} onAction={onAction} onReturn={onReturn} loading={actionLoading} />
      )}
    </View>
  );
});

BatchCard.displayName = 'BatchCard';

// ─── Main panel ──────────────────────────────────────────────────────────────

export default function ExpiryActionPanel({ userId, onScanPress, initialShowAll = false }) {
  const router = useRouter();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showAll, setShowAll] = useState(initialShowAll);
  const [qtyItem, setQtyItem] = useState(null); // item being qty-prompted
  const [hasFetched, setHasFetched] = useState(false);

  const fetch = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await expiryApi.getWindow(userId);
      if (res.success) {
        setItems(res.items || []);
        setSummary(res.summary || null);
        setHasFetched(true);
      } else {
        setError(res.error || 'Load nahi hua');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // Expose refresh for parent useFocusEffect
  React.useEffect(() => {
    fetch();
  }, [fetch]);

  // "review by exception": new items only (entered window in last 30 days) unless showAll
  const displayed = showAll
    ? items
    : items.filter((i) => {
        if (!i.firstEnteredWindowAt) return true;
        const ms = new Date(i.firstEnteredWindowAt).getTime();
        return Date.now() - ms <= 30 * 86_400_000;
      });

  const hiddenCount = items.length - displayed.length;

  const handleQtyConfirm = async (qty) => {
    const item = qtyItem;
    setQtyItem(null);
    if (!item) return;
    setActionLoading(true);
    try {
      await expiryApi.applyAction(item.id, 'update_qty', qty);
      if (qty === 0) {
        setItems((prev) => prev.filter((i) => i.id !== item.id));
      } else {
        setItems((prev) =>
          prev.map((i) => (i.id === item.id ? { ...i, remainingQty: qty } : i))
        );
      }
    } catch (e) {
      // silent — user can retry
    } finally {
      setActionLoading(false);
    }
  };

  const handleAction = async (itemId, action) => {
    setActionLoading(true);
    try {
      await expiryApi.applyAction(itemId, action);
      setItems((prev) => prev.filter((i) => i.id !== itemId));
    } catch (e) {
      // silent
    } finally {
      setActionLoading(false);
    }
  };

  // Return opens the Purchase Return screen with distributor, batch, qty and reason filled in.
  const handleReturn = (item) => {
    router.push({ pathname: '/purchase-returns', params: buildReturnParams(item) });
  };

  // ── render ──────────────────────────────────────────────────────────────────

  return (
    <View style={styles.root}>
      {/* Section header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ThemedText style={styles.headerTitle}>Action Required</ThemedText>
          {summary && (
            <View style={styles.headerBadge}>
              <ThemedText style={styles.headerBadgeText}>{summary.totalItems}</ThemedText>
            </View>
          )}
        </View>
        <Pressable onPress={fetch} hitSlop={12}>
          <MaterialIcons name="refresh" size={20} color={Colors.light.primary} />
        </Pressable>
      </View>

      {/* Count summary. No rupee figures: bill rate data is not reliable enough to show an amount. */}
      {summary && summary.totalItems > 0 && (
        <View style={styles.summaryRow}>
          {[
            { label: '0-30 days', n: items.filter((i) => i.daysUntilExpiry <= 30).length, color: EXPIRY_COLORS.within30.accent },
            { label: '31-60 days', n: items.filter((i) => i.daysUntilExpiry > 30 && i.daysUntilExpiry <= 60).length, color: EXPIRY_COLORS.within90.accent },
            { label: 'Qty not entered', n: items.filter((i) => i.remainingQty == null).length, color: Colors.light.text },
          ].map((t, idx) => (
            <React.Fragment key={t.label}>
              {idx > 0 && <View style={styles.summaryDivider} />}
              <View style={styles.summaryTile}>
                <ThemedText style={styles.summaryLabel}>{t.label}</ThemedText>
                <ThemedText style={[styles.summaryValue, { color: t.color }]}>{t.n}</ThemedText>
              </View>
            </React.Fragment>
          ))}
        </View>
      )}

      {/* List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.light.primary} />
          <ThemedText style={styles.loadingText}>Expiry check ho rahi hai…</ThemedText>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <MaterialIcons name="error-outline" size={40} color={Colors.light.danger} />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <Pressable style={styles.retryBtn} onPress={fetch}>
            <ThemedText style={styles.retryBtnText}>Retry</ThemedText>
          </Pressable>
        </View>
      ) : hasFetched && items.length === 0 ? (
        <View style={styles.emptyBox}>
          <MaterialIcons name="verified-user" size={40} color={Colors.light.success} />
          <ThemedText style={styles.emptyTitle}>All Clear</ThemedText>
          <ThemedText style={styles.emptySub}>
            Agle 90 din me koi batch expire nahi ho raha.
          </ThemedText>
          <Pressable style={styles.scanCta} onPress={onScanPress}>
            <ThemedText style={styles.scanCtaText}>Scan Bill</ThemedText>
          </Pressable>
        </View>
      ) : (
        <>
          {displayed.length === 0 && hiddenCount > 0 ? (
            <View style={styles.emptyBox}>
              <MaterialIcons name="check-circle-outline" size={40} color={Colors.light.success} />
              <ThemedText style={styles.emptyTitle}>Nothing New This Month</ThemedText>
              <ThemedText style={styles.emptySub}>
                {hiddenCount} purane batch abhi bhi 90 din ke andar hain.
              </ThemedText>
            </View>
          ) : (
            <View style={styles.list}>
              {displayed.map((item) => (
                <BatchCard
                  key={item.id}
                  item={item}
                  onQtyTap={setQtyItem}
                  onAction={handleAction}
                  onReturn={handleReturn}
                  actionLoading={actionLoading}
                />
              ))}
            </View>
          )}

          {/* Show-all / review-now toggle */}
          {hiddenCount > 0 && (
            <Pressable style={styles.showAllBtn} onPress={() => setShowAll((v) => !v)}>
              <MaterialIcons
                name={showAll ? 'expand-less' : 'expand-more'}
                size={16}
                color={Colors.light.primary}
              />
              <ThemedText style={styles.showAllText}>
                {showAll
                  ? 'Show new only'
                  : `Show all ${items.length} (${hiddenCount} older)`}
              </ThemedText>
            </Pressable>
          )}
        </>
      )}

      {/* Qty modal */}
      {qtyItem && (
        <QtyModal
          item={qtyItem}
          onConfirm={handleQtyConfirm}
          onClose={() => setQtyItem(null)}
        />
      )}
    </View>
  );
}

// ─── styles ───────────────────────────────────────────────────────────────────

const styles = themedStyles(() => ({
  root: {
    marginBottom: 8,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerBadge: {
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  headerBadgeText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.primary,
  },

  // Money summary
  summaryRow: {
    flexDirection: 'row',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: 12,
    overflow: 'hidden',
  },
  summaryTile: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  summaryDivider: {
    width: 1,
    backgroundColor: Colors.light.border,
    marginVertical: 10,
  },
  summaryLabel: {
    fontSize: FontSize.small,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginBottom: 4,
  },
  summaryValue: {
    fontSize: FontSize.title,
    fontWeight: '800',
    color: Colors.light.danger,
  },

  list: { gap: 12 },

  // Batch card
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderLeftWidth: 4,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderTopColor: Colors.light.lightGray,
    borderRightColor: Colors.light.lightGray,
    borderBottomColor: Colors.light.lightGray,
    padding: 14,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  urgencyBadge: {
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  urgencyText: {
    fontSize: FontSize.small,
    fontWeight: '700',
  },
  returnTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.light.infoLight,
    borderRadius: Radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  returnTagText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.info,
  },
  cardName: {
    fontSize: FontSize.body,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 3,
  },
  cardMeta: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
    marginBottom: 10,
  },

  // Qty zone
  cardQtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  qtyTapZone: { flex: 1 },
  qtyBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  qtyBubbleText: {
    fontSize: FontSize.small,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  valueText: {
    fontSize: FontSize.small,
    fontWeight: '700',
    color: Colors.light.danger,
  },

  // Action buttons
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  actionBtnSold: { borderColor: Colors.light.primary },
  actionBtnTextSold: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },
  actionBtnReturn: { borderColor: Colors.light.primary },
  actionBtnReturnDisabled: {
    backgroundColor: Colors.light.surface,
    borderColor: Colors.light.border,
  },
  actionBtnTextReturn: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.primary },
  actionBtnTextDisabled: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  actionBtnWriteoff: { borderColor: Colors.light.danger },
  actionBtnTextWriteoff: { fontSize: FontSize.small, fontWeight: '700', color: Colors.light.danger },

  // Show all toggle
  showAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 10,
    paddingVertical: 10,
    backgroundColor: Colors.light.primaryLight,
    borderRadius: Radius.sm,
  },
  showAllText: {
    fontSize: FontSize.body,
    fontWeight: '600',
    color: Colors.light.primary,
  },

  // Empty state
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 28,
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.lightGray,
    gap: 8,
  },
  emptyTitle: {
    fontSize: FontSize.heading,
    fontWeight: '700',
    color: Colors.light.text,
  },
  emptySub: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  scanCta: {
    marginTop: 4,
    paddingHorizontal: 20,
    paddingVertical: 9,
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.sm,
  },
  scanCtaText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.white },

  // Center utility
  center: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 10,
  },
  loadingText: { fontSize: FontSize.body, color: Colors.light.textMuted },
  errorText: { fontSize: FontSize.body, color: Colors.light.danger, textAlign: 'center' },
  retryBtn: { paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1, borderColor: Colors.light.primary, backgroundColor: Colors.light.card, borderRadius: Radius.sm },
  retryBtnText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },

  // Qty modal
  modalOverlay: {
    flex: 1,
    backgroundColor: Colors.light.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: Colors.light.card,
    borderRadius: Radius.md,
    padding: 24,
  },
  modalTitle: {
    fontSize: FontSize.heading,
    fontWeight: '800',
    color: Colors.light.text,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    marginBottom: 16,
  },
  qtyInput: {
    minHeight: 52,
    borderWidth: 1.5,
    borderColor: Colors.light.primaryBorder,
    borderRadius: Radius.sm,
    paddingHorizontal: 16,
    fontSize: FontSize.title,
    fontWeight: '700',
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
    marginBottom: 8,
  },
  modalHint: {
    fontSize: FontSize.small,
    color: Colors.light.warning,
    marginBottom: 8,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.lightGray,
    alignItems: 'center',
  },
  modalCancelText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  modalConfirmBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
  },
  modalConfirmBtnDisabled: { backgroundColor: Colors.light.primaryBorder },
  modalConfirmText: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.white },
}));
