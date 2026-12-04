import test from "node:test";
import assert from "node:assert/strict";
import { createScaleController } from "../src/lib/core/scale-controller.ts";
import type { Connection, FinalMeasurement, LiveMeasurement } from "../src/lib/types.ts";

const credentials = { token: "00112233445566778899aabb", bleKey: "", mac: "" };
type ClientConstructor = NonNullable<Parameters<typeof createScaleController>[0]["Client"]>;
type ReadingCallback = (measurement: LiveMeasurement | FinalMeasurement) => void;
type Timer = { id: ReturnType<typeof setTimeout>; fn: () => void; delay: number };
function harness(Client: ClientConstructor, bluetoothOverrides: Partial<Pick<Bluetooth, "getDevices" | "requestDevice">> = {}) {
  const states: Connection[] = [], logs: string[] = [], readings: (LiveMeasurement | FinalMeasurement)[] = [], timers: Timer[] = [];
  const device = Object.assign(new EventTarget(), {
    id: "scale", name: "Xiaomi Scale S400 7D61",
    async watchAdvertisements() {}
  }) as BluetoothDevice;
  const bluetooth = { getDevices: async () => [device], requestDevice: async () => device, ...bluetoothOverrides };
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "scale", deviceName: device.name ?? "" }),
    getCredentials: () => credentials, onDevice: () => {}, onState: state => states.push(state),
    onMeasurement: value => readings.push(value), onBroadcast: () => {}, onDiagnostic: message => logs.push(message),
    bluetooth, secure: true, Client,
    setTimer: (fn, delay) => {
      const id = setTimeout(() => {}, 86400000);
      timers.push({ id, fn, delay });
      return id;
    },
    clearTimer: id => { clearTimeout(id); const index = timers.findIndex(timer => timer.id === id); if (index >= 0) timers.splice(index, 1); }
  });
  return { controller, states, logs, readings, timers, device };
}

test("automatically restores and retries a sleeping scale, then stops cleanly", async () => {
  let attempts = 0;
  const h = harness(class {
    onClose: (error: Error) => void;
    constructor(_device: BluetoothDevice, _log: (message: string) => void, _measurement: ReadingCallback, close: (error: Error) => void) { this.onClose = close; }
    async connect() { if (++attempts === 1) throw new Error("Scale is asleep"); }
    close(error: Error) { this.onClose(error); }
  });
  await h.controller.start();
  assert.equal(h.states.at(-1)?.status, "waiting");
  assert.equal(h.timers[0].delay, 2000);
  const timer = h.timers.shift()!;
  clearTimeout(timer.id);
  timer.fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.states.at(-1)?.status, "connected");
  assert.equal(attempts, 2);
  h.controller.stop();
  assert.equal(h.states.at(-1)?.status, "stopped");
  assert.equal(h.timers.length, 0);
});

test("authentication failures do not retry automatically", async () => {
  const h = harness(class {
    onClose: (error: Error) => void;
    constructor(_device: BluetoothDevice, _log: (message: string) => void, _measurement: ReadingCallback, close: (error: Error) => void) { this.onClose = close; }
    async connect() { throw new Error("Token verification failed (HMAC mismatch)."); }
    close(error: Error) { this.onClose(error); }
  });
  await h.controller.start();
  assert.equal(h.states.at(-1)?.status, "error");
  assert.match(h.states.at(-1)?.message ?? "", /token/i);
  assert.equal(h.timers.length, 0);
});

test("cancelling an in-flight connection suppresses late readings and retries", async () => {
  let finish!: () => void, emit!: ReadingCallback;
  const h = harness(class {
    onClose: (error: Error) => void;
    constructor(_device: BluetoothDevice, _log: (message: string) => void, onMeasurement: ReadingCallback, close: (error: Error) => void) { emit = onMeasurement; this.onClose = close; }
    connect() { return new Promise<void>(resolve => { finish = resolve; }); }
    close(error: Error) { this.onClose(error); }
  });
  const pending = h.controller.start();
  await new Promise(resolve => setImmediate(resolve));
  h.controller.stop();
  emit({ type: "live", weight: 75, stable: false });
  finish();
  await pending;
  assert.deepEqual(h.readings, []);
  assert.equal(h.states.at(-1)?.status, "stopped");
  assert.equal(h.timers.length, 0);
});

