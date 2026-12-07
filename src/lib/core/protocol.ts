/* Mi Home v2 login and S400 CMTP/MIoT framing, based on xiaomi-s400-live (Apache-2.0) and xiaomi-s400-re. */
import sjcl from "sjcl";
import type { LiveMeasurement, FinalMeasurement, Profile, ScaleDeviceInfo, ScaleDiagnostics, ScaleStatus, ScaleUnit, ScaleUserProfile, WorkMode } from "../types.ts";
import BodyComposition from "./body-composition.ts";
import type { TrafficDirection } from "./traffic-analyzer.ts";

type Bytes = Uint8Array<ArrayBuffer>;
interface SessionKeys { deviceKey: Bytes; appKey: Bytes; deviceIV: Bytes; appIV: Bytes }

export type MiotValue = number | bigint | boolean | string;
export interface MiotArg { piid: number; type: number; value: MiotValue }
export type MiotMessage =
  | { tid: number; op: 0x01 | 0x03; properties: { siid: number; piid: number; code: number; value?: MiotValue }[] }
  | { tid: number; op: 0x06; code: number }
  | { tid: number; op: 0x07; siid: number; eiid: number; values: Record<number, MiotValue> };

"use strict";

const S400 = (() => {
  const bytes = (hex: string): Bytes => Uint8Array.from(hex.match(/../g) || [], x => parseInt(x, 16));
  const hex = (data: Uint8Array) => Array.from(data, x => x.toString(16).padStart(2, "0")).join("");
  const join = (...parts: Uint8Array[]): Bytes => {
    const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  };
  const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  const READY = bytes("00000101");
  const OK = bytes("00000100");
  const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const normalizeCredential = (value: string) => value.trim().replace(/[\s:-]/g, "").toLowerCase();
  const isTokenFormat = (value: string) => /^[0-9a-f]{24}$/.test(normalizeCredential(value));
  const isBleKeyFormat = (value: string) => /^[0-9a-f]{32}$/.test(normalizeCredential(value));

  const MIOT_TYPE = { BOOL: 0x0, UINT8: 0x1, UINT16: 0x2, UINT32: 0x5, UINT64: 0x6, STRING: 0xA } as const;
  const WORK_MODE_MAP: Record<WorkMode, number> = { normal: 0, baby: 1, balance: 2, visitor: 3, once: 4 };
  const WORK_MODE_REV: Record<number, WorkMode> = { 0: "normal", 1: "baby", 2: "balance", 3: "visitor", 4: "once" };

  function parseToken(value: string) {
    const normalized = normalizeCredential(value);
    if (isBleKeyFormat(normalized)) {
      throw new Error("That looks like a 16-byte BLE KEY / bind key. Live login needs the separate 12-byte TOKEN (24 hex characters).");
    }
    if (!isTokenFormat(normalized)) {
      throw new Error("Invalid token format. Enter exactly 24 hexadecimal characters (12 bytes), without labels.");
    }
    return bytes(normalized);
  }

  class Queue {
    items: Bytes[];
    waiter: { resolve: (value: Bytes) => void; reject: (error: Error) => void } | null;
    error: Error | null;
    constructor() { this.items = []; this.waiter = null; this.error = null; }
    push(item: Bytes) {
      if (this.error) return;
      if (this.waiter) { const waiter = this.waiter; this.waiter = null; waiter.resolve(item); }
      else this.items.push(item);
    }
    next(timeout = 0): Promise<Bytes> {
      if (this.items.length) return Promise.resolve(this.items.shift()!);
      if (this.error) return Promise.reject(this.error);
      if (this.waiter) return Promise.reject(new Error("Already waiting for a notification."));
      return new Promise<Bytes>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        this.waiter = {
          resolve: value => { clearTimeout(timer); resolve(value); },
          reject: error => { clearTimeout(timer); reject(error); }
        };
        if (timeout) timer = setTimeout(() => {
          this.waiter = null;
          reject(new Error("Timed out waiting for the scale. Wake it, keep it nearby, and retry; close other apps using it."));
        }, timeout);
      });
    }
    close(error: Error) {
      this.error = error;
      this.items = [];
      if (this.waiter) { const waiter = this.waiter; this.waiter = null; waiter.reject(error); }
    }
  }

  async function deriveKeys(token: Bytes, appRandom: Bytes, deviceRandom: Bytes): Promise<SessionKeys> {
    const material = await crypto.subtle.importKey("raw", token, "HKDF", false, ["deriveBits"]);
    const derived = new Uint8Array(await crypto.subtle.deriveBits({
      name: "HKDF", hash: "SHA-256", salt: join(appRandom, deviceRandom),
      info: new TextEncoder().encode("mible-login-info")
    }, material, 512));
    return {
      deviceKey: derived.slice(0, 16),
      appKey: derived.slice(16, 32),
      deviceIV: derived.slice(32, 36),
      appIV: derived.slice(36, 40)
    };
  }

  async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
    const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", imported, data));
  }

  function decrypt(keys: SessionKeys, message: Bytes): Bytes {
    if (message.length < 6) throw new Error("Encrypted message is too short.");
    const nonce = join(keys.deviceIV, new Uint8Array(4), message.slice(0, 2), new Uint8Array(2));
    const codec = sjcl.codec.hex;
    const cipher = new sjcl.cipher.aes(codec.toBits(hex(keys.deviceKey)));
    const plain = sjcl.mode.ccm.decrypt(cipher, codec.toBits(hex(message.slice(2))), codec.toBits(hex(nonce)), [], 32);
    return bytes(codec.fromBits(plain));
  }

  function encrypt(keys: SessionKeys, counter: number, plaintext: Bytes): Bytes {
    const iter = new Uint8Array([counter & 0xff, (counter >> 8) & 0xff]);
    const nonce = join(keys.appIV, new Uint8Array(4), iter, new Uint8Array(2));
    const codec = sjcl.codec.hex;
    const cipher = new sjcl.cipher.aes(codec.toBits(hex(keys.appKey)));
    const ct = sjcl.mode.ccm.encrypt(cipher, codec.toBits(hex(plaintext)), codec.toBits(hex(nonce)), [], 32);
    return join(iter, bytes(codec.fromBits(ct)));
  }

  function encodeValue(type: number, value: MiotValue): Bytes {
    if (type === MIOT_TYPE.BOOL) return new Uint8Array([value ? 1 : 0]);
    if (type === MIOT_TYPE.UINT8) return new Uint8Array([Number(value) & 0xff]);
    if (type === MIOT_TYPE.UINT16) {
      const v = Number(value);
      return new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
    }
    if (type === MIOT_TYPE.UINT32) {
      const buf = new Uint8Array(4);
      new DataView(buf.buffer).setUint32(0, Number(value) >>> 0, true);
      return buf;
    }
    if (type === MIOT_TYPE.UINT64) {
      const buf = new Uint8Array(8);
      new DataView(buf.buffer).setBigUint64(0, BigInt(value), true);
      return buf;
    }
    if (type === MIOT_TYPE.STRING) return new TextEncoder().encode(String(value));
    throw new Error(`Unsupported MIoT type: ${type}`);
  }

  function encodeArgs(args: MiotArg[]): Bytes {
    const parts: Uint8Array[] = [];
    for (const arg of args) {
      const val = encodeValue(arg.type, arg.value);
      const typeLen = ((arg.type & 0x0f) << 12) | (val.length & 0x0fff);
      parts.push(new Uint8Array([arg.piid & 0xff, (arg.piid >> 8) & 0xff, typeLen & 0xff, (typeLen >> 8) & 0xff]), val);
    }
    return join(...parts);
  }

  function encodeMiotFrame(tid: number, op: number, body: Bytes): Bytes {
    const totalLen = 5 + body.length;
    const header = 0x2000 | totalLen;
    return join(new Uint8Array([header & 0xff, (header >> 8) & 0xff, tid & 0xff, (tid >> 8) & 0xff, op]), body);
  }

  function encodeGetProperties(tid: number, pairs: [number, number][]): Bytes {
    const body = new Uint8Array(1 + pairs.length * 3);
    body[0] = pairs.length;
    pairs.forEach(([siid, piid], i) => {
      const off = 1 + i * 3;
      body[off] = siid;
      body[off + 1] = piid & 0xff;
      body[off + 2] = (piid >> 8) & 0xff;
    });
    return encodeMiotFrame(tid, 0x02, body);
  }

  function encodeSetProperties(tid: number, siid: number, props: MiotArg[]): Bytes {
    const parts: Uint8Array[] = [new Uint8Array([props.length])];
    for (const prop of props) {
      parts.push(new Uint8Array([siid]), encodeArgs([prop]));
    }
    return encodeMiotFrame(tid, 0x00, join(...parts));
  }

  function encodeAction(tid: number, siid: number, aiid: number, args: MiotArg[]): Bytes {
    return encodeMiotFrame(tid, 0x05, join(new Uint8Array([siid, aiid & 0xff, (aiid >> 8) & 0xff, args.length]), encodeArgs(args)));
  }

  function decodeTypedValue(type: number, raw: Uint8Array): MiotValue {
    if (type === MIOT_TYPE.STRING) return new TextDecoder("ascii").decode(raw).replace(/\0+$/, "");
    if (type === MIOT_TYPE.BOOL) return raw[0] !== 0;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (raw.length === 1) return view.getUint8(0);
    if (raw.length === 2) return view.getUint16(0, true);
    if (raw.length === 4) return view.getUint32(0, true);
    if (raw.length === 8) return view.getBigUint64(0, true);
    let val = 0;
    for (let i = raw.length - 1; i >= 0; i--) val = val * 256 + raw[i];
    return val;
  }

  function parseMiotMessage(data: Bytes): MiotMessage | null {
    if (data.length < 5 || (data[1] >> 4) !== 0x2) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const tid = view.getUint16(2, true);
    const op = data[4];
    if (op === 0x06) {
      if (data.length < 7) return null;
      return { tid, op: 0x06, code: view.getInt16(5, true) };
    }
    if (op === 0x01 || op === 0x03) {
      if (data.length < 6) return null;
      const count = data[5];
      let pos = 6;
      const properties: { siid: number; piid: number; code: number; value?: MiotValue }[] = [];
      for (let i = 0; i < count && pos + 5 <= data.length; i++) {
        const siid = data[pos];
        const piid = view.getUint16(pos + 1, true);
        const code = view.getInt16(pos + 3, true);
        pos += 5;
        if (op === 0x03 && code === 0 && pos + 2 <= data.length) {
          const typeLen = view.getUint16(pos, true);
          const len = typeLen & 0x0fff;
          const type = typeLen >> 12;
          if (pos + 2 + len <= data.length) {
            const value = decodeTypedValue(type, data.subarray(pos + 2, pos + 2 + len));
            properties.push({ siid, piid, code, value });
            pos += 2 + len;
            continue;
          }
        }
        properties.push({ siid, piid, code });
      }
      return { tid, op, properties };
    }
    if (op === 0x07) {
      if (data.length < 9) return null;
      const siid = data[5];
      const eiid = view.getUint16(6, true);
      const argc = data[8];
      let pos = 9;
      const values: Record<number, MiotValue> = {};
      for (let i = 0; i < argc && pos + 4 <= data.length; i++) {
        const piid = view.getUint16(pos, true);
        const typeLen = view.getUint16(pos + 2, true);
        pos += 4;
        const len = typeLen & 0x0fff;
        const type = typeLen >> 12;
        if (pos + len > data.length) return null;
        values[piid] = decodeTypedValue(type, data.subarray(pos, pos + len));
        pos += len;
      }
      return { tid, op: 0x07, siid, eiid, values };
    }
    return null;
  }

  function parseCsvRecord(text: string, historical = false): FinalMeasurement | null {
    const parts = text.replace(/\0+$/, "").trim().split(",");
    const number = (value: string | undefined) => /^-?\d+$/.test(value || "") ? Number(value) : null;
    if (parts.length >= 33) {
      const isPro = parts.length >= 35;
      const profile = number(parts[2]);
      const weight = number(parts[4]);
      const hr = number(parts[5]);
      const timestamp = number(parts[7]);
      const z50 = number(isPro ? parts[33] : parts[31]);
      const z250 = number(isPro ? parts[34] : parts[32]);
      if (weight === null) return null;
      const result: FinalMeasurement = {
        type: "final",
        stable: true,
        weight: isPro ? weight / 100 : weight / 10,
        profile,
        timestamp,
        heartRate: hr !== null && hr > 0 ? hr : null,
        impedance: z50 !== null && z50 > 0 ? z50 / 10 : null,
        impedanceLow: z250 !== null && z250 > 0 ? z250 / 10 : null
      };
      if (historical) result.historical = true;
      return result;
    }
    if (parts.length >= 8) {
      const weight = number(parts[3]), impedance = number(parts.at(-2)), low = number(parts.at(-1));
      if (weight === null || !["0", "1"].includes(parts[4])) return null;
      const result: FinalMeasurement = {
        type: "final", weight: weight / 10, stable: parts[4] === "1",
        profile: number(parts[2]), timestamp: number(parts[6]),
        impedance: impedance === null ? null : impedance / 10,
        impedanceLow: low === null ? null : low / 10
      };
      if (historical) result.historical = true;
      return result;
    }
    return null;
  }

  function parseOfflineRecords(text: string): FinalMeasurement[] {
    const out: FinalMeasurement[] = [];
    for (const chunk of text.split("_")) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      const parsed = parseCsvRecord(trimmed, true);
      if (parsed) out.push(parsed);
    }
    return out;
  }

  function parsePayload(payload: Bytes): LiveMeasurement | FinalMeasurement | null {
    const index = payload.indexOf(0xa0);
    if (index < 0) return null;
    const text = new TextDecoder("ascii").decode(payload.slice(index + 1)).replace(/\0+$/, "").trim();
    const parts = text.split(",");
    const number = (value: string | undefined) => /^-?\d+$/.test(value || "") ? Number(value) : null;
    if (parts.length === 2) {
      const weight = number(parts[0]);
      if (weight === null || !["0", "1", "4"].includes(parts[1])) return null;
      return { type: "live", weight: weight / 10, stable: parts[1] === "1" || parts[1] === "4" };
    }
    return parseCsvRecord(text, false);
  }

  async function optionalCharacteristic(service: BluetoothRemoteGATTService, id: number) {
    try { return await service.getCharacteristic(id); }
    catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return null;
      throw error;
    }
  }

  class Client {
    device: BluetoothDevice;
    log: (message: string) => void;
    onMeasurement: (measurement: LiveMeasurement | FinalMeasurement) => void;
    onError: (error: Error) => void;
    onTraffic?: (direction: TrafficDirection, channel: string, data: Bytes) => void;
    onBalance?: (status: number, balanceTime: number) => void;
    onBaby?: (status: number, weightKg: number) => void;
    queues: Record<number, Queue>;
    chars: Record<number, BluetoothRemoteGATTCharacteristic>;
    closed: boolean;
    onDisconnect: () => void;
    keys: SessionKeys | null = null;
    hasCommandChannel = false;
    private appCounter = 1;
    private nextTid = 1;
    private lastRxAt = 0;
    private commandQueue: Promise<unknown> = Promise.resolve();
    private pending = new Map<number, { resolve: (msg: MiotMessage) => void; reject: (err: Error) => void }>();
    private offlineWaiter: {
      count: number | null;
      records: FinalMeasurement[];
      onChunk: () => void;
      done: () => void;
    } | null = null;

    constructor(device: BluetoothDevice, log: (message: string) => void,
      onMeasurement: (measurement: LiveMeasurement | FinalMeasurement) => void, onError: (error: Error) => void,
      onTraffic?: (direction: TrafficDirection, channel: string, data: Bytes) => void,
      onBalance?: (status: number, balanceTime: number) => void,
      onBaby?: (status: number, weightKg: number) => void) {
      this.device = device; this.log = log; this.onMeasurement = onMeasurement; this.onError = onError; this.onTraffic = onTraffic; this.onBalance = onBalance; this.onBaby = onBaby;
      this.queues = {}; this.chars = {}; this.closed = false;
      this.onDisconnect = () => this.close(new Error("Bluetooth disconnected. Wake the scale and reconnect."));
      device.addEventListener("gattserverdisconnected", this.onDisconnect);
    }
    close(error = new Error("Connection closed.")) {
      if (this.closed) return;
      this.closed = true;
      for (const queue of Object.values(this.queues)) queue.close(error);
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      this.device.removeEventListener("gattserverdisconnected", this.onDisconnect);
      if (this.device.gatt?.connected) this.device.gatt.disconnect();
      this.onError(error);
    }
    async write(id: number, value: Bytes) {
      if (this.closed) throw new Error("Connection closed.");
      const characteristic = this.chars[id];
      if (!characteristic) throw new Error(`Characteristic 0x${id.toString(16)} is not available.`);
      this.onTraffic?.("tx", `0x${id.toString(16).padStart(4, "0")}`, value);
      const canNoResp = characteristic.properties ? characteristic.properties.writeWithoutResponse : typeof characteristic.writeValueWithoutResponse === "function";
      if (canNoResp && typeof characteristic.writeValueWithoutResponse === "function") {
        await characteristic.writeValueWithoutResponse(value);
      } else if (typeof characteristic.writeValueWithResponse === "function") {
        await characteristic.writeValueWithResponse(value);
      } else {
        await characteristic.writeValue(value);
      }
    }
    async subscribe(service: BluetoothRemoteGATTService, id: number, optional = false): Promise<boolean> {
      const characteristic = optional ? await optionalCharacteristic(service, id) : await service.getCharacteristic(id);
      if (!characteristic) return false;
      const queue = this.queues[id] = new Queue();
      this.chars[id] = characteristic;
      characteristic.addEventListener("characteristicvaluechanged", () => {
        const view = characteristic.value;
        if (!view) { queue.close(new Error("Received a notification without a value.")); return; }
        this.lastRxAt = Date.now();
        const copy = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
        this.onTraffic?.("rx", `0x${id.toString(16).padStart(4, "0")}`, copy);
        queue.push(copy);
      });
      await characteristic.startNotifications();
      return true;
    }
    async connect(token: Bytes) {
      this.log("Connecting to the selected device.");
      if (!this.device.gatt) throw new Error("Bluetooth GATT is unavailable for this device.");
      const server = await this.device.gatt.connect();
      if (this.closed) { server.disconnect(); throw new Error("Connection closed."); }
      this.log("Bluetooth connected. Finding Mi Home service.");
      const service = await server.getPrimaryService(0xfe95);
      for (const id of [0x10, 0x19, 0x1b]) await this.subscribe(service, id);
      this.hasCommandChannel = await this.subscribe(service, 0x1a, true);
      await this.subscribe(service, 0x17, true);
      await this.subscribe(service, 0x1c, true);
      this.log("Authentication and live channel notifications enabled.");
      await pause(300);
      this.log("Authenticating with the 12-byte token.");
      const keys = await this.login(token);
      this.keys = keys;
      this.log("Token verified and login accepted. Step on the scale.");
      this.pump(keys).catch(error => {
        if (!this.closed) this.close(error);
      });
      if (this.hasCommandChannel) await this.drainUnsolicited();
    }
    private async drainUnsolicited() {
      const start = Date.now();
      this.lastRxAt = start;
      while (!this.closed && Date.now() - start < 800) {
        await pause(120);
        if (Date.now() - this.lastRxAt >= 180) break;
      }
    }
    async expect(id: number, expected: Bytes, stage: string) {
      const value = await this.queues[id].next(8000);
      if (!equal(value, expected)) {
        if (id === 0x10 && equal(value, bytes("23000000"))) throw new Error("The scale rejected the login confirmation. Check the token and try reconnecting.");
        throw new Error(`Unexpected scale response during ${stage} (${value.length} bytes).`);
      }
    }
    async parcel(data: Bytes, charId = 0x19) {
      const gap = charId === 0x1a ? 25 : 50;
      for (let offset = 0; offset < data.length; offset += 18) {
        const n = Math.floor(offset / 18) + 1;
        await this.write(charId, join(new Uint8Array([n & 255, n >> 8]), data.slice(offset, offset + 18)));
        await pause(gap);
      }
    }
    async receiveParcel(stage: string) {
      const first = await this.queues[0x19].next(8000);
      const count = first[4] | first[5] << 8;
      if (first.length < 6 || first[0] !== 0 || first[1] !== 0 || first[2] !== 0 || count < 1 || count > 16) {
        throw new Error(`Invalid frame header during ${stage}.`);
      }
      await this.write(0x19, READY);
      const frames: Bytes[] = [];
      for (let n = 1; n <= count; n++) {
        const frame = await this.queues[0x19].next(8000);
        if (frame.length < 3 || (frame[0] | frame[1] << 8) !== n) throw new Error(`Invalid frame sequence during ${stage}.`);
        frames.push(frame.slice(2));
      }
      await this.write(0x19, OK);
      return join(...frames);
    }
    async login(token: Bytes) {
      const appRandom = crypto.getRandomValues(new Uint8Array(16));
      await this.write(0x10, bytes("24000000"));
      await this.write(0x19, bytes("0000000b0100"));
      await this.expect(0x19, READY, "login handshake");
      await this.parcel(appRandom);
      await this.expect(0x19, OK, "random key exchange");
      const deviceRandom = await this.receiveParcel("device random exchange");
      if (deviceRandom.length !== 16) throw new Error("Invalid device random length during login.");
      const remote = await this.receiveParcel("device authentication");
      const keys = await deriveKeys(token, appRandom, deviceRandom);
      const expected = await hmac(keys.deviceKey, join(deviceRandom, appRandom));
      if (!equal(remote, expected)) {
        throw new Error("Token verification failed (HMAC mismatch). Check that the TOKEN belongs to this scale; it may have rotated after re-pairing. Re-extract it from the correct Mi Home account and region.");
      }
      this.log("Device authentication verified; confirming login.");
      await this.write(0x19, bytes("0000000a0200"));
      await this.expect(0x19, READY, "login confirmation");
      await this.parcel(await hmac(keys.appKey, join(appRandom, deviceRandom)));
      await this.expect(0x19, OK, "login confirmation");
      await this.expect(0x10, bytes("21000000"), "login result");
      return keys;
    }
    async pump(keys: SessionKeys) {
      const queue = this.queues[0x1b];
      let expected = 0, next = 1, frames: Bytes[] = [];
      while (!this.closed) {
        const data = await queue.next(expected ? 8000 : 0);
        if (data.length >= 6 && data[0] === 0 && data[1] === 0 && data[2] === 0 && data[5] === 0) {
          expected = data[4]; next = 1; frames = [];
          if (!expected) throw new Error("Invalid live message frame count.");
          await this.write(0x1b, READY);
        } else if (expected) {
          if (data.length < 3 || data[0] !== next || data[1] !== 0) throw new Error("Invalid live message frame sequence.");
          frames.push(data.slice(2)); next++;
          if (next > expected) {
            const message = join(...frames);
            await this.write(0x1b, OK);
            expected = 0; frames = [];
            let plaintext: Bytes;
            try { plaintext = decrypt(keys, message); }
            catch (error) {
              this.log("A live message could not be authenticated or decrypted. Try reconnecting; firmware may use a different protocol.");
              continue;
            }
            this.handleDecrypted(plaintext);
          }
        }
      }
    }
    private handleDecrypted(plaintext: Bytes) {
      this.onTraffic?.("rx", "MIoT", plaintext);
      const miot = parseMiotMessage(plaintext);
      if (miot) {
        if (miot.op === 0x01 || miot.op === 0x03 || miot.op === 0x06) {
          const waiter = this.pending.get(miot.tid);
          if (waiter) {
            this.pending.delete(miot.tid);
            waiter.resolve(miot);
          }
          return;
        }
        if (miot.op === 0x07) {
          if (miot.siid === 8 && miot.eiid === 1 && typeof miot.values[1] === "string") {
            const parts = miot.values[1].trim().split(",");
            const w = Number(parts[0]);
            if (parts.length === 2 && Number.isFinite(w) && (parts[1] === "0" || parts[1] === "1" || parts[1] === "4")) {
              if (w > 0) this.onMeasurement({ type: "live", weight: w / 10, stable: parts[1] === "1" || parts[1] === "4" });
              return;
            }
          }
          if (miot.siid === 8 && miot.eiid === 2) {
            const csv = miot.values[2] ?? miot.values[1];
            if (typeof csv === "string") {
              const parsed = parseCsvRecord(csv, false);
              if (parsed) { this.onMeasurement(parsed); return; }
            }
          }
          if (miot.siid === 9 && miot.eiid === 2 && this.offlineWaiter) {
            const count = Number(miot.values[3] ?? 0);
            this.offlineWaiter.count = count;
            if (count === 0 || this.offlineWaiter.records.length >= count) this.offlineWaiter.done();
            return;
          }
          if (miot.siid === 9 && miot.eiid === 1 && this.offlineWaiter) {
            const text = typeof miot.values[1] === "string" ? miot.values[1] : "";
            if (text) this.offlineWaiter.records.push(...parseOfflineRecords(text));
            this.offlineWaiter.onChunk();
            return;
          }
          if (miot.siid === 10 && miot.eiid === 1) {
            this.onBaby?.(Number(miot.values[2] ?? 0), Number(miot.values[4] ?? 0) / 10);
            return;
          }
          if (miot.siid === 10 && miot.eiid === 2) {
            this.onBalance?.(Number(miot.values[2] ?? 0), Number(miot.values[3] ?? 0));
            return;
          }
          if (miot.siid === 12 && miot.eiid === 1001) return;
        }
      }
      const measurement = parsePayload(plaintext);
      if (measurement?.type === "live" && measurement.weight === 0) return;
      if (measurement) this.onMeasurement(measurement);
      else if (miot && miot.op === 0x07) {
        this.log(`Unhandled MIoT event siid ${miot.siid} eiid ${miot.eiid}: ${JSON.stringify(miot.values, (_k, v) => typeof v === "bigint" ? v.toString() : v)}`);
      } else {
        this.log(`Unrecognized decrypted message (${plaintext.length}B): ${hex(plaintext.slice(0, 32))}`);
      }
    }
    private runCommand<T>(fn: () => Promise<T>): Promise<T> {
      const next = this.commandQueue.then(fn, fn);
      this.commandQueue = next.catch(() => {});
      return next;
    }
    private async sendMiotRequest(tid: number, plaintext: Bytes, stage: string, timeoutMs = 6000): Promise<MiotMessage> {
      if (this.closed || !this.keys || !this.hasCommandChannel) {
        throw new Error("Scale command channel is not connected.");
      }
      const encrypted = encrypt(this.keys, this.appCounter++, plaintext);
      this.onTraffic?.("tx", "MIoT", plaintext);
      const frameCount = Math.ceil(encrypted.length / 18);
      const header = new Uint8Array([0x00, 0x00, 0x00, 0x00, frameCount & 0xff, (frameCount >> 8) & 0xff]);
      const replyPromise = new Promise<MiotMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(tid);
          reject(new Error(`Timed out waiting for ${stage} reply.`));
        }, timeoutMs);
        this.pending.set(tid, {
          resolve: msg => { clearTimeout(timer); resolve(msg); },
          reject: err => { clearTimeout(timer); reject(err); }
        });
      });
      await this.write(0x1a, header);
      await this.expect(0x1a, READY, stage);
      await this.parcel(encrypted, 0x1a);
      await this.expect(0x1a, OK, stage);
      return await replyPromise;
    }

    async syncTime(epochSeconds = Math.floor(Date.now() / 1000)) {
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        const frame = encodeSetProperties(tid, 2, [{ piid: 3, type: MIOT_TYPE.UINT32, value: epochSeconds }]);
        const reply = await this.sendMiotRequest(tid, frame, "time sync");
        if (reply.op === 0x01 && reply.properties[0]?.code !== 0) {
          throw new Error(`Scale rejected time sync (code ${reply.properties[0]?.code}).`);
        }
        return epochSeconds;
      });
    }

    async getScaleStatus(): Promise<ScaleStatus> {
      return this.runCommand(async () => {
        const getOne = async (siid: number, piid: number) => {
          const tid = this.nextTid++;
          const reply = await this.sendMiotRequest(tid, encodeGetProperties(tid, [[siid, piid]]), `get ${siid}/${piid}`);
          if (reply.op === 0x03 && reply.properties[0]?.code === 0) return reply.properties[0].value;
          return undefined;
        };
        const batteryVal = await getOne(12, 1);
        const modeVal = await getOne(10, 1);
        return {
          unit: null,
          heartRateDetection: null,
          scaleTime: null,
          battery: typeof batteryVal === "number" ? batteryVal : null,
          workMode: typeof modeVal === "number" ? WORK_MODE_REV[modeVal] ?? null : null
        };
      });
    }

    async setUnit(unit: ScaleUnit) {
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        const frame = encodeSetProperties(tid, 2, [{ piid: 1, type: MIOT_TYPE.UINT8, value: unit === "lb" ? 2 : 1 }]);
        const reply = await this.sendMiotRequest(tid, frame, "unit setting");
        if (reply.op === 0x01 && reply.properties[0]?.code !== 0) {
          throw new Error(`Scale rejected unit change (code ${reply.properties[0]?.code}).`);
        }
      });
    }

    async setHeartRateDetection(enabled: boolean) {
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        const frame = encodeSetProperties(tid, 2, [{ piid: 2, type: MIOT_TYPE.BOOL, value: enabled }]);
        const reply = await this.sendMiotRequest(tid, frame, "heart-rate setting");
        if (reply.op === 0x01 && reply.properties[0]?.code !== 0) {
          throw new Error(`Scale rejected heart-rate setting (code ${reply.properties[0]?.code}).`);
        }
      });
    }

    async setWorkMode(mode: WorkMode) {
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        const frame = encodeSetProperties(tid, 10, [{ piid: 1, type: MIOT_TYPE.UINT8, value: WORK_MODE_MAP[mode] }]);
        const reply = await this.sendMiotRequest(tid, frame, "work mode");
        if (reply.op === 0x01 && reply.properties[0]?.code !== 0) {
          throw new Error(`Scale rejected work mode (code ${reply.properties[0]?.code}).`);
        }
      });
    }

    async readScaleUser(): Promise<ScaleUserProfile | null> {
      return this.runCommand(async () => {
        const getOne = async (piid: number) => {
          const tid = this.nextTid++;
          const reply = await this.sendMiotRequest(tid, encodeGetProperties(tid, [[6, piid]]), `get 6/${piid}`);
          if (reply.op === 0x03 && reply.properties[0]?.code === 0) return reply.properties[0].value;
          return undefined;
        };
        const slot = await getOne(8);
        const age = await getOne(2);
        const sex = await getOne(3);
        const height = await getOne(5);
        const weight = await getOne(6);
        const userType = await getOne(4);
        const bfp = await getOne(9);
        const bindTime = await getOne(7);
        const opTime = await getOne(10);
        const miid = await getOne(1);
        if (typeof slot !== "number" || typeof age !== "number" || typeof height !== "number" || (sex !== 1 && sex !== 2)) {
          return null;
        }
        if (age < 6 || age > 100 || height < 50 || height > 220) return null;
        return {
          slot,
          age,
          sex: sex === 1 ? "male" : "female",
          height,
          weight: typeof weight === "number" && weight > 0 ? weight / 10 : null,
          userType: typeof userType === "number" ? userType : null,
          bfp: typeof bfp === "number" && bfp > 0 ? bfp / 10 : null,
          bindTime: typeof bindTime === "number" && bindTime > 0 ? bindTime : null,
          opTime: typeof opTime === "number" && opTime > 0 ? opTime : null,
          miid: miid !== undefined ? String(miid) : null
        };
      });
    }

    async getDiagnostics(): Promise<ScaleDiagnostics> {
      const deviceInfo = await this.runCommand(async (): Promise<ScaleDeviceInfo> => {
        const getStr = async (piid: number) => {
          const tid = this.nextTid++;
          const reply = await this.sendMiotRequest(tid, encodeGetProperties(tid, [[1, piid]]), `get 1/${piid}`);
          if (reply.op === 0x03 && reply.properties[0]?.code === 0 && typeof reply.properties[0].value === "string") {
            return reply.properties[0].value;
          }
          return null;
        };
        return {
          manufacturer: await getStr(1),
          model: await getStr(2),
          serialNo: await getStr(3),
          firmwareRevision: await getStr(4),
          hardwareRevision: await getStr(5)
        };
      });
      const status = await this.getScaleStatus();
      const user = await this.readScaleUser();
      return {
        fetchedAt: new Date().toISOString(),
        deviceInfo,
        status,
        user
      };
    }

    async syncProfile(profile: Profile, latestWeightKg?: number | null, latestBfp?: number | null) {
      if (profile.scaleProfileId === null) return;
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        const now = Math.floor(Date.now() / 1000);
        const age = Math.max(6, Math.min(100, BodyComposition.ageOn(profile.birthday)));
        const sex = profile.sex === "male" ? 1 : 2;
        const userType = profile.scaleProfileId === 1 ? 1 : 2;
        const weightX10 = Math.round((latestWeightKg && latestWeightKg > 10 ? latestWeightKg : 65) * 10);
        const bfpX10 = Math.round((latestBfp && latestBfp > 0 ? latestBfp : 0) * 10);
        const miid = BigInt(profile.scaleProfileId!);
        const frame = encodeAction(tid, 6, 1, [
          { piid: 1, type: MIOT_TYPE.UINT64, value: miid },
          { piid: 2, type: MIOT_TYPE.UINT8, value: age },
          { piid: 3, type: MIOT_TYPE.UINT8, value: sex },
          { piid: 4, type: MIOT_TYPE.UINT8, value: userType },
          { piid: 5, type: MIOT_TYPE.UINT8, value: Math.round(profile.height) },
          { piid: 6, type: MIOT_TYPE.UINT8, value: profile.scaleProfileId! },
          { piid: 7, type: MIOT_TYPE.UINT16, value: weightX10 },
          { piid: 8, type: MIOT_TYPE.UINT32, value: now },
          { piid: 9, type: MIOT_TYPE.UINT16, value: bfpX10 },
          { piid: 10, type: MIOT_TYPE.UINT32, value: now }
        ]);
        const reply = await this.sendMiotRequest(tid, frame, "profile sync");
        if (reply.op === 0x06 && reply.code !== 0) {
          throw new Error(`Scale rejected profile sync (code ${reply.code}).`);
        }
      });
    }

    async fetchOfflineRecords(clearAfter = false): Promise<FinalMeasurement[]> {
      return this.runCommand(async () => {
        const tid = this.nextTid++;
        let resolveOffline!: () => void;
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const offlinePromise = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            clearTimeout(idleTimer);
            const collected = this.offlineWaiter?.records ?? [];
            this.offlineWaiter = null;
            if (collected.length) resolve();
            else reject(new Error("Timed out waiting for offline weigh-in records."));
          }, 15000);
          resolveOffline = () => { clearTimeout(timer); clearTimeout(idleTimer); resolve(); };
        });
        const waiter = {
          count: null as number | null,
          records: [] as FinalMeasurement[],
          onChunk: () => {
            clearTimeout(idleTimer);
            if (waiter.count !== null && waiter.records.length >= waiter.count) {
              resolveOffline();
            } else {
              idleTimer = setTimeout(resolveOffline, 1200);
            }
          },
          done: resolveOffline
        };
        this.offlineWaiter = waiter;
        const frame = encodeAction(tid, 9, 1, [{ piid: 4, type: MIOT_TYPE.UINT8, value: 0 }]);
        const reply = await this.sendMiotRequest(tid, frame, "offline history");
        if (reply.op === 0x06 && reply.code !== 0) {
          clearTimeout(idleTimer);
          this.offlineWaiter = null;
          throw new Error(`Scale rejected offline history request (code ${reply.code}).`);
        }
        await offlinePromise;
        const records = waiter.records;
        this.offlineWaiter = null;
        if (clearAfter && records.length > 0) {
          const clearTid = this.nextTid++;
          const clearFrame = encodeAction(clearTid, 9, 2, [{ piid: 1, type: MIOT_TYPE.STRING, value: "" }]);
          await this.sendMiotRequest(clearTid, clearFrame, "clear offline history");
        }
        return records;
      });
    }
  }

  return {
    Client, Queue, MIOT_TYPE, parseToken, normalizeCredential, isTokenFormat, isBleKeyFormat,
    parsePayload, parseCsvRecord, parseOfflineRecords, parseMiotMessage,
    encodeGetProperties, encodeSetProperties, encodeAction,
    deriveKeys, hmac, decrypt, encrypt, bytes, hex, join
  };
})();

export default S400;
