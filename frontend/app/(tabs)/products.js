import React, { useState, useCallback, useEffect } from 'react';
import { useNavigation, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import ProductsListScreen from '@/components/screens/ProductsListScreen';
import ProductFormScreen from '@/components/screens/ProductFormScreen';
import { useHardwareBack, useHideTabBar } from '@/components/navigation/tabBar';
import ScreenTransition, { useTransitionDirection } from '@/components/ui/ScreenTransition';

/**
 * Products Screen
 * Manages product catalog with list and form views
 */
export default function ProductsScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const [currentView, setCurrentView] = useState('list'); // 'list' | 'form'
  const [selectedProduct, setSelectedProduct] = useState(null);

  const userId = user?.id;

  const [refreshKey, setRefreshKey] = useState(0);

  // The tab stays mounted, so stock changed by a sale or a bill needs a fresh fetch
  // when the user comes back from another tab.
  useEffect(
    () =>
      navigation.addListener('tabPress', () => {
        if (!navigation.isFocused()) setRefreshKey((k) => k + 1);
      }),
    [navigation]
  );

  // Close the form, back to the list
  const handleBack = useCallback(() => {
    setCurrentView('list');
    setSelectedProduct(null);
  }, []);

  useHideTabBar(currentView === 'form');
  useHardwareBack(currentView === 'form' ? handleBack : null);

  // Open product form for editing
  const handleProductPress = useCallback((product) => {
    setSelectedProduct(product);
    setCurrentView('form');
  }, []);

  // Open product form for creating
  const handleAddPress = useCallback(() => {
    setSelectedProduct(null);
    setCurrentView('form');
  }, []);

  // Handle product saved
  const handleProductSaved = useCallback((product) => {
    setCurrentView('list');
    setSelectedProduct(null);
  }, []);

  // Sell this product straight from its row in the list
  const handleSellPress = useCallback(() => {
    router.push('/sales?view=sell');
  }, [router]);

  // Render based on current view
  // How deep the current in-place view is: list 0, form 1.
  const transition = useTransitionDirection(currentView === 'form' ? 1 : 0);

  if (currentView === 'form') {
    return (
      <ScreenTransition key="form" direction={transition}>
        <ProductFormScreen
          userId={userId}
          product={selectedProduct}
          onBack={handleBack}
          onSave={handleProductSaved}
        />
      </ScreenTransition>
    );
  }

  return (
    <ScreenTransition key="list" direction={transition}>
      <ProductsListScreen
        userId={userId}
        refreshKey={refreshKey}
        onProductPress={handleProductPress}
        onAddPress={handleAddPress}
        onSellPress={handleSellPress}
      />
    </ScreenTransition>
  );
}
