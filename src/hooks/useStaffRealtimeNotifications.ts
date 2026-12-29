import { useEffect } from "react";
import { api } from "@/integrations/api/client";
import { useAuth } from "@/contexts/AuthContext";

export function useStaffRealtimeNotifications() {
  const { user, session, roles, loading, isAuthInitialized, isApproved } = useAuth();

  useEffect(() => {
    if (loading || !isAuthInitialized || !user || !session?.access_token || !isApproved || roles.length === 0) return;

    let disposed = false;
    let retryAttempt = 0;
    let retryId: number | null = null;
    let channel: ReturnType<typeof api.channel> | null = null;

    const clearRetry = () => {
      if (retryId) {
        window.clearTimeout(retryId);
        retryId = null;
      }
    };

    const safeRemove = (ch: ReturnType<typeof api.channel> | null) => {
      if (!ch) return;
      try {
        void api.removeChannel(ch);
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
        channel = api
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