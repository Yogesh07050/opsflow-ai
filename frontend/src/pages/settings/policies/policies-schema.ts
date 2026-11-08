/**
 * Form model for the organisation policies.
 *
 * The API speaks in Decimal strings ("500", "0.10"); the form keeps strings too so nothing is
 * rounded on the way through. Converters at the bottom translate between the two shapes.
 */
import { z } from "zod";

import type { ApprovalTier, DocumentType, OrganizationPolicies, Role } from "@/types/api";

export const POLICY_ROLES: readonly Role[] = ["OWNER", "ADMIN", "MANAGER"] as const;

export const VENDOR_FIELD_NAMES = [
  "legal_name",
  "trading_name",
  "registration_number",
  "tax_id",
  "country",
  "category",
  "contact_name",
  "contact_email",
  "contact_phone",
  "address",
  "website",
  "payment_terms",
  "services_description",
] as const;

const DECIMAL_RE = /^\d+(\.\d{1,2})?$/;
const PERCENT_RE = /^\d+(\.\d{1,2})?$/;

const roleSchema = z.enum(["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"]);

const requiredDecimal = (message: string) => z.string().trim().regex(DECIMAL_RE, message);
const optionalDecimal = (message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === "" || DECIMAL_RE.test(value), message);

const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, "Use a 3-letter currency code")
  .transform((value) => value.toUpperCase());

const integerInRange = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .refine((value) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max, message);

const rolesSchema = z.array(roleSchema).min(1, "Choose at least one role");

export const tierSchema = z.object({
  max_amount: optionalDecimal("Enter an amount such as 500 or 2500.00 (leave blank for no upper bound)"),
  roles: rolesSchema,
  label: z.string().trim().max(80, "Keep the label under 80 characters"),
});

export const policiesFormSchema = z.object({
  purchase: z.object({
    currency: currencySchema,
    approval_tiers: z
      .array(tierSchema)
      .min(1, "Add at least one approval tier")
      .refine((tiers) => tiers.filter((tier) => tier.max_amount === "").length <= 1, {
        message: "Only one tier may have no upper bound — give the other tiers a maximum amount",
      }),
    quotation_required_above: optionalDecimal("Enter an amount or leave blank to never require a quotation"),
    max_amount: optionalDecimal("Enter an amount or leave blank for no maximum"),
    allowed_categories: z.array(z.string().trim().min(1)),
    quotation_variance_percent: z
      .string()
      .trim()
      .refine(
        (value) => PERCENT_RE.test(value) && Number(value) >= 0 && Number(value) <= 100,
        "Enter a percentage between 0 and 100",
      ),
  }),
  expense: z.object({
    currency: currencySchema,
    max_amount: requiredDecimal("Enter the per-expense limit, e.g. 1000"),
    receipt_required_above: requiredDecimal("Enter an amount, e.g. 25"),
    max_age_days: integerInRange(1, 365, "Between 1 and 365 days"),
    duplicate_window_days: integerInRange(1, 365, "Between 1 and 365 days"),
    approval_roles: rolesSchema,
    allowed_categories: z.array(z.string().trim().min(1)),
  }),
  vendor: z.object({
    required_documents: z.array(z.string()),
    required_fields: z.array(z.string()),
    approval_roles: rolesSchema,
    categories: z.array(z.string().trim().min(1)),
  }),
});

export type PoliciesFormValues = z.infer<typeof policiesFormSchema>;
/** Shape before zod transforms (what react-hook-form holds). */
export type PoliciesFormInput = z.input<typeof policiesFormSchema>;

/** "0.10" → "10", "0.125" → "12.5" */
export function decimalToPercent(value: string): string {
  const number = Number(value);
  if (Number.isNaN(number)) return "";
  return String(Math.round(number * 10000) / 100);
}

/** "10" → "0.10", "12.5" → "0.125" */
export function percentToDecimal(value: string): string {
  const number = Number(value) / 100;
  const fixed = number.toFixed(4).replace(/0+$/, "");
  const [whole, fraction = ""] = fixed.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

export function policiesToForm(policies: OrganizationPolicies): PoliciesFormInput {
  return {
    purchase: {
      currency: policies.purchase.currency,
      approval_tiers: policies.purchase.approval_tiers.map((tier) => ({
        max_amount: tier.max_amount ?? "",
        roles: tier.roles,
        label: tier.label ?? "",
      })),
      quotation_required_above: policies.purchase.quotation_required_above ?? "",
      max_amount: policies.purchase.max_amount ?? "",
      allowed_categories: [...policies.purchase.allowed_categories],
      quotation_variance_percent: decimalToPercent(policies.purchase.quotation_variance_tolerance),
    },
    expense: {
      currency: policies.expense.currency,
      max_amount: policies.expense.max_amount,
      receipt_required_above: policies.expense.receipt_required_above,
      max_age_days: String(policies.expense.max_age_days),
      duplicate_window_days: String(policies.expense.duplicate_window_days),
      approval_roles: policies.expense.approval_roles,
      allowed_categories: [...policies.expense.allowed_categories],
    },
    vendor: {
      required_documents: [...policies.vendor.required_documents],
      required_fields: [...policies.vendor.required_fields],
      approval_roles: policies.vendor.approval_roles,
      categories: [...policies.vendor.categories],
    },
  };
}

function sortTiers(tiers: ApprovalTier[]): ApprovalTier[] {
  const bounded = tiers
    .filter((tier) => tier.max_amount !== null)
    .sort((a, b) => Number(a.max_amount) - Number(b.max_amount));
  const unbounded = tiers.filter((tier) => tier.max_amount === null);
  return [...bounded, ...unbounded];
}

export function formToPolicies(values: PoliciesFormValues): OrganizationPolicies {
  return {
    purchase: {
      currency: values.purchase.currency,
      approval_tiers: sortTiers(
        values.purchase.approval_tiers.map((tier) => ({
          max_amount: tier.max_amount === "" ? null : tier.max_amount,
          roles: tier.roles,
          label: tier.label === "" ? null : tier.label,
        })),
      ),
      quotation_required_above:
        values.purchase.quotation_required_above === "" ? null : values.purchase.quotation_required_above,
      max_amount: values.purchase.max_amount === "" ? null : values.purchase.max_amount,
      allowed_categories: values.purchase.allowed_categories,
      quotation_variance_tolerance: percentToDecimal(values.purchase.quotation_variance_percent),
    },
    expense: {
      currency: values.expense.currency,
      max_amount: values.expense.max_amount,
      receipt_required_above: values.expense.receipt_required_above,
      max_age_days: Number(values.expense.max_age_days),
      duplicate_window_days: Number(values.expense.duplicate_window_days),
      approval_roles: values.expense.approval_roles,
      allowed_categories: values.expense.allowed_categories,
    },
    vendor: {
      required_documents: values.vendor.required_documents as DocumentType[],
      required_fields: values.vendor.required_fields,
      approval_roles: values.vendor.approval_roles,
      categories: values.vendor.categories,
    },
  };
}
