import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import AppBar from '@/components/ui/AppBar';
import PrimaryButton from '@/components/ui/PrimaryButton';
import DateField from '@/components/ui/DateField';
import { ddmmyyyyToIso, isoToDdmmyyyy } from '@/utils/dateFormat';
import { Colors, FontSize, Radius, themedStyles } from '@/constants/theme';

/**
 * Export Data — Excel/PDF/CSV export of everything in Setu.
 *
 * Three steps: pick a type, set filters, choose a format. The row count is always
 * shown before generating, and the finished file goes straight to the native share
 * sheet (WhatsApp is the path most pharmacists actually use).
 */

const EXPORT_TYPES = [
  {
    key: 'purchases',
    title: 'Purchase Entries',
    subtitle: 'Marg, Logic, Tally ke liye',
    detail: 'Har item ki ek row, saath me accountant ke liye GST summary.',
    icon: 'receipt-long',
    get color() { return Colors.light.primary; },
    get background() { return Colors.light.primaryLight; },
    hasDateRange: true,
    hasDistributor: true,
  },
  {
    key: 'expiry',
    title: 'Expiry Report',
    subtitle: 'Distributor ke liye return list',
    detail: 'Product, batch, expiry aur qty. Chahein to har distributor ki alag sheet.',
    icon: 'error-outline',
    color: Colors.light.warning,
    background: Colors.light.warningLight,
    hasExpiryWindow: true,
    hasGrouping: true,
  },
  {
    key: 'sales',
    title: 'Sale Register',
    subtitle: 'Roz ki sale, H1 register ke saath',
    detail: 'Date, product, batch, qty aur price. Sirf H1/NRX bhi nikal sakte hain.',
    icon: 'shopping-cart',
    color: Colors.light.success,
    background: Colors.light.successLight,
    hasDateRange: true,
    hasScheduleFilter: true,
  },
  {
    key: 'ledger',
    title: 'Distributor Ledger',
    subtitle: 'Statement aur payment list',
    detail: 'Ek file me ek distributor: chalta balance aur saare payment.',
    icon: 'account-balance-wallet',
    ionIcon: 'account-balance-wallet',
    color: Colors.light.danger,
    background: Colors.light.dangerLight,
    requiresDistributor: true,
  },
];

const EXPIRY_WINDOWS = [
  { key: 30, label: '30 days' },
  { key: 60, label: '60 days' },
  { key: 90, label: '90 days' },
  { key: 180, label: '180 days' },
  { key: null, label: 'All' },
];

// ---------- date helpers ----------
function toIso(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}



function presetRange(preset) {
  const now = new Date();
  const today = toIso(now);

  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week': {
      // Current week, Monday through today
      const day = now.getDay(); // 0 = Sunday
      const monday = new Date(now);
      monday.setDate(now.getDate() - (day === 0 ? 6 : day - 1));
      return { from: toIso(monday), to: today };
    }
    case 'month': {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toIso(first), to: today };
    }
    default:
      return { from: null, to: null };
  }
}

