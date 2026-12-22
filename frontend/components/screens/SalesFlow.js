import React, { useState, useCallback, useEffect } from 'react';
import { useNavigation, useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { SalesProvider, useSales } from '@/contexts/SalesContext';
import QuickSellScreen from '@/components/screens/QuickSellScreen';
import DailySaleRegisterScreen from '@/components/screens/DailySaleRegisterScreen';
import PendingBillsScreen from '@/components/screens/PendingBillsScreen';
import Toast from '@/components/ui/Toast';
import { useHardwareBack, useHideTabBar } from '@/components/navigation/tabBar';
import ScreenTransition, { useTransitionDirection } from '@/components/ui/ScreenTransition';

/**
 * Quick Sell + Daily Sale Register.
 *
 * Views: register (default) | sell | pending
 * Used by the Sell tab (inTab: every tap on the tab opens Quick Sell) and by the
 * /sales route (Daily Sales from More; /sales?view=sell from a product row).
 */
function SalesFlowContent({ inTab }) {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams();
  const { user } = useAuth();
  const userId = user?.id;

  const {
    register,
    registerDate,
    pending,
    searchResults,
    isLoading,
    isSaving,
    error,
    fetchRegister,
    fetchPending,
    searchSales,
    clearSearch,
    fetchBatches,
    previewAllocation,
    createSale,
    convertToBill,
    clearError,
  } = useSales();

  const [view, setView] = useState(inTab || params?.view === 'sell' ? 'sell' : 'register');
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });

  const showToast = useCallback(
    (message, type = 'info', title = '') => setToast({ visible: true, message, type, title }),
    []
  );
  const hideToast = useCallback(() => setToast((t) => ({ ...t, visible: false })), []);

  useEffect(() => {
    if (userId) fetchRegister(userId);
  }, [userId, fetchRegister]);

  useEffect(() => {
    if (error) {
      showToast(error, 'error', 'Error');
      clearError();
    }
  }, [error, clearError, showToast]);

  const handleBack = useCallback(() => {
    if (view === 'register') {
      router.back();
    } else {
      setView('register');
      fetchRegister(userId, registerDate);
    }
  }, [view, router, fetchRegister, userId, registerDate]);

  useEffect(() => {
    if (!inTab) return undefined;
    return navigation.addListener('tabPress', () => setView('sell'));
  }, [inTab, navigation]);

  useHideTabBar(inTab && view !== 'register');
  // Quick Sell and Pending Bills handle the Android back button themselves
  const handleRegisterBack = inTab ? undefined : handleBack;

  const handleSaveSale = useCallback(async (data) => {
    try {
      const response = await createSale(userId, data);
      const firstItem = response.sale.items[0];
      const summary = firstItem
        ? `${firstItem.quantityLabel} ${firstItem.productName}`
        : `${response.sale.itemCount} items`;

      if (response.warnings?.length > 0) {
        // Stock mismatch is surfaced, never blocking — the sale is already saved
        showToast(response.warnings[0], 'warning', 'Sale recorded · stock mismatch');
      } else if (response.sale.status === 'billed') {
        showToast(`Sale recorded and billed · ${summary}`, 'success', 'Schedule sale billed');
      } else {
        showToast(`Sale recorded · ${summary}`, 'success', 'Saved');
      }
      setView('register');
    } catch (err) {
      showToast(err.message || 'Failed to record sale', 'error', 'Save Failed');
    }
  }, [createSale, userId, showToast]);

  const handleOpenPending = useCallback(async () => {
    setView('pending');
    await fetchPending(userId);
  }, [fetchPending, userId]);

  const handleConvert = useCallback(async (saleId, data) => {
    try {
      await convertToBill(userId, saleId, data);
      showToast('Bill created successfully', 'success', 'Billed');
    } catch (err) {
      showToast(err.message || 'Failed to create bill', 'error', 'Error');
    }
  }, [convertToBill, userId, showToast]);

  const handleConvertMany = useCallback(async (saleIds) => {
    let ok = 0;
    const failures = [];
    for (const saleId of saleIds) {
      try {
        // Prices already on the sale lines carry over untouched
        await convertToBill(userId, saleId, {});
        ok++;
      } catch (err) {
        failures.push(err.message);
      }
    }
    if (failures.length === 0) {
      showToast(`${ok} sale${ok === 1 ? '' : 's'} billed`, 'success', 'Billed');
    } else {
      showToast(`${ok} billed, ${failures.length} failed: ${failures[0]}`, 'warning', 'Partially billed');
    }
  }, [convertToBill, userId, showToast]);

  const handleSalePress = useCallback(async (sale) => {
    // A quick sale taps straight through to its billing form; an already-billed
    // one has nothing to do here.
    if (sale?.status === 'quick') {
      await handleOpenPending();
    }
  }, [handleOpenPending]);

  // How deep the current in-place view is: list 0, detail 1, edit 2+.
  const transition = useTransitionDirection(view === 'sell' || view === 'pending' ? 1 : 0);

  if (view === 'sell') {
    return (
      <ScreenTransition key="sell" direction={transition}>
        <QuickSellScreen
          userId={userId}
          onBack={handleBack}
          onSave={handleSaveSale}
          fetchBatches={fetchBatches}
          previewAllocation={previewAllocation}
          isSaving={isSaving}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  if (view === 'pending') {
    return (
      <ScreenTransition key="pending" direction={transition}>
        <PendingBillsScreen
          pending={pending}
          loading={isLoading}
          isSaving={isSaving}
          onBack={handleBack}
          onConvert={handleConvert}
          onConvertMany={handleConvertMany}
        />
        <Toast {...toast} onHide={hideToast} />
      </ScreenTransition>
    );
  }

  return (
    <ScreenTransition key="list" direction={transition}>
      <DailySaleRegisterScreen
        register={register}
        registerDate={registerDate}
        searchResults={searchResults}
        loading={isLoading}
        onBack={handleRegisterBack}
        onChangeDate={(date) => fetchRegister(userId, date)}
        onSearch={(query) => searchSales(userId, query)}
        onClearSearch={clearSearch}
        onSalePress={handleSalePress}
        onSellPress={() => setView('sell')}
        onPendingPress={handleOpenPending}
      />
      <Toast {...toast} onHide={hideToast} />
    </ScreenTransition>
  );
}

export default function SalesFlow({ inTab = false }) {
  return (
    <SalesProvider>
      <SalesFlowContent inTab={inTab} />
    </SalesProvider>
  );
}
