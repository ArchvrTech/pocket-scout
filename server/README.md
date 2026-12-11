# Pocket Scout — Server

Cloudflare Worker untuk aplikasi Android **Pocket Scout** (hackathon Superteam x
CoinGecko, track Seeker Mobile Apps). Worker ini adalah satu-satunya yang bicara
ke CoinGecko: aplikasi Android **tidak pernah** memegang API key.

## Arsitektur

```
Aplikasi Android ──HTTP──▶ Worker ini ──▶ CoinGecko Pro API (Mode B, pakai key)
                                        └▶ GeckoTerminal (Mode A, fallback lokal)
                    ◀── Expo Push ── Worker cron tiap 15 menit ──▶ KV
```

- **Cron tiap 15 menit** (`scheduled`): ambil trending + new pools Solana,
  jalankan screening, simpan brief terbaru di KV (`latest`), kirim **Expo Push
  HANYA untuk pool vetted yang BARU** (belum ada di KV `alerted`).
- **KV keys**: `latest` (brief JSON), `alerted` (array alamat pool yang sudah
  di-push), `push_tokens` (array `ExponentPushToken[...]`).
- **Push**: `POST https://exp.host/--/api/v2/push/send` — tidak butuh FCM key di
  sisi server pengirim (Expo yang meneruskan ke FCM/APNs).

## Endpoint

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/` | Health check |
| `GET` | `/api/latest` | Brief terakhir: `vetted` (`passed`) + `watch` + `failed` + `generated_at` + `source` |
| `POST` | `/api/register-push` | Body `{ "expoPushToken": "ExponentPushToken[...]" }` — simpan token ke KV |
| `GET` | `/api/scan?address=<mint>` | Verdict live: `lolos` / `pantau` / `tolak` + alasan per aturan |
| `GET` | `/api/wallet?address=<wallet>` | PnL wallet Solana: realized + unrealized (USD) + 10 token teratas — **Mode B (Analyst plan) saja**; di Mode A mengembalikan `503 { available: false }` karena endpoint ini tidak ada di GeckoTerminal |

Contoh `/api/scan`:

```json
{
  "verdict": "pantau",
  "address": "…",
  "token": { "symbol": "TWO", "name": "TWO / SOL", "mint": "…" },
  "pool": { "pool_address": "…", "liquidity_usd": "$12,400", "price_usd": 0.0012, "url": "https://www.geckoterminal.com/…" },
  "reasons": ["liquidity $12,400 ≥ $1,000", "mint authority revoked", "…"],
  "source": "GeckoTerminal (api.geckoterminal.com, CoinGecko onchain data, no key)"
}
```

- `lolos` = lolos screening ketat penuh (umur 1–24 jam, likuiditas ≥ $10.000,
  ≥50 trader unik 24 jam, buy ratio ≥55%, FDV $10.000–$5.000.000, mint/freeze
  revoked, bukan honeypot, top-10 holders ≤50%).
- `pantau` = keamanan bersih tapi terlalu baru/tipis untuk di-vet (lolos
  screening security-only: likuiditas ≥ $1.000 + keamanan bersih).
- `tolak` = gagal di kedua screening.

## Screening (port dari scout)

Logika di `src/screen.ts` adalah port dari
`~/workspace/superteam-longtail-scout/src/screen.ts` (`screenPool` = vetted,
`screenFresh` = watchlist), dan `src/coingecko.ts` port dari
`src/coingecko.ts` di repo yang sama (bentuk respons + parse `PoolData` /
`TokenInfo`). Threshold exact ada di `src/config.ts`:
`minPoolAgeHours=1`, `minLiquidityUsd=10.000`, `maxTop10HolderPct=50`,
FDV $10.000–$5.000.000, ≥50 trader unik, buy ratio ≥55%, watchlist ≥$1.000.

## Mode A vs Mode B

- **Mode B (produksi)**: `COINGECKO_API_KEY` di-set sebagai Worker secret →
  `https://pro-api.coingecko.com/api/v3/onchain/...`, header
  `x-cg-pro-api-key`. Kalau key ditolak (401/403), otomatis fallback ke Mode A.
  Pengecualian: **`/api/wallet` tidak punya fallback** — endpoint PnL
  (`onchain/wallets/{address}/pnl`) tidak ada di GeckoTerminal, jadi di Mode A
  selalu `503 { available: false }`.
- **Mode A (fallback lokal, tanpa key)**: `https://api.geckoterminal.com/api/v2/...`
  — data onchain CoinGecko yang sama, tanpa key. **Mode ini hanya fallback
  lokal/tes; di produksi Worker jalan Mode B.** Sumber data selalu ditulis di
  field `source` pada brief dan respons scan, jadi aplikasi bisa menampilkannya.

## Jalan lokal

```bash
cd ~/workspace/pocket-scout/server
npm install
npm run dev        # wrangler dev --local --test-scheduled, http://localhost:8787
```

Lalu di terminal lain:

```bash
curl http://localhost:8787/
curl -X POST http://localhost:8787/__scheduled   # picu cron secara manual (Mode A)
curl http://localhost:8787/api/latest
curl "http://localhost:8787/api/scan?address=<token mint>"
curl -X POST http://localhost:8787/api/register-push \
  -H 'Content-Type: application/json' \
  -d '{"expoPushToken":"ExponentPushToken[test123]"}'
```

Catatan: `wrangler dev --local` memakai KV lokal (Miniflare), jadi data
`latest`/`alerted`/`push_tokens` hanya hidup selama dev berjalan.

## Deploy

Lihat **SETUP-USER-STEPS.md** — langkah exact yang dilakukan user (buat Worker
+ KV + secret di dashboard Cloudflare). Ringkasnya:

```bash
npx wrangler secret put COINGECKO_API_KEY   # key diisi di prompt, tidak tertulis di file
npx wrangler deploy
```

## How CoinGecko API is used (draf untuk submission)

> Pocket Scout uses the CoinGecko API to screen newly created Solana pools.
> The Cloudflare Worker (server) calls the CoinGecko Pro API
> (`pro-api.coingecko.com/api/v3/onchain`) with an Analyst API key stored as a
> Cloudflare Worker secret — the key is never shipped in the Android app.
> Endpoints used: `networks/solana/trending_pools`, `networks/solana/new_pools`,
> `networks/solana/pools/{address}`, `networks/solana/tokens/{address}/pools`
> and `networks/solana/tokens/{address}/info`. The app fetches only the
> Worker's own endpoints (`/api/latest`, `/api/scan`, `/api/register-push`).
> All screening scores, verdicts (pass/fail, lolos/pantau/tolak) and labels are
> computed by Pocket Scout's own rules (pool age 1–24h, liquidity, unique
> traders, buy ratio, FDV band, mint/freeze authority, honeypot flag, top-10
> holder share) — they are not CoinGecko fields. Pool pages link back to
> CoinGecko/GeckoTerminal so every figure is verifiable. Data is attributed as
> "Data by CoinGecko" in the app. Nothing here is investment advice.
