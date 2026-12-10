# Pocket Scout — Catatan Riset

Riset read-only, diverifikasi 2026-12-10 dari sumber resmi. Deadline submit hackathon: **15 Des 2026 23:59 UTC**.

---

## 1. Scaffold: `solana-mobile create`

**Perintah non-interaktif (exact):**

```bash
npx solana-mobile@latest create pocket-scout --template expo-kit-wallet
```

- Tanpa argumen = interaktif (prompt). Nama project + `--template` = skip prompt.
- Lihat katalog template: `npx solana-mobile@latest create --list-templates`
  (atau `--list-template-ids` untuk JSON array).
- Flag lain (docs): `--pm <manager>`, `--minimal`, `--skip-git`, `--skip-install`, `--skip-init`, `-d/--dry-run`, `-v/--verbose`.
- Setelah scaffold, CLI otomatis init git, install dependencies, dan jalankan init script template (bisa di-skip dengan `--skip-*`).
- Sumber: https://docs.solanamobile.com/cli/create

**Template di templates.solanamobile.com** (https://templates.solanamobile.com/):

| Template | Stack | MWA? |
|---|---|---|
| `expo-kit-wallet` | Expo + React Native + @solana/kit + Uniwind | **YA — pilihan utama.** Connect, sign, send sudah di-wiring |
| `expo-kit-minimal` | Expo + @solana/kit | Tidak (bare starting point, referensi paling jelas) |
| `expo-kit-uniwind` | Kit + Uniwind (Tailwind) | Tidak (styling saja) |
| `expo-kit-anchor` | Kit + Anchor + Uniwind | Tidak disebut wallet |
| `expo-kit-pinocchio` | Kit + Pinocchio + Uniwind | Tidak disebut wallet |
| `expo-web3js-wallet` | web3.js + MWA | YA, tapi legacy stack (@solana/web3.js) |
| `expo-web3js-minimal`, `expo-web3js-paper` | web3.js | Tidak |
| `expo-kit-privy` (sample) | Kit + Privy + Uniwind | Privy auth, bukan/alternatif MWA |
| `kotlin-compose-minimal` | Kotlin + Jetpack Compose + Seeker Connect | Native Android, bukan Expo |

**Rekomendasi: `expo-kit-wallet`** — Expo + @solana/kit + MWA + Uniwind, connect/sign/send sudah jadi. Template ini memakai `@wallet-ui/react-native-kit`.

**Peringatan keras (semua sumber): MWA butuh development build — Expo Go TIDAK bisa** (MWA butuh native module yang tidak ada di Expo Go).

---

## 2. Fake Wallet APK (test wallet flow tanpa HP Seeker)

**Cara resmi yang direkomendasikan — via CLI (tanpa download manual):**

```bash
npx solana-mobile@latest emu start local_phone --tune
npx solana-mobile@latest device install fakewallet
```

`device install fakewallet` menginstal MWA test wallet dari katalog bawaan CLI ke emulator/perangkat yang terhubung (butuh perangkat booted). Lihat katalog: `npx solana-mobile@latest device install --list`. Sumber: https://docs.solanamobile.com/cli/device

**Download manual (kalau mau APK langsung):** halaman release https://github.com/solana-mobile/mobile-wallet-adapter/releases — release terbaru saat riset (dicek 2026-12-10 via GitHub API): tag `@solana-mobile/wallet-adapter-mobile@3.0.1`, dipublikasikan 2026-11-09. Asset APK yang tersedia:

- **MWA 2.0 (pakai ini):** `fakewallet-v1-release.apk`
  `https://github.com/solana-mobile/mobile-wallet-adapter/releases/download/%40solana-mobile/wallet-adapter-mobile%403.0.1/fakewallet-v1-release.apk`
- Legacy (MWA 1.0): `fakewallet-legacy-release.apk` (URL sama, ganti nama file)
- Ada juga varian `*-debug.apk` dan `fakedapp-*.apk` (fake dApp untuk testing dari sisi wallet).
- Repo fake wallet: `android/fakewallet` di repo yang sama; README: https://github.com/solana-mobile/mobile-wallet-adapter

**Catatan instalasi:** Fake wallet HANYA untuk testing/dev — jangan dipakai untuk dana asli. Install via `adb install <file>.apk` atau `npx solana-mobile@latest device install ./fakewallet-v1-release.apk`. Fake wallet TIDAK ada di Play Store. Untuk ngetes tanpa bikin app dulu, ada `npx solana-mobile@latest playground` (halaman web test wallet: connect, SIWS, sign message, sign transaction) — tetap butuh MWA wallet terinstal.

---

## 3. Expo Push (expo-notifications)

**Client — install:**

```bash
npx expo install expo-notifications expo-constants
```

**Client — pola minimal (dari docs resmi):**

```ts
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// Android: buat channel DULU sebelum minta izin (Android 13+ permission prompt
// tidak muncul sampai ada channel)
await Notifications.setNotificationChannelAsync('default', {
  name: 'default',
  importance: Notifications.AndroidImportance.MAX,
});

// Minta izin, lalu ambil token
const { status } = await Notifications.requestPermissionsAsync();
const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
const expoPushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
// -> "ExponentPushToken[...]" — simpan token ini di server
```

Listener: `Notifications.addNotificationReceivedListener(...)` (foreground) dan `Notifications.addNotificationResponseReceivedListener(...)` (tap).

**Server — kirim push:**

```
POST https://exp.host/--/api/v2/push/send
Content-Type: application/json
```

Body:

```json
{
  "to": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
  "sound": "default",
  "title": "Pool lolos screening!",
  "body": "TWO/SOL lolos semua aturan",
  "data": { "pool": "TWO/SOL" }
}
```

- **Tidak butuh FCM key di server pengirim** — server cukup POST ke endpoint Expo di atas dengan Expo push token. Expo yang meneruskan ke FCM/APNs.
- **TAPI untuk Android, kredensial FCM V1 tetap wajib di sisi proyek Expo** (bukan di request kirim): buat Firebase project → generate service account key (JSON) → upload ke Expo via `eas credentials` → Android → Google Service Account → "Manage your Google Service Account Key for Push Notifications (FCM V1)"; plus `google-services.json` di root project dan `android.googleServicesFile` di app.json. Tanpa ini, push Android tidak jalan. Sumber: https://docs.expo.dev/push-notifications/fcm-credentials/
- Limit layanan Expo Push (per panduan 2026): gratis, ~600 notifikasi/detik per project, tanpa SLA. Cek receipt ~15 menit kemudian; hapus token yang mengembalikan `DeviceNotRegistered`.
- **Push TIDAK jalan di Expo Go (Android, SDK 53+)** — butuh development build di device/emulator dengan Google Play services.
- Sumber utama: https://docs.expo.dev/push-notifications/push-notifications-setup/

---

## 4. EAS Build (fallback build APK)

- **Butuh akun Expo? YA** — gratis, daftar di expo.dev/signup; login via `eas login`. `eas.json` dibuat dengan `eas build:configure`.
- **Free tier (resmi, https://expo.dev/pricing, dicek 2026-12-10):** $0/bulan — **15 build Android + 15 build iOS per bulan**, antrean low-priority (bisa tunggu 90+ menit di jam sibuk), timeout build 45 menit, 5 concurrency (maks 1 macOS), 25 project. Tidak ada overage charge di Free (habis = berhenti).
- **Berbayar:** Starter $19/bln + usage ($45 kredit build), Production $199/bln + usage ($225 kredit). Di luar kredit: Android $1 (medium) / $2 (large) per build.
- **Bisa build app dengan native module MWA? YA** — justru itu jalurnya. EAS Build meng-compile native code (bukan Expo Go). Template `expo-kit-wallet` adalah development-client app; build dengan profil `development` (developmentClient: true) menghasilkan APK yang bisa diinstal di emulator/device.
- **Perintah APK:**

```bash
eas build --platform android --profile development   # dev build (APK)
eas build -p android --profile preview               # preview/internal, tambah "android": { "buildType": "apk" } di eas.json
```

Default Android EAS = AAB (untuk Play Store, tidak bisa diinstal langsung). Untuk APK, set di `eas.json`: `"android": { "buildType": "apk" }` pada profil, atau pakai profil `development` (developmentClient: true → APK). Install hasil build: `eas build:run -p android`.
- Alternatif gratis tanpa antrean cloud: `eas build --local` (build di mesin sendiri, tetap butuh login Expo) atau `npx expo run:android` (butuh Android SDK lokal).
- Sumber: https://docs.expo.dev/build-reference/apk/, https://docs.expo.dev/tutorial/eas/android-development-build/, https://expo.dev/pricing

---

## 5. Pola kode minimal MWA connect + sign di Expo

Sumber: https://docs.solanamobile.com/get-started/react-native/invoke-mwa-sessions-directly (MWA 2.0, current).

**Jalur yang dipakai template `expo-kit-wallet` (direkomendasikan, @solana/kit + @wallet-ui/react-native-kit):**

```tsx
import {
  type AppIdentity,
  createSolanaDevnet,        // atau createSolanaMainnet
  MobileWalletProvider,
} from '@wallet-ui/react-native-kit';

// Provider (bungkus app; QueryClientProvider dari @tanstack/react-query di atasnya)
const identity: AppIdentity = { name: 'Pocket Scout', uri: 'https://pocket-scout...' };
const cluster = createSolanaDevnet({ url: 'https://api.devnet.solana.com' });
<MobileWalletProvider cluster={cluster} identity={identity}>{/* app */}</MobileWalletProvider>

// Di komponen:
import { useMobileWallet } from '@wallet-ui/react-native-kit';
const { account, connect, disconnect, signMessages, sendTransactions, client } = useMobileWallet();

await connect();                                   // buka wallet picker -> authorize
const signature = await signMessages(new TextEncoder().encode('hello')); // Uint8Array
const sig = await sendTransactions([instruction]); // kirim tx (sign + send)
await disconnect();
```

**Jalur low-level (tanpa @wallet-ui, langsung protocol wrapper):**

```ts
import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol-kit'; // untuk @solana/kit
// (varian web3.js: '@solana-mobile/mobile-wallet-adapter-protocol-web3js')

const APP_IDENTITY = { name: 'Pocket Scout', uri: 'https://...', icon: 'favicon.ico' };

await transact(async (wallet) => {
  const { accounts, auth_token } = await wallet.authorize({
    identity: APP_IDENTITY,
    chain: 'solana:devnet', // atau 'solana:mainnet-beta'
  });
  const signed = await wallet.signMessages({
    addresses: [accounts[0].address],
    payloads: [new TextEncoder().encode('hello')],
  });
  const sigs = await wallet.signAndSendTransactions({ transactions: [tx] });
  // atau: wallet.signTransactions({ transactions: [tx] }) — sign saja, submit sendiri via RPC
});
```

- `authorize` = connect; hasilnya `accounts`, `auth_token` (untuk re-authorize diam-diam di sesi berikut), `wallet_uri_base`. `deauthorize` = disconnect.
- SIWS (Sign In With Solana): tambah `sign_in_payload` di `authorize` — gabung authorize + sign message, hasil `sign_in_result` bisa diverifikasi dengan `verifySignIn` dari `@solana/wallet-standard-util`.
- Dependensi inti: `@solana-mobile/mobile-wallet-adapter-protocol` (core), `@solana-mobile/mobile-wallet-adapter-protocol-kit` (wrapper @solana/kit, preferred), atau `-web3js` (wrapper @solana/web3.js).

---

## Risiko / hal yang harus diputuskan saat build

1. **Expo Go tidak bisa untuk MWA maupun push** — semua testing butuh development build (EAS atau lokal).
2. **Push Android butuh Firebase project + FCM V1 service account** — langkah akun yang harus dibuat sekali (bukan kode).
3. **Free EAS: 15 build Android/bulan, antrean lambat** — hemat build; untuk iterasi cepat pakai `eas build --local` / `npx expo run:android` kalau ada Android SDK.
4. **Key CoinGecko TIDAK boleh di APK** — tetap di server/proxy (sudah jadi syarat brief).
5. **Fake wallet v1 = MWA 2.0**; pastikan template & library yang dipakai juga MWA 2.0 (template `expo-kit-wallet` current sudah).
