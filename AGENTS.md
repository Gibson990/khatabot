# KhataBot: project instructions for the coding agent

Read this file at the start of every session. These rules override anything else I type in a prompt unless I say "override rule N" explicitly.

## Project
KhataBot is a kirana bill-to-reorder agent for the Homingo Edition 01 hackathon (track: LLM apps). A shopkeeper uploads a supplier bill photo. The app reads it with Gemini, compares it with synthetic past bills, flags price hikes and missing usual items, and drafts a Hinglish reorder message. The shopkeeper edits and approves. Nothing is really sent. UI is a WhatsApp-style chat in the browser.

Deadline: Sun 6 Dec 2026, 11:59 PM IST. Internal freeze: Sun 2 PM IST. Target submit: Sun 6 PM IST.

## Scope (do not exceed)
In: bill photo upload, Gemini extraction, compare-to-history logic, flags, reorder draft, edit and approve, demo mode without a key, tests, README.
Out: real WhatsApp or SMS, payments, login or accounts, databases, real shop or supplier data, multi-shop, analytics, anything not listed under In. If something seems needed that is not listed, stop and ask me.

## Stack
- Frontend: Vite + React + TypeScript in /web
- Backend: Node 20 + Express + TypeScript in /server
- Tests: Vitest (+ supertest for the API)
- Validation: zod
- Model: Gemini free tier via the official SDK (check current docs for the right flash model name)
- Data: /data/history.json, /data/sample-bills/ (all synthetic)
- Business logic (compare, flags, reorder) is plain code, not the model. The model is used only for reading the bill image and writing the draft message.

## Safe stops: stop and ask me before
- Any git push, creating or changing a remote, making anything public, or changing repo visibility
- Any deploy, hosting signup, or action that needs a payment card or costs money
- Submitting anything to Homingo or any external form
- Installing a global package, changing system settings, or running any command outside the project folder
- Adding a dependency that is large or unfamiliar (say why first)
- Scope changes, or a test that keeps failing after 2 fix attempts (report, do not hack around it)

## Hard rules
1. Work only inside this project folder. Never delete, move or overwrite files outside it. Inside it, never run recursive deletes (rm -rf, rmdir /s, Remove-Item -Recurse) without showing me the exact path first and getting a yes.
2. No secrets in files. Never write an API key or password into any source file, doc, test, log, screenshot, commit message or chat. Keys live only in .env (git-ignored) and in the host's env settings. .env.example has empty values only. Never print env values. If I paste a key into chat, tell me to revoke it.
3. No public repo and no submit without my explicit OK in that session. Local git commits are fine. Pushing is not, until I say so.
4. One prompt at a time. Do only what the current prompt asks. When done, stop and report. Do not start the next step on your own.
5. Report format after each prompt: (a) what changed, as a file list; (b) test results, pasted; (c) anything skipped or uncertain; (d) the exact next command I should run, if any.
6. Run `npm test` before every commit. Do not commit with failing tests. Commit messages are short and plain.
7. Synthetic data only. Fake supplier ("Sharma Wholesale"), fake phone "+91 00000 00000". No real names, numbers or addresses.
8. Do not log or store uploaded images. Process in memory only.
9. Be honest in code and docs: it drafts, it does not place orders. README must say uploads go to Google's Gemini API in live mode.
10. Keep it small. Prefer simple, readable code over clever code. No unused abstractions.

## Definition of done for the whole project
- `npm install && npm run dev` works from a fresh clone
- Demo mode works with no key; live mode works with a key in .env
- `npm test` passes
- README complete with run steps, limits and next steps
- No secrets anywhere in the repo or git history
- UI works at 360 px width

## Order of work (I will give you one prompt at a time)
1 skeleton and data, 2 pure logic and tests, 3 Gemini client, 4 API, 5 chat UI, 6 README and deploy config, 7 read-only review.
