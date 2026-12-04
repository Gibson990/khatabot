# KhataBot Live Gemini Test Checklist (Manual)

Follow this checklist when testing live bill reading with your own Google AI Studio key.

> **Security reminder:** Keep your API key **only** in your local `.env` file (git-ignored). **Never** paste it into chat, **never** commit `.env`, and **never** screenshot or screen-share `.env`.

---

## 1. Configure `.env` locally
1. In the project root (`khatabot/`), create `.env` from `.env.example` if you do not have one yet:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Open `.env` in your editor and set:
   - `GEMINI_API_KEY=` *(paste your Google AI Studio key here)*
   - `DEMO_MODE=0`
   - `GEMINI_MODEL=gemini-3.5-flash-lite` *(or another Flash-Lite model ID active on your AI Studio account)*
   - Keep `PORT=8787`, `RATE_LIMIT_PER_MIN=60`, `LIVE_RATE_LIMIT_PER_MIN=6`, `LIVE_DAILY_CAP=100`
3. Save `.env` and **close the `.env` tab** so it is never caught in a screenshot.

## 2. Start the app in live mode
```powershell
npm run dev
```
1. Open `http://localhost:5173`.
2. Check the green header subtitle: it should say **`Sharma Wholesale • Live Gemini mode`** (not `Demo mode`).
   - You can also verify `http://localhost:8787/api/health` returns `{"ok":true,"demoMode":false}`.

## 3. Upload one clear bill photo
1. Prepare one clear, well-lit bill photo (`JPEG`, `PNG`, or `WebP`, under `5 MB`) — avoid blurry, dark, or heavily cropped images.
2. Tap **Upload bill photo** and select the image.

### What a good result looks like
- The photo preview appears in a green user bubble, followed briefly by `"Reading bill..."`.
- The extracted items table opens with supplier name, date (`YYYY-MM-DD`), and item rows (`name`, `qty`, `unit`, `unit_price`).
- Small OCR mistakes (like `"Aata"` instead of `"Atta"`) are fine; check that quantities and rates are editable, fix any number if needed, and tap **Check prices & stock**.
- Flag cards and a short Hinglish WhatsApp draft appear, and **Edit** / **Approve** work cleanly.

### What to do on a bad read
- If Gemini returns malformed JSON twice, the app shows an error bubble with a **Retry** button.
- For better results: retake the photo in bright, even light with the bill flat and all columns visible, or tap **Try sample bill 1 / 2 / 3** to continue demonstrating with synthetic data.

### What a `429` rate limit looks like
- **Gemini free-tier / per-minute limit:** Error bubble displays:
  > `"Live reading is busy, try the demo bill"`
- **Local daily cap (`LIVE_DAILY_CAP` reached):** Error bubble displays:
  > `"Live reading is busy today, try a sample bill"`
- Wait ~60 seconds before retrying, or tap one of the sample bill buttons.

## 4. Check AI Studio usage afterward
1. Open Google AI Studio and go to your **API Keys / Rate Limits & Usage** page.
2. Confirm your request count increased only by the test call(s) (typically `2` requests per live bill: `1` for extraction + `1` for drafting if items needed reordering) and stayed well within your free-tier limits (`15 RPM` / `500 RPD`).

## 5. Switch back to demo mode before recording or committing
1. Open `.env` and set `DEMO_MODE=1` (or leave `DEMO_MODE=1` and clear `GEMINI_API_KEY` if you no longer need live tests).
2. Restart `npm run dev` (`Ctrl+C`, then `npm run dev`).
3. Confirm the header subtitle shows **`Sharma Wholesale • Demo mode`** and `http://localhost:8787/api/health` returns `{"ok":true,"demoMode":true}`.
4. Run `git status` to verify `.env` is ignored and never staged.
