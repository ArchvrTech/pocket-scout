# TEST-RESULTS — Pocket Scout Server (tes lokal, 2026-12-10 ~17:55 WIB)

Semua tes memakai **Mode A (GeckoTerminal, tanpa key)** — key CoinGecko tidak
pernah dipakai/ditulis di mana pun selama pengetesan.

## 1. Typecheck

```
npm install  → 86 packages
npx tsc --noEmit  →  TYPECHECK_OK (0 error)
```

## 2. Worker lokal (`wrangler dev --local --test-scheduled`, port 8787)

| Tes | Hasil |
|---|---|
| `GET /` | 200 `{"ok":true,"service":"pocket-scout-server",...}` |
| `GET /api/latest` (sebelum cron) | 200 `{"brief":null,"message":"No brief yet …"}` |
| `POST /api/register-push` `{"expoPushToken":"ExponentPushToken[test123]"}` | 200 `{"ok":true,"tokens":1}` |
| `GET /api/scan` (tanpa `address`) | 400 `{"error":"Missing query param: ?address=<token mint>"}` |
| `POST /__scheduled` (picu cron) | 200 `Ran scheduled event`; brief tersimpan ke KV lokal |

**Catatan sandbox:** fetch upstream dari dalam `workerd` lokal GAGAL dengan
`TLS handshake failed` — workerd tidak melewati egress proxy terautentikasi
di VM ini (curl langsung dari shell ke `api.geckoterminal.com` berhasil,
HTTP 200). Ini keterbatasan dev lokal di sandbox, **bukan bug kode**: di
produksi Worker jalan di edge Cloudflare tanpa proxy. Karena itu screening
diuji end-to-end lewat Node (butir 3) dengan modul yang sama persis.

## 3. Cron run end-to-end (modul Worker asli, dijalankan di Node + mock KV)

Perintah: modul `src/` di-compile lalu `runScout()` dijalankan dengan KV
in-memory (`/tmp/pocket-test-harness.mjs`).

```
[scout] mode: geckoterminal (GeckoTerminal, api.geckoterminal.com, CoinGecko onchain data, no key)
[scout] fetched 20 new pools + 20 trending pools (page 1 masing-masing)
[scout] SUMMARY: screened=16 vetted=2 watch=7 failed=7 mode=geckoterminal
```

- **Screened 16** (8 fresh + 8 trending, sesuai `enrichFresh`/`enrichTrending`).
- **Vetted 2**: `TWO / SOL` (liq $120.961, pool `HdngvFTYVLFETcmv5ND3G3upH4yNR5r6NLyFUJtYD5mo`)
  dan `QEPE / WBTC` (liq $88.381, pool `ctAdHpqLb6XFdKMjhKHRnv28uP6pe3f66ABUDv7CKhG`) —
  **dua nama yang sama dengan brief scout asli jam 10:03 UTC hari ini**.
- **Watchlist 7** (contoh: `quant / SOL` liq $2.248, `TAPPR / SOL` liq $18.343,
  `Qallet / SOL` liq $1.367).
- **Failed 7** (contoh: `$DogeMoon / SOL` — likuiditas $809 < floor watch $1.000;
  `CLAUDIA / SOL` — umur pool 1545 jam > 24 jam; `LDR / SOL` — 29 jam > 24 jam).
- `newlyAlerted` = 2 alamat pool di atas (dicatat ke KV `alerted`);
  `pushSent=0` karena belum ada token push terdaftar — perilaku benar
  (tidak ada push tanpa penerima).

## 4. Scan verdict (logika `/api/scan` yang sama, token nyata)

**Scan 1 — TWO, mint `7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump` → `pantau`**

Pool teratas (likuiditas tertinggi): `TWO / SOL`, liq $171.297, dibuat
2026-12-09T13:20:48Z. Full screen gagal di satu aturan: **buy ratio 51%
< 55% (buys 4672, sells 4472)** — sisanya lolos, jadi verdict `pantau`
(lolos screening security-only: likuiditas ≥ $1.000, mint + freeze revoked).

**Scan 2 — QEPE, mint `A5uLjxNRJEJeR7gUGYGJJePXkFC6Wijq7neJnh3s5AaL` → `lolos`**

Pool `QEPE / WBTC`, liq $90.129, umur 12 jam. Alasan lengkap:

```
- pool age 12h (within 24h window, ≥ 1h)
- liquidity $90,129 ≥ $10,000
- buy ratio 59% (buys 59240, sells 40327)
- 12901 unique traders in 24h (≥ 50)
- FDV $557,571 within $10,000–$5,000,000 band
- note: mint authority unknown
- note: freeze authority unknown
- note: honeypot status unknown
- note: top-10 holder share not yet indexed (unknown)
- note: gt_score 57.66…
- note: developer holds 0.0%
```

