import { useEffect, useRef } from "react";
import type { ApiRealtimeChannel as RealtimeChannel } from "@/integrations/api/client";
import { api } from "@/integrations/api/client";
import { useAuth } from "@/contexts/AuthContext";

type BuildChannel = () => RealtimeChannel;

/**
 * Resilient server Realtime WebSocket channel hook.
 * Uses exponential backoff on errors/timeouts, guards against throwing socket errors to ErrorBoundary,
 * and checks channel liveness before reconnecting on tab visibility/focus/online events.
 */
export function useReconnectableChannel(
  enabled: boolean,
  buildChannel: BuildChannel,
  onReconnect?: () => void
) {
  const { isAuthInitialized, user } = useAuth();
  const isReady = enabled && (!user || isAuthInitialized);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const retryRef = useRef<number | null>(null);
  const debounceRef = useRef<number | null>(null);
  const lastReconnectAtRef = useRef<number>(0);
  const lastSoftRefreshAtRef = useRef<number>(0);
  const buildChannelRef = useRef(buildChannel);
  const onReconnectRef = useRef(onReconnect);

  useEffect(() => {
    buildChannelRef.current = buildChannel;
  }, [buildChannel]);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    if (!isReady) return;

    let disposed = false;
    let retryAttempt = 0;

    const clearRetry = () => {
      if (retryRef.current) {
        window.clearTimeout(retryRef.current);
        retryRef.current = null;
      }
    };

    const clearDebounce = () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };

    const safeRemoveChannel = (ch: RealtimeChannel | null) => {
      if (!ch) return;
      try {
        void api.removeChannel(ch);
      } catch (err) {
        console.warn("[RealtimeChannel] Safe removeChannel warning:", err);
      }
    };

    const scheduleBackoffRetry = () => {
      if (disposed) return;
      retryAttempt += 1;
      const delayMs = Math.min(2000 * Math.pow(2, Math.min(retryAttempt - 1, 4)), 30000);
      clearRetry();
      retryRef.current = window.setTimeout(() => {
        connect(true);
      }, delayMs);
    };

    const connect = (isReconnect = false) => {
      if (disposed) return;
      clearRetry();

      safeRemoveChannel(channelRef.current);
      channelRef.current = null;

      try {
        const channel = buildChannelRef.current();
        channelRef.current = channel;

        channel.subscribe((status, err) => {
          if (disposed) return;
          if (err) {
            console.warn("[RealtimeChannel] Socket subscription warning:", status, err);
          }
          if (status === "SUBSCRIBED") {
            retryAttempt = 0;
            if (isReconnect) {
              try {
                onReconnectRef.current?.();
              } catch {
                // ignore reconnect callback error
              }
            }
            return;
          }
          if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            scheduleBackoffRetry();
          }
        });
      } catch (err) {
        console.warn("[RealtimeChannel] Non-fatal WebSocket connect failure:", err);
        scheduleBackoffRetry();
      }
    };

    const handleResumeCheck = (event?: Event) => {
      if (disposed) return;
      const now = Date.now();
      if (now - lastReconnectAtRef.current < 2000) return;
      lastReconnectAtRef.current = now;

      const currentState = (channelRef.current as unknown as { state?: string } | null)?.state;
      // Only tear down & reconnect if socket is not alive/joining; throttle silent refresh when already joined
      if (currentState === "joined" || currentState === "joining") {
        if (event?.type === "online" || now - lastSoftRefreshAtRef.current >= 15000) {
          lastSoftRefreshAtRef.current = now;
          try {
            onReconnectRef.current?.();
          } catch {
            // ignore silent refresh error
          }
        }
        return;
      }

      clearDebounce();
      debounceRef.current = window.setTimeout(() => {
        connect(true);
      }, 300);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        handleResumeCheck();
      }
    };

    connect(false);
    window.addEventListener("focus", handleResumeCheck);
    window.addEventListener("online", handleResumeCheck);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      clearRetry();
      clearDebounce();
      window.removeEventListener("focus", handleResumeCheck);
      window.removeEventListener("online", handleResumeCheck);
      document.removeEventListener("visibilitychange", handleVisibility);
      safeRemoveChannel(channelRef.current);
      channelRef.current = null;
    };
  }, [isReady, buildChannel]);
}
