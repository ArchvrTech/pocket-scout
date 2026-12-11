# Pocket Scout

**Pocket Scout is a Solana new-pool radar in your pocket.** A scout server watches the chain around the clock — every 15 minutes it screens freshly created Solana pools against a strict set of rules (liquidity, mint/freeze authority, holder concentration, sell pressure) — and it only taps you on the shoulder when a pool actually passes everything. No noise, no hype: just a push notification that says *"this one cleared the bar, here's why."*

Built for the **Superteam x CoinGecko Long Tail hackathon — Seeker Mobile Apps track** (submission deadline: 15 December 2026, 23:59 UTC). Pocket Scout is a native Android app (React Native / Expo development build) with a Cloudflare Worker backend. The app never talks to CoinGecko directly and never holds an API key — the Worker is the only thing that does.

> **Status:** code-complete for features 1–5 below. The backend Worker is **deployed and live** (cron every 15 minutes, CoinGecko Pro / Mode B) and the submission APK is a signed EAS release build with the Worker URL baked in — bundle verified, no localhost. See [Limitations](#limitations) for what is still untested on hardware.

---

## Features

1. **Push alerts for vetted pools** — The Worker cron runs every 15 minutes, screens new + trending Solana pools, and sends an Expo Push notification **only for pools that pass the full screen and have never been alerted before**. Tap the notification and it opens the pool's verdict card. Push tokens are registered from the app (`POST /api/register-push`) and stored in KV.
2. **Scan / paste a token address → verdict** — Paste a Solana token mint (or scan it with the camera) and get a live verdict: **VETTED** (passes the full strict screen), **WATCH** (security is clean but too new/thin to vet yet), or **REJECTED** (fails), with the reason for every rule. Powered by `GET /api/scan?address=<mint>`.
3. **Vetted feed** — The latest scout brief (`GET /api/latest`): vetted pools, watchlist pools, and failed pools, with generation time and data source. Each card links out to its GeckoTerminal pool page so every figure is verifiable.
4. **Wallet connect (MWA) + PnL + swap via Jupiter** — Connect a Solana Mobile wallet through the Mobile Wallet Adapter: authorize/connect, sign message, sign transaction, sign-and-send, and Sign-In With Solana. The connected wallet's PnL (realized + unrealized, USD, top 10 tokens) comes from CoinGecko's wallet PnL endpoint via the server (`GET /api/wallet?address=<wallet>`, Analyst plan / Mode B only — see below). Each PnL token has a **Swap** button that opens a Jupiter swap deep link (`jup.ag`) in the browser; the swap itself is executed there, never inside the app.
5. **Alert track record** — Every push the server has ever sent is kept in KV (`alert_history`, newest first, capped at 100) and shown in the app under **Scout → Alert History** (`GET /api/alerts`): pool, alert time, liquidity and price at alert time, and the reasons it passed. Tap an entry to open its verdict card. (The history only starts filling after the Worker is deployed — it records alerts from the first post-deploy cron run onwards.)

### Screening rules (the bar a pool must clear)

A pool is **vetted** only if it passes *all* of these:

- Pool age 1–24 hours
- Liquidity ≥ $10,000
- ≥ 50 unique traders in 24h
- Buy ratio ≥ 55%
- FDV between $10,000 and $5,000,000
- Mint authority revoked **and** freeze authority revoked
- Not a honeypot
- Top-10 holders ≤ 50% of supply

Pools that are security-clean but too new or too thin land on the **watchlist** (liquidity ≥ $1,000 + clean security). Everything else fails. All thresholds live in `server/src/config.ts`; the verdict logic is in `server/src/screen.ts`. These are Pocket Scout's own rules — they are not CoinGecko fields.

---

## Setup

### Prerequisites

- Node.js 20+ and npm
- JDK 17
- Android SDK (for local builds)
- An Expo account (free) — needed for EAS project setup and push notifications
- A Cloudflare account (free) — for the Worker + KV
- A CoinGecko Analyst API key — for Mode B (production). See [How CoinGecko API is used](#how-coingecko-api-is-used).

### 1. Install dependencies

```bash
cd app
npm install

cd ../server
npm install
```

### 2. Deploy the server (Cloudflare Worker)

The server is a Cloudflare Worker with a KV namespace and a cron trigger (`*/15 * * * *`, every 15 minutes). Full step-by-step instructions (creating the KV namespace, the Worker, and the secret — doable from a phone browser) are in [`server/SETUP-USER-STEPS.md`](server/SETUP-USER-STEPS.md).

Short version:

```bash
cd server
npx wrangler secret put COINGECKO_API_KEY   # paste the key at the prompt; it is never written to a file
npx wrangler deploy
```

`server/.env.example` documents the local-dev variables (empty placeholders only — never put a real key in it). The key is stored as a Worker secret, never in the repo and never in the app.

### 3. Point the app at the server

The app reads the server URL from:

```bash
EXPO_PUBLIC_POCKET_SCOUT_API_URL=http://localhost:8787
```

Default is `http://localhost:8787` (local `wrangler dev`). For a **physical device** connected over USB, forward the port:

```bash
adb reverse tcp:8787 tcp:8787
```

For a deployed Worker, set `EXPO_PUBLIC_POCKET_SCOUT_API_URL` to the Worker URL instead.

### 4. Build the APK (debug)

Pocket Scout uses native modules (Mobile Wallet Adapter, push notifications), so it needs a **development build — Expo Go cannot run it**.

```bash
cd app
./android/gradlew assembleDebug
```

Notes:

- `compileSdk` is pinned to **36** (`scripts/pin-compile-sdk-36.js`, runs on `postinstall`): React Native 0.88's version catalog defaults to 37, which is not released by Google yet.
- If the Gradle distribution download fails behind a restricted network/proxy, retry on a normal network or use EAS Build (`eas build --platform android --profile development`). No credentials are needed in the build itself.

### 5. APK download

[APK — GitHub Release](https://github.com/ArchvrTech/pocket-scout/releases/tag/Pocket-Scout) (direct download: https://github.com/ArchvrTech/pocket-scout/releases/download/Pocket-Scout/pocket_Scout.apk)

---

## How CoinGecko API is used

Pocket Scout uses the CoinGecko API to screen newly created Solana pools. **Only the Cloudflare Worker (server) calls CoinGecko** — the Android app only ever calls the Worker's own endpoints (`/api/latest`, `/api/scan`, `/api/register-push`, `/api/wallet`). The API key is stored as a Cloudflare Worker secret and is **never shipped in the APK**.

Endpoints used (CoinGecko Onchain API):

| Endpoint | Used for |
|---|---|
| `networks/solana/trending_pools` | Candidate pools for the 15-minute scout run |
| `networks/solana/new_pools` | Freshly created pools for the scout run |
| `networks/solana/pools/{address}` | Pool detail (liquidity, price, age, traders, FDV) |
| `networks/solana/tokens/{address}/pools` | Pools for a scanned token |
| `networks/solana/tokens/{address}/info` | Token security info (mint/freeze authority, honeypot flags, holder concentration) |
| `onchain/wallets/{address}/pnl` | Wallet PnL — realized + unrealized, per token (**Analyst plan only**) |

**Mode B (production):** `COINGECKO_API_KEY` is set as a Worker secret → requests go to `https://pro-api.coingecko.com/api/v3/onchain/...` with the `x-cg-pro-api-key` header. If the key is rejected (401/403), the server falls back to Mode A automatically. Exception: `/api/wallet` has **no fallback** — the PnL endpoint does not exist on GeckoTerminal, so in Mode A it returns `503 { available: false }` and the app shows the PnL card as unavailable.

**Mode A (fallback, no key):** `https://api.geckoterminal.com/api/v2/...` — the same CoinGecko onchain data, without a key. Mode A is the local-test fallback; the deployed Worker runs Mode B. The data source is always written into the `source` field of briefs and scan responses, so the app can display it.

All screening scores, verdicts (`VETTED` / `WATCH` / `REJECTED`) and labels are computed by Pocket Scout's own rules (see [Screening rules](#screening-rules)) — they are not CoinGecko fields. Pool pages link back to GeckoTerminal so every figure is verifiable. **Data is attributed as "Data by CoinGecko" wherever it is displayed in the app.** Nothing here is investment advice.

---

## How Solana Mobile is used

Pocket Scout is built from the official **`expo-kit-wallet`** template (`npx solana-mobile create --template expo-kit-wallet`): Expo + React Native + `@solana/kit` + `@wallet-ui/react-native-kit` + Uniwind.

- **Mobile Wallet Adapter (MWA 2.0)** via `@wallet-ui/react-native-kit` (`MobileWalletProvider`, app identity `Pocket Scout`, deep-link scheme `pocket-scout`): connect / authorize, disconnect, sign message, sign transaction, sign-and-send transaction, and Sign-In With Solana (SIWS) — with fee checks before sending and a balance guard so a transaction is only submitted if the account can pay the fee.
- **Cluster:** devnet by default; mainnet can be enabled in **Settings → Cluster** by adding an RPC URL. (PnL data from the server is mainnet CoinGecko data regardless of the selected cluster.)
- **Seeker-ready:** the app is a **development build**, not Expo Go (MWA needs native modules that Expo Go does not have). It also reads the connected wallet's primary `.skr` domain and shows a "Seeker verified" badge when the wallet holds a Seeker Genesis Token.
- **Fake Wallet for testing:** wallet flows can be tested without a Seeker device using the MWA Fake Wallet (`npx solana-mobile device install fakewallet`).
- **Push notifications:** Expo Push (`expo-notifications`) — the app registers its `ExponentPushToken[...]` with the server on every start; the server sends pushes via `https://exp.host/--/api/v2/push/send`. No FCM key is needed on the sending side, but **FCM V1 credentials must be configured in the Expo project** for Android delivery (see [Limitations](#limitations)).

---

## Screenshots

Screenshots coming after device testing — no screenshots exist yet (device testing is blocked; see [Limitations](#limitations)). Planned shots:

1. Vetted feed (Scout tab) — vetted + watchlist pool cards
2. Verdict screen — `VETTED` / `WATCH` / `REJECTED` with per-rule reasons
3. Wallet tab — connected wallet, PnL card, Swap button

No placeholder or stock images are used here.

---

## Repository structure

```
pocket-scout/
├── app/                  # Android app (Expo / React Native, development build)
│   ├── src/app/          # Expo Router screens (scout, verdict, wallet, settings)
│   ├── src/features/     # push, scan, feed, wallet, cluster, settings, tools
│   └── android/          # Native Android project (compileSdk pinned to 36)
├── server/               # Cloudflare Worker (the only thing that calls CoinGecko)
│   ├── src/              # index.ts (routes), scout.ts (cron), screen.ts (rules),
│   │                     # coingecko.ts (API client), brief.ts, config.ts
│   ├── SETUP-USER-STEPS.md   # Exact deploy steps (Worker + KV + secret)
│   ├── TEST-RESULTS.md       # What has been verified locally, and what has not
│   └── .env.example          # Local-dev variable placeholders (no real values)
└── research-notes.md     # Verified research: template, MWA, Fake Wallet,
                          # Expo Push + FCM V1, EAS Build
```

## Links

- Hackathon listing (Superteam x CoinGecko Long Tail, Seeker Mobile Apps track): https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data
- Demo video: https://youtu.be/KWU5ZrKO_ZQ
- Repository: https://github.com/ArchvrTech/pocket-scout

## Limitations

Honest notes on what is not done yet:

- **Device testing is the last open step.** The submission APK (EAS build `221ce16b`) is signed, bundles its JS, installs without Metro, and its bundle was verified to contain the live Worker URL and the English UI. End-to-end checks on a physical phone (feed rendering, MWA connect, Jupiter deep link, push delivery) are still being completed before submission.
- **Earlier builds pointed at localhost — do not use them.** The first release APK was built without `EXPO_PUBLIC_POCKET_SCOUT_API_URL` and defaulted to `http://localhost:8787`; a later rebuild had the Worker URL but an Indonesian UI. Only the English EAS build linked in §5 (and the GitHub Release upload of that same file) is the submission artifact.
- **Push needs one remaining account-side step:** FCM V1 credentials in the Expo project (Firebase project + service account). The EAS project already exists (`@astha0x/pocket-scout`, projectId `b83c56c4-d975-4fc4-9257-54af30d20f85` in `app.json`, `app/eas.json` present). Until FCM is configured, the app reports push as "blocked" in Settings and no real token is obtained. The server and app push code are ready; the credentials are not.
- **Mode B is live.** The deployed Worker runs with the `COINGECKO_API_KEY` secret set (CoinGecko Pro onchain API); briefs and scan responses carry `source: CoinGecko Pro API`. Mode A remains only as an automatic fallback if the key is ever rejected.
- **Alert track record starts empty in production.** The history is recorded server-side from the first post-deploy cron run that finds a vetted pool; alerts from local test runs are not in production KV.
- The 15-minute cron trigger runs on the deployed Worker; locally it can be triggered manually (`POST /__scheduled`).

---

*Data by CoinGecko. Not investment advice.*
