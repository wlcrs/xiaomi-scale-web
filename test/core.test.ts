import test from "node:test";
import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import S from "../src/lib/core/protocol.ts";
import B from "../src/lib/core/broadcast.ts";
import BodyComposition from "../src/lib/core/body-composition.ts";
import type { CalculationMode, FinalMeasurement, LiveMeasurement, Metrics, Sex } from "../src/lib/types.ts";
type Bytes = Uint8Array<ArrayBuffer>;
type Keys = Awaited<ReturnType<typeof S.deriveKeys>>;
const token = S.bytes("00112233445566778899aabb");
const random = S.bytes("00112233445566778899aabbccddeeff");
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function encrypt(keys: Keys, text: string): Bytes {
  const iter = Buffer.from([1, 0]);
  const nonce = Buffer.concat([Buffer.from(keys.deviceIV), Buffer.alloc(4), iter, Buffer.alloc(2)]);
  const cipher = nodeCrypto.createCipheriv("aes-128-ccm", Buffer.from(keys.deviceKey), nonce, { authTagLength: 4 });
  const plain = Buffer.from([0xa0, ...Buffer.from(text)]);
  cipher.setAAD(Buffer.alloc(0), { plaintextLength: plain.length });
  const ct = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return new Uint8Array(Buffer.concat([iter, ct]));
}

class Characteristic {
  scale: FakeScale;
  id: number;
  listeners: (() => void)[];
  value?: DataView;
  constructor(scale: FakeScale, id: number) { this.scale = scale; this.id = id; this.listeners = []; }
  addEventListener(_type: string, fn: () => void) { this.listeners.push(fn); }
  async startNotifications() {}
  notify(data: Uint8Array | number[]) {
    const dataView = new DataView(Uint8Array.from(data).buffer);
    this.value = dataView;
    for (const fn of this.listeners) fn();
  }
  async writeValueWithoutResponse(data: Uint8Array) { await this.scale.write(this.id, Uint8Array.from(data)); }
}

class FakeScale extends EventTarget {
  id = "fake-scale";
  correctToken: Bytes;
  chars: Record<number, Characteristic>;
  gatt: { connected: boolean; connect: () => Promise<{ getPrimaryService: () => Promise<{ getCharacteristic: (id: number) => Promise<Characteristic> }>; disconnect: () => void }>; disconnect: () => void };
  outgoing: Bytes[] | null = null;
  appRandom!: Bytes;
  keys!: Keys;
  sendingInfo?: boolean;
  sentRemote?: boolean;
  info: number[] = [];
  liveFrames: Bytes[] = [];
  constructor(correctToken = token) {
    super();
    this.correctToken = correctToken;
    this.chars = Object.fromEntries([0x10, 0x19, 0x1b].map(id => [id, new Characteristic(this, id)]));
    this.gatt = { connected: false, connect: async () => {
      this.gatt.connected = true;
      return { getPrimaryService: async () => ({ getCharacteristic: async (id: number) => this.chars[id] }), disconnect: () => this.gatt.disconnect() };
    }, disconnect: () => { this.gatt.connected = false; } };
  }
  send(id: number, data: Uint8Array | number[]) { this.chars[id].notify(data); }
  sendParcel(data: Bytes, type: number) {
    const frames: Bytes[] = [];
    for (let i = 0; i < data.length; i += 18) frames.push(S.join(new Uint8Array([frames.length + 1, 0]), data.slice(i, i + 18)));
    this.outgoing = frames;
    this.send(0x19, [0, 0, 0, type, frames.length, 0]);
  }
  async write(id: number, data: Bytes) {
    const value = S.hex(data);
    if (id === 0x19 && value === "0000000b0100") this.send(id, S.bytes("00000101"));
    else if (id === 0x19 && data[0] === 1 && data.length === 18 && !this.sendingInfo) {
      this.appRandom = data.slice(2);
      this.keys = await S.deriveKeys(this.correctToken, this.appRandom, random);
      this.send(id, S.bytes("00000100"));
      this.sendParcel(random, 13);
    } else if (id === 0x19 && value === "00000101" && this.outgoing) {
      const frames = this.outgoing; this.outgoing = null;
      for (const frame of frames) this.send(id, frame);
    } else if (id === 0x19 && value === "00000100" && !this.sentRemote) {
      this.sentRemote = true;
      this.sendParcel(await S.hmac(this.keys.deviceKey, S.join(random, this.appRandom)), 12);
    } else if (id === 0x19 && value === "0000000a0200") {
      this.sendingInfo = true; this.info = [];
      this.send(id, S.bytes("00000101"));
    } else if (id === 0x19 && this.sendingInfo && (data[0] === 1 || data[0] === 2)) {
      this.info.push(...data.slice(2));
      if (data[0] === 2) {
        assert.equal(S.hex(Uint8Array.from(this.info)), S.hex(await S.hmac(this.keys.appKey, S.join(this.appRandom, random))));
        this.send(id, S.bytes("00000100"));
        this.send(0x10, S.bytes("21000000"));
      }
    } else if (id === 0x1b && value === "00000101") {
      for (const frame of this.liveFrames) this.send(id, frame);
    }
  }
  live(text: string) {
    const message = encrypt(this.keys, text);
    this.liveFrames = [];
    for (let i = 0; i < message.length; i += 18) this.liveFrames.push(S.join(new Uint8Array([this.liveFrames.length + 1, 0]), message.slice(i, i + 18)));
    this.send(0x1b, [0, 0, 0, 0, this.liveFrames.length, 0]);
  }
  device(): BluetoothDevice {
    const device = Object.assign(new EventTarget(), { id: this.id }) as BluetoothDevice;
    Object.defineProperty(device, "gatt", { value: this.gatt });
    return device;
  }
}

