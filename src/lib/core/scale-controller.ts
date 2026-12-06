import S400 from "./protocol.ts";
import S400Broadcast from "./broadcast.ts";
import BodyComposition from "./body-composition.ts";
import { createMiSession, parseMiFrame, scaleModel } from "./mi-scale.ts";
import { GattScaleClient } from "./gatt-scale.ts";
import { errorMessage, type BroadcastPart, type Connection, type Credentials, type FinalMeasurement, type LiveMeasurement, type MeasurementRecord, type Profile, type ProfileMismatch, type ScaleDiagnostics, type ScaleStatus, type ScaleUnit, type Setup, type WorkMode } from "../types.ts";
import type { TrafficDirection } from "./traffic-analyzer.ts";

type S400Client = InstanceType<typeof S400.Client>;
type ScaleClient = {
  connect: S400Client["connect"];
  close: (error: Error) => void;
  hasCommandChannel?: boolean;
  syncTime?: S400Client["syncTime"];
  getScaleStatus?: S400Client["getScaleStatus"];
  getDiagnostics?: S400Client["getDiagnostics"];
  setUnit?: S400Client["setUnit"];
  setHeartRateDetection?: S400Client["setHeartRateDetection"];
  setWorkMode?: S400Client["setWorkMode"];
  readScaleUser?: S400Client["readScaleUser"];
  syncProfile?: S400Client["syncProfile"];
  fetchOfflineRecords?: S400Client["fetchOfflineRecords"];
};
type ScaleClientConstructor = new (
  device: BluetoothDevice, log: (message: string) => void,
  onMeasurement: (measurement: LiveMeasurement | FinalMeasurement) => void, onError: (error: Error) => void,
  onTraffic?: (direction: TrafficDirection, channel: string, data: Uint8Array) => void,
  onBalance?: (status: number, balanceTime: number) => void,
  onBaby?: (status: number, weightKg: number) => void
) => ScaleClient;
interface ControllerOptions {
  getSetup: () => Setup | null;
  getCredentials: () => Credentials;
  getProfiles?: () => Profile[];
  getHistory?: () => MeasurementRecord[];
  onDevice: (device: BluetoothDevice) => boolean | void;
  onState: (state: Connection) => void;
  onMeasurement: (measurement: LiveMeasurement | FinalMeasurement) => void;
  onBroadcast: (parts: BroadcastPart[]) => void;
  onS800Weight?: (weight: number) => void;
  onScaleStatus?: (status: ScaleStatus | null) => void;
  onHistoryRecords?: (records: FinalMeasurement[]) => void;
  onProfileMismatch?: (mismatch: ProfileMismatch) => void;
  onDiagnostic: (message: string, error?: boolean) => void;
  onTraffic?: (direction: TrafficDirection, channel: string, data: Uint8Array) => void;
  onBalance?: (status: number, balanceTime: number) => void;
  onBaby?: (status: number, weightKg: number) => void;
  bluetooth?: Pick<Bluetooth, "getDevices" | "requestDevice">;
  secure?: boolean;
  Client?: ScaleClientConstructor;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}
const asError = (error: unknown) => error instanceof Error ? error : new Error(String(error));

const options: RequestDeviceOptions = {
  acceptAllDevices: true,
  optionalServices: [0xfe95, 0x181b, 0x181d]
};
const service = "0000fe95-0000-1000-8000-00805f9b34fb";
const bodyService = "0000181b-0000-1000-8000-00805f9b34fb";
const weightService = "0000181d-0000-1000-8000-00805f9b34fb";

