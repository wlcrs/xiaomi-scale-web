import test from "node:test";
import assert from "node:assert/strict";
import { GattScaleClient, parseSigBody, parseSigWeight } from "../src/lib/core/gatt-scale.ts";
import { createScaleController } from "../src/lib/core/scale-controller.ts";
import type { Connection, FinalMeasurement, LiveMeasurement } from "../src/lib/types.ts";

class Characteristic extends EventTarget {
  value: DataView | null = null;
  properties = { writeWithoutResponse: true };
  writes: Uint8Array[] = [];
  async startNotifications() {}
  async writeValueWithoutResponse(value: Uint8Array) { this.writes.push(value); }
  notify(bytes: number[]) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event("characteristicvaluechanged"));
  }
}

function fakeDevice(name: string, services: Map<number, Map<number | string, Characteristic>>) {
  const device = Object.assign(new EventTarget(), {
    id: "fake", name,
    gatt: {
      connected: false,
      async connect() {
        this.connected = true;
        return {
          disconnect: () => { this.connected = false; },
          async getPrimaryService(uuid: number) {
            const chars = services.get(uuid);
            if (!chars) throw new DOMException("Missing service", "NotFoundError");
            return { async getCharacteristic(id: number | string) {
              const char = chars.get(id);
              if (!char) throw new DOMException("Missing characteristic", "NotFoundError");
              return char;
            } };
          }
        };
      },
      disconnect() { this.connected = false; }
    }
  });
  return device as unknown as BluetoothDevice;
}

function timestamp() {
  const now = new Date();
  return [now.getFullYear() & 255, now.getFullYear() >> 8, now.getMonth() + 1,
    now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()];
}

test("SIG decoders respect units, optional fields, and invalid frames", () => {
  assert.equal(parseSigWeight(Uint8Array.from([0, 0x80, 0x3e])).weight, 80);
  assert.ok(Math.abs(parseSigWeight(Uint8Array.from([1, 0xe8, 0x03])).weight - 4.5359237) < 1e-8);
  assert.deepEqual(parseSigBody(Uint8Array.from([0, 6, 200, 0, 0x88, 0x13, 0x80, 0x3e])),
    { weight: 80, impedance: 500, sessionId: null });
  assert.throws(() => parseSigWeight(Uint8Array.from([0, 255, 255])), /unsuccessful/);
  assert.throws(() => parseSigWeight(Uint8Array.from([0x23, 0, 1])), /vendor-specific/);
  assert.throws(() => parseSigWeight(Uint8Array.from([2, 0, 1])), /Incomplete/);
  assert.throws(() => parseSigBody(Uint8Array.from([0, 6, 200, 0, 1])), /Incomplete/);
  assert.throws(() => parseSigWeight(Uint8Array.from([2, 0x80, 0x3e, 0xe8, 7, 0, 0, 0, 0, 0])), /invalid measurement time/);
});

test("active SIG GATT subscribes and merges only matching timestamped readings", async () => {
  const weight = new Characteristic(), body = new Characteristic();
  const device = fakeDevice("Other scale", new Map([[0x181d, new Map([[0x2a9d, weight]])], [0x181b, new Map([[0x2a9c, body]])]]));
  const readings: (LiveMeasurement | FinalMeasurement)[] = [], logs: string[] = [];
  const client = new GattScaleClient(device, message => logs.push(message), value => readings.push(value), () => {}, null);
  await client.connect();
  const date = timestamp();
  weight.notify([6, 0x80, 0x3e, ...date, 3]);
  body.notify([6, 2, 200, 0, ...date, 3, 0x88, 0x13]);
  assert.equal(readings.length, 2);
  const first = readings[0] as FinalMeasurement, second = readings[1] as FinalMeasurement;
  assert.equal(first.weight, 80);
  assert.equal(second.impedance, 500);
  assert.equal(second.sessionId, first.sessionId);
  weight.notify([6, 0x80, 0x3e, ...date, 3]);
  assert.equal(readings.length, 2);
  body.notify([6, 2, 200, 0, ...date, 4, 0x88, 0x13]);
  assert.equal(readings.length, 2);
  assert.ok(logs.some(message => message.includes("no safely matched weight")));
  client.close(new Error("stop"));
  weight.notify([0, 0x80, 0x3e]);
  assert.equal(readings.length, 2);
});

test("untimestamped repeated SIG notifications do not create repeated weigh-ins", async () => {
  const weight = new Characteristic();
  const device = fakeDevice("Other scale", new Map([[0x181d, new Map([[0x2a9d, weight]])]]));
  const readings: (LiveMeasurement | FinalMeasurement)[] = [];
  const client = new GattScaleClient(device, () => {}, value => readings.push(value), () => {}, null);
  await client.connect();
  weight.notify([0, 0x80, 0x3e]);
  weight.notify([0, 0x80, 0x3e]);
  assert.equal(readings.length, 1);
  client.close(new Error("stop"));
});