test("validates the token and identifies a bind key", () => {
  assert.equal(S.hex(S.parseToken("00:11:22:33:44:55:66:77:88:99:aa:bb")), S.hex(token));
  assert.throws(() => S.parseToken("ab".repeat(16)), /bind key/);
  assert.throws(() => S.parseToken("not-a-token"), /24 hexadecimal/);
  assert.equal(S.isTokenFormat("00:11:22:33:44:55:66:77:88:99:AA:BB"), true);
  assert.equal(S.isTokenFormat("0011zz33445566778899aabb"), false);
  assert.equal(S.isBleKeyFormat("00-11-22-33-44-55-66-77-88-99-AA-BB-CC-DD-EE-FF"), true);
  assert.equal(S.isBleKeyFormat("ab".repeat(12)), false);
});

test("decodes CCM with a 4-byte authentication tag and rejects tampering", async () => {
  const keys = await S.deriveKeys(token, random, random);
  const message = encrypt(keys, "723,1");
  assert.deepEqual({ ...S.parsePayload(S.decrypt(keys, message)) }, { type: "live", weight: 72.3, stable: true });
  message[3] ^= 1;
  assert.throws(() => S.decrypt(keys, message));
  assert.equal(S.parsePayload(new Uint8Array([0xa0, 49, 44, 120])), null);
});

test("performs login and processes live and final multi-frame readings", async () => {
  const scale = new FakeScale(), events: (LiveMeasurement | FinalMeasurement)[] = [], errors: Error[] = [], logs: string[] = [];
  const client = new S.Client(scale.device(), message => logs.push(message), event => events.push(event), error => errors.push(error));
  await client.connect(token);
  scale.live("0,0");
  await wait(20);
  assert.equal(events.length, 0);
  scale.live("723,0");
  await wait(20);
  scale.live("0,0,2,723,1,2,1700000000,0,5342,6321");
  await wait(20);
  assert.equal(events.length, 2);
  assert.deepEqual({ ...events[0] }, { type: "live", weight: 72.3, stable: false });
  assert.deepEqual({ ...events[1] }, { type: "final", weight: 72.3, stable: true, profile: 2, timestamp: 1700000000, impedance: 534.2, impedanceLow: 632.1 });
  scale.live("0,0");
  await wait(20);
  assert.equal(events.length, 2);
  scale.live("500,0");
  await wait(20);
  assert.deepEqual({ ...events[2] }, { type: "live", weight: 50, stable: false });
  assert.ok(logs.some(line => line.includes("login accepted")));
  client.close();
  assert.equal(errors.length, 1);
});

