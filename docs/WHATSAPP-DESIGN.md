# KhataBot WhatsApp-Native Message Design

> **Honest Status:** KhataBot renders a **simulated WhatsApp-style chat UI** in the browser. It is **not connected to WhatsApp** (no Meta Business account, no phone number ID, no webhook, no live message sending). Every bot reply uses a typed `BotMessage` payload in `server/src/messages.ts` that maps 1:1 to an official WhatsApp Cloud API `messages` payload so a real transport adapter can be swapped in later.

---

## 1. Verified WhatsApp Cloud API Limits (`developers.facebook.com`)

All numeric limits below were checked against official Meta for Developers WhatsApp Cloud API documentation pages. Anything that requires a live Meta app/account to observe is marked **`not verified`**.

| Message / Feature | Verified Limit | Official Meta Doc Page Name & URL | Verified? |
| :--- | :--- | :--- | :--- |
| **Text message body (`text.body`)** | Max **4,096 characters** | **Text Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/text-messages` | Verified (docs) |
| **Image message caption (`image.caption`)** | Max **1,024 characters** | **Image Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/image-messages` | Verified (docs) |
| **Image file size & format** | Max **5 MB**; **JPEG** (`image/jpeg`) and **PNG** (`image/png`), 8-bit RGB/RGBA (`image/webp` is restricted to sticker messages at 100 KB static / 500 KB animated) | **Media** — `developers.facebook.com/docs/whatsapp/cloud-api/reference/media` | Verified (docs); WebP bill upload transcoding for live WA delivery `not verified` |
| **Interactive reply buttons count** | Max **3 buttons** per message | **Interactive Reply Buttons Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages` | Verified (docs) |
| **Interactive reply button title (`reply.title`)** | Max **20 characters** (unique per message) | **Interactive Reply Buttons Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages` | Verified (docs) |
| **Interactive reply button ID (`reply.id`)** | Max **256 characters** | **Interactive Reply Buttons Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages` | Verified (docs) |
| **Interactive reply button body (`body.text`)** | Max **1,024 characters** | **Interactive Reply Buttons Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages` | Verified (docs) |
| **Interactive header / footer text** | Header max **60 characters** (text headers); Footer max **60 characters** | **Interactive Reply Buttons Messages** & **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages` | Verified (docs) |
| **Interactive list trigger button (`action.button`)** | Max **20 characters** | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list rows & sections** | Max **10 rows total** across all sections; max **10 sections** | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list section title (`section.title`)** | Max **24 characters** (required when `> 1` section) | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list row title (`row.title`)** | Max **24 characters** | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list row description (`row.description`)** | Max **72 characters** (optional) | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list row ID (`row.id`)** | Max **200 characters** | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **Interactive list body (`body.text`)** | Max **4,096 characters** (KhataBot keeps list bodies short to avoid mobile clutter) | **Interactive List Messages** — `developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-list-messages` | Verified (docs) |
| **24-hour customer service window** | Free-form text, image, and interactive messages are allowed only while the **24-hour** customer-initiated window is open (resets on each incoming user message/call); outside 24 hours, an approved template message is required | **Customer Service Window** / **Pricing** — `developers.facebook.com/docs/whatsapp/cloud-api` (`pricing`, `send-messages`) | Verified (docs); live Meta Business billing & webhook delivery `not verified` |

---

## 2. Truncation & Enforcement Rules (`server/src/messages.ts`)

Every `BotMessage` constructor and serializer enforces the Cloud API caps programmatically so no payload can overflow:

1. **String truncation rule (`truncateWaText(text, max)`):**
   - Collapses control whitespace cleanly where needed and trims outer whitespace.
   - If `text.length <= max`, returns it unchanged.
   - If `max <= 3`, returns `text.slice(0, max)`.
   - Otherwise returns `text.slice(0, max - 3) + "..."`, guaranteeing `result.length <= max`.
2. **Reply buttons (`type: "interactive"`, `interactive.type: "button"`):**
   - Slices `buttons` to at most `3`.
   - Enforces `body.text <= 1024`, optional `header.text <= 60`, optional `footer.text <= 60`, `reply.id <= 256`, and `reply.title <= 20`.
   - Ensures button titles within one message remain unique after truncation.
3. **Interactive lists (`type: "interactive"`, `interactive.type: "list"`):**
   - Truncates `action.button` to `<= 20`, `body.text <= 4096`, optional `header.text <= 60`, optional `footer.text <= 60`.
   - Caps sections at `10` (`title <= 24`) and caps total rows across all sections at `10` (`id <= 200`, `title <= 24`, optional `description <= 72`).
   - When a long bill has more than `10` items (e.g., 20 items), items are split into pages of at most `10` rows per interactive list message (`Show all items` / `More items (11-20)`) or viewed sequentially via bottom sheets in the UI without ever emitting >10 rows in a single list payload.
4. **Long-bill rule in KhataBot:**
   - First message: short summary text (`N items need attention, M look normal` for 10+ items).
   - Second message: at most `5` flagged lines (price hikes, missing usual items, low stock, unreadable rows); if more than 5 exist, appends `"+N more"` instead of a wall of text.
   - Action message: quick-reply buttons (`Show all`, `Draft reorder`) plus interactive list message(s) for the rest.
5. **Cheaper options rule in KhataBot:**
   - Replaced the horizontal carousel with **one `image` message per cheaper option** (product image, fixed aspect inside the bubble, caption below with item name, supplier, price, per-unit saving, and `Test catalog, synthetic data`).
   - Followed by an interactive reply-button message (`Use option 1`, `Use option 2`, `Skip`) for 1–2 options, or an interactive list message (`Choose option` -> `Use option 1..3` / `Skip`) when 3 options exist.

---

## 3. Transport Swap Path (Future Production)

When moving from the simulated browser UI to real WhatsApp Cloud API delivery:
- Strip any client-only `meta` metadata from each `BotMessage` and send the remaining object directly inside `POST https://graph.facebook.com/<VERSION>/<PHONE_NUMBER_ID>/messages` with `"messaging_product": "whatsapp"`, `"recipient_type": "individual"`, `"to": "<WA_ID>"`.
- Upload static/local catalog PNG/JPEG images via `POST /<PHONE_NUMBER_ID>/media` (<= 5 MB) to obtain a `MEDIA_ID`, or host public HTTPS JPEG/PNG URLs.
- Track the incoming webhook timestamp per customer so non-template `BotMessage` arrays are sent only inside the open **24-hour customer service window**.
