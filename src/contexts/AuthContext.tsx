import { createContext, useContext, useCallback, useEffect, useState, useRef, ReactNode } from "react";
import type { ApiSession, ApiSessionUser } from "@/integrations/api/client";
import { api, isInstalledPWA } from "@/integrations/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { clearStaffSessionHintCookie, hasStaffSessionHintCookie, setStaffSessionHintCookie } from "@/lib/staffSessionHint";
import { isAdminOrigin } from "@/lib/appUrls";

type User = ApiSessionUser;
type Session = ApiSession;

type AppRole = "owner" | "admin" | "technician" | "finance" | "pending";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: {
    full_name: string;
    email: string;
    is_approved: boolean | null;
    requested_role: AppRole;
    username: string | null;
  } | null;
  roles: AppRole[];
  loading: boolean;
  isAuthInitialized: boolean;
  signOut: () => Promise<void>;
  hasRole: (role: AppRole) => boolean;
  isApproved: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const SESSION_CHECK_TIMEOUT_MS = 8000;
const SESSION_REFRESH_TIMEOUT_MS = 4000;
const STAFF_SESSION_VALID_UNTIL_KEY = "sk-staff-session-valid-until";
const SESSION_REFRESH_WINDOW_MS = 5 * 60 * 1000;

const isProtectedPath = () => window.location.pathname.startsWith("/dashboard");

const redirectToLogin = () => {
  if (isProtectedPath()) window.location.replace("/login");
};

const getActiveAuthStorage = (): Storage => window.localStorage;

const extendSessionHint = () => {
  try {
    getActiveAuthStorage().setItem(STAFF_SESSION_VALID_UNTIL_KEY, "true");
  } catch {
    // ignore storage errors
  }
  setStaffSessionHintCookie();
};

const clearLocalSessionHint = () => {
  try {
    window.localStorage.removeItem(STAFF_SESSION_VALID_UNTIL_KEY);
    window.sessionStorage.removeItem(STAFF_SESSION_VALID_UNTIL_KEY);
  } catch {
    // ignore storage errors
  }
};

const clearSessionHint = () => {
  clearLocalSessionHint();
  clearStaffSessionHintCookie();
};

const clearGuestSessionHint = () => {
  clearLocalSessionHint();
  // Only the admin origin owns the shared cross-subdomain hint cookie; public
  // guests must not clear a valid staff session cookie from another origin.
  if (isAdminOrigin()) clearStaffSessionHintCookie();
};

const hasRecentSessionHint = () => {
  try {
    return getActiveAuthStorage().getItem(STAFF_SESSION_VALID_UNTIL_KEY) === "true";
  } catch {
    return false;
  }
};

const PROFILE_CACHE_KEY = "sk-staff-profile-cache";
const ROLES_CACHE_KEY = "sk-staff-roles-cache";

const getCachedProfile = () => {
  try {
    return JSON.parse(getActiveAuthStorage().getItem(PROFILE_CACHE_KEY) || "null");
  } catch {
    return null;
  }
};

const getCachedRoles = (): AppRole[] => {
  try {
    return JSON.parse(getActiveAuthStorage().getItem(ROLES_CACHE_KEY) || "[]");
  } catch {
    return [];
  }
};

const cacheProfileAndRoles = (profile: AuthContextType["profile"], roles: AppRole[]) => {
  try {
    const storage = getActiveAuthStorage();
    if (profile) storage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile));
    if (roles) storage.setItem(ROLES_CACHE_KEY, JSON.stringify(roles));
  } catch (err) {
    console.error("Failed to cache profile/roles", err);
  }
};

