import { Redirect, Stack } from 'expo-router';
import { themedScreen } from '@/components/branding/ShopThemeProvider';
import { useAuth } from '@/contexts/AuthContext';

export default function AuthLayout() {
  const { isAuthenticated } = useAuth();
  // The one way out of login, for every shop
  if (isAuthenticated) return <Redirect href="/(tabs)" />;

  return (
    <Stack
      screenLayout={themedScreen}
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="otp" />
    </Stack>
  );
}
