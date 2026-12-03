import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  clearAppCachesAndServiceWorkers,
  isChunkLoadError,
  recoverFromChunkError,
} from "@/lib/chunkRecovery";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  reloading: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    reloading: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);

    const msg = (error?.message || "").toLowerCase();
    const isNetworkOrChunkFailure =
      isChunkLoadError(error) ||
      msg.includes("failed to fetch") ||
      msg.includes("load failed") ||
      msg.includes("networkerror");

    if (isNetworkOrChunkFailure) {
      // Clear stale SW/Cache Storage and reload ONCE automatically without trapping the user
      void recoverFromChunkError(false);
    }
  }

  private handleReload = async () => {
    this.setState({ reloading: true });
    try {
      await clearAppCachesAndServiceWorkers();
      try {
        sessionStorage.removeItem("zs_chunk_reload_at");
        sessionStorage.removeItem("chunk_failed_reload");
      } catch {
        // ignore storage errors
      }
      try {
        (window.location as unknown as { reload: (forceGet?: boolean) => void }).reload(true);
      } catch {
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex h-screen w-full flex-col items-center justify-center bg-background p-6 text-center">
          <div className="rounded-2xl border border-border bg-card p-8 shadow-sm flex flex-col items-center max-w-md w-full">
            <div className="rounded-full bg-destructive/10 p-4 mb-4">
              <AlertTriangle className="h-10 w-10 text-destructive" />
            </div>
            <h1 className="text-xl font-bold mb-2">Terjadi Kesalahan</h1>
            <p className="text-sm text-muted-foreground mb-6">
              Aplikasi mengalami masalah saat memuat halaman ini. Hal ini mungkin karena koneksi terputus atau ada pembaruan sistem.
            </p>

            <button
              onClick={this.handleReload}
              disabled={this.state.reloading}
              className="flex items-center gap-2 rounded-lg bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${this.state.reloading ? "animate-spin" : ""}`} />
              {this.state.reloading
                ? "Membersihkan cache & memuat ulang..."
                : "Muat Ulang Aplikasi"}
            </button>

            {process.env.NODE_ENV === "development" && this.state.error && (
              <div className="mt-6 w-full rounded-md bg-muted p-4 text-left text-xs font-mono overflow-auto max-h-32 text-muted-foreground">
                {this.state.error.toString()}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
