# KhataBot Screen-Recording Script (2.5–3 min)

## Pre-Recording Checklist
- [ ] Run `npm run dev` in demo mode (`DEMO_MODE=1`) and open `http://localhost:5173`.
- [ ] Resize the browser window (or DevTools mobile view) to **360–400 px** phone width.
- [ ] Hide `.env` and close any terminal tab, browser tab, or editor pane that could show an API key.
- [ ] Turn on Do Not Disturb / clear desktop notifications.
- [ ] Do a 5-second mic test to check volume and room noise.
- [ ] Keep `README.md` and a clean terminal tab ready to switch to at `2:15`.
- [ ] *(Optional bonus)* If you have 15 seconds left at the end, tap **New bill -> Try sample bill 3** to show the clean "all good" case with zero flags.

---

## Script & Timestamps

### 0:00–0:15 — Problem
*(Screen: KhataBot chat open at phone width showing the green header and greeting bubble.)*

> "Small kirana shopkeepers reorder stock from memory and quick phone calls, so supplier bills go unchecked and gradual price hikes get missed."

---

### 0:15–0:45 — Upload / Sample Bill 1 & Extraction
*(Screen: Tap **Try sample bill 1** — or upload a clear test bill photo. Show the user bubble, typing indicator, and the editable items table.)*

> "Here is KhataBot, a simulated WhatsApp-style chat, not connected to WhatsApp, for kirana shopkeepers. I will tap **Sample bill 1** from Sharma Wholesale. It reads the bill items into an editable table where any quantity or rate can be corrected. Let me tap **Check prices & stock**."

---

### 0:45–1:30 — Flags & Synthetic Test Catalog Options
*(Screen: Scroll through the summary bubble, flagged items, Mustard Oil image option cards labeled `Test catalog, synthetic data`, and quick-reply buttons `Use option 1` / `Draft reorder`.)*

> "All comparison logic runs in plain code against seven weeks of synthetic bills, not inside the LLM. KhataBot flags **Mustard Oil** up 13.5 percent and **Sugar** missing from this bill, then shows cheaper alternatives from a synthetic test catalog as WhatsApp-style image bubbles. Let me tap **Use option 1** to switch Mustard Oil to a cheaper test supplier, then tap **Draft reorder**."

---

### 1:30–2:15 — Hinglish Reorder Draft, Edit & Approve
*(Screen: Scroll to **WhatsApp Reorder Draft**. Tap **Edit**, change `26 kg` to `30 kg`, tap **Done editing**, then tap **Approve**.)*

> "KhataBot drafts a polite Hinglish reorder message—listing only the needed items and quantities with our chosen cheaper test-catalog option. Let me tap **Edit**, bump Sugar from 26 kg to 30 kg, tap **Done editing**, and hit **Approve**. The centered confirmation says: *Marked as approved — demo only, nothing was sent*. The shopkeeper stays in control."

*(Bonus 10s if time allows: tap **New bill**, tap **Try sample bill 3**, tap **Check prices & stock**, and point to the green **All clear** card.)*

---

### 2:15–2:40 — Tests & Setup
*(Screen: Switch to terminal showing `npm test` passing 50 tests across 7 files, then briefly show `README.md`.)*

> "Under the hood, the backend uses TypeScript, Express, Zod, and Vitest. Running `npm test` verifies 50 tests across 7 suites covering comparison rules, catalog unit guards, WhatsApp `BotMessage` limits, mocked Gemini responses, rate limits, and API routes. Anyone can clone the repo, run `npm install` and `npm run dev`, and test everything offline in demo mode."

---

### 2:40–3:00 — Limits & Next Step
*(Screen: Return to the KhataBot chat footer.)*

> "To be clear on limits: this is a simulated WhatsApp-style chat, not connected to WhatsApp, cheaper options come from a synthetic test catalog, and nothing is sent automatically. Live photo reading relies on Gemini's free-tier quota with clear bill photos. Thanks for watching."