## 5. Yang BELUM teruji lokal (butuh deploy)

- Mode B (CoinGecko Pro API + key asli) — hanya bisa dites setelah user set
  secret `COINGECKO_API_KEY` di Worker yang sudah di-deploy.
- Pengiriman Expo Push sungguhan — butuh token `ExponentPushToken[...]` asli
  dari HP + pool vetted baru; di tes lokal `pushSent=0` karena token kosong.
- Cron trigger otomatis tiap 15 menit di Cloudflare — dipicu manual
  (`/__scheduled`) saat tes lokal.

## 6. Fitur 1 — Push alert (tes 2026-12-10 ~23:50 WIB)

### 6a. `base_mint` di brief + payload push

- `server/src/brief.ts`: `PoolResult` tambah `base_mint: string | null`,
  diisi dari `pool.baseMint` di `toPoolResult`.
- `server/src/scout.ts`: payload `data` push tambah
  `baseMint: pool.base_mint ?? ''` (di samping `pool`, `poolAddress`, `url`).
- Verifikasi (harness Node, modul `src/` asli di-compile ke `/tmp`):
  `toPoolResult` untuk pool TWO mengembalikan
  `base_mint = "7jHGjfwer6d7eMjvPuHJdxpRxsQk7TDZ7BxVyHEFpump"` — plumbing benar.
- `npx tsc --noEmit` server: **0 error**.

### 6b. App — setup push (Fitur 1)

File baru: `app/src/features/push/data-access/push-setup.tsx`
(`setNotificationHandler` sound+banner+badge+list, channel Android
`default` importance MAX sebelum minta izin, izin push, token via
`getExpoPushTokenAsync({ projectId })` dari `expoConfig.extra.eas.projectId`
/ `easConfig.projectId`, registrasi tiap start via `registerPushToken()`,
listener tap → `router.push('/verdict?poolAddress=…&mint=…')`),
`app/src/features/push/data-access/push-status.ts` (status store),
`app/src/features/push/ui/push-status-card.tsx` (kartu status di Settings).
Diubah: `app/src/features/core/data-access/app-providers.tsx`
(mount `<PushSetup/>`), `app/src/features/settings/settings-feature-entry.tsx`
(tambah `<PushStatusCard/>`, 2 baris).

- `npx tsc --noEmit` app: **0 error**.
- `npx expo lint` app: **0 error**, 1 warning di `app/src/app/verdict.tsx`
  (`'Verdict' is already defined`) — file milik agen Fitur 2, tidak disentuh.

### 6c. `sendExpoPush` dengan token sintetis — TIDAK terverifikasi di sandbox

- Node langsung (`sendExpoPush(['ExponentPushToken[test123]'], …)` dari modul
  asli): `[push] network error: fetch failed`, return `sent = 0`.
  Node `fetch` tidak melewati egress proxy terautentikasi VM ini.
- `curl` langsung ke `https://exp.host/--/api/v2/push/send` dengan payload
  yang sama: **tidak ada respons** (kosong setelah timeout 25 dtk).
- Jadi **respons/ticket Expo TIDAK berhasil diperoleh** — bukan karena
  kredensial FCM, melainkan jaringan sandbox. Tidak ada klaim push terkirim.
  Tes ini harus diulang dari jaringan normal / setelah deploy.

### 6d. `POST /api/register-push` — OK (diuji ulang)

`wrangler dev --local --test-scheduled` port 8787:

```
GET /  → 200 {"ok":true,"service":"pocket-scout-server",...}
POST /api/register-push {"expoPushToken":"ExponentPushToken[test123]"}
       → 200 {"ok":true,"tokens":1}
```

### 6e. Blocker (belum bisa dites di device)

- **Tidak ada EAS projectId**: `app.json` belum punya `extra.eas.projectId`
  dan tidak ada `eas.json`. Di device, `PushSetup` akan menampilkan status
  "blocked" di Settings dan tidak mengambil token. Butuh: user login akun
  Expo + `eas init` / buat proyek EAS, lalu rebuild APK.
- **FCM V1 belum dikonfigurasi** di proyek Expo/Firebase: tanpa itu, Expo
  tidak bisa meneruskan push ke Android walau token sudah ada. Butuh:
  project Firebase user + kredensial FCM V1 di proyek Expo.
- Dampak ke testing: sampai dua blocker di atas beres, tidak ada jalan
  untuk menguji push end-to-end (token asli → kirim → notif masuk di HP),
  walau kode app + server sudah siap.

## 7. Fitur 4 — Wallet PnL + swap Jupiter + verifikasi alur MWA (tes 2026-12-11 ~03:40 WIB)

### 7a. Verifikasi alur MWA (code-level, tanpa device)

