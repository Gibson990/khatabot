import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiError } from "../src/ai/index.js";
import { createApp } from "../src/app.js";
import { UnmatchedTracker } from "../src/catalog/index.js";
import type { Bill } from "../src/types.js";

const sampleExtractedBill: Bill = {
  supplier: "Sharma Wholesale",
  date: "2026-12-04",
  items: [{ name: "Atta (Whole Wheat)", qty: 50, unit: "kg", unit_price: 37 }]
};

describe("API routes", () => {
  const tempDirs: string[] = [];

  function makeTempTracker(): UnmatchedTracker {
    const dir = mkdtempSync(path.join(os.tmpdir(), "khatabot-api-unmatched-"));
    tempDirs.push(dir);
    return new UnmatchedTracker(path.join(dir, "unmatched.json"));
  }

  afterEach(() => {
    delete process.env.DEMO_MODE;
    delete process.env.GEMINI_API_KEY;
    delete process.env.RATE_LIMIT_PER_MIN;
    delete process.env.LIVE_RATE_LIMIT_PER_MIN;
    delete process.env.LIVE_DAILY_CAP;
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("GET /api/health returns ok: true and reports demoMode accurately", async () => {
    process.env.DEMO_MODE = "1";
    const demoApp = createApp();
    const demoRes = await request(demoApp).get("/api/health");
    expect(demoRes.status).toBe(200);
    expect(demoRes.body).toEqual({ ok: true, demoMode: true });

    process.env.DEMO_MODE = "0";
    process.env.GEMINI_API_KEY = "dummy-test-key";
    const liveApp = createApp();
    const liveRes = await request(liveApp).get("/api/health");
    expect(liveRes.status).toBe(200);
    expect(liveRes.body).toEqual({ ok: true, demoMode: false });
  });

  it("POST /api/extract rejects oversized files (>5 MB)", async () => {
    const app = createApp({
      extractBill: vi.fn().mockResolvedValue(sampleExtractedBill)
    });
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 10);

    const res = await request(app)
      .post("/api/extract")
      .attach("image", oversized, {
        filename: "huge.jpg",
        contentType: "image/jpeg"
      });

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: expect.any(String),
      code: "FILE_TOO_LARGE"
    });
  });

  it("POST /api/extract rejects unsupported file types", async () => {
    const app = createApp({
      extractBill: vi.fn().mockResolvedValue(sampleExtractedBill)
    });

    const res = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("not an image"), {
        filename: "notes.txt",
        contentType: "text/plain"
      });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: expect.any(String),
      code: "INVALID_FILE_TYPE"
    });
  });

  it("POST /api/extract returns 422 JSON error when model output is malformed", async () => {
    const app = createApp({
      extractBill: vi
        .fn()
        .mockRejectedValue(
          new AiError(
            "INVALID_OUTPUT",
            "Model output did not match expected bill format",
            422
          )
        )
    });

    const res = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("fake-jpg"), {
        filename: "bill.jpg",
        contentType: "image/jpeg"
      });

    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: "Model output did not match expected bill format",
      code: "INVALID_OUTPUT"
    });
  });

  it("POST /api/extract, /api/analyze, and /api/draft work on happy path with mocked AI", async () => {
    const extractMock = vi.fn().mockResolvedValue(sampleExtractedBill);
    const draftMock = vi
      .fn()
      .mockResolvedValue("Namaste Sharma Wholesale ji, 25 kg Sugar bhej dein.");
    const app = createApp({
      isDemoMode: () => false,
      extractBill: extractMock,
      draftReorder: draftMock
    });

    const extractRes = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("fake-png"), {
        filename: "bill.png",
        contentType: "image/png"
      });
    expect(extractRes.status).toBe(200);
    expect(extractRes.body).toEqual(sampleExtractedBill);

    const analyzeRes = await request(app)
      .post("/api/analyze")
      .send(extractRes.body);
    expect(analyzeRes.status).toBe(200);
    expect(Array.isArray(analyzeRes.body.flags)).toBe(true);
    expect(Array.isArray(analyzeRes.body.reorder)).toBe(true);

    const draftRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: "Sharma Wholesale",
        reorder: [{ item: "Sugar", qty: 25, unit: "kg" }]
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.message).toContain("Sugar");
  });

  it("enforces configurable RATE_LIMIT_PER_MIN for general/demo routes", async () => {
    process.env.RATE_LIMIT_PER_MIN = "3";
    const app = createApp();
    for (let i = 0; i < 3; i += 1) {
      const okRes = await request(app).get("/api/health");
      expect(okRes.status).toBe(200);
    }
    const limitedRes = await request(app).get("/api/health");
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.code).toBe("RATE_LIMITED");
  });

  it("enforces stricter live per-minute limit and global LIVE_DAILY_CAP without affecting demo mode", async () => {
    process.env.RATE_LIMIT_PER_MIN = "50";
    process.env.LIVE_RATE_LIMIT_PER_MIN = "2";
    process.env.LIVE_DAILY_CAP = "5";

    const liveApp = createApp({
      isDemoMode: () => false,
      extractBill: vi.fn().mockResolvedValue(sampleExtractedBill)
    });

    for (let i = 0; i < 2; i += 1) {
      const okRes = await request(liveApp)
        .post("/api/extract")
        .attach("image", Buffer.from("fake-jpg"), {
          filename: "bill.jpg",
          contentType: "image/jpeg"
        });
      expect(okRes.status).toBe(200);
    }
    const liveRateLimited = await request(liveApp)
      .post("/api/extract")
      .attach("image", Buffer.from("fake-jpg"), {
        filename: "bill.jpg",
        contentType: "image/jpeg"
      });
    expect(liveRateLimited.status).toBe(429);
    expect(liveRateLimited.body.code).toBe("RATE_LIMITED");

    process.env.LIVE_RATE_LIMIT_PER_MIN = "50";
    process.env.LIVE_DAILY_CAP = "2";
    const capApp = createApp({
      isDemoMode: () => false,
      extractBill: vi.fn().mockResolvedValue(sampleExtractedBill)
    });

    for (let i = 0; i < 2; i += 1) {
      const okRes = await request(capApp)
        .post("/api/extract")
        .attach("image", Buffer.from("fake-jpg"), {
          filename: "bill.jpg",
          contentType: "image/jpeg"
        });
      expect(okRes.status).toBe(200);
    }
    const capHit = await request(capApp)
      .post("/api/extract")
      .attach("image", Buffer.from("fake-jpg"), {
        filename: "bill.jpg",
        contentType: "image/jpeg"
      });
    expect(capHit.status).toBe(429);
    expect(capHit.body).toEqual({
      error: "Live reading is busy today, try a sample bill",
      code: "DAILY_CAP_REACHED"
    });

    // Demo mode never counts against LIVE_DAILY_CAP
    process.env.DEMO_MODE = "1";
    process.env.LIVE_DAILY_CAP = "1";
    const demoApp = createApp();
    for (let i = 0; i < 3; i += 1) {
      const res = await request(demoApp)
        .post("/api/extract")
        .attach("image", Buffer.from("demo-bill"), {
          filename: "bill3.jpg",
          contentType: "image/jpeg"
        });
      expect(res.status).toBe(200);
    }
  });

  it("analyzing bill3 in demo mode returns no price_hike or missing_usual flags", async () => {
    process.env.DEMO_MODE = "1";
    const app = createApp();

    const extractRes = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("demo-bill3"), {
        filename: "bill3.jpg",
        contentType: "image/jpeg"
      });
    expect(extractRes.status).toBe(200);

    const analyzeRes = await request(app)
      .post("/api/analyze")
      .send(extractRes.body);
    expect(analyzeRes.status).toBe(200);
    const flags = analyzeRes.body.flags as Array<{ type: string }>;
    expect(flags.some((f) => f.type === "price_hike")).toBe(false);
    expect(flags.some((f) => f.type === "missing_usual")).toBe(false);
  });

  it("runs end-to-end demo mode flow for bill1 with oil price hike, missing sugar, and draft", async () => {
    process.env.DEMO_MODE = "1";
    const app = createApp();

    const extractRes = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("demo-bill1"), {
        filename: "bill1.jpg",
        contentType: "image/jpeg"
      });
    expect(extractRes.status).toBe(200);

    const analyzeRes = await request(app)
      .post("/api/analyze")
      .send(extractRes.body);
    expect(analyzeRes.status).toBe(200);

    const flags = analyzeRes.body.flags as Array<{
      type: string;
      item: string;
      detail: string;
    }>;
    expect(
      flags.some((f) => f.type === "price_hike" && f.item === "Mustard Oil")
    ).toBe(true);
    expect(
      flags.some((f) => f.type === "missing_usual" && f.item === "Sugar")
    ).toBe(true);

    const draftRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: extractRes.body.supplier,
        reorder: analyzeRes.body.reorder
      });
    expect(draftRes.status).toBe(200);
    expect(typeof draftRes.body.message).toBe("string");
    expect(draftRes.body.message.trim().length).toBeGreaterThan(20);
    expect(draftRes.body.message).toContain("Sugar");
  });

  it("returns demoNotice when uploading own photo in demo mode, but omits it for sample buttons", async () => {
    process.env.DEMO_MODE = "1";
    const app = createApp();

    const uploadRes = await request(app)
      .post("/api/extract")
      .attach("image", Buffer.from("user-photo"), {
        filename: "kirana-bill.jpg",
        contentType: "image/jpeg"
      });
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.demoNotice).toBe(
      "Demo mode: showing a sample bill. Reading your own photo needs a Gemini key (live mode)."
    );

    const sampleRes = await request(app)
      .post("/api/extract")
      .field("sample", "bill1")
      .attach("image", Buffer.from("sample"), {
        filename: "bill1.png",
        contentType: "image/png"
      });
    expect(sampleRes.status).toBe(200);
    expect(sampleRes.body.demoNotice).toBeUndefined();
  });

  it("uses extracted supplier in /api/draft when present and falls back only if missing", async () => {
    process.env.DEMO_MODE = "1";
    const app = createApp();

    const customRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: "Patel Wholesale",
        reorder: [{ item: "Sugar", qty: 10, unit: "kg" }]
      });
    expect(customRes.status).toBe(200);
    expect(customRes.body.message).toContain("Patel Wholesale");

    const fallbackRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: "   ",
        reorder: [{ item: "Sugar", qty: 10, unit: "kg" }]
      });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.message).toContain("Sharma Wholesale");
  });

  it("GET /api/alternatives returns cheaper synthetic alternatives and handles unmatched items", async () => {
    const app = createApp({ unmatchedTracker: makeTempTracker() });

    const okRes = await request(app).get(
      "/api/alternatives?item=Mustard%20Oil&maxPrice=163"
    );
    expect(okRes.status).toBe(200);
    expect(okRes.body.matched).toBe(true);
    expect(okRes.body.label).toBe("Test catalog, synthetic data");
    expect(okRes.body.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(
      okRes.body.alternatives.every((a: { price: number }) => a.price < 163)
    ).toBe(true);

    const missRes = await request(app).get(
      "/api/alternatives?item=Dragon%20Fruit&maxPrice=200"
    );
    expect(missRes.status).toBe(200);
    expect(missRes.body.matched).toBe(false);
    expect(missRes.body.notice).toBe(
      "No match found, you can search it yourself or add the supplier"
    );

    const badRes = await request(app).get("/api/alternatives");
    expect(badRes.status).toBe(400);
    expect(badRes.body.code).toBe("MISSING_ITEM");
  });

  it("POST /api/analyze covers all matched, some matched, none matched, and repeated misses", async () => {
    const tracker = makeTempTracker();
    const history: Bill[] = [
      {
        supplier: "Sharma Wholesale",
        date: "2026-11-22",
        items: [
          { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 140 },
          { name: "Imported Saffron", qty: 1, unit: "pack", unit_price: 500 }
        ]
      }
    ];
    const app = createApp({
      loadHistory: () => history,
      unmatchedTracker: tracker
    });

    // 1. All matched (bill1 against default history? Test with Mustard Oil + Sugar)
    const allMatchedRes = await request(app)
      .post("/api/analyze")
      .send({
        supplier: "Sharma Wholesale",
        date: "2026-12-04",
        items: [
          { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 163 },
          { name: "Sugar", qty: 20, unit: "kg", unit_price: 42 }
        ]
      });
    expect(allMatchedRes.status).toBe(200);
    expect(allMatchedRes.body.unmatched).toEqual([]);
    expect(allMatchedRes.body.alternatives).toHaveLength(1);
    expect(allMatchedRes.body.alternatives[0].matched).toBe(true);

    // 2. Some matched (Mustard Oil matched, Imported Saffron unmatched count=1)
    const someMatchedRes = await request(app)
      .post("/api/analyze")
      .send({
        supplier: "Sharma Wholesale",
        date: "2026-12-04",
        items: [
          { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 163 },
          { name: "Imported Saffron", qty: 1, unit: "pack", unit_price: 600 }
        ]
      });
    expect(someMatchedRes.status).toBe(200);
    expect(someMatchedRes.body.unmatched).toEqual([
      { item: "Imported Saffron", count: 1, repeated: false }
    ]);
    const saffronAlt = someMatchedRes.body.alternatives.find(
      (a: { item: string }) => a.item === "Imported Saffron"
    );
    expect(saffronAlt?.matched).toBe(false);
    expect(saffronAlt?.notice).toBe(
      "No match found, you can search it yourself or add the supplier"
    );
    expect(saffronAlt?.oftenNotFound).toBeUndefined();

    // 3. None matched + repeated miss (Imported Saffron hits count=2 -> repeated: true)
    const noneMatchedRes = await request(app)
      .post("/api/analyze")
      .send({
        supplier: "Sharma Wholesale",
        date: "2026-12-04",
        items: [
          { name: "Imported Saffron", qty: 1, unit: "pack", unit_price: 620 },
          { name: "Quinoa Seeds", qty: 2, unit: "kg", unit_price: 300 }
        ]
      });
    expect(noneMatchedRes.status).toBe(200);
    expect(noneMatchedRes.body.unmatched).toEqual([
      { item: "Imported Saffron", count: 2, repeated: true },
      { item: "Quinoa Seeds", count: 1, repeated: false }
    ]);
    const repeatedSaffronAlt = noneMatchedRes.body.alternatives.find(
      (a: { item: string }) => a.item === "Imported Saffron"
    );
    expect(repeatedSaffronAlt?.oftenNotFound).toBe(true);
  });

  it("serves bundled sample bills and blurry-bill offline even in live mode without burning quota", async () => {
    process.env.LIVE_DAILY_CAP = "1";
    const liveMockExtract = vi.fn().mockRejectedValue(new Error("Should not call live extract"));
    const liveMockDraft = vi.fn().mockRejectedValue(new Error("Should not call live draft"));
    const app = createApp({
      isDemoMode: () => false,
      extractBill: liveMockExtract,
      draftReorder: liveMockDraft,
      unmatchedTracker: makeTempTracker()
    });

    for (const sample of ["bill1", "bill2", "bill3", "blurry-bill"]) {
      const res = await request(app)
        .post("/api/extract")
        .field("sample", sample)
        .attach("image", Buffer.from("sample-png"), {
          filename: `${sample}.png`,
          contentType: "image/png"
        });
      expect(res.status).toBe(200);
      expect(res.body.demoNotice).toBeUndefined();
      if (sample === "blurry-bill") {
        expect(res.body.items.some((i: { unreadable?: boolean }) => i.unreadable)).toBe(true);
      }
    }

    const draftRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: "Sharma Wholesale",
        reorder: [{ item: "Sugar", qty: 25, unit: "kg" }],
        canned: true
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.message).toContain("Sugar: 25 kg");
    expect(liveMockExtract).not.toHaveBeenCalled();
    expect(liveMockDraft).not.toHaveBeenCalled();
  });

  it("includes summary counts on POST /api/analyze for 10+ item bills", async () => {
    const app = createApp({ unmatchedTracker: makeTempTracker() });
    const bill1 = await request(app)
      .post("/api/extract")
      .field("sample", "bill1")
      .attach("image", Buffer.from("b1"), {
        filename: "bill1.png",
        contentType: "image/png"
      });
    const analyzeRes = await request(app).post("/api/analyze").send(bill1.body);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.summary).toEqual({
      totalItems: 11,
      attentionCount: 2,
      normalCount: 10
    });
    expect(Array.isArray(analyzeRes.body.botMessages)).toBe(true);
    const botMsgs = analyzeRes.body.botMessages as Array<{
      type: string;
      text?: { body: string };
      image?: { link: string; caption?: string };
      interactive?: {
        type: string;
        action: {
          button?: string;
          buttons?: Array<{ reply: { title: string } }>;
          sections?: Array<{ rows: unknown[] }>;
        };
      };
    }>;
    expect(botMsgs[0]?.type).toBe("text");
    expect(botMsgs[0]?.text?.body).toContain("2 items need attention, 10 look normal");
    expect(botMsgs.some((m) => m.type === "image" && (m.image?.caption ?? "").includes("Test catalog"))).toBe(true);
    expect(
      botMsgs.some(
        (m) =>
          m.type === "interactive" &&
          m.interactive?.type === "list" &&
          (m.interactive.action.sections ?? []).reduce((s, sec) => s + sec.rows.length, 0) <= 10
      )
    ).toBe(true);

    const draftRes = await request(app)
      .post("/api/draft")
      .send({
        supplier: "Sharma Wholesale",
        reorder: analyzeRes.body.reorder,
        canned: true
      });
    expect(draftRes.status).toBe(200);
    expect(Array.isArray(draftRes.body.botMessages)).toBe(true);
    expect(draftRes.body.botMessages).toHaveLength(2);
  });
});
