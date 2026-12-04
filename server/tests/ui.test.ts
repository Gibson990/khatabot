import { describe, expect, it } from "vitest";
import { getModeBadge, resolveServerMode } from "../../web/src/modeBadge.js";

describe("header Live/Demo mode badge", () => {
  it("maps /api/health responses to Live, Demo, or Offline badges", () => {
    const liveMode = resolveServerMode({ ok: true, demoMode: false });
    expect(liveMode).toBe("live");
    expect(getModeBadge(liveMode)).toEqual({
      label: "Live",
      className: "mode-badge mode-badge--live"
    });

    const demoMode = resolveServerMode({ ok: true, demoMode: true });
    expect(demoMode).toBe("demo");
    expect(getModeBadge(demoMode)).toEqual({
      label: "Demo",
      className: "mode-badge mode-badge--demo"
    });

    const offlineMode = resolveServerMode(null);
    expect(offlineMode).toBe("offline");
    expect(getModeBadge(offlineMode)).toEqual({
      label: "Offline",
      className: "mode-badge mode-badge--offline"
    });
  });
});
