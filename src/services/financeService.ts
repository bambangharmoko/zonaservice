/**
 * Barrel export for Finance services.
 * Domain implementations live in `./finance/*` modules for maintainability,
 * while keeping 100% backward compatibility with all existing imports.
 */
export * from "./finance/shared";
export * from "./finance/inventoryService";
export * from "./finance/invoiceService";
export * from "./finance/quotationService";
export * from "./finance/deliveryOrderService";
export * from "./finance/posService";
export * from "./finance/expenseService";

import { inventoryService } from "./finance/inventoryService";
import { invoiceService } from "./finance/invoiceService";
import { quotationService } from "./finance/quotationService";
import { deliveryOrderService } from "./finance/deliveryOrderService";
import { posService } from "./finance/posService";
import { expenseService } from "./finance/expenseService";

export const financeService = {
  ...inventoryService,
  ...invoiceService,
  ...quotationService,
  ...deliveryOrderService,
  ...posService,
  ...expenseService,
};
