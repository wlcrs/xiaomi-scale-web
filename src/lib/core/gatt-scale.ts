import S400 from "./protocol.ts";
import { createMiSession, scaleModel } from "./mi-scale.ts";
import type { FinalMeasurement, LiveMeasurement } from "../types.ts";

type Reading = LiveMeasurement | FinalMeasurement;
const MI_HISTORY = "00002a2f-0000-3512-2118-0009af100700";

function u16(data: Uint8Array, offset: number) {
  if (offset + 2 > data.length) throw new Error("Incomplete standard scale measurement.");
  return data[offset] | data[offset + 1] << 8;
}

function identity(data: Uint8Array, offset: number, hasTime: boolean, hasUser: boolean) {
  if (offset + (hasTime ? 7 : 0) + (hasUser ? 1 : 0) > data.length) throw new Error("Incomplete standard scale measurement.");
  const time = hasTime ? data.slice(offset, offset + 7) : null;
  const user = hasUser ? data[offset + (hasTime ? 7 : 0)] : 0xff;
  if (!time) return null;
  const year = u16(time, 0), month = time[2], day = time[3], hour = time[4], minute = time[5], second = time[6];
  const date = new Date(year, month - 1, day, hour, minute, second);
  if (year < 2015 || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ||
      date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) {
    throw new Error("The scale reported an invalid measurement time; set its clock before using standard GATT.");
  }
  if (Math.abs(Date.now() - date.getTime()) > 10 * 60 * 1000) {
    throw new Error("The scale reported an old or future measurement; check its clock. Historical readings are not imported.");
  }
  return `sig:${S400.hex(time)}:${user}`;
}

export function parseSigWeight(data: Uint8Array) {
  if (data.length < 3) throw new Error("Incomplete standard weight measurement.");
  const flags = data[0], raw = u16(data, 1);
  if (flags & 0xf0) throw new Error("Unsupported weight measurement flags; this may use a vendor-specific format.");
  const sessionId = identity(data, 3, !!(flags & 2), !!(flags & 4));
  const requiredLength = 3 + (flags & 2 ? 7 : 0) + (flags & 4 ? 1 : 0) + (flags & 8 ? 4 : 0);
  if (data.length < requiredLength) throw new Error("Incomplete standard weight measurement.");
  if (raw === 0xffff) throw new Error("The scale reported an unsuccessful weight measurement.");
  return { weight: raw * (flags & 1 ? 0.01 * 0.45359237 : 0.005), sessionId };
}

export function parseSigBody(data: Uint8Array) {
  if (data.length < 4) throw new Error("Incomplete standard body composition measurement.");
  const flags = u16(data, 0);
  if (flags & 0xe000) throw new Error("Unsupported body composition measurement flags.");
  const sessionId = identity(data, 4, !!(flags & 2), !!(flags & 4));
  let offset = 4 + (flags & 2 ? 7 : 0) + (flags & 4 ? 1 : 0);
  let impedance: number | null = null, weight: number | null = null;
  for (let bit = 3; bit <= 11; bit++) {
    if (!(flags & (1 << bit))) continue;
    const raw = u16(data, offset);
    offset += 2;
    if (bit === 9 && raw !== 0xffff && raw > 0) impedance = raw / 10;
    if (bit === 10 && raw !== 0xffff) weight = raw * (flags & 1 ? 0.01 * 0.45359237 : 0.005);
  }
  return { weight, impedance, sessionId };
}

async function optionalService(server: BluetoothRemoteGATTServer, id: BluetoothServiceUUID) {
  try { return await server.getPrimaryService(id); }
  catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}
async function optionalCharacteristic(service: BluetoothRemoteGATTService, id: BluetoothCharacteristicUUID) {
  try { return await service.getCharacteristic(id); }
  catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}

export class GattScaleClient {
  private closed = false;
  private session: ReturnType<typeof createMiSession> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unlockTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly subscriptions: { characteristic: BluetoothRemoteGATTCharacteristic; listener: EventListener }[] = [];
  private readonly weights = new Map<string, number>();
  private readonly seen = new Set<string>();
  private readonly unstamped = new Map<string, { id: string; at: number }>();
  private lastMeasurementError = "";
  private readonly onDisconnect = () => this.close(new Error("Bluetooth disconnected. Wake the scale and reconnect."));
  private readonly device: BluetoothDevice;
  private readonly log: (message: string, error?: boolean) => void;
  private readonly emit: (reading: Reading) => void;
  private readonly onError: (error: Error) => void;
  private readonly model: ReturnType<typeof scaleModel>;

  constructor(
    device: BluetoothDevice, log: (message: string, error?: boolean) => void, emit: (reading: Reading) => void,
    onError: (error: Error) => void, model: ReturnType<typeof scaleModel>
  ) {
    this.device = device; this.log = log; this.emit = emit; this.onError = onError; this.model = model;
    device.addEventListener("gattserverdisconnected", this.onDisconnect);
  }

