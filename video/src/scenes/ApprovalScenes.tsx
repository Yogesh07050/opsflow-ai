import { ScreenScene } from "./WorkspaceScenes";

/** Chapter 05 — the approval inbox and a decision. */
export function ApprovalsScene() {
  return (
    <ScreenScene
      url="opsflow.app/approvals"
      screens={[
        { file: "approvals.png", focus: { x: 0.5, y: 0.35 }, zoomFrom: 1.0, zoomTo: 1.22 },
        { file: "approval-detail.png", focus: { x: 0.62, y: 0.42 }, zoomFrom: 1.2, zoomTo: 1.4 },
      ]}
      callout={{
        number: "05",
        title: "Human decisions, recorded",
        subtitle: "Approve · reject with a reason · request information — never your own request",
      }}
    />
  );
}

/** Chapter 06 — the execution behind a request and the registers it fills. */
export function WorkflowScene() {
  return (
    <ScreenScene
      url="opsflow.app/workflows/executions"
      screens={[
        { file: "execution-detail.png", focus: { x: 0.4, y: 0.42 }, zoomFrom: 1.05, zoomTo: 1.3 },
        { file: "purchases.png", focus: { x: 0.5, y: 0.35 }, zoomFrom: 1.2, zoomTo: 1.38 },
      ]}
      callout={{
        number: "06",
        title: "Visible, idempotent workflows",
        subtitle: "Every step timed and logged · retries never duplicate a record",
      }}
    />
  );
}
