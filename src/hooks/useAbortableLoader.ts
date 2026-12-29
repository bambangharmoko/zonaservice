import { useEffect, useRef } from "react";
import { isAbortLikeError } from "@/lib/resilientFetch";

interface AbortableLoaderOptions {
  /** Serialized key of all inputs; the loader re-runs when this changes. */
  key: string;
  enabled?: boolean;
  debounceMs?: number;
  onStart?: () => void;
  onError?: (error: unknown) => void;
  onFinally?: () => void;
}

/**
 * Runs an async loader with abort-on-dependency-change/unmount and optional debounce.
 * Late resolutions/rejections after abort are ignored so they cannot overwrite newer state.
 */
export function useAbortableLoader(
  loader: (signal: AbortSignal) => Promise<void>,
  options: AbortableLoaderOptions
) {
  const { key, enabled = true, debounceMs = 0, onStart, onError, onFinally } = options;
  const loaderRef = useRef(loader);
  const onStartRef = useRef(onStart);
  const onErrorRef = useRef(onError);
  const onFinallyRef = useRef(onFinally);
  loaderRef.current = loader;
  onStartRef.current = onStart;
  onErrorRef.current = onError;
  onFinallyRef.current = onFinally;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;

    const run = async () => {
      if (!active) return;
      onStartRef.current?.();
      try {
        await loaderRef.current(controller.signal);
      } catch (err) {
        if (active && !isAbortLikeError(err)) onErrorRef.current?.(err);
      } finally {
        if (active) onFinallyRef.current?.();
      }
    };

    let timer: number | null = null;
    if (debounceMs > 0) {
      timer = window.setTimeout(() => void run(), debounceMs);
    } else {
      void run();
    }

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, enabled, debounceMs]);
}
