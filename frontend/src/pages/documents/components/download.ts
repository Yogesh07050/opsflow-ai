import { documentsApi } from "@/services/documents";

/**
 * Streams the original file through the authenticated API and hands it to the browser as a
 * download. Object URLs are revoked right after the click so nothing lingers in memory.
 */
export async function downloadDocument(id: string, fallbackName: string): Promise<void> {
  const { blob, filename } = await documentsApi.download(id);
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename ?? fallbackName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Give the browser a tick to start the download before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
