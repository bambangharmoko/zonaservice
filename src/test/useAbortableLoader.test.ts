import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAbortableLoader } from "@/hooks/useAbortableLoader";

describe("useAbortableLoader", () => {
  it("aborts the previous loader on key change and ignores its late rejection", async () => {
    const signals: AbortSignal[] = [];
    let rejectFirst: ((reason?: unknown) => void) | null = null;
    const onError = vi.fn();
    const onFinally = vi.fn();

    const loader = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      if (signals.length === 1) {
        return new Promise<void>((_, reject) => {
          rejectFirst = reject;
        });
      }
      return Promise.resolve();
    });

    const { rerender, unmount } = renderHook(
      ({ key }) => useAbortableLoader(loader, { key, onError, onFinally }),
      { initialProps: { key: "a" } }
    );

    expect(loader).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);

    rerender({ key: "b" });
    expect(signals[0].aborted).toBe(true);
    expect(loader).toHaveBeenCalledTimes(2);

    rejectFirst?.(new Error("late old error"));
    await Promise.resolve();
    expect(onError).not.toHaveBeenCalled();
    expect(onFinally).toHaveBeenCalledTimes(1);

    unmount();
    expect(signals[1].aborted).toBe(true);
  });
});