export function createScaleController({
  getSetup, getCredentials, getProfiles, getHistory, onDevice, onState, onMeasurement, onBroadcast, onS800Weight, onScaleStatus, onHistoryRecords, onProfileMismatch, onDiagnostic, onTraffic, onBalance, onBaby,
  bluetooth = globalThis.navigator?.bluetooth, secure = globalThis.isSecureContext,
  Client = S400.Client, setTimer = setTimeout, clearTimer = clearTimeout
}: ControllerOptions) {
  let device: BluetoothDevice | null = null, client: ScaleClient | null = null;
  let busy = false, active = false, generation = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let watch: { device: BluetoothDevice; controller: AbortController; listener: (event: BluetoothAdvertisingEvent) => void } | null = null;
  let retries = 0, lastError = "", detectedMac: Uint8Array | null = null;
  let miSession: ReturnType<typeof createMiSession> | null = null;
  const model = () => scaleModel(device?.name || getSetup()?.deviceName);

  function state(status: Connection["status"], message: string) { onState({ status, message }); }
  function clearRetry() {
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
  }
  function stopWatching() {
    if (!watch) return;
    watch.device.removeEventListener("advertisementreceived", watch.listener);
    watch.controller.abort();
    watch = null;
  }
  function scheduleRetry() {
    if (!active || retryTimer !== null || !device) return;
    const delay = model() === "s400" ? Math.min(30000, 2000 * 2 ** Math.min(retries++, 4)) : 30000;
    retryTimer = setTimer(() => { retryTimer = null; void connect(); }, delay);
  }
  async function startWatching() {
    stopWatching();
    if (!active || !device || client || busy) return;
    if (typeof device.watchAdvertisements !== "function") {
      const message = "Broadcast listening is unavailable in this browser. These scales require watchAdvertisements support.";
      if (model() !== "s400") state("error", message);
      onDiagnostic(model() === "s400" ? "Broadcast listening is unavailable in this browser; live connection may still work." : message, true);
      return;
    }
    const selected = device, controller = new AbortController();
    const listener = (event: BluetoothAdvertisingEvent) => {
      if (!active || selected !== device || client || busy) return;
      const currentModel = model();
      const value = event.serviceData.get(currentModel === "mi-body" ? bodyService : currentModel === "mi-weight" ? weightService : service);
      if (!value) return;
      try {
        if (currentModel === "mi-body" || currentModel === "mi-weight") {
          const data = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          if (parseMiFrame(currentModel, data)) clearRetry();
          miSession?.accept(data);
          return;
        }
        const credentials = getCredentials();
        const data = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        onTraffic?.("adv", "ADV 0xFE95", data);
        const embedded = S400Broadcast.embeddedMac(data);
        if (embedded) detectedMac = embedded;
        const mac = credentials.mac ? S400Broadcast.parseMac(credentials.mac) : detectedMac;
        const key = /^[0-9a-f]{32}$/i.test(credentials.bleKey) ? S400.bytes(credentials.bleKey) : null;
        if (currentModel === "s800") {
          if (data.length < 5 || (data[2] | data[3] << 8) !== 0x51e2) return;
          const weight = S400Broadcast.decodeS800(data, key, mac);
          clearRetry();
          if (weight !== null) onS800Weight?.(weight);
        } else {
          const parts = S400Broadcast.decode(data, key, mac);
          if (parts) onBroadcast(parts);
        }
      } catch (error) {
        const message = `Broadcast: ${errorMessage(error)}`;
        if (lastError !== message) onDiagnostic(message, true);
        lastError = message;
      }
    };
    const current = { device: selected, controller, listener };
    watch = current;
    selected.addEventListener("advertisementreceived", listener);
    try {
      await selected.watchAdvertisements({ signal: controller.signal });
      if (watch === current) {
        if (model() !== "s400") state("listening", model() === "s800"
          ? "Listening for S800 broadcasts. Live stabilization is unavailable."
          : "Listening for scale readings. Step on the scale.");
        onDiagnostic("Broadcast listening started.");
      }
    } catch (error) {
      if (watch !== current) return;
      stopWatching();
      if (model() !== "s400") state("error", `Broadcast listening failed: ${errorMessage(error)}`);
      onDiagnostic(`Broadcast listening failed: ${errorMessage(error)}`, true);
    }
  }
  function fail(error: unknown) {
    if (!active) return;
    onScaleStatus?.(null);
    const message = errorMessage(error);
    if (lastError !== message) onDiagnostic(message, true);
    lastError = message;
    const authFailure = /HMAC mismatch|rejected the login confirmation/i.test(message);
    const selectedModel = model();
    if (selectedModel !== "s400") {
      if (selectedModel === "mi-body" || selectedModel === "mi-weight") {
        miSession?.reset();
        miSession = createMiSession(selectedModel, onMeasurement, setTimer, clearTimer);
        if (!/No supported scale GATT characteristic|protocol is not yet supported/i.test(message)) scheduleRetry();
        void startWatching();
      } else if (selectedModel === "s800") {
        if (!getCredentials().bleKey) state("needs-token", "GATT unavailable. Add the S800 BLE key for broadcast fallback.");
        else {
          if (!authFailure && !/No supported scale GATT characteristic|protocol is not yet supported/i.test(message)) scheduleRetry();
          void startWatching();
        }
      } else {
        const unsupported = /No supported scale GATT characteristic|protocol is not yet supported|GATT is unavailable/i.test(message) ||
          error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name);
        state(unsupported ? "error" : "waiting", unsupported ? `GATT: ${message}` : "Waiting for the scale. Reconnecting automatically.");
        if (!unsupported) scheduleRetry();
      }
      return;
    }
    state(authFailure ? "error" : "waiting", authFailure ? "Login failed. Check your token in settings." : "Waiting for the scale. Reconnecting automatically.");
    void startWatching();
    if (!authFailure) scheduleRetry();
  }
  async function connect() {
    if (!active || busy || client || !device) return;
    const selectedModel = model();
    const tokenValue = getCredentials().token;
    if (selectedModel === "s400" && !tokenValue) {
      state("needs-token", "Add your login token in settings.");
      void startWatching();
      return;
    }
    let token: Uint8Array<ArrayBuffer> = new Uint8Array(0);
    try {
      if (selectedModel === "s400") {
        token = S400.parseToken(tokenValue);
        if (!globalThis.crypto?.subtle) throw new Error("Secure cryptography is unavailable in this browser.");
      }
    } catch (error) {
      state("error", errorMessage(error));
      onDiagnostic(errorMessage(error), true);
      return;
    }
    clearRetry();
    stopWatching();
    miSession?.reset();
    miSession = null;
    busy = true;
    const attempt = generation;
    state("connecting", "Connecting to your scale…");
    let current: ScaleClient | undefined;
    try {
      const receive = (measurement: LiveMeasurement | FinalMeasurement) => {
        if (active && generation === attempt && client === current) onMeasurement(measurement);
      };
      const closed = (error: Error) => {
        if (client !== current) return;
        client = null;
        busy = false;
        if (active && generation === attempt) fail(error);
      };
      current = selectedModel === "s400"
        ? new Client(device, message => onDiagnostic(message), receive, closed, (dir, ch, data) => onTraffic?.(dir, ch, data), (s, t) => onBalance?.(s, t), (s, w) => onBaby?.(s, w))
        : new GattScaleClient(device, onDiagnostic, receive, closed, selectedModel);
      client = current;
      await current.connect(token);
      if (!active || generation !== attempt || client !== current) return;
      busy = false;
      retries = 0;
      lastError = "";
      state("connected", "Connected. Step on the scale.");
      onDiagnostic(selectedModel === "s400" ? "Live login successful." : "Scale GATT connection established.");
      if (selectedModel === "s400" && current.hasCommandChannel) {
        void autoSyncScale(current, attempt);
      }
    } catch (error) {
      if (current && client === current) current.close(asError(error));
      else if (!current && active && generation === attempt) { busy = false; fail(error); }
    } finally {
      token.fill(0);
    }
  }
  function checkAvailability(): Pick<Bluetooth, "getDevices" | "requestDevice"> {
    if (!secure) throw new Error("Bluetooth requires HTTPS or localhost.");
    if (!bluetooth) throw new Error("Web Bluetooth is unavailable in this browser.");
    return bluetooth;
  }
  async function start() {
    if (active) return;
    active = true;
    generation++;
    const attempt = generation;
    try {
      const available = checkAvailability();
      const setup = getSetup();
      if (!setup) { state("needs-device", "Choose your scale to get started."); return; }
      if (device?.id === setup.deviceId) { await connect(); return; }
      if (typeof available.getDevices !== "function") {
        state("needs-device", "Select the scale again to reconnect.");
        return;
      }
      state("connecting", "Finding your scale…");
      const devices = await available.getDevices();
      if (!active || generation !== attempt) return;
      device = devices.find(item => item.id === setup.deviceId) || null;
      if (!device && setup.deviceName) {
        const byName = devices.find(item => item.name && item.name === setup.deviceName) || null;
        if (byName) {
          device = byName;
          if (onDevice(byName) === false) {
            state("needs-token", "Enter your scale credentials in settings.");
            return;
          }
        }
      }
      if (!device) { state("needs-device", "Bluetooth permission is missing. Select the scale again."); return; }
      await connect();
    } catch (error) {
      if (!active || generation !== attempt) return;
      state("error", errorMessage(error));
      onDiagnostic(`Could not restore scale: ${errorMessage(error)}`, true);
    }
  }
  async function choose() {
    const attempt = generation;
    try {
      const available = checkAvailability();
      const selected = await available.requestDevice(options);
      if (generation !== attempt) return false;
      stop();
      const connectNow = onDevice(selected);
      device = selected;
      detectedMac = null;
      active = true;
      generation++;
      retries = 0;
      if (connectNow === false) state("needs-token", "Enter your scale credentials in settings.");
      else await connect();
      return true;
    } catch (error) {
      const message = error instanceof Error && error.name === "NotFoundError" ? "No scale selected." : `Could not select scale: ${errorMessage(error)}`;
      state("error", message);
      onDiagnostic(message, true);
      return false;
    }
  }
  function profileStats(profile: Profile, history: MeasurementRecord[]) {
    const records = history.filter(r => r.personId === profile.id).slice().sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
    return { weight: records[0]?.weight ?? null, bodyFat: records[0]?.metrics?.bodyFat ?? null };
  }
  function requireCommandClient(): ScaleClient {
    if (!client || !client.hasCommandChannel) throw new Error("Scale is not connected with MIoT command support.");
    return client;
  }
  async function autoSyncScale(current: ScaleClient, attempt: number) {
    const stillValid = () => active && generation === attempt && client === current;
    try {
      if (current.syncTime) {
        await current.syncTime();
        if (!stillValid()) return;
        onDiagnostic("Scale clock synced.");
      }
    } catch (error) {
      if (stillValid()) onDiagnostic(`Time sync skipped: ${errorMessage(error)}`, true);
    }
    try {
      if (current.getScaleStatus) {
        const status = await current.getScaleStatus();
        if (!stillValid()) return;
        onScaleStatus?.(status);
      }
    } catch (error) {
      if (stillValid()) onDiagnostic(`Scale status read skipped: ${errorMessage(error)}`, true);
    }
    try {
      const profiles = (getProfiles?.() ?? []).filter(p => p.scaleProfileId !== null);
      let conflictingSlot: number | null = null;
      if (current.readScaleUser) {
        try {
          const scaleUser = await current.readScaleUser();
          if (!stillValid()) return;
          if (scaleUser) {
            const siteMatch = profiles.find(p => p.scaleProfileId === scaleUser.slot);
            if (siteMatch) {
              const siteAge = BodyComposition.ageOn(siteMatch.birthday);
              const differs = siteMatch.sex !== scaleUser.sex ||
                Math.round(siteMatch.height) !== scaleUser.height ||
                siteAge !== scaleUser.age;
              if (differs) {
                conflictingSlot = scaleUser.slot;
                onDiagnostic(`Profile mismatch detected in slot ${scaleUser.slot}.`, true);
                onProfileMismatch?.({ slot: scaleUser.slot, scale: scaleUser, site: siteMatch });
              }
            }
          }
        } catch (error) {
          if (stillValid()) onDiagnostic(`Scale user read skipped: ${errorMessage(error)}`, true);
        }
      }
      if (profiles.length && current.syncProfile) {
        const history = getHistory?.() ?? [];
        let synced = 0;
        for (const profile of profiles) {
          if (!stillValid()) return;
          if (profile.scaleProfileId === conflictingSlot) continue;
          const stats = profileStats(profile, history);
          await current.syncProfile(profile, stats.weight, stats.bodyFat);
          synced++;
        }
        if (synced && stillValid()) onDiagnostic(`Synced ${synced} profile(s) to scale.`);
      }
    } catch (error) {
      if (stillValid()) onDiagnostic(`Profile sync skipped: ${errorMessage(error)}`, true);
    }
    try {
      if (current.fetchOfflineRecords) {
        const records = await current.fetchOfflineRecords(false);
        if (!stillValid()) return;
        if (records.length) {
          onHistoryRecords?.(records);
          onDiagnostic(`Fetched ${records.length} historical weigh-in(s) from scale.`);
        }
      }
    } catch (error) {
      if (stillValid()) onDiagnostic(`History fetch skipped: ${errorMessage(error)}`, true);
    }
  }
  async function syncTime() {
    const current = requireCommandClient();
    if (!current.syncTime) throw new Error("Time sync is unavailable.");
    await current.syncTime();
    onDiagnostic("Scale clock synced.");
    await refreshStatus();
  }
  async function refreshStatus(): Promise<ScaleStatus | null> {
    if (!client || !client.hasCommandChannel || !client.getScaleStatus) return null;
    const status = await client.getScaleStatus();
    onScaleStatus?.(status);
    return status;
  }
  async function fetchDiagnostics(): Promise<ScaleDiagnostics | null> {
    if (!client || !client.hasCommandChannel || !client.getDiagnostics) return null;
    const info = await client.getDiagnostics();
    onScaleStatus?.(info.status);
    return info;
  }
  async function syncProfile(profile: Profile, history = getHistory?.() ?? []) {
    if (profile.scaleProfileId === null) return;
    const current = requireCommandClient();
    if (!current.syncProfile) throw new Error("Profile sync is unavailable.");
    const stats = profileStats(profile, history);
    await current.syncProfile(profile, stats.weight, stats.bodyFat);
    onDiagnostic(`Synced profile "${profile.name}" (slot ${profile.scaleProfileId}) to scale.`);
  }
  async function syncProfiles(profiles = getProfiles?.() ?? [], history = getHistory?.() ?? []): Promise<number> {
    const targets = profiles.filter(p => p.scaleProfileId !== null);
    for (const profile of targets) await syncProfile(profile, history);
    return targets.length;
  }
  async function fetchHistory(clearAfter = false): Promise<FinalMeasurement[]> {
    const current = requireCommandClient();
    if (!current.fetchOfflineRecords) throw new Error("History fetch is unavailable.");
    const records = await current.fetchOfflineRecords(clearAfter);
    if (records.length) onHistoryRecords?.(records);
    onDiagnostic(records.length
      ? `Fetched ${records.length} historical weigh-in(s)${clearAfter ? " and cleared scale buffer" : ""}.`
      : "No historical weigh-ins stored on the scale.");
    return records;
  }
  async function setWorkMode(mode: WorkMode) {
    const current = requireCommandClient();
    if (!current.setWorkMode) throw new Error("Work mode is unavailable.");
    await current.setWorkMode(mode);
    onDiagnostic(`Scale work mode set to ${mode}.`);
    await refreshStatus();
  }
  async function setUnit(unit: ScaleUnit) {
    const current = requireCommandClient();
    if (!current.setUnit) throw new Error("Unit setting is unavailable.");
    await current.setUnit(unit);
    onDiagnostic(`Scale unit set to ${unit}.`);
    await refreshStatus();
  }
  async function setHeartRateDetection(enabled: boolean) {
    const current = requireCommandClient();
    if (!current.setHeartRateDetection) throw new Error("Heart rate setting is unavailable.");
    await current.setHeartRateDetection(enabled);
    onDiagnostic(`Scale heart rate detection ${enabled ? "enabled" : "disabled"}.`);
    await refreshStatus();
  }
  function stop() {
    active = false;
    generation++;
    clearRetry();
    stopWatching();
    miSession?.reset();
    miSession = null;
    onScaleStatus?.(null);
    const current = client;
    client = null;
    busy = false;
    if (current) current.close(new Error("Disconnected by you."));
    state("stopped", "Disconnected.");
  }
  async function reconnect() {
    if (!device) { await choose(); return; }
    if (active && device) {
      clearRetry();
      await connect();
    } else {
      await start();
    }
  }
  return {
    start, stop, choose, reconnect,
    syncTime, syncProfile, syncProfiles, fetchHistory,
    setWorkMode, setUnit, setHeartRateDetection, refreshStatus, fetchDiagnostics
  };
}
