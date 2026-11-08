import { formatBytes } from "@/lib/format";

/** Mirrors the backend upload validator (20 MB, PDF or raster images). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const ACCEPTED_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  "image/tiff": "TIFF",
};
export const ACCEPT_ATTR = Object.keys(ACCEPTED_TYPES).join(",");
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateFile(file: File): string | null {
  if (!(file.type in ACCEPTED_TYPES)) return "Unsupported file type. Upload a PDF, PNG, JPEG, WebP or TIFF file.";
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return `The file is larger than ${formatBytes(MAX_UPLOAD_BYTES)}.`;
  return null;
}
