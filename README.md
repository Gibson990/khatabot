# KhataBot

A kirana bill-to-reorder assistant that reads supplier bills, flags price hikes and missing staples against past orders, and drafts a Hinglish reorder message for shopkeeper approval inside a **simulated WhatsApp-style chat, not connected to WhatsApp**.

## Problem

Small kirana shops often reorder stock from memory and quick phone calls. Paper supplier bills pile up unchecked, gradual wholesale price hikes go unnoticed, and common staples are forgotten until shelves run dry.

## Demo Video and Pitch Deck

- **Demo video (YouTube):** https://youtu.be/_oMLZZGSqGg
  The video shows live Gemini mode with real bill photos. It trims the Gemini wait time; all results shown are real.
- **Pitch deck (7 slides, PDF):** https://drive.google.com/file/d/197OTQkjjy989gS5sEVd6s_FZG9olvStG/view?usp=sharing

## AI Tools Used

- **Coding assistant:** Built with Antigravity (Gemini), guided by the [AGENTS.md](AGENTS.md) rule file in this repo.
- **Runtime AI:** Google Gemini API (`gemini-3.5-flash-lite`) via `@google/genai`, used for bill reading and Hinglish draft messages.
- **Not AI:** Matching, price-hike and missing-item flags, and reorder quantities are plain TypeScript, not the model.

## How It Works

```text
[1. Bill photo or sample] --> [2. Plain-code history check] --> [3. Edit & approve draft]
   (Gemini or demo JSON)       (price_hike / missing / low)     (Hinglish WhatsApp text)
```

1. **Read the bill:** Upload a supplier bill photo (`JPEG`, `PNG`, or `WebP`, up to 5 MB) or tap one of 3 sample bills. In live mode, Gemini (`gemini-3.5-flash-lite` by default) extracts supplier, date, and line items; in demo mode, synthetic JSON is returned. Any quantity or rate can be fixed in the editable table before checking.
2. **Compare against history:** Deterministic TypeScript logic (no LLM) checks the bill against 7 weeks of synthetic history for price hikes (`>=5%` above the last 3 bills' average), missing usual items (`>=3` of the last 4 bills), and low-stock quantities (`<80%` of recent average).
3. **Cheaper options & draft:** For price-hiked items, KhataBot checks a read-only `CatalogSource` (a **synthetic test catalog** file labeled `Test catalog, synthetic data`) and replies with WhatsApp-ready `BotMessage` image cards and quick-reply buttons (`Use option 1 / 2 / Skip`) before drafting a Hinglish reorder message (drafts only — nothing is sent).

## Cheaper Options

- When a price hike is flagged, KhataBot searches the local **synthetic test catalog** (`server/src/data/catalog.json`, labeled **Test catalog, synthetic data** — no real wholesaler integrations) and sends one WhatsApp-style image message per cheaper option (fixed aspect inside the bubble, caption below with supplier, rate, and savings) followed by interactive `Use option 1 / 2 / Skip` buttons or a list picker.
- Matching reports explicit confidence (`exact`, `fuzzy`, `category`) and never invents a match. Unmatched items show `"No match found, you can search it yourself or add the supplier"` and repeated misses surface `"Often not found: <item>"` via a local git-ignored `unmatched.json` log.
- See [docs/SCALING.md](docs/SCALING.md) for how `CatalogSource` plugins, matching, and safety gates work.

## Built WhatsApp-ready

- **Simulated UI only:** KhataBot is a **simulated WhatsApp-style chat, not connected to WhatsApp**. Nothing is actually sent.
- **1:1 `BotMessage` payloads ([server/src/messages.ts](server/src/messages.ts)):** Server replies return typed `text`, `image` (with caption), `interactive` reply buttons, and `interactive` list objects structured to match the WhatsApp Cloud API so a real transport adapter only swaps delivery.
- **Verified limits enforced ([docs/WHATSAPP-DESIGN.md](docs/WHATSAPP-DESIGN.md)):** Caps text bodies (`4,096` chars), image captions (`1,024` chars, JPEG/PNG `<= 5 MB`), reply buttons (`<= 3` buttons, `20`-char titles, `1,024`-char body), list messages (`<= 10` rows across sections, `20`-char trigger button, `24`-char row/section titles, `72`-char descriptions), and notes the **24-hour** customer service window rule. Long bills summarize first, show at most `5` flagged lines + `"+N more"`, and chunk remaining rows into `<= 10`-row bottom-sheet lists.
- **What is not built:** No Meta Business account, no webhook endpoint, no WhatsApp phone number registration, and no live message sending.

## Screenshots (WhatsApp-native UI & 360px demo mode)

| 1. 320px Mobile Media & Quick Replies | 2. 360px Long Bill & Zero Footer Overlap | 3. 900px Desktop Phone Frame |
| :---: | :---: | :---: |
| <img src="docs/screenshots/09-whatsapp-320px.png" width="180" alt="320px WhatsApp-style image option bubble and quick reply buttons" /> | <img src="docs/screenshots/10-whatsapp-360px.png" width="180" alt="360px long bill Show all items list trigger above sticky footer" /> | <img src="docs/screenshots/11-whatsapp-desktop-900px.png" width="220" alt="900px desktop phone frame with approved Hinglish reorder draft" /> |

| 4. Extracted Editable Table | 5. Price Hike & Missing Flags | 6. Clean Bill ("All clear") | 7. Four Sample Scenarios |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/01-bill1-table.png" width="160" alt="Bill 1 extracted editable table" /> | <img src="docs/screenshots/02-bill1-flags.png" width="160" alt="Bill 1 price hike and missing sugar flags" /> | <img src="docs/screenshots/04-bill3-all-clear.png" width="160" alt="Bill 3 all clear with zero flags" /> | <img src="docs/screenshots/07-sample-buttons.png" width="160" alt="Four sample buttons at 360px" /> |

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

Runs **50 tests across 7 Vitest suites** (business logic, data validation, catalog matching & unit guards, WhatsApp `BotMessage` payload limits, mocked AI extraction/drafting, API routes, and UI helper checks).

### Live test (4 Dec 2026)

Live mode was tested on 4 Dec 2026 with real Gemini reads: 3 sample bill images were read item for item, a blurry photo marked its unreadable rows instead of guessing, and a non-bill photo was rejected. Details are in the demo video and the deck.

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
│   └── sample-bills/          # Synthetic demo bills (bill1, bill2, bill3, blurry-bill)
├── docs/
│   ├── SCALING.md             # CatalogSource plugin & matching scaling notes
│   ├── WHATSAPP-DESIGN.md     # Verified WhatsApp Cloud API limits & payload map
│   └── screenshots/           # 320px, 360px, and 900px demo screenshots
├── server/
│   ├── src/
│   │   ├── ai/                # Gemini SDK client, extraction, drafting, demo mode
│   │   ├── catalog/           # CatalogSource, unit guards, unmatched tracker
│   │   ├── logic/             # Name normalization, comparison flags, reorder builder
│   │   ├── app.ts             # Express API, rate limits, static web serving
│   │   ├── messages.ts        # WhatsApp-native BotMessage union & limit truncation
│   │   └── types.ts           # Shared Item, Bill, Flag, ReorderItem types
│   └── tests/                 # 7 Vitest + Supertest suites (50 tests)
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