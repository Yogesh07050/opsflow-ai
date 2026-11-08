import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Loader2, Plus, Save, Send, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { useFieldArray, useForm, useFormContext, type FieldPath } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITY_LABELS, REQUEST_TYPE_LABELS } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { ApiError, errorMessage } from "@/services/api-client";
import { operationsApi, policiesApi } from "@/services/operations";
import { REQUEST_PRIORITIES, type Document, type OperationRequest, type RequestType } from "@/types/api";

import { DocumentUploader } from "./document-uploader";
import {
  EMPTY_LINE_ITEM,
  buildCreatePayload,
  dataToPayload,
  defaultValues,
  requestFormSchema,
  serverErrorsToFields,
  type ExpenseFormData,
  type PurchaseFormData,
  type RequestFormValues,
  type VendorFormData,
} from "./request-form-schema";

interface RequestFormProps {
  requestType: RequestType;
  /** Present in edit mode. */
  request?: OperationRequest;
  /** Documents already attached (edit mode). */
  initialDocuments?: Document[];
}

const TYPE_HINTS: Record<RequestType, string> = {
  PURCHASE: "Attach the supplier quotation when you have one — above the policy threshold it is required.",
  EXPENSE: "Attach the receipt. Amounts, merchant and date are cross-checked against it.",
  VENDOR_ONBOARDING: "Attach the company registration certificate; it is checked against the legal name.",
};

