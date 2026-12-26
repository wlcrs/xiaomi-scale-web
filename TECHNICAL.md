# Technical Architecture & Developer Guide

This document covers local development, protocol implementation, body-composition calculation bounds, local storage layout, and security tradeoffs for **S400 Scale** (`xiaomi-scale-web`). For user-facing guides and feature documentation, see [README.md](README.md) or the `/docs` route on the live site.

---

## Local development and deployment

Use **Node.js 22.18+**, **24+**, or **26+** (the automated test suite uses Node's built-in TypeScript execution via `node --test test/*.test.ts`):

```sh
npm ci
npm run dev
npm test
npm run check
npm run build
npm run preview
```

Deploy the contents of `build/` (produced by `@sveltejs/adapter-static`) to a trusted HTTPS static host. For a project site served under a subpath such as `/xiaomi-scale-web/`, build with:

```sh
BASE_PATH=/xiaomi-scale-web npm run build
```

`localhost` is also treated as a secure context by browsers; a phone accessing plain HTTP over a LAN IP is not, and Web Bluetooth will be unavailable there.

### PWA & service worker caching

After an online visit, [src/service-worker.ts](src/service-worker.ts) caches the app shell, prerendered routes, immutable build chunks, and static assets under a versioned cache keyed by the resolved app root.

- Installation does not grant persistent Bluetooth permissions, and the service worker cannot scan or connect in the background.
- Updates are downloaded in the background and activate after existing tabs for the origin are closed.

---

## Scale protocols and connection paths

When a device is selected via `navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [0xfe95, 0x181b, 0x181d] })`, the app restores permission on subsequent visits via `navigator.bluetooth.getDevices()` and selects a protocol handler based on the advertised device name (`scaleModel()` in [src/lib/core/mi-scale.ts](src/lib/core/mi-scale.ts)) and available GATT services.

While open, [src/lib/core/scale-controller.ts](src/lib/core/scale-controller.ts) retries transient disconnects with exponential backoff (up to 30 s for S400, 30 s fixed for other scales). Authentication failures (such as a wrong S400 token) stop automatic retries until credentials are updated in **Settings**.

### Xiaomi Scale S400 / S400 Pro (`0xFE95`)

- **Authentication & framing:** Implements Mi Home v2 login and CMTP/MIoT framing ([src/lib/core/protocol.ts](src/lib/core/protocol.ts)). HKDF and HMAC run via Web Crypto; AES-CCM (with a 4-byte authentication tag) uses SJCL because Web Crypto does not expose AES-CCM.
- **Credentials:** Live login requires the scale's **12-byte TOKEN** (24 hex characters), not its 16-byte BLE key / bind key. Note that tools such as Xiaomi Cloud Tokens Extractor may surface a separate `TOKEN` field that is not the 12-byte login token for every unit. An HMAC mismatch during handshake means the token did not authenticate the device (check account/region or re-extract after reset/re-pairing); timeouts or missing services do not establish that a token is wrong.
- **Live frames & completion:** Only a final scale frame (`type: "final"`) is saved as a completed measurement. Zero-weight live frames are ignored so stepping off does not reopen the live overlay. A disconnect or timeout without a final frame marks the reading incomplete.
- **Live preview stages:** After a final S400 frame, [LiveExperience.svelte](src/lib/LiveExperience.svelte) previews any available body-fat estimate and heart rate (`liveResultStages()` in [src/lib/metrics.ts](src/lib/metrics.ts)) before opening [Results.svelte](src/lib/Results.svelte). The current S400 live decoder does not emit heart rate in live packets, and body-fat previews require a matching local profile and valid impedance readings; missing stages are skipped.
- **Clock, profile sync, offline history, and modes:** On connect, the controller syncs the scale clock, reads scale status (battery, unit, heart rate toggle, work mode), fetches offline historical weigh-ins, and reconciles local profiles that have a `scaleProfileId` (`0–255`) against `siid 6` without silently overwriting mismatched slots. Supported S400 work modes are `normal`, `visitor`, `once`, `baby`, and `balance`.

### Mi Body Composition Scale 2 & Mi Smart Scale 2 (`0x181B` / `0x181D`)

- **Mi Body Composition Scale 2 (`XMTZC05HM` / `MIBFS`):** First attempts an active GATT connection and subscribes to the vendor live characteristic. If no live frames arrive within 30 seconds or GATT is unavailable, it falls back to `watchAdvertisements` on service `0x181B`.
- **Mi Smart Scale 2 (`XMTZC04HM` / `MI SCALE2`):** Attempts standard GATT (`0x181D`) and falls back to `watchAdvertisements` if GATT is unavailable or no supported measurement arrives within 30 seconds.
- **Impedance wait & session identity:** Neither scale requires a token or key. For body-composition frames, [createMiSession()](src/lib/core/mi-scale.ts) waits up to 8 seconds after a stable weight for impedance, or saves on step-off; late impedance during the same active session updates the existing record. Weight-only scales save as soon as weight is stable. Records remain unassigned (`personId: null`) because these frames do not carry a profile ID. Session IDs are local to the active listening session, so restarting the app while a scale is still broadcasting can create a duplicate record.

### Standard Bluetooth SIG GATT (`0x181D` / `0x181B`)

- [src/lib/core/gatt-scale.ts](src/lib/core/gatt-scale.ts) subscribes to Weight Measurement (`0x2A9D`) and Body Composition Measurement (`0x2A9C`) notifications when present. These emit completed measurements rather than live stabilization streams.
- Only weight and impedance are imported from standard GATT frames; other body-composition fields reported by third-party scales are not imported.
- A composition frame without weight is combined with a weight frame only when both carry valid matching timestamps and user IDs.
- Untimestamped repeated identical readings within 15 seconds are deduplicated as one reading; separate untimestamped weight and composition frames are not combined and appear as separate records.
- Timestamped readings more than 10 minutes from the browser clock, as well as invalid timestamps, are rejected with a diagnostic rather than imported.
- Scales requiring vendor-specific pairing or consent outside standard Web Bluetooth GATT are not supported through this generic path.

### Mijia Scale S800 & `0xFE95` broadcast fallback

- **Broadcast fallback:** When there is no active S400 GATT session, the controller listens for advertisements when `watchAdvertisements` is supported (some browsers require an experimental flag or a user gesture; retrying GATT may pause fallback listening until a new advertisement arrives). Matching S400 broadcast fragments are combined by `(deviceId, scaleProfileId, timestamp)` when `timestamp` is a positive integer ([src/lib/core/broadcast.ts](src/lib/core/broadcast.ts)).
- **Encrypted MiBeacon (`0xFE95`):** Decrypted with the 16-byte BLE key (`bleKey`) using AES-CCM. The 6-byte MAC address is learned automatically from advertisements carrying the MAC flag (`0x10`), or read from **Settings → Advanced** when omitted by the advertisement or browser picker (the advertised Bluetooth name suffix is not the full MAC; switching to a different scale clears the saved manual MAC).
- **Mijia S800 (`0x51e2` / `0x4e16`):** S800 GATT measurements are not implemented. Decryption requires the BLE key and `watchAdvertisements`; decoded weights are displayed in the live card without claiming stabilization and are not saved because the broadcast lacks a session identity.
- **Other `0xFE95` scales:** Service UUID `0xFE95` does not identify a single live GATT protocol. The authenticated GATT state machine is specific to the S400 family and refuses unknown Mi Home GATT protocols.

---

## Body composition calculations and validation

Body composition formulas in [src/lib/core/body-composition.ts](src/lib/core/body-composition.ts) are adapted from [BodyMiScale](https://github.com/dckiller51/bodymiscale/tree/a745a61cc15cde4945107ab7ef459ffdda30f33c), with Xiaomi Home formulas contributed by RX14.

- **Calculation modes:**
  - `xiaomi_home` — **Xiaomi Home S400** (dual-frequency)
  - `s400` — **S400 scientific** (dual-frequency)
  - `xiaomi` — **Xiaomi / Zepp Life** (single-frequency)
  - `science` — **Scientific** (single-frequency)
- **Impedance frequency assignment:** When two valid impedances are present in the same session, the larger value is treated as 50 kHz (`impedanceLow`) and the smaller value as 250 kHz (`impedance`). Dual-frequency modes require both valid readings from the same session; missing values are never substituted. Weight-only metrics (such as BMI and ideal weight) are still shown when impedance is absent or ignored.
- **Supported input ranges:**
  - Weight: `10–200 kg`
  - Impedance: `50–3000 Ω`
  - Height: `50–220 cm`
  - Age: `6–100 years` (evaluated on the measurement date `receivedAt`, so historical recalculations use the user's age on that day)
- Note: Xiaomi Home firmware may smooth impedance values across measurements, so results can differ slightly from the official mobile app.

---

## Local storage, backups, and security model

All state is persisted **unencrypted in browser `localStorage`** via [src/lib/core/local-data.ts](src/lib/core/local-data.ts):

- `s400.data.v1` — Profiles (`profiles`), active selection (`selectedId`), and measurement history (`history`).
- `s400.setup.v1` — Selected scale (`deviceId`, `deviceName`, and `imported` flag for cross-browser backup reconciliation).
- `s400.credentials.v1` — Scale `token`, `bleKey`, and optional `mac`.
- `s400.profile.v1` — Legacy single-profile key, automatically migrated on first load to a profile named `You` without guessing a `scaleProfileId`.

Security & privacy considerations:
- Any script running on the same origin, anyone with access to the browser profile, or an XSS flaw can read `localStorage`; subpaths on the same origin share storage (`localStorage` is scoped by origin, not path). Deploy on a trusted, dedicated origin.
- **Forget keys** deletes `s400.credentials.v1` only; profiles and measurement history have separate deletion controls.
- Full JSON backups (`createBackup` / `parseBackup`) include profiles, history, setup metadata, and credentials in unencrypted JSON. When a backup is imported into another browser, `setup.imported = true` allows linking the new browser's Web Bluetooth `device.id` to existing records via `reconcileDeviceId()`.
- Storage write errors (including quota exceeded) and corrupt JSON payloads are surfaced directly rather than silently discarded. Diagnostics and traffic logs omit credentials.

---

## Automated testing

The test suite (`npm test`) runs under Node's native test runner using synthetic BLE frames, mock Web Bluetooth devices/characteristics, and pinned reference vectors from BodyMiScale:

```sh
npm test
```

Physical Bluetooth behavior (radio availability, browser picker behavior, `watchAdvertisements` permissions, and scale sleep/wake timing) should still be verified directly against target hardware and browsers.

---

## Credits and licenses

- S400 login, CMTP/MIoT framing, and payload decoding are based on `xiaomi-s400-live` (Apache-2.0; see [LICENSE](LICENSE)).
- AES-CCM decryption uses the [Stanford Javascript Crypto Library (sjcl)](https://github.com/bitwiseshiftleft/sjcl) npm package (BSD 2-Clause or GPL-2.0-only; see [SJCL-LICENSE.txt](SJCL-LICENSE.txt)).
- MiBeacon and S400/S800 broadcast decoding is based on [xiaomi-ble](https://github.com/Bluetooth-Devices/xiaomi-ble) and [bleparser](https://github.com/Ernst79/bleparser) (see [BLEPARSER-LICENSE.txt](BLEPARSER-LICENSE.txt)).
- Body-composition formulas are adapted from [BodyMiScale](https://github.com/dckiller51/bodymiscale) at commit `a745a61cc15cde4945107ab7ef459ffdda30f33c` (Apache-2.0; see [LICENSE](LICENSE)); Xiaomi Home formulas were contributed by RX14.
