import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { RealtimeProvider } from "@/contexts/RealtimeProvider";
import { ProtectedRoute, OwnerRoute, AdminRoute, NonTechnicianRoute, FinanceRoute, CmsRoute } from "@/components/ProtectedRoute";
import { Suspense } from "react";
import { lazyWithRetry } from "@/lib/chunkRecovery";
import { AppLoading } from "@/components/AppLoading";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { OpenInAppBanner } from "@/components/OpenInAppBanner";
import { GlobalOfflineToast } from "@/components/OfflineBanner";
import { BackButtonHandler } from "@/components/BackButtonHandler";
import { ErrorBoundary } from "@/components/ErrorBoundary";

const Login = lazyWithRetry(() => import("@/pages/Login"));
const Dashboard = lazyWithRetry(() => import("@/pages/Dashboard"));
const Orders = lazyWithRetry(() => import("@/pages/Orders"));
const CreateOrder = lazyWithRetry(() => import("@/pages/CreateOrder"));
const Reports = lazyWithRetry(() => import("@/pages/Reports"));
const OrderDetail = lazyWithRetry(() => import("@/pages/OrderDetail"));
const UserManagement = lazyWithRetry(() => import("@/pages/UserManagement"));
const TechnicianWorkload = lazyWithRetry(() => import("@/pages/TechnicianWorkload"));
const CustomerManagement = lazyWithRetry(() => import("@/pages/CustomerManagement"));
const ClosedTicketsManager = lazyWithRetry(() => import("@/pages/ClosedTicketsManager"));
const AdsManagement = lazyWithRetry(() => import("@/pages/AdsManagement"));
const CmsOverview = lazyWithRetry(() => import("@/pages/cms/CmsOverview"));
const AuditLogs = lazyWithRetry(() => import("@/pages/AuditLogs"));
const CmsLandingEditor = lazyWithRetry(() => import("@/pages/cms/CmsLandingEditor"));
const CmsBlogList = lazyWithRetry(() => import("@/pages/cms/CmsBlogList"));
const CmsBlogEditor = lazyWithRetry(() => import("@/pages/cms/CmsBlogEditor"));
const CmsCategories = lazyWithRetry(() => import("@/pages/cms/CmsCategories"));
const CmsMediaLibrary = lazyWithRetry(() => import("@/pages/cms/CmsMediaLibrary"));
const FinanceOverview = lazyWithRetry(() => import("@/pages/finance/FinanceOverview"));
const FinancePOS = lazyWithRetry(() => import("@/pages/finance/FinancePOS"));
const FinanceDocuments = lazyWithRetry(() => import("@/pages/finance/FinanceDocuments"));
const FinanceInventory = lazyWithRetry(() => import("@/pages/finance/FinanceInventory"));
const FinanceExpenses = lazyWithRetry(() => import("@/pages/finance/FinanceExpenses"));
const FinancePayroll = lazyWithRetry(() => import("@/pages/finance/FinancePayroll"));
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

const AdminApp = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <RealtimeProvider>
            {/* Banner "Buka di Aplikasi" — muncul jika PWA sudah terinstall tapi user buka di browser */}
            <OpenInAppBanner />
            <GlobalOfflineToast />
            <BackButtonHandler />
            <ErrorBoundary>
              <Suspense fallback={<AppLoading />}>
                <Routes>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Navigate to="/login" replace />} />
                  <Route path="/dashboard" element={<ProtectedRoute><NonTechnicianRoute><Dashboard /></NonTechnicianRoute></ProtectedRoute>} />
                  <Route path="/dashboard/orders" element={<ProtectedRoute><Orders /></ProtectedRoute>} />
                  <Route path="/dashboard/orders/create" element={<ProtectedRoute><CreateOrder /></ProtectedRoute>} />
                  <Route path="/dashboard/orders/:ticketId" element={<ProtectedRoute><OrderDetail /></ProtectedRoute>} />
                  <Route path="/dashboard/reports" element={<ProtectedRoute><AdminRoute><Reports /></AdminRoute></ProtectedRoute>} />
                  <Route path="/dashboard/workload" element={<ProtectedRoute><AdminRoute><TechnicianWorkload /></AdminRoute></ProtectedRoute>} />
                  <Route path="/dashboard/customers" element={<ProtectedRoute><NonTechnicianRoute><CustomerManagement /></NonTechnicianRoute></ProtectedRoute>} />
                  <Route path="/dashboard/ads" element={<ProtectedRoute><AdminRoute><AdsManagement /></AdminRoute></ProtectedRoute>} />
                  <Route path="/ads" element={<ProtectedRoute><AdminRoute><Navigate to="/dashboard/ads" replace /></AdminRoute></ProtectedRoute>} />
                  {/* ZONTRA Built-in CMS Studio */}
                  <Route path="/dashboard/cms" element={<ProtectedRoute><CmsRoute><CmsOverview /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/landing" element={<ProtectedRoute><CmsRoute><CmsLandingEditor /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/blog" element={<ProtectedRoute><CmsRoute><CmsBlogList /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/blog/new" element={<ProtectedRoute><CmsRoute><CmsBlogEditor /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/blog/:id" element={<ProtectedRoute><CmsRoute><CmsBlogEditor /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/categories" element={<ProtectedRoute><CmsRoute><CmsCategories /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/cms/media" element={<ProtectedRoute><CmsRoute><CmsMediaLibrary /></CmsRoute></ProtectedRoute>} />
                  <Route path="/dashboard/users" element={<ProtectedRoute><OwnerRoute><UserManagement /></OwnerRoute></ProtectedRoute>} />
                  <Route path="/dashboard/audit-logs" element={<ProtectedRoute><OwnerRoute><AuditLogs /></OwnerRoute></ProtectedRoute>} />
                  <Route path="/dashboard/closed-tickets" element={<ProtectedRoute><OwnerRoute><ClosedTicketsManager /></OwnerRoute></ProtectedRoute>} />
                  {/* Sub-Dashboard Finance Routes */}
                  <Route path="/dashboard/finance" element={<ProtectedRoute><FinanceRoute><FinanceOverview /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/pos" element={<ProtectedRoute><FinanceRoute><FinancePOS /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/documents" element={<ProtectedRoute><FinanceRoute><FinanceDocuments /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/quotations" element={<ProtectedRoute><FinanceRoute><FinanceDocuments defaultTab="quotations" /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/customers" element={<ProtectedRoute><FinanceRoute><CustomerManagement /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/inventory" element={<ProtectedRoute><FinanceRoute><FinanceInventory /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/expenses" element={<ProtectedRoute><FinanceRoute><FinanceExpenses /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/payroll" element={<ProtectedRoute><FinanceRoute><FinancePayroll /></FinanceRoute></ProtectedRoute>} />
                  <Route path="/dashboard/finance/reports" element={<ProtectedRoute><FinanceRoute><Navigate to="/dashboard/finance" replace /></FinanceRoute></ProtectedRoute>} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </RealtimeProvider>
        </AuthProvider>
      </BrowserRouter>
      {/* PWA install prompt — muncul di semua halaman jika PWA belum terinstall */}
      <PWAInstallPrompt />
    </TooltipProvider>
  </QueryClientProvider>
);

export default AdminApp;