test("reports an incorrect or rotated token without sending app authentication", async () => {
  const scale = new FakeScale(), client = new S.Client(scale.device(), () => {}, () => {}, () => {});
  await assert.rejects(client.connect(S.bytes("ffffffffffffffffffffffff")), /HMAC mismatch/);
  assert.equal(scale.sendingInfo, undefined);
  client.close();
});

test("a disconnect rejects pending notification waits", async () => {
  const queue = new S.Queue();
  const pending = queue.next();
  queue.close(new Error("disconnected"));
  await assert.rejects(pending, /disconnected/);
});

test("decrypts S400 broadcasts and requires the correct key and MAC", () => {
  const key = Buffer.from("0123456789abcdef0123456789abcdef", "hex");
  const mac = Buffer.from("aabbccddeeff", "hex"), embedded = Buffer.from(mac).reverse();
  const object = Buffer.alloc(12);
  object.writeUInt16LE(0x6e16, 0); object[2] = 9; object[3] = 2;
  object.writeUInt32LE((723 | (32 << 11) | (6120 << 18)) >>> 0, 4);
  object.writeUInt32LE(1234, 8);
  const header = Buffer.concat([Buffer.from([0x58, 0x50, 0xd9, 0x30, 0x22]), embedded]);
  const counter = Buffer.from([1, 2, 3]);
  const nonce = Buffer.concat([embedded, header.subarray(2, 5), counter]);
  const cipher = nodeCrypto.createCipheriv("aes-128-ccm", key, nonce, { authTagLength: 4 });
  cipher.setAAD(Buffer.from([0x11]), { plaintextLength: object.length });
  const frame = Buffer.concat([header, cipher.update(object), cipher.final(), counter, cipher.getAuthTag()]);
  const result = B.decode(new Uint8Array(frame), new Uint8Array(key), B.parseMac("AA:BB:CC:DD:EE:FF"));
  assert.ok(result);
  assert.deepEqual({ ...result[0] }, { profile: 2, timestamp: 1234, weight: 72.3, heartRate: 82, impedance: 612, impedanceKind: "low" });
  assert.throws(() => B.decode(new Uint8Array(frame), new Uint8Array(16), null), /authentication failed/);
  assert.throws(() => B.decode(new Uint8Array(frame), new Uint8Array(key), B.parseMac("11:22:33:44:55:66")), /does not match/);
  const withoutMac = Buffer.concat([Buffer.from([0x48, 0x50]), frame.subarray(2, 5), frame.subarray(11)]);
  assert.throws(() => B.decode(new Uint8Array(withoutMac), new Uint8Array(key), null), /MAC under Advanced/);
  assert.equal(B.decode(new Uint8Array(withoutMac), new Uint8Array(key), new Uint8Array(mac))?.[0].weight, 72.3);
});

