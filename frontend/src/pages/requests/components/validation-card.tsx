import { CircleAlert, CircleCheck, ShieldCheck, TriangleAlert } from "lucide-react";

import { RoleBadge } from "@/components/common/role-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import type { OperationRequest, ValidationIssue } from "@/types/api";

function IssueList({ issues, severity }: { issues: ValidationIssue[]; severity: "error" | "warning" }) {
  if (issues.length === 0) return null;
  const Icon = severity === "error" ? CircleAlert : TriangleAlert;
  const colour = severity === "error" ? "text-destructive" : "text-amber-700 dark:text-amber-300";
  return (
    <ul className="space-y-2" aria-label={severity === "error" ? "Blocking issues" : "Warnings"}>
      {issues.map((issue) => (
        <li key={`${issue.code}-${issue.field ?? ""}`} className="flex items-start gap-2 text-sm">
          <Icon className={`mt-0.5 size-4 shrink-0 ${colour}`} aria-hidden="true" />
          <div className="min-w-0">
            <div>{issue.message}</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {issue.code}
              {issue.field ? ` · ${issue.field}` : ""}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

const HIDDEN_COMPUTED = new Set(["duplicate_receipt_request_ids"]);

function renderComputed(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ") || "—";
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Deterministic policy checks — the part of the pipeline that actually decides routing. */
export function ValidationCard({ request }: { request: OperationRequest }) {
  const result = request.validation_result;
  const errors = result?.issues.filter((issue) => issue.severity === "error") ?? [];
  const warnings = result?.issues.filter((issue) => issue.severity === "warning") ?? [];
  const computed = Object.entries(result?.computed ?? {}).filter(([key]) => !HIDDEN_COMPUTED.has(key));

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            Policy validation
          </CardTitle>
          {result ? (
            result.valid ? (
              <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-300">
                <CircleCheck className="size-4" aria-hidden="true" />
                Passed
              </span>
            ) : (
              <span className="flex items-center gap-1 text-sm text-destructive">
                <CircleAlert className="size-4" aria-hidden="true" />
                Not met
              </span>
            )
          ) : null}
        </div>
        <CardDescription>
          {result?.evaluated_at
            ? `Evaluated ${formatDateTime(result.evaluated_at)} against the organisation's policies.`
            : "Runs when the request is submitted."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!result ? <p className="text-sm text-muted-foreground">No validation yet.</p> : null}
        {result?.explanation ? <p className="text-sm">{result.explanation}</p> : null}
        <IssueList issues={errors} severity="error" />
        <IssueList issues={warnings} severity="warning" />
        {result && result.issues.length === 0 ? (
          <p className="text-sm text-muted-foreground">All policy rules are satisfied.</p>
        ) : null}
        {result && result.approval_roles.length > 0 ? (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Approval route</h4>
            <div className="flex flex-wrap items-center gap-2">
              {result.approval_roles.map((role, index) => (
                <span key={`${role}-${index}`} className="flex items-center gap-2">
                  {index > 0 ? <span className="text-xs text-muted-foreground">then</span> : null}
                  <RoleBadge role={role} />
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {computed.length > 0 ? (
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Facts used</h4>
            <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              {computed.map(([key, value]) => (
                <div key={key} className="flex justify-between gap-2 border-b py-1 last:border-0 sm:border-0 sm:py-0">
                  <dt className="text-muted-foreground">{humanizeEnum(key)}</dt>
                  <dd className="truncate text-right font-medium">{renderComputed(value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
