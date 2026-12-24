import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useDistributors, DistributorProvider } from '@/contexts/DistributorContext';
import { PaymentProvider } from '@/contexts/PaymentContext';
import { paymentApi, billApi, purchaseReturnApi } from '@/services/api';
import DistributorsListScreen from '@/components/screens/DistributorsListScreen';
import DistributorFormScreen from '@/components/screens/DistributorFormScreen';
import DistributorDetailScreen from '@/components/screens/DistributorDetailScreen';
import BillDetailsScreen from '@/components/screens/BillDetailsScreen';
import BillFormRedesigned from '@/components/bill-form/BillFormRedesigned';
import Toast from '@/components/ui/Toast';
import ScreenTransition, { useTransitionDirection } from '@/components/ui/ScreenTransition';
import { useHardwareBack } from '@/components/navigation/tabBar';

/**
 * Distributors Screen Content
 * Manages distributor list, form, and detail views
 */
function DistributorsScreenContent() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    distributors,
    selectedDistributor,
    isLoading,
    error,
    fetchDistributors,
    getDistributor,
    getDistributorBills,
    createDistributor,
    updateDistributor,
    deleteDistributor,
    clearSelectedDistributor,
    clearError,
  } = useDistributors();

  const [currentView, setCurrentView] = useState('list'); // 'list' | 'form' | 'detail'
  const [editingDistributor, setEditingDistributor] = useState(null);
  const [viewingBill, setViewingBill] = useState(null);
  const [editingBill, setEditingBill] = useState(null);
  const [distributorBills, setDistributorBills] = useState([]);
  const [billsPage, setBillsPage] = useState(1);
  const [hasMoreBills, setHasMoreBills] = useState(false);
  // Invoice-number search inside one distributor's bills
  const [billSearch, setBillSearch] = useState('');
  const [billsTotal, setBillsTotal] = useState(0);
  const [searchingBills, setSearchingBills] = useState(false);
  const loadedSearch = useRef('');
  const searchSeq = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState({ visible: false, message: '', type: 'info', title: '' });

  // Payment data for distributor detail
  const [distributorPaymentStats, setDistributorPaymentStats] = useState(null);
  const [distributorRecentPayments, setDistributorRecentPayments] = useState([]);

  const userId = user?.id;

  // Fetch distributors on mount
  useEffect(() => {
    if (userId) {
      fetchDistributors(userId);
    }
  }, [userId, fetchDistributors]);

  // Show error toast
  useEffect(() => {
    if (error) {
      showToast(error, 'error', 'Error');
      clearError();
    }
  }, [error, clearError]);

  const showToast = (message, type = 'info', title = '') => {
    setToast({ visible: true, message, type, title });
  };

  const hideToast = () => {
    setToast({ ...toast, visible: false });
  };

  // Navigate back
  const handleBack = useCallback(() => {
    if (currentView === 'form') {
      setCurrentView(editingDistributor ? 'detail' : 'list');
      setEditingDistributor(null);
    } else if (currentView === 'detail') {
      setCurrentView('list');
      clearSelectedDistributor();
      setDistributorBills([]);
      setBillSearch('');
      loadedSearch.current = '';
    } else {
      router.back();
    }
  }, [currentView, editingDistributor, router, clearSelectedDistributor]);

  // Open distributor detail
  const handleDistributorPress = useCallback(async (distributor) => {
    await getDistributor(distributor.id);
    
    // Load bills
    const billsResult = await getDistributorBills(distributor.id, { page: 1, limit: 10 });
    setDistributorBills(billsResult.bills || []);
    setBillsPage(1);
    setBillsTotal(billsResult.total || 0);
    setHasMoreBills((billsResult.bills?.length || 0) < (billsResult.total || 0));
    setBillSearch('');
    loadedSearch.current = '';

    setCurrentView('detail');
  }, [getDistributor, getDistributorBills]);

  // Re-query the distributor's bills when the search text settles. Server-side, so a
  // search also finds older invoices that "Load More" has not brought in yet.
  useEffect(() => {
    if (currentView !== 'detail' || !selectedDistributor?.id) return undefined;
    const query = billSearch.trim();
    if (query === loadedSearch.current) return undefined;
    const seq = ++searchSeq.current;
    setSearchingBills(true);
    const timer = setTimeout(async () => {
      const result = await getDistributorBills(selectedDistributor.id, { page: 1, limit: 10, search: query });
      if (seq !== searchSeq.current) return; // a newer search is in flight
      loadedSearch.current = query;
      setDistributorBills(result.bills || []);
      setBillsPage(1);
      setBillsTotal(result.total || 0);
      setHasMoreBills((result.bills?.length || 0) < (result.total || 0));
      setSearchingBills(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [billSearch, currentView, selectedDistributor?.id, getDistributorBills]);

  // Fetch payment stats when viewing distributor detail
  useEffect(() => {
    async function fetchPaymentData() {
      if (currentView === 'detail' && selectedDistributor?.id) {
        try {
          const result = await paymentApi.getDistributorPayments(selectedDistributor.id, { page: 1, limit: 5 });
          setDistributorPaymentStats(result.stats || null);
          setDistributorRecentPayments(result.payments || []);
        } catch (err) {
          console.log('Could not fetch distributor payments:', err.message);
        }
      }
    }
    fetchPaymentData();
  }, [currentView, selectedDistributor?.id]);

  // Pending returns of the open distributor. Read on focus, not once, so the number is
  // right after crediting a return and coming back. Same totals the returns list shows.
  const [pendingReturns, setPendingReturns] = useState(null);
  const openDistributorId = currentView === 'detail' ? selectedDistributor?.id : null;
  useEffect(() => {
    setPendingReturns(null);
  }, [openDistributorId]);
  useFocusEffect(
    useCallback(() => {
      if (!userId || !openDistributorId) return undefined;
      let stale = false;
      purchaseReturnApi
        .list(userId, { distributorId: openDistributorId, limit: 1 })
        .then((res) => {
          if (!stale) setPendingReturns(res.totals.pendingCount);
        })
        .catch(() => {}); // the button still works without its count
      return () => {
        stale = true;
      };
    }, [userId, openDistributorId])
  );

  // Open add form
  const handleAddPress = useCallback(() => {
    setEditingDistributor(null);
    setCurrentView('form');
  }, []);

  // Open edit form
  const handleEditPress = useCallback(() => {
    setEditingDistributor(selectedDistributor);
    setCurrentView('form');
  }, [selectedDistributor]);

  // Handle form save
  const handleSave = useCallback(async (data) => {
    try {
      if (editingDistributor) {
        await updateDistributor(editingDistributor.id, data);
        showToast('Distributor update ho gaya', 'success', 'Updated');
        
        // Refresh detail view
        await getDistributor(editingDistributor.id);
      } else {
        await createDistributor(userId, data);
        showToast('Distributor jud gaya', 'success', 'Added');
      }
      
      setCurrentView(editingDistributor ? 'detail' : 'list');
      setEditingDistributor(null);
    } catch (err) {
      showToast(err.message || 'Distributor save nahi hua', 'error', 'Error');
    }
  }, [editingDistributor, userId, createDistributor, updateDistributor, getDistributor]);

  // Handle delete
  const handleDelete = useCallback(async () => {
    try {
      await deleteDistributor(selectedDistributor.id);
      showToast('Distributor delete ho gaya', 'success', 'Deleted');
      setCurrentView('list');
      clearSelectedDistributor();
    } catch (err) {
      showToast(err.message || 'Distributor delete nahi hua', 'error', 'Error');
    }
  }, [selectedDistributor, deleteDistributor, clearSelectedDistributor]);

  // Handle refresh
  const handleRefresh = useCallback(async () => {
    if (!userId) return;
    setRefreshing(true);
    await fetchDistributors(userId);
    setRefreshing(false);
  }, [userId, fetchDistributors]);

  // Next page of bills, fetched automatically as the list nears its end.
  // The ref stops the scroll from firing a second request for the same page.
  const loadingMoreBillsRef = useRef(false);
  const [loadingMoreBills, setLoadingMoreBills] = useState(false);
  const handleLoadMoreBills = useCallback(async () => {
    if (!selectedDistributor || !hasMoreBills || loadingMoreBillsRef.current) return;
    loadingMoreBillsRef.current = true;
    setLoadingMoreBills(true);
    try {
      const nextPage = billsPage + 1;
      const billsResult = await getDistributorBills(selectedDistributor.id, {
        page: nextPage,
        limit: 10,
        search: loadedSearch.current || undefined,
      });
      const pageBills = billsResult?.bills || [];

      setDistributorBills(prev => {
        const seen = new Set(prev.map((b) => b.id));
        return [...prev, ...pageBills.filter((b) => !seen.has(b.id))];
      });
      setBillsPage(nextPage);
      setBillsTotal(billsResult?.total || 0);
      // An empty page means the server has nothing more, whatever total said
      setHasMoreBills(pageBills.length > 0 && distributorBills.length + pageBills.length < (billsResult?.total || 0));
    } finally {
      loadingMoreBillsRef.current = false;
      setLoadingMoreBills(false);
    }
  }, [selectedDistributor, hasMoreBills, billsPage, distributorBills.length, getDistributorBills]);

  // Handle bill press — open bill details with whole-bill edit (header + per-item,
  // including re-linking a line to a different catalog product)
  const handleBillPress = useCallback((bill) => {
    setViewingBill(bill);
  }, []);

  /**
   * Re-pull everything an invoice/due date change can move.
   *
   * A date edit is not local to the row it was typed in: the bill list is ordered by
   * invoice date, and the ledger's outstanding/overdue figures are derived from due
   * dates. Patching only the edited row left the list in the old order and the payment
   * summary showing pre-edit numbers, so the same bill appeared to have two different
   * dates depending on where you looked.
   */
  const refreshAfterBillChange = useCallback(async (updatedBill) => {
    // Optimistic: reflect the change immediately in the row the user is looking at.
    if (updatedBill?.id) {
      setDistributorBills((prev) =>
        prev.map((b) => (b.id === updatedBill.id ? { ...b, ...updatedBill } : b))
      );
      setViewingBill((prev) => (prev && prev.id === updatedBill.id ? { ...prev, ...updatedBill } : prev));
    }

    if (!selectedDistributor?.id) return;
    try {
      const [billsResult, paymentResult] = await Promise.all([
        getDistributorBills(selectedDistributor.id, { page: 1, limit: 10, search: loadedSearch.current || undefined }),
        paymentApi.getDistributorPayments(selectedDistributor.id, { page: 1, limit: 5 }).catch(() => null),
      ]);
      setDistributorBills(billsResult.bills || []);
      setBillsPage(1);
      setBillsTotal(billsResult.total || 0);
      setHasMoreBills((billsResult.bills?.length || 0) < (billsResult.total || 0));
      if (paymentResult) {
        setDistributorPaymentStats(paymentResult.stats || null);
        setDistributorRecentPayments(paymentResult.payments || []);
      }
    } catch {
      // Non-fatal — the optimistic patch above still stands.
    }
  }, [selectedDistributor, getDistributorBills]);

  /**
   * Delete an uploaded bill from the distributor's list.
   *
   * Destructive and it moves stock — the backend reverses the batch quantities this bill
   * put on the shelf — so the confirm names what goes. The impact is fetched first
   * rather than guessed at; if that call fails we still allow the delete, with a
   * generic warning.
   */
  const handleBillDelete = useCallback(async (bill) => {
    let impact = null;
    try {
      impact = await billApi.getBillDeleteImpact(bill.id);
    } catch {
      // Non-fatal — fall back to a generic message.
    }

    const parts = [
      impact
        ? `${impact.itemCount} item hat jayenge.`
        : 'Iske items hat jayenge.',
    ];
    if (impact?.stockAffectedCount > 0) {
      parts.push(
        `Inme se ${impact.stockAffectedCount} ne stock badhaya tha, wo stock kam ho jayega.`
      );
    }
    parts.push('Ye wapas nahi hoga.');

    Alert.alert(
      `Delete invoice ${bill.invoiceNumber || '(no number)'}?`,
      parts.join(String.fromCharCode(10, 10)),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await billApi.deleteBill(bill.id);
              // Drop the row straight away, then re-pull so the ledger totals and
              // ordering reflect the removal too.
              setDistributorBills((prev) => prev.filter((b) => b.id !== bill.id));
              await refreshAfterBillChange();
              const warnings = res?.stock?.warnings || [];
              if (warnings.length > 0) {
                showToast(warnings[0], 'warning', 'Stock minus me chala gaya');
              } else {
                showToast('Bill delete ho gaya', 'success', 'Deleted');
              }
            } catch (err) {
              showToast(err.message || 'Bill delete nahi hua', 'error', 'Error');
            }
          },
        },
      ]
    );
  }, [showToast, refreshAfterBillChange]);

  // Drop into the full OCR-review-style form for heavier changes
  const handleBillEdit = useCallback((bill) => {
    setViewingBill(null);
    setEditingBill(bill);
  }, []);


  const handleSaveBillEdit = useCallback(async (formData) => {
    try {
      await billApi.updateBill(editingBill.id, formData);
      setEditingBill(null);
      showToast('Bill update ho gaya', 'success', 'Updated');
      await refreshAfterBillChange();
    } catch (err) {
      showToast(err.message || 'Bill save nahi hua', 'error', 'Error');
    }
  }, [editingBill, refreshAfterBillChange]);

  const handleCancelBillEdit = useCallback(() => {
    setEditingBill(null);
  }, []);

  // Navigate to payments screen filtered by this distributor
  const handleViewPayments = useCallback(() => {
    if (selectedDistributor?.id) {
      router.push({
        pathname: '/payments',
        params: { distributorId: selectedDistributor.id },
      });
    }
  }, [selectedDistributor, router]);

  // Render based on current view
  // How deep the current in-place view is: list 0, detail 1, edit 2+.
  const transition = useTransitionDirection(editingBill ? 3 : viewingBill ? 2 : currentView === 'form' ? 2 : currentView === 'detail' ? 1 : 0);
  // Phone back does what the back arrow on screen does, instead of leaving the whole route
  useHardwareBack(editingBill ? handleCancelBillEdit : viewingBill ? () => setViewingBill(null) : currentView !== 'list' ? handleBack : null);

  if (editingBill) {
    return (
      <ScreenTransition key="bill-edit" direction={transition}>
        <BillFormRedesigned
          initialData={editingBill}
          editMode
          onSubmit={handleSaveBillEdit}
          onCancel={handleCancelBillEdit}
        />
        <Toast
          visible={toast.visible}
          message={toast.message}
          type={toast.type}
          title={toast.title}
          onHide={hideToast}
        />
      </ScreenTransition>
    );
  }

  if (viewingBill) {
    return (
      <ScreenTransition key="bill-detail" direction={transition}>
        <BillDetailsScreen
          bill={viewingBill}
          userId={userId}
          onBack={() => setViewingBill(null)}
          onEdit={handleBillEdit}
          onRefresh={refreshAfterBillChange}
        />
        <Toast
          visible={toast.visible}
          message={toast.message}
          type={toast.type}
          title={toast.title}
          onHide={hideToast}
        />
      </ScreenTransition>
    );
  }

  if (currentView === 'form') {
    return (
      <ScreenTransition key="form" direction={transition}>
        <DistributorFormScreen
          distributor={editingDistributor}
          onBack={handleBack}
          onSave={handleSave}
          isLoading={isLoading}
        />
        <Toast
          visible={toast.visible}
          message={toast.message}
          type={toast.type}
          title={toast.title}
          onHide={hideToast}
        />
      </ScreenTransition>
    );
  }

  if (currentView === 'detail') {
    return (
      <ScreenTransition key="detail" direction={transition}>
        <DistributorDetailScreen
          distributor={selectedDistributor}
          bills={distributorBills}
          billsTotal={billsTotal}
          billSearch={billSearch}
          onBillSearchChange={setBillSearch}
          searchingBills={searchingBills}
          onBack={handleBack}
          onEdit={handleEditPress}
          onDelete={handleDelete}
          onBillPress={handleBillPress}
          onBillDelete={handleBillDelete}
          onLoadMoreBills={handleLoadMoreBills}
          loadingMoreBills={loadingMoreBills}
          loading={isLoading}
          hasMoreBills={hasMoreBills}
          paymentStats={distributorPaymentStats}
          recentPayments={distributorRecentPayments}
          onViewPayments={handleViewPayments}
          pendingReturns={pendingReturns}
        />
        <Toast
          visible={toast.visible}
          message={toast.message}
          type={toast.type}
          title={toast.title}
          onHide={hideToast}
        />
      </ScreenTransition>
    );
  }

  return (
    <ScreenTransition key="list" direction={transition}>
      <DistributorsListScreen
        distributors={distributors}
        onDistributorPress={handleDistributorPress}
        onAddPress={handleAddPress}
        onBack={handleBack}
        onRefresh={handleRefresh}
        loading={isLoading}
        refreshing={refreshing}
      />
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        title={toast.title}
        onHide={hideToast}
      />
    </ScreenTransition>
  );
}

/**
 * Distributors Screen
 * Wraps content with DistributorProvider
 */
export default function DistributorsScreen() {
  return (
    <PaymentProvider>
      <DistributorProvider>
        <DistributorsScreenContent />
      </DistributorProvider>
    </PaymentProvider>
  );
}