test("all calculation modes match pinned BodyMiScale reference formulas", () => {
  const fixtures: { sex: Sex; height: number; age: number; mode: CalculationMode; weight: number; z50: number; z250: number; expected: Record<string, number | string> }[] =
    fs.readFileSync(new URL("./body-composition-fixtures.jsonl", import.meta.url), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const labels: Record<string, string> = {
    obese: "Obese", overweight: "Overweight", thick_set: "Thick set",
    lack_exercise: "Lack of exercise", balanced: "Balanced", balanced_muscular: "Balanced muscular",
    skinny: "Skinny", balanced_skinny: "Balanced skinny", skinny_muscular: "Skinny muscular"
  };
  for (const f of fixtures) {
    const profile = { sex: f.sex, height: f.height, birthday: `${2020 - f.age}-01-01`, mode: f.mode };
    const measurement = { weight: f.weight, impedance: f.z50, impedanceLow: f.z250 };
    const result = BodyComposition.calculate(profile, measurement, new Date(2020, 0, 2));
    assert.equal(result.missingImpedance, false);
    for (const [key, expected] of Object.entries(f.expected)) {
      const actual = result.metrics[key as keyof Metrics];
      if (key === "bodyType" && typeof expected === "string") assert.equal(actual, labels[expected], `${f.mode} ${key}`);
      else assert.ok(typeof actual === "number" && typeof expected === "number" && Math.abs(actual - expected) < 1e-8, `${f.mode} ${f.sex} age ${f.age}: ${key}: ${actual} != ${expected}`);
    }
    if (f.mode === "s400" || f.mode === "xiaomi_home") {
      const swapped = BodyComposition.calculate(profile, { ...measurement, impedance: f.z250, impedanceLow: f.z50 }, new Date(2020, 0, 2));
      assert.equal(swapped.metrics.bodyFat, result.metrics.bodyFat);
      assert.equal(swapped.metrics.ecw, result.metrics.ecw);
    }
  }
});

test("missing and invalid impedances do not produce composition estimates", () => {
  const profile = { sex: "male", height: 175, birthday: "1985-01-01", mode: "s400" } as const;
  const date = new Date(2020, 0, 2);
  for (const impedanceLow of [undefined, 0, 49, 3001, NaN]) {
    const result = BodyComposition.calculate(profile, { weight: 75, impedance: 620, impedanceLow }, date);
    assert.equal(result.missingImpedance, true);
    assert.equal(result.metrics.bodyFat, undefined);
    assert.equal(result.metrics.ecw, undefined);
    assert.ok((result.metrics.bmr ?? 0) > 0);
  }
  const home = BodyComposition.calculate({ ...profile, mode: "xiaomi_home" }, { weight: 75, impedance: 620 }, date);
  assert.equal(home.metrics.bmr, undefined);
  assert.equal(home.metrics.visceralFat, undefined);
  const single = BodyComposition.calculate({ ...profile, mode: "science" }, { weight: 75, impedanceLow: 620 }, date);
  assert.equal(single.missingImpedance, false);
  assert.ok((single.metrics.bodyFat ?? 0) > 0);
  assert.equal(single.metrics.ecw, undefined);
  assert.throws(() => BodyComposition.calculate(profile, { weight: 0 }, date), /Weight/);
  assert.throws(() => BodyComposition.validateProfile({ ...profile, birthday: "2020-02-31" }, date), /valid date/);
  assert.throws(() => BodyComposition.validateProfile({ ...profile, height: 0 }, date), /Height/);
  const rounded = BodyComposition.calculate({ ...profile, sex: "female", height: 120.25 }, { weight: 45 }, date);
  assert.equal(rounded.metrics.idealWeight, 30.1);
});

function decryptFromApp(keys: Keys, message: Bytes): Bytes {
  const iter = Buffer.from(message.slice(0, 2));
  const nonce = Buffer.concat([Buffer.from(keys.appIV), Buffer.alloc(4), iter, Buffer.alloc(2)]);
  const decipher = nodeCrypto.createDecipheriv("aes-128-ccm", Buffer.from(keys.appKey), nonce, { authTagLength: 4 });
  const ct = Buffer.from(message.slice(2, -4));
  const tag = Buffer.from(message.slice(-4));
  decipher.setAuthTag(tag);
  decipher.setAAD(Buffer.alloc(0), { plaintextLength: ct.length });
  return new Uint8Array(Buffer.concat([decipher.update(ct), decipher.final()]));
}

function encryptFromDev(keys: Keys, plain: Bytes, counter = 1): Bytes {
  const iter = Buffer.from([counter & 0xff, (counter >> 8) & 0xff]);
  const nonce = Buffer.concat([Buffer.from(keys.deviceIV), Buffer.alloc(4), iter, Buffer.alloc(2)]);
  const cipher = nodeCrypto.createCipheriv("aes-128-ccm", Buffer.from(keys.deviceKey), nonce, { authTagLength: 4 });
  cipher.setAAD(Buffer.alloc(0), { plaintextLength: plain.length });
  const ct = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return new Uint8Array(Buffer.concat([iter, ct]));
}

test("encodes MIoT commands, parses 33-field records, and runs S400 command channel", async () => {
  const sample33 = "0,123,2,1,785,68,0,1700000100,210,580,550,28,8,180,320,245,700,15,85,-70,0,1650,0,34,82,739,36,165,620,432,141,4520,3980";
  const parsed = S.parseOfflineRecords(`${sample33}_0,124,3,2,612,0,0,1700000200,250,420,520,22,6,160,240,220,550,10,62,-52,0,1350,0,29,85,686,36,153,459,318,98,5100,4500`);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].weight, 78.5);
  assert.equal(parsed[0].heartRate, 68);
  assert.equal(parsed[0].profile, 2);
  assert.equal(parsed[0].timestamp, 1700000100);
  assert.equal(parsed[0].impedance, 452.0);
  assert.equal(parsed[0].impedanceLow, 398.0);
  assert.equal(parsed[0].historical, true);
  assert.equal(parsed[1].heartRate, null);

  const sample35 = "0,125,2,1,6055,68,0,1700000300,210,580,550,28,100,180,320,245,700,15,85,-70,0,1650,0,34,82,739,36,165,620,432,141,1111,2222,4850,4210";
  const sample35NoImp = "1,126,2,1,6055,0,0,1700000400,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1111,2222,0,0";
  const parsedPro = S.parseOfflineRecords(`${sample35}_${sample35NoImp}`);
  assert.equal(parsedPro.length, 2);
  assert.equal(parsedPro[0].weight, 60.55);
  assert.equal(parsedPro[0].heartRate, 68);
  assert.equal(parsedPro[0].impedance, 485.0);
  assert.equal(parsedPro[0].impedanceLow, 421.0);
  assert.equal(parsedPro[0].historical, true);
  assert.equal(parsedPro[1].weight, 60.55);
  assert.equal(parsedPro[1].impedance, null);
  assert.equal(parsedPro[1].impedanceLow, null);

  class FullFakeScale extends FakeScale {
    cmdFrames: Bytes[] = [];
    expectedCmdFrames = 0;
    devCounter = 1;
    commands: Bytes[] = [];
    constructor() {
      super();
      this.chars[0x1a] = new Characteristic(this, 0x1a);
    }
    sendEncrypted0x1b(plain: Bytes) {
      const msg = encryptFromDev(this.keys, plain, this.devCounter++);
      this.liveFrames = [];
      for (let i = 0; i < msg.length; i += 18) {
        this.liveFrames.push(S.join(new Uint8Array([this.liveFrames.length + 1, 0]), msg.slice(i, i + 18)));
      }
      this.send(0x1b, [0, 0, 0, 0, this.liveFrames.length, 0]);
    }
    override async write(id: number, data: Bytes) {
      if (id === 0x1a) {
        if (data.length >= 6 && data[0] === 0 && data[1] === 0 && data[2] === 0 && data[3] === 0) {
          this.expectedCmdFrames = data[4] | (data[5] << 8);
          this.cmdFrames = [];
          this.send(0x1a, S.bytes("00000101"));
        } else {
          this.cmdFrames.push(data.slice(2));
          if (this.cmdFrames.length === this.expectedCmdFrames) {
            this.send(0x1a, S.bytes("00000100"));
            const plain = decryptFromApp(this.keys, S.join(...this.cmdFrames));
            this.commands.push(plain);
            const tid = plain[2] | (plain[3] << 8);
            const op = plain[4];
            if (op === 0x00) {
              const siid = plain[6];
              const piid = plain[7] | (plain[8] << 8);
              const reply = new Uint8Array([0x0b, 0x20, tid & 0xff, tid >> 8, 0x01, 1, siid, piid & 0xff, piid >> 8, 0, 0]);
              this.sendEncrypted0x1b(reply);
            } else if (op === 0x02) {
              const siid = plain[6], piid = plain[7] | (plain[8] << 8);
              const val = siid === 12 ? 87 : siid === 2 && piid === 1 ? 1 : siid === 2 && piid === 2 ? 1 : siid === 10 ? 0 : 1700000500;
              const type = siid === 2 && piid === 3 ? 0x5 : 0x1;
              const valBytes = type === 0x5 ? new Uint8Array([val & 0xff, (val >> 8) & 0xff, (val >> 16) & 0xff, (val >> 24) & 0xff]) : new Uint8Array([val]);
              const tl = (type << 12) | valBytes.length;
              const reply = S.join(new Uint8Array([13 + valBytes.length, 0x20, tid & 0xff, tid >> 8, 0x03, 1, siid, piid & 0xff, piid >> 8, 0, 0, tl & 0xff, tl >> 8]), valBytes);
              this.sendEncrypted0x1b(reply);
            } else if (op === 0x05) {
              const siid = plain[5], aiid = plain[6] | (plain[7] << 8);
              this.sendEncrypted0x1b(new Uint8Array([7, 0x20, tid & 0xff, tid >> 8, 0x06, 0, 0]));
              if (siid === 9 && aiid === 1) {
                setTimeout(() => {
                  const cntEvt = new Uint8Array([14, 0x20, 0, 0, 0x07, 9, 2, 0, 1, 3, 0, 0x01, 0x10, 1]);
                  this.sendEncrypted0x1b(cntEvt);
                  setTimeout(() => {
                    const recBytes = new TextEncoder().encode(sample33);
                    const tl = (0xA << 12) | recBytes.length;
                    const recEvt = S.join(new Uint8Array([(13 + recBytes.length) & 0xff, 0x20 | ((13 + recBytes.length) >> 8), 0, 0, 0x07, 9, 1, 0, 1, 1, 0, tl & 0xff, tl >> 8]), recBytes);
                    this.sendEncrypted0x1b(recEvt);
                  }, 15);
                }, 15);
              }
            }
          }
        }
        return;
      }
      await super.write(id, data);
    }
  }

  const scale = new FullFakeScale();
  const events: (LiveMeasurement | FinalMeasurement)[] = [];
  const client = new S.Client(scale.device(), () => {}, event => events.push(event), () => {});
  await client.connect(token);
  assert.equal(client.hasCommandChannel, true);

  await client.syncTime(1700000999);
  const status = await client.getScaleStatus();
  assert.equal(status.battery, 87);
  assert.equal(status.unit, null);
  assert.equal(status.heartRateDetection, null);
  assert.equal(status.workMode, "normal");

  const p1 = { id: "p1", name: "Alex", sex: "male" as const, birthday: "1990-01-01", height: 175, mode: "s400" as const, scaleProfileId: 2 };
  await client.syncProfile(p1, 78.5, 21.0);
  await client.setWorkMode("visitor");
  const history = await client.fetchOfflineRecords(false);
  assert.equal(history.length, 1);
  assert.equal(history[0].weight, 78.5);
  assert.equal(history[0].historical, true);

  const liveStr = new TextEncoder().encode("723,4");
  const liveTl = (0xA << 12) | liveStr.length;
  scale.sendEncrypted0x1b(S.join(new Uint8Array([13 + liveStr.length, 0x20, 0, 0, 0x07, 8, 1, 0, 1, 1, 0, liveTl & 0xff, liveTl >> 8]), liveStr));
  await wait(30);
  assert.deepEqual({ ...events[0] }, { type: "live", weight: 72.3, stable: true });
  client.close();
});


