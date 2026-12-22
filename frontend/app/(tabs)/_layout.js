import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SetuTabBar, TabLabel, TAB_ICON_SIZE, useTabBarStyle } from '@/components/navigation/tabBar';
import { Colors } from '@/constants/theme';

const TABS = [
  { name: 'index', title: 'Home', icon: 'home' },
  { name: 'products', title: 'Products', icon: 'inventory-2' },
  { name: 'explore', title: 'Scan', icon: 'document-scanner' },
  { name: 'sell', title: 'Sell', icon: 'point-of-sale' },
  { name: 'more', title: 'More', icon: 'menu' },
];

function TabLayout() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const tabBarStyle = useTabBarStyle();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === 'auth';

    if (!isAuthenticated && !inAuthGroup) {
      // Redirect to login if not authenticated
      router.replace('/auth/login');
    } else if (isAuthenticated && inAuthGroup) {
      // Redirect to tabs if authenticated and in auth screens
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, segments]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.light.primary} />
      </View>
    );
  }

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors.light.primary,
        tabBarInactiveTintColor: Colors.light.textMuted,
        tabBarLabel: TabLabel,
        tabBarStyle,
        tabBarHideOnKeyboard: true,
        headerShown: false,
        lazy: true,
      }}
      tabBar={(props) => <SetuTabBar {...props} />}
      // The bar already clears the phone's gesture area. A provider per screen measures
      // the space left above the bar, so screens add bottom padding only when it is hidden.
      screenLayout={({ children }) => <SafeAreaProvider>{children}</SafeAreaProvider>}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color }) => <MaterialIcons name={tab.icon} size={TAB_ICON_SIZE} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.light.background,
  },
});

export default TabLayout;
