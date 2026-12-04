import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import multer from "multer";
import { z } from "zod";
import {
  AiError,
  buildDemoDraft,
  draftReorder as defaultDraftReorder,
  extractBill as defaultExtractBill,
  isDemoMode as defaultIsDemoMode,
  loadSampleBill
} from "./ai/index.js";
import {
  CatalogGateway,
  LocalCatalogSource,
  UnmatchedTracker,
  type CatalogSourceLog
} from "./catalog/index.js";
import { loadHistory } from "./history.js";
import {
  aggregateBillItems,
  buildReorder,
  compareToHistory,
  normalizeName,
  summarizeBillAttention
} from "./logic/index.js";
import {
  buildAnalyzeBotMessages,
  buildDraftBotMessages,
  type BotMessage
} from "./messages.js";
import { BillSchema, ReorderItemSchema } from "./schemas.js";
import type { AlternativeLookup } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDistDir = path.resolve(__dirname, "../../web/dist");
const webIndexHtml = path.join(webDistDir, "index.html");

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);
const NO_MATCH_NOTICE =
  "No match found, you can search it yourself or add the supplier";

export interface AppDependencies {
  extractBill?: typeof defaultExtractBill;
  draftReorder?: typeof defaultDraftReorder;
  loadHistory?: typeof loadHistory;
  isDemoMode?: typeof defaultIsDemoMode;
  catalogGateway?: CatalogGateway;
  unmatchedTracker?: UnmatchedTracker;
}

const DEMO_UPLOAD_NOTICE =
  "Demo mode: showing a sample bill. Reading your own photo needs a Gemini key (live mode).";

const DraftRequestSchema = z.object({
  reorder: z.array(ReorderItemSchema),
  supplier: z.preprocess(
    (val) => (typeof val === "string" && val.trim() ? val.trim() : undefined),
    z.string().default("Sharma Wholesale")
  ),
  canned: z.boolean().optional()
});

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function createUploadMiddleware() {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_FILE_BYTES,
      files: 1
    },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        cb(
          new AiError(
            "INVALID_OUTPUT",
            "Only JPEG, PNG, and WebP images are allowed",
            400
          ) as unknown as Error
        );
        return;
      }
      cb(null, true);
    }
  });
}

function pickUploadedFile(req: express.Request): Express.Multer.File | undefined {
  if (req.file) return req.file;
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return files?.image?.[0] ?? files?.file?.[0];
}

