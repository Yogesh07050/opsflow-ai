/* eslint-disable react-refresh/only-export-components -- provider + hook live together by design */
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { setRefreshHandler, tokenStore } from "@/services/api-client";
import { authApi } from "@/services/auth";
import type {
  LoginPayload,
  MeResponse,
  Membership,
  OrganizationBrief,
  Permission,
  RegisterPayload,
  Role,
  User,
} from "@/types/api";

export type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthState {
  status: AuthStatus;
  user: User | null;
  organization: OrganizationBrief | null;
  role: Role | null;
  permissions: Permission[];
  organizations: Membership[];
}

export interface AuthContextValue extends AuthState {
  login: (payload: LoginPayload) => Promise<MeResponse>;
  register: (payload: RegisterPayload) => Promise<MeResponse>;
  logout: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<MeResponse>;
  refreshMe: () => Promise<MeResponse | null>;
  hasPermission: (permission: Permission) => boolean;
}

const ANONYMOUS: AuthState = {
  status: "anonymous",
  user: null,
  organization: null,
  role: null,
  permissions: [],
  organizations: [],
};

const AuthContext = createContext<AuthContextValue | null>(null);

function stateFromMe(me: MeResponse): AuthState {
  return {
    status: "authenticated",
    user: me.user,
    organization: me.organization,
    role: me.role,
    permissions: me.permissions,
    organizations: me.organizations,
  };
}

interface AuthProviderProps {
  children: ReactNode;
  /** Skip the initial silent refresh (used by tests that start anonymous). */
  bootstrap?: boolean;
}

export function AuthProvider({ children, bootstrap = true }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(
    bootstrap ? { ...ANONYMOUS, status: "loading" } : ANONYMOUS,
  );
  const mounted = useRef(true);

  const loadMe = useCallback(async (): Promise<MeResponse> => {
    const me = await authApi.me();
    if (mounted.current) setState(stateFromMe(me));
    return me;
  }, []);

  const becomeAnonymous = useCallback(() => {
    tokenStore.set(null);
    if (mounted.current) setState(ANONYMOUS);
    queryClient.clear();
  }, [queryClient]);

  // Silent refresh used by the API client when an access token expires.
  useEffect(() => {
    mounted.current = true;
    setRefreshHandler(async () => {
      try {
        const tokens = await authApi.refresh();
        tokenStore.set(tokens.access_token);
        return tokens.access_token;
      } catch {
        becomeAnonymous();
        return null;
      }
    });
    return () => {
      mounted.current = false;
      setRefreshHandler(null);
    };
  }, [becomeAnonymous]);

  // Restore the session from the HttpOnly refresh cookie on first load.
  useEffect(() => {
    if (!bootstrap) return;
    let cancelled = false;
    (async () => {
      try {
        const tokens = await authApi.refresh();
        tokenStore.set(tokens.access_token);
        if (!cancelled) await loadMe();
      } catch {
        if (!cancelled) becomeAnonymous();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrap, loadMe, becomeAnonymous]);

  const login = useCallback(
    async (payload: LoginPayload) => {
      const tokens = await authApi.login(payload);
      tokenStore.set(tokens.access_token);
      queryClient.clear();
      return loadMe();
    },
    [loadMe, queryClient],
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const tokens = await authApi.register(payload);
      tokenStore.set(tokens.access_token);
      queryClient.clear();
      return loadMe();
    },
    [loadMe, queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // The cookie is cleared server-side on success; locally we always sign out.
    } finally {
      becomeAnonymous();
    }
  }, [becomeAnonymous]);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      const tokens = await authApi.switchOrganization(organizationId);
      tokenStore.set(tokens.access_token);
      queryClient.clear();
      return loadMe();
    },
    [loadMe, queryClient],
  );

  const refreshMe = useCallback(async () => {
    try {
      return await loadMe();
    } catch {
      return null;
    }
  }, [loadMe]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login,
      register,
      logout,
      switchOrganization,
      refreshMe,
      hasPermission: (permission) => state.permissions.includes(permission),
    }),
    [state, login, register, logout, switchOrganization, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