test("Mi body scale enables its GATT stream and emits live frames", async () => {
  const history = new Characteristic();
  const device = fakeDevice("MIBFS", new Map([[0x181b, new Map([["00002a2f-0000-3512-2118-0009af100700", history]])]]));
  const readings: (LiveMeasurement | FinalMeasurement)[] = [];
  const client = new GattScaleClient(device, () => {}, value => readings.push(value), () => {}, "mi-body");
  await client.connect();
  assert.deepEqual([...history.writes[0]], [1, 0x96, 0x8a, 0xbd, 0x62]);
  history.notify([...Buffer.from("0200ea0701010c00000000983a", "hex")]);
  assert.equal(readings[0].type, "live");
  assert.equal(readings[0].weight, 75);
  assert.equal(readings[0].stable, false);
  client.close(new Error("stop"));
});

test("unknown Mi Home GATT protocol is not treated as an S400", async () => {
  const device = fakeDevice("Unknown", new Map([[0xfe95, new Map()]]));
  const client = new GattScaleClient(device, () => {}, () => {}, () => {}, null);
  await assert.rejects(client.connect(), /FE95 alone/);
  client.close(new Error("stop"));
});

test("controller connects an unrecognized name through standard GATT", async () => {
  const weight = new Characteristic();
  const device = fakeDevice("Other scale", new Map([[0x181d, new Map([[0x2a9d, weight]])]]));
  const states: Connection[] = [], readings: (LiveMeasurement | FinalMeasurement)[] = [];
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "fake", deviceName: "Other scale" }),
    getCredentials: () => ({ token: "", bleKey: "", mac: "" }), onDevice: () => {},
    onState: state => states.push(state), onMeasurement: reading => readings.push(reading),
    onBroadcast: () => {}, onDiagnostic: () => {}, secure: true,
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device }
  });
  await controller.start();
  assert.equal(states.at(-1)?.status, "connected");
  weight.notify([0, 0x80, 0x3e]);
  assert.equal(readings[0].weight, 80);
  assert.equal(readings[0].type, "final");
  controller.stop();
  assert.equal(device.gatt?.connected, false);
});

test("Mi body GATT falls back after 30 seconds without live frames", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const history = new Characteristic(), errors: Error[] = [];
  const device = fakeDevice("MIBFS", new Map([[0x181b, new Map([["00002a2f-0000-3512-2118-0009af100700", history]])]]));
  const client = new GattScaleClient(device, () => {}, () => {}, error => errors.push(error), "mi-body");
  await client.connect();
  t.mock.timers.tick(29999);
  assert.equal(errors.length, 0);
  t.mock.timers.tick(1);
  assert.match(errors[0].message, /trying broadcasts/);
  assert.equal(device.gatt?.connected, false);
});

test("Mi weight scale falls back when GATT sends vendor-format frames", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const weight = new Characteristic(), errors: Error[] = [], logs: string[] = [];
  const device = fakeDevice("MI SCALE2", new Map([[0x181d, new Map([[0x2a9d, weight]])]]));
  const client = new GattScaleClient(device, message => logs.push(message), () => {}, error => errors.push(error), "mi-weight");
  await client.connect();
  weight.notify([...Buffer.from("238e4eea070818103913", "hex")]);
  weight.notify([...Buffer.from("238e4eea070818103913", "hex")]);
  assert.equal(logs.filter(message => message.includes("vendor-specific")).length, 1);
  t.mock.timers.tick(30000);
  assert.match(errors[0].message, /trying broadcasts/);
});

test("controller falls back to Mi advertisements after GATT discovery fails", async () => {
  const device = fakeDevice("MI SCALE2", new Map([[0x181d, new Map()]]));
  Object.assign(device, { async watchAdvertisements() {} });
  const states: Connection[] = [], readings: (LiveMeasurement | FinalMeasurement)[] = [];
  const controller = createScaleController({
    getSetup: () => ({ deviceId: "fake", deviceName: "MI SCALE2" }),
    getCredentials: () => ({ token: "", bleKey: "", mac: "" }), onDevice: () => {},
    onState: state => states.push(state), onMeasurement: reading => readings.push(reading),
    onBroadcast: () => {}, onDiagnostic: () => {}, secure: true,
    bluetooth: { getDevices: async () => [device], requestDevice: async () => device }
  });
  await controller.start();
  assert.equal(device.gatt?.connected, false);
  assert.equal(states.at(-1)?.status, "listening");
  const bytes = Uint8Array.from(Buffer.from("226e46ea070818103913", "hex"));
  device.dispatchEvent(Object.assign(new Event("advertisementreceived"), {
    serviceData: new Map([["0000181d-0000-1000-8000-00805f9b34fb", new DataView(bytes.buffer)]])
  }));
  assert.equal(readings.at(-1)?.type, "final");
  controller.stop();
});