/** Creates a configured Express application with security middleware and API routes. */
export function createApp(deps: AppDependencies = {}) {
  const extractBill = deps.extractBill ?? defaultExtractBill;
  const draftReorder = deps.draftReorder ?? defaultDraftReorder;
  const getHistory = deps.loadHistory ?? loadHistory;
  const checkDemoMode = deps.isDemoMode ?? defaultIsDemoMode;
  const catalogGateway =
    deps.catalogGateway ??
    new CatalogGateway({
      sources: [new LocalCatalogSource()],
      perBillCap: parsePositiveInt(process.env.CATALOG_PER_BILL_CAP, 30)
    });
  const unmatchedTracker = deps.unmatchedTracker ?? new UnmatchedTracker();

  const rateLimitPerMin = parsePositiveInt(process.env.RATE_LIMIT_PER_MIN, 60);
  const liveRateLimitPerMin = parsePositiveInt(
    process.env.LIVE_RATE_LIMIT_PER_MIN,
    6
  );
  const liveDailyCap = parsePositiveInt(process.env.LIVE_DAILY_CAP, 100);
  const dailyCounter = { date: todayKey(), count: 0 };

  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins = process.env.WEB_ORIGIN
    ? process.env.WEB_ORIGIN.split(",").map((o) => o.trim())
    : ["http://localhost:5173", "http://127.0.0.1:5173"];

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "blob:"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"]
        }
      }
    })
  );

  app.use(
    cors((req, callback) => {
      const origin = req.header("Origin");
      const host = req.header("Host");
      const isSameOrigin =
        Boolean(origin && host) &&
        (origin === `http://${host}` || origin === `https://${host}`);

      if (!origin || isSameOrigin || allowedOrigins.includes(origin)) {
        callback(null, { origin: true });
        return;
      }
      callback(new AiError("AI_ERROR", "Origin not allowed by CORS", 403));
    })
  );
  app.use(express.json({ limit: "1mb" }));

  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: rateLimitPerMin,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: "Too many requests, please wait a minute and try again",
        code: "RATE_LIMITED"
      });
    }
  });
  app.use("/api", generalLimiter);

  const liveExtractLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: liveRateLimitPerMin,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => checkDemoMode(),
    handler: (_req, res) => {
      res.status(429).json({
        error: "Live reading is busy, try a sample bill",
        code: "RATE_LIMITED"
      });
    }
  });

  const liveDailyCapGuard: express.RequestHandler = (_req, res, next) => {
    if (checkDemoMode()) {
      next();
      return;
    }

    const today = todayKey();
    if (dailyCounter.date !== today) {
      dailyCounter.date = today;
      dailyCounter.count = 0;
    }

    if (dailyCounter.count >= liveDailyCap) {
      res.status(429).json({
        error: "Live reading is busy today, try a sample bill",
        code: "DAILY_CAP_REACHED"
      });
      return;
    }

    dailyCounter.count += 1;
    next();
  };

  const upload = createUploadMiddleware();
  const uploadFields = upload.fields([
    { name: "image", maxCount: 1 },
    { name: "file", maxCount: 1 }
  ]);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, demoMode: checkDemoMode() });
  });

  app.get("/api/alternatives", async (req, res, next) => {
    try {
      const item =
        typeof req.query.item === "string" ? req.query.item.trim() : "";
      if (!item) {
        res.status(400).json({
          error: "Query parameter 'item' is required",
          code: "MISSING_ITEM"
        });
        return;
      }

      const category =
        typeof req.query.category === "string"
          ? req.query.category.trim() || undefined
          : undefined;

      const unit =
        typeof req.query.unit === "string"
          ? req.query.unit.trim() || undefined
          : undefined;

      let maxPrice: number | undefined;
      if (typeof req.query.maxPrice === "string" && req.query.maxPrice.trim()) {
        const parsedPrice = Number(req.query.maxPrice);
        if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
          res.status(400).json({
            error: "maxPrice must be a positive number",
            code: "INVALID_MAX_PRICE"
          });
          return;
        }
        maxPrice = parsedPrice;
      }

      const result = await catalogGateway.search({
        item,
        category,
        unit,
        maxPrice
      });

      if (result.capReached) {
        res.status(429).json({
          error: "Catalog lookup cap reached, try again later",
          code: "CATALOG_CAP_REACHED"
        });
        return;
      }

      if (!result.matched) {
        const oftenNotFound = unmatchedTracker.getMissCount(item) >= 2;
        res.json({
          item,
          maxPrice,
          matched: false,
          confidence: "none",
          alternatives: [],
          label: "Test catalog, synthetic data",
          notice: NO_MATCH_NOTICE,
          oftenNotFound,
          sourceLogs: result.sourceLogs
        });
        return;
      }

      res.json({
        item,
        maxPrice,
        matched: true,
        confidence: result.confidence,
        alternatives: result.alternatives,
        label: "Test catalog, synthetic data",
        sourceLogs: result.sourceLogs
      });
    } catch (err) {
      next(err);
    }
  });

  const runMiddleware = (
    mw: express.RequestHandler,
    req: express.Request,
    res: express.Response
  ) =>
    new Promise<boolean>((resolve, reject) => {
      mw(req, res, (err?: unknown) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(!res.headersSent);
      });
    });

  app.post("/api/extract", uploadFields, async (req, res, next) => {
    try {
      const file = pickUploadedFile(req);
      if (!file) {
        res.status(400).json({
          error: "Please upload a bill image (JPEG, PNG, or WebP)",
          code: "MISSING_FILE"
        });
        return;
      }

      const sampleField =
        typeof req.body?.sample === "string" ? req.body.sample.trim() : "";
      const isSampleSelection =
        /^(bill\s*[123]|blurry(-?bill)?)$/i.test(sampleField) ||
        /^(bill[123]|blurry-bill)\.(png|jpe?g|webp)$/i.test(file.originalname);
      const sampleHint = sampleField || file.originalname;

      if (isSampleSelection) {
        const bill = loadSampleBill(sampleHint);
        res.json(bill);
        return;
      }

      if (!(await runMiddleware(liveExtractLimiter, req, res))) return;
      if (!(await runMiddleware(liveDailyCapGuard, req, res))) return;

      const bill = await extractBill(file.buffer, file.mimetype, {
        filenameHint: sampleHint
      });
      if (checkDemoMode()) {
        res.json({ ...bill, demoNotice: DEMO_UPLOAD_NOTICE });
        return;
      }
      res.json(bill);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/analyze", async (req, res, next) => {
    try {
      const parsed = BillSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid bill payload",
          code: "INVALID_BILL"
        });
        return;
      }

      const history = getHistory();
      const flags = compareToHistory(parsed.data, history);
      const reorder = buildReorder(parsed.data, history, flags);

      const billItems = aggregateBillItems(parsed.data.items);
      const priceHikeItems = new Set(
        flags
          .filter((f) => f.type === "price_hike")
          .map((f) => normalizeName(f.item))
      );

      const billBudget = catalogGateway.createBillBudget();
      const alternatives: AlternativeLookup[] = [];
      const unmatchedNames: string[] = [];
      const sourceLogs: CatalogSourceLog[] = [];

      for (const billItem of billItems) {
        const isPriceHike = priceHikeItems.has(billItem.key);
        const searchResult = await catalogGateway.search(
          {
            item: billItem.name,
            unit: billItem.unit,
            ...(isPriceHike ? { maxPrice: billItem.unit_price } : {})
          },
          billBudget
        );
        sourceLogs.push(...searchResult.sourceLogs);

        if (!searchResult.matched && !searchResult.capReached) {
          unmatchedNames.push(billItem.name);
        }

        if (isPriceHike) {
          alternatives.push({
            item: billItem.name,
            billedPrice: billItem.unit_price,
            matched: searchResult.matched,
            confidence: searchResult.confidence,
            alternatives: searchResult.alternatives,
            ...(searchResult.matched ? {} : { notice: NO_MATCH_NOTICE })
          });
        }
      }

      const unmatched = unmatchedTracker.recordUnmatchedForBill(unmatchedNames);
      const repeatedSet = new Set(
        unmatched.filter((u) => u.repeated).map((u) => normalizeName(u.item))
      );

      for (const alt of alternatives) {
        if (!alt.matched && repeatedSet.has(normalizeName(alt.item))) {
          alt.oftenNotFound = true;
        }
      }

      const summary = summarizeBillAttention(parsed.data, flags);
      const botMessages: BotMessage[] = buildAnalyzeBotMessages({
        bill: parsed.data,
        flags,
        reorder,
        alternatives,
        unmatched,
        summary
      });

      res.json({
        flags,
        reorder,
        alternatives,
        unmatched,
        summary,
        sourceLogs,
        botMessages
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/draft", async (req, res, next) => {
    try {
      const parsed = DraftRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid draft request payload",
          code: "INVALID_DRAFT_REQUEST"
        });
        return;
      }

      const message =
        parsed.data.canned === true
          ? buildDemoDraft(parsed.data.reorder, parsed.data.supplier)
          : await draftReorder(parsed.data.reorder, parsed.data.supplier);
      const botMessages = buildDraftBotMessages(message);
      res.json({ message, botMessages });
    } catch (err) {
      next(err);
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({
      error: "API route not found",
      code: "NOT_FOUND"
    });
  });

  if (existsSync(webIndexHtml)) {
    app.use(express.static(webDistDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(webIndexHtml);
    });
  }

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: "Image must be 5 MB or smaller",
          code: "FILE_TOO_LARGE"
        });
        return;
      }
      res.status(400).json({
        error: "Invalid file upload",
        code: "INVALID_UPLOAD"
      });
      return;
    }

    if (err instanceof AiError) {
      const code =
        err.statusCode === 400 ? "INVALID_FILE_TYPE" : err.code;
      res.status(err.statusCode).json({
        error: err.message,
        code
      });
      return;
    }

    res.status(500).json({
      error: "Unexpected server error",
      code: "INTERNAL_ERROR"
    });
  };

  app.use(errorHandler);
  return app;
}

export const app = createApp();