test("manual fallback opens a picker with scale service access even after permission is missing", async () => {
  let options: RequestDeviceOptions | undefined;
  const h = harness(class {
    async connect() {}
    close() {}
  }, { getDevices: async () => [], requestDevice: async value => { options = value; return Object.assign(new EventTarget(), { id: "new", name: "Xiaomi Scale S400" }) as BluetoothDevice; } });
  await h.controller.start();
  assert.equal(h.states.at(-1)?.status, "needs-device");
  await h.controller.reconnect();
  assert.ok(options && "acceptAllDevices" in options && options.acceptAllDevices);
  assert.deepEqual(options.optionalServices, [0xfe95, 0x181b, 0x181d]);
  assert.equal(h.states.at(-1)?.status, "connected");
  h.controller.stop();
});

test("a selected S400 can defer login until credentials are entered", async () => {
  let attempts = 0;
  const states: Connection[] = [];
  const device = Object.assign(new EventTarget(), { id: "s400", name: "Xiaomi Scale S400" }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: device.id, deviceName: device.name ?? "" }),
    getCredentials: () => credentials, onDevice: () => false,
    onState: state => states.push(state), onMeasurement: () => {}, onBroadcast: () => {}, onDiagnostic: () => {},
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device }, secure: true,
    Client: class { async connect() { attempts++; } close() {} }
  });
  await controller.choose();
  assert.equal(attempts, 0);
  assert.equal(states.at(-1)?.status, "needs-token");
  assert.match(states.at(-1)?.message ?? "", /credentials/);
  await controller.reconnect();
  assert.equal(attempts, 1);
  assert.equal(states.at(-1)?.status, "connected");
  controller.stop();
});

test("Mi Scale advertisements work without a token and stop delivering after disconnect", async () => {
  const states: Connection[] = [], readings: (LiveMeasurement | FinalMeasurement)[] = [];
  const device = Object.assign(new EventTarget(), {
    id: "mi", name: "MI SCALE2", async watchAdvertisements() {}
  }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "mi", deviceName: "MI SCALE2" }),
    getCredentials: () => ({ token: "", bleKey: "", mac: "" }), onDevice: () => {},
    onState: state => states.push(state), onMeasurement: reading => readings.push(reading),
    onBroadcast: () => {}, onDiagnostic: () => {}, secure: true,
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device }
  });
  await controller.start();
  assert.equal(states.at(-1)?.status, "listening");
  const bytes = Uint8Array.from(Buffer.from("226e46ea070818103913", "hex"));
  const emit = () => device.dispatchEvent(Object.assign(new Event("advertisementreceived"), {
    serviceData: new Map([["0000181d-0000-1000-8000-00805f9b34fb", new DataView(bytes.buffer)]])
  }));
  emit();
  assert.deepEqual(readings.map(reading => reading.type), ["live", "final"]);
  emit();
  assert.equal(readings.length, 2);
  controller.stop();
  emit();
  assert.equal(readings.length, 2);
});

test("passive scales report missing advertisement support", async () => {
  const states: Connection[] = [];
  const device = Object.assign(new EventTarget(), { id: "mi", name: "MIBFS" }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "mi", deviceName: "MIBFS" }),
    getCredentials: () => ({ token: "", bleKey: "", mac: "" }), onDevice: () => {},
    onState: state => states.push(state), onMeasurement: () => {}, onBroadcast: () => {},
    onDiagnostic: () => {}, secure: true,
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device }
  });
  await controller.start();
  assert.equal(states.at(-1)?.status, "error");
  assert.match(states.at(-1)?.message ?? "", /watchAdvertisements/);
  controller.stop();
});

test("S800 requires a BLE key and reports decoded weight without a live or final event", async () => {
  const states: Connection[] = [], weights: number[] = [], readings: (LiveMeasurement | FinalMeasurement)[] = [];
  let bleKey = "";
  const device = Object.assign(new EventTarget(), {
    id: "s800", name: "Mijia Scale S800 A1AB", async watchAdvertisements() {}
  }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "s800", deviceName: device.name ?? "" }),
    getCredentials: () => ({ token: "", bleKey, mac: "" }), onDevice: () => {},
    onState: state => states.push(state), onMeasurement: reading => readings.push(reading),
    onBroadcast: () => {}, onS800Weight: weight => weights.push(weight), onDiagnostic: () => {},
    secure: true, bluetooth: { getDevices: async () => [device], requestDevice: async () => device }
  });
  await controller.start();
  assert.equal(states.at(-1)?.status, "needs-token");
  bleKey = "000102030405060708090a0b0c0d0e0f";
  await controller.reconnect();
  assert.equal(states.at(-1)?.status, "listening");
  const bytes = Uint8Array.from(Buffer.from("5859e2515b01000000000226d226b545cd7ec33c97c7b80100000bb875c8", "hex"));
  device.dispatchEvent(Object.assign(new Event("advertisementreceived"), {
    serviceData: new Map([["0000fe95-0000-1000-8000-00805f9b34fb", new DataView(bytes.buffer)]])
  }));
  assert.deepEqual(weights, [82.4]);
  assert.deepEqual(readings, []);
  controller.stop();
});

