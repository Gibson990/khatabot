import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiError,
  draftReorder,
  extractBill,
  isDemoMode,
  type GenAiClient
} from "../src/ai/index.js";

const fakeImage = Buffer.from("fake-image-bytes");

describe("AI extraction and drafting", () => {
  afterEach(() => {
    delete process.env.DEMO_MODE;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  it("extractBill parses valid JSON output from mocked Gemini client", async () => {
    const validBill = {
      supplier: "Sharma Wholesale",
      date: "2026-12-04",
      items: [{ name: "Aata", qty: 20, unit: "kg", unit_price: 37 }]
    };
    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify(validBill)
    });
    const client: GenAiClient = { generateContent };

    const result = await extractBill(fakeImage, "image/jpeg", { client });
    expect(result).toEqual(validBill);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("extractBill preserves extracted supplier name and falls back only when missing", async () => {
    const customSupplierBill = {
      supplier: "Gupta Kirana Distributors",
      date: "2026-12-04",
      items: [{ name: "Sugar", qty: 10, unit: "kg", unit_price: 42 }]
    };
    const missingSupplierBill = {
      supplier: "   ",
      date: "2026-12-04",
      items: [{ name: "Sugar", qty: 10, unit: "kg", unit_price: 42 }]
    };

    const client: GenAiClient = {
      generateContent: vi
        .fn()
        .mockResolvedValueOnce({ text: JSON.stringify(customSupplierBill) })
        .mockResolvedValueOnce({ text: JSON.stringify(missingSupplierBill) })
    };

    const first = await extractBill(fakeImage, "image/jpeg", { client });
    expect(first.supplier).toBe("Gupta Kirana Distributors");

    const second = await extractBill(fakeImage, "image/jpeg", { client });
    expect(second.supplier).toBe("Sharma Wholesale");
  });

  it("extractBill retries once on malformed output and throws AiError if still invalid", async () => {
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({ text: "{not-json" })
      .mockResolvedValueOnce({ text: JSON.stringify({ wrong: "shape" }) });
    const client: GenAiClient = { generateContent };

    await expect(
      extractBill(fakeImage, "image/jpeg", { client })
    ).rejects.toMatchObject({
      name: "AiError",
      code: "INVALID_OUTPUT",
      statusCode: 422
    });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("extractBill retries once and succeeds when second response is valid", async () => {
    const validBill = {
      supplier: "Sharma Wholesale",
      date: "2026-12-04",
      items: [{ name: "Sugar", qty: 25, unit: "kg", unit_price: 42 }]
    };
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({ text: "bad json" })
      .mockResolvedValueOnce({ text: JSON.stringify(validBill) });

    const result = await extractBill(fakeImage, "image/png", {
      client: { generateContent }
    });
    expect(result).toEqual(validBill);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("extractBill throws TIMEOUT AiError when Gemini call exceeds timeoutMs", async () => {
    const client: GenAiClient = {
      generateContent: () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ text: "{}" }), 200);
        })
    };

    await expect(
      extractBill(fakeImage, "image/jpeg", { client, timeoutMs: 20 })
    ).rejects.toMatchObject({
      name: "AiError",
      code: "TIMEOUT",
      statusCode: 504
    });
  });

  it("extractBill maps 429 errors to friendly RATE_LIMITED AiError", async () => {
    const err429 = Object.assign(new Error("429 RESOURCE_EXHAUSTED"), {
      status: 429
    });
    const client: GenAiClient = {
      generateContent: vi.fn().mockRejectedValue(err429)
    };

    await expect(
      extractBill(fakeImage, "image/jpeg", { client })
    ).rejects.toEqual(
      new AiError(
        "RATE_LIMITED",
        "Live reading is busy, try the demo bill",
        429
      )
    );
  });

  it("demo mode returns matching sample bills and deterministic Hinglish draft", async () => {
    process.env.DEMO_MODE = "1";

    const bill1 = await extractBill(fakeImage, "image/jpeg");
    expect(bill1.items.some((i) => i.name === "Mustard Oil" && i.unit_price === 163)).toBe(true);

    const bill2 = await extractBill(fakeImage, "image/jpeg", {
      filenameHint: "sample-bill2.jpg"
    });
    expect(bill2.items.some((i) => i.name === "Sugar" && i.qty === 3)).toBe(true);

    const bill3 = await extractBill(fakeImage, "image/jpeg", {
      filenameHint: "bill3.png"
    });
    expect(bill3.items.some((i) => i.name === "Sugar" && i.qty === 25)).toBe(true);

    const blurry = await extractBill(fakeImage, "image/png", {
      filenameHint: "blurry-bill.png"
    });
    expect(blurry.items.some((i) => i.unreadable === true)).toBe(true);

    const draft = await draftReorder(
      [{ item: "Sugar", qty: 25, unit: "kg" }],
      "Sharma Wholesale"
    );
    expect(draft).toContain("Sharma Wholesale");
    expect(draft).toContain("Sugar: 25 kg");
    expect(draft).not.toContain("₹");
  });

  it("draftReorder uses mocked Gemini client in live mode and handles 429", async () => {
    const client: GenAiClient = {
      generateContent: vi.fn().mockResolvedValue({
        text: "Namaste Sharma Wholesale ji, please 25 kg Sugar aur 15 kg Toor Dal bhej dein."
      })
    };

    const draft = await draftReorder(
      [
        { item: "Sugar", qty: 25, unit: "kg" },
        { item: "Toor Dal", qty: 15, unit: "kg" }
      ],
      "Sharma Wholesale",
      { client }
    );
    expect(draft).toContain("Sugar");

    const busyClient: GenAiClient = {
      generateContent: vi.fn().mockRejectedValue({ status: 429, message: "Too many requests" })
    };
    await expect(
      draftReorder([{ item: "Sugar", qty: 25, unit: "kg" }], "Sharma Wholesale", {
        client: busyClient
      })
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      message: "Live reading is busy, try the demo bill"
    });
  });

  it("defaults to demo mode unless DEMO_MODE=0 and GEMINI_API_KEY is present", () => {
    expect(isDemoMode()).toBe(true);

    process.env.GEMINI_API_KEY = "dummy-test-key";
    expect(isDemoMode()).toBe(true);

    process.env.DEMO_MODE = "0";
    expect(isDemoMode()).toBe(false);

    delete process.env.GEMINI_API_KEY;
    expect(isDemoMode()).toBe(true);
  });

  it("rejects non-bill photos without retrying and preserves unreadable item flags", async () => {
    const nonBillClient: GenAiClient = {
      generateContent: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          is_bill: false,
          supplier: "",
          date: "2026-12-04",
          items: []
        })
      })
    };

    await expect(
      extractBill(fakeImage, "image/png", { client: nonBillClient })
    ).rejects.toMatchObject({
      code: "NOT_A_BILL",
      statusCode: 422
    });
    expect(nonBillClient.generateContent).toHaveBeenCalledTimes(1);

    const blurryClient: GenAiClient = {
      generateContent: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          is_bill: true,
          supplier: "Sharma Wholesale",
          date: "2026-12-04",
          items: [
            { name: "Atta", qty: 50, unit: "kg", unit_price: 37, unreadable: false },
            { name: "Sugar", qty: 0, unit: "kg", unit_price: 0, unreadable: true }
          ]
        })
      })
    };

    const bill = await extractBill(fakeImage, "image/png", {
      client: blurryClient
    });
    expect(bill.items[1]?.unreadable).toBe(true);
    expect(bill.items[1]?.qty).toBe(0);
  });
});
