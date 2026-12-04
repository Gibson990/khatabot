# KhataBot

A kirana bill-to-reorder assistant that reads supplier bills, flags price hikes and missing staples against past orders, and drafts a Hinglish WhatsApp reorder message for shopkeeper approval.

## Problem

Small kirana shops often reorder stock from memory and quick phone calls. Paper supplier bills pile up unchecked, gradual wholesale price hikes go unnoticed, and common staples are forgotten until shelves run dry.

## Demo Video

`VIDEO_URL` *(placeholder — link to be added)*

## How It Works

```text
[1. Bill photo or sample] --> [2. Plain-code history check] --> [3. Edit & approve draft]
   (Gemini or demo JSON)       (price_hike / missing / low)     (Hinglish WhatsApp text)
```

1. **Read the bill:** Upload a supplier bill photo (`JPEG`, `PNG`, or `WebP`, up to 5 MB) or tap one of 3 sample bills. In live mode, Gemini (`gemini-3.5-flash-lite` by default) extracts supplier, date, and line items; in demo mode, synthetic JSON is returned. Any quantity or rate can be fixed in the editable table before checking.
2. **Compare against history:** Deterministic TypeScript logic (no LLM) checks the bill against 7 weeks of synthetic history for price hikes (`>=5%` above the last 3 bills' average), missing usual items (`>=3` of the last 4 bills), and low-stock quantities (`<80%` of recent average).
3. **Cheaper options & draft:** For price-hiked items, KhataBot checks a read-only `CatalogSource` (currently a synthetic **Test catalog, synthetic data** file) for cheaper same-unit options and lets the shopkeeper pick one or edit/approve the Hinglish WhatsApp reorder message (drafts only — nothing is sent).

## Cheaper Options

- When a price hike is flagged, KhataBot searches the local synthetic grocery catalog (`server/src/data/catalog.json`, labeled **Test catalog, synthetic data** — no real wholesaler integrations) and shows up to 3 cheaper alternatives with local SVG product images, per-unit savings, and a **Use this supplier** button that updates the reorder draft.
- Matching reports explicit confidence (`exact`, `fuzzy`, `category`) and never invents a match. Unmatched items show `"No match found, you can search it yourself or add the supplier"` and repeated misses surface `"Often not found: <item>"` via a local git-ignored `unmatched.json` log.
- See [docs/SCALING.md](docs/SCALING.md) for how `CatalogSource` plugins, matching, and safety gates work.

## Screenshots (360px mobile view, demo mode)

| 1. Extracted Editable Table | 2. Price Hike & Missing Flags | 3. Approved Hinglish Draft | 4. Clean Bill ("All clear") |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/01-bill1-table.png" width="180" alt="Bill 1 extracted editable table" /> | <img src="docs/screenshots/02-bill1-flags.png" width="180" alt="Bill 1 price hike and missing sugar flags" /> | <img src="docs/screenshots/03-draft-approved.png" width="180" alt="Approved Hinglish WhatsApp reorder draft" /> | <img src="docs/screenshots/04-bill3-all-clear.png" width="180" alt="Bill 3 all clear with zero flags" /> |

| 5. Demo Upload Notice | 6. Cheaper Options | 7. Four Sample Scenarios | 8. Summary-First (10+ Items) |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/05-demo-notice.png" width="180" alt="Demo mode banner when uploading own photo" /> | <img src="docs/screenshots/06-cheaper-options.png" width="180" alt="Cheaper options test catalog strip and updated draft" /> | <img src="docs/screenshots/07-sample-buttons.png" width="180" alt="Four sample buttons at 360px" /> | <img src="docs/screenshots/08-summary-first.png" width="180" alt="Summary-first view for 10+ item bills" /> |

## Demo & Live Mode Setup

### Prerequisites
- Node.js 20+ and npm

### 1. Install dependencies
```bash
npm install
```

### 2. Run in Demo Mode (no API key required)
By default (`DEMO_MODE=1` or when `GEMINI_API_KEY` is empty), KhataBot runs offline against synthetic bills without calling any external API:
```bash
npm run dev
```
Open `http://localhost:5173`.

### 3. Run in Live Mode (with your own Gemini API key)
1. Copy `.env.example` to `.env` (git-ignored):
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*
2. Edit `.env`:
   - Set `GEMINI_API_KEY=<your-google-ai-studio-key>`
   - Set `DEMO_MODE=0`
   - Keep `GEMINI_MODEL=gemini-3.5-flash-lite` (or another Flash-Lite model ID enabled for your key)
3. Start the app:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` and upload a clear bill photo.

### Production Build & Single-Service Run
```bash
npm run build
npm start
```
Serves both `/api/*` and the compiled web app on `http://localhost:8787` (or `PORT`). See [DEPLOY.md](DEPLOY.md) for Render and Docker deployment instructions.

## Tests

```bash
npm test
```

## Tech Stack

- **Frontend:** React, TypeScript, Vite (`web/`)
- **Backend:** Node 20, Express, TypeScript, Multer, Helmet, CORS, Express Rate Limit (`server/`)
- **Validation:** Zod
- **AI Extraction & Drafting:** Google Gen AI SDK (`@google/genai`) with `gemini-3.5-flash-lite`
- **Tests:** Vitest, Supertest

## Project Structure

```text
khatabot/
├── data/
│   ├── history.json           # 7 synthetic weekly bills (25 kirana items)
│   └── sample-bills/          # 3 synthetic demo bills (bill1, bill2, bill3)
├── docs/
│   └── screenshots/           # 360px demo screenshots
├── server/
│   ├── src/
│   │   ├── ai/                # Gemini SDK client, extraction, drafting, demo mode
│   │   ├── logic/             # Name normalization, comparison flags, reorder builder
│   │   ├── app.ts             # Express API, rate limits, static web serving
│   │   └── types.ts           # Shared Item, Bill, Flag, ReorderItem types
│   └── tests/                 # Vitest and Supertest suites
├── web/
│   └── src/                   # Mobile-first WhatsApp-style chat UI
├── DEPLOY.md
├── Dockerfile
└── render.yaml
```

## Synthetic Data & Privacy Note

- **All bundled data is synthetic:** Uses fictional supplier `Sharma Wholesale` and placeholder phone `+91 00000 00000`. No real shopkeeper names, supplier records, phone numbers, or addresses are included.
- **Privacy in live mode:** Uploaded bill images are sent to Google's Gemini API for reading and drafting. Images are processed in memory only and are never saved to disk or logged by KhataBot.

## Limits & Next Steps

### Limits
- **Drafts only:** KhataBot prepares a reorder message for review and approval; it does not send WhatsApp messages, SMS, or place real orders.
- **Free-tier quota & caps:** Live extraction enforces per-IP rate limits (`LIVE_RATE_LIMIT_PER_MIN`, default `6/min`) and a global daily cap (`LIVE_DAILY_CAP`, default `100/day`).
- **Image clarity:** Reads clear printed bills best; blurry, dark, or cropped photos may require manual edits in the item table.

### Next Steps
- Real WhatsApp Business API integration with explicit shopkeeper send confirmation
- **Roadmap — more `CatalogSource` plugins:** Plug in opt-in wholesaler portals, B2B wholesale apps, and official partner APIs behind `CatalogGateway`'s read-only allowlist and call caps (no real integrations are connected yet)
- Hindi/Hinglish voice note input for hands-free stock adjustments
- Multi-supplier history and price comparison across distributors
- Stock count estimates informed by daily POS sales

## License

[MIT](LICENSE) — Built by Gibson Raphael.
