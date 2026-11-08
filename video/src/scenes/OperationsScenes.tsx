import { ScreenScene } from "./WorkspaceScenes";

/** Chapter 02 — a purchase request with its quotation. */
export function RequestNewScene() {
  return (
    <ScreenScene
      url="opsflow.app/requests/new?type=PURCHASE"
      screens={[
        { file: "request-new.png", focus: { x: 0.42, y: 0.32 }, zoomFrom: 1.0, zoomTo: 1.22 },
        { file: "request-new-document.png", focus: { x: 0.5, y: 0.78 }, zoomFrom: 1.25, zoomTo: 1.45 },
      ]}
      callout={{
        number: "02",
        title: "Requests with their documents",
        subtitle: "Private storage · PyMuPDF text layer · Tesseract OCR for scans",
      }}
    />
  );
}

/** Chapter 03 — AI insights, extracted facts and deterministic validation on the detail page. */
export function RequestDetailScene() {
  return (
    <ScreenScene
      url="opsflow.app/requests/PR-0002"
      screens={[
        { file: "request-detail.png", focus: { x: 0.35, y: 0.3 }, zoomFrom: 1.05, zoomTo: 1.28 },
        { file: "request-detail-ai.png", focus: { x: 0.35, y: 0.5 }, zoomFrom: 1.3, zoomTo: 1.42 },
        { file: "request-detail-validation.png", focus: { x: 0.35, y: 0.55 }, zoomFrom: 1.3, zoomTo: 1.45 },
      ]}
      callout={{
        number: "03",
        title: "AI proposes, rules validate",
        subtitle: "Confidence and evidence per field · policy checks decide the approval route",
      }}
    />
  );
}

/** Chapter 04 — a request sent back with an explanation. */
export function RequestNeedsInfoScene() {
  return (
    <ScreenScene
      url="opsflow.app/requests/PR-0003"
      screens={[{ file: "request-needs-info.png", focus: { x: 0.42, y: 0.3 }, zoomFrom: 1.1, zoomTo: 1.38 }]}
      callout={{
        number: "04",
        title: "Sent back, not stuck",
        subtitle: "Missing quote above the policy threshold → clear instructions, one-click resubmit",
      }}
    />
  );
}
