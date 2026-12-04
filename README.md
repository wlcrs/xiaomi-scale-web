# S400 Scale

A static SvelteKit PWA for Bluetooth scales. It supports S400 live GATT,
the Mi Body Composition Scale 2 live GATT characteristic, and standard Weight
Scale and Body Composition GATT measurements. Mi Scale 2 and S800 broadcasts
are available as fallbacks. There is no backend, cloud connection, AI feature,
or analytics. Not every scale implementing these services uses a supported
measurement protocol.

## Run and deploy

Use Node.js 22.18+ or 24+ (the tests use Node's TypeScript support):

```sh
npm ci
npm run dev
npm test
npm run check
npm run build
npm run preview
```

Deploy the contents of `build/` to a trusted HTTPS static host. For a project
site served under `/s400/`, build with `BASE_PATH=/s400 npm run build` instead.
Localhost is also a secure context; a phone accessing plain HTTP over the LAN
is not. Open the site in a browser supporting Web Bluetooth, such as Chrome on
Android. Web Bluetooth is unavailable in Safari and Chrome on iPhone.

After an online visit, the installable PWA caches its app shell for offline
reload. Installation does not grant Bluetooth permissions, and the service
worker cannot scan or connect in the background. Updates activate after old
app tabs are closed.

## Setup and weigh-ins

Wake the scale and select **Connect** on the dashboard to open the Bluetooth picker.
The picker also shows unrelated Bluetooth devices, since some scales do not
advertise their services. Select your scale and enter any required keys in
settings. The browser requires a user gesture for the initial picker.

For an S400, enter existing credentials in settings. The
[Xiaomi Cloud Tokens Extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor)
may help obtain them after pairing with Xiaomi Home. This app does not perform
initial registration. You can also download the entered credentials as
unencrypted JSON.

The app attempts an active GATT connection first. For Mi Body Composition
Scale 2 (XMTZC05HM / MIBFS), it subscribes to the vendor live characteristic.
If no live frames arrive within 30 seconds, or GATT is unavailable, it falls
back to advertisements. The Mi Smart Scale 2 (XMTZC04HM / MI SCALE2) also
falls back to advertisements if its GATT measurements are unavailable or no
supported GATT measurement arrives within 30 seconds.
These scales require no token or key. In either Mi Scale 2 path, the body composition model waits up to eight seconds
for impedance after a stable weight, or saves on step-off; later impedance
updates the same record while the session remains active. A weight-only scale
saves when stable. These records are unassigned, since these frames do not
identify a person. Session IDs are local to the current listening session, so
restarting the app while a scale is still broadcasting can save a duplicate.
Advertisement fallback requires browser support for `watchAdvertisements`,
which is not available in all Web Bluetooth browsers. Retrying a GATT
connection may interrupt fallback listening until an advertisement is received.

Standard GATT subscribes to Weight Measurement (0x2A9D) and Body Composition
Measurement (0x2A9C), when present. These report completed measurements, not
live weight or stabilization. Weight and impedance are saved; other reported
body-composition fields are not currently imported. A composition frame without
weight is combined with weight only when their valid timestamps and user IDs
match. Untimestamped repeated identical readings within 15 seconds are treated
as one reading; separate untimestamped weight and composition frames are not
combined and can appear as separate records. Timestamped readings more than ten minutes from the browser clock,
and invalid timestamps, are rejected with a diagnostic rather than imported
as new weigh-ins. Some scales require additional vendor-specific pairing or
consent and cannot be used through this generic path.

The Mi Home service (0xFE95) does not identify a common live measurement
protocol. The existing authenticated GATT implementation is specific to the
S400; other FE95 protocols cannot be assumed compatible. The S800's GATT
measurement protocol is not implemented. Its fallback requires a BLE key and
`watchAdvertisements`; its decoded weight is displayed without claiming a live
or stable state and is not saved because its session identity is unknown.

On subsequent visits, the app attempts to restore the permitted device and
start listening or live mode automatically. While the app is open it retries transient
disconnects with backoff; stop retries with **Disconnect**. If the browser
cannot restore the permission, select the scale again with **Connect**. A
wrong token stops automatic retries; update it in **Settings**. Close Mi Home
or other apps that may be using the scale. Automatic connection is best-effort:
browser support, permission, radio availability, and the scale's sleep/wake
behavior can prevent it.

The animated live screen displays the current weight and stabilization status
when the scale provides them. The ring spins while weight is settling and glows
once it is stable. After an S400 final frame, the screen briefly shows any
available body-fat estimate and heart rate before opening the results. This is
an after-completion preview, not live detection of those stages: the current
S400 live decoder does not report heart rate, and a body-fat estimate requires
a matching local profile and valid impedance readings. Missing values are skipped.
S400 live zero-weight frames are ignored so they
do not reopen the screen after stepping off. For the S400, only a final scale frame is treated
as complete. A timeout or disconnect without a completed measurement is shown
as incomplete. Saved measurements open the results screen; additional metrics
are available under **See all measurements**.

When there is no S400 live session, the app attempts to listen for advertisements.
Broadcasts generally contain final rather than live measurements. Browser
support for `watchAdvertisements` varies and may require flags or a user
gesture; if unavailable, live mode may still work. Broadcast listening pauses
during live connection attempts and connections. Matching fragments are
combined by device, scale profile ID, and positive scale timestamp; different
sessions are not combined. Diagnostics are available in the menu.

## People and history

Create one or more local profiles with the sex used by the formulas, date of
birth, height, and calculation method. Optionally enter the numeric scale
profile ID to assign matching measurements automatically. IDs must be unique;
the app does not guess who a measurement belongs to. Unmatched measurements
remain unassigned and can be assigned from the result screen or history.
Reassignment recalculates estimates using the date the measurement was
received. History shows the selected person; use **Unassigned** to manage
unmatched measurements. Each entry's action menu allows moving, editing its
weight, ignoring or restoring its impedance readings, and deleting it. Edited
values and the ignore setting survive later fragments from the same session.
Deleting a profile retains its measurements as unassigned; deleting a
measurement removes it from local history.

Existing single-profile data is migrated to a person named `You`, without
guessing a scale profile ID. The original profile entry is retained. The
dashboard and chart use locally stored history; browser data clearing or
storage eviction can remove it. Storage errors, including quota failures, are
reported rather than silently discarding data.

The calculation methods are **Xiaomi / Zepp Life**, **Scientific** (both
single-frequency), **S400 scientific**, and **Xiaomi Home S400** (both
dual-frequency). For two valid impedances, the larger is treated as 50 kHz
and the smaller as 250 kHz. Dual-frequency estimates require both readings
from the same session; missing readings are never substituted. Available
weight-only estimates are still shown. The supported ranges are weight
10–200 kg, impedance 50–3000 Ω, height 50–220 cm, and age 6–100 years.
These are consumer-scale estimates, not medical measurements. Xiaomi Home
firmware may smooth impedance values, so results can differ from its app.

## Credentials and privacy

S400 live login requires the scale's **12-byte TOKEN** (24 hexadecimal characters),
not its 16-byte BLE KEY / bind key. The
[Xiaomi Cloud Tokens Extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor)
may show a separate `TOKEN`, but it has not been verified to provide the
12-byte login token for every S400. An HMAC mismatch means the token did not
authenticate this device: check the scale, account and region, and re-extract
after a reset or re-pairing. A timeout or missing service does not establish
that a token is wrong.

The BLE key decrypts MiBeacon broadcasts and does not authenticate
live login. The MAC address is normally learned from an advertisement; if it
is not, enter the full six-byte address from the cloud extractor under
**Settings → Advanced**. Chrome does not expose the MAC in its picker, and the
advertised name suffix is not the full MAC. Changing scales clears the saved
manual MAC. Broadcast authentication failure may mean either key or address
is wrong. Diagnostics omit credentials and raw measurements.

Web Crypto handles HKDF and HMAC during login. It does not expose AES-CCM,
which the scale uses for encrypted messages and advertisements, so the app
uses SJCL for CCM authentication and decryption.

Credentials, profile details, and measurement history are stored **unencrypted
in localStorage** on this browser and origin. Any script on that origin, a
person with access to the browser profile, or an XSS vulnerability can read
them; paths on the same origin are not isolated. Use a trusted dedicated
origin and device. Credential fields are visible and check hexadecimal format
as you type; format validation does not verify that a key belongs to the scale.
**Forget keys** removes stored credentials; profiles and
history have separate deletion controls. The app does not activate or pair
the scale with Xiaomi Cloud or upload your data.

The automated tests use synthetic readings and mock devices. Physical
Bluetooth behavior still needs verification with each scale and browser.

## Credits and licenses

The login, framing, and payload interpretation are based on
`xiaomi-s400-live` (Apache-2.0; see [LICENSE](LICENSE)). AES-CCM uses the
Stanford Javascript Crypto Library npm package (BSD 2-Clause or GPL-2.0-only;
see [SJCL-LICENSE.txt](SJCL-LICENSE.txt)).
MiBeacon and S400 broadcast decoding is based on
[xiaomi-ble](https://github.com/Bluetooth-Devices/xiaomi-ble) and
[bleparser](https://github.com/Ernst79/bleparser); see
[BLEPARSER-LICENSE.txt](BLEPARSER-LICENSE.txt).
Body-composition calculations are adapted from
[BodyMiScale](https://github.com/dckiller51/bodymiscale) at revision
`a745a61cc15cde4945107ab7ef459ffdda30f33c` (Apache-2.0; see
[LICENSE](LICENSE)). Xiaomi Home formulas were contributed by RX14.
