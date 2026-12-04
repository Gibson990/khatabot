import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiError } from "../src/ai/index.js";
import { createApp } from "../src/app.js";
import type { Bill } from "../src/types.js";

const sampleExtractedBill: Bill = {
  supplier: "Sharma Wholesale",
  date: "2026-12-04",
  items: [{ name: "Atta (Whole Wheat)", qty: 50, unit: "kg", unit_price: 37 }]
};

describe("API routes", () => {
  afterEach(() => {
    delete process.env.DEMO_MODE;
    delete process.env.GEMINI_API_KEY;
  });

  it("GET /api/health returns ok: true", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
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

  it("enforces rate limit of 10 requests per minute per IP", async () => {
    const app = createApp();
    for (let i = 0; i < 10; i += 1) {
      const okRes = await request(app).get("/api/health");
      expect(okRes.status).toBe(200);
    }
    const limitedRes = await request(app).get("/api/health");
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.code).toBe("RATE_LIMITED");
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
});
