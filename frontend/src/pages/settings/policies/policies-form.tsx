import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect } from "react";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_LABELS } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { ApiError, errorMessage } from "@/services/api-client";
import { policiesApi } from "@/services/operations";
import { DOCUMENT_TYPES, type OrganizationPolicies, type Role } from "@/types/api";

import { CheckboxGroup, type CheckboxOption } from "./checkbox-group";
import {
  POLICY_ROLES,
  VENDOR_FIELD_NAMES,
  formToPolicies,
  policiesFormSchema,
  policiesToForm,
  type PoliciesFormInput,
  type PoliciesFormValues,
} from "./policies-schema";
import { TagListInput } from "./tag-list-input";

const ROLE_OPTIONS: CheckboxOption<Role>[] = POLICY_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

const DOCUMENT_OPTIONS: CheckboxOption<string>[] = DOCUMENT_TYPES.map((type) => ({
  value: type,
  label: DOCUMENT_TYPE_LABELS[type],
}));

const VENDOR_FIELD_OPTIONS: CheckboxOption<string>[] = VENDOR_FIELD_NAMES.map((name) => ({
  value: name,
  label: name.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
}));

interface PoliciesFormProps {
  policies: OrganizationPolicies;
  readOnly: boolean;
}

interface ValidationDetail {
  loc?: (string | number)[];
  msg?: string;
}

/** Map a FastAPI/pydantic 422 detail onto the matching form field when possible. */
function fieldFromDetail(detail: ValidationDetail): FieldPath<PoliciesFormInput> | null {
  const loc = (detail.loc ?? []).filter((part) => part !== "body");
  if (loc.length === 0) return null;
  const path = loc.join(".");
  if (path.endsWith("quotation_variance_tolerance")) return "purchase.quotation_variance_percent";
  const known: string[] = [
    "purchase.currency",
    "purchase.approval_tiers",
    "purchase.quotation_required_above",
    "purchase.max_amount",
    "purchase.allowed_categories",
    "expense.currency",
    "expense.max_amount",
    "expense.receipt_required_above",
    "expense.max_age_days",
    "expense.duplicate_window_days",
    "expense.approval_roles",
    "expense.allowed_categories",
    "vendor.required_documents",
    "vendor.required_fields",
    "vendor.approval_roles",
    "vendor.categories",
  ];
  const match = known.find((candidate) => path === candidate || path.startsWith(`${candidate}.`));
  return (match as FieldPath<PoliciesFormInput> | undefined) ?? null;
}

