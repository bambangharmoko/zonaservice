import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { onForegroundMessage, registerSwAndGetToken, showForegroundNotification } from "@/lib/firebase";

const STAFF_NOTIFICATION_PROMPT_KEY = "staff-notifications-permission-prompted";

const isInIframe = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

const canUseNotifications = () =>
  typeof window !== "undefined" &&
  "Notification" in window &&
  "serviceWorker" in navigator &&
  !isInIframe();

export function useStaffRealtimeNotifications() {
  const { user, session, roles, loading, isAuthInitialized, isApproved } = useAuth();
  // Simpan timestamp terakhir registrasi token untuk rate-limit re-registration
  const lastTokenRegRef = useRef<number>(0);

  const activeRole = roles.includes("owner")
    ? "owner"
    : roles.includes("admin")
    ? "admin"
    : roles.includes("finance")
    ? "finance"
    : roles.includes("technician")
    ? "technician"
    : null;

  // Reset rate limit segera ketika akun atau role aktif berubah agar token selalu terikat ke akun & role terbaru
  useEffect(() => {
    lastTokenRegRef.current = 0;
  }, [user?.id, activeRole]);

  useEffect(() => {
    if (loading || !isAuthInitialized || !user || !session?.access_token || !isApproved) return;
    if (!canUseNotifications()) return;

    const registerStaffPushToken = async () => {
      if (Notification.permission !== "granted") return;
      // Rate limit: jangan re-register lebih dari sekali per 30 menit
      const now = Date.now();
      if (now - lastTokenRegRef.current < 30 * 60 * 1000) return;
      lastTokenRegRef.current = now;

      try {
        const fcmToken = await registerSwAndGetToken();
        if (!fcmToken) {
          console.warn("[Staff-SW] FCM token kosong - push notification tidak akan berfungsi");
          return;
        }
        const { data, error } = await supabase.functions.invoke("subscribe-staff-push-token", {
          body: {
            fcm_token: fcmToken,
            user_agent: navigator.userAgent,
            active_role: activeRole,
          },
        });
        if (error || data?.error) {
          throw error || new Error(data.error);
        }
        console.info(`[Staff-SW] Push token terdaftar (${activeRole || "staff"}).`);
      } catch (err) {
        console.error("[Staff-SW] Gagal mendaftarkan push token:", err);
        // Reset rate limit agar bisa retry lebih cepat jika gagal
        lastTokenRegRef.current = 0;
        throw err;
      }
    };

    const requestOnce = async () => {
      if (Notification.permission !== "default") return;
      if (localStorage.getItem(STAFF_NOTIFICATION_PROMPT_KEY) === user.id) return;
      localStorage.setItem(STAFF_NOTIFICATION_PROMPT_KEY, user.id);
      const permission = await Notification.requestPermission();
      if (permission === "granted") await registerStaffPushToken();
    };

    requestOnce().catch((error) => console.warn("[Staff-SW] Permission request gagal:", error));

    registerStaffPushToken().catch((error) => console.warn("[Staff-SW] Push token registration gagal:", error));

    // Re-register token saat app kembali aktif (untuk handle token refresh FCM)
    const handleFocusRegister = () => {
      registerStaffPushToken().catch(() => {/* silent */});
    };
    const handleVisibilityRegister = () => {
      if (document.visibilityState === "visible") {
        registerStaffPushToken().catch(() => {/* silent */});
      }
    };

    const unsubscribeFCM = onForegroundMessage((payload: any) => {
      const title = payload?.notification?.title || payload?.data?.title || "Update Tiket";
      const body = payload?.notification?.body || payload?.data?.body || "";
      const targetUrl =
        payload?.data?.url ||
        (payload?.data?.order_id
          ? `/dashboard/orders/${payload.data.ticket_number || payload.data.order_id}`
          : "/dashboard");

      window.dispatchEvent(new Event("staff-data-refresh"));
      toast(title, {
        description: body,
        action: {
          label: "Buka",
          onClick: () => {
            window.dispatchEvent(new CustomEvent("push-navigate", { detail: targetUrl }));
          },
        },
      });

      // Tampilkan OS system notification bila jendela sedang tidak fokus/minimized agar tidak double banner di dalam tab
      if (!document.hasFocus() || document.visibilityState !== "visible") {
        const data = {
          ...(payload?.data || {}),
          url: targetUrl,
        };
        showForegroundNotification(title, body, data).catch((error) =>
          console.warn("[Staff-SW] Foreground notification gagal:", error)
        );
      }
    });

    window.addEventListener("focus", handleFocusRegister);
    document.addEventListener("visibilitychange", handleVisibilityRegister);

    return () => {
      unsubscribeFCM?.();
      window.removeEventListener("focus", handleFocusRegister);
      document.removeEventListener("visibilitychange", handleVisibilityRegister);
    };
  }, [activeRole, isApproved, isAuthInitialized, loading, session?.access_token, user]);

  useEffect(() => {
    if (loading || !isAuthInitialized || !user || !session?.access_token || !isApproved || roles.length === 0) return;

    let disposed = false;
    let retryAttempt = 0;
    let retryId: number | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const clearRetry = () => {
      if (retryId) {
        window.clearTimeout(retryId);
        retryId = null;
      }
    };

    const safeRemove = (ch: ReturnType<typeof supabase.channel> | null) => {
      if (!ch) return;
      try {
        void supabase.removeChannel(ch);
      } catch {
        // ignore cleanup error
      }
    };

    const scheduleRetry = () => {
      if (disposed) return;
      retryAttempt += 1;
      const delayMs = Math.min(2000 * Math.pow(2, Math.min(retryAttempt - 1, 4)), 30000);
      clearRetry();
      retryId = window.setTimeout(connect, delayMs);
    };

    const connect = () => {
      if (disposed) return;
      clearRetry();
      safeRemove(channel);
      channel = null;

      try {
        channel = supabase
          .channel(`staff-push-${user.id}`)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "service_updates" }, () => {
            window.dispatchEvent(new Event("staff-data-refresh"));
          })
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "internal_notes" }, () => {
            window.dispatchEvent(new Event("staff-data-refresh"));
          })
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: "internal_notes" }, () => {
            window.dispatchEvent(new Event("staff-data-refresh"));
          });

        channel.subscribe((status, err) => {
          if (disposed) return;
          if (err) {
            console.warn("[StaffRealtime] Non-fatal channel warning:", status, err);
          }
          if (status === "SUBSCRIBED") {
            retryAttempt = 0;
            return;
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            scheduleRetry();
          }
        });
      } catch (err) {
        console.warn("[StaffRealtime] Failed to connect push socket cleanly:", err);
        scheduleRetry();
      }
    };

    const handleResumeCheck = () => {
      if (disposed) return;
      const state = (channel as unknown as { state?: string } | null)?.state;
      if (state === "joined" || state === "joining") return;
      connect();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") handleResumeCheck();
    };

    connect();
    window.addEventListener("focus", handleResumeCheck);
    window.addEventListener("online", handleResumeCheck);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      clearRetry();
      window.removeEventListener("focus", handleResumeCheck);
      window.removeEventListener("online", handleResumeCheck);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      safeRemove(channel);
    };
  }, [isApproved, isAuthInitialized, loading, roles, session?.access_token, user]);
}