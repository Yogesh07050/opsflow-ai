import { Sparkles, TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent } from "@/lib/format";
import { PRIORITY_LABELS, REQUEST_TYPE_LABELS } from "@/lib/labels";
import type { AIClassification, AIMissingInformation, OperationRequest } from "@/types/api";

function asClassification(value: OperationRequest["ai_classification"]): AIClassification | null {
  if (!value || typeof value !== "object" || !("request_type" in value)) return null;
  return value as AIClassification;
}

function asMissing(value: OperationRequest["ai_missing_information"]): AIMissingInformation | null {
  if (!value || typeof value !== "object" || !("complete" in value)) return null;
  return value as AIMissingInformation;
}

/** What the model read out of the request. Assistive only — approvals are always human. */
export function AIInsightsCard({ request }: { request: OperationRequest }) {
  const classification = asClassification(request.ai_classification);
  const missing = asMissing(request.ai_missing_information);
  const hasAnything = request.ai_summary || classification || missing;

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            AI insights
          </CardTitle>
          <Badge variant="outline" className="font-normal text-muted-foreground">
            Assistive — does not approve
          </Badge>
        </div>
        <CardDescription>Generated from the request and its documents, then checked against policy by deterministic rules.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!hasAnything ? (
          <p className="text-muted-foreground">No AI analysis yet. It runs when the request is submitted.</p>
        ) : null}
        {request.ai_summary ? (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Summary</h4>
            <p>{request.ai_summary}</p>
          </div>
        ) : null}
        {classification ? (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Classification</h4>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge label={REQUEST_TYPE_LABELS[classification.request_type]} tone="info" />
              {classification.category ? <Badge variant="secondary">{classification.category}</Badge> : null}
              {classification.suggested_priority ? (
                <Badge variant="outline">Suggested priority: {PRIORITY_LABELS[classification.suggested_priority]}</Badge>
              ) : null}
              <span className="text-xs text-muted-foreground">Confidence {formatPercent(classification.confidence)}</span>
            </div>
            {!classification.matches_declared_type ? (
              <p className="mt-2 flex items-start gap-2 text-amber-700 dark:text-amber-300" role="status">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                The model thinks this reads like a {REQUEST_TYPE_LABELS[classification.request_type].toLowerCase()} rather than a{" "}
                {REQUEST_TYPE_LABELS[request.request_type].toLowerCase()}. Approvers should double-check the type.
              </p>
            ) : null}
            {classification.reasoning ? <p className="mt-1 text-xs text-muted-foreground">{classification.reasoning}</p> : null}
          </div>
        ) : null}
        {missing ? (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completeness</h4>
            {missing.complete ? (
              <p className="text-muted-foreground">Nothing obviously missing.</p>
            ) : (
              <>
                {missing.missing.length > 0 ? (
                  <ul className="list-disc pl-5">
                    {missing.missing.map((item, index) => {
                      const text = typeof item === "string" ? item : `${item.field}: ${item.reason}`;
                      return <li key={`${text}-${index}`}>{text}</li>;
                    })}
                  </ul>
                ) : null}
                {missing.questions_for_submitter.length > 0 ? (
                  <div className="mt-2">
                    <div className="text-xs text-muted-foreground">Questions for the submitter</div>
                    <ul className="list-disc pl-5">
                      {missing.questions_for_submitter.map((question) => (
                        <li key={question}>{question}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
