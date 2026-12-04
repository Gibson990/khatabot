# KhataBot

A kirana bill-to-reorder assistant that reads supplier bills, flags price hikes and missing staples against past orders, and drafts a Hinglish WhatsApp reorder message for shopkeeper approval.

## Problem

Small kirana shops often reorder stock from memory and quick phone calls. Paper supplier bills pile up unchecked, gradual wholesale price hikes go unnoticed, and common staples are forgotten until shelves run dry.

## Demo Links

- Video walkthrough: `VIDEO_URL` *(to be added)*
- Live app: `LIVE_URL` *(to be added)*

## How It Works

```text
[1. Bill photo or sample] --> [2. Plain-code history check] --> [3. Edit & approve draft]
   (Gemini or demo JSON)       (price_hike / missing / low)     (Hinglish WhatsApp text)
```

1. **Read the bill:** Upload a supplier bill photo (`JPEG`, `PNG`, or `WebP`, up to 5 MB) or pick one of 3 sample bills. In live mode, Gemini (`gemini-3.5-flash-lite` by default) extracts supplier, date, and items; in demo mode, synthetic JSON is returned. You can edit any quantity or rate in the chat table.
2. **Check against history:** Deterministic TypeScript logic (no LLM) compares the bill against 7 weeks of synthetic history for price hikes (`>=5%` above the last 3 bills' average), missing usual items (`>=3` of the last 4 bills), and low-stock quantities (`<80%` of recent average).
3. **Draft and approve:** Generates a short Hinglish WhatsApp reorder message listing missing or low-stock items and quantities (without inventing prices). The shopkeeper edits and taps **Approve** (demo only — nothing is actually sent).

## Run Locally

### Prerequisites
- Node.js 20+ and npm

### 1. Install and configure
```bash
npm install
```

Copy `.env.example` to `.env` if you want to customize settings (optional for demo mode):
- **Windows PowerShell:** `Copy-Item .env.example .env`
- **macOS / Linux:** `cp .env.example .env`

### 2. Run in Demo Mode (no API key required)
By default (`DEMO_MODE=1` or when `GEMINI_API_KEY` is empty), KhataBot runs without calling any external API:
```bash
npm run dev
```
Open `http://localhost:5173` in your browser (Vite proxies `/api/*` to the Express server on port `8787`).

### 3. Run in Live Mode (with your own Gemini API key)
1. Edit your local `.env` (never commit `.env`):
   - Set `GEMINI_API_KEY=<your-google-ai-studio-key>`
   - Set `DEMO_MODE=0`
   - Keep `GEMINI_MODEL=gemini-3.5-flash-lite` (or another Flash-Lite model ID available to your key)
2. Start the app:
```bash
npm run dev
```
3. Open `http://localhost:5173` and upload one clear bill photo.

### Single-process production preview
```bash
npm run build
npm start
```
Open `http://localhost:8787`. See [DEPLOY.md](DEPLOY.md) for Render and Docker deployment steps.

## Tests

```bash
npm test
```
Runs Vitest across data schema validation, comparison/reorder logic, mocked Gemini AI extraction/drafting, and Express API (`supertest`) routes.

## Project Structure

```text
khatabot/
├── data/
│   ├── history.json           # 7 synthetic weekly bills (25 kirana items)
│   └── sample-bills/          # 3 synthetic demo bills (bill1, bill2, bill3)
├── server/
│   ├── src/
│   │   ├── ai/                # Gemini SDK extraction/drafting + demo mode
│   │   ├── logic/             # Name normalization, history comparison, reorder
│   │   ├── app.ts             # Express API, rate limits, static web serving
│   │   └── types.ts           # Shared Item, Bill, Flag, ReorderItem types
│   └── tests/                 # Vitest + supertest suites
├── web/
│   └── src/                   # Mobile-first WhatsApp-style React chat UI
├── DEPLOY.md
├── Dockerfile
└── render.yaml
```

## Sample Data Note

All bundled data in `/data` is **100% synthetic** for demonstration:
- Fictional supplier: `Sharma Wholesale`
- Fictional phone placeholder: `+91 00000 00000`
- No real shopkeeper names, supplier records, phone numbers, or addresses are included.

## Privacy Note

- **In live mode**, uploaded bill images are sent directly to Google's Gemini API for reading and drafting.
- **No storage or image logging:** Uploaded images are processed in memory (`multer.memoryStorage()`) and are never written to disk or logged by KhataBot.

## Limits

- **Drafts only:** KhataBot prepares a reorder message for review and approval; it does **not** send WhatsApp messages, SMS, or place real orders.
- **Free-tier quota & caps:** Live extraction enforces per-IP rate limits (`LIVE_RATE_LIMIT_PER_MIN`, default `6/min`) and a global daily cap (`LIVE_DAILY_CAP`, default `100/day`) to protect Google AI Studio free-tier limits.
- **Image clarity:** Reads clear, well-lit printed or neat handwritten bills best; blurry or cropped photos may require fixing quantities/rates in the editable table.

## Next Steps

- Real WhatsApp Business API integration with explicit shopkeeper send confirmation
- Hindi/Hinglish voice note input for hands-free stock adjustments
- Multi-supplier history and price comparison across distributors
- Stock count estimates informed by daily POS sales

## Credits

Built by **Gibson Raphael** for the Homingo Edition 01 hackathon (LLM Apps track).

## License

[MIT](LICENSE)
