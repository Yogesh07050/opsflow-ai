import { ArrowLeft, Building2, Receipt, ShoppingCart, type LucideIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router";

import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { REQUEST_TYPE_LABELS } from "@/lib/labels";
import { REQUEST_TYPES, type RequestType } from "@/types/api";

import { RequestForm } from "./components/request-form";

const TYPE_CARDS: Record<RequestType, { icon: LucideIcon; blurb: string }> = {
  PURCHASE: { icon: ShoppingCart, blurb: "Equipment, software, services. Routed by amount through your approval tiers." },
  EXPENSE: { icon: Receipt, blurb: "Reimburse something you paid for. Receipts are read and checked automatically." },
  VENDOR_ONBOARDING: { icon: Building2, blurb: "Add a new supplier to the register with their registration documents." },
};

function isRequestType(value: string | null): value is RequestType {
  return (REQUEST_TYPES as readonly string[]).includes(value ?? "");
}

/** `/requests/new?type=…` — pick a type, then fill in the form. */
export function NewRequestPage() {
  const [params, setParams] = useSearchParams();
  const typeParam = params.get("type");
  const requestType = isRequestType(typeParam) ? typeParam : null;

  if (!requestType) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="New request"
          description="What do you need?"
          actions={
            <Button asChild variant="ghost">
              <Link to="/requests">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to requests
              </Link>
            </Button>
          }
        />
        <div className="grid gap-4 md:grid-cols-3">
          {REQUEST_TYPES.map((type) => {
            const { icon: Icon, blurb } = TYPE_CARDS[type];
            return (
              <button
                key={type}
                type="button"
                className="group text-left"
                onClick={() => setParams({ type }, { replace: true })}
                aria-label={`Start ${REQUEST_TYPE_LABELS[type].toLowerCase()}`}
              >
                <Card className="h-full shadow-sm transition-colors group-hover:border-primary group-focus-visible:border-primary">
                  <CardHeader>
                    <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <CardTitle className="text-base">{REQUEST_TYPE_LABELS[type]}</CardTitle>
                    <CardDescription>{blurb}</CardDescription>
                  </CardHeader>
                  <CardContent />
                </Card>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`New ${REQUEST_TYPE_LABELS[requestType].toLowerCase()}`}
        description="Save a draft to come back later, or submit it straight into the workflow."
        actions={
          <Button asChild variant="ghost">
            <Link to="/requests/new">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Change type
            </Link>
          </Button>
        }
      />
      <RequestForm key={requestType} requestType={requestType} />
    </div>
  );
}
