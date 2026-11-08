import { useQuery } from "@tanstack/react-query";

import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { queryKeys } from "@/lib/query-keys";
import { policiesApi } from "@/services/operations";

import { PoliciesForm } from "./policies/policies-form";

/**
 * Organisation policies: approval tiers, limits, required documents.
 * These values drive validation and routing — nothing in the workflow engine hard-codes an amount.
 */
export function PoliciesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("policies:manage");
  const policies = useQuery({ queryKey: queryKeys.organization.policies, queryFn: policiesApi.get });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Policies"
        description="Approval tiers, spending limits and document requirements. Every request is validated against these rules before anyone is asked to approve it."
      />

      {policies.isPending ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading policies">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : policies.isError ? (
        <ErrorState error={policies.error} onRetry={() => void policies.refetch()} />
      ) : (
        <PoliciesForm policies={policies.data} readOnly={!canManage} />
      )}
    </div>
  );
}
