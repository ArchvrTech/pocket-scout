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
