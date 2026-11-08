import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { RequirePermission } from "@/components/auth/protected-route";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";

const settingsSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(200, "Keep it under 200 characters"),
});
type SettingsValues = z.infer<typeof settingsSchema>;

export function OrganizationSettingsPage() {
  return (
    <RequirePermission permission="organization:view">
      <OrganizationSettings />
    </RequirePermission>
  );
}

function OrganizationSettings() {
  const { hasPermission, refreshMe } = useAuth();
  const canManage = hasPermission("organization:manage");
  const queryClient = useQueryClient();

  const organization = useQuery({ queryKey: queryKeys.organization.current, queryFn: organizationsApi.current });

  const form = useForm<SettingsValues>({ resolver: zodResolver(settingsSchema), defaultValues: { name: "" } });

  useEffect(() => {
    if (organization.data) form.reset({ name: organization.data.name });
  }, [organization.data, form]);

  const update = useMutation({
    mutationFn: (values: SettingsValues) => organizationsApi.update({ name: values.name }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.organization.current, updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.summary }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
        refreshMe(),
      ]);
      toast.success("Organisation updated");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not save changes")),
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Organisation settings" description="Name and identity of your workspace." />

      {organization.isError ? (
        <ErrorState error={organization.error} onRetry={() => void organization.refetch()} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">General</CardTitle>
              <CardDescription>
                {canManage ? "Changes apply to everyone in the organisation." : "Only owners can edit these details."}
              </CardDescription>
            </CardHeader>
            {organization.isPending ? (
              <CardContent className="space-y-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </CardContent>
            ) : (
              <Form {...form}>
                <form onSubmit={form.handleSubmit((values) => update.mutate(values))} noValidate>
                  <CardContent className="space-y-5">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Organisation name</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={!canManage} />
                          </FormControl>
                          <FormDescription>Shown in navigation, notifications and documents.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="space-y-2">
                      <Label htmlFor="org-slug">Slug</Label>
                      <Input id="org-slug" value={organization.data.slug} readOnly disabled />
                      <p className="text-xs text-muted-foreground">
                        Stable identifier used in URLs and integrations. It cannot be changed.
                      </p>
                    </div>
                  </CardContent>
                  {canManage ? (
                    <CardFooter className="justify-end gap-2 border-t pt-6">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => form.reset({ name: organization.data.name })}
                        disabled={!form.formState.isDirty || update.isPending}
                      >
                        Reset
                      </Button>
                      <Button type="submit" disabled={!form.formState.isDirty || update.isPending}>
                        {update.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                        Save changes
                      </Button>
                    </CardFooter>
                  ) : null}
                </form>
              </Form>
            )}
          </Card>

          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {organization.isPending ? (
                <>
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </>
              ) : (
                <dl className="space-y-3">
                  <div>
                    <dt className="text-muted-foreground">Organisation ID</dt>
                    <dd className="mt-0.5 break-all font-mono text-xs">{organization.data.id}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Created</dt>
                    <dd className="mt-0.5">{formatDateTime(organization.data.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Last updated</dt>
                    <dd className="mt-0.5">{formatDateTime(organization.data.updated_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd className="mt-0.5">{organization.data.is_active ? "Active" : "Inactive"}</dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
