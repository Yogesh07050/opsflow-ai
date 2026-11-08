import { useQuery } from "@tanstack/react-query";
import { Bot } from "lucide-react";

import { ErrorState } from "@/components/common/error-state";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { queryKeys } from "@/lib/query-keys";
import { aiApi } from "@/services/integrations";

export function AiStatusCard() {
  const status = useQuery({ queryKey: queryKeys.integrations.aiStatus, queryFn: aiApi.status });

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Bot className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <CardTitle className="text-base">AI provider</CardTitle>
          <CardDescription>
            Document reading, summaries and explanations run server-side. API keys live only in the backend
            environment and are never sent to the browser.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {status.isPending ? (
          <div className="grid gap-3 sm:grid-cols-3" aria-busy="true">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : status.isError ? (
          <ErrorState error={status.error} onRetry={() => void status.refetch()} />
        ) : (
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Provider</dt>
              <dd className="mt-1 flex items-center gap-2 font-medium">
                <span className="capitalize">{status.data.provider}</span>
                <StatusBadge
                  label={status.data.configured ? "Configured" : "Key missing"}
                  tone={status.data.configured ? "success" : "danger"}
                />
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Model</dt>
              <dd className="mt-1 truncate font-mono text-xs" title={status.data.model}>
                {status.data.model}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Endpoint</dt>
              <dd className="mt-1 truncate font-mono text-xs" title={status.data.base_url ?? undefined}>
                {status.data.base_url ?? "provider default"}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Resilience</dt>
              <dd className="mt-1 font-medium">
                {status.data.timeout_seconds}s timeout · {status.data.max_retries} retries
              </dd>
            </div>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
