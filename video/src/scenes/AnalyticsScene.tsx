import { ScreenScene } from "./WorkspaceScenes";

/** Chapter 07 — analytics computed from the registers. */
export function AnalyticsScene() {
  return (
    <ScreenScene
      url="opsflow.app/analytics"
      screens={[
        { file: "analytics.png", focus: { x: 0.5, y: 0.3 }, zoomFrom: 1.0, zoomTo: 1.2 },
        { file: "analytics-approvals.png", focus: { x: 0.5, y: 0.6 }, zoomFrom: 1.2, zoomTo: 1.36 },
      ]}
      callout={{
        number: "07",
        title: "Analytics from real records",
        subtitle: "Volume, spend by category, approval turnaround, workload per approver",
      }}
    />
  );
}
