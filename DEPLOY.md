# Deploying KhataBot

KhataBot builds into a single Node 20 Express server that serves both the `/api/*` endpoints and the compiled `/web/dist` React app on one port (`PORT`).

> **No payment card required:** Deploy on a free tier that requires no credit card. **Stop immediately if any hosting provider asks for a payment card.**

---

## Option 1: Render Free Web Service (Recommended)

`render.yaml` is included at the repository root.

1. Push your repository to GitHub (keep it private until you are ready to submit).
2. Sign in to Render and choose **New + -> Blueprint** (or **New Web Service**), then select your `khatabot` repository.
3. Confirm Render selects the **Free** plan (`plan: free`):
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
4. Keep `DEMO_MODE=1` if you want a zero-key public demo (the app starts safely even without `GEMINI_API_KEY`).
5. **If enabling live Gemini extraction:** open **Environment** in the Render service dashboard, add `GEMINI_API_KEY` there (never commit it to git), and change `DEMO_MODE` from `1` to `0`.
6. Deploy and wait for the build to go live.

### Cold start note (free tier)
Free-tier web services sleep after ~15 minutes of inactivity. The first request after sleep can take **about 50–60 seconds** to wake up; subsequent requests respond normally.

---

## Environment Variables

| Name | Purpose | Default | Secret |
| --- | --- | --- | --- |
| `PORT` | HTTP port for the combined server + static UI | `8787` (host overrides automatically) | No |
| `DEMO_MODE` | `1` uses synthetic sample bills; `0` enables Gemini when a key is set | `1` (unless explicitly `0`) | No |
| `GEMINI_API_KEY` | Google AI Studio API key for live bill reading & drafting | *(empty)* | **Yes** |
| `GEMINI_MODEL` | Gemini model ID for live mode | `gemini-3.5-flash-lite` | No |
| `RATE_LIMIT_PER_MIN` | General/demo API rate limit per IP per minute | `60` | No |
| `LIVE_RATE_LIMIT_PER_MIN` | Stricter per-IP limit for live `POST /api/extract` | `6` | No |
| `LIVE_DAILY_CAP` | Global daily cap on live extractions (protects free-tier 500 RPD quota) | `100` | No |
| `WEB_ORIGIN` | Optional comma-separated extra CORS origins if hosting UI separately | `http://localhost:5173` | No |

---

## Verifying After Deploy

1. Open `https://<your-service-url>/api/health` in your browser or curl it:
   - Expect `{"ok":true,"demoMode":true}` (or `"demoMode":false` in live mode).
2. Open `https://<your-service-url>/` at mobile width (e.g. `360px`) and tap **Try sample bill 1**.
3. Confirm items load in the editable table, tap **Check prices & stock**, verify the Mustard Oil price hike and missing Sugar flags appear, and tap **Approve**.

---

## Rotating `GEMINI_API_KEY`

1. Generate a new key in Google AI Studio.
2. Update `GEMINI_API_KEY` in the hosting dashboard's **Environment** settings and trigger a restart/redeploy.
3. Verify `/api/health` and one test bill still work.
4. Revoke/delete the old key in Google AI Studio.

---

## Alternative Hosts (Docker or Split Hosting)

- **Any free container host (Docker):** Use the included multi-stage `Dockerfile` (Node 20, non-root `node` user, builds `/server` + `/web` and runs `node server/dist/index.js` on `PORT`).
- **Vercel / static + API split:** You can deploy `/web` (`npm run build --workspace=web`, output `web/dist`) on a static host and point `/api/*` rewrites (or `WEB_ORIGIN` on the backend) to your Node backend, though a single Render Web Service is simpler and requires no split setup.
