# i-tutor — Confidence in learning

Standalone, offline-first **i-tutor** application built with zero external internet dependencies.

## Brand Palette
- **Warm Alabaster Cream:** `#EDE5DA` / `#F6F1E7`
- **Matte Obsidian Charcoal:** `#1E1F1D`
- **Sunburst Gold:** `#F2B728`
- **Burnished 3D Gold:** `#B57A0D`

## Run Locally
```bash
npm start
```

## Message notifications
- Open **My Account → Notifications & Sounds**. Enable **Notify me when the app is closed**, then grant browser permission. Setup is per account/device, opt-in, and requires an active account and an internet connection.
- On **iPhone/iPad (iOS 16.4+)**, first use Safari → Share → Add to Home Screen, then open the installed app to enable push. Supported Android/desktop browsers can subscribe directly on HTTPS. OS/browser restrictions, force-stopping the browser, Silent Mode and Do Not Disturb may delay or suppress notifications; they are not guaranteed instant.
- New saved messages trigger **Web Push from the server**. The service worker can display notifications with no open page or polling. Notification taps open Messages; the user must sign in to read their conversations. No message body or sender name is sent to the push provider or displayed on the lock screen.
- In-app alerts have a short two-note chime, enabled after a tap/key press. Use **Test sound** to check volume. **Closed-app sounds are controlled by the operating system**, not Web Audio. Sound-off preferences are included in push delivery.
- Sign-out revokes the browser subscription first, even offline. Switching accounts requires opting in again. Turning off alerts also removes the device subscription. Expired provider endpoints are removed automatically on 404/410 responses.
- Push targets active, eligible room recipients, never the sender. Atomic server-side claims prevent duplicate alerts when the offline send queue retries. Push-provider errors do not undo a saved chat message. Delivery is best effort: temporary provider failures release the claim for a future resend, but there is no scheduled retry worker, delivery receipt, or exactly-once guarantee.
- While visible, chats poll every 1.5 seconds, other views every 5 seconds, plus network time. Hidden tabs may poll every 15 seconds when allowed. Push itself does not need these timers.
- Polls are conditional: the client sends `If-None-Match` with the last snapshot ETag and an unchanged snapshot answers `304 Not Modified`, so idle polling costs no payload. Heartbeat (`?heartbeat=1`) and write (`POST /api/sync`) requests stay unconditional.

### Push server configuration
1. Apply `supabase/migrations/20261126_web_push.sql` to the app's Supabase project. Both tables have RLS enabled and no browser access; only the server service role can read/write subscriptions and delivery claims.
2. Generate VAPID signing keys with `node scripts/generate-push-keys.mjs`. This creates **git-ignored `.env.push`** without printing private material. It refuses to overwrite existing keys. Store the key pair durably; rotating it requires devices to re-subscribe.
3. Configure Vercel production variables: `VAPID_PUBLIC_KEY`, **`VAPID_PRIVATE_KEY` (sensitive)**, `VAPID_SUBJECT` (an HTTPS contact URL or `mailto:` address), and `PUSH_APP_ORIGIN` (the canonical HTTPS app origin). Existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are required. Never expose the private/service-role keys in public assets. Deploy the code after configuring variables.
4. Preview deployments deliberately do not share production push credentials. For a push-enabled staging environment, use its own keys/origin. `/api/push/config` returns only readiness and the public VAPID key; an unconfigured server explains that push setup is pending rather than pretending registration succeeded.
5. Real-device acceptance test: sign in on two devices, enable push on the recipient, close its app/tab, send a message from the other device, verify the OS notification, tap it to open Messages. Verify muting, disabling, and signing out stop the corresponding alerts. Sending from an old deployment without this push integration does not trigger push.

Subscription registration uses the current secure server session; account passwords are never sent to or stored in the push tables.

## Message thread menu

- The room header menu includes group/chat info, shared media, in-chat search, notification mute, per-chat colour themes, saved chats, export, and shortcuts to Quick access. **Clear chat** hides existing history only in the current account's local workspace; it never deletes shared messages. Export downloads visible message text and attachment names, not the attachment binaries.
- **Mute notifications** and **Leave group** are stored per member on the server. Leaving hides the group and prevents further room access for that member, while preserving the room and history for everyone else. Muted rooms are excluded from foreground and closed-app message alerts.
- Before deploying this version with Supabase, apply `supabase/migrations/20261217_group_chat_preferences.sql` to add the room creator and per-member preference fields. The migration does not grant browser access or change room/message ownership.
- **Report** opens an email draft to the configured i-tutor contact. It includes the selected reason and group/chat identifiers, but does not attach message text or media; the user must review and send it.

