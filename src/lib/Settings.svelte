<script lang="ts">
  import BluetoothSearching from "@lucide/svelte/icons/bluetooth-searching";
  import Download from "@lucide/svelte/icons/download";
  import Save from "@lucide/svelte/icons/save";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Upload from "@lucide/svelte/icons/upload";
  import X from "@lucide/svelte/icons/x";
  import type { Credentials, Setup } from "./types.ts";
  import S400 from "./core/protocol.ts";
  export let setup: Setup | null;
  export let credentials: Credentials;
  export let warning = "";
  export let onChoose: () => void;
  export let onSave: (credentials: Credentials) => boolean;
  export let onForget: () => boolean;
  export let onExportBackup: () => void = () => {};
  export let onImportBackup: (text: string) => void = () => {};
  export let onExportCsv: () => void = () => {};
  export let onImportCsv: (text: string) => void = () => {};
  export let onClose: () => void;
  let backupInput: HTMLInputElement;
  let csvInput: HTMLInputElement;
  async function handleFile(event: Event, handler: (text: string) => void) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    handler(await file.text());
  }
  let token = credentials.token;
  let bleKey = credentials.bleKey;
  let mac = credentials.mac;
  $: tokenValid = S400.isTokenFormat(token);
  $: keyValid = S400.isBleKeyFormat(bleKey);
  function download() {
    if (!tokenValid || !keyValid) return;
    const data = { token: S400.normalizeCredential(token), bindkey: S400.normalizeCredential(bleKey) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "s400-credentials.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<section class="panel form-panel">
  <div class="section-heading"><h2>Scale settings</h2><button class="icon-button" aria-label="Close" onclick={onClose}><X size={18}/></button></div>
  {#if warning}<div class="notice" role="alert">{warning}</div>{/if}
  <p class="hint">{setup?.deviceName || "No scale selected"}</p>
  <button type="button" class="button icon-btn" onclick={onChoose}><BluetoothSearching size={15}/> Choose a different scale</button>
  <form onsubmit={(event) => { event.preventDefault(); onSave({ token, bleKey, mac }); }}>
    <a href="https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor" target="_blank" rel="noopener noreferrer">Find your credentials</a>
    <label>Token
      <input type="text" bind:value={token} autocomplete="off" spellcheck="false" aria-invalid={token.length > 0 && !tokenValid} aria-describedby="token-feedback">
    </label>
    <p class="field-error" id="token-feedback" aria-live="polite">{token && !tokenValid ? "Enter 24 hexadecimal characters." : ""}</p>
    <label>BLE key
      <input type="text" bind:value={bleKey} autocomplete="off" spellcheck="false" aria-invalid={bleKey.length > 0 && !keyValid} aria-describedby="key-feedback">
    </label>
    <p class="field-error" id="key-feedback" aria-live="polite">{bleKey && !keyValid ? "Enter 32 hexadecimal characters." : ""}</p>
    <details><summary>Advanced</summary><label>Scale MAC address (optional)<input type="text" bind:value={mac} placeholder="AA:BB:CC:DD:EE:FF" autocomplete="off" spellcheck="false"></label></details>
    <div class="actions">
      <button class="primary icon-btn" type="submit"><Save size={15}/> Save locally</button>
      <button class="button icon-btn" type="button" disabled={!tokenValid || !keyValid} onclick={download}><Download size={15}/> Download credentials</button>
      <button class="button icon-btn" type="button" onclick={() => { if (onForget()) { token = ""; bleKey = ""; mac = ""; } }}><Trash2 size={15}/> Forget keys</button>
    </div>
    <p class="hint">Keys are stored unencrypted on this browser and origin. Downloads are also unencrypted; keep them secure.</p>
  </form>
  <div class="settings-backup">
    <h3>Backup &amp; Data</h3>
    <p class="hint">Export or restore your profiles, scale configuration, credentials, and weigh-in history.</p>
    <div class="actions">
      <button class="button icon-btn" type="button" onclick={onExportBackup}><Download size={15}/> Export backup (JSON)</button>
      <button class="button icon-btn" type="button" onclick={() => backupInput.click()}><Upload size={15}/> Import backup (JSON)</button>
      <input bind:this={backupInput} type="file" accept=".json,application/json" hidden onchange={(e) => void handleFile(e, onImportBackup)}>
    </div>
    <div class="actions">
      <button class="button icon-btn" type="button" onclick={onExportCsv}><Download size={15}/> Export weigh-ins (CSV)</button>
      <button class="button icon-btn" type="button" onclick={() => csvInput.click()}><Upload size={15}/> Import weigh-ins (CSV)</button>
      <input bind:this={csvInput} type="file" accept=".csv,text/csv" hidden onchange={(e) => void handleFile(e, onImportCsv)}>
    </div>
  </div>
</section>
