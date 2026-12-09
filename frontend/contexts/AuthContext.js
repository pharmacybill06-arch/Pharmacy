import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { authApi, userApi, setAuthToken, setUnauthorizedHandler } from '../services/api';
import { registerForPushNotificationsAsync } from '../utils/pushNotifications';
import { queryClient } from '../lib/queryClient';

async function registerPushTokenForUser(userId) {
  try {
    const token = await registerForPushNotificationsAsync();
    if (token) {
      await userApi.savePushToken(userId, token);
    }
  } catch (error) {
    console.warn('[Auth] Push token registration failed:', error.message);
  }
}

const AUTH_STORAGE_KEY = 'pharmacy_bill_auth';
const AUTH_FILE_PATH = `${FileSystem.documentDirectory}auth_data.json`;

// File-system based persistent storage (no native module rebuild needed)
const Storage = {
  getItem: async (key) => {
    try {
      const info = await FileSystem.getInfoAsync(AUTH_FILE_PATH);
      if (!info.exists) return null;
      const content = await FileSystem.readAsStringAsync(AUTH_FILE_PATH);
      const data = JSON.parse(content);
      return data[key] || null;
    } catch (e) {
      console.warn('[Storage] getItem error:', e.message);
      return null;
    }
  },
  setItem: async (key, value) => {
    try {
      let data = {};
      const info = await FileSystem.getInfoAsync(AUTH_FILE_PATH);
      if (info.exists) {
        const content = await FileSystem.readAsStringAsync(AUTH_FILE_PATH);
        data = JSON.parse(content);
      }
      data[key] = value;
      await FileSystem.writeAsStringAsync(AUTH_FILE_PATH, JSON.stringify(data));
    } catch (e) {
      console.warn('[Storage] setItem error:', e.message);
    }
  },
  removeItem: async (key) => {
    try {
      const info = await FileSystem.getInfoAsync(AUTH_FILE_PATH);
      if (!info.exists) return;
      const content = await FileSystem.readAsStringAsync(AUTH_FILE_PATH);
      const data = JSON.parse(content);
      delete data[key];
      await FileSystem.writeAsStringAsync(AUTH_FILE_PATH, JSON.stringify(data));
    } catch (e) {
      console.warn('[Storage] removeItem error:', e.message);
    }
  },
};

// The login token lives in the OS keychain/keystore (expo-secure-store). If the native
// module isn't in this build, fall back to the app's private file storage.
const TOKEN_KEY = 'setu_auth_token';
let SecureStore = null;
try {
  // eslint-disable-next-line global-require
  SecureStore = require('expo-secure-store');
} catch (e) {
  SecureStore = null;
}
const TokenStore = {
  get: async () => {
    try {
      if (SecureStore?.getItemAsync) return await SecureStore.getItemAsync(TOKEN_KEY);
    } catch (e) { /* fall through */ }
    return Storage.getItem(TOKEN_KEY);
  },
  set: async (token) => {
    try {
      if (SecureStore?.setItemAsync) return await SecureStore.setItemAsync(TOKEN_KEY, token);
    } catch (e) { /* fall through */ }
    return Storage.setItem(TOKEN_KEY, token);
  },
  clear: async () => {
    try { if (SecureStore?.deleteItemAsync) await SecureStore.deleteItemAsync(TOKEN_KEY); } catch (e) { /* ignore */ }
    await Storage.removeItem(TOKEN_KEY);
  },
};

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // Shown once on the login screen when the session ended (e.g. old login without token).
  const [sessionNotice, setSessionNotice] = useState(null);
  const clearingRef = useRef(false);

  const clearSession = async (notice = null) => {
    if (clearingRef.current) return;
    clearingRef.current = true;
    try {
      setAuthToken(null);
      await TokenStore.clear();
      await Storage.removeItem(AUTH_STORAGE_KEY);
      setUser(null);
      setIsAuthenticated(false);
      queryClient.clear(); // never show the previous shop's cached data
      if (notice) setSessionNotice(notice);
    } finally {
      clearingRef.current = false;
    }
  };

  // Load user from storage on app start
  useEffect(() => {
    // Any 401 from the backend = token expired/revoked: back to login.
    setUnauthorizedHandler(() => {
      clearSession('Session expire ho gaya. Please dobara login karein.');
    });
    loadStoredUser();
    return () => setUnauthorizedHandler(null);
  }, []);

  const loadStoredUser = async () => {
    try {
      const storedData = await Storage.getItem(AUTH_STORAGE_KEY);
      const token = await TokenStore.get();
      if (storedData && !token) {
        // Logged in on an older build that had no token. One-time OTP login needed.
        console.log('[Auth] Stored login has no token (pre-security-update). Re-login required.');
        await clearSession('Security update: ek baar OTP se dobara login karein. Aapka data safe hai.');
      } else if (storedData && token) {
        const userData = JSON.parse(storedData);
        setAuthToken(token);
        try {
          const profile = await authApi.getProfile();
          const fresh = { ...userData, ...(profile?.user || {}) };
          setUser(fresh);
          setIsAuthenticated(true);
          registerPushTokenForUser(fresh.id);
        } catch (validationError) {
          if (validationError?.status === 401 || validationError?.status === 404) {
            console.log('[Auth] Stored session rejected by server. Re-login required.');
            await clearSession('Session expire ho gaya. Please dobara login karein.');
          } else {
            // Offline / server waking up: keep the user signed in, requests will retry.
            setUser(userData);
            setIsAuthenticated(true);
          }
        }
      }
    } catch (error) {
      console.error('Error loading stored user:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (userData, token) => {
    try {
      if (!token) throw new Error('Login response had no token');
      setAuthToken(token);
      await TokenStore.set(token);
      setSessionNotice(null);
      await Storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userData));
      setUser(userData);
      setIsAuthenticated(true);
      registerPushTokenForUser(userData.id);
      return true;
    } catch (error) {
      console.error('Error storing user data:', error);
      return false;
    }
  };

  const logout = async () => {
    try {
      await clearSession();
      return true;
    } catch (error) {
      console.error('Error removing user data:', error);
      return false;
    }
  };

  const updateUser = async (updatedData) => {
    try {
      const newUserData = { ...user, ...updatedData };
      await Storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(newUserData));
      setUser(newUserData);
      return true;
    } catch (error) {
      console.error('Error updating user data:', error);
      return false;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated,
        sessionNotice,
        login,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
