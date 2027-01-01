import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { THEMES, getBranding } from '../constants/brandThemes';
import { authApi, setAuthToken, getAuthToken, setUnauthorizedHandler } from '../services/api';

const AuthContext = createContext(null);

const AUTH_STORAGE_KEY = 'pharmacy_auth_user';
const TOKEN_STORAGE_KEY = 'setu_auth_token';

// Server sent a fresh 180-day token (ours was over 30 days old). If the browser can't save it
// the old one stays in use and the next visit tries again.
function saveRenewedToken(oldToken, newToken) {
  if (getAuthToken() !== oldToken) return; // logged out meanwhile
  if (localStorage.getItem(TOKEN_STORAGE_KEY) !== oldToken) return; // changed in another tab
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setAuthToken(newToken);
  } catch (e) {
    console.warn('[Auth] Could not save the renewed login:', e.message);
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // One-time message on the login page when the session ended.
  const [sessionNotice, setSessionNotice] = useState(null);

  const clearSession = useCallback((notice = null) => {
    setAuthToken(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUser(null);
    if (notice) setSessionNotice(notice);
  }, []);

  // The whole app takes the shop's colour from these variables; logged out = Setu teal.
  // Layout effect: set before the page is painted, so the previous colour never flashes.
  const themeKey = getBranding(user).themeColor;
  useLayoutEffect(() => {
    const theme = THEMES[themeKey] || THEMES.teal;
    const root = document.documentElement.style;
    root.setProperty('--primary', theme.primary);
    root.setProperty('--primary-dark', theme.dark);
    root.setProperty('--primary-light', theme.tint);
    root.setProperty('--primary-border', theme.border);
    root.setProperty('--secondary', theme.dark);
  }, [themeKey]);

  // Load user from localStorage on mount
  useEffect(() => {
    setUnauthorizedHandler(() => clearSession('Session expire ho gaya. Please dobara login karein.'));
    const loadUser = async () => {
      try {
        const stored = localStorage.getItem(AUTH_STORAGE_KEY);
        const token = localStorage.getItem(TOKEN_STORAGE_KEY);
        if (stored && !token) {
          // Logged in before the security update (no token): one-time OTP login.
          clearSession('Security update: ek baar OTP se dobara login karein. Aapka data safe hai.');
        } else if (stored && token) {
          setAuthToken(token);
          const profile = await authApi.getProfile();
          if (profile?.token) saveRenewedToken(token, profile.token);
          if (profile?.user) {
            setUser(profile.user);
          } else {
            setUser(JSON.parse(stored)); // odd answer from the server is not a logout
          }
        }
      } catch (err) {
        console.error('Auth load error:', err);
        if (err?.status === 401) {
          clearSession('Session expire ho gaya. Please dobara login karein.');
        } else {
          // Server unreachable: keep the stored user, requests will retry.
          const stored = localStorage.getItem(AUTH_STORAGE_KEY);
          if (stored) setUser(JSON.parse(stored));
        }
      } finally {
        setLoading(false);
      }
    };
    loadUser();
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const login = useCallback((userData, token) => {
    if (token) {
      setAuthToken(token);
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
    setSessionNotice(null);
    setUser(userData);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userData));
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const updateUser = useCallback((userData) => {
    setUser(userData);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userData));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updateUser, sessionNotice }}>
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
