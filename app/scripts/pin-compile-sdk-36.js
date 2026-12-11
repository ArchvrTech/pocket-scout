// Pin compileSdk 36 in the React Native version catalog — ONLY when the
// Android SDK has no API 37 platform installed.
// RN 0.88's catalog defaults to compileSdk 37, but Google had not released
// Android platform 37 when this was written, so a clean LOCAL build fails
// with "License for package Android SDK Platform 37.0 not accepted"
// (local SDK tops out at android-36).
// EAS build workers DO ship platforms;android-37.0, and Expo SDK 58 modules
// require compiling against API 37 (their AAR metadata check fails the
// build when compiled against android-36). So on a machine that HAS
// android-37, the pin must NOT apply. NOTE: since API 36.1, Google ships
// platforms with a MINOR version — the API 37 package is
// `platforms;android-37.0` (dir `platforms/android-37.0`), NOT
// `platforms;android-37` (that package does not exist).
// NOTE: do NOT rely on ANDROID_HOME alone — EAS runs `npm ci` in a phase
// whose env may not carry it. Check every known SDK location instead.
// Runs as `postinstall` so the pin survives `npm install` (and EAS builds).
// See also app/android/build.gradle (rootProject.ext.compileSdkVersion = 36,
// local-only: EAS prebuild regenerates android/ from the template).
// Safe to run repeatedly; no-ops when already pinned or catalog missing.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const catalog = path.join(__dirname, '..', 'node_modules', 'react-native', 'gradle', 'libs.versions.toml');

// Candidate SDK locations, in order. The first one that exists wins.
const candidates = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  '/home/expo/Android/Sdk', // EAS build worker default
  path.join(os.homedir(), 'Android', 'Sdk'),
  '/opt/android-sdk',
  '/usr/lib/android-sdk',
].filter(Boolean);

let sdkWith37 = '';
for (const dir of candidates) {
  for (const apiDir of ['android-37.0', 'android-37']) {
    if (fs.existsSync(path.join(dir, 'platforms', apiDir, 'android.jar'))) {
      sdkWith37 = path.join(dir, 'platforms', apiDir);
      break;
    }
  }
  if (sdkWith37) break;
}
if (sdkWith37) {
  console.log(`[pin-sdk36] Android API 37 detected in SDK (${sdkWith37}), leaving compileSdk 37.`);
  process.exit(0);
}

let text;
try {
  text = fs.readFileSync(catalog, 'utf8');
} catch {
  console.warn('[pin-sdk36] catalog not found, skipping:', catalog);
  process.exit(0);
}
if (/compileSdk\s*=\s*"36"/.test(text)) {
  console.log('[pin-sdk36] compileSdk already 36, nothing to do.');
  process.exit(0);
}
const next = text.replace(/compileSdk\s*=\s*"37"/, 'compileSdk = "36"');
if (next === text) {
  console.warn('[pin-sdk36] no compileSdk = "37" found, nothing changed.');
  process.exit(0);
}
fs.writeFileSync(catalog, next);
console.log('[pin-sdk36] pinned compileSdk to 36 in libs.versions.toml');
