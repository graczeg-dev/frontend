# Going Live — the simple version

Good news: **one OpenRouter key now powers everything** — chat, planning, QA,
images, and video (Veo). No Replicate, no ElevenLabs, no extra accounts. One key,
one bill.

You'll do four things. Each has a "✅ you'll know it worked when…" check. Don't move
on until you see the check. If one fails, that's the spot to fix — much easier than
discovering it later.

Budget ~40 minutes and ~$10 of OpenRouter credit (video costs real money per clip,
so start small).

---

## Part A — Get your key & cap your spending (5 min)

1. Sign up at **openrouter.ai**.
2. Avatar → **Credits** → add **$10**.
3. Avatar → **Keys** → **Create Key** → copy the `sk-or-v1-…` string somewhere safe.
4. Make sure **auto-reload / auto-top-up is OFF**. Your $10 is now a hard ceiling —
   nothing can overspend it.

✅ You have the `sk-or-v1-…` key saved and a $10 balance showing.

---

## Part B — Put the code on GitHub (10 min)

1. Unzip the project on your computer. You should see `server`, `web`, `README.md`.
2. At **github.com**, make a new **Public** repository called `ai-execution-engine`.
   Don't tick any "add a file" boxes.
3. On the new repo page, click **"uploading an existing file"**.
4. Drag in **everything inside** the unzipped folder (the `server` and `web` folders
   should sit at the top level).
5. Click **Commit changes**.

✅ Your GitHub page lists `server`, `web`, and `README.md`.

---

## Part C — Backend on Render (10 min)

1. At **render.com**, **Sign up with GitHub**.
2. **New** → **Web Service** → connect your `ai-execution-engine` repo.
3. Fill in:
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**
4. **Environment Variables** → add two:
   - `OPENROUTER_API_KEY` = your `sk-or-v1-…` key
   - `CORS_ORIGIN` = `*` (temporary; tightened in Part E)
5. **Create Web Service**. Wait for **Live**, then copy the URL
   (e.g. `https://engine-backend.onrender.com`) and save it.

✅ Open `your-render-url/api/health` in a browser and see `"ok":true`.

---

## Part D — Frontend on Cloudflare Pages (10 min)

1. At **dash.cloudflare.com** → **Workers & Pages** → **Create** → **Pages** →
   **Connect to Git** → pick your repo.
2. Fill in:
   - **Framework preset:** **Vite**
   - **Build command:** `npm install && npm run build`
   - **Build output directory:** `dist`
   - **Root directory:** `web`
3. **Environment variables** → add one:
   - `VITE_API_BASE` = your Render URL (no trailing slash)
4. **Save and Deploy**. You'll get a `https://…pages.dev` link.

✅ The link opens and shows the "Welcome to the Engine" screen.

---

## Part E — Connect the two (3 min)

1. In **Render** → your service → **Environment**.
2. Change `CORS_ORIGIN` from `*` to your exact Cloudflare URL
   (e.g. `https://engine.pages.dev`). Save; it restarts.

✅ Open your Pages site, enter your name, ask *"write a short poem about the sea"* —
it answers. **You're live.**

To test video later, ask for something like *"make a 6-second video of waves at
sunset."* It'll take a few minutes (video is slow by nature) and then appear in the
preview with a download button.

---

## Two truths about the free tier (read once, then relax)

1. **Node version is handled.** The server needs Node 22+, and the project now
   tells Render that explicitly (a `.node-version` file plus the manifest). You
   don't need to do anything — just don't override the Node version in Render's
   dashboard.

2. **Free-tier storage is temporary.** Render's free instances have an ephemeral
   disk: your saved chats and generated artifact files persist while the instance
   is alive, but they are WIPED whenever the service redeploys or restarts. For
   private testing this is usually fine. When your history starts mattering,
   the fix is Render's paid instance with a persistent disk (a few dollars a
   month) — no code changes needed, the database file just lands on a disk that
   survives. Until then: use "Export everything" on any chat you want to keep.

## Things that are normal (don't panic)

- **First message after idle is slow (~50s).** Render's free backend sleeps; it
  wakes on the next visit. Quick after that. ($7/mo on Render removes the sleep.)
- **Video takes minutes, not seconds.** That's how video generation works
  everywhere — the engine submits a job and waits for it.
- **Errors show a friendly popup + a "Technical details" line.** If something breaks,
  copy that technical line — it says exactly what went wrong.

## The two spots people trip on

1. **Root Directory** — `server` on Render, `web` on Cloudflare. Wrong value = build
   fails.
2. **The backend URL** in `VITE_API_BASE` and `CORS_ORIGIN` — must match exactly,
   start with `https://`, and have no trailing slash.
