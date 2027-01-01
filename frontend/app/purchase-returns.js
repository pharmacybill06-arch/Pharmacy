import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  FlatList,
  Pressable,
  Modal,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import AppBar from '@/components/ui/AppBar';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import FormInput from '@/components/ui/FormInput';
import DateField from '@/components/ui/DateField';
import PrimaryButton from '@/components/ui/PrimaryButton';
import SecondaryButton from '@/components/ui/SecondaryButton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Toast from '@/components/ui/Toast';
import ListFooterLoader from '@/components/ui/ListFooterLoader';
import { useHardwareBack } from '@/components/navigation/tabBar';
import { purchaseReturnApi, distributorApi } from '@/services/api';
import { shareFile } from '@/utils/shareFile';
import { useAuth } from '@/contexts/AuthContext';
import { invalidateBillData } from '@/lib/queryClient';
import { formatDDMMYYYY, formatDDMMYYYYOr, ddmmyyyyToIso } from '@/utils/dateFormat';
import {
  RETURN_REASONS,
  RETURN_STATUS,
  reasonLabel,
  toBaseQty,
  formatQty,
  rupees,
} from '@/utils/purchaseReturn';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Purchase Return — one screen, three ways in:
 *   - Distributor detail  "Return goods"      -> ?view=new&distributorId=…
 *   - Product batch row   "Return this batch" -> ?view=new&productId=…&batchId=…[&distributorId=…]
 *   - Expiry panel        "Return"            -> ?view=new&…&reason=NEAR_EXPIRY&billItemId=…
 * Without view=new it shows the list of returns. ?distributorId=… (Distributor detail
 * "Returns dekho") opens it already filtered to that distributor.
 * Saving takes the qty out of stock straight away; "Mark as Credited" puts the credit
 * in the distributor's ledger, where it settles bills like a payment.
 */
export default function PurchaseReturnsRoute() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { user } = useAuth();
  const userId = user?.id;
  const [view, setView] = useState(params.view === 'new' ? 'new' : 'list');
  const [selectedId, setSelectedId] = useState(params.returnId || null);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });
  const showToast = useCallback((message, type = 'info', title = '') => setToast({ visible: true, message, type, title }), []);

  // Kept here so a return started from a filtered list is for that distributor
  const [filterDistributorId, setFilterDistributorId] = useState(params.distributorId || null);

  const [distributors, setDistributors] = useState([]);
  useEffect(() => {
    if (!userId) return;
    distributorApi
      .getDistributors(userId)
      .then((res) => setDistributors(res.distributors || []))
      .catch(() => {});
  }, [userId]);

  const back = useCallback(() => {
    if (view === 'detail' || (view === 'new' && params.view !== 'new')) {
      setView('list');
      setSelectedId(null);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/'); // opened with nothing behind it: go Home, don't leave the app
    }
  }, [view, params.view, router]);
  useHardwareBack(back);

  // Once opened, the list stays mounted under the detail/form, so coming back lands on
  // the same filters and scroll position.
  const listOpened = useRef(false);
  if (view === 'list') listOpened.current = true;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <View style={{ flex: 1 }}>
          {listOpened.current && (
            <View
              style={{ flex: 1 }}
              aria-hidden={view !== 'list'}
              importantForAccessibility={view === 'list' ? 'auto' : 'no-hide-descendants'}
            >
              <ReturnListView
                userId={userId}
                active={view === 'list'}
                distributors={distributors}
                distributorId={filterDistributorId}
                onDistributorChange={setFilterDistributorId}
                onBack={back}
                onNew={() => setView('new')}
                onOpen={(id) => {
                  setSelectedId(id);
                  setView('detail');
                }}
              />
            </View>
          )}
          {view !== 'list' && (
            <View style={styles.overList}>
              {view === 'new' ? (
                <NewReturnView
                  userId={userId}
                  distributors={distributors}
                  params={params.view === 'new' ? params : { distributorId: filterDistributorId }}
                  onBack={back}
                  showToast={showToast}
                  onSaved={(ret) => {
                    showToast(`${ret.returnNumber} save ho gaya. Stock kam ho gaya.`, 'success', 'Return');
                    setSelectedId(ret.id);
                    setView('detail');
                  }}
                />
              ) : (
                <ReturnDetailView userId={userId} returnId={selectedId} onBack={back} showToast={showToast} />
              )}
            </View>
          )}
        </View>
      </SafeAreaView>
      <Toast {...toast} onHide={() => setToast((t) => ({ ...t, visible: false }))} />
    </ThemedView>
  );
}

// ─── List ────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 20;
const RELOAD_CHUNK = 100; // most rows the server sends at once
const SEARCH_DELAY_MS = 300;

const STATUS_FILTERS = [
  { value: null, label: 'All' },
  { value: 'PENDING', label: 'Credit pending' },
  { value: 'CREDITED', label: 'Credited' },
  { value: 'REJECTED', label: 'Rejected' },
];