test("automatically syncs clock, profiles, status, and historical weigh-ins on S400 connect", async () => {
  const calls: string[] = [];
  const statuses: unknown[] = [];
  const imported: FinalMeasurement[][] = [];
  const device = Object.assign(new EventTarget(), { id: "s400", name: "Xiaomi Scale S400" }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "s400", deviceName: "Xiaomi Scale S400" }),
    getCredentials: () => credentials,
    getProfiles: () => [
      { id: "p1", name: "Alex", sex: "male", birthday: "1990-01-01", height: 175, mode: "s400", scaleProfileId: 1 },
      { id: "p2", name: "NoSlot", sex: "female", birthday: "1992-01-01", height: 165, mode: "s400", scaleProfileId: null }
    ],
    getHistory: () => [],
    onDevice: () => {},
    onState: () => {},
    onMeasurement: () => {},
    onBroadcast: () => {},
    onScaleStatus: s => statuses.push(s),
    onHistoryRecords: r => imported.push(r),
    onDiagnostic: () => {},
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device },
    secure: true,
    Client: class {
      hasCommandChannel = true;
      async connect() { calls.push("connect"); }
      close() {}
      async syncTime() { calls.push("syncTime"); return 1700000000; }
      async getScaleStatus() {
        calls.push("getScaleStatus");
        return { battery: 90, unit: "kg" as const, heartRateDetection: true, scaleTime: 1700000000, workMode: "normal" as const };
      }
      async syncProfile(p: { name: string }) { calls.push(`syncProfile:${p.name}`); }
      async fetchOfflineRecords() {
        calls.push("fetchOfflineRecords");
        return [{ type: "final" as const, stable: true, weight: 70, profile: 1, timestamp: 1700000000, impedance: 500, impedanceLow: 450, historical: true }];
      }
    }
  });
  await controller.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(calls, ["connect", "syncTime", "getScaleStatus", "syncProfile:Alex", "fetchOfflineRecords"]);
  assert.equal(statuses.length, 1);
  assert.equal(imported.length, 1);
  assert.equal(imported[0][0].weight, 70);
  controller.stop();
});

test("detects profile mismatch on scale slot and avoids overwriting it during auto-sync", async () => {
  const synced: string[] = [];
  const mismatches: { slot: number; siteName: string; scaleHeight: number }[] = [];
  const device = Object.assign(new EventTarget(), { id: "s400", name: "Xiaomi Scale S400" }) as BluetoothDevice;
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "s400", deviceName: "Xiaomi Scale S400" }),
    getCredentials: () => credentials,
    getProfiles: () => [
      { id: "p1", name: "Alex", sex: "male", birthday: "1990-01-01", height: 175, mode: "s400", scaleProfileId: 1 },
      { id: "p2", name: "Sam", sex: "female", birthday: "1992-01-01", height: 165, mode: "s400", scaleProfileId: 2 }
    ],
    getHistory: () => [],
    onDevice: () => {},
    onState: () => {},
    onMeasurement: () => {},
    onBroadcast: () => {},
    onProfileMismatch: m => mismatches.push({ slot: m.slot, siteName: m.site.name, scaleHeight: m.scale.height }),
    onDiagnostic: () => {},
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device },
    secure: true,
    Client: class {
      hasCommandChannel = true;
      async connect() {}
      close() {}
      async readScaleUser() {
        return { slot: 1, age: 30, sex: "female" as const, height: 162, weight: 60 };
      }
      async syncProfile(p: { name: string }) { synced.push(p.name); }
    }
  });
  await controller.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(mismatches, [{ slot: 1, siteName: "Alex", scaleHeight: 162 }]);
  assert.deepEqual(synced, ["Sam"]);
  controller.stop();
});