import { analyzeTraffic, groupTraffic } from "../src/lib/core/traffic-analyzer.ts";

test("traffic analyzer decodes MIoT, GATT parcel, and MiBeacon byte slices", () => {
  const miotSet = new Uint8Array([0x0f, 0x20, 0x01, 0x00, 0x00, 0x01, 0x02, 0x03, 0x00, 0x04, 0x50, 0x10, 0x20, 0x30, 0x40]);
  const e1 = analyzeTraffic(1, "tx", "MIoT", miotSet, "12:00:00");
  assert.match(e1.summary, /set_properties.*2\/3 \(current-time\)/);
  assert.equal(e1.slices.find(s => s.label === "prop[0].piid")?.value, "3 (current-time)");

  const start = analyzeTraffic(2, "tx", "0x001a", new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x01, 0x00]), "12:00:00");
  assert.match(start.summary, /Parcel start: 1 frame/);
  const ready = analyzeTraffic(3, "rx", "0x001a", new Uint8Array([0x00, 0x00, 0x01, 0x01]), "12:00:01");
  assert.equal(ready.summary, "Parcel READY");
  const frag = analyzeTraffic(4, "tx", "0x001a", new Uint8Array([0x01, 0x00, 0xaa, 0xbb]), "12:00:01");
  const ok = analyzeTraffic(5, "rx", "0x001a", new Uint8Array([0x00, 0x00, 0x01, 0x00]), "12:00:01");

  const groups = groupTraffic([e1, start, ready, frag, ok]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].wire.length, 4);

  const adv = analyzeTraffic(6, "adv", "ADV 0xFE95", new Uint8Array([0x58, 0x58, 0x7b, 0x3e, 0x07, 0x66, 0x55, 0x44, 0x33, 0x22, 0x11, 0xaa, 0xbb, 0x01, 0x00, 0x00, 0xde, 0xad, 0xbe, 0xef]), "12:00:02");
  assert.match(adv.summary, /Xiaomi S400 #7/);
  assert.equal(adv.slices.find(s => s.label === "mac")?.value, "11:22:33:44:55:66");

  const recBytes = new TextEncoder().encode("51,8293551029,1,1,793,55,0,1795926128,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4948,4403");
  const tl = (0xA << 12) | recBytes.length;
  const offlineEvt = S.join(new Uint8Array([13 + recBytes.length, 0x20, 0, 0, 0x07, 9, 1, 0, 1, 1, 0, tl & 0xff, tl >> 8]), recBytes);
  const eOffline = analyzeTraffic(7, "rx", "MIoT", offlineEvt, "12:00:03");
  const parsedArg = eOffline.slices.find(s => s.label === "arg[0].value")?.value ?? "";
  assert.match(parsedArg, /#51, slot 1, 79\.3 kg, HR 55 bpm, Z50 494\.8 Ω, Z250 440\.3 Ω/);

  const proBytes = new TextEncoder().encode("52,8293551030,1,1,6055,62,0,1795926200,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1111,2222,4850,4210");
  const proTl = (0xA << 12) | proBytes.length;
  const proEvt = S.join(new Uint8Array([13 + proBytes.length, 0x20, 0, 0, 0x07, 9, 1, 0, 1, 1, 0, proTl & 0xff, proTl >> 8]), proBytes);
  const ePro = analyzeTraffic(8, "rx", "MIoT", proEvt, "12:00:04");
  const parsedProArg = ePro.slices.find(s => s.label === "arg[0].value")?.value ?? "";
  assert.match(parsedProArg, /#52, slot 1, 60\.55 kg, HR 62 bpm, Z50 485\.0 Ω, Z250 421\.0 Ω/);
});
