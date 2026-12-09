import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi, setAuthToken, setUnauthorizedHandler } from '../services/api';

const AuthContext = createContext(null);

const AUTH_STORAGE_KEY = 'pharmacy_auth_user';
const TOKEN_STORAGE_KEY = 'setu_auth_token';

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
          if (profile?.user) {
            setUser(profile.user);
          } else {
            clearSession();
          }
        }
      } catch (err) {
        console.error('Auth load error:', err);
        if (err?.status === 401 || err?.status === 404) {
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
