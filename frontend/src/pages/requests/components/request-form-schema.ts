/**
 * Form schemas for the three request types. They mirror the backend `PurchaseData`,
 * `ExpenseData` and `VendorData` models field by field so the API never has to reject a
 * payload the browser already accepted.
 */
import { z } from "zod";

import type { OperationRequest, RequestCreatePayload, RequestPriority, RequestType } from "@/types/api";

const MONEY = /^\d{1,16}(\.\d{1,2})?$/;
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const money = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .regex(MONEY, "Use a number with up to two decimals")
    .refine((value) => Number(value) > 0, `${label} must be greater than zero`);

const optionalMoney = z
  .string()
  .trim()
  .refine((value) => value === "" || MONEY.test(value), "Use a number with up to two decimals");

const currency = z
  .string()
  .trim()
  .length(3, "Use a 3-letter currency code")
  .regex(/^[A-Za-z]{3}$/, "Use a 3-letter currency code")
  .transform((value) => value.toUpperCase());

const optionalDate = z
  .string()
  .trim()
  .refine((value) => value === "" || ISO_DATE.test(value), "Enter a valid date");

const optionalText = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`);

export const lineItemSchema = z.object({
  description: z.string().trim().min(1, "Describe the item").max(300),
  quantity: z.string().trim().min(1, "Quantity is required").regex(QUANTITY, "Use a positive number"),
  unit_price: optionalMoney,
});

export const purchaseDataSchema = z.object({
  estimated_amount: money("Estimated amount"),
  currency,
  category: z.string().trim().min(1, "Choose a category").max(100),
  business_justification: z
    .string()
    .trim()
    .min(10, "Explain the business need in at least 10 characters")
    .max(4000),
  vendor_name: optionalText(200),
  needed_by: optionalDate,
  items: z.array(lineItemSchema).max(50, "At most 50 line items"),
});

export const expenseDataSchema = z.object({
  amount: money("Amount"),
  currency,
  merchant: z.string().trim().min(1, "Merchant is required").max(200),
  expense_date: z.string().trim().regex(ISO_DATE, "Enter the expense date"),
  category: z.string().trim().min(1, "Choose a category").max(100),
  tax_amount: optionalMoney,
  payment_method: optionalText(50),
  notes: optionalText(2000),
});

export const vendorDataSchema = z.object({
  legal_name: z.string().trim().min(2, "Legal name needs at least 2 characters").max(200),
  trading_name: optionalText(200),
  registration_number: optionalText(100),
  tax_id: optionalText(100),
  country: z
    .string()
    .trim()
    .length(2, "Use the 2-letter country code")
    .regex(/^[A-Za-z]{2}$/, "Use the 2-letter country code")
    .transform((value) => value.toUpperCase()),
  category: optionalText(100),
  contact_name: optionalText(200),
  contact_email: z.email("Enter a valid e-mail address").transform((value) => value.toLowerCase()),
  contact_phone: optionalText(50),
  address: optionalText(1000),
  website: optionalText(255),
  payment_terms: optionalText(100),
  services_description: optionalText(2000),
});

const baseSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  description: z.string().trim().max(8000, "Keep the description under 8000 characters"),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
});

export const DATA_SCHEMAS = {
  PURCHASE: purchaseDataSchema,
  EXPENSE: expenseDataSchema,
  VENDOR_ONBOARDING: vendorDataSchema,
} as const;

export function requestFormSchema(type: RequestType) {
  return baseSchema.extend({ data: DATA_SCHEMAS[type] });
}

export type PurchaseFormData = z.input<typeof purchaseDataSchema>;
export type ExpenseFormData = z.input<typeof expenseDataSchema>;
export type VendorFormData = z.input<typeof vendorDataSchema>;

export interface RequestFormValues {
  title: string;
  description: string;
  priority: RequestPriority;
  data: PurchaseFormData | ExpenseFormData | VendorFormData;
}

export const EMPTY_LINE_ITEM = { description: "", quantity: "1", unit_price: "" };

export function defaultData(type: RequestType): RequestFormValues["data"] {
  switch (type) {
    case "PURCHASE":
      return {
        estimated_amount: "",
        currency: "USD",
        category: "",
        business_justification: "",
        vendor_name: "",
        needed_by: "",
        items: [],
      };
    case "EXPENSE":
      return {
        amount: "",
        currency: "USD",
        merchant: "",
        expense_date: "",
        category: "",
        tax_amount: "",
        payment_method: "",
        notes: "",
      };
    case "VENDOR_ONBOARDING":
      return {
        legal_name: "",
        trading_name: "",
        registration_number: "",
        tax_id: "",
        country: "",
        category: "",
        contact_name: "",
        contact_email: "",
        contact_phone: "",
        address: "",
        website: "",
        payment_terms: "",
        services_description: "",
      };
  }
}

function asString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

/** Server `data` → form strings (every field present so inputs are controlled). */
export function dataFromRequest(request: OperationRequest): RequestFormValues["data"] {
  const defaults = defaultData(request.request_type) as Record<string, unknown>;
  const stored = request.data;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(defaults)) {
    if (key === "items") {
      const items = Array.isArray(stored.items) ? (stored.items as Record<string, unknown>[]) : [];
      result.items = items.map((item) => ({
        description: asString(item.description),
        quantity: asString(item.quantity ?? "1"),
        unit_price: asString(item.unit_price),
      }));
    } else {
      result[key] = asString(stored[key]);
    }
  }
  return result as RequestFormValues["data"];
}

export function defaultValues(type: RequestType, request?: OperationRequest): RequestFormValues {
  if (request) {
    return {
      title: request.title,
      description: request.description,
      priority: request.priority,
      data: dataFromRequest(request),
    };
  }
  return { title: "", description: "", priority: "NORMAL", data: defaultData(type) };
}

/** Form values → API `data` object: empty strings dropped, line items cleaned. */
export function dataToPayload(values: RequestFormValues["data"]): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    if (key === "items" && Array.isArray(value)) {
      payload.items = (value as Record<string, string>[]).map((item) => {
        const line: Record<string, unknown> = {
          description: item.description?.trim(),
          quantity: item.quantity?.trim() || "1",
        };
        if (item.unit_price && item.unit_price.trim() !== "") line.unit_price = item.unit_price.trim();
        return line;
      });
      continue;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") payload[key] = trimmed;
    } else if (value !== null && value !== undefined) {
      payload[key] = value;
    }
  }
  return payload;
}

export function buildCreatePayload(
  type: RequestType,
  values: RequestFormValues,
  documentIds: string[],
  submit: boolean,
): RequestCreatePayload {
  return {
    request_type: type,
    title: values.title.trim(),
    description: values.description.trim(),
    priority: values.priority,
    data: dataToPayload(values.data),
    document_ids: documentIds,
    submit,
  };
}

interface ServerFieldError {
  loc?: unknown[];
  msg?: string;
}

/**
 * Map backend validation details (`[{loc: ["data","estimated_amount"], msg}]`) onto form paths.
 * Returns the entries that could not be matched so they can be shown as a general error.
 */
export function serverErrorsToFields(details: unknown): { fields: { path: string; message: string }[]; unmatched: string[] } {
  const fields: { path: string; message: string }[] = [];
  const unmatched: string[] = [];
  if (!Array.isArray(details)) return { fields, unmatched };
  for (const raw of details as ServerFieldError[]) {
    const loc = Array.isArray(raw.loc) ? raw.loc.filter((part) => part !== "body") : [];
    const message = raw.msg ?? "Invalid value";
    if (loc.length === 0) {
      unmatched.push(message);
      continue;
    }
    fields.push({ path: loc.map(String).join("."), message });
  }
  return { fields, unmatched };
}
