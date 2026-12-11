# SETUP-USER-STEPS — Pocket Scout Server

Exact steps the **user** has to do (a phone browser works). The Cloudflare
connector on this machine is read-only, so the Worker cannot be created from
here. Everything else is ready: all code lives in `server/` (tested locally,
see TEST-RESULTS.md).

Prepare first:
- A Cloudflare account (free; sign up at https://dash.cloudflare.com/sign-up
  if you don't have one).
- A CoinGecko Analyst API key. **Never paste the key into chat, files, or
  screenshots.**

---

## Step 1 — Create the KV namespace

1. Open https://dash.cloudflare.com and log in.
2. Left menu: find the **Storage & Databases** group → **Workers KV**.
   (KV is NOT inside the Workers & Pages page — if all you see there is
   "Create application" plus an upgrade button, you are on the wrong page.
   Ignore the upgrade button; KV is free.)
3. Click **Create instance** (the new UI's name for "Create namespace").
4. Name: `pocket-scout-kv` → **Create**.
5. In the namespace list, copy the namespace **ID** (click the namespace
   name; the ID is on its detail page). Keep it in your phone notes — it is
   used in Step 3.

## Step 2 — Create the Worker

1. In **Workers & Pages** → **Create** → choose **Worker**.
2. Worker name: `pocket-scout-server` → **Deploy** (the code gets replaced
   next).
3. Once the Worker exists, open its page.

## Step 3 — Connect KV + add the code (two ways, pick one)

### Option A — via the dashboard (easiest from a phone)

1. On the Worker page → **Settings** tab → **Bindings** (older UI:
   Settings → **Variables** → KV Namespace Bindings section) → **Add binding**:
   - Variable name: `SCOUT_KV`
   - KV namespace: pick `pocket-scout-kv` (created in Step 1)
   - **Save**.
2. **Settings** tab → **Triggers** → **Cron Triggers** → **Add Cron Trigger**,
   enter `*/15 * * * *` (no space between `*` and `/`) → **Save**.
   (It means: run every 15 minutes.)
3. Back to the **Overview** tab → **Edit code**: delete the editor contents
   and paste the code. Two shapes work:
   - **Single file (what production runs):** paste all of `src/worker.js`
     into the default `worker.js` file. It is the merged plain-JavaScript
     build of the six TypeScript modules.
   - **Six files:** create files with the same names under `src/` and paste
     each one: `src/index.ts`, `src/scout.ts`, `src/coingecko.ts`,
     `src/screen.ts`, `src/brief.ts`, `src/config.ts`. Entry point stays
     `src/index.ts`.
   - **Save and deploy**.

### Option B — via laptop + wrangler

1. On the laptop, open the `server/` folder.
2. Edit `wrangler.toml`: replace `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` with
   the ID from Step 1.
3. Run:
   ```bash
   npm install
   npx wrangler deploy
   ```
4. The cron trigger deploys automatically from `wrangler.toml`.

## Step 4 — Set the CoinGecko API key secret

1. On the Worker page → **Settings** tab → **Variables** → **Secrets**
   section (or the **Add secret** button).
2. Variable name: `COINGECKO_API_KEY`
3. Value: **paste the CoinGecko key** → **Save** / **Encrypt**.
4. The Worker redeploys automatically. The key is never shown again after
   saving.

## Step 5 — Verify the Worker is running

1. Open the Worker URL (on the **Overview** tab, shaped like
   `https://pocket-scout-server.<subdomain>.workers.dev`).
2. You should see JSON: `{"ok":true,"service":"pocket-scout-server",...}`.
3. Open `https://<worker-url>/api/latest` — at first it may still be
   `{"brief":null,...}` (no cron run yet). Wait for the next 15-minute mark,
   then refresh: there should be a brief with vetted + watchlist pools.
4. Check the cron runs: **Logs** tab → **Begin log stream** → wait for a
   `[scout] SUMMARY: screened=... vetted=... watch=...` line.

## Step 6 — Give the Worker URL to the app build

The app reads the Worker URL from the build-time env var
`EXPO_PUBLIC_POCKET_SCOUT_API_URL` (EAS production environment + the `env`
blocks in `app/eas.json`). Set it to
`https://pocket-scout-server.<subdomain>.workers.dev` before building the
release APK, then verify the bundled JS contains that URL (and no
`localhost:8787`).

---

## If something fails

- **`/api/latest` still `brief: null` after 30 minutes** → check the **Logs**
  tab: `[coingecko] GeckoTerminal request failed` means the public API is
  rate-limiting; wait one more cron run. A `KV ... not found` error means
  the `SCOUT_KV` binding is not connected (redo Step 3).
- **Deploy fails with "KV namespace id invalid"** → the ID in
  `wrangler.toml` was copied wrong (Option B) — copy it again from the
  dashboard, without spaces.
- **Wrong secret / key rejected** → the Worker automatically falls back to
  GeckoTerminal (Mode A) and keeps running; for production, fix the secret
  under Settings → Variables → Edit secret.
- **Dashboard editor lags on a phone** → the 28 KB single file is heavy for
  the mobile code editor. Use a laptop browser or Option B (wrangler).
