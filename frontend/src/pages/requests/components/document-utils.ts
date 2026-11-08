import { humanizeEnum } from "@/lib/format";
import { documentsApi } from "@/services/documents";
import type { Document, ProcessingStatus } from "@/types/api";

const IN_FLIGHT: ProcessingStatus[] = ["uploaded", "queued", "processing"];

export function isProcessing(document: Document): boolean {
  return IN_FLIGHT.includes(document.processing_status);
}

/** Key extracted values worth showing inline (vendor, totals, dates, registration…). */
export function extractedHighlights(document: Document): { label: string; value: string }[] {
  const normalized = document.analysis?.normalized;
  if (!normalized) return [];
  const highlights: { label: string; value: string }[] = [];
  for (const [key, value] of Object.entries(normalized.texts ?? {})) {
    if (value) highlights.push({ label: humanizeEnum(key), value });
  }
  for (const [key, value] of Object.entries(normalized.amounts ?? {})) {
    if (value) highlights.push({ label: humanizeEnum(key), value: `${value}${normalized.currency ? ` ${normalized.currency}` : ""}` });
  }
  for (const [key, value] of Object.entries(normalized.dates ?? {})) {
    if (value) highlights.push({ label: humanizeEnum(key), value });
  }
  return highlights.slice(0, 6);
}

export async function downloadDocument(document: Document): Promise<void> {
  const { blob, filename } = await documentsApi.download(document.id);
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = filename ?? document.original_filename;
  anchor.rel = "noopener";
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
