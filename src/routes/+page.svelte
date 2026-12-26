<script lang="ts">
  import { onMount } from "svelte";
  import { resolve } from "$app/paths";
  import Activity from "@lucide/svelte/icons/activity";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import Menu from "@lucide/svelte/icons/menu";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import Unplug from "@lucide/svelte/icons/unplug";
  import X from "@lucide/svelte/icons/x";
  import Dashboard from "../lib/Dashboard.svelte";
  import Diagnostics from "../lib/Diagnostics.svelte";
  import ProfileEditor from "../lib/ProfileEditor.svelte";
  import Settings from "../lib/Settings.svelte";
  import Results from "../lib/Results.svelte";
  import LiveExperience from "../lib/LiveExperience.svelte";
  import ModeOverlay from "../lib/ModeOverlay.svelte";
  import ProfileReconcileModal from "../lib/ProfileReconcileModal.svelte";
  import BodyComposition from "../lib/core/body-composition.ts";
  import { liveResultStages, type LiveResultStage } from "../lib/metrics.ts";
  import S400 from "../lib/core/protocol.ts";
  import Broadcast from "../lib/core/broadcast.ts";
  import { createLocalData, validatePerson, createRecord, assignRecord, editRecord, createBackup, parseBackup, reconcileDeviceId, exportWeighInsCsv } from "../lib/core/local-data.ts";
  import { createScaleController } from "../lib/core/scale-controller.ts";
  import { analyzeTraffic, type TrafficDirection, type TrafficEntry } from "../lib/core/traffic-analyzer.ts";
  import { scaleModel } from "../lib/core/mi-scale.ts";
  import { errorMessage, type AppData, type BroadcastPart, type Connection, type Credentials, type FinalMeasurement, type LiveMeasurement, type Measurement, type MeasurementRecord, type Profile, type ProfileInput, type ProfileMismatch, type Reading, type ScaleDiagnostics, type ScaleStatus, type ScaleUnit, type Setup, type WorkMode } from "../lib/types.ts";
  import "./app.css";

  let data = $state<AppData>({ profiles: [], selectedId: null, history: [] });
  let setup = $state<Setup | null>(null), credentials = $state<Credentials>({ token: "", bleKey: "", mac: "" });
  let store: ReturnType<typeof createLocalData>, controller: ReturnType<typeof createScaleController>;
  let initialized = $state(false);
  let panel = $state<"dashboard" | "settings" | "profile" | "diagnostics">("dashboard"), editing = $state<Profile | null>(null);
  let connection = $state<Connection>({ status: "stopped", message: "Ready to connect." });
  let reading = $state<Reading | null>(null), readingTimer: ReturnType<typeof setTimeout> | undefined;
  let liveOpen = $state(false), result = $state<MeasurementRecord | null>(null), notice = $state("");
  let activeMode = $state<Exclude<WorkMode, "normal"> | null>(null);
  let modeFinalWeight = $state<number | null>(null), modeFinalHeartRate = $state<number | null>(null);
  let balanceState = $state<{ status: number; time: number; updatedAt: number } | null>(null);
  let babyState = $state<{ status: number; weight: number; adultWeight: number | null; combinedWeight: number | null; babyWeight: number | null } | null>(null);
  let modeKeepAliveTimer: ReturnType<typeof setInterval> | undefined;
  let liveStage = $state<LiveResultStage | null>(null);
  let stageTimer: ReturnType<typeof setTimeout> | undefined;
  let diagnostics = $state<{ time: string; message: string; error: boolean }[]>([]);
  let traffic = $state<TrafficEntry[]>([]);
  let trafficSeq = 1;
  let broadcastSessions = new Map<string, Partial<Measurement> & { profile: number; timestamp: number }>();
  let warnedBroadcastTime = false, menuOpen = $state(false), statusMenuOpen = $state(false);
  let scaleStatus = $state<ScaleStatus | null>(null);
  let scaleDiagnostics = $state<ScaleDiagnostics | null>(null);
  let weighingAs = $state("auto");
  let scaleBusy = $state(false);
  let profileMismatch = $state<ProfileMismatch | null>(null);
  let settingsWarning = $state("");

  function log(message: string, error = false) {
    diagnostics = [...diagnostics, { time: new Date().toLocaleTimeString(), message, error }].slice(-100);
  }
  function recordTraffic(direction: TrafficDirection, channel: string, bytes: Uint8Array) {
    traffic = [...traffic, analyzeTraffic(trafficSeq++, direction, channel, bytes)].slice(-200);
  }
  function clearLiveStage() {
    clearTimeout(stageTimer);
    stageTimer = undefined;
    liveStage = null;
  }
  function closeLive() {
    clearLiveStage();
    liveOpen = false;
    weighingAs = "auto";
  }
  function problem(error: unknown) {
    notice = errorMessage(error);
    log(notice, true);
  }
  function persist(next: AppData) {
    store.saveData(next);
    data = next;
  }
  function selectProfile(id: string) {
    try { persist({ ...data, selectedId: id }); } catch (error) { problem(error); }
  }
  function savePerson(value: ProfileInput) {
    try {
      const person = validatePerson(value, data.profiles);
      const profiles = editing ? data.profiles.map(p => p.id === person.id ? person : p) : [...data.profiles, person];
      persist({ ...data, profiles, selectedId: person.id });
      panel = "dashboard";
      editing = null;
      if (scaleModel(setup?.deviceName) === "s400" && connection.status === "connected" && person.scaleProfileId !== null) {
        void controller.syncProfile(person, data.history).catch(problem);
      }
    } catch (error) { problem(error); }
  }
  function deletePerson(person: Profile) {
    if (!confirm(`Delete ${person.name}'s profile? Their measurements will remain unassigned.`)) return;
    try {
      const profiles = data.profiles.filter(p => p.id !== person.id);
      const history = data.history.map(r => r.personId === person.id ? { ...r, personId: null, metrics: null, missingImpedance: false, calculationError: null } : r);
      persist({ profiles, history, selectedId: data.selectedId === person.id ? profiles[0]?.id ?? null : data.selectedId });
      if (result?.personId === person.id) {
        const resultId = result.id;
        result = history.find(r => r.id === resultId) ?? null;
      }
      panel = "dashboard";
    } catch (error) { problem(error); }
  }
  function assign(id: string, personId: string): boolean {
    try {
      const previous = data.history.find(r => r.id === id);
      if (!previous) throw new Error("This measurement is not saved.");
      const updated = personId ? assignRecord(previous, personId, data.profiles) : { ...previous, personId: null, metrics: null, missingImpedance: false, calculationError: null };
      persist({ ...data, history: data.history.map(r => r.id === id ? updated : r) });
      if (result?.id === id) result = updated;
      return true;
    } catch (error) { problem(error); return false; }
  }
  function deleteRecord(record: MeasurementRecord) {
    if (!confirm("Delete this measurement?")) return;
    try {
      persist({ ...data, history: data.history.filter(r => r.id !== record.id) });
      if (result?.id === record.id) result = null;
    } catch (error) { problem(error); }
  }
  function editMeasurement(id: string, weight: number, ignoreImpedance: boolean): boolean {
    try {
      const previous = data.history.find(r => r.id === id);
      if (!previous) throw new Error("This measurement is not saved.");
      const updated = editRecord(previous, weight, ignoreImpedance, data.profiles);
      persist({ ...data, history: data.history.map(r => r.id === id ? updated : r) });
      if (result?.id === id) result = updated;
      return true;
    } catch (error) { problem(error); return false; }
  }
  function saveCredentials(value: Credentials): boolean {
    try {
      const tokenValue = value.token.trim().replace(/[\s:-]/g, "");
      const token = tokenValue ? S400.hex(S400.parseToken(tokenValue)) : "";
      const bleKey = S400.normalizeCredential(value.bleKey);
      if (bleKey && !S400.isBleKeyFormat(bleKey)) throw new Error("BLE key must contain 32 hexadecimal characters.");
      const mac = value.mac.trim() ? S400.hex(Broadcast.parseMac(value.mac)) : "";
      const next = { token, bleKey, mac };
      store.saveCredentials(next);
      credentials = next;
      settingsWarning = "";
      panel = "dashboard";
      controller.stop();
      void controller.start();
      return true;
    } catch (error) { problem(error); return false; }
  }
  function downloadFile(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportBackup() {
    try {
      const backup = createBackup(data, setup, credentials);
      const day = new Date().toISOString().slice(0, 10);
      downloadFile(`s400-backup-${day}.json`, JSON.stringify(backup, null, 2) + "\n", "application/json");
      log("Exported full backup.");
    } catch (error) { problem(error); }
  }
  function importBackup(text: string) {
    try {
      const parsed = parseBackup(JSON.parse(text));
      persist(parsed.data);
      store.saveCredentials(parsed.credentials);
      credentials = parsed.credentials;
      if (parsed.setup) {
        store.saveSetup(parsed.setup);
        setup = parsed.setup;
      }
      settingsWarning = "";
      panel = "dashboard";
      controller.stop();
      void controller.start();
      log(`Imported backup (${parsed.data.profiles.length} profile(s), ${parsed.data.history.length} weigh-in(s)).`);
    } catch (error) { problem(error); }
  }
  function exportCsv(personId?: string | null) {
    try {
      const records = personId === undefined
        ? data.history
        : data.history.filter(r => r.personId === personId);
      const person = typeof personId === "string" ? data.profiles.find(p => p.id === personId) : null;
      const slug = person
        ? person.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile"
        : personId === null ? "unassigned" : "all";
      const csv = exportWeighInsCsv(records, data.profiles);
      const day = new Date().toISOString().slice(0, 10);
      downloadFile(`s400-${slug}-weigh-ins-${day}.csv`, csv, "text/csv;charset=utf-8");
      log(`Exported ${records.length} weigh-in(s) to CSV.`);
    } catch (error) { problem(error); }
  }
  function forgetCredentials(): boolean {
    try {
      store.forgetCredentials();
      credentials = { token: "", bleKey: "", mac: "" };
      controller.stop();
      void controller.start();
      return true;
    } catch (error) { problem(error); return false; }
  }
  function deviceChosen(device: BluetoothDevice): boolean {
    const next: Setup = { deviceId: device.id, deviceName: device.name || "Bluetooth scale" };
    const isImportedReconcile = Boolean(setup?.imported);
    if (setup && setup.deviceId !== next.deviceId) {
      if (isImportedReconcile) {
        const reconciledHistory = reconcileDeviceId(data.history, setup.deviceId, next.deviceId);
        if (reconciledHistory !== data.history) persist({ ...data, history: reconciledHistory });
        log("Linked imported scale configuration to this browser.");
      } else if (credentials.mac) {
        const updated = { ...credentials, mac: "" };
        store.saveCredentials(updated);
        credentials = updated;
      }
      if (!isImportedReconcile) {
        broadcastSessions.clear();
        warnedBroadcastTime = false;
        clearTimeout(readingTimer);
        reading = null;
        closeLive();
      }
    }
    store.saveSetup(next);
    setup = next;
    const model = scaleModel(next.deviceName);
    const hasToken = S400.isTokenFormat(credentials.token);
    const hasBleKey = S400.isBleKeyFormat(credentials.bleKey);
    if (model === "s400" && !hasToken) {
      settingsWarning = "";
      panel = "settings";
      log("Scale selected.");
      return false;
    }
    if (model === "s800" && !hasBleKey) {
      settingsWarning = "";
      panel = "settings";
    }
    log("Scale selected.");
    return true;
  }
  function saveMeasurement(measurement: Measurement, open: boolean, preview = false) {
    try {
      if (!setup) throw new Error("No scale is selected.");
      const key = measurement.sessionId ? JSON.stringify([setup.deviceId, "live", measurement.sessionId])
        : typeof measurement.timestamp === "number" && Number.isInteger(measurement.timestamp) && measurement.timestamp > 0
          ? JSON.stringify([setup.deviceId, Number.isInteger(measurement.profile) ? measurement.profile : null, measurement.timestamp]) : null;
      const previous = key ? data.history.find(r => r.sessionKey === key) ?? null : null;
      const recordAt = measurement.historical && typeof measurement.timestamp === "number" && measurement.timestamp > 1577836800
        ? new Date(measurement.timestamp * 1000) : new Date();
      let record = createRecord(measurement, setup.deviceId, data.profiles, previous, recordAt);
      if (!measurement.historical && !previous && weighingAs !== "auto") {
        if (weighingAs === "visitor") {
          record = { ...record, personId: null, metrics: null, missingImpedance: false, calculationError: null };
        } else if (data.profiles.some(p => p.id === weighingAs)) {
          record = assignRecord(record, weighingAs, data.profiles);
        }
      }
      persist({ ...data, history: previous ? data.history.map(r => r.id === record.id ? record : r) : [record, ...data.history] });
      if (record.calculationError) problem(new Error(`Could not calculate estimates: ${record.calculationError}`));
      if (result?.id === record.id) result = record;
      if (open && (!previous || liveOpen)) {
        const alreadyPreviewing = liveStage !== null && result?.id === record.id;
        result = record;
        if (preview && liveOpen && !alreadyPreviewing) {
          clearLiveStage();
          const stages = liveResultStages(record);
          function nextStage() {
            liveStage = stages.shift() ?? null;
            if (liveStage) stageTimer = setTimeout(nextStage, 1500);
            else closeLive();
          }
          nextStage();
        } else if (!alreadyPreviewing) closeLive();
        if (panel === "dashboard") window.scrollTo(0, 0);
      }
    } catch (error) { problem(error); }
  }
  function importHistoryRecords(records: FinalMeasurement[]) {
    if (!setup || !records.length) return;
    try {
      let nextHistory = data.history.slice();
      let added = 0;
      for (const measurement of records) {
        const key = typeof measurement.timestamp === "number" && Number.isInteger(measurement.timestamp) && measurement.timestamp > 0
          ? JSON.stringify([setup.deviceId, Number.isInteger(measurement.profile) ? measurement.profile : null, measurement.timestamp]) : null;
        const previous = key ? nextHistory.find(r => r.sessionKey === key) ?? null : null;
        const recordAt = typeof measurement.timestamp === "number" && measurement.timestamp > 1577836800
          ? new Date(measurement.timestamp * 1000) : new Date();
        const record = createRecord(measurement, setup.deviceId, data.profiles, previous, recordAt);
        if (previous) nextHistory = nextHistory.map(r => r.id === record.id ? record : r);
        else { nextHistory = [record, ...nextHistory]; added++; }
      }
      persist({ ...data, history: nextHistory });
      if (added) log(`Imported ${added} new historical weigh-in(s).`);
    } catch (error) { problem(error); }
  }
  function selectWeigher(value: string) {
    weighingAs = value;
    if (liveOpen && result && liveStage !== null && value !== "auto") {
      if (value === "visitor") {
        assign(result.id, "");
      } else {
        assign(result.id, value);
        const updated = data.history.find(r => r.id === result?.id);
        if (updated) {
          const stages = liveResultStages(updated);
          if (stages.length) liveStage = stages[0];
        }
      }
    }
    if (connection.status === "connected" && scaleModel(setup?.deviceName) === "s400") {
      if (value === "visitor") {
        void controller.setWorkMode("visitor").catch(problem);
      } else {
        void controller.setWorkMode("normal").catch(problem);
        const person = data.profiles.find(p => p.id === value);
        if (person && person.scaleProfileId !== null) {
          void controller.syncProfile(person, data.history).catch(problem);
        }
      }
    }
  }
  async function runScaleAction(fn: () => Promise<unknown>) {
    scaleBusy = true;
    try { await fn(); }
    catch (error) { problem(error); }
    finally { scaleBusy = false; }
  }
  async function refreshScaleDiagnostics() {
    await runScaleAction(async () => {
      scaleDiagnostics = await controller.fetchDiagnostics();
    });
  }
  function openDiagnostics() {
    panel = "diagnostics";
    menuOpen = false;
    result = null;
    closeLive();
    if (connection.status === "connected" && scaleModel(setup?.deviceName) === "s400") {
      void refreshScaleDiagnostics();
    }
  }
  async function reconcileUseWebsite() {
    if (!profileMismatch) return;
    const target = profileMismatch.site;
    await runScaleAction(async () => {
      await controller.syncProfile(target, data.history);
      profileMismatch = null;
    });
  }
  function reconcileUseScale() {
    if (!profileMismatch) return;
    try {
      const { site, scale } = profileMismatch;
      const siteAge = BodyComposition.ageOn(site.birthday);
      let birthday = site.birthday;
      if (siteAge !== scale.age) {
        const year = Math.max(1900, new Date().getFullYear() - scale.age);
        birthday = `${year}${site.birthday.slice(4)}`;
      }
      const updated = validatePerson({
        ...site,
        sex: scale.sex,
        height: scale.height,
        birthday
      }, data.profiles);
      persist({ ...data, profiles: data.profiles.map(p => p.id === updated.id ? updated : p) });
      log(`Updated "${updated.name}" from scale slot ${scale.slot}.`);
      profileMismatch = null;
    } catch (error) { problem(error); }
  }
  async function reconcileChangeSlot(newSlot: number) {
    if (!profileMismatch) return;
    try {
      const updated = validatePerson({ ...profileMismatch.site, scaleProfileId: newSlot }, data.profiles);
      persist({ ...data, profiles: data.profiles.map(p => p.id === updated.id ? updated : p) });
      log(`Moved "${updated.name}" to slot ${newSlot}.`);
      profileMismatch = null;
      if (scaleModel(setup?.deviceName) === "s400" && connection.status === "connected") {
        await runScaleAction(() => controller.syncProfile(updated, data.history));
      }
    } catch (error) { problem(error); }
  }
  function stopModeKeepAlive() {
    clearInterval(modeKeepAliveTimer);
    modeKeepAliveTimer = undefined;
  }
  function startBalanceKeepAlive() {
    stopModeKeepAlive();
    modeKeepAliveTimer = setInterval(() => {
      if (activeMode !== "balance" || balanceState !== null || connection.status !== "connected") {
        stopModeKeepAlive();
        return;
      }
      if (!scaleBusy) void controller.setWorkMode("balance").catch(() => {});
    }, 7000);
  }
  function selectScaleMode(mode: WorkMode) {
    stopModeKeepAlive();
    modeFinalWeight = null;
    modeFinalHeartRate = null;
    balanceState = null;
    babyState = null;
    if (mode === "normal") {
      activeMode = null;
    } else {
      activeMode = mode;
      reading = null;
      liveOpen = false;
      if (mode === "balance") startBalanceKeepAlive();
    }
    void runScaleAction(() => controller.setWorkMode(mode));
  }
  function closeModeOverlay() {
    stopModeKeepAlive();
    activeMode = null;
    modeFinalWeight = null;
    modeFinalHeartRate = null;
    balanceState = null;
    babyState = null;
    reading = null;
    if (scaleModel(setup?.deviceName) === "s400" && connection.status === "connected") {
      void runScaleAction(() => controller.setWorkMode("normal"));
    }
  }
  function liveMeasurement(measurement: LiveMeasurement | FinalMeasurement) {
    if (activeMode) {
      if (measurement.type === "live") {
        reading = { ...measurement, status: measurement.stable ? "Stable" : "Measuring" };
      } else if (measurement.type === "final") {
        reading = { ...measurement, status: "Complete" };
        modeFinalWeight = measurement.weight;
        modeFinalHeartRate = measurement.heartRate ?? null;
      }
      return;
    }
    if (measurement.type === "live") {
      const wasLive = reading?.type === "live";
      if (!wasLive) clearLiveStage();
      reading = { ...measurement, status: measurement.stable ? "Stable" : "Measuring" };
      if (!wasLive && panel === "dashboard") liveOpen = true;
      clearTimeout(readingTimer);
      readingTimer = setTimeout(() => {
        if (reading?.type === "live") reading = { ...reading, status: "No recent update; final measurement not received." };
      }, 10000);
    } else if (measurement.type === "final") {
      clearTimeout(readingTimer);
      reading = { ...measurement, status: "Complete" };
      saveMeasurement(measurement, true, scaleModel(setup?.deviceName) === "s400");
    }
  }
  function broadcastMeasurement(parts: BroadcastPart[]) {
    for (const part of parts) {
      if (!Number.isInteger(part.timestamp) || part.timestamp <= 0) {
        if (part.weight != null) reading = { type: "broadcast", weight: part.weight, status: "Broadcast · not saved" };
        if (!warnedBroadcastTime) {
          warnedBroadcastTime = true;
          problem(new Error("Broadcast has no valid session timestamp; it cannot be safely saved or combined."));
        }
        continue;
      }
      const key = JSON.stringify([part.profile, part.timestamp]);
      const merged = broadcastSessions.get(key) || { profile: part.profile, timestamp: part.timestamp };
      if (part.weight != null) merged.weight = part.weight;
      if (part.heartRate != null) merged.heartRate = part.heartRate;
      if (part.impedance != null && part.impedanceKind === "low") merged.impedanceLow = part.impedance;
      if (part.impedance != null && part.impedanceKind === "high") merged.impedance = part.impedance;
      broadcastSessions.set(key, merged);
      if (broadcastSessions.size > 20) {
        const oldest = broadcastSessions.keys().next().value;
        if (oldest !== undefined) broadcastSessions.delete(oldest);
      }
      if (merged.weight != null) {
        reading = { type: "broadcast", weight: merged.weight, status: "Broadcast" };
        saveMeasurement({ ...merged, weight: merged.weight }, true);
      }
    }
  }
  function openProfile(person: Profile | null = null) { editing = person; panel = "profile"; menuOpen = false; closeLive(); }
  function connect() {
    if (connection.status === "needs-device") void controller.choose();
    else if (connection.status === "needs-token") panel = "settings";
    else void controller.reconnect();
  }

  onMount(() => {
    try {
      store = createLocalData(localStorage);
      const loaded = store.load();
      data = { profiles: loaded.profiles, selectedId: loaded.selectedId, history: loaded.history };
      setup = loaded.setup;
      credentials = loaded.credentials;
      controller = createScaleController({
        getSetup: () => setup, getCredentials: () => credentials,
        getProfiles: () => data.profiles, getHistory: () => data.history,
        onDevice: deviceChosen,
        onState: next => {
          const prevStatus = connection.status;
          connection = next;
          if (!["connected", "listening", "connecting", "waiting"].includes(next.status)) statusMenuOpen = false;
          if (next.status === "error" && /token|BLE key|HMAC|login/i.test(next.message)) {
            settingsWarning = next.message;
            panel = "settings";
          }
          if (reading?.type === "live" && ["waiting", "error", "stopped"].includes(next.status)) {
            clearTimeout(readingTimer);
            reading = { ...reading, status: "Incomplete; final measurement not received." };
          }
          if (activeMode && prevStatus !== "connected" && next.status === "connected" && scaleModel(setup?.deviceName) === "s400") {
            const modeToRestore = activeMode;
            void runScaleAction(() => controller.setWorkMode(modeToRestore));
            if (modeToRestore === "balance" && balanceState === null) startBalanceKeepAlive();
          } else if (next.status !== "connected") {
            stopModeKeepAlive();
          }
        },
        onMeasurement: liveMeasurement, onBroadcast: broadcastMeasurement,
        onS800Weight: weight => { reading = { type: "broadcast", weight, status: "S800 broadcast · stabilization unknown · not saved" }; },
        onScaleStatus: next => {
          scaleStatus = next;
          if (!next) scaleDiagnostics = null;
        },
        onHistoryRecords: importHistoryRecords,
        onProfileMismatch: mismatch => { profileMismatch = mismatch; },
        onDiagnostic: (message, error) => {
          log(message, error);
          if (error && /Broadcast authentication failed/i.test(message)) {
            settingsWarning = message;
            panel = "settings";
          }
        },
        onTraffic: recordTraffic,
        onBalance: (status, time) => {
          stopModeKeepAlive();
          balanceState = { status, time, updatedAt: Date.now() };
          log(`Balance test event: status ${status}, time ${time}s.`);
        },
        onBaby: (status, weight) => {
          const prev = babyState;
          babyState = {
            status,
            weight,
            adultWeight: status === 1 ? weight : status === 0 ? null : prev?.adultWeight ?? null,
            combinedWeight: status === 3 ? weight : status <= 1 ? null : prev?.combinedWeight ?? null,
            babyWeight: status === 4 ? weight : null
          };
          log(`Baby mode event: status ${status}, weight ${weight.toFixed(1)} kg.`);
        }
      });
      initialized = true;
      void controller.start();
    } catch (error) { problem(error); }
    return () => { clearTimeout(readingTimer); clearLiveStage(); controller?.stop(); };
  });
</script>

<svelte:head><title>S400 · Your scale</title><meta name="description" content="Your S400 scale, connected locally."></svelte:head>

<main class="app-shell">
  <header class="app-header">
    <button class="brand" onclick={() => { panel = "dashboard"; result = null; closeLive(); }}>S400 <span>scale</span></button>
    <div class="header-right">
      {#if initialized}
        {#if ["connected", "listening", "connecting", "waiting"].includes(connection.status)}
          <div class="menu">
            <button class="header-status-button" aria-expanded={statusMenuOpen} onclick={() => { statusMenuOpen = !statusMenuOpen; menuOpen = false; }}>
              <span class={["connection-dot", { online: connection.status === "connected" || connection.status === "listening" }]}></span>{connection.status === "listening" ? "listening" : connection.status === "connected" ? "connected" : "connecting"}
            </button>
            {#if statusMenuOpen}
              <nav aria-label="Connection"><button class="icon-menu-item" onclick={() => { controller.stop(); statusMenuOpen = false; }}><Unplug size={15}/> Disconnect</button></nav>
            {/if}
          </div>
        {:else}
          <span class="header-status"><span class="connection-dot"></span>offline</span>
        {/if}
      {/if}
      <a class="header-link" href={resolve("/docs")}><BookOpen size={14}/> Docs</a>
      <div class="menu"><button class="menu-button" aria-label="Menu" aria-expanded={menuOpen} onclick={() => { menuOpen = !menuOpen; statusMenuOpen = false; }}><Menu size={20}/></button>
        {#if menuOpen}<nav aria-label="Menu"><button class="icon-menu-item" onclick={() => { panel = "settings"; menuOpen = false; result = null; closeLive(); }}><SettingsIcon size={15}/> Settings</button><button class="icon-menu-item" onclick={openDiagnostics}><Activity size={15}/> Diagnostics</button><a class="icon-menu-item" href={resolve("/docs")} onclick={() => menuOpen = false}><BookOpen size={15}/> Documentation</a></nav>{/if}
      </div>
    </div>
  </header>
  {#if notice && !(panel === "dashboard" && (liveOpen && reading || result && !liveOpen))}<div class="notice" role="alert">{notice}<button class="icon-button" aria-label="Dismiss error" onclick={() => notice = ""}><X size={16}/></button></div>{/if}
  {#if initialized}
    {#if panel === "settings"}
      {#key setup?.deviceId}<Settings {setup} {credentials} warning={settingsWarning} onChoose={() => controller.choose()} onSave={saveCredentials} onForget={forgetCredentials} onExportBackup={exportBackup} onImportBackup={importBackup} onClose={() => { settingsWarning = ""; panel = "dashboard"; }}/>{/key}
    {:else if panel === "profile"}
      {#key editing?.id}<ProfileEditor person={editing} profiles={data.profiles} onSave={savePerson} onCancel={() => panel = "dashboard"} onDelete={deletePerson}/>{/key}
    {:else if panel === "diagnostics"}
      <Diagnostics {connection} {setup} {credentials} profiles={data.profiles} {scaleStatus} {scaleDiagnostics} busy={scaleBusy} logs={diagnostics} {traffic} onRefresh={refreshScaleDiagnostics} onClearLogs={() => diagnostics = []} onClearTraffic={() => traffic = []} onClose={() => panel = "dashboard"}/>
    {:else}
      <Dashboard {data} {connection} {reading} {scaleStatus} isS400={scaleModel(setup?.deviceName) === "s400"} {scaleBusy} onConnect={connect} onSelect={selectProfile} onSetUnit={(unit) => void runScaleAction(() => controller.setUnit(unit))} onSetHeartRate={(enabled) => void runScaleAction(() => controller.setHeartRateDetection(enabled))} onSetWorkMode={selectScaleMode} onAdd={() => openProfile()} onEdit={openProfile} onAssign={assign} onEditRecord={editMeasurement} onDeleteRecord={deleteRecord} onOpenRecord={record => result = record} onExportCsv={exportCsv}/>
    {/if}
    {#if panel === "dashboard" && activeMode}<ModeOverlay mode={activeMode} {connection} {reading} finalWeight={modeFinalWeight} finalHeartRate={modeFinalHeartRate} {balanceState} {babyState} {notice} onDismiss={() => notice = ""} onReconnect={connect} onRetryMode={() => { if (activeMode) selectScaleMode(activeMode); }} onClose={closeModeOverlay}/>{/if}
    {#if panel === "dashboard" && liveOpen && reading}<LiveExperience {reading} {notice} stage={liveStage} profiles={data.profiles} {weighingAs} onSelectWeigher={selectWeigher} onDismiss={() => notice = ""} onClose={closeLive}/>{/if}
    {#if panel === "dashboard" && result && !liveOpen}<Results record={result} profiles={data.profiles} {notice} onDismiss={() => notice = ""} onClose={() => result = null} onAssign={assign} onAdd={() => openProfile()}/>{/if}
    {#if profileMismatch}<ProfileReconcileModal mismatch={profileMismatch} profiles={data.profiles} busy={scaleBusy} onUseWebsite={reconcileUseWebsite} onUseScale={reconcileUseScale} onChangeSlot={reconcileChangeSlot} onDismiss={() => profileMismatch = null}/>{/if}
  {/if}
</main>
