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

> "Here is KhataBot, a WhatsApp-style assistant for kirana owners. I will tap **Sample bill 1** from Sharma Wholesale. It reads the bill items into an editable table. Before checking anything, the shopkeeper can fix any quantity or rate right here. Let me tap **Check prices & stock**."

---

### 0:45–1:30 — Flags (Price Hike & Missing Sugar)
*(Screen: Point mouse cursor slowly over the **Price hike** red card and the **Missing usual** yellow card.)*

> "All comparison logic runs in plain code against the last seven weeks of synthetic bills, not inside the LLM. Right away KhataBot catches two things. First, **Mustard Oil** jumped to 163 rupees a litre, up 13.5 percent over the recent average. Second, **Sugar** was in three of the last four orders—around 26 kilos, roughly 1,100 rupees—and it is missing from this bill. Catching that before the supplier leaves saves a wasted trip or an empty shelf."

---

### 1:30–2:15 — Hinglish Reorder Draft, Edit & Approve
*(Screen: Scroll to **WhatsApp Reorder Draft**. Tap **Edit**, change `26 kg` to `30 kg`, tap **Done editing**, then tap **Approve**.)*

> "Next, KhataBot drafts a short, polite Hinglish reorder message for WhatsApp—listing only the needed items and quantities, with no invented prices. Let me tap **Edit**, bump Sugar from 26 kg to 30 kg, tap **Done editing**, and hit **Approve**. You can see the confirmation: *Marked as approved — demo, nothing was sent*. The shopkeeper stays in control."

*(Bonus 10s if time allows: tap **New bill**, tap **Try sample bill 3**, tap **Check prices & stock**, and point to the green **All clear** card.)*

---

### 2:15–2:40 — Tests & Setup
*(Screen: Switch to terminal showing `npm test` passing 27 tests, then briefly show `README.md`.)*

> "Under the hood, the backend uses TypeScript, Express, Zod, and Vitest. Running `npm test` verifies the normalization, comparison rules, mocked Gemini responses, rate limits, and API routes. Anyone can clone the repo, run `npm install` and `npm run dev`, and test everything in demo mode with zero API key."

---

### 2:40–3:00 — Limits & Next Step
*(Screen: Return to the KhataBot chat footer.)*

> "To be clear on limits: KhataBot drafts messages and does not place real orders yet, and live photo reading relies on Gemini's free-tier quota with clear bill photos. Next steps are adding WhatsApp Business API sending with confirmation, Hindi voice notes, and multi-supplier tracking. Thanks for watching."
