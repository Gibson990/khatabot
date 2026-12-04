export type ServerMode = "demo" | "live" | "offline";

export function resolveServerMode(
  health?: { ok?: boolean; demoMode?: boolean } | null
): ServerMode {
  if (!health || !health.ok) return "offline";
  return health.demoMode === false ? "live" : "demo";
}

export function getModeBadge(mode: ServerMode): {
  label: "Live" | "Demo" | "Offline";
  className: string;
} {
  if (mode === "live") {
    return { label: "Live", className: "mode-badge mode-badge--live" };
  }
  if (mode === "offline") {
    return { label: "Offline", className: "mode-badge mode-badge--offline" };
  }
  return { label: "Demo", className: "mode-badge mode-badge--demo" };
}
