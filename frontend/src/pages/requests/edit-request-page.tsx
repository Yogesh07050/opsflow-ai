import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Lock } from "lucide-react";
import { Link, useParams } from "react-router";

import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { REQUEST_STATUS_LABELS } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { documentsApi } from "@/services/documents";
import { operationsApi } from "@/services/operations";

import { RequestForm } from "./components/request-form";

/** `/requests/:id/edit` — only while the server says the request is editable. */
export function EditRequestPage() {
  const { id = "" } = useParams();
  const request = useQuery({ queryKey: queryKeys.requests.detail(id), queryFn: () => operationsApi.get(id), enabled: Boolean(id) });
  const documents = useQuery({
    queryKey: queryKeys.documents.list({ request_id: id, page_size: 50 }),
    queryFn: () => documentsApi.list({ request_id: id, page_size: 50 }),
    enabled: Boolean(id),
  });

  if (request.isPending || documents.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (request.isError) return <ErrorState error={request.error} onRetry={() => void request.refetch()} />;
  if (documents.isError) return <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />;

  const editable = request.data.allowed_actions.includes("edit");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${request.data.reference}`}
        description={request.data.title}
        actions={
          <Button asChild variant="ghost">
            <Link to={`/requests/${request.data.id}`}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to request
            </Link>
          </Button>
        }
      />
      {editable ? (
        <RequestForm requestType={request.data.request_type} request={request.data} initialDocuments={documents.data.items} />
      ) : (
        <Alert role="status">
          <Lock className="size-4" aria-hidden="true" />
          <AlertTitle>This request can no longer be edited</AlertTitle>
          <AlertDescription>
            It is {REQUEST_STATUS_LABELS[request.data.status].toLowerCase()}. Only drafts and requests waiting for information can be
            changed.{" "}
            <Link to={`/requests/${request.data.id}`} className="underline">
              Back to the request
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