export function PoliciesForm({ policies, readOnly }: PoliciesFormProps) {
  const queryClient = useQueryClient();
  const form = useForm<PoliciesFormInput, unknown, PoliciesFormValues>({
    resolver: zodResolver(policiesFormSchema),
    defaultValues: policiesToForm(policies),
  });
  const tiers = useFieldArray({ control: form.control, name: "purchase.approval_tiers" });

  useEffect(() => {
    form.reset(policiesToForm(policies));
  }, [policies, form]);

  const save = useMutation({
    mutationFn: (values: PoliciesFormValues) => policiesApi.update(formToPolicies(values)),
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.organization.policies, updated);
      await queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
      toast.success("Policies saved — new requests are validated and routed with these rules");
    },
    onError: (error) => {
      if (ApiError.is(error) && error.status === 422 && Array.isArray(error.details)) {
        let mapped = false;
        for (const detail of error.details as ValidationDetail[]) {
          const field = fieldFromDetail(detail);
          if (field && detail.msg) {
            form.setError(field, { type: "server", message: detail.msg });
            mapped = true;
          }
        }
        if (mapped) {
          toast.error("Some values were rejected by the server — check the highlighted fields");
          return;
        }
      }
      toast.error(errorMessage(error, "Could not save the policies"));
    },
  });

  const disabled = readOnly || save.isPending;
  // Array-level zod issues land on the field array's `root` entry.
  const tiersError = form.formState.errors.purchase?.approval_tiers;
  const tiersRootError =
    tiersError?.root?.message ?? (typeof tiersError?.message === "string" ? tiersError.message : undefined);

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="space-y-6">
        {readOnly ? (
          <Alert>
            <AlertTitle>Read-only</AlertTitle>
            <AlertDescription>
              Only owners can change policies. You can review the current thresholds and approval routing below.
            </AlertDescription>
          </Alert>
        ) : null}

        <Tabs defaultValue="purchase" className="space-y-4">
          <TabsList aria-label="Policy areas">
            <TabsTrigger value="purchase">Purchases</TabsTrigger>
            <TabsTrigger value="expense">Expenses</TabsTrigger>
            <TabsTrigger value="vendor">Vendors</TabsTrigger>
          </TabsList>

          {/* ── Purchases ─────────────────────────────────────────────── */}
          <TabsContent value="purchase" className="space-y-6">
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Approval tiers</CardTitle>
                <CardDescription>
                  A purchase is routed to the first tier whose maximum covers its amount; the listed roles approve in
                  order. Leave the amount blank on the last tier to cover everything above the others.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  {tiers.fields.map((tier, index) => (
                    <fieldset
                      key={tier.id}
                      className="grid gap-4 rounded-lg border p-4 md:grid-cols-[10rem_1fr_12rem_auto]"
                      disabled={disabled}
                    >
                      <legend className="sr-only">Approval tier {index + 1}</legend>
                      <FormField
                        control={form.control}
                        name={`purchase.approval_tiers.${index}.max_amount`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Up to amount</FormLabel>
                            <FormControl>
                              <Input {...field} inputMode="decimal" placeholder="No upper bound" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`purchase.approval_tiers.${index}.roles`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Approvers (in order)</FormLabel>
                            <CheckboxGroup
                              label={`Tier ${index + 1} approver roles`}
                              options={ROLE_OPTIONS}
                              value={field.value}
                              onChange={field.onChange}
                              disabled={disabled}
                              columns={3}
                            />
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`purchase.approval_tiers.${index}.label`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Label</FormLabel>
                            <FormControl>
                              <Input {...field} placeholder="e.g. Up to 500" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => tiers.remove(index)}
                          disabled={disabled || tiers.fields.length <= 1}
                          aria-label={`Remove tier ${index + 1}`}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </fieldset>
                  ))}
                </div>
                {tiersRootError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {tiersRootError}
                  </p>
                ) : null}
                {!readOnly ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => tiers.append({ max_amount: "", roles: ["MANAGER"], label: "" })}
                    disabled={disabled}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Add tier
                  </Button>
                ) : null}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Purchase rules</CardTitle>
                <CardDescription>Validated deterministically before any approval is requested.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="purchase.currency"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Currency</FormLabel>
                      <FormControl>
                        <Input {...field} maxLength={3} className="uppercase" disabled={disabled} />
                      </FormControl>
                      <FormDescription>Requests in another currency are sent back.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="purchase.quotation_required_above"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quotation required above</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" placeholder="Never" disabled={disabled} />
                      </FormControl>
                      <FormDescription>Purchases above this need an attached supplier quotation.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="purchase.max_amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Maximum amount</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" placeholder="No maximum" disabled={disabled} />
                      </FormControl>
                      <FormDescription>Above this the request is rejected by policy, not by a person.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="purchase.quotation_variance_percent"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quotation variance tolerance (%)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" disabled={disabled} />
                      </FormControl>
                      <FormDescription>How far the estimate may differ from the quotation total before it is flagged.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="purchase.allowed_categories"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel>Categories</FormLabel>
                      <TagListInput
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        inputLabel="Add purchase category"
                      />
                      <FormDescription>Other categories are allowed but flagged for the approver.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Expenses ──────────────────────────────────────────────── */}
          <TabsContent value="expense" className="space-y-6">
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Expense rules</CardTitle>
                <CardDescription>
                  Limits, receipt requirements and the duplicate-detection window for expense claims.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="expense.currency"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Currency</FormLabel>
                      <FormControl>
                        <Input {...field} maxLength={3} className="uppercase" disabled={disabled} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.max_amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Per-expense limit</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" disabled={disabled} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.receipt_required_above"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Receipt required above</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" disabled={disabled} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.max_age_days"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Claim within (days)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" disabled={disabled} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.duplicate_window_days"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Duplicate detection window (days)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" disabled={disabled} />
                      </FormControl>
                      <FormDescription>Same merchant and amount inside this window is flagged as a duplicate.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.approval_roles"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Approvers (in order)</FormLabel>
                      <CheckboxGroup
                        label="Expense approver roles"
                        options={ROLE_OPTIONS}
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        columns={3}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="expense.allowed_categories"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel>Categories</FormLabel>
                      <TagListInput
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        inputLabel="Add expense category"
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Vendors ───────────────────────────────────────────────── */}
          <TabsContent value="vendor" className="space-y-6">
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Vendor onboarding rules</CardTitle>
                <CardDescription>What a new vendor must provide before the request reaches an approver.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="vendor.required_documents"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Required documents</FormLabel>
                      <CheckboxGroup
                        label="Required vendor documents"
                        options={DOCUMENT_OPTIONS}
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        columns={1}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vendor.required_fields"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Required fields</FormLabel>
                      <CheckboxGroup
                        label="Required vendor fields"
                        options={VENDOR_FIELD_OPTIONS}
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        columns={2}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vendor.approval_roles"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Approvers (in order)</FormLabel>
                      <CheckboxGroup
                        label="Vendor approver roles"
                        options={ROLE_OPTIONS}
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        columns={3}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vendor.categories"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vendor categories</FormLabel>
                      <TagListInput
                        value={field.value}
                        onChange={field.onChange}
                        disabled={disabled}
                        inputLabel="Add vendor category"
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {!readOnly ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => form.reset(policiesToForm(policies))}
              disabled={save.isPending || !form.formState.isDirty}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Save policies
            </Button>
          </div>
        ) : null}
      </form>
    </Form>
  );
}