// ============================================================
// Distributor picker
// ============================================================
function DistributorPicker({ visible, distributors, selectedIds, multi, onToggle, onClose }) {
  const [query, setQuery] = useState('');
  const filtered = distributors.filter((d) =>
    d.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <AppBar title="Select Distributor" onBack={onClose} />
        <View style={styles.searchBar}>
          <MaterialIcons name="search" size={20} color={Colors.light.iconMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search distributors…"
            placeholderTextColor={Colors.light.placeholder}
          />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {filtered.map((d) => {
            const selected = selectedIds.includes(d.id);
            return (
              <Pressable
                key={d.id}
                style={[styles.pickerRow, selected && styles.pickerRowSelected]}
                onPress={() => onToggle(d)}
              >
                <View style={styles.pickerAvatar}>
                  <ThemedText style={styles.pickerAvatarText}>
                    {d.name.charAt(0).toUpperCase()}
                  </ThemedText>
                </View>
                <ThemedText style={styles.pickerRowText}>{d.name}</ThemedText>
                {selected && <MaterialIcons name="check-circle" size={24} color={Colors.light.primary} />}
              </Pressable>
            );
          })}
          {filtered.length === 0 && (
            <ThemedText style={styles.emptyHint}>Koi distributor nahi mila</ThemedText>
          )}
        </ScrollView>
        {multi && (
          <View style={styles.pickerFooter}>
            <PrimaryButton title="Done" onPress={onClose} />
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

// ============================================================
// Export screen
// ============================================================
export default function ExportScreen({
  distributors = [],
  onBack,
  onPreview,
  onGenerate,
  isGenerating = false,
}) {
  const [selectedType, setSelectedType] = useState(null);
  const [preset, setPreset] = useState('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [withinDays, setWithinDays] = useState(90);
  const [groupByDistributor, setGroupByDistributor] = useState(false);
  const [scheduleOnly, setScheduleOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [distributorIds, setDistributorIds] = useState([]);
  const [format, setFormat] = useState('xlsx');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const config = EXPORT_TYPES.find((t) => t.key === selectedType);

  const filters = useMemo(() => {
    if (!config) return {};
    const range = preset === 'custom'
      ? { from: ddmmyyyyToIso(customFrom), to: ddmmyyyyToIso(customTo) }
      : presetRange(preset);

    const built = { includeArchived };

    if (config.hasDateRange) {
      if (range.from) built.from = range.from;
      if (range.to) built.to = range.to;
    }
    if (config.hasExpiryWindow && withinDays !== null) built.withinDays = withinDays;
    if (config.hasGrouping) built.groupByDistributor = groupByDistributor;
    if (config.hasScheduleFilter && scheduleOnly) built.scheduleOnly = true;
    if (config.hasDistributor && distributorIds.length > 0) built.distributorIds = distributorIds;
    if (config.requiresDistributor && distributorIds.length > 0) {
      built.distributorId = distributorIds[0];
    }
    return built;
  }, [
    config, preset, customFrom, customTo, withinDays, groupByDistributor,
    scheduleOnly, includeArchived, distributorIds,
  ]);

  // A ledger export is meaningless without a distributor chosen
  const missingDistributor = !!config?.requiresDistributor && distributorIds.length === 0;

  // Refresh the row count whenever the filters change
  useEffect(() => {
    if (!config || missingDistributor) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    (async () => {
      const result = await onPreview(selectedType, filters);
      if (!cancelled) {
        setPreview(result);
        setPreviewLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [config, selectedType, filters, missingDistributor, onPreview]);

  const handleToggleDistributor = useCallback((distributor) => {
    const multi = !config?.requiresDistributor;
    setDistributorIds((prev) => {
      if (!multi) return [distributor.id];
      return prev.includes(distributor.id)
        ? prev.filter((id) => id !== distributor.id)
        : [...prev, distributor.id];
    });
    if (config?.requiresDistributor) setPickerVisible(false);
  }, [config]);

  const handleGenerate = useCallback(() => {
    onGenerate(selectedType, filters, format);
  }, [onGenerate, selectedType, filters, format]);

  const resetFilters = useCallback(() => {
    setPreset('month');
    setCustomFrom('');
    setCustomTo('');
    setWithinDays(90);
    setGroupByDistributor(false);
    setScheduleOnly(false);
    setIncludeArchived(false);
    setDistributorIds([]);
    setFormat('xlsx');
    setPreview(null);
  }, []);

  // ===== Step 1: pick a type =====
  if (!config) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <AppBar title="Export Data" onBack={onBack} />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <ThemedText style={styles.introText}>
            Apna data Excel ya PDF me nikalein: ERP, accountant ya distributor ke liye.
          </ThemedText>

          {EXPORT_TYPES.map((type) => (
            <Pressable
              key={type.key}
              style={({ pressed }) => [styles.typeCard, pressed && styles.typeCardPressed]}
              onPress={() => { resetFilters(); setSelectedType(type.key); }}
            >
              <View style={[styles.typeIcon, { backgroundColor: type.background }]}>
                <MaterialIcons name={type.ionIcon || type.icon} size={24} color={type.color} />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.typeTitle}>{type.title}</ThemedText>
                <ThemedText style={styles.typeSubtitle}>{type.subtitle}</ThemedText>
                <ThemedText style={styles.typeDetail}>{type.detail}</ThemedText>
              </View>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.textMuted} />
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ===== Steps 2 & 3: filters + format =====
  const noData = preview && preview.rowCount === 0;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <AppBar title={config.title} onBack={() => setSelectedType(null)} />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Date range */}
        {config.hasDateRange && (
          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>Date Range</ThemedText>
            <View style={styles.chipRow}>
              {[
                { key: 'today', label: 'Today' },
                { key: 'week', label: 'This week' },
                { key: 'month', label: 'This month' },
                { key: 'custom', label: 'Custom' },
              ].map((option) => (
                <Pressable
                  key={option.key}
                  style={[styles.chip, preset === option.key && styles.chipActive]}
                  onPress={() => setPreset(option.key)}
                >
                  <ThemedText style={[styles.chipText, preset === option.key && styles.chipTextActive]}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>

            {preset === 'custom' ? (
              <View style={styles.row}>
                <View style={styles.halfField}>
                  <DateField label="From" value={customFrom} onChange={setCustomFrom} />
                </View>
                <View style={styles.halfField}>
                  <DateField label="To" value={customTo} onChange={setCustomTo} />
                </View>
              </View>
            ) : (
              <ThemedText style={styles.rangeHint}>
                {isoToDdmmyyyy(presetRange(preset).from)} to {isoToDdmmyyyy(presetRange(preset).to)}
              </ThemedText>
            )}
          </View>
        )}

        {/* Expiry window */}
        {config.hasExpiryWindow && (
          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>Expiring Within</ThemedText>
            <View style={styles.chipRow}>
              {EXPIRY_WINDOWS.map((option) => (
                <Pressable
                  key={String(option.key)}
                  style={[styles.chip, withinDays === option.key && styles.chipActive]}
                  onPress={() => setWithinDays(option.key)}
                >
                  <ThemedText style={[styles.chipText, withinDays === option.key && styles.chipTextActive]}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Distributor */}
        {(config.hasDistributor || config.requiresDistributor) && (
          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>
              Distributor{config.requiresDistributor ? '' : ' (optional)'}
            </ThemedText>
            <Pressable style={styles.selectorRow} onPress={() => setPickerVisible(true)}>
              <MaterialIcons name="business" size={20} color={Colors.light.textMuted} />
              <ThemedText style={styles.selectorText}>
                {distributorIds.length === 0
                  ? config.requiresDistributor ? 'Choose a distributor' : 'All distributors'
                  : distributorIds.length === 1
                  ? distributors.find((d) => d.id === distributorIds[0])?.name || '1 selected'
                  : `${distributorIds.length} selected`}
              </ThemedText>
              <MaterialIcons name="chevron-right" size={20} color={Colors.light.iconMuted} />
            </Pressable>
          </View>
        )}

        {/* Toggles */}
        {(config.hasGrouping || config.hasScheduleFilter) && (
          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>Options</ThemedText>
            {config.hasGrouping && (
              <Pressable
                style={styles.toggleRow}
                onPress={() => setGroupByDistributor((v) => !v)}
              >
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.toggleLabel}>One sheet per distributor</ThemedText>
                  <ThemedText style={styles.toggleHint}>
                    Har distributor ko sirf uski list bhejein
                  </ThemedText>
                </View>
                <View style={[styles.toggle, groupByDistributor && styles.toggleOn]}>
                  <View style={[styles.toggleKnob, groupByDistributor && styles.toggleKnobOn]} />
                </View>
              </Pressable>
            )}
            {config.hasScheduleFilter && (
              <Pressable style={styles.toggleRow} onPress={() => setScheduleOnly((v) => !v)}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.toggleLabel}>Schedule H1 / NRX only</ThemedText>
                  <ThemedText style={styles.toggleHint}>
                    Drug inspector yahi register mangta hai
                  </ThemedText>
                </View>
                <View style={[styles.toggle, scheduleOnly && styles.toggleOn]}>
                  <View style={[styles.toggleKnob, scheduleOnly && styles.toggleKnobOn]} />
                </View>
              </Pressable>
            )}
          </View>
        )}

        {/* Archived toggle — off by default, per the export rules */}
        <View style={styles.section}>
          <Pressable style={styles.toggleRow} onPress={() => setIncludeArchived((v) => !v)}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.toggleLabel}>Include archived records</ThemedText>
              <ThemedText style={styles.toggleHint}>Normally off rehta hai</ThemedText>
            </View>
            <View style={[styles.toggle, includeArchived && styles.toggleOn]}>
              <View style={[styles.toggleKnob, includeArchived && styles.toggleKnobOn]} />
            </View>
          </Pressable>
        </View>

        {/* Format */}
        <View style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Format</ThemedText>
          <View style={styles.chipRow}>
            {[
              { key: 'xlsx', label: 'Excel (.xlsx)' },
              { key: 'pdf', label: 'PDF' },
              { key: 'csv', label: 'CSV' },
            ].map((option) => (
              <Pressable
                key={option.key}
                style={[styles.formatChip, format === option.key && styles.chipActive]}
                onPress={() => setFormat(option.key)}
              >
                <ThemedText style={[styles.chipText, format === option.key && styles.chipTextActive]}>
                  {option.label}
                </ThemedText>
              </Pressable>
            ))}
          </View>
          {format === 'pdf' && (
            <ThemedText style={styles.formatHint}>
              PDF me upar aapki pharmacy ka naam aur logo aayega.
            </ThemedText>
          )}
          {format === 'csv' && config.key === 'purchases' && (
            <ThemedText style={styles.formatHint}>
              CSV me sirf purchase rows aati hain. GST summary ke liye Excel chunein.
            </ThemedText>
          )}
          {format === 'csv' && config.hasGrouping && groupByDistributor && (
            <ThemedText style={styles.formatHint}>
              CSV me ek hi sheet hoti hai. Alag sheet ke liye Excel chunein.
            </ThemedText>
          )}
        </View>

        {/* Row count preview */}
        <View style={[styles.previewCard, noData && styles.previewCardEmpty]}>
          {previewLoading ? (
            <ActivityIndicator color={Colors.light.primary} />
          ) : missingDistributor ? (
            <ThemedText style={styles.previewTextEmpty}>
              Aage badhne ke liye distributor chunein
            </ThemedText>
          ) : (
            <>
              <MaterialIcons
                name={noData ? 'info-outline' : 'check-circle'}
                size={20}
                color={noData ? Colors.light.warning : Colors.light.success}
              />
              <ThemedText style={[styles.previewText, noData && styles.previewTextEmpty]}>
                {preview?.summary || 'Filter chunein'}
              </ThemedText>
            </>
          )}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton
          title={isGenerating ? 'Generating…' : 'Generate & Share'}
          icon="share"
          onPress={handleGenerate}
          loading={isGenerating}
          disabled={isGenerating || previewLoading || noData || missingDistributor}
        />
      </View>

      <DistributorPicker
        visible={pickerVisible}
        distributors={distributors}
        selectedIds={distributorIds}
        multi={!config.requiresDistributor}
        onToggle={handleToggleDistributor}
        onClose={() => setPickerVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  container: { flex: 1, backgroundColor: Colors.light.surface },
  scrollContent: { padding: 16, paddingBottom: 32 },

  introText: { fontSize: FontSize.body, color: Colors.light.textMuted, marginBottom: 18 },

  typeCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 14, backgroundColor: Colors.light.card,
    borderRadius: Radius.md, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  typeCardPressed: { opacity: 0.85, backgroundColor: Colors.light.surface },
  typeIcon: {
    width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center',
  },
  typeTitle: { fontSize: FontSize.heading, fontWeight: '700', color: Colors.light.text },
  typeSubtitle: { fontSize: FontSize.small, fontWeight: '600', color: Colors.light.primary, marginTop: 2 },
  typeDetail: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 5, },

  section: { marginBottom: 20 },
  sectionTitle: {
    fontSize: FontSize.small, fontWeight: '700', color: Colors.light.textMuted, textTransform: 'uppercase',
 marginBottom: 10,
  },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.sm, backgroundColor: Colors.light.card,
    borderWidth: 1.5, borderColor: Colors.light.border,
  },
  formatChip: {
    flex: 1, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: Radius.sm, backgroundColor: Colors.light.card, borderWidth: 1.5, borderColor: Colors.light.border,
  },
  chipActive: { backgroundColor: Colors.light.primaryLight, borderColor: Colors.light.primary },
  chipText: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.textMuted },
  chipTextActive: { color: Colors.light.primary, fontWeight: '700' },

  rangeHint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 10, fontWeight: '600' },
  formatHint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 10, },

  row: { flexDirection: 'row', gap: 12, marginTop: 12 },
  halfField: { flex: 1 },

  selectorRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.card,
    borderRadius: Radius.sm, padding: 14, borderWidth: 1.5, borderColor: Colors.light.border,
  },
  selectorText: { flex: 1, fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.light.card,
    borderRadius: Radius.sm, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: Colors.light.lightGray,
  },
  toggleLabel: { fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  toggleHint: { fontSize: FontSize.small, color: Colors.light.textMuted, marginTop: 2 },
  toggle: {
    width: 46, height: 27, borderRadius: Radius.sm, backgroundColor: Colors.light.border,
    padding: 3, justifyContent: 'center',
  },
  toggleOn: { backgroundColor: Colors.light.primary },
  toggleKnob: {
    width: 21, height: 21, borderRadius: 11, backgroundColor: Colors.light.card,
  },
  toggleKnobOn: { alignSelf: 'flex-end' },

  previewCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    backgroundColor: Colors.light.successLight, borderRadius: Radius.md, padding: 16, minHeight: 56,
  },
  previewCardEmpty: { backgroundColor: Colors.light.warningLight },
  previewText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.success },
  previewTextEmpty: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.warning },

  footer: {
    padding: 16, backgroundColor: Colors.light.card, borderTopWidth: 1, borderTopColor: Colors.light.border,
  },

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.light.card,
    marginHorizontal: 16, marginTop: 16, paddingHorizontal: 14, borderRadius: Radius.sm,
    borderWidth: 1.5, borderColor: Colors.light.border,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: FontSize.body, color: Colors.light.text },
  pickerRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.light.card,
    borderRadius: Radius.md, padding: 14, marginBottom: 12, borderWidth: 1.5, borderColor: Colors.light.border,
  },
  pickerRowSelected: { borderColor: Colors.light.primary, backgroundColor: Colors.light.primaryLight },
  pickerAvatar: {
    width: 36, height: 36, borderRadius: Radius.sm, backgroundColor: Colors.light.primaryLight,
    justifyContent: 'center', alignItems: 'center',
  },
  pickerAvatarText: { fontSize: FontSize.body, fontWeight: '700', color: Colors.light.primary },
  pickerRowText: { flex: 1, fontSize: FontSize.body, fontWeight: '600', color: Colors.light.text },
  pickerFooter: { padding: 16, borderTopWidth: 1, borderTopColor: Colors.light.border, backgroundColor: Colors.light.card },
  emptyHint: { textAlign: 'center', color: Colors.light.textMuted, marginTop: 32, fontSize: FontSize.body },
}));