- **Connect**: `MobileWalletProvider` di `app-providers.tsx` dengan identity
  `{ name: 'Pocket Scout', uri: 'pocket-scout://pocket-scout' }` — cocok
  dengan `scheme: "pocket-scout"` di `app/app.json`. Tombol connect
  (`wallet-ui-connect-button.tsx`) membedakan cancel user
  (`ERROR_ASSOCIATION_CANCELLED` / `CancellationException`) dari error lain,
  dengan toast + "Try again". ✓
- **Sign message**: `execute-wallet-sign-message.tsx` — `signMessages` +
  cek payload null + decode base64. ✓
- **Sign transaction**: `execute-wallet-sign-transaction.tsx` — memo tx,
  blockhash fresh, cek saldo cukup untuk fee
  (`assertCanPayTransactionFee`), assert fully-signed + size + lifetime,
  kembalikan signature. ✓
- **Sign-and-send**: `execute-wallet-sign-and-send-transaction.tsx` —
  `getTransactionSigner`, assert single sending signer, cek fee, kirim via
  `signAndSendTransactionMessageWithSigners`. ✓
- **Sign-in (SIWS)**: `create-sign-in-payload.tsx` — domain
  `pocket-scout`, uri dari `Linking.createURL('/')`, nonce/requestId acak
  (`crypto.getRandomValues`), expiry 60 detik; `execute-wallet-sign-in.tsx`
  memverifikasi address hasil sign-in sama dengan account. ✓
- **Disconnect**: `wallet-feature-account.tsx` — guard `isDisconnecting` +
  toast saat gagal. ✓
- **Celah / catatan (bukan bug, tidak diperbaiki)**:
  - Cluster default **devnet** (`cluster-store.ts`); mainnet URL kosong →
    disabled sampai user mengisinya di Settings. Balance SOL yang tampil
    adalah balance di cluster aktif — PnL server tidak terpengaruh (data
    mainnet CoinGecko), tapi user harus pindah ke mainnet dulu agar balance
    yang tampil bermakna.
  - Sign-in `uri` (`pocket-scout:///`, dari `Linking.createURL('/')`)
    sedikit berbeda dari identity `uri` (`pocket-scout://pocket-scout`) —
    keduanya deep link valid ke app yang sama; bukan bug.
  - Tidak ada bug jelas ditemukan → **tidak ada perubahan pada wiring
    template MWA**.

### 7b. Server — `GET /api/wallet` (Mode A: 503, Mode B: belum dites)

File: `server/src/coingecko.ts` (`getWalletPnl` + `parseWalletPnl`, Mode B
saja — `fetchJson` langsung ke Pro API, TIDAK pakai `dualGet`, TIDAK ada
fallback GT), `server/src/index.ts` (route + daftar endpoint), `server/README.md`.

`wrangler dev --local` port 8787:

```
GET /  → 200 {"ok":true,"service":"pocket-scout-server","endpoints":[…,"GET /api/wallet?address=<wallet>"]}
GET /api/wallet?address=5G4KiwCXaDmw47ahbWeBaoDdhWTR4EbTwmnxLR9C1jHKZB24
       → 503 {"available":false,"error":"Wallet PnL membutuhkan CoinGecko Analyst plan (Mode B) — aktif setelah Worker deploy dengan key."}
GET /api/wallet (tanpa address) → 400 {"error":"Missing query param: ?address=<solana wallet address>"}
```

### 7c. Parser respons PnL — OK (harness Node, modul asli, fetch di-stub)

Fixture JSON contoh docs (inline di `/tmp/pnl-test/harness.mjs`, tidak
di-commit): total realized `1234.56`, unrealized `-78.90`, 3 token
(realized `1000` / `234.56` / `-50.25`, unrealized token pertama `null`).

```
MODE_B_RESULT: realizedPnlUsd 1234.56, unrealizedPnlUsd -78.9, totalTokens 3
PARSER_OK   — string ter-parse jadi number; unrealized null per token dipertahankan
MODE_A_OK   — client tanpa key return null TANPA memanggil fetch sama sekali
SORT_OK     — top-token terurut realized desc (TOKA, TOKB, TOKC)
```

Juga terverifikasi di harness: URL `…/onchain/wallets/{address}/pnl?networks=solana`
+ header `x-cg-pro-api-key` terkirim; key tidak ada di URL.

### 7d. App — PnL + Jupiter

- `npx tsc --noEmit` app: **0 error**.
- `npx expo lint` app: **0 error, 0 warning** (warning lama `'Verdict' is
  already defined` di `verdict.tsx` sudah tidak muncul).
- `npx prettier --check` pada 4 file app yang diubah/dibuat: **OK**.
- `npx tsc --noEmit` server: **0 error**. (Server tidak punya prettier
  terkonfigurasi — gaya kode diikuti manual dari file yang ada.)

### 7e. Yang BELUM terverifikasi (butuh deploy / device)