/** Shared create/edit form for all three request types. */
export function RequestForm({ requestType, request, initialDocuments = [] }: RequestFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = Boolean(request);
  const [documents, setDocuments] = useState<Document[]>(initialDocuments);
  const [serverError, setServerError] = useState<string | null>(null);
  const [intent, setIntent] = useState<"draft" | "submit">("draft");

  const form = useForm<RequestFormValues>({
    resolver: zodResolver(requestFormSchema(requestType)),
    defaultValues: defaultValues(requestType, request),
    mode: "onBlur",
  });

  const policies = useQuery({ queryKey: queryKeys.organization.policies, queryFn: policiesApi.get, staleTime: 5 * 60_000 });
  const categories =
    requestType === "PURCHASE"
      ? policies.data?.purchase.allowed_categories
      : requestType === "EXPENSE"
        ? policies.data?.expense.allowed_categories
        : policies.data?.vendor.categories;

  const applyServerErrors = (error: unknown) => {
    if (ApiError.is(error) && error.status === 422) {
      const { fields, unmatched } = serverErrorsToFields(error.details);
      for (const field of fields) {
        form.setError(field.path as FieldPath<RequestFormValues>, { type: "server", message: field.message });
      }
      if (fields.length > 0) {
        setServerError(unmatched.length > 0 ? unmatched.join(" ") : "Please fix the highlighted fields.");
        return;
      }
    }
    setServerError(errorMessage(error, "The request could not be saved"));
  };

  const save = useMutation({
    mutationFn: async ({ values, submit }: { values: RequestFormValues; submit: boolean }) => {
      const documentIds = documents.map((document) => document.id);
      if (request) {
        const updated = await operationsApi.update(request.id, {
          title: values.title.trim(),
          description: values.description.trim(),
          priority: values.priority,
          data: dataToPayload(values.data),
          document_ids: documentIds,
        });
        return submit ? operationsApi.submit(updated.id) : updated;
      }
      return operationsApi.create(buildCreatePayload(requestType, values, documentIds, submit));
    },
    onSuccess: async (saved, { submit }) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.requests.all });
      await queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });
      toast.success(submit ? `${saved.reference} submitted for approval` : `${saved.reference} saved as draft`);
      navigate(`/requests/${saved.id}`);
    },
    onError: applyServerErrors,
  });

  const onSubmit = (submit: boolean) =>
    form.handleSubmit((values) => {
      setServerError(null);
      setIntent(submit ? "submit" : "draft");
      save.mutate({ values, submit });
    });

  return (
    <Form {...form}>
      <form className="space-y-6" noValidate onSubmit={onSubmit(false)}>
        {serverError ? (
          <Alert variant="destructive" role="alert">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertTitle>Could not save</AlertTitle>
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">{REQUEST_TYPE_LABELS[requestType]}</CardTitle>
            <CardDescription>Give the request a clear title; approvers see it first.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. Office chairs for the design team" autoComplete="off" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="priority"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Priority</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger aria-label="Priority">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {REQUEST_PRIORITIES.map((priority) => (
                        <SelectItem key={priority} value={priority}>
                          {PRIORITY_LABELS[priority]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea rows={3} placeholder="Context the approver should know." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Details</CardTitle>
            <CardDescription>These fields are validated against your organisation's policies on submission.</CardDescription>
          </CardHeader>
          <CardContent>
            {requestType === "PURCHASE" ? <PurchaseFields categories={categories} /> : null}
            {requestType === "EXPENSE" ? <ExpenseFields categories={categories} /> : null}
            {requestType === "VENDOR_ONBOARDING" ? <VendorFields categories={categories} /> : null}
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Documents</CardTitle>
            <CardDescription>{TYPE_HINTS[requestType]}</CardDescription>
          </CardHeader>
          <CardContent>
            <DocumentUploader
              requestType={requestType}
              requestId={request?.id ?? null}
              documents={documents}
              onUploaded={(document) => setDocuments((items) => [...items, document])}
              onRemove={(document) => setDocuments((items) => items.filter((item) => item.id !== document.id))}
              disabled={save.isPending}
            />
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => navigate(request ? `/requests/${request.id}` : "/requests")} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="outline" disabled={save.isPending}>
            {save.isPending && intent === "draft" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
            {isEdit ? "Save changes" : "Save draft"}
          </Button>
          <Button type="button" onClick={() => void onSubmit(true)()} disabled={save.isPending}>
            {save.isPending && intent === "submit" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            {isEdit ? "Save and submit" : "Submit for approval"}
          </Button>
        </div>
      </form>
    </Form>
  );
}

/* ── Type-specific sections ───────────────────────────────────────────────── */

function CategoryField({ name, categories, label = "Category", optional = false }: { name: "data.category"; categories?: string[]; label?: string; optional?: boolean }) {
  const form = useFormContext<{ data: { category: string } }>();
  const listId = useId();
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            {label}
            {optional ? <span className="ml-1 font-normal text-muted-foreground">(optional)</span> : null}
          </FormLabel>
          <FormControl>
            <Input list={listId} placeholder={categories?.[0] ?? "Category"} autoComplete="off" {...field} />
          </FormControl>
          {categories && categories.length > 0 ? (
            <datalist id={listId}>
              {categories.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          ) : null}
          <FormDescription>
            {categories && categories.length > 0 ? `Policy categories: ${categories.join(", ")}` : "As configured in your policies."}
          </FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function PurchaseFields({ categories }: { categories?: string[] }) {
  const form = useFormContext<{ data: PurchaseFormData }>();
  const items = useFieldArray({ control: form.control, name: "data.items" });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        control={form.control}
        name="data.estimated_amount"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Estimated amount</FormLabel>
            <FormControl>
              <Input inputMode="decimal" placeholder="0.00" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.currency"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Currency</FormLabel>
            <FormControl>
              <Input maxLength={3} className="uppercase" autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <CategoryField name="data.category" categories={categories} />
      <FormField
        control={form.control}
        name="data.vendor_name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Preferred vendor <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Input autoComplete="organization" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.needed_by"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Needed by <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Input type="date" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.business_justification"
        render={({ field }) => (
          <FormItem className="sm:col-span-2">
            <FormLabel>Business justification</FormLabel>
            <FormControl>
              <Textarea rows={3} placeholder="Why is this needed, and what happens without it?" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="sm:col-span-2">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">Line items</h3>
          <Button type="button" variant="outline" size="sm" onClick={() => items.append({ ...EMPTY_LINE_ITEM })}>
            <Plus className="size-4" aria-hidden="true" />
            Add item
          </Button>
        </div>
        {items.fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">Optional — break the amount down into items for the approver.</p>
        ) : (
          <ul className="space-y-3">
            {items.fields.map((item, index) => (
              <li key={item.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_7rem_8rem_auto] sm:items-start">
                <FormField
                  control={form.control}
                  name={`data.items.${index}.description`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`data.items.${index}.quantity`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quantity</FormLabel>
                      <FormControl>
                        <Input inputMode="decimal" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`data.items.${index}.unit_price`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Unit price</FormLabel>
                      <FormControl>
                        <Input inputMode="decimal" placeholder="0.00" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="sm:mt-6"
                  aria-label={`Remove item ${index + 1}`}
                  onClick={() => items.remove(index)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ExpenseFields({ categories }: { categories?: string[] }) {
  const form = useFormContext<{ data: ExpenseFormData }>();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        control={form.control}
        name="data.amount"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Amount</FormLabel>
            <FormControl>
              <Input inputMode="decimal" placeholder="0.00" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.currency"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Currency</FormLabel>
            <FormControl>
              <Input maxLength={3} className="uppercase" autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.merchant"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Merchant</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.expense_date"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Expense date</FormLabel>
            <FormControl>
              <Input type="date" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <CategoryField name="data.category" categories={categories} />
      <FormField
        control={form.control}
        name="data.tax_amount"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Tax amount <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Input inputMode="decimal" placeholder="0.00" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.payment_method"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Payment method <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Input placeholder="Corporate card, personal card, cash…" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.notes"
        render={({ field }) => (
          <FormItem className="sm:col-span-2">
            <FormLabel>
              Notes <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Textarea rows={2} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

function VendorFields({ categories }: { categories?: string[] }) {
  const form = useFormContext<{ data: VendorFormData }>();
  type VendorLeaf = Exclude<FieldPath<{ data: VendorFormData }>, "data">;
  const text = (name: VendorLeaf, label: string, optional = true, props: Record<string, unknown> = {}) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            {label}
            {optional ? <span className="ml-1 font-normal text-muted-foreground">(optional)</span> : null}
          </FormLabel>
          <FormControl>
            <Input autoComplete="off" {...props} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {text("data.legal_name", "Legal name", false)}
      {text("data.trading_name", "Trading name")}
      {text("data.registration_number", "Registration number")}
      {text("data.tax_id", "Tax ID")}
      {text("data.country", "Country (ISO code)", false, { maxLength: 2, className: "uppercase", placeholder: "DE" })}
      <CategoryField name="data.category" categories={categories} optional />
      {text("data.contact_name", "Contact name")}
      {text("data.contact_email", "Contact e-mail", false, { type: "email", autoComplete: "email" })}
      {text("data.contact_phone", "Contact phone", true, { type: "tel" })}
      {text("data.website", "Website", true, { placeholder: "https://" })}
      {text("data.payment_terms", "Payment terms", true, { placeholder: "Net 30" })}
      <FormField
        control={form.control}
        name="data.address"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Address <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Textarea rows={2} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="data.services_description"
        render={({ field }) => (
          <FormItem className="sm:col-span-2">
            <FormLabel>
              Services provided <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </FormLabel>
            <FormControl>
              <Textarea rows={2} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}
