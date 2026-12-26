<script lang="ts">
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import BodyComposition from "./core/body-composition.ts";
  import TrafficAnalyzer from "./TrafficAnalyzer.svelte";
  import type { TrafficEntry } from "./core/traffic-analyzer.ts";
  import type { Connection, Credentials, Profile, ScaleDiagnostics, ScaleStatus, Setup } from "./types.ts";

  let {
    connection,
    setup,
    credentials,
    profiles,
    scaleStatus,
    scaleDiagnostics,
    busy = false,
    logs,
    traffic,
    onRefresh,
    onClearLogs,
    onClearTraffic,
    onClose
  }: {
    connection: Connection;
    setup: Setup | null;
    credentials: Credentials;
    profiles: Profile[];
    scaleStatus: ScaleStatus | null;
    scaleDiagnostics: ScaleDiagnostics | null;
    busy?: boolean;
    logs: { time: string; message: string; error: boolean }[];
    traffic: TrafficEntry[];
    onRefresh: () => void;
    onClearLogs: () => void;
    onClearTraffic: () => void;
    onClose: () => void;
  } = $props();

  const userTypeLabel = (t: number | null | undefined) =>
    t === 1 ? "Primary (1)" : t === 2 ? "Virtual (2)" : t === 3 ? "Visitor (3)" : t != null ? String(t) : "—";

  const batteryLabel = (level: number | null | undefined) =>
    level === 0 ? "OK (Normal)" : level === 1 ? "Low" : level === 2 ? "Critical" : level != null ? `Level ${level}` : "—";

  function formatEpoch(epoch: number | null | undefined) {
    if (!epoch) return "—";
    return `${new Date(epoch * 1000).toLocaleString()} (${epoch})`;
  }

  function clockDrift(epoch: number | null | undefined) {
    if (!epoch) return "—";
    const diff = Math.round(epoch - Date.now() / 1000);
    if (Math.abs(diff) <= 2) return "In sync";
    return `${diff > 0 ? "+" : ""}${diff}s vs browser`;
  }

  const activeStatus = $derived(scaleDiagnostics?.status ?? scaleStatus);
</script>

<section class="panel form-panel diag-panel">
  <div class="section-heading">
    <h2>Diagnostics</h2>
    <div class="diag-header-actions">
      {#if connection.status === "connected"}
        <button class="button small icon-btn" disabled={busy} onclick={onRefresh}><RefreshCw size={14}/> {busy ? "Reading…" : "Refresh"}</button>
      {/if}
      <button class="icon-button" aria-label="Close" onclick={onClose}><X size={18}/></button>
    </div>
  </div>

  <div class="diag-section">
    <h3>Connection</h3>
    <dl class="diag-kv">
      <div><dt>Status</dt><dd>{connection.status} — {connection.message}</dd></div>
      <div><dt>Scale</dt><dd>{setup ? `${setup.deviceName} (${setup.deviceId})` : "None selected"}</dd></div>
      <div><dt>Credentials</dt><dd>Token: {credentials.token ? "set" : "missing"} · BLE key: {credentials.bleKey ? "set" : "missing"} · MAC: {credentials.mac || "auto"}</dd></div>
    </dl>
  </div>

  <div class="diag-section">
    <div class="section-heading">
      <h3>Scale State</h3>
      {#if scaleDiagnostics}<span class="hint">Read at {new Date(scaleDiagnostics.fetchedAt).toLocaleTimeString()}</span>{/if}
    </div>
    {#if activeStatus || scaleDiagnostics}
      <dl class="diag-kv">
        {#if scaleDiagnostics?.deviceInfo}
          {const info = $derived(scaleDiagnostics.deviceInfo)}
          <div><dt>Device</dt><dd>{[info.manufacturer, info.model].filter(Boolean).join(" ") || "—"}</dd></div>
          <div><dt>Firmware / HW</dt><dd>{info.firmwareRevision || "—"} / {info.hardwareRevision || "—"}</dd></div>
          <div><dt>Serial</dt><dd>{info.serialNo || "—"}</dd></div>
        {/if}
        {#if activeStatus}
          <div><dt>Scale clock</dt><dd>{activeStatus.scaleTime ? formatEpoch(activeStatus.scaleTime) : "Write-only on S400 (synced on connect)"}</dd></div>
          {#if activeStatus.scaleTime}
            <div><dt>Clock drift</dt><dd>{clockDrift(activeStatus.scaleTime)}</dd></div>
          {/if}
          <div><dt>Battery</dt><dd>{batteryLabel(activeStatus.battery)}</dd></div>
          <div><dt>Work mode</dt><dd>{activeStatus.workMode ?? "—"}</dd></div>
        {/if}
      </dl>
    {:else}
      <p class="hint">Connect to the scale to read its internal clock, firmware, and settings.</p>
    {/if}
  </div>

  <div class="diag-section">
    <h3>Active Scale User (siid 6)</h3>
    {#if scaleDiagnostics?.user}
      {const u = $derived(scaleDiagnostics.user)}
      <dl class="diag-kv">
        <div><dt>Slot (duid)</dt><dd>{u.slot} · {userTypeLabel(u.userType)}</dd></div>
        <div><dt>Profile</dt><dd>{u.sex}, {u.age} yrs, {u.height} cm{u.weight ? `, ${u.weight.toFixed(1)} kg` : ""}{u.bfp ? `, ${u.bfp.toFixed(1)}% fat` : ""}</dd></div>
        <div><dt>Bind / Op time</dt><dd>{formatEpoch(u.bindTime)} / {formatEpoch(u.opTime)}</dd></div>
        {#if u.miid}<div><dt>miid</dt><dd>{u.miid}</dd></div>{/if}
      </dl>
    {:else}
      <p class="hint">{connection.status === "connected" ? "No active user profile returned (or not refreshed yet)." : "Connect to the scale to inspect its stored user slot."}</p>
    {/if}
  </div>

  <div class="diag-section">
    <h3>Website Profiles</h3>
    {#if profiles.length}
      <dl class="diag-kv">
        {#each profiles as p}
          <div><dt>{p.name}</dt><dd>Slot {p.scaleProfileId ?? "unassigned"} · {p.sex}, {BodyComposition.ageOn(p.birthday)} yrs, {Math.round(p.height)} cm ({p.mode})</dd></div>
        {/each}
      </dl>
    {:else}
      <p class="hint">No profiles configured on the website.</p>
    {/if}
  </div>

  <TrafficAnalyzer entries={traffic} onClear={onClearTraffic}/>

  <div class="diag-section">
    <div class="section-heading">
      <h3>Event Log</h3>
      <button class="button small icon-btn" onclick={onClearLogs}><Trash2 size={14}/> Clear</button>
    </div>
    <ol class="diagnostics">{#each logs as item}<li class={{ error: item.error }}><time>{item.time}</time> {item.message}</li>{/each}</ol>
  </div>
</section>