- Mode B sungguhan (`/api/wallet` dengan key Analyst asli) — hanya bisa
  dites setelah Worker deploy dengan secret `COINGECKO_API_KEY`.
- Alur MWA di device nyata (connect → authorize → sign → disconnect) dan
  deep link Jupiter dari HP — butuh APK + wallet terpasang di HP.
- Kartu PnL di device: state `available: false` akan tampil sampai Mode B
  aktif (perilaku yang diinginkan).

## 8. Fitur 5 — Alert history: `GET /api/alerts` + KV `alert_history` (tes 2026-12-11 ~04:55 WIB)

### 8a. Perubahan kode

- `server/src/scout.ts`: tipe baru `AlertRecord` (export) — `pool_address`,
  `base_symbol`, `quote_symbol`, `name`, `base_mint`, `alerted_at` (ISO),
  `liquidity_usd`, `price_usd`, `coingecko_url`, `reasons`. Di `runScout()`,
  saat `newlyAlerted` tidak kosong, selain mencatat ke KV `alerted` seperti
  sebelumnya (logika dedup tidak diubah), record `AlertRecord` untuk tiap
  pool tersebut di-prepend ke KV `alert_history` (JSON array, terbaru dulu),
  `alerted_at` = waktu run, di-cap 100 record terbaru (`.slice(0, 100)`).
- `server/src/index.ts`: handler baru `handleAlerts` + route
  `GET /api/alerts` → 200 `{ "alerts": AlertRecord[], "count": number }`
  (kosong → `{ "alerts": [], "count": 0 }`); `"GET /api/alerts"` ditambahkan
  ke daftar endpoints di `GET /`.
- `npx tsc --noEmit` server: **0 error**.

### 8b. Harness Node (modul `src/` asli, esbuild → `/tmp/alerts-test/out`)

Mode A (GeckoTerminal, tanpa key). `runScout()` betulan + handler
`GET /api/alerts` dari worker yang sama, KV in-memory
(`/tmp/alerts-test/harness.mjs`). **17/17 check PASS**:

- Kasus kosong (KV tanpa `alert_history`): 200 `{ "alerts": [], "count": 0 }`.
- Run 1: screened 16, vetted 1, newlyAlerted 1, pushSent 0 (tanpa token —
  perilaku benar). `GET /api/alerts` → count 1, record pool vetted itu
  muncul dengan **semua 10 field terisi**, `alerted_at` ISO valid,
  `reasons` non-empty, `coingecko_url` berisi `pool_address`.
- KV `alerted` tetap berisi alamat pool itu (dedup lama tidak berubah).
- Cap 100: seed 100 record lama (terbaru dulu) + 1 vetted baru dari run
  → history tepat 100, record baru di posisi terdepan (terbaru dulu),
  record paling lama (`old000`) terbuang.

Contoh 1 record (run 2026-12-10 21:56 UTC, pool yang sama dengan vetted
di §3 — `QEPE / WBTC`):

```json
{"pool_address":"ctAdHpqLb6XFdKMjhKHRnv28uP6pe3f66ABUDv7CKhG","base_symbol":"QEPE","quote_symbol":"WBTC","name":"QEPE / WBTC","base_mint":"A5uLjxNRJEJeR7gUGYGJJePXkFC6Wijq7neJnh3s5AaL","alerted_at":"2026-12-10T21:56:53.135Z","liquidity_usd":70644.0132,"price_usd":0.0002851594967902124,"coingecko_url":"https://www.geckoterminal.com/solana/pools/ctAdHpqLb6XFdKMjhKHRnv28uP6pe3f66ABUDv7CKhG","reasons":["pool age 23h (within 24h window, ≥ 1h)","liquidity $70,644 ≥ $10,000","buy ratio 59% (buys 69726, sells 48074)","14953 unique traders in 24h (≥ 50)","FDV $276,286 within $10,000–$5,000,000 band","note: mint authority unknown","note: freeze authority unknown","note: honeypot status unknown","note: top-10 holder share not yet indexed (unknown)","note: gt_score 57.66233766233766","note: developer holds 0.0%"]}
```

Catatan: selama run, GeckoTerminal beberapa kali mengembalikan HTTP 429
pada endpoint token info — client melakukan retry otomatis (3 dtk, 6 dtk)
dan run tetap selesai (bukan blocker; perilaku retry sudah ada sebelumnya).

### 8c. Yang BELUM terverifikasi (butuh deploy)

- `GET /api/alerts` di Worker yang sudah di-deploy (KV produksi) — butuh
  deploy; isi `alert_history` di produksi baru terisi setelah cron pertama
  pasca-deploy menemukan pool vetted baru.
- Konsumsi endpoint dari app (Fitur 5 app) — agen app memakai kontrak yang
  sama; belum dites end-to-end.
