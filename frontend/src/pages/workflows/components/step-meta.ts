import { Bell, Database, FileText, Flag, ShieldCheck, Sparkles, UserCheck, type LucideIcon } from "lucide-react";

import type { StepType } from "@/types/api";

export const STEP_TYPE_META: Record<StepType, { label: string; icon: LucideIcon; description: string }> = {
  process_documents: { label: "Process documents", icon: FileText, description: "Text extraction, OCR, classification and field extraction." },
  ai_enrich: { label: "AI enrichment", icon: Sparkles, description: "Summary, classification and missing-information check (assistive only)." },
  validate: { label: "Policy validation", icon: ShieldCheck, description: "Deterministic business rules decide what is required." },
  approval: { label: "Human approval", icon: UserCheck, description: "One approval per policy tier, decided by people." },
  create_record: { label: "Create record", icon: Database, description: "Writes the purchase / expense / vendor entry exactly once." },
  notify: { label: "Notify", icon: Bell, description: "In-app and e-mail notifications." },
  finalize: { label: "Finalize", icon: Flag, description: "Marks the request as completed." },
};

/** Human hints for a step's config, e.g. "record: purchase", "explain with AI". */
export function configHints(config: Record<string, unknown>): string[] {
  const hints: string[] = [];
  for (const [key, value] of Object.entries(config)) {
    if (value === null || value === undefined || value === false) continue;
    if (value === true) {
      hints.push(key.replace(/_/g, " ").replace(/\bai\b/i, "AI"));
      continue;
    }
    const rendered = Array.isArray(value) ? value.map(String).join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value);
    hints.push(`${key.replace(/_/g, " ")}: ${rendered}`);
  }
  return hints;
}
