export type Enums<T extends "service_status" | "app_role"> = T extends "service_status"
  ?
      | "Diterima"
      | "Diagnosa"
      | "Menunggu Persetujuan Pelanggan"
      | "Disetujui Pelanggan"
      | "Menunggu Sparepart"
      | "Perbaikan"
      | "Selesai"
      | "Siap diAmbil"
      | "Close"
      | "Cancelled"
  : T extends "app_role"
    ? "owner" | "admin" | "technician" | "finance" | "pending" | "customer"
    : never;

export const Constants = {
  public: {
    Enums: {
      service_status: [
        "Diterima",
        "Diagnosa",
        "Menunggu Persetujuan Pelanggan",
        "Disetujui Pelanggan",
        "Menunggu Sparepart",
        "Perbaikan",
        "Selesai",
        "Siap diAmbil",
        "Close",
        "Cancelled",
      ] as const,
      app_role: ["owner", "admin", "technician", "finance", "pending", "customer"] as const,
    },
  },
} as const;
