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
  const { user, loading, isApproved } = useAuth();
  // Simpan timestamp terakhir registrasi token untuk rate-limit re-registration
  const lastTokenRegRef = useRef<number>(0);

  useEffect(() => {
    if (loading || !user || !isApproved) return;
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
          body: { fcm_token: fcmToken, user_agent: navigator.userAgent },
        });
        if (error || data?.error) {
          throw error || new Error(data.error);
        }
        console.info("[Staff-SW] Push token berhasil didaftarkan.");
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

    const unsubscribeFCM = onForegroundMessage((payload: any) => {
      const title = payload?.notification?.title || payload?.data?.title || "Update Tiket";
      const body = payload?.notification?.body || payload?.data?.body || "";
      toast(title, { description: body });
      const data = {
        ...(payload?.data || {}),
        url: payload?.data?.url || (payload?.data?.order_id
          ? `/dashboard/orders/${payload.data.ticket_number || payload.data.order_id}`
          : "/dashboard"),
      };
      showForegroundNotification(title, body, data).catch((error) =>
        console.warn("[Staff-SW] Foreground notification gagal:", error)
      );
    });

    return () => {
      unsubscribeFCM?.();
    };
  }, [isApproved, loading, user]);
}