  close(error: Error) {
    if (this.closed) return;
    this.closed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    if (this.unlockTimer !== null) clearTimeout(this.unlockTimer);
    this.session?.reset();
    for (const { characteristic, listener } of this.subscriptions) characteristic.removeEventListener("characteristicvaluechanged", listener);
    this.device.removeEventListener("gattserverdisconnected", this.onDisconnect);
    if (this.device.gatt?.connected) this.device.gatt.disconnect();
    this.onError(error);
  }

  private async subscribe(characteristic: BluetoothRemoteGATTCharacteristic, receive: (data: Uint8Array) => void) {
    if (this.closed) throw new Error("Connection closed.");
    const listener: EventListener = () => {
      if (this.closed) return;
      if (!characteristic.value) { this.log("Scale notification has no value.", true); return; }
      try {
        const view = characteristic.value;
        receive(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
        this.lastMeasurementError = "";
      } catch (error) {
        const message = `Scale measurement: ${error instanceof Error ? error.message : String(error)}`;
        if (message !== this.lastMeasurementError) this.log(message, true);
        this.lastMeasurementError = message;
      }
    };
    characteristic.addEventListener("characteristicvaluechanged", listener);
    this.subscriptions.push({ characteristic, listener });
    await characteristic.startNotifications();
    if (this.closed) throw new Error("Connection closed.");
  }

  private emitFinal(weight: number, impedance: number | null, sessionId: string | null) {
    if (weight < 10 || weight > 200) throw new Error("Scale weight is outside the supported 10–200 kg range.");
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    const now = Date.now(), key = `${weight}:${impedance}`;
    const previous = this.unstamped.get(key);
    const id = sessionId ?? (previous && now - previous.at < 15000 ? previous.id : crypto.randomUUID());
    if (!sessionId) this.unstamped.set(key, { id, at: now });
    const signature = `${id}:${weight}:${impedance}`;
    if (this.seen.has(signature)) return;
    this.seen.add(signature);
    if (this.seen.size > 100) this.seen.delete(this.seen.values().next().value!);
    if (this.unstamped.size > 100) this.unstamped.delete(this.unstamped.keys().next().value!);
    this.emit({ type: "final", stable: true, weight, impedance, sessionId: id });
  }

  async connect() {
    if (!this.device.gatt) throw new Error("Bluetooth GATT is unavailable for this device.");
    const server = await this.device.gatt.connect();
    if (this.closed) { server.disconnect(); throw new Error("Connection closed."); }
    const body = await optionalService(server, 0x181b);
    const weight = await optionalService(server, 0x181d);
    if (this.closed) throw new Error("Connection closed.");
    if (body && this.model === "mi-body") {
      const history = await optionalCharacteristic(body, MI_HISTORY);
      if (history) {
        this.session = createMiSession("mi-body", reading => {
          if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
          this.emit(reading);
        }, setTimeout, clearTimeout);
        this.timer = setTimeout(() => this.close(new Error("No Mi Scale live GATT frames received; trying broadcasts.")), 30000);
        await this.subscribe(history, data => this.session?.accept(data));
        const unlock = async () => {
          if (this.closed) return;
          try {
            const command = Uint8Array.from([1, 0x96, 0x8a, 0xbd, 0x62]);
            if (history.properties.writeWithoutResponse) await history.writeValueWithoutResponse(command);
            else await history.writeValue(command);
            if (!this.closed) this.unlockTimer = setTimeout(() => { void unlock(); }, 3000);
          } catch (error) {
            this.close(error instanceof Error ? error : new Error(String(error)));
          }
        };
        await unlock();
        if (this.closed) throw new Error("Connection closed.");
        this.log("Subscribed to the Mi Scale live GATT characteristic.");
        return;
      }
    }
    const weightChar = weight && await optionalCharacteristic(weight, 0x2a9d);
    const bodyChar = body && await optionalCharacteristic(body, 0x2a9c);
    if (weightChar || bodyChar) {
      if (this.model === "mi-weight") {
        this.timer = setTimeout(() => this.close(new Error("No Mi Scale GATT measurements received; trying broadcasts.")), 30000);
      }
      if (weightChar) await this.subscribe(weightChar, data => {
        const parsed = parseSigWeight(data);
        if (parsed.sessionId) {
          this.weights.set(parsed.sessionId, parsed.weight);
          if (this.weights.size > 100) this.weights.delete(this.weights.keys().next().value!);
        }
        this.emitFinal(parsed.weight, null, parsed.sessionId);
      });
      if (bodyChar) await this.subscribe(bodyChar, data => {
        const parsed = parseSigBody(data);
        const value = parsed.weight ?? (parsed.sessionId ? this.weights.get(parsed.sessionId) : undefined);
        if (value === undefined || value === null) {
          this.log("Standard body composition frame has no safely matched weight; it was not saved.");
          return;
        }
        this.emitFinal(value, parsed.impedance, parsed.sessionId);
      });
      this.log("Subscribed to standard GATT measurements; live stabilization is not specified.");
      return;
    }
    const mi = await optionalService(server, 0xfe95);
    if (!mi) throw new Error("No supported scale GATT characteristic was found.");
    throw new Error("This Mi Home GATT measurement protocol is not yet supported; FE95 alone does not identify it.");
  }
}
