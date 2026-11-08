import { ScreenScene } from "./WorkspaceScenes";

/** Chapter 08 — policies, notifications and integrations. */
export function SettingsScene() {
  return (
    <ScreenScene
      url="opsflow.app/settings/policies"
      screens={[
        { file: "policies.png", focus: { x: 0.45, y: 0.4 }, zoomFrom: 1.0, zoomTo: 1.22 },
        { file: "notifications.png", focus: { x: 0.8, y: 0.25 }, zoomFrom: 1.3, zoomTo: 1.45 },
        { file: "integrations.png", focus: { x: 0.5, y: 0.45 }, zoomFrom: 1.15, zoomTo: 1.35 },
      ]}
      callout={{
        number: "08",
        title: "Policies, notifications, integrations",
        subtitle: "Editable thresholds and routes · in-app + e-mail · signed webhooks with a delivery log",
      }}
    />
  );
}
