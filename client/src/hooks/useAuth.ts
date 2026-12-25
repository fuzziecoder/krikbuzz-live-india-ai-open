import { useCallback, useState } from 'react';
import type { AuthResponse, AuthUser } from '../../../server/src/shared/types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

function readStoredAuth(): { token: string | null; user: AuthUser | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (token && rawUser) {
      return { token, user: JSON.parse(rawUser) as AuthUser };
    }
  } catch {
    // Ignore storage errors
  }
  return { token: null, user: null };
}

export function useAuth() {
  const initial = readStoredAuth();
  const [token, setToken] = useState<string | null>(initial.token);
  const [user, setUser] = useState<AuthUser | null>(initial.user);
  const [authOpen, setAuthOpen] = useState(false);

  const setAuth = useCallback((auth: AuthResponse) => {
    setToken(auth.token);
    setUser(auth.user);
    setAuthOpen(false);
    try {
      localStorage.setItem(TOKEN_KEY, auth.token);
      localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleUnauthorized = useCallback(() => {
    logout();
    setAuthOpen(true);
  }, [logout]);

  return {
    token,
    user,
    authOpen,
    openAuth: () => setAuthOpen(true),
    closeAuth: () => setAuthOpen(false),
    setAuth,
    logout,
    handleUnauthorized,
  };
}
