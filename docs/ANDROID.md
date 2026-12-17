# i-tutor Android

A Capacitor Android application that bundles the i-tutor UI and offline learning assets. It installs as an APK and runs offline; its screens are HTML/CSS/JS rendered inside an embedded Android WebView rather than native Android views.

## Current scope

- App name: **i-tutor**. Application ID: **`app.itutor.academy`** (confirm this before Play Store/Firebase registration).
- Minimum Android: **7.0 / API 24**, with an up-to-date Android System WebView. Target/compile SDK: **36**.
- The app launches from bundled HTML/CSS/JS, sample homework, icons and PDF reader assets, including when offline. Existing localStorage/IndexedDB data and offline outbox stay on the device. Cloud data must be synced at least once before it is available offline.
- Only `/api/*` requests are routed to **https://i-tutor-alpha.vercel.app**. Bundled assets remain local and signed storage uploads retain their original URL. Local development servers are not required on the phone.
- Native Android Back returns from a mobile chat thread, then to the hub, then minimizes the app. Resuming the app requests a fresh sync.
- Pinch-to-zoom is disabled in the installed app using both Android WebView settings and an APK-only viewport that prevents page scaling; the website/PWA source remains unchanged and zoomable for accessibility.
- Branded launcher icons and splash screen are included. Android backup and cleartext network traffic are disabled. The app requests Internet, camera for attendance QR scanning, and Android package-install permission for its in-app updater; Android’s picker handles selected files.
- The website's service worker is deliberately not registered in the native app. Assets are included in the APK instead.

### Important: notifications

In-app message banners and sounds work while the app is open and syncing. **Closed-app push in this APK is not yet available.** Android WebView does not inherit browser Web Push subscriptions. The native notification checkbox is disabled with an explanation rather than pretending registration succeeded.

Native push needs a Firebase project/Android app registered with `app.itutor.academy`, the Firebase client configuration (`android/app/google-services.json`), native FCM registration/token lifecycle integration, and a server-side FCM sender with securely managed credentials and recipient authorization. None of those private credentials belong in Git or chat. The existing website's closed-app Web Push remains available independently.

## Build an installable APK

### GitHub Actions (no local Android SDK needed)

The **Android APK** workflow runs when Android/app code is pushed to this session branch. It installs Node 22, Java 21 and Android SDK 36, runs automated tests, syncs bundled assets and runs Gradle `assembleRelease`. The resulting APK is non-debuggable and uses the stable signing key. CI verifies the package ID, version, debuggable flag and signing certificate before uploading.

1. Open the repository's **Actions → Android APK** workflow.
2. Open a successful run for the desired commit.
3. Download **`itutor-android-release-<run number>`** from Artifacts (GitHub sign-in may be needed).
4. Unzip it and copy `app-release.apk` to your Android phone.
5. Open the APK, allow installation from that browser/file manager if Android asks, then launch **i-tutor**.

Artifacts expire after 14 days. The signed release APK is not automatically approved by Huawei AppGallery or Google Play. A non-debuggable build is a sensible security baseline, but only the store or device security provider can explain or remove its warning. Never tell users to ignore a security warning without investigating it.

### Updating the installed app WITHOUT losing your data

There are two different ways to update; pick the one that matches what you installed.

### If you installed the APK (from GitHub Actions)

Android only installs a new APK **over** an existing app when three things match:

1. **Same application ID** — `app.itutor.academy` (already fixed in `build.gradle`).
2. **A higher `versionCode`** — the workflow now passes `-PversionCode=<run number>` so every new build is higher than the last.
3. **Same signing key** — a debug build from a *fresh* CI runner gets a *new* random key, so Android refuses to update and asks you to uninstall (which deletes local data). The project therefore ships a stable signing key, **encrypted**, at `android/signing/itutor-keystore.enc` (AES-256-CBC/PBKDF2; safe to keep in git — it cannot be used without the password).

To turn it on, add **one** GitHub repository secret (Settings → Secrets and variables → Actions → *New repository secret*):