const clearCachedProfileAndRoles = () => {
  try {
    window.localStorage.removeItem(PROFILE_CACHE_KEY);
    window.localStorage.removeItem(ROLES_CACHE_KEY);
    window.sessionStorage.removeItem(PROFILE_CACHE_KEY);
    window.sessionStorage.removeItem(ROLES_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
};

const getPersistedSession = (): Session | null => {
  try {
    const storage = getActiveAuthStorage();
    const key = Object.keys(storage).find(
      (item) => item.startsWith("sb-") && item.endsWith("-auth-token")
    );
    if (!key) return null;

    const parsed = JSON.parse(storage.getItem(key) || "null");
    const candidate = parsed?.currentSession || parsed?.session || parsed;
    return candidate?.access_token && candidate?.user
      ? (candidate as Session)
      : null;
  } catch {
    return null;
  }
};

const isExplicitRevokedAuthError = (error: unknown): boolean => {
  const msg = String((error as { message?: string; code?: string })?.message || "").toLowerCase();
  const code = String((error as { code?: string })?.code || "").toLowerCase();
  return (
    code === "user_not_found" ||
    code === "user_banned" ||
    msg.includes("user not found") ||
    msg.includes("user is banned") ||
    msg.includes("account disabled") ||
    msg.includes("user from sub claim in jwt does not exist")
  );
};

const shouldRefreshSession = (candidate: Session | null) => {
  if (!candidate) return false;
  // Legacy sessions stored a refresh token in localStorage; refresh once to migrate to HttpOnly cookie.
  if (candidate.refresh_token) return true;
  if (!candidate.expires_at) return false;
  return candidate.expires_at * 1000 - Date.now() < SESSION_REFRESH_WINDOW_MS;
};

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error("Session check timeout")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AuthContextType["profile"]>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuthInitialized, setIsAuthInitialized] = useState(false);
  const initializedRef = useRef(false);
  const userRef = useRef<User | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const profileRef = useRef<AuthContextType["profile"]>(null);
  const lastSessionCheckRef = useRef<number>(0);
  const fetchUserDataInFlightRef = useRef<{ userId: string; promise: Promise<boolean> } | null>(null);

  useEffect(() => {
    userRef.current = user;
    sessionRef.current = session;
    profileRef.current = profile;
  }, [profile, session, user]);

  const fetchUserData = useCallback((userId: string): Promise<boolean> => {
    const existing = fetchUserDataInFlightRef.current;
    if (existing && existing.userId === userId) {
      return existing.promise;
    }

    const promise = (async () => {
      const controller = new AbortController();
      const abortTimer = window.setTimeout(() => controller.abort(), SESSION_CHECK_TIMEOUT_MS);
      try {
        const [profileRes, rolesRes] = await withTimeout(
          Promise.all([
            api
              .from("profiles")
              .select("full_name, email, is_approved, requested_role, username")
              .eq("id", userId)
              .abortSignal(controller.signal)
              .single(),
            api
              .from("user_roles")
              .select("role")
              .eq("user_id", userId)
              .abortSignal(controller.signal),
          ]),
          SESSION_CHECK_TIMEOUT_MS
        );

        if (profileRes.error) throw profileRes.error;
        if (rolesRes.error) throw rolesRes.error;

        const userProfile = profileRes.data as AuthContextType["profile"];
        const userRoles = (rolesRes.data || []).map((r) => r.role) as AppRole[];

        setProfile(userProfile);
        setRoles(userRoles);
        cacheProfileAndRoles(userProfile, userRoles);
        return true;
      } catch (error) {
        console.error("Failed to load user profile", error);
        if (!profileRef.current) {
          const cachedProfile = getCachedProfile();
          const cachedRoles = getCachedRoles();
          if (cachedProfile) {
            setProfile(cachedProfile);
            setRoles(cachedRoles);
          } else {
            setProfile(null);
            setRoles([]);
          }
        }
        return false;
      } finally {
        window.clearTimeout(abortTimer);
        if (fetchUserDataInFlightRef.current?.promise === promise) {
          fetchUserDataInFlightRef.current = null;
        }
      }
    })();

    fetchUserDataInFlightRef.current = { userId, promise };
    return promise;
  }, []);

  useEffect(() => {
    let mounted = true;

    const safetyWatchdog = window.setTimeout(() => {
      if (!mounted) return;
      const fallbackSession = sessionRef.current || getPersistedSession();
      if (fallbackSession?.user && !profileRef.current) {
        const cachedProfile = getCachedProfile();
        const cachedRoles = getCachedRoles();
        if (cachedProfile) {
          setSession(fallbackSession);
          setUser(fallbackSession.user);
          setProfile(cachedProfile);
          setRoles(cachedRoles);
        }
      }
      setLoading(false);
      setIsAuthInitialized(true);
      initializedRef.current = true;
    }, SESSION_CHECK_TIMEOUT_MS + 1000);

    const { data: { subscription } } = api.auth.onAuthStateChange(
      (event, currentSession) => {
        if (!mounted) return;

        if (event === "SIGNED_OUT") {
          setSession(null);
          setUser(null);
          setProfile(null);
          setRoles([]);
          clearSessionHint();
          clearCachedProfileAndRoles();
          setLoading(false);
          setIsAuthInitialized(true);
          redirectToLogin();
          return;
        }

        if (event === "TOKEN_REFRESHED" && currentSession?.user) {
          extendSessionHint();
          if (sessionRef.current?.access_token !== currentSession.access_token) {
            setSession(currentSession);
            setUser(currentSession.user);
          }
          return;
        }

        if (currentSession?.user) {
          extendSessionHint();
          if (sessionRef.current?.access_token !== currentSession.access_token) {
            setSession(currentSession);
            setUser(currentSession.user);
          }
          // Defer DB fetch outside onAuthStateChange so we never contend with gotrue-js auth lock.
          // Keep `loading` true while profile/roles are fetched; otherwise ProtectedRoute can see
          // an authenticated user without roles yet and redirect back to /login immediately after sign-in.
          if (!profileRef.current || !initializedRef.current) {
            const uid = currentSession.user.id;
            setLoading(true);
            window.setTimeout(() => {
              if (!mounted) return;
              void fetchUserData(uid).finally(() => {
                if (mounted) {
                  setLoading(false);
                  setIsAuthInitialized(true);
                  initializedRef.current = true;
                }
              });
            }, 0);
          } else {
            setLoading(false);
            setIsAuthInitialized(true);
            initializedRef.current = true;
          }
        } else {
          // Event tanpa session aktif
          if (!hasRecentSessionHint() && initializedRef.current) {
            setSession(null);
            setUser(null);
            setProfile(null);
            setRoles([]);
            clearGuestSessionHint();
            clearCachedProfileAndRoles();
            setLoading(false);
            setIsAuthInitialized(true);
            redirectToLogin();
          }
        }
      }
    );

    const checkSession = async (force = false) => {
      // Throttle: Jangan jalankan jika baru dicek dalam 60 detik terakhir (mencegah lag saat Alt+Tab)
      const now = Date.now();
      if (!force && initializedRef.current && now - lastSessionCheckRef.current < 60000) {
        return;
      }
      lastSessionCheckRef.current = now;

      try {
        const persistedSession = getPersistedSession();
        
        // Optimistic UI Release ONLY when browser is offline; online requests must verify roles from DB
        if (persistedSession?.user && !navigator.onLine) {
          extendSessionHint();
          if (!initializedRef.current) {
            const cachedProfile = getCachedProfile();
            const cachedRoles = getCachedRoles();
            if (cachedProfile) {
              setSession(persistedSession);
              setUser(persistedSession.user);
              setProfile(cachedProfile);
              setRoles(cachedRoles);
              setLoading(false);
              initializedRef.current = true;
            }
          }
        }

        if (persistedSession?.user && !sessionRef.current) {
          setSession(persistedSession);
          setUser(persistedSession.user);
        }

        const refreshCandidate = sessionRef.current || persistedSession;
        const cookieOnlyRecovery =
          !refreshCandidate &&
          isAdminOrigin() &&
          hasStaffSessionHintCookie() &&
          navigator.onLine;
        let cookieOnlyRecoveryFailedTransiently = false;
        if ((shouldRefreshSession(refreshCandidate) || cookieOnlyRecovery) && navigator.onLine) {
          const refreshRes = await withTimeout(
            api.auth.refreshSession(cookieOnlyRecovery ? { allowCookieOnly: true } : undefined),
            SESSION_REFRESH_TIMEOUT_MS
          ).catch(() => null);
          const refreshError = refreshRes?.error;
          const refreshRejected =
            Boolean(refreshError) &&
            (isExplicitRevokedAuthError(refreshError) ||
              refreshError?.status === 401 ||
              refreshError?.status === 400 ||
              String(refreshError?.code || "").toUpperCase().includes("INVALID_REFRESH"));
          if (refreshRejected) {
            await api.auth.signOut().catch(() => null);
            return;
          }
          if (cookieOnlyRecovery && !refreshRes?.data?.session) {
            cookieOnlyRecoveryFailedTransiently = true;
          }
        }

        const { data: { session }, error } = await withTimeout(api.auth.getSession(), SESSION_CHECK_TIMEOUT_MS);
        if (error) {
          if (isExplicitRevokedAuthError(error)) {
            await api.auth.signOut().catch(() => null);
            return;
          }
          throw error;
        }
        if (!mounted) return;
        if (session?.user) {
          extendSessionHint();
          if (sessionRef.current?.access_token !== session.access_token) {
            setSession(session);
            setUser(session.user);
          }
          if (!profileRef.current || !initializedRef.current) {
            await fetchUserData(session.user.id);
          }
        } else if (persistedSession?.user) {
          // Pertahankan sesi terakhir saat token/jaringan belum selesai refresh tanpa memanggil signOut
          extendSessionHint();
          if (sessionRef.current?.access_token !== persistedSession.access_token) {
            setSession(persistedSession);
            setUser(persistedSession.user);
          }

          const cachedProfile = getCachedProfile();
          const cachedRoles = getCachedRoles();
          if (cachedProfile && !profileRef.current) {
            setProfile(cachedProfile);
            setRoles(cachedRoles);
          }
          if ((!profileRef.current || !initializedRef.current) && navigator.onLine) {
            await fetchUserData(persistedSession.user.id);
          }
        } else {
          setSession(null);
          setUser(null);
          setProfile(null);
          setRoles([]);
          if (cookieOnlyRecoveryFailedTransiently) clearLocalSessionHint();
          else clearGuestSessionHint();
          clearCachedProfileAndRoles();
          redirectToLogin();
        }
      } catch (error) {
        console.error("Session validation check:", error);
        const fallbackSession = sessionRef.current || getPersistedSession();
        // Gangguan jaringan sementara TIDAK boleh memanggil api.auth.signOut()
        if (mounted && fallbackSession?.user) {
          extendSessionHint();
          if (sessionRef.current?.access_token !== fallbackSession.access_token) {
            setSession(fallbackSession);
            setUser(fallbackSession.user);
          }

          const cachedProfile = getCachedProfile();
          const cachedRoles = getCachedRoles();
          if (cachedProfile && !profileRef.current) {
            setProfile(cachedProfile);
            setRoles(cachedRoles);
          }
          if (!profileRef.current && navigator.onLine) {
            void fetchUserData(fallbackSession.user.id);
          }
        } else if (mounted) {
          clearGuestSessionHint();
          clearCachedProfileAndRoles();
          redirectToLogin();
        }
      } finally {
        if (mounted) {
          setLoading(false);
          setIsAuthInitialized(true);
          initializedRef.current = true;
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (isProtectedPath()) {
        void checkSession(false);
        return;
      }
      if (isInstalledPWA()) {
        // Silent refresh ringan di latar belakang khusus mode PWA terinstal tanpa reload halaman
        withTimeout(api.auth.getSession(), SESSION_REFRESH_TIMEOUT_MS)
          .then(({ data }) => {
            if (!mounted) return;
            if (data?.session?.user) {
              extendSessionHint();
              if (sessionRef.current?.access_token !== data.session.access_token) {
                setSession(data.session);
                setUser(data.session.user);
              }
            }
          })
          .catch(() => {
            // Abaikan error jaringan sementara; pertahankan sesi saat ini
          });
      }
    };

    const handleOnlineRecover = () => {
      if (userRef.current || sessionRef.current || getPersistedSession()) {
        void checkSession(true);
      }
    };

    void checkSession(true);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnlineRecover);

    return () => {
      mounted = false;
      window.clearTimeout(safetyWatchdog);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnlineRecover);
      subscription.unsubscribe();
    };
  }, [fetchUserData]);

  const signOut = useCallback(async () => {
    await api.auth.signOut();
    queryClient.clear();
    clearSessionHint();
    clearCachedProfileAndRoles();
    try {
      [window.localStorage, window.sessionStorage].forEach((store) => {
        Object.keys(store).forEach((k) => {
          if (k.startsWith("sb-") && k.endsWith("-auth-token")) {
            store.removeItem(k);
          }
        });
      });
    } catch {
      // ignore storage errors
    }
    setUser(null);
    setSession(null);
    setProfile(null);
    setRoles([]);
  }, [queryClient]);

  const hasRole = useCallback((role: AppRole) => roles.includes(role), [roles]);
  const isApproved = profile?.is_approved === true;

  // Realtime subscription for account deletion or revocation (deferred until auth hydration completes)
  useEffect(() => {
    if (!isAuthInitialized || !user?.id || !session?.access_token) return;

    let disposed = false;
    const uid = user.id;
    let channel: ReturnType<typeof api.channel> | null = null;

    try {
      channel = api.channel(`auth-user-enforcement-${uid}`);

      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles", filter: `id=eq.${uid}` },
        (payload) => {
          if (payload.eventType === "DELETE" || (payload.eventType === "UPDATE" && payload.new.is_approved === false)) {
            void signOut();
          }
        }
      );

      channel.on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "user_roles", filter: `user_id=eq.${uid}` },
        () => {
          void signOut();
        }
      );

      channel.subscribe((status, err) => {
        if (disposed) return;
        if (err || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("[AuthRealtime] Enforcement channel non-fatal status:", status, err);
        }
      });
    } catch (err) {
      console.warn("[AuthRealtime] Failed to subscribe enforcement channel safely:", err);
    }

    return () => {
      disposed = true;
      if (channel) {
        try {
          void api.removeChannel(channel);
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, [isAuthInitialized, session?.access_token, user?.id, signOut]);

  return (
    <AuthContext.Provider
      value={{ user, session, profile, roles, loading, isAuthInitialized, signOut, hasRole, isApproved }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
