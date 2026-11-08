import type {
  Expense,
  ExpenseStatus,
  ExpenseTotals,
  Page,
  PageQuery,
  PurchaseRecord,
  PurchaseStatus,
  Vendor,
  VendorStatus,
} from "@/types/api";

import { api } from "./api-client";

export type PurchasesQuery = PageQuery & { status?: PurchaseStatus; search?: string };
export type ExpensesQuery = PageQuery & { status?: ExpenseStatus; search?: string; date_from?: string; date_to?: string };
export type VendorsQuery = PageQuery & { status?: VendorStatus; search?: string };

export const purchasesApi = {
  list: (query: PurchasesQuery = {}) => api.get<Page<PurchaseRecord>>("/purchases", { query }),
  get: (id: string) => api.get<PurchaseRecord>(`/purchases/${id}`),
  setStatus: (id: string, status: PurchaseStatus) => api.patch<PurchaseRecord>(`/purchases/${id}/status`, { status }),
};

export const expensesApi = {
  list: (query: ExpensesQuery = {}) => api.get<Page<Expense>>("/expenses", { query }),
  totals: () => api.get<ExpenseTotals>("/expenses/totals"),
  get: (id: string) => api.get<Expense>(`/expenses/${id}`),
  markReimbursed: (id: string) => api.post<Expense>(`/expenses/${id}/reimbursed`),
};

export const vendorsApi = {
  list: (query: VendorsQuery = {}) => api.get<Page<Vendor>>("/vendors", { query }),
  get: (id: string) => api.get<Vendor>(`/vendors/${id}`),
  setStatus: (id: string, status: VendorStatus) => api.patch<Vendor>(`/vendors/${id}/status`, { status }),
};
