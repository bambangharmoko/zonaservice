export function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as any).name || "";
  const message = String((err as any).message || "").toLowerCase();
  return (
    name === "AbortError" ||
    message.includes("aborted") ||
    message.includes("abort")
  );
}

export function isTransientError(err: unknown): boolean {
  if (!err) return false;
  if (isAbortLikeError(err)) return false;

  const status = (err as any).status ?? (err as any).code;
  if (
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === "PGRST301"
  ) {
    return true;
  }

  const message = String((err as any).message || err || "").toLowerCase();
  return (
    message.includes("failed to fetch") ||
    message.includes("network") ||
    message.includes("fetch") ||
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("econnreset") ||
    message.includes("gateway") ||
    message.includes("jwt") ||
    message.includes("token") ||
    message.includes("temporarily")
  );
}

/**
 * Menjalankan operasi async (misal query Supabase) dengan auto-retry
 * untuk kegagalan sementara (jaringan, timeout, 5xx, token refresh overlap).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: {
    retries?: number;
    delayMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<T> {
  const retries = options?.retries ?? 2;
  const delayMs = options?.delayMs ?? 450;
  const timeoutMs = options?.timeoutMs ?? 8000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      if (timeoutMs > 0) {
        return await Promise.race([
          fn(),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error(`Request timeout after ${timeoutMs}ms`)),
              timeoutMs
            );
          }),
        ]);
      }
      return await fn();
    } catch (err) {
      lastError = err;
      if (options?.signal?.aborted || isAbortLikeError(err)) {
        throw err;
      }
      const canRetry = attempt < retries && isTransientError(err);
      if (!canRetry) {
        throw err;
      }
      const waitMs = delayMs * (attempt + 1);
      await new Promise((resolve) => window.setTimeout(resolve, waitMs));
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  }

  throw lastError;
}

/**
 * Helper khusus query Supabase `{ data, error }` agar error Supabase
 * ikut melalui mekanisme auto-retry sebelum dilempar ke pemanggil.
 */
export async function runSupabaseQuery<T>(
  fn: () => PromiseLike<{ data: T; error: any }>,
  options?: { retries?: number; delayMs?: number; timeoutMs?: number; signal?: AbortSignal }
): Promise<T> {
  return withRetry(async () => {
    const res = await fn();
    if (res.error) throw res.error;
    return res.data;
  }, options);
}

export function readSafeCache<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeSafeCache<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Abaikan jika storage penuh / mode privat
  }
}