| Secret | Value |
|---|---|
| `ITUTOR_KEYSTORE_PASSWORD` | the keystore password (in `SIGNING-SECRETS.txt` / your password manager) |

That's it — no base64 blob to paste. On every build the workflow unlocks the key with that password:
- Run summary shows `SIGNING=stable (in-place updates enabled)` → the APK installs over the previous build and **your local data is preserved**.
- If the password secret is missing you get a clear error in the build log; if it's wrong the build stops with "ITUTOR_KEYSTORE_PASSWORD is wrong".

Key alias is `itutor`, key password equals the store password. Back up the password (and the original `android/itutor-release.p12`, git-ignored) in a password manager — without them you can never update the installed app without uninstalling.

> One subtlety: the very first *signed* build will not install over the *old debug-signed* build (different key). That is a one-time uninstall. If you want to avoid it entirely, keep using the browser/PWA version for day-to-day use and treat the APK as a test build.

### If you use the website / home-screen PWA (i-tutor-alpha.vercel.app)

Just deploy — no reinstall at all. The service worker serves the new version automatically:
- `index.html` and `sw.js` are sent `no-cache`, so the browser picks up a deploy immediately.
- The asset query strings (`?v=46`) and the SW cache name (`itutor-standalone-v46`) are bumped together on release, so stale CSS/JS is never served from cache.
- Local data lives in the browser and is unaffected by a deploy.

### Side-by-side test build (optional)

To keep your current installed app untouched while trying a new build, a second application ID can be built without replacing the first. Change `applicationId` (e.g. `app.itutor.academy.test`) in a throwaway branch/workflow input — the two apps install side by side and neither overwrites the other.

## Android Studio / local build

Install Node **22+**, Java **21**, and Android Studio with SDK platform **36** and Build Tools **36.0.0**. Set `ANDROID_HOME` or configure the SDK location in Android Studio. Then:

```sh
npm ci
npm test
npm run android:sync
npm run android:open
```

Use Android Studio's Run button for a connected device/emulator. To build directly on macOS/Linux:

```sh
npm run android:apk
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

On Windows, run `npm run android:sync`, then `cd android` and `gradlew.bat assembleDebug`.

`mobile-www/`, copied Android web assets, Gradle outputs, SDK paths, Firebase configuration, and signing keys are ignored by Git. `npm run android:sync` recreates generated assets. Do not commit APK/AAB files or secrets.

To target a separate HTTPS backend, set `ITUTOR_API_ORIGIN` when running `npm run android:sync`. The value must be an HTTPS origin with no path/trailing slash. It is public build configuration, never a secret. The default is the live i-tutor API; test accounts/actions will therefore affect the live workspace. Use a staging deployment for destructive tests.

## Device acceptance checklist

- Install and launch; confirm the branded icon and standalone app (no browser URL bar).
- Sign in with your existing account while online; verify subjects, messages and homework match the website.
- Exchange messages with an account in the website, including attachments and edits.
- Open a sample PDF/photo/video, then reopen cached content in airplane mode.
- Queue a message offline, restart the app, reconnect, and verify it syncs exactly once.
- Check Android Back, keyboard, edge-to-edge layout and resume sync.
- Verify sign-out, role restrictions and account switching; do not assume browser push works in the APK.

The build workflow compiles the APK but does not replace a real emulator/device test.

## Google Play release (not performed)

A production release needs your confirmed application ID, versioning, a stable upload/signing key, a Play Console developer account, privacy policy/data-safety details and a signed Android App Bundle. The repository can publish public GitHub releases when explicitly requested; it does not auto-publish to Google Play. The stable signing key is stored encrypted in the repository and requires a GitHub Actions secret. The existing custom PIN-based account/sync system also needs a security review before broader distribution; packaging the web app does not change its authentication model.

### Publishing an in-app Android update

The installed app must first contain the Android updater (install that bootstrap APK manually once). Users then open **My Account → App updates → Check for updates**, and tap **Download and install update**. The APK is downloaded by i-tutor itself, not as a ZIP. The account page shows download progress (a percentage when the server reports the size, otherwise downloaded megabytes) and then a verification status. Android may first ask the user to permit i-tutor to install apps; after returning, tap the install button again. Android always asks for installation confirmation. Do not uninstall the old app: Android verifies that the signing certificate matches and updates in place.

To release a version to **everyone**, open **Actions → Android APK → Run workflow**, choose the intended branch and select **publish**. The workflow runs tests, signs an APK with the stable key, and creates a **public GitHub release** named `itutor-android-v<run number>` with asset `i-tutor.apk`. Ordinary push builds and manual runs without publish are test builds and do not become public updates. Make sure the chosen branch contains the exact code you intend to release. An internet connection is needed to check and download updates. GitHub's public API may rate-limit requests; users can retry later. The signing password and key must remain backed up; replacing the key prevents existing installations from updating.

### Study backups, reminders and teacher dashboard

Signed-in users can open **My Account → Study backup** to save or restore their local study notes, homework drafts, checklist, confidence and exam reminders. Android opens the system file picker for saving. The file is **not encrypted**; keep it private. It deliberately excludes passwords, sessions, cloud records, messages, queued changes and cached attachments. It is not a complete device backup. Restore only accepts the same account ID, asks before replacing local study data, and never writes server records or the sync queue. Sync pending work separately before switching devices.

Students and linked parents see upcoming and overdue homework in their overview; **Progress & Reminders → Add Reminders** exports calendar events, which must be imported and depend on the phone's calendar app for alerts. Teachers and staff can open **Teacher Dashboard** to find visible ungraded submissions. Android message push requires server configuration and device testing before release; Huawei devices without Google services need a compatible alternative. Browser push remains separate.

### Google Android message push (configuration and device test required)

The branch implements opt-in message alerts via FCM. It is **not verified end to end or released**. On first opt-in the app requests notification permission and a Google token; the authenticated backend binds it to the active account. The server sends only generic, data-only message alerts to eligible recipients. The user can disable alerts or sign out to revoke the device; sign-out requires a network connection if server revocation is needed. Token rotation is refreshed when the app next opens or resumes. Delivery is best effort and depends on Android and Google Play services. Android notification channels and device settings determine sound.

CI restores `android/signing/firebase-client-config.enc` with the existing signing secret (or can use `FIREBASE_ANDROID_CONFIG`); it verifies the Firebase client belongs to `app.itutor.academy` and checks generated release resources. This file is **client configuration**, not a service-account key. The unencrypted `google-services.json` remains git-ignored. Never put private server keys in an APK or in Git.

The preferred server authentication is keyless: Vercel OIDC is exchanged for a short-lived Google Cloud token through Workload Identity Federation. Configure the pool/provider to accept only this Vercel project's production identity, bind that subject to the notification-only Google service account, and set `FCM_PROJECT_ID`, `FCM_PROJECT_NUMBER`, `FCM_SERVICE_ACCOUNT_EMAIL`, `FCM_IDENTITY_POOL_ID` and `FCM_IDENTITY_PROVIDER_ID` on Vercel. The service account needs permission to send FCM messages for the same Firebase project. A sensitive `FCM_SERVICE_ACCOUNT` JSON server credential is supported as an alternative, but must never go into source code, an APK, chat or public storage. Enable the Firebase Cloud Messaging API and required IAM federation APIs if necessary. Apply `supabase/migrations/20261214_native_push.sql` to the matching database before enabling the credential. Redeploy the server after setting it. Check `/api/native-push/config` reports enabled, then build a signed APK and verify opt-in, delivery while closed, sound, token refresh, sign-out and account switching using real Google-enabled Android devices. The config flag alone does not prove the credential is valid or delivery works. Do not publish a public APK until those tests pass.

Google FCM does not solve Huawei phones without Google services: those require a separate Huawei-compatible solution. A native iOS app requires Apple/APNs setup and a separate iOS build; supported iOS 16.4+ users may instead use website Web Push from an added Home Screen web app. Browser and native delivery must each be tested independently.
