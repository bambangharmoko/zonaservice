import { Navigate } from "react-router-dom";

/**
 * Rute lama "Laporan Ringkas" telah digabungkan secara permanen
 * ke halaman "Ringkasan Keuangan" (/dashboard/finance).
 */
export default function FinanceReports() {
  return <Navigate to="/dashboard/finance" replace />;
}