/**
 * Returns with distributor + status + search filters, all applied on the server and
 * loaded page by page as the user scrolls.
 * active: false while a detail/form covers the list; the rows are refreshed on return.
 */
function ReturnListView({ userId, active, distributors, distributorId, onDistributorChange, onBack, onNew, onOpen }) {
  const [status, setStatus] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState(''); // searchText once typing settles
  const [data, setData] = useState(null); // { returns, total, totals, distributorId }
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [distPickerOpen, setDistPickerOpen] = useState(false);
  const requestSeq = useRef(0); // only the newest request may touch the list
  const loadingMoreRef = useRef(false);
  const loadedCount = useRef(0);
  loadedCount.current = data?.returns.length || 0;

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchText.trim()), searchText.trim() ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(t);
  }, [searchText]);

  const fetchPage = useCallback(
    (offset, limit) => purchaseReturnApi.list(userId, { distributorId, status, search, offset, limit }),
    [userId, distributorId, status, search]
  );

  /** Load from the top; count = how many rows to bring (more than a page after a refresh). */
  const load = useCallback(
    async (count = PAGE_SIZE) => {
      if (!userId) return;
      const seq = ++requestSeq.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(true);
      setError(null);
      try {
        const offsets = [];
        for (let o = 0; o < count; o += RELOAD_CHUNK) offsets.push(o);
        const pages = await Promise.all(offsets.map((o) => fetchPage(o, Math.min(RELOAD_CHUNK, count - o))));
        if (seq !== requestSeq.current) return;
        setData({ ...pages[0], returns: mergeReturns(pages.map((p) => p.returns)), distributorId });
      } catch (e) {
        if (seq === requestSeq.current) setError(e.message);
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [userId, fetchPage, distributorId]
  );

  // Coming back from a return keeps as many rows as were loaded (so the scroll position
  // holds); a changed filter starts again from the first page.
  const shownLoad = useRef(null);
  useEffect(() => {
    if (!active) return;
    const sameFilters = shownLoad.current === load;
    shownLoad.current = load;
    load(sameFilters ? Math.max(PAGE_SIZE, loadedCount.current) : PAGE_SIZE);
  }, [active, load]);

  const returns = data?.returns || [];
  const hasMore = !!data && returns.length < data.total;

  const loadMore = async () => {
    if (!hasMore || loading || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const seq = requestSeq.current;
    try {
      const page = await fetchPage(returns.length, PAGE_SIZE);
      if (seq !== requestSeq.current) return;
      setData((prev) => {
        const merged = mergeReturns([prev.returns, page.returns]);
        // Nothing new came: that was the end, whatever total says
        return { ...prev, returns: merged, total: merged.length === prev.returns.length ? merged.length : page.total, totals: page.totals };
      });
    } catch (e) {
      if (seq === requestSeq.current) setError(e.message);
    } finally {
      if (seq === requestSeq.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const distributorName =
    distributors.find((d) => d.id === distributorId)?.name || returns.find((r) => r.distributorId === distributorId)?.distributor?.name;
  const filtered = !!(distributorId || status || search);
  // Never show the previous distributor's numbers while the new ones load
  const totals = distributorId && data?.distributorId === distributorId ? data.totals : null;

  // An element, not a component: a component made here would remount on every render and
  // close the keyboard while typing in the search box.
  const header = (
    <>
      <View style={[styles.selectBox, styles.filterBox, distributorId && styles.selectBoxOn]}>
        <Pressable
          style={styles.selectMain}
          onPress={() => setDistPickerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Distributor filter: ${distributorId ? distributorName || 'Loading…' : 'Sab distributors'}`}
        >
          <MaterialIcons name="storefront" size={20} color={distributorId ? Colors.light.primary : Colors.light.iconMuted} />
          <ThemedText style={[styles.selectText, styles.selectLabel, distributorId && styles.selectTextOn]} numberOfLines={2}>
            {distributorId ? distributorName || 'Loading…' : 'Sab distributors'}
          </ThemedText>
          {!distributorId && <MaterialIcons name="expand-more" size={20} color={Colors.light.textMuted} />}
        </Pressable>
        {distributorId ? (
          <Pressable
            onPress={() => onDistributorChange(null)}
            style={styles.clearBtn}
            accessibilityRole="button"
            accessibilityLabel="Distributor filter hatao"
          >
            <MaterialIcons name="close" size={20} color={Colors.light.primary} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.searchBar}>
        <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
        <TextInput
          style={styles.searchBarInput}
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Dawai, batch ya return number"
          placeholderTextColor={Colors.light.placeholder}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
        />
        {loading && data ? <ActivityIndicator size="small" color={Colors.light.primary} /> : null}
        {searchText ? (
          <Pressable onPress={() => setSearchText('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Search saaf karo">
            <MaterialIcons name="cancel" size={20} color={Colors.light.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.filterRow}
      >
        {STATUS_FILTERS.map((s) => (
          <Pressable
            key={s.label}
            onPress={() => setStatus(s.value)}
            style={[styles.filterChip, status === s.value && styles.filterChipOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: status === s.value }}
          >
            <ThemedText style={[styles.filterChipText, status === s.value && styles.filterChipTextOn]}>{s.label}</ThemedText>
          </Pressable>
        ))}
      </ScrollView>

      {totals && (
        <View style={styles.totalsRow}>
          <View style={styles.totalTile}>
            <ThemedText style={styles.totalLabel}>Credit pending</ThemedText>
            <ThemedText style={[styles.totalValue, { color: Colors.light.warning }]}>{countReturns(totals.pendingCount)}</ThemedText>
          </View>
          <View style={styles.totalTile}>
            <ThemedText style={styles.totalLabel}>Credit mil chuka</ThemedText>
            <ThemedText style={[styles.totalValue, { color: Colors.light.success }]}>
              {countReturns(totals.creditedCount)} · {rupees(totals.credited)}
            </ThemedText>
          </View>
        </View>
      )}

      {error ? (
        <View style={styles.emptyBox}>
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <SecondaryButton title="Retry" icon="refresh" onPress={() => load()} fullWidth={false} />
        </View>
      ) : null}
    </>
  );

  let empty = null;
  if (loading || !data) {
    empty = error ? null : <ActivityIndicator color={Colors.light.primary} style={{ marginTop: 32 }} />;
  } else if (!error) {
    empty = (
      <View style={styles.emptyBox}>
        <MaterialIcons name={filtered ? 'search-off' : 'assignment-return'} size={40} color={Colors.light.iconMuted} />
        <ThemedText style={styles.empty}>{filtered ? 'Is filter me koi return nahi mila.' : 'Koi return nahi hai.'}</ThemedText>
        {!filtered && <PrimaryButton title="Return Goods" icon="assignment-return" onPress={onNew} fullWidth={false} />}
      </View>
    );
  }

  return (
    <>
      <AppBar title="Purchase Returns" onBack={onBack} rightIcon="add" onRightPress={onNew} />
      <FlatList
        data={returns}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => <ReturnRow ret={item} search={search} showDistributor={!distributorId} onOpen={onOpen} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={<ListFooterLoader loading={loadingMore} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      />
      <SelectSheet
        visible={distPickerOpen}
        title="Distributor"
        options={[{ value: null, label: 'Sab distributors' }, ...distributors.map((d) => ({ value: d.id, label: d.name }))]}
        onClose={() => setDistPickerOpen(false)}
        onPick={(v) => {
          onDistributorChange(v);
          setDistPickerOpen(false);
        }}
      />
    </>
  );
}

const MAX_ROW_ITEMS = 3;

const ReturnRow = React.memo(function ReturnRow({ ret, search, showDistributor, onOpen }) {
  const st = RETURN_STATUS[ret.status] || {};
  // A long return shows its first few medicines, the ones that matched the search on top
  const q = search.toLowerCase();
  const matches = (it) => !!q && [it.product?.name, it.batch?.batchNumber].some((t) => t?.toLowerCase().includes(q));
  const items = q ? [...ret.items.filter(matches), ...ret.items.filter((it) => !matches(it))] : ret.items;
  const hidden = items.length - MAX_ROW_ITEMS;
  const sharedBy = ret.creditNote?.returns?.length || 0;

  return (
    <Pressable onPress={() => onOpen(ret.id)} accessibilityRole="button">
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <ThemedText style={styles.cardTitle}>
            {ret.returnNumber} · {formatDDMMYYYYOr(ret.returnDate)}
          </ThemedText>
          <Chip label={ret.status === 'PENDING' ? 'Credit pending' : st.label || ret.status} variant={st.variant} />
        </View>
        {showDistributor && <ThemedText style={styles.meta}>{ret.distributor?.name}</ThemedText>}
        {items.slice(0, MAX_ROW_ITEMS).map((it) => (
          <View key={it.id} style={styles.rowItem}>
            <ThemedText style={styles.rowItemName}>{it.product?.name}</ThemedText>
            <ThemedText style={styles.meta}>
              Batch {it.batch?.batchNumber} · {it.qtyLabel || formatQty(it.qtyBase, it.product)}
            </ThemedText>
          </View>
        ))}
        {hidden > 0 && <ThemedText style={styles.meta}>+{hidden} aur dawai</ThemedText>}
        <ThemedText style={[styles.meta, styles.rowItem]}>Wajah: {reasonLabel(ret.reason)}</ThemedText>
        {ret.status === 'CREDITED' && (
          <ThemedText style={[styles.amountLine, { color: Colors.light.success }]}>
            Credited {rupees(ret.creditedAmount)}
            {sharedBy > 1 ? ` (${sharedBy} returns ka ek credit note)` : ''}
          </ThemedText>
        )}
      </Card>
    </Pressable>
  );
});

/** Pages joined in order; a row that moved between two requests is kept once. */
function mergeReturns(pages) {
  const byId = new Map();
  pages.flat().forEach((r) => {
    if (!byId.has(r.id)) byId.set(r.id, r);
  });
  return [...byId.values()];
}

function countReturns(n) {
  return `${n} return${n === 1 ? '' : 's'}`;
}

// ─── New return ──────────────────────────────────────────────────────────────

function NewReturnView({ userId, distributors, params, onBack, onSaved, showToast }) {
  const [distributorId, setDistributorId] = useState(params.distributorId || null);
  const [reason, setReason] = useState(RETURN_REASONS.some((r) => r.value === params.reason) ? params.reason : null);
  const [returnDate, setReturnDate] = useState(formatDDMMYYYY(new Date()));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]); // { batch, packs, loose, sourceBillItemId }
  const [pickerOpen, setPickerOpen] = useState(false);
  const [distPickerOpen, setDistPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});

  // Prefill from "Return this batch" / expiry panel
  useEffect(() => {
    if (!userId || !params.batchId) return;
    purchaseReturnApi
      .returnableBatches(userId, { productId: params.productId, distributorId: params.distributorId })
      .then((res) => {
        const batch = (res.batches || []).find((b) => b.batchId === params.batchId);
        if (!batch) {
          showToast('Is batch me stock nahi bacha', 'error', 'Return');
          return;
        }
        const wantBase = params.qtyBase ? Math.min(Number(params.qtyBase), batch.quantityBase) : batch.quantityBase;
        setLines([newLine(batch, wantBase, params.billItemId || null)]);
      })
      .catch((e) => showToast(e.message, 'error', 'Return'));
  }, [userId, params.batchId]); // eslint-disable-line react-hooks/exhaustive-deps

  const distributor = distributors.find((d) => d.id === distributorId);

  const updateLine = (idx, patch) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const save = async () => {
    const e = {};
    if (!distributorId) e.distributor = 'Distributor chuniye';
    if (!reason) e.reason = 'Reason chuniye';
    if (!ddmmyyyyToIso(returnDate)) e.returnDate = 'Date DD-MM-YYYY me daalein';
    if (lines.length === 0) e.items = 'Kam se kam ek batch add karein';
    lines.forEach((l, i) => {
      const q = toBaseQty(l.packs, l.loose, l.batch.packSize);
      if (!(q > 0)) e[`line${i}`] = 'Qty daalein';
      else if (q > l.batch.quantityBase + 0.0005) e[`line${i}`] = `Stock sirf ${l.batch.quantityLabel} hai`;
    });
    setErrors(e);
    if (Object.keys(e).length) return;

    try {
      setSaving(true);
      const res = await purchaseReturnApi.create(userId, {
        distributorId,
        reason,
        returnDate: ddmmyyyyToIso(returnDate),
        note: note.trim() || null,
        items: lines.map((l) => ({
          batchId: l.batch.batchId,
          qtyBase: toBaseQty(l.packs, l.loose, l.batch.packSize),
          sourceBillItemId: l.sourceBillItemId || undefined,
        })),
      });
      await invalidateBillData(userId);
      onSaved(res.purchaseReturn);
    } catch (err) {
      if (err.code === 'INSUFFICIENT_STOCK') {
        showToast(err.message, 'error', 'Stock kam hai');
      } else {
        showToast(err.message || 'Save nahi ho paya', 'error', 'Return');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <AppBar title="Return Goods" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText style={styles.sectionLabel}>Distributor *</ThemedText>
        <Pressable style={[styles.selectBox, errors.distributor && styles.selectBoxError]} onPress={() => setDistPickerOpen(true)}>
          <ThemedText style={distributor ? styles.selectText : styles.selectPlaceholder}>
            {distributor?.name || (distributorId ? 'Loading…' : 'Distributor chuniye')}
          </ThemedText>
          <MaterialIcons name="expand-more" size={16} color={Colors.light.textMuted} />
        </Pressable>
        {errors.distributor ? <ThemedText style={styles.fieldError}>{errors.distributor}</ThemedText> : null}

        <ThemedText style={styles.sectionLabel}>Reason *</ThemedText>
        <View style={styles.reasonWrap}>
          {RETURN_REASONS.map((r) => (
            <Pressable key={r.value} onPress={() => setReason(r.value)} style={[styles.filterChip, reason === r.value && styles.filterChipOn]}>
              <ThemedText style={[styles.filterChipText, reason === r.value && styles.filterChipTextOn]}>{r.label}</ThemedText>
            </Pressable>
          ))}
        </View>
        {errors.reason ? <ThemedText style={styles.fieldError}>{errors.reason}</ThemedText> : null}

        <DateField label="Return date" required value={returnDate} onChange={setReturnDate} error={errors.returnDate} />

        <View style={[styles.rowBetween, { marginTop: 8 }]}>
          <ThemedText style={styles.sectionLabel}>Items *</ThemedText>
          <Pressable onPress={() => setPickerOpen(true)} hitSlop={8} style={styles.addBtn}>
            <MaterialIcons name="add" size={16} color={Colors.light.primary} />
            <ThemedText style={styles.addBtnText}>Add Batch</ThemedText>
          </Pressable>
        </View>
        {errors.items ? <ThemedText style={styles.fieldError}>{errors.items}</ThemedText> : null}

        {lines.map((l, idx) => (
          <Card key={l.batch.batchId} style={styles.lineCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.cardTitle}>{l.batch.productName}</ThemedText>
                <ThemedText style={styles.meta}>
                  Batch {l.batch.batchNumber} · Exp {formatDDMMYYYYOr(l.batch.expiryDate)} · Stock {l.batch.quantityLabel}
                </ThemedText>
              </View>
              <Pressable onPress={() => setLines((p) => p.filter((_, i) => i !== idx))} hitSlop={10}>
                <MaterialIcons name="cancel" size={20} color={Colors.light.iconMuted} />
              </Pressable>
            </View>
            <View style={styles.qtyRow}>
              <View style={{ flex: 1 }}>
                <FormInput
                  label={(l.batch.packSize || 1) > 1 ? `${l.batch.packLabel}s` : `${l.batch.baseUnit}s`}
                  value={l.packs}
                  onChangeText={(t) => updateLine(idx, { packs: t })}
                  keyboardType="decimal-pad"
                />
              </View>
              {(l.batch.packSize || 1) > 1 && (
                <View style={{ flex: 1 }}>
                  <FormInput
                    label={`Loose ${l.batch.baseUnit}s`}
                    value={l.loose}
                    onChangeText={(t) => updateLine(idx, { loose: t })}
                    keyboardType="decimal-pad"
                  />
                </View>
              )}
            </View>
            {errors[`line${idx}`] ? <ThemedText style={styles.fieldError}>{errors[`line${idx}`]}</ThemedText> : null}
          </Card>
        ))}

        <View style={styles.noteField}>
          <FormInput label="Note" value={note} onChangeText={setNote} placeholder="Optional" multiline numberOfLines={2} />
        </View>

        <ThemedText style={styles.hint}>
          Save karte hi ye qty stock se nikal jaayegi aur sale me nahi bikegi. Credit milne par "Mark as Credited" karein.
        </ThemedText>
        <PrimaryButton title="Save Return" icon="check" onPress={save} loading={saving} disabled={saving} />
      </ScrollView>

      <BatchPicker
        visible={pickerOpen}
        userId={userId}
        distributorId={distributorId}
        excludeIds={lines.map((l) => l.batch.batchId)}
        onClose={() => setPickerOpen(false)}
        onPick={(batch) => {
          setPickerOpen(false);
          setLines((p) => [...p, newLine(batch, null, null)]);
        }}
      />
      <SelectSheet
        visible={distPickerOpen}
        title="Distributor"
        options={distributors.map((d) => ({ value: d.id, label: d.name }))}
        onClose={() => setDistPickerOpen(false)}
        onPick={(v) => {
          setDistributorId(v);
          setDistPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function newLine(batch, qtyBase, sourceBillItemId) {
  const packSize = batch.packSize || 1;
  let packs = '';
  let loose = '';
  if (qtyBase != null && qtyBase > 0) {
    if (packSize > 1) {
      packs = String(Math.floor(qtyBase / packSize));
      const rest = Math.round((qtyBase - Math.floor(qtyBase / packSize) * packSize) * 1000) / 1000;
      loose = rest ? String(rest) : '';
    } else {
      packs = String(qtyBase);
    }
  }
  return { batch, packs, loose, sourceBillItemId };
}

// ─── Bottom sheet ────────────────────────────────────────────────────────────

/**
 * Bottom sheet that stays clear of the keyboard and the phone's navigation bar. The app
 * draws edge to edge, so Android does neither for a Modal by itself. The insets come from
 * the screen, because inside a Modal they can read 0.
 */
function Sheet({ visible, onClose, children }) {
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
      setKeyboardHeight(0);
    };
  }, [visible]);

  return (
    <Modal visible={visible} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.sheetOverlay, { paddingTop: insets.top, paddingBottom: keyboardHeight }]} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: 18 + insets.bottom }]} onPress={() => {}}>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ─── Batch picker ────────────────────────────────────────────────────────────

function BatchPicker({ visible, userId, distributorId, excludeIds, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !userId) return undefined;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await purchaseReturnApi.returnableBatches(userId, { distributorId, q: q.trim() || undefined });
        setBatches(res.batches || []);
      } catch {
        setBatches([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [visible, userId, distributorId, q]);

  const shown = batches.filter((b) => !excludeIds.includes(b.batchId));

  return (
    <Sheet visible={visible} onClose={onClose}>
      <ThemedText style={styles.sheetTitle}>Select Batch</ThemedText>
      <TextInput
        style={styles.searchInput}
        value={q}
        onChangeText={setQ}
        placeholder="Medicine name"
        placeholderTextColor={Colors.light.placeholder}
        autoFocus
      />
      <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
        {loading && <ActivityIndicator color={Colors.light.primary} style={{ marginVertical: 12 }} />}
        {!loading && shown.length === 0 && <ThemedText style={styles.empty}>Stock wala koi batch nahi mila</ThemedText>}
        {shown.map((b) => (
          <Pressable key={b.batchId} style={styles.pickRow} onPress={() => onPick(b)}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.cardTitle}>{b.productName}</ThemedText>
              <ThemedText style={styles.meta}>
                Batch {b.batchNumber} · Exp {formatDDMMYYYYOr(b.expiryDate)} · {b.quantityLabel}
              </ThemedText>
            </View>
            {b.fromThisDistributor && <Chip label="From this distributor" variant="primary" />}
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

function SelectSheet({ visible, title, options, onClose, onPick }) {
  const [q, setQ] = useState('');
  useEffect(() => {
    if (visible) setQ('');
  }, [visible]);
  const shown = useMemo(
    () => options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())),
    [options, q]
  );
  return (
    <Sheet visible={visible} onClose={onClose}>
      <ThemedText style={styles.sheetTitle}>{title}</ThemedText>
      <TextInput style={styles.searchInput} value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={Colors.light.placeholder} />
      <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
        {shown.map((o) => (
          <Pressable key={o.value ?? 'all'} style={styles.pickRow} onPress={() => onPick(o.value)}>
            <ThemedText style={styles.cardTitle}>{o.label}</ThemedText>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

// ─── Detail ──────────────────────────────────────────────────────────────────

function ReturnDetailView({ userId, returnId, onBack, showToast }) {
  const [ret, setRet] = useState(null);
  const [error, setError] = useState(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [undoCreditOpen, setUndoCreditOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRet((await purchaseReturnApi.get(userId, returnId)).purchaseReturn);
    } catch (e) {
      setError(e.message);
    }
  }, [userId, returnId]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  const sharePdf = async () => {
    setSharing(true);
    try {
      const problem = await shareFile(await purchaseReturnApi.downloadPdf(userId, returnId));
      if (problem) showToast(problem, 'warning', 'Saved');
    } catch (e) {
      showToast(e.message, 'error', 'PDF');
    } finally {
      setSharing(false);
    }
  };

  const act = async (fn, okMsg) => {
    try {
      setBusy(true);
      const res = await fn();
      if (res?.purchaseReturn) setRet(res.purchaseReturn);
      await invalidateBillData(userId);
      showToast(okMsg, 'success', ret?.returnNumber || 'Return');
      return true;
    } catch (e) {
      showToast(e.message, 'error', 'Return');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <>
        <AppBar title="Return" onBack={onBack} />
        <ThemedText style={styles.errorText}>{error}</ThemedText>
      </>
    );
  }
  if (!ret) {
    return (
      <>
        <AppBar title="Return" onBack={onBack} />
        <ActivityIndicator color={Colors.light.primary} style={{ marginTop: 32 }} />
      </>
    );
  }

  const st = RETURN_STATUS[ret.status] || {};
  return (
    <>
      <AppBar title={ret.returnNumber} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <View style={styles.rowBetween}>
            <ThemedText style={styles.cardTitle}>{ret.distributor?.name}</ThemedText>
            <Chip label={st.label || ret.status} variant={st.variant} />
          </View>
          <ThemedText style={styles.meta}>
            {formatDDMMYYYYOr(ret.returnDate)} · {reasonLabel(ret.reason)}
          </ThemedText>
          {ret.status === 'CREDITED' && ret.creditNote && (
            <>
              <ThemedText style={[styles.amountLine, { color: Colors.light.success }]}>
                Credited {rupees(ret.creditNote.creditedAmount)} on {formatDDMMYYYYOr(ret.creditNote.creditDate)}
              </ThemedText>
              <ThemedText style={styles.meta}>
                Credit note {ret.creditNote.creditNoteNumber || '(no number)'}
                {ret.creditNote.returns?.length > 1 ? ` · covers ${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')}` : ''}
              </ThemedText>
            </>
          )}
          {ret.note ? <ThemedText style={styles.meta}>Note: {ret.note}</ThemedText> : null}
        </Card>

        <ThemedText style={styles.sectionLabel}>Items</ThemedText>
        {ret.items.map((it) => (
          <Card key={it.id} style={styles.lineCard}>
            <ThemedText style={styles.cardTitle}>{it.product?.name}</ThemedText>
            <ThemedText style={styles.meta}>
              Batch {it.batch?.batchNumber} · Exp {formatDDMMYYYYOr(it.batch?.expiryDate)} · {it.qtyLabel || formatQty(it.qtyBase, it.product)}
            </ThemedText>
          </Card>
        ))}

        <View style={{ marginTop: 12 }}>
          <SecondaryButton title={sharing ? 'Preparing PDF…' : 'Share PDF'} icon="share" onPress={sharePdf} disabled={sharing} />
        </View>

        {ret.creditNote?.payment && (
          <>
            <ThemedText style={styles.sectionLabel}>Adjusted in Ledger</ThemedText>
            <Card style={styles.lineCard}>
              {(ret.creditNote.payment.allocations || []).map((a, i) => (
                <ThemedText key={i} style={styles.meta}>
                  {a.allocationType === 'bill'
                    ? `Bill ${a.bill?.invoiceNumber || ''}`
                    : a.allocationType === 'opening_balance'
                      ? 'Opening balance'
                      : 'On account (advance)'}
                  : {rupees(a.allocatedAmount)}
                </ThemedText>
              ))}
            </Card>
          </>
        )}

        {ret.status === 'PENDING' && (
          <View style={{ gap: 10, marginTop: 12 }}>
            <PrimaryButton title="Mark as Credited" icon="done-all" onPress={() => setCreditOpen(true)} disabled={busy} />
            <SecondaryButton title="Reject" icon="close" onPress={() => setRejectOpen(true)} disabled={busy} borderColor={Colors.light.dangerBorder} textColor={Colors.light.danger} />
          </View>
        )}
        {ret.status === 'CREDITED' && ret.creditNote && (
          <View style={{ marginTop: 12 }}>
            <SecondaryButton title="Remove Credit Note" icon="assignment-return" onPress={() => setUndoCreditOpen(true)} disabled={busy} />
          </View>
        )}
        <View style={{ marginTop: 10 }}>
          <SecondaryButton title="Delete Return" icon="delete-outline" onPress={() => setDeleteOpen(true)} disabled={busy} borderColor={Colors.light.dangerBorder} textColor={Colors.light.danger} />
        </View>
      </ScrollView>

      <CreditSheet
        visible={creditOpen}
        ret={ret}
        busy={busy}
        onClose={() => setCreditOpen(false)}
        onSubmit={async (data) => {
          const ok = await act(() => purchaseReturnApi.markCredited(userId, ret.id, data), 'Credited. Ledger me credit line ban gayi.');
          if (ok) setCreditOpen(false);
        }}
      />
      <RejectSheet
        visible={rejectOpen}
        busy={busy}
        onClose={() => setRejectOpen(false)}
        onSubmit={async (restock) => {
          const ok = await act(() => purchaseReturnApi.markRejected(userId, ret.id, { restock }), restock ? 'Rejected. Stock wapas aa gaya.' : 'Rejected.');
          if (ok) setRejectOpen(false);
        }}
      />
      <ConfirmDialog
        visible={undoCreditOpen}
        title="Remove Credit Note?"
        message={`Ledger se ${rupees(ret.creditNote?.creditedAmount)} ka credit hat jaayega aur ${
          ret.creditNote?.returns?.length > 1 ? `${ret.creditNote.returns.map((r) => r.returnNumber).join(', ')} sab` : 'ye return'
        } wapas Pending ho jaayega. Stock nahi badlega.`}
        type="warning"
        confirmText="Remove"
        cancelText="Keep"
        onCancel={() => setUndoCreditOpen(false)}
        onConfirm={async () => {
          setUndoCreditOpen(false);
          const ok = await act(() => purchaseReturnApi.deleteCreditNote(userId, ret.creditNote.id), 'Credit note hata diya. Return wapas Pending hai.');
          if (ok) load();
        }}
      />
      <ConfirmDialog
        visible={deleteOpen}
        title="Delete Return?"
        message={
          ret.status === 'CREDITED'
            ? 'Stock wapas batch me aa jaayega aur ledger se credit hat jaayega.'
            : ret.status === 'REJECTED'
              ? 'Return list se hat jaayega. Stock nahi badlega.'
              : 'Stock wapas batch me aa jaayega.'
        }
        type="danger"
        confirmText="Delete"
        cancelText="Keep"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          setDeleteOpen(false);
          const ok = await act(() => purchaseReturnApi.remove(userId, ret.id), 'Return delete ho gaya');
          if (ok) onBack();
        }}
      />
    </>
  );
}

function CreditSheet({ visible, ret, busy, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(formatDDMMYYYY(new Date()));
  const [ref, setRef] = useState('');
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (visible) {
      setAmount('');
      setDate(formatDDMMYYYY(new Date()));
      setRef('');
      setErr(null);
    }
  }, [visible, ret]);

  const submit = () => {
    const n = parseFloat(amount);
    if (!(n > 0)) return setErr('Actual credit amount daalein');
    const iso = ddmmyyyyToIso(date);
    if (!iso) return setErr('Date DD-MM-YYYY me daalein');
    onSubmit({ creditedAmount: n, creditDate: iso, creditNoteNumber: ref.trim() || undefined });
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <ScrollView style={styles.sheetForm} contentContainerStyle={styles.sheetFormContent} keyboardShouldPersistTaps="handled">
        <ThemedText style={styles.sheetTitle}>Mark as Credited</ThemedText>
        <ThemedText style={styles.meta}>
          Distributor ne jitna actual credit diya wo daalein. Ye ledger me payment ki tarah purane bills pe adjust hoga.
        </ThemedText>
        <FormInput label="Credited amount ₹" required value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <DateField label="Credit date" required value={date} onChange={setDate} />
        <FormInput label="Credit note no." value={ref} onChangeText={setRef} placeholder="Optional" />
        {err ? <ThemedText style={styles.fieldError}>{err}</ThemedText> : null}
        <PrimaryButton title="Save Credit" icon="check" onPress={submit} loading={busy} disabled={busy} />
      </ScrollView>
    </Sheet>
  );
}

function RejectSheet({ visible, busy, onClose, onSubmit }) {
  const [restock, setRestock] = useState(false);
  useEffect(() => {
    if (visible) setRestock(false);
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose}>
      <ThemedText style={styles.sheetTitle}>Reject Return</ThemedText>
      <Pressable style={styles.checkRow} onPress={() => setRestock((v) => !v)}>
        <MaterialIcons name={restock ? 'check-box' : 'check-box-outline-blank'} size={24} color={restock ? Colors.light.primary : Colors.light.iconMuted} />
        <ThemedText style={styles.checkText}>Maal wapas aa gaya, stock me wapas daalo</ThemedText>
      </Pressable>
      <PrimaryButton danger title="Reject" icon="close" onPress={() => onSubmit(restock)} loading={busy} disabled={busy} />
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  content: { padding: 16, paddingBottom: 40 },
  card: { padding: 14, marginBottom: 12 },
  lineCard: { padding: 12, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, flexShrink: 1 },
  meta: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 3 },
  amountLine: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.text, marginTop: 6 },
  noteField: { marginTop: 12 },
  sectionLabel: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.textMuted, marginTop: 10, marginBottom: 6 },
  fieldError: { fontSize: FontSize.small, color: Colors.light.danger, marginBottom: 6 },
  hint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginVertical: 10, },
  empty: { fontSize: FontSize.body, color: Colors.light.textMuted, textAlign: 'center', marginVertical: 12 },
  emptyBox: { alignItems: 'center', marginTop: 40, gap: 6 },
  errorText: { fontSize: FontSize.body, color: Colors.light.danger, textAlign: 'center', marginTop: 32, paddingHorizontal: 16 },
  overList: { ...StyleSheet.absoluteFillObject, backgroundColor: Colors.light.surface },
  rowItem: { marginTop: 8 },
  rowItemName: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  selectMain: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 },
  selectLabel: { flex: 1 },
  selectTextOn: { color: Colors.light.primaryDark },
  clearBtn: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.light.card, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Colors.light.border, paddingHorizontal: 12, marginBottom: 12,
  },
  searchBarInput: { flex: 1, paddingVertical: 10, fontSize: FontSize.body, color: Colors.light.text },
  totalsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  totalTile: { flex: 1, backgroundColor: Colors.light.card, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.light.border, padding: 12 },
  totalLabel: { fontSize: FontSize.small, color: Colors.light.textMuted },
  totalValue: { fontSize: FontSize.heading, fontWeight: '800', marginTop: 2 },
  filterRow: { gap: 8, paddingBottom: 12 },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.sm, backgroundColor: Colors.light.lightGray, borderWidth: 1, borderColor: Colors.light.border },
  filterChipOn: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  filterChipText: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.textMuted },
  filterChipTextOn: { color: Colors.light.primaryDark },
  selectBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: Colors.light.border, borderRadius: Radius.md, padding: 12, backgroundColor: Colors.light.card, marginBottom: 6,
  },
  filterBox: { minHeight: 48, paddingVertical: 0, paddingRight: 0, marginBottom: 12 },
  selectBoxOn: { borderColor: Colors.light.primary, backgroundColor: Colors.light.primaryLight },
  selectBoxError: { borderColor: Colors.light.dangerBorder },
  selectText: { fontSize: FontSize.body, color: Colors.light.text, fontWeight: '600' },
  selectPlaceholder: { fontSize: FontSize.body, color: Colors.light.placeholder },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  addBtnText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  qtyRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  sheetOverlay: { flex: 1, backgroundColor: Colors.light.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: Colors.light.card, borderTopLeftRadius: Radius.md, borderTopRightRadius: Radius.md, padding: 18, gap: 8, maxHeight: '100%' },
  sheetList: { maxHeight: 420, flexShrink: 1 },
  sheetForm: { flexShrink: 1 },
  sheetFormContent: { gap: 8 },
  sheetTitle: { fontSize: FontSize.heading, fontWeight: '800', color: Colors.light.text, marginBottom: 4 },
  searchInput: {
    borderWidth: 1, borderColor: Colors.light.border, borderRadius: Radius.sm, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: FontSize.body, color: Colors.light.text, backgroundColor: Colors.light.surface,
  },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.light.lightGray },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  checkText: { fontSize: FontSize.body, color: Colors.light.text, flex: 1 },
}));
