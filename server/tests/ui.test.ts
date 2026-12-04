import { describe, expect, it } from "vitest";
import { buildDraftWithAlternatives } from "../../web/src/draftUpdate.js";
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

  it("updates the Hinglish reorder draft when a cheaper supplier is picked", () => {
    const baseDraft = "Namaste Sharma Wholesale ji,\n- Sugar: 26 kg\nDhanyawad!";
    const updated = buildDraftWithAlternatives(
      baseDraft,
      [{ item: "Sugar", qty: 26, unit: "kg" }],
      [
        {
          billedItem: "Mustard Oil",
          qty: 20,
          unit: "L",
          alternative: {
            name: "Mustard Oil",
            brand: "Kisan Gold",
            category: "oils",
            unit: "L",
            price: 138,
            supplier: "Metro Cash Test Depot",
            imageUrl: "/catalog/mustard-oil.svg",
            link: "#test-catalog/cat-oil-1",
            source: "Test catalog, synthetic data",
            confidence: "exact",
            savingsPerUnit: 25
          }
        }
      ]
    );

    expect(updated).toContain("Sugar: 26 kg");
    expect(updated).toContain("Metro Cash Test Depot");
    expect(updated).toContain("Mustard Oil (Kisan Gold): 20 L @ Rs 138/L");

    const standalone = buildDraftWithAlternatives("All stocked", [], [
      {
        billedItem: "Mustard Oil",
        qty: 10,
        unit: "L",
        alternative: {
          name: "Mustard Oil",
          brand: "Kisan Gold",
          category: "oils",
          unit: "L",
          price: 138,
          supplier: "Metro Cash Test Depot",
          imageUrl: "/catalog/mustard-oil.svg",
          link: "#test-catalog/cat-oil-1",
          source: "Test catalog, synthetic data",
          confidence: "exact",
          savingsPerUnit: 13
        }
      }
    ]);
    expect(standalone).toContain("Namaste Metro Cash Test Depot ji");
    expect(standalone).not.toContain("All stocked");
  });
});
