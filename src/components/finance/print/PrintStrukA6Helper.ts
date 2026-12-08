import { FinanceInvoiceItem } from "@/services/financeService";

export const STORE_INFO = {
  name: "ZONA SERVICE BALIKPAPAN",
  subtitle: "Spesialis Service Laptop, Komputer, Maintenance & Pengadaan Barang / Komponen",
  address: "Jl. Karya Mukti II No 28 RT 26, Balikpapan",
  phone: "0851-1708-1297",
  email: "zonaservicebalikpapan@gmail.com",
  whatsappUrl: "https://wa.me/6285117081297",
};

export interface StrukA6PageSlice {
  pageNumber: number;
  totalPages: number;
  isFirstPage: boolean;
  isLastPage: boolean;
  items: FinanceInvoiceItem[];
}

export function paginateStrukA6Items(
  items: FinanceInvoiceItem[]
): StrukA6PageSlice[] {
  const safeItems = Array.isArray(items) ? items : [];

  if (safeItems.length <= 4) {
    return [
      {
        pageNumber: 1,
        totalPages: 1,
        isFirstPage: true,
        isLastPage: true,
        items: safeItems,
      },
    ];
  }

  const rawChunks: FinanceInvoiceItem[][] = [];
  rawChunks.push(safeItems.slice(0, 5));
  let cursor = 5;

  while (cursor < safeItems.length) {
    const remaining = safeItems.length - cursor;
    if (remaining <= 4) {
      rawChunks.push(safeItems.slice(cursor));
      cursor = safeItems.length;
    } else if (remaining <= 8) {
      rawChunks.push(safeItems.slice(cursor, cursor + 4));
      cursor += 4;
    } else {
      rawChunks.push(safeItems.slice(cursor, cursor + 8));
      cursor += 8;
    }
  }

  const totalPages = rawChunks.length;
  return rawChunks.map((chunk, idx) => ({
    pageNumber: idx + 1,
    totalPages,
    isFirstPage: idx === 0,
    isLastPage: idx === totalPages - 1,
    items: chunk,
  }));
}
