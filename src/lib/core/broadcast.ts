/* MiBeacon v4/v5 and S400 decoding based on Bluetooth-Devices/xiaomi-ble and Ernst79/bleparser.
 * See LICENSE and BLEPARSER-LICENSE.txt. */
import sjcl from "sjcl";
import S400 from "./protocol.ts";
import type { BroadcastPart } from "../types.ts";

"use strict";

const S400Broadcast = (() => {
  function parseMac(value: string) {
    const normalized = value.trim().replace(/[:-]/g, "");
    if (!/^[0-9a-f]{12}$/i.test(normalized)) throw new Error("Enter a valid six-byte scale MAC address.");
    return S400.bytes(normalized);
  }

  function embeddedMac(data: Uint8Array) {
    if (data.length < 2 || !(data[0] & 0x10)) return null;
    if (data.length < 11) throw new Error("Incomplete MiBeacon address.");
    return data.slice(5, 11).reverse();
  }

  function payloadFor(data: Uint8Array, key: Uint8Array | null, configuredMac: Uint8Array | null): Uint8Array | null {
    if (data.length < 5) throw new Error("Incomplete MiBeacon header.");
    const flags = data[0] | data[1] << 8;
    if (!(flags & 0x40)) return null;
    let offset = 5, mac: Uint8Array | undefined;
    if (flags & 0x10) {
      if (data.length < offset + 6) throw new Error("Incomplete MiBeacon address.");
      mac = data.slice(offset, offset + 6);
      offset += 6;
      if (configuredMac && S400.hex(mac) !== S400.hex(configuredMac.slice().reverse())) {
        throw new Error("Broadcast address does not match the scale MAC in settings.");
      }
    } else if (configuredMac) {
      mac = configuredMac.slice().reverse();
    }
    if (flags & 0x20) {
      if (data.length <= offset) throw new Error("Incomplete MiBeacon capability.");
      const capability = data[offset++];
      if (capability & 0x20) {
        if (data.length <= offset) throw new Error("Incomplete MiBeacon capability.");
        offset++;
      }
    }
    let payload: Uint8Array;
    if (flags & 0x08) {
      if (flags >> 12 <= 3) throw new Error("This MiBeacon encryption version is not supported.");
      if (data.length < offset + 9) throw new Error("Incomplete encrypted MiBeacon.");
      if (!key) throw new Error("Add the scale's BLE key in settings to read broadcasts.");
      if (!mac) throw new Error("Waiting for the scale to broadcast its address. If it does not, enter the MAC under Advanced in settings.");
      const nonce = S400.join(mac, data.slice(2, 5), data.slice(-7, -4));
      const encrypted = S400.join(data.slice(offset, -7), data.slice(-4));
      const codec = sjcl.codec.hex;
      try {
        payload = S400.bytes(codec.fromBits(sjcl.mode.ccm.decrypt(
          new sjcl.cipher.aes(codec.toBits(S400.hex(key))), codec.toBits(S400.hex(encrypted)),
          codec.toBits(S400.hex(nonce)), codec.toBits("11"), 32)));
      } catch (error) {
        throw new Error("Broadcast authentication failed. Check the BLE key and scale MAC address.");
      }
    } else {
      payload = data.slice(offset);
    }
    return payload;
  }

  function decode(data: Uint8Array, key: Uint8Array | null, configuredMac: Uint8Array | null): BroadcastPart[] | null {
    const payload = payloadFor(data, key, configuredMac);
    if (!payload) return null;
    const partials: BroadcastPart[] = [];
    for (let i = 0; i + 3 <= payload.length;) {
      const id = payload[i] | payload[i + 1] << 8, length = payload[i + 2];
      i += 3;
      if (i + length > payload.length) throw new Error("Incomplete MiBeacon measurement.");
      if (id === 0x6e16 && length === 9) {
        const view = new DataView(payload.buffer, payload.byteOffset + i, length);
        const packed = view.getUint32(1, true), mass = packed & 0x7ff;
        const pulse = (packed >>> 11) & 0x7f, impedance = packed >>> 18;
        if (packed) partials.push({
          profile: view.getUint8(0), timestamp: view.getUint32(5, true),
          weight: mass && mass !== 0x7ff ? mass / 10 : null,
          heartRate: pulse > 0 && pulse < 127 ? pulse + 50 : null,
          impedance: impedance ? impedance / 10 : null,
          impedanceKind: impedance ? (mass && mass !== 0x7ff ? "low" : "high") : null
        });
      }
      i += length;
    }
    return partials.length ? partials : null;
  }

  function decodeS800(data: Uint8Array, key: Uint8Array | null, configuredMac: Uint8Array | null): number | null {
    if (data.length < 5 || (data[2] | data[3] << 8) !== 0x51e2) return null;
    const payload = payloadFor(data, key, configuredMac);
    if (!payload) return null;
    for (let i = 0; i + 3 <= payload.length;) {
      const id = payload[i] | payload[i + 1] << 8, length = payload[i + 2];
      i += 3;
      if (i + length > payload.length) throw new Error("Incomplete MiBeacon measurement.");
      if (id === 0x4e16 && length >= 9) {
        const weight = (payload[i + 7] | payload[i + 8] << 8) / 100;
        if (weight >= 10 && weight <= 250) return weight;
      }
      i += length;
    }
    return null;
  }

  return { decode, decodeS800, parseMac, embeddedMac };
})();

export default S400Broadcast;
