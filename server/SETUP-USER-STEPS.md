# SETUP-USER-STEPS — Pocket Scout Server

Langkah exact yang harus dilakukan **user** (dari HP juga bisa, lewat browser).
Konektor Cloudflare di mesin ini read-only, jadi Worker tidak bisa dibuat dari
sini. Yang sudah siap: semua kode di `~/workspace/pocket-scout/server/`
(sudah dites lokal, lihat TEST-RESULTS.md).

Siapkan dulu:
- Akun Cloudflare (gratis, daftar di https://dash.cloudflare.com/sign-up kalau belum ada).
- CoinGecko Analyst API key — sudah ada di tangan user (dikirim CoinGecko via
  email). **Jangan pernah paste key ke chat / file / screenshot.**

---

## Langkah 1 — Buat KV namespace

1. Buka https://dash.cloudflare.com → login.
2. Menu kiri: cari grup **Storage & Databases** → **Workers KV**.
   (KV TIDAK ada di dalam halaman Workers & Pages — kalau di sana cuma ada
   "Create application" + tombol upgrade, berarti salah halaman. Abaikan
   tombol upgrade, KV gratis.)
3. Tombol **Create instance** (di UI baru namanya begitu; sama dengan
   "Create namespace").
4. Nama: `pocket-scout-kv` → **Create**.
5. Di daftar namespace, salin **ID** namespace itu (klik nama namespace, ID ada
   di halaman detail). Simpan dulu di catatan HP — dipakai di Langkah 3.

## Langkah 2 — Buat Worker

1. Masih di **Workers & Pages** → tombol **Create** → pilih **Worker**.
2. Nama Worker: `pocket-scout-server` → **Deploy** (nanti kodenya diganti).
3. Setelah Worker jadi, buka halaman Worker itu.

## Langkah 3 — Sambungkan KV + isi kode (2 cara, pilih salah satu)

### Cara A — lewat dashboard (paling mudah dari HP)

1. Di halaman Worker → tab **Settings** → **Bindings** (di UI lama:
   Settings → **Variables** → bagian KV Namespace Bindings) → **Add binding**:
   - Variable name: `SCOUT_KV`
   - KV namespace: pilih `pocket-scout-kv` (yang dibuat di Langkah 1)
   - **Save**.
3. Tab **Settings** → **Triggers** → **Cron Triggers** → **Add Cron Trigger**,
   isi: `*/15 * * * *` → **Save**. (Artinya: jalan tiap 15 menit.)
4. Kembali ke tab **Overview** → **Edit code** (atau tombol **Deploy** →
   **Edit code**): hapus isi editor, lalu paste isi file-file ini dari repo
   (satu per satu, sesuai nama file):
   - `src/index.ts`, `src/scout.ts`, `src/coingecko.ts`, `src/screen.ts`,
     `src/brief.ts`, `src/config.ts`
   - Di editor dashboard, buat file dengan nama yang sama (tombol **+ Add file**
     / ikon file) lalu paste isinya. Entry point tetap `src/index.ts`.
   - **Save and deploy**.

### Cara B — lewat laptop + wrangler (kalau ada laptop)

1. Di laptop, buka folder `~/workspace/pocket-scout/server/`.
2. Edit `wrangler.toml`: ganti `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` dengan ID
   dari Langkah 1.
3. Jalankan:
   ```bash
   npm install
   npx wrangler deploy
   ```
4. Cron trigger ikut ter-deploy otomatis dari `wrangler.toml`.

## Langkah 4 — Set secret CoinGecko API key

1. Di halaman Worker → tab **Settings** → **Variables** → bagian **Secrets**
   (atau tombol **Add secret**).
2. Variable name: `COINGECKO_API_KEY`
3. Value: **paste key CoinGecko** → **Save** / **Encrypt**.
4. Worker otomatis redeploy. Key ini tidak pernah tampil lagi setelah disimpan.

## Langkah 5 — Cek Worker jalan

1. Buka URL Worker (di tab **Overview**, bentuknya
   `https://pocket-scout-server.<subdomain>.workers.dev`).
2. Harus muncul JSON: `{"ok":true,"service":"pocket-scout-server",...}`.
3. Buka `https://<url-worker>/api/latest` — pertama kali mungkin masih
   `{"brief":null,...}` (belum ada cron run). Tunggu sampai 15 menit
   berikutnya, lalu refresh: harus ada brief dengan `vetted` + `watchlist`.
4. Cek cron jalan: tab **Logs** → **Begin log stream** → tunggu, harus ada
   baris `[scout] SUMMARY: screened=... vetted=... watch=...`.

## Langkah 6 — Beri URL Worker ke agen aplikasi

Kirim URL Worker (`https://pocket-scout-server.<subdomain>.workers.dev`) ke
agen yang membangun aplikasi Android — itu `BASE_URL` yang dipakai app untuk
`GET /api/latest`, `POST /api/register-push`, dan `GET /api/scan`.

---

## Kalau ada yang gagal

- **`/api/latest` tetap `brief: null` setelah 30 menit** → cek tab **Logs**:
  kalau ada `[coingecko] GeckoTerminal request failed`, API publik sedang
  rate-limit; tunggu 1 cron berikutnya. Kalau ada error `KV ... not found`,
  binding `SCOUT_KV` belum tersambung (ulangi Langkah 3).
- **Deploy gagal "KV namespace id invalid"** → ID di `wrangler.toml` salah
  salin (Cara B) — salin ulang dari dashboard, tanpa spasi.
- **Secret salah / key ditolak** → Worker otomatis fallback ke GeckoTerminal
  (Mode A) dan tetap jalan; tapi untuk produksi, perbaiki secret di
  Settings → Variables → Edit secret.
