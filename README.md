# S400 Scale

**Your Xiaomi & Bluetooth smart scale, right in the browser — 100% local, no cloud account, no mobile app required.**

[**Launch Live App →**](https://wlcrs.github.io/xiaomi-scale-web/) · [**Read User Docs →**](https://wlcrs.github.io/xiaomi-scale-web/docs) · [**Technical Guide →**](TECHNICAL.md)

![S400 Scale dashboard showing multi-person profiles, live scale connection, latest metrics with deltas, 30-day trend chart, and history table](static/screenshots/dashboard.png)

---

## Why S400 Scale?

Smart scales shouldn't require creating a cloud account or sending your health data to remote servers just to step on the scale in the morning. **S400 Scale** is an installable Progressive Web App (PWA) that connects directly from your browser to your scale over **Web Bluetooth** and computes everything locally on your device.

- **100% Private & Local-First:** Zero backend, zero analytics, zero cloud uploads. Your profiles, credentials, and weigh-in history stay in your browser.
- **Works Offline:** Install it on desktop or Android Chrome as a PWA for instant offline access.
- **Multi-Scale Support:** Full live & offline support for the **Xiaomi Scale S400 / S400 Pro**, plus support for **Mi Body Composition Scale 2**, **Mi Smart Scale 2**, **Mijia S800**, and standard Bluetooth SIG scales.

---

## Key Features

### Live Weigh-In & Celebratory Results

Step onto the scale and watch weight stabilize inside an animated ripple ring. As soon as your reading locks in, preview body fat and heart rate, confirm who weighed in (`Auto`, a family member, or `Visitor`), and explore all **25+ body composition metrics**.

| Live Weigh-In Experience | Full Measurement Breakdown |
| :---: | :---: |
| ![Live weigh-in overlay with animated ripple ring and person selector](static/screenshots/live-weighin.png) | ![Celebratory measurement details modal with expanded body composition cards](static/screenshots/results.png) |

### Interactive Gauges, Deltas & Body Type Chart

Track progress at a glance with directional trend arrows (`▲` / `▼` / `=`) on every metric card and a multi-range **Weight & Body Fat** chart (`30 d`, `90 d`, `1 year`, `All`). Hover or focus metrics like **BMI**, **Body fat**, **Visceral fat**, **Body water**, **Body score**, or **Body type** to inspect target ranges, score deductions from 100, and your position on the 11-cell **BMI × Body Fat %** matrix.

![Interactive Body Type matrix popover over the expanded dashboard metrics](static/screenshots/body-type-popover.png)

### Built for Multi-Person Households

- Create separate profiles with independent calculation methods and histories.
- Assign **scale slots (`0–255`)** on the S400 to sync user profiles automatically to the scale and auto-attribute offline weigh-ins.
- When a scale slot differs from a local profile, choose whether to update the scale, update the website, or move to another slot.
- Assign or edit **Unassigned** readings anytime, or toggle *Ignore impedance* for skewed measurements.

### Special S400 Modes

When connected to a Xiaomi Scale S400 / S400 Pro, switch directly into dedicated weigh-in modes from the dashboard:

- **Visitor** — Full guest body-composition weigh-in without saving to any profile.
- **Once** — Capture a single reading (for a guest or an item) with no profile binding.
- **Baby** — Guided two-step adult + baby difference weigh-in.
- **Balance** — Timed one-foot stability test.

![Baby mode overlay showing locked adult weight and step-by-step instructions](static/screenshots/modes-baby.png)

### Portable Backups & Full Control

Export your entire setup (profiles, scale metadata, keys, and history) as JSON to move between browsers or devices, or download any person's history as a **CSV** spreadsheet.

![Scale settings panel with credential validation and JSON backup export/import](static/screenshots/settings.png)

### Built-In Diagnostics & Bluetooth Traffic Analyzer

Inspect your scale's firmware, hardware revision, battery level, clock sync, and stored user slot—and expand live encrypted **MIoT**, **Auth**, and **MiBeacon** packets with color-coded byte slices.

![Diagnostics panel with scale info and expanded Bluetooth traffic packet inspector](static/screenshots/diagnostics.png)

---

## Supported Scales

| Scale | Live Mode | Body Composition | Offline History & Modes | Credentials Needed |
| :--- | :---: | :---: | :---: | :--- |
| **Xiaomi Scale S400 / S400 Pro** | Yes | Dual-frequency (50 & 250 kHz) | Yes (history, slot sync, Visitor/Once/Baby/Balance) | 24-char Token (live) · 32-char BLE key (broadcast fallback) |
| **Mi Body Composition Scale 2** (`XMTZC05HM` / `MIBFS`) | Yes | Single-frequency | Advertisement fallback after 30 s | None |
| **Mi Smart Scale 2** (`XMTZC04HM` / `MI SCALE2`) | Yes | Weight only | Advertisement fallback after 30 s | None |
| **Mijia Scale S800** | Broadcast | Weight only (display only) | Broadcast fallback | 32-char BLE key |
| **Standard Bluetooth SIG scales** (`0x181D` / `0x181B`) | Completed frames | Weight & impedance | — | None |

---

## Quick Start

1. Open [**S400 Scale**](https://wlcrs.github.io/xiaomi-scale-web/) in a browser that supports Web Bluetooth (**Chrome** or **Edge** on desktop, or **Chrome on Android**; Safari and Chrome on iOS do not support Web Bluetooth).
2. Create a local profile and click **Connect** after waking your scale.
3. For an **S400 / S400 Pro**, enter your 24-character login token in **Settings** (obtainable via [Xiaomi Cloud Tokens Extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor) after initial Xiaomi Home pairing), then step onto the scale.

---

## Documentation

- **User Documentation (Diátaxis):** Available directly inside the app at [**`/docs`**](https://wlcrs.github.io/xiaomi-scale-web/docs) — organized into *Tutorials*, *How-to Guides*, *Reference*, and *Explanation* sections with screenshots.
- **Technical & Developer Guide:** See [**TECHNICAL.md**](TECHNICAL.md) for local development commands, BLE/MIoT protocol details, calculation bounds, `localStorage` schema, security considerations, and license credits.