Run `npm test` for authentication, role authorization, sync/retry, recipient filtering, duplicate prevention, endpoint validation, preferences, progress calculations, exports, and closed-window service-worker regression tests. Push-provider/network behaviour is mocked in automated tests; real phone delivery still needs the acceptance test above.

## Secure accounts

- Passwords are verified only by the server and stored as adaptive bcrypt hashes. Password fields and hashes are never included in sync snapshots, offline backups, push records, or bundled Android assets.
- Successful sign-in creates an opaque, revocable 30-day session. Signing out revokes that session, removes cached private workspace data and private media from the device, and keeps public tuition information available.
- The sync, upload and presence APIs require a valid session. Server-side role policies prevent students or parents from impersonating another sender, editing other accounts, changing fees, or performing staff actions.
- Public visitors receive only public tuition/contact data. Account applications and enquiries use narrow public endpoints instead of the private sync API.
- The first sign-in requires internet access. Once signed in, the cached workspace remains usable offline; queued changes sync after reconnection. The app refuses to sign out while unsynced changes remain so work is not silently lost.
- Admissions/Admin can issue a one-time temporary password. Users can replace it from **My Account → Password & Security**, which revokes their other sessions.

This remains the app's own email/password system backed by Supabase; it does not use Google sign-in.

## Progress & reminders

The **Progress & Reminders** centre combines graded assignment marks, attendance, outstanding homework and the next scheduled class. It provides subject averages, strongest/focus subject highlights, recent mark trends, an explainable recommended next step, a downloadable weekly report, and a free `.ics` calendar with one-day homework and two-hour class reminders. Parents see their linked child; teachers see students in their subjects; Admissions/Admin can select any active student.

## Secure QR attendance

- Open **Notices & Attendance → Attendance**. Staff can start either a **Normal school** session or an **i-tutor lesson** session; those record types remain distinct in Supabase and in the interface.
- The host QR is HMAC-signed and rotates every 15 seconds. Only the current, unexpired database challenge is accepted. Learner identity comes from the signed-in server session, and a database uniqueness constraint rejects a second check-in for the same learner/session.
- A successful learner scan is stored immediately as **pending**. It does not count as presence until authorised staff see the learner and tap **See learner · Confirm**. This physical check is what prevents a remotely shared live screenshot from becoming verified attendance; an image itself cannot be made impossible to photograph.
- Linked parents see pending, confirmed or rejected state through the same authenticated attendance API. Confirmed check-ins are also mirrored into the established attendance collection for progress reporting. Scan, rotation, confirmation, rejection and closure events remain in a security audit trail.
- Apply the three `supabase/migrations/2026121406*_qr_attendance*.sql` migrations before deploying. The QR tables use RLS and grant no browser access; the service role has only the minimum reads/inserts and can append but cannot rewrite/delete audit events. The server uses `ATTENDANCE_QR_SECRET` when configured, or the existing `SUPABASE_SERVICE_ROLE_KEY` as a server-only signing fallback. Never put either secret in browser or Android assets.
- QR check-in requires a live connection so the database can reject expired/replayed codes atomically. Learners can use the rear camera, choose a current QR photo, or paste output from another scanner. The Android manifest includes optional camera permission; devices without a camera can use the fallback.

## Appearance, accessibility & caching

- **Theme**: the app follows the device's light/dark preference (`prefers-color-scheme`) until the user taps **Night** or **Light**, which pins an explicit choice. The choice is stored per session; clearing it returns to the system preference.
- **Keyboard focus**: every interactive control shows a visible gold focus ring on `:focus-visible`.
- **Landscape phones**: a short-viewport landscape rule compacts the top bar, tab bar and splash so rotating a phone keeps the layout usable. Tablet/desktop rails use `clamp()` so they shrink with the viewport instead of overflowing.
- **Caching**: CSS/JS/images/vendor files are served `Cache-Control: public, max-age=31536000, immutable`; `index.html` and `sw.js` are served `no-cache` so a deploy reaches clients. Asset query strings (`?v=39`) and the service-worker cache name are bumped together on release.

## Android app

The native Android project is in `android/`, with bundled offline web assets and live HTTPS API sync. See **[Android build and installation guide](docs/ANDROID.md)** for APK downloads, local builds, device checks, and native-push/Play Store limitations.

```sh
npm run android:sync  # build and copy mobile web assets
npm run android:open  # open Android Studio
```

## Extra pages in this repo

- `index.html` — standalone Liquid Glass landing page for iTutor (served only when the repo is deployed as a plain static site; the app itself is served from `public/`).
- `sweetie.html` — the original 🎀 Sweetie voice-assistant demo that lived in this repo before the app.
