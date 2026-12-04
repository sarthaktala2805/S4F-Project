"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchCurrentUser, loginUser, registerUser } from "@/lib/authApi";
import { ApiError } from "@/lib/vehiclesApi";
import type { LoginPayload, RegisterPayload, UserProfile } from "@/types/auth";

export const AUTH_TOKEN_STORAGE_KEY = "voltpath_access_token";

export interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  authError: string | null;
  login: (payload: LoginPayload) => Promise<UserProfile | null>;
  register: (payload: RegisterPayload) => Promise<UserProfile | null>;
  logout: () => void;
  refreshUser: () => Promise<UserProfile | null>;
}

const GUEST_AUTH_FALLBACK: AuthContextValue = {
  user: null,
  token: null,
  isLoading: false,
  isAuthenticated: false,
  authError: null,
  login: async () => null,
  register: async () => null,
  logout: () => {},
  refreshUser: async () => null,
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStoredToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    const trimmed = raw?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota/security errors in restricted environments
  }
}

function clearStoredToken(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const storedToken = readStoredToken();
    if (!storedToken) {
      setToken(null);
      setUser(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setToken(storedToken);
    setIsLoading(true);

    fetchCurrentUser(storedToken, controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) {
          return;
        }
        setToken(storedToken);
        setUser(profile);
        setAuthError(null);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearStoredToken();
          setToken(null);
          setUser(null);
          setAuthError(null);
        } else {
          setUser(null);
          setAuthError(extractErrorMessage(err, "Unable to verify VoltPath session"));
        }
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload): Promise<UserProfile> => {
    setAuthError(null);
    try {
      const response = await loginUser(payload);
      writeStoredToken(response.access_token);
      setToken(response.access_token);
      setUser(response.user);
      return response.user;
    } catch (err: unknown) {
      setAuthError(extractErrorMessage(err, "Unable to sign in to VoltPath"));
      throw err;
    }
  }, []);

  const register = useCallback(
    async (payload: RegisterPayload): Promise<UserProfile> => {
      setAuthError(null);
      try {
        const response = await registerUser(payload);
        writeStoredToken(response.access_token);
        setToken(response.access_token);
        setUser(response.user);
        return response.user;
      } catch (err: unknown) {
        setAuthError(extractErrorMessage(err, "Unable to create VoltPath account"));
        throw err;
      }
    },
    []
  );

  const logout = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setAuthError(null);
  }, []);

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    const activeToken = token ?? readStoredToken();
    if (!activeToken) {
      clearStoredToken();
      setToken(null);
      setUser(null);
      return null;
    }

    try {
      const profile = await fetchCurrentUser(activeToken);
      setToken(activeToken);
      setUser(profile);
      setAuthError(null);
      return profile;
    } catch (err: unknown) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearStoredToken();
        setToken(null);
        setUser(null);
        setAuthError(null);
        return null;
      }
      setAuthError(extractErrorMessage(err, "Unable to refresh user session"));
      return null;
    }
  }, [token]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      isAuthenticated: Boolean(user && token),
      authError,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, token, isLoading, authError, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  return context ?? GUEST_AUTH_FALLBACK;
}
