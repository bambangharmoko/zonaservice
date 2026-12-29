import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { Suspense, useEffect } from "react";
import { lazyWithRetry } from "@/lib/chunkRecovery";
import { AppLoading } from "@/components/AppLoading";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { OpenInAppBanner } from "@/components/OpenInAppBanner";
import { GlobalOfflineToast } from "@/components/OfflineBanner";
import { BackButtonHandler } from "@/components/BackButtonHandler";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { redirectToAdmin } from "@/lib/appUrls";

const Index = lazyWithRetry(() => import("@/pages/Index"));
const Track = lazyWithRetry(() => import("@/pages/Track"));
const BlogList = lazyWithRetry(() => import("@/pages/BlogList"));
const BlogDetail = lazyWithRetry(() => import("@/pages/BlogDetail"));
const NotFound = lazyWithRetry(() => import("@/pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 0,
    },
  },
});

function AdminRedirect() {
  const location = useLocation();
  useEffect(() => {
    redirectToAdmin(`${location.pathname}${location.search}${location.hash}`);
  }, [location]);
  return <AppLoading />;
}

const PublicApp = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <OpenInAppBanner />
          <GlobalOfflineToast />
          <BackButtonHandler />
          <ErrorBoundary>
            <Suspense fallback={<AppLoading />}>
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/blog" element={<BlogList />} />
                <Route path="/blog/:slug" element={<BlogDetail />} />
                <Route path="/track" element={<Navigate to="/" replace />} />
                <Route path="/track/:ticketId" element={<Track />} />
                {/* Staff-only routes live on the admin dashboard origin */}
                <Route path="/login" element={<AdminRedirect />} />
                <Route path="/register" element={<AdminRedirect />} />
                <Route path="/dashboard/*" element={<AdminRedirect />} />
                <Route path="/ads" element={<AdminRedirect />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </AuthProvider>
      </BrowserRouter>
      <PWAInstallPrompt />
    </TooltipProvider>
  </QueryClientProvider>
);

export default PublicApp;
