import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type BuildChannel = () => RealtimeChannel;

/**
 * Resilient Supabase Realtime WebSocket channel hook.
 * Automatically retries dropped connections, reconnects on focus/online/visibility,
 * and triggers an optional sync callback so views stay live across devices and PWA.
 */
export function useReconnectableChannel(
  enabled: boolean,
  buildChannel: BuildChannel,
  onReconnect?: () => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const retryRef = useRef<number | null>(null);
  const debounceRef = useRef<number | null>(null);
  const lastReconnectAtRef = useRef<number>(0);
  const buildChannelRef = useRef(buildChannel);
  const onReconnectRef = useRef(onReconnect);

  useEffect(() => {
    buildChannelRef.current = buildChannel;
  }, [buildChannel]);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    if (!enabled) return;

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

    const connect = (isReconnect = false) => {
      if (disposed) return;
      clearRetry();

      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }

      const channel = buildChannelRef.current();
      channelRef.current = channel;

      channel.subscribe((status) => {
        if (disposed) return;
        if (status === "SUBSCRIBED") {
          retryAttempt = 0;
          if (isReconnect) {
            onReconnectRef.current?.();
          }
          return;
        }
        if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          retryAttempt += 1;
          const delayMs = Math.min(2000 * retryAttempt, 8000);
          clearRetry();
          retryRef.current = window.setTimeout(() => connect(true), delayMs);
        }
      });
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      const now = Date.now();
      if (now - lastReconnectAtRef.current < 1500) return;
      lastReconnectAtRef.current = now;
      clearDebounce();
      debounceRef.current = window.setTimeout(() => {
        connect(true);
        onReconnectRef.current?.();
      }, 250);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleReconnect();
      }
    };

    connect(false);
    window.addEventListener("focus", scheduleReconnect);
    window.addEventListener("online", scheduleReconnect);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      clearRetry();
      clearDebounce();
      window.removeEventListener("focus", scheduleReconnect);
      window.removeEventListener("online", scheduleReconnect);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [enabled, buildChannel]);
}
