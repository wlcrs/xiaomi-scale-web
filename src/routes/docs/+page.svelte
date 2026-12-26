<script lang="ts">
  import { asset, resolve } from "$app/paths";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Bluetooth from "@lucide/svelte/icons/bluetooth";
  import Compass from "@lucide/svelte/icons/compass";
  import FileText from "@lucide/svelte/icons/file-text";
  import Lightbulb from "@lucide/svelte/icons/lightbulb";
  import Shield from "@lucide/svelte/icons/shield";
  import Wrench from "@lucide/svelte/icons/wrench";
  import { metrics } from "../../lib/metrics.ts";
  import "../app.css";
  import "./docs.css";

  type Quadrant = "all" | "tutorials" | "howto" | "reference" | "explanation";
  let activeQuadrant = $state<Quadrant>("all");

  const metricList = Object.values(metrics);
  const show = (q: Exclude<Quadrant, "all">) => activeQuadrant === "all" || activeQuadrant === q;
</script>

<svelte:head>
  <title>Documentation · S400 Scale</title>
  <meta name="description" content="Tutorials, how-to guides, reference tables, and explanations for S400 Scale." />
</svelte:head>

<main class="app-shell">
  <header class="app-header docs-header">
    <a class="brand" href={resolve("/")}>S400 <span>scale</span></a>
    <div class="header-right">
      <a class="button small icon-btn" href={resolve("/")}><ArrowLeft size={14} /> Back to app</a>
    </div>
  </header>

  <section class="docs-hero">
    <span class="eyebrow">Documentation · Diátaxis</span>
    <h1>Everything you need to weigh in locally</h1>
    <p class="docs-lead">
      These docs follow the <strong>Diátaxis</strong> framework so you can jump straight to what you need: step-by-step tutorials to get started, task-focused how-to guides, crisp reference tables, and architectural explanations.
    </p>

    <div class="diataxis-grid">
      <button type="button" class={["quadrant-card", { active: activeQuadrant === "tutorials" }]} onclick={() => activeQuadrant = activeQuadrant === "tutorials" ? "all" : "tutorials"}>
        <span class="quadrant-tag">Learning-oriented</span>
        <span class="quadrant-top"><Compass size={16} /> Tutorials</span>
        <p>Take your first live weigh-in from scratch in a couple of minutes.</p>
      </button>
      <button type="button" class={["quadrant-card", { active: activeQuadrant === "howto" }]} onclick={() => activeQuadrant = activeQuadrant === "howto" ? "all" : "howto"}>
        <span class="quadrant-tag">Task-oriented</span>
        <span class="quadrant-top"><Wrench size={16} /> How-to Guides</span>
        <p>S400 keys, household slots, special modes, backups, and troubleshooting.</p>
      </button>
      <button type="button" class={["quadrant-card", { active: activeQuadrant === "reference" }]} onclick={() => activeQuadrant = activeQuadrant === "reference" ? "all" : "reference"}>
        <span class="quadrant-tag">Information-oriented</span>
        <span class="quadrant-top"><FileText size={16} /> Reference</span>
        <p>Supported scale models, all 25+ metrics, gauges, formulas, and browsers.</p>
      </button>
      <button type="button" class={["quadrant-card", { active: activeQuadrant === "explanation" }]} onclick={() => activeQuadrant = activeQuadrant === "explanation" ? "all" : "explanation"}>
        <span class="quadrant-tag">Understanding-oriented</span>
        <span class="quadrant-top"><Lightbulb size={16} /> Explanation</span>
        <p>Why the app is browser-only, how GATT vs broadcasts merge, and privacy tradeoffs.</p>
      </button>
    </div>

    <div class="docs-filter-bar">
      <div class="docs-filter-pills" role="group" aria-label="Filter documentation quadrant">
        <button type="button" class={["docs-pill", { active: activeQuadrant === "all" }]} onclick={() => activeQuadrant = "all"}>All sections</button>
        <button type="button" class={["docs-pill", { active: activeQuadrant === "tutorials" }]} onclick={() => activeQuadrant = "tutorials"}>Tutorials</button>
        <button type="button" class={["docs-pill", { active: activeQuadrant === "howto" }]} onclick={() => activeQuadrant = "howto"}>How-to Guides</button>
        <button type="button" class={["docs-pill", { active: activeQuadrant === "reference" }]} onclick={() => activeQuadrant = "reference"}>Reference</button>
        <button type="button" class={["docs-pill", { active: activeQuadrant === "explanation" }]} onclick={() => activeQuadrant = "explanation"}>Explanation</button>
      </div>
      <span class="hint">Need developer &amp; protocol specs? See <code>TECHNICAL.md</code> in the GitHub repo.</span>
    </div>
  </section>

  <div class="docs-layout">
    <aside class="docs-sidebar" aria-label="Documentation contents">
      {#if show("tutorials")}
        <div class="docs-toc-group">
          <h3>Tutorials</h3>
          <ul>
            <li><a href="#tutorial-first-weigh-in">Your first weigh-in</a></li>
          </ul>
        </div>
      {/if}
      {#if show("howto")}
        <div class="docs-toc-group">
          <h3>How-to Guides</h3>
          <ul>
            <li><a href="#howto-s400-credentials">Add S400 credentials</a></li>
            <li><a href="#howto-household">Multi-person &amp; scale slots</a></li>
            <li><a href="#howto-special-modes">Use S400 special modes</a></li>
            <li><a href="#howto-backup">Back up, restore &amp; edit</a></li>
            <li><a href="#howto-troubleshoot">Troubleshoot Bluetooth</a></li>
          </ul>
        </div>
      {/if}
      {#if show("reference")}
        <div class="docs-toc-group">
          <h3>Reference</h3>
          <ul>
            <li><a href="#ref-scales">Supported scales</a></li>
            <li><a href="#ref-metrics">Metrics &amp; gauges</a></li>
            <li><a href="#ref-methods">Calculation methods</a></li>
            <li><a href="#ref-browsers">Browser &amp; PWA support</a></li>
          </ul>
        </div>
      {/if}
      {#if show("explanation")}
        <div class="docs-toc-group">
          <h3>Explanation</h3>
          <ul>
            <li><a href="#exp-local-first">Why local-first?</a></li>
            <li><a href="#exp-gatt-vs-adv">GATT vs broadcasts</a></li>
            <li><a href="#exp-tokens">Token vs BLE key</a></li>
          </ul>
        </div>
      {/if}
    </aside>

    <div class="docs-content">
      {#if show("tutorials")}
        <section class="docs-section" id="tutorials">
          <div class="docs-section-head">
            <div>
              <span class="docs-badge"><Compass size={12} /> Tutorials</span>
              <h2>Getting Started</h2>
            </div>
          </div>

          <article class="docs-article" id="tutorial-first-weigh-in">
            <h3>Your first weigh-in</h3>
            <p>
              Follow this walkthrough to pair your scale and record your first body-composition measurement directly in the browser—no Xiaomi account login or mobile app sync required during weigh-ins.
            </p>

            <div class="doc-callout warn">
              <Bluetooth size={17} />
              <div>
                <strong>Before you begin:</strong> Open the site over HTTPS (or <code>localhost</code>) in a browser with Web Bluetooth—such as Chrome or Edge on desktop, or Chrome on Android. Web Bluetooth is unavailable in Safari and Chrome on iOS. Close the Mi Home app on your phone so it does not hold the scale's Bluetooth connection.
              </div>
            </div>

            <ol class="doc-steps">
              <li>
                <div>
                  <strong>Create your profile:</strong> Select the add-person button next to the profile chips and enter your name, sex used by the formulas, date of birth, height, and calculation method (<em>Xiaomi Home S400</em> is pre-selected for dual-frequency scales).
                </div>
              </li>
              <li>
                <div>
                  <strong>Wake the scale &amp; connect:</strong> Step briefly on the scale to wake its Bluetooth radio, then click <strong>Connect</strong> on the Scale card. The browser picker may list nearby Bluetooth devices without names; pick your scale (for example, <code>Xiaomi Scale S400</code>, <code>MIBFS</code>, or <code>MI SCALE2</code>).
                </div>
              </li>
              <li>
                <div>
                  <strong>Enter S400 keys (S400 / S400 Pro only):</strong> If you selected an S400, the app opens <strong>Settings</strong> so you can paste your 24-character hex <strong>Token</strong> (and optionally your 32-character <strong>BLE key</strong>). Mi Scale 2 and standard Bluetooth scales skip this step.
                </div>
              </li>
              <li>
                <div>
                  <strong>Step on for a live weigh-in:</strong> Once the header indicator turns green (<code>connected</code> or <code>listening</code>), step onto the scale barefoot. The full-screen live ring pulses while weight stabilizes, locks when steady, previews body fat and heart rate when available, and saves directly to your dashboard.
                </div>
              </li>
            </ol>

            <div class="doc-figure-grid">
              <figure class="doc-figure">
                <img src={asset("screenshots/live-weighin.png")} alt="Live weigh-in screen showing animated ripple ring, weight readout, and person selector chips" />
                <figcaption>Live weigh-in overlay with ripple stabilization ring and quick person selector.</figcaption>
              </figure>
              <figure class="doc-figure">
                <img src={asset("screenshots/results.png")} alt="Measurement details modal showing avatar, weight, primary metrics, and expanded measurements" />
                <figcaption>Celebratory results screen with primary composition metrics and full breakdown.</figcaption>
              </figure>
            </div>
          </article>
        </section>
      {/if}

      {#if show("howto")}
        <section class="docs-section" id="howto">
          <div class="docs-section-head">
            <div>
              <span class="docs-badge howto"><Wrench size={12} /> How-to Guides</span>
              <h2>Task Guides</h2>
            </div>
          </div>

          <article class="docs-article" id="howto-s400-credentials">
            <h3>Add Xiaomi Scale S400 / S400 Pro credentials</h3>
            <p>
              The S400 requires cryptographic authentication for live GATT sessions. You can obtain your keys after pairing the scale once with Xiaomi Home using a cloud token extractor such as <a href="https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor" target="_blank" rel="noopener noreferrer">Xiaomi Cloud Tokens Extractor</a>.
            </p>
            <ul>
              <li><strong>Token (24 hex characters / 12 bytes):</strong> Required for active GATT login, live weigh-ins, profile sync, offline history fetch, and special modes.</li>
              <li><strong>BLE key (32 hex characters / 16 bytes):</strong> Optional for live GATT; required if you want passive encrypted broadcast decryption when GATT is not connected (or on Mijia S800).</li>
              <li><strong>MAC address (Advanced):</strong> Usually learned automatically from the scale's advertisements. Only enter it under <strong>Settings → Advanced</strong> if advertisements omit the address.</li>
            </ul>
            <p>
              Both fields validate hex formatting as you type. Once valid, you can click <strong>Download credentials</strong> to save an unencrypted JSON backup of your keys, or <strong>Forget keys</strong> at any time to wipe credentials from the browser without deleting profiles or history.
            </p>
            <figure class="doc-figure">
              <img src={asset("screenshots/settings.png")} alt="Scale settings screen showing device selection, token and BLE key inputs, and backup controls" />
              <figcaption>Scale settings with live hexadecimal validation and full JSON backup &amp; restore.</figcaption>
            </figure>
          </article>

          <article class="docs-article" id="howto-household">
            <h3>Set up a multi-person household &amp; sync scale slots</h3>
            <p>
              Each person in your household can have their own local profile with independent body-composition history, trend charts, and calculation method.
            </p>
            <ul>
              <li><strong>Assign a scale slot (0–255):</strong> Open a profile and click <strong>Auto-assign</strong> next to <em>Scale slot</em>. On an S400, slotted profiles sync automatically to the scale on connect so offline weigh-ins and matching sessions are attributed to the right person automatically.</li>
              <li><strong>Resolve slot mismatches:</strong> If the profile stored in a slot on the scale differs from your website profile (sex, age, or height), the app pauses and lets you choose: overwrite the scale slot from the website, update the website profile from the scale, or move the person to a free slot.</li>
              <li><strong>Manage unassigned readings:</strong> Scales without user slots (such as Mi Scale 2) or unrecognized sessions land under <strong>Unassigned</strong> in History. Open any reading's action menu (`…`) or the result banner to assign it to a person and immediately recalculate all estimates for the measurement date.</li>
            </ul>
            <figure class="doc-figure">
              <img src={asset("screenshots/dashboard.png")} alt="Main dashboard showing household profile chips, scale card, latest metrics with deltas, 30-day trend chart, and history table" />
              <figcaption>Dashboard with multi-person profile switching, delta indicators, trend chart, and history table.</figcaption>
            </figure>
          </article>

          <article class="docs-article" id="howto-special-modes">
            <h3>Use S400 special modes (Visitor, Once, Baby, Balance)</h3>
            <p>
              When connected to an S400 or S400 Pro, four mode chips appear above the dashboard panels:
            </p>
            <ul>
              <li><strong>Visitor:</strong> Runs a full guest body-composition weigh-in without saving to any profile.</li>
              <li><strong>Once:</strong> Captures a single measurement (for a guest or an object) with no profile binding.</li>
              <li><strong>Baby:</strong> Two-step weigh-in—step on alone to lock your adult weight, then step on holding the baby to compute the difference automatically.</li>
              <li><strong>Balance:</strong> Timed one-foot stability test with live elapsed timer while you hold steady.</li>
            </ul>
            <figure class="doc-figure">
              <img src={asset("screenshots/modes-baby.png")} alt="Baby mode overlay showing animated scale artwork, locked weight ring, and step instructions" />
              <figcaption>Dedicated full-screen overlay for S400 special modes (Baby mode shown).</figcaption>
            </figure>
          </article>

          <article class="docs-article" id="howto-backup">
            <h3>Back up, restore, edit, or export your data</h3>
            <ul>
              <li><strong>Full JSON backup:</strong> In <strong>Settings → Backup &amp; Data</strong>, click <strong>Export backup</strong> to download your profiles, history, selected scale metadata, and credentials. When you import that file into a new browser or device and pair your scale again, existing history automatically re-links to the new browser's Bluetooth device ID.</li>
              <li><strong>CSV export:</strong> Click the download icon in the History header to export the currently viewed person's measurements (or unassigned measurements) to CSV.</li>
              <li><strong>Edit weight or ignore impedance:</strong> From any row's action menu (`…`), adjust a recorded weight or toggle <em>Ignore impedance readings</em> (useful if socks or dry feet caused a skewed impedance). Your edits survive subsequent fragments from the same weigh-in session.</li>
            </ul>
          </article>

          <article class="docs-article" id="howto-troubleshoot">
            <h3>Troubleshoot Bluetooth &amp; connection issues</h3>
            <ul>
              <li><strong>Scale won't connect or times out:</strong> Wake the scale first, close Mi Home on nearby phones, and keep the browser tab visible. Scales sleep quickly to save battery; the app retries automatically while open.</li>
              <li><strong>HMAC mismatch / login rejected:</strong> The 24-character token did not authenticate this scale. Verify you extracted the 12-byte login token (not the 16-byte BLE key) from the right Xiaomi region, and re-extract if the scale was reset or re-paired.</li>
              <li><strong>Broadcast fallback not receiving:</strong> Check whether your browser supports <code>watchAdvertisements</code> (in desktop Chrome, <em>Experimental Web Platform features</em> may be required). If decryption fails, verify both the 32-character BLE key and the full MAC address under <strong>Settings → Advanced</strong>.</li>
              <li><strong>Inspect live packets:</strong> Open <strong>Menu → Diagnostics</strong> to view the event log, read scale firmware/clock/user state, and expand decoded byte slices in the built-in <strong>Bluetooth Traffic</strong> analyzer.</li>
            </ul>
            <figure class="doc-figure">
              <img src={asset("screenshots/diagnostics.png")} alt="Diagnostics view showing scale firmware and clock state, active user slot, and expanded Bluetooth traffic packet inspector" />
              <figcaption>Diagnostics view with scale state inspection and color-coded Bluetooth packet decoder.</figcaption>
            </figure>
          </article>
        </section>
      {/if}

      {#if show("reference")}
        <section class="docs-section" id="reference">
          <div class="docs-section-head">
            <div>
              <span class="docs-badge reference"><FileText size={12} /> Reference</span>
              <h2>Specifications &amp; Capabilities</h2>
            </div>
          </div>

          <article class="docs-article" id="ref-scales">
            <h3>Supported scales &amp; connection paths</h3>
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead>
                  <tr>
                    <th>Scale</th>
                    <th>Primary Path</th>
                    <th>Fallback</th>
                    <th>Credentials</th>
                    <th>Capabilities</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>Xiaomi Scale S400 / S400 Pro</strong></td>
                    <td>Authenticated GATT (<code>0xFE95</code>)</td>
                    <td>Encrypted MiBeacon broadcasts</td>
                    <td>24-char Token (live) · 32-char BLE key (broadcasts)</td>
                    <td>Live weight ring, dual-freq impedance, offline history sync, slot sync, battery/unit/HR toggles, Visitor/Once/Baby/Balance modes</td>
                  </tr>
                  <tr>
                    <td><strong>Mi Body Composition Scale 2</strong> (<code>XMTZC05HM</code> / <code>MIBFS</code>)</td>
                    <td>Vendor live GATT (<code>0x181B</code>)</td>
                    <td>Advertisements after 30 s</td>
                    <td>None</td>
                    <td>Live weight stabilization, single-freq impedance (waits up to 8 s after stable weight), saved unassigned</td>
                  </tr>
                  <tr>
                    <td><strong>Mi Smart Scale 2</strong> (<code>XMTZC04HM</code> / <code>MI SCALE2</code>)</td>
                    <td>Weight GATT (<code>0x181D</code>)</td>
                    <td>Advertisements after 30 s</td>
                    <td>None</td>
                    <td>Weight-only measurements, saved unassigned</td>
                  </tr>
                  <tr>
                    <td><strong>Mijia Scale S800</strong></td>
                    <td>—</td>
                    <td>Encrypted MiBeacon broadcasts</td>
                    <td>32-char BLE key (+ MAC if omitted)</td>
                    <td>Displays decoded weight in real time; not saved because broadcasts lack a session ID</td>
                  </tr>
                  <tr>
                    <td><strong>Standard Bluetooth SIG scales</strong></td>
                    <td>SIG GATT (<code>0x2A9D</code> / <code>0x2A9C</code>)</td>
                    <td>—</td>
                    <td>None</td>
                    <td>Completed weight &amp; impedance frames when no custom vendor pairing is required</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>

          <article class="docs-article" id="ref-metrics">
            <h3>Metrics, interactive gauges &amp; Body Type chart</h3>
            <p>
              Hover or focus any supported metric card (such as <strong>BMI</strong>, <strong>Body fat</strong>, <strong>Visceral fat</strong>, <strong>Body water</strong>, <strong>Heart rate</strong>, <strong>Body score</strong>, or <strong>Body type</strong>) to inspect target range bands, Body Score deductions from 100, or your position on the 11-cell BMI × Body Fat % matrix.
            </p>
            <figure class="doc-figure">
              <img src={asset("screenshots/body-type-popover.png")} alt="Dashboard with the interactive Body Type matrix popover open over the Body type metric card" />
              <figcaption>Interactive Body Type popover highlighting the current BMI and body-fat classification.</figcaption>
            </figure>
            <div class="doc-chip-grid">
              {#each metricList as [label, unit]}
                <div class="doc-metric-pill">
                  <strong>{label}</strong>
                  <span>{unit || "category"}</span>
                </div>
              {/each}
            </div>
          </article>

          <article class="docs-article" id="ref-methods">
            <h3>Calculation methods &amp; valid ranges</h3>
            <ul>
              <li><strong>Xiaomi Home S400 (dual frequency):</strong> Default for S400 / S400 Pro; requires both 50 kHz and 250 kHz impedance readings from the same session (larger value = 50 kHz, smaller = 250 kHz).</li>
              <li><strong>S400 scientific (dual frequency):</strong> Alternative dual-frequency model with academic regression equations.</li>
              <li><strong>Xiaomi / Zepp Life (single frequency):</strong> Compatible with single-impedance scales such as Mi Body Composition Scale 2.</li>
              <li><strong>Scientific (single frequency):</strong> Alternative single-frequency estimation model.</li>
            </ul>
            <p>
              Valid input bounds enforced by the calculator: weight <code>10–200 kg</code>, impedance <code>50–3000 Ω</code>, height <code>50–220 cm</code>, and age <code>6–100 years</code> (calculated on the date the measurement was recorded). Missing impedances still produce weight-only metrics such as BMI and ideal weight.
            </p>
          </article>

          <article class="docs-article" id="ref-browsers">
            <h3>Browser &amp; PWA compatibility</h3>
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead>
                  <tr><th>Platform / Browser</th><th>Live GATT</th><th>Broadcast Fallback</th><th>Installable PWA</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>Chrome / Edge (Desktop: Linux, macOS, Windows)</strong></td><td>Supported</td><td>Supported (flag may be needed)</td><td>Yes</td></tr>
                  <tr><td><strong>Chrome (Android)</strong></td><td>Supported</td><td>Device/OS dependent</td><td>Yes (works offline once visited)</td></tr>
                  <tr><td><strong>Safari / Chrome on iPhone &amp; iPad</strong></td><td>Unsupported</td><td>Unsupported</td><td>No Web Bluetooth in iOS WebKit</td></tr>
                </tbody>
              </table>
            </div>
          </article>
        </section>
      {/if}

      {#if show("explanation")}
        <section class="docs-section" id="explanation">
          <div class="docs-section-head">
            <div>
              <span class="docs-badge explanation"><Lightbulb size={12} /> Explanation</span>
              <h2>Concepts &amp; Design</h2>
            </div>
          </div>

          <article class="docs-article" id="exp-local-first">
            <h3>Why local-first and browser-only?</h3>
            <div class="doc-callout">
              <Shield size={17} />
              <div>
                <strong>No backend, no cloud sync, no telemetry.</strong> Your browser speaks directly to the scale over Web Bluetooth and evaluates all body-composition equations locally in TypeScript.
              </div>
            </div>
            <p>
              Storing profiles, keys, and measurements in browser <code>localStorage</code> keeps you in full control of your health data without creating another account or running a home server. The tradeoff is that <code>localStorage</code> is stored unencrypted per browser origin and can be cleared by browser eviction or read by scripts on the same origin—so always run the app on a trusted HTTPS origin and export periodic JSON backups.
            </p>
          </article>

          <article class="docs-article" id="exp-gatt-vs-adv">
            <h3>How live GATT, fallback broadcasts &amp; sessions work</h3>
            <p>
              Active GATT connections give the richest experience: real-time unstable weight updates, immediate completion frames, clock synchronization, and command control on the S400. When a scale wakes briefly or GATT cannot connect in time, passive advertisement listening fills the gap by assembling matching broadcast fragments (grouped by device, scale slot, and positive scale timestamp) so two-frequency impedances and heart rate combine cleanly without duplicating older sessions.
            </p>
          </article>

          <article class="docs-article" id="exp-tokens">
            <h3>Why the S400 uses both a Token and a BLE Key</h3>
            <p>
              Mi Home v2 devices separate active session security from passive advertisement encryption. The <strong>12-byte Token</strong> derives session keys via HKDF and HMAC during the GATT login handshake, authorizing two-way encrypted MIoT commands and live weight streaming. The <strong>16-byte BLE Key</strong> is used exclusively with AES-CCM to decrypt passive MiBeacon advertisements broadcast on service <code>0xFE95</code> when you are not actively connected.
            </p>
          </article>
        </section>
      {/if}
    </div>
  </div>
</main>
