export type TrafficDirection = "tx" | "rx" | "adv";

export interface ByteSlice {
  offset: number;
  length: number;
  hex: string;
  label: string;
  value: string;
}

export interface TrafficEntry {
  id: number;
  time: string;
  direction: TrafficDirection;
  channel: string;
  summary: string;
  hex: string;
  raw: Uint8Array;
  slices: ByteSlice[];
}

export interface TrafficGroup {
  id: number;
  time: string;
  direction: TrafficDirection;
  category: "miot" | "auth" | "adv" | "gatt";
  channel: string;
  summary: string;
  hex: string;
  slices: ByteSlice[];
  wire: TrafficEntry[];
}

const MIOT_TYPE_NAMES: Record<number, string> = {
  0: "bool", 1: "uint8", 2: "uint16", 3: "int8", 4: "int16",
  5: "uint32", 6: "int32", 7: "uint64", 8: "int64", 9: "float", 10: "string"
};

const KNOWN_PROPS: Record<string, string> = {
  "1/1": "manufacturer", "1/2": "model", "1/3": "serial-number",
  "1/4": "firmware-revision", "1/5": "hardware-revision",
  "2/1": "unit", "2/2": "heart-rate-detection", "2/3": "current-time",
  "6/1": "miid", "6/2": "age", "6/3": "sex", "6/4": "user-type",
  "6/5": "height", "6/6": "weight", "6/7": "bind-time", "6/8": "duid",
  "6/9": "user-bfp", "6/10": "op-time",
  "10/1": "work-mode", "12/1": "battery-level"
};

const KNOWN_ACTIONS: Record<string, string> = {
  "6/1": "update-user", "6/2": "query-update-user", "6/3": "delete-user",
  "6/4": "request-user-list", "6/5": "modify-user-weight",
  "9/1": "request-offline-data", "9/2": "end-of-reception",
  "13/1": "sync-info"
};

const KNOWN_EVENTS: Record<string, string> = {
  "6/1": "user-list-entry", "6/3": "user-list-count",
  "8/1": "online-weight", "8/2": "online-composition",
  "9/1": "offline-records", "9/2": "offline-count",
  "10/1": "baby-status", "10/2": "balance-status",
  "11/1": "final-measurement", "12/1001": "battery-alert"
};

const AUTH_CODES: Record<number, string> = {
  0x00000024: "Start Mi Home v2 token login",
  0x00000021: "Login accepted",
  0x00000022: "Login rejected",
  0x00000023: "Login failed (bad token / HMAC)",
  0x000000a4: "Start Mi Home v2 auth",
  0x000000a0: "Request / confirm token auth",
  0x000000a2: "Auth type / handshake",
  0x00000010: "Request device info",
  0x00000011: "Device info OK"
};

const PARCEL_TAGS: Record<number, string> = {
  0x00: "encrypted MIoT",
  0x0a: "HMAC-SHA256",
  0x0b: "16-byte random"
};

const WORK_MODES: Record<number, string> = {
  0: "normal", 1: "baby", 2: "balance", 3: "visitor", 4: "once"
};

const BATTERY_LEVELS: Record<number, string> = {
  0: "OK / normal", 1: "low", 2: "critical"
};

const toHex = (data: Uint8Array) => Array.from(data, b => b.toString(16).padStart(2, "0")).join(" ");

function slice(data: Uint8Array, offset: number, length: number, label: string, value: string): ByteSlice {
  const end = Math.min(data.length, offset + length);
  return { offset, length: Math.max(0, end - offset), hex: toHex(data.subarray(offset, end)), label, value };
}

function decodeValue(type: number, raw: Uint8Array, propKey?: string): string {
  if (raw.length === 0) return "(empty)";
  if (type === 10) {
    const str = new TextDecoder("ascii").decode(raw).replace(/\0+$/, "");
    if (str.length > 64) return `${JSON.stringify(str.slice(0, 61) + "…")} (${str.length} chars)`;
    return JSON.stringify(str);
  }
  if (type === 0) return raw[0] ? "true (1)" : "false (0)";
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let num: number | bigint | null = null;
  if (raw.length === 1) num = view.getUint8(0);
  else if (raw.length === 2) num = view.getUint16(0, true);
  else if (raw.length === 4) num = view.getUint32(0, true);
  else if (raw.length === 8) num = view.getBigUint64(0, true);
  if (num === null) return toHex(raw);

  if (typeof num === "number") {
    if (propKey === "12/1" && num in BATTERY_LEVELS) return `${num} (${BATTERY_LEVELS[num]})`;
    if (propKey === "10/1" && num in WORK_MODES) return `${num} (${WORK_MODES[num]})`;
    if (propKey === "2/1") return num === 1 ? "1 (kg)" : num === 2 ? "2 (lb)" : String(num);
    if (propKey === "2/3" && num > 1577836800) return `${num} (${new Date(num * 1000).toLocaleString()})`;
  }
  return `${num}`;
}

function parseCsvRecordSummary(chunk: string): string {
  const parts = chunk.replace(/\0+$/, "").trim().split(",");
  const num = (v: string | undefined) => /^-?\d+$/.test(v || "") ? Number(v) : null;
  if (parts.length >= 33) {
    const isPro = parts.length >= 35;
    const idx = num(parts[0]), slot = num(parts[2]), w = num(parts[4]), hr = num(parts[5]), ts = num(parts[7]);
    const z50 = num(isPro ? parts[33] : parts[31]), z250 = num(isPro ? parts[34] : parts[32]);
    if (w !== null) {
      const segs = [
        idx !== null ? `#${idx}` : null,
        slot !== null ? `slot ${slot}` : null,
        `${(isPro ? w / 100 : w / 10).toFixed(isPro ? 2 : 1)} kg`,
        hr && hr > 0 ? `HR ${hr} bpm` : null,
        z50 && z50 > 0 ? `Z50 ${(z50 / 10).toFixed(1)} Ω` : null,
        z250 && z250 > 0 ? `Z250 ${(z250 / 10).toFixed(1)} Ω` : null,
        ts && ts > 1577836800 ? new Date(ts * 1000).toLocaleString() : null
      ].filter(Boolean);
      return segs.join(", ");
    }
  }
  if (parts.length >= 8) {
    const slot = num(parts[2]), w = num(parts[3]), ts = num(parts[6]);
    const z50 = num(parts.at(-2)), z250 = num(parts.at(-1));
    if (w !== null) {
      return [
        slot !== null ? `slot ${slot}` : null,
        `${(w / 10).toFixed(1)} kg`,
        z50 && z50 > 0 ? `Z50 ${(z50 / 10).toFixed(1)} Ω` : null,
        z250 && z250 > 0 ? `Z250 ${(z250 / 10).toFixed(1)} Ω` : null,
        ts && ts > 1577836800 ? new Date(ts * 1000).toLocaleString() : null
      ].filter(Boolean).join(", ");
    }
  }
  return chunk;
}

const USER_ARG_NAMES: Record<number, string> = {
  1: "miid", 2: "age", 3: "sex", 4: "user_type", 5: "height",
  6: "duid", 7: "weight", 8: "bind_time", 9: "bfp", 10: "op_time", 15: "user_count"
};

function decodeArg(op: number, key: string, piid: number, type: number, raw: Uint8Array): { piidLabel: string; valStr: string; note?: string } {
  const siid = Number(key.split("/")[0]);
  let piidName: string | undefined;
  if (siid === 6) piidName = USER_ARG_NAMES[piid];
  else if (op === 0x05 && key === "9/1" && piid === 4) piidName = "only_upload_count";
  else if (op === 0x07 && key === "9/2" && piid === 3) piidName = "record_count";
  else if (op === 0x07 && key === "8/1" && piid === 1) piidName = "live_load";
  else if (op === 0x07 && (key === "9/1" || key === "8/2")) piidName = "records_csv";
  else if (op === 0x07 && key === "10/1" && piid === 2) piidName = "baby_status";
  else if (op === 0x07 && key === "10/1" && piid === 4) piidName = "real_weight";
  else if (op === 0x07 && key === "10/2" && piid === 2) piidName = "balance_status";
  else if (op === 0x07 && key === "10/2" && piid === 3) piidName = "balance_time";

  const piidLabel = `${piid}${piidName ? ` (${piidName})` : ""}`;
  if (type === 10) {
    const text = new TextDecoder("ascii").decode(raw).replace(/\0+$/, "");
    if (op === 0x07 && key === "8/1") {
      const [w, flag] = text.trim().split(",");
      if (w && Number.isFinite(Number(w))) {
        const kg = `${(Number(w) / 10).toFixed(1)} kg${flag === "1" || flag === "4" ? " (stable)" : " (live)"}`;
        return { piidLabel, valStr: `${kg} [${JSON.stringify(text)}]`, note: ` = ${kg}` };
      }
    }
    if (op === 0x07 && (key === "9/1" || key === "8/2")) {
      const chunks = text.split("_").map(c => c.trim()).filter(Boolean);
      const parsed = chunks.map(parseCsvRecordSummary);
      const note = key === "9/1" ? ` (${chunks.length} record${chunks.length === 1 ? "" : "s"})` : undefined;
      return { piidLabel, valStr: parsed.join(" | ") || "(empty)", note };
    }
  }

  let valStr = decodeValue(type, raw);
  const numVal = Number(valStr);
  if (siid === 6 && Number.isFinite(numVal)) {
    if (piid === 2) valStr = `${numVal} yrs`;
    else if (piid === 3) valStr = numVal === 1 ? "1 (male)" : numVal === 2 ? "2 (female)" : valStr;
    else if (piid === 4) valStr = numVal === 1 ? "1 (primary)" : numVal === 2 ? "2 (virtual)" : numVal === 3 ? "3 (visitor)" : valStr;
    else if (piid === 5) valStr = `${numVal} cm`;
    else if (piid === 7) valStr = `${(numVal / 10).toFixed(1)} kg`;
    else if (piid === 9) valStr = `${(numVal / 10).toFixed(1)}%`;
    else if ((piid === 8 || piid === 10) && numVal > 1577836800) valStr = `${numVal} (${new Date(numVal * 1000).toLocaleString()})`;
  } else if (op === 0x05 && key === "9/1" && piid === 4) {
    valStr = numVal === 0 ? "0 (fetch all records)" : numVal === 1 ? "1 (count only)" : valStr;
  } else if (op === 0x07 && key === "9/2" && piid === 3) {
    return { piidLabel, valStr: `${valStr} stored record(s)`, note: ` = ${valStr}` };
  } else if (op === 0x07 && key === "10/1" && piid === 2) {
    const labels: Record<number, string> = { 0: "measuring adult", 1: "adult locked", 2: "measuring adult + baby", 3: "together locked", 4: "baby weight" };
    if (numVal in labels) valStr = `${numVal} (${labels[numVal]})`;
  } else if (op === 0x07 && key === "10/1" && piid === 4) {
    valStr = `${(numVal / 10).toFixed(1)} kg`;
  } else if (op === 0x07 && key === "10/2" && piid === 2) {
    const labels: Record<number, string> = { 0: "balancing", 1: "exited", 2: "timeout", 3: "over weight" };
    if (numVal in labels) valStr = `${numVal} (${labels[numVal]})`;
  } else if (op === 0x07 && key === "10/2" && piid === 3) {
    valStr = `${valStr} s`;
  }
  return { piidLabel, valStr };
}

function decodeMiot(data: Uint8Array): { summary: string; slices: ByteSlice[] } {
  const slices: ByteSlice[] = [];
  if (data.length < 5) {
    slices.push(slice(data, 0, data.length, "raw", `${data.length} bytes`));
    return { summary: `Short frame (${data.length}B)`, slices };
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const header = view.getUint16(0, true);
  const tid = view.getUint16(2, true);
  const op = data[4];
  slices.push(slice(data, 0, 2, "header", `0x${header.toString(16).padStart(4, "0")} (flags=0x${(header >> 12).toString(16)}, len=${header & 0x0fff})`));
  slices.push(slice(data, 2, 2, "tid", `${tid}`));

  const opNames: Record<number, string> = {
    0x00: "set_properties", 0x01: "set_properties_rsp",
    0x02: "get_properties", 0x03: "get_properties_rsp",
    0x05: "action", 0x06: "action_rsp", 0x07: "event"
  };
  const opName = opNames[op] ?? `op 0x${op.toString(16).padStart(2, "0")}`;
  slices.push(slice(data, 4, 1, "opcode", `0x${op.toString(16).padStart(2, "0")} (${opName})`));

  if (op === 0x06 && data.length >= 7) {
    const code = view.getInt16(5, true);
    slices.push(slice(data, 5, 2, "code", `${code}${code === 0 ? " (OK)" : " (error)"}`));
    return { summary: `${opName} #${tid} · ${code === 0 ? "OK" : `code ${code}`}`, slices };
  }

  if ((op === 0x00 || op === 0x01 || op === 0x02 || op === 0x03) && data.length >= 6) {
    const count = data[5];
    slices.push(slice(data, 5, 1, "count", `${count} propert${count === 1 ? "y" : "ies"}`));
    let pos = 6;
    const parts: string[] = [];
    for (let i = 0; i < count && pos + 3 <= data.length; i++) {
      const siid = data[pos];
      const piid = view.getUint16(pos + 1, true);
      const key = `${siid}/${piid}`;
      const name = KNOWN_PROPS[key];
      const propLabel = name ? `${key} (${name})` : key;
      slices.push(slice(data, pos, 1, `prop[${i}].siid`, `${siid}`));
      slices.push(slice(data, pos + 1, 2, `prop[${i}].piid`, `${piid}${name ? ` (${name})` : ""}`));
      pos += 3;

      if (op === 0x01 || op === 0x03) {
        if (pos + 2 > data.length) break;
        const code = view.getInt16(pos, true);
        slices.push(slice(data, pos, 2, `prop[${i}].code`, `${code}${code === 0 ? " (OK)" : " (error)"}`));
        pos += 2;
        if (op === 0x03 && code === 0 && pos + 2 <= data.length) {
          const tl = view.getUint16(pos, true);
          const type = tl >> 12, len = tl & 0x0fff;
          const tName = MIOT_TYPE_NAMES[type] ?? `type(${type})`;
          slices.push(slice(data, pos, 2, `prop[${i}].typeLen`, `${tName}, ${len}B`));
          pos += 2;
          const valEnd = Math.min(data.length, pos + len);
          const valStr = decodeValue(type, data.subarray(pos, valEnd), key);
          slices.push(slice(data, pos, valEnd - pos, `prop[${i}].value`, valStr));
          pos = valEnd;
          parts.push(`${propLabel} = ${valStr}`);
        } else {
          parts.push(`${propLabel} ${code === 0 ? "OK" : `code ${code}`}`);
        }
      } else if (op === 0x00) {
        if (pos + 2 > data.length) break;
        const tl = view.getUint16(pos, true);
        const type = tl >> 12, len = tl & 0x0fff;
        const tName = MIOT_TYPE_NAMES[type] ?? `type(${type})`;
        slices.push(slice(data, pos, 2, `prop[${i}].typeLen`, `${tName}, ${len}B`));
        pos += 2;
        const valEnd = Math.min(data.length, pos + len);
        const valStr = decodeValue(type, data.subarray(pos, valEnd), key);
        slices.push(slice(data, pos, valEnd - pos, `prop[${i}].value`, valStr));
        pos = valEnd;
        parts.push(`${propLabel} = ${valStr}`);
      } else {
        parts.push(propLabel);
      }
    }
    return { summary: `${opName} #${tid} · ${parts.join(", ")}`, slices };
  }

  if ((op === 0x05 || op === 0x07) && data.length >= 9) {
    const siid = data[5];
    const iid = view.getUint16(6, true);
    const argc = data[8];
    const kind = op === 0x05 ? "aiid" : "eiid";
    const key = `${siid}/${iid}`;
    const known = (op === 0x05 ? KNOWN_ACTIONS : KNOWN_EVENTS)[key];
    slices.push(slice(data, 5, 1, "siid", `${siid}`));
    slices.push(slice(data, 6, 2, kind, `${iid}${known ? ` (${known})` : ""}`));
    slices.push(slice(data, 8, 1, "argc", `${argc} arg(s)`));
    let pos = 9;
    let extraNote = "";
    for (let i = 0; i < argc && pos + 4 <= data.length; i++) {
      const piid = view.getUint16(pos, true);
      const tl = view.getUint16(pos + 2, true);
      const type = tl >> 12, len = tl & 0x0fff;
      const tName = MIOT_TYPE_NAMES[type] ?? `type(${type})`;
      const valStart = pos + 4;
      const valEnd = Math.min(data.length, valStart + len);
      const valRaw = data.subarray(valStart, valEnd);
      const decoded = decodeArg(op, key, piid, type, valRaw);
      slices.push(slice(data, pos, 2, `arg[${i}].piid`, decoded.piidLabel));
      slices.push(slice(data, pos + 2, 2, `arg[${i}].typeLen`, `${tName}, ${len}B`));
      slices.push(slice(data, valStart, valEnd - valStart, `arg[${i}].value`, decoded.valStr));
      if (decoded.note) extraNote = decoded.note;
      pos = valEnd;
    }
    const label = known ? `${key} (${known})` : key;
    const suffix = extraNote || (op === 0x05 ? ` (${argc} arg${argc === 1 ? "" : "s"})` : "");
    return { summary: `${opName}${tid ? ` #${tid}` : ""} · ${label}${suffix}`, slices };
  }

  if (data.length > 5) slices.push(slice(data, 5, data.length - 5, "payload", `${data.length - 5} bytes`));
  return { summary: `${opName} #${tid}`, slices };
}

function isParcelStart(data: Uint8Array): boolean {
  return data.length >= 6 && data[0] === 0 && data[1] === 0 && data[2] === 0;
}

function isReadyAck(data: Uint8Array): boolean {
  return data.length === 4 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 1;
}

function isOkAck(data: Uint8Array): boolean {
  return data.length === 4 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0;
}

function decodeGattPacket(channel: string, data: Uint8Array): { summary: string; slices: ByteSlice[] } {
  const ch = channel.toLowerCase();
  const slices: ByteSlice[] = [];
  if (ch === "0x0010" && data.length >= 4) {
    const code = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
    const desc = AUTH_CODES[code] ?? `Auth code 0x${code.toString(16).padStart(8, "0")}`;
    slices.push(slice(data, 0, 4, "auth_cmd", desc));
    if (data.length > 4) slices.push(slice(data, 4, data.length - 4, "extra", `${data.length - 4} bytes`));
    return { summary: desc, slices };
  }
  if (ch === "0x0019" || ch === "0x001a" || ch === "0x001b") {
    if (isReadyAck(data)) {
      slices.push(slice(data, 0, 2, "seq", "0 (control)"));
      slices.push(slice(data, 2, 2, "ack", "0x0101 (READY to receive fragments)"));
      return { summary: "Parcel READY", slices };
    }
    if (isOkAck(data)) {
      slices.push(slice(data, 0, 2, "seq", "0 (control)"));
      slices.push(slice(data, 2, 2, "ack", "0x0100 (OK — parcel received)"));
      return { summary: "Parcel OK", slices };
    }
    if (isParcelStart(data)) {
      const tag = data[3];
      const count = data[4] | (data[5] << 8);
      const tagDesc = PARCEL_TAGS[tag] ?? `0x${tag.toString(16).padStart(2, "0")}`;
      slices.push(slice(data, 0, 3, "header", "00 00 00 (parcel start)"));
      slices.push(slice(data, 3, 1, "type", `0x${tag.toString(16).padStart(2, "0")} (${tagDesc})`));
      slices.push(slice(data, 4, 2, "frameCount", `${count} fragment${count === 1 ? "" : "s"}`));
      return { summary: `Parcel start: ${count} frame${count === 1 ? "" : "s"} (${tagDesc})`, slices };
    }
    if (data.length >= 2) {
      const seq = data[0] | (data[1] << 8);
      slices.push(slice(data, 0, 2, "seq", `Fragment #${seq}`));
      const payloadLabel = ch === "0x0019" ? "auth_chunk" : "encrypted_chunk";
      if (data.length > 2) slices.push(slice(data, 2, data.length - 2, payloadLabel, `${data.length - 2} bytes`));
      return { summary: `Fragment #${seq} (${data.length - 2}B)`, slices };
    }
  }
  slices.push(slice(data, 0, data.length, "payload", `${data.length} bytes`));
  return { summary: `${data.length} bytes`, slices };
}

function decodeAdvertisement(data: Uint8Array): { summary: string; slices: ByteSlice[] } {
  const slices: ByteSlice[] = [];
  if (data.length < 5) {
    slices.push(slice(data, 0, data.length, "raw", `${data.length} bytes`));
    return { summary: `Short MiBeacon (${data.length}B)`, slices };
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fc = view.getUint16(0, true);
  const pid = view.getUint16(2, true);
  const cnt = data[4];
  const encrypted = Boolean(fc & 0x0008);
  const hasMac = Boolean(fc & 0x0010);
  const hasCap = Boolean(fc & 0x0020);
  const hasObj = Boolean(fc & 0x0040);
  const flags = [encrypted && "enc", hasMac && "mac", hasCap && "cap", hasObj && "obj"].filter(Boolean).join("+") || "none";
  slices.push(slice(data, 0, 2, "frameControl", `0x${fc.toString(16).padStart(4, "0")} (${flags})`));
  const pidName = pid === 0x3e7b ? "Xiaomi S400" : pid === 0x51e2 ? "Xiaomi S800" : `0x${pid.toString(16).padStart(4, "0")}`;
  slices.push(slice(data, 2, 2, "productId", `0x${pid.toString(16).padStart(4, "0")} (${pidName})`));
  slices.push(slice(data, 4, 1, "frameCounter", `${cnt}`));
  let pos = 5;
  if (hasMac && pos + 6 <= data.length) {
    const mac = Array.from(data.subarray(pos, pos + 6)).reverse().map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
    slices.push(slice(data, pos, 6, "mac", mac));
    pos += 6;
  }
  if (hasCap && pos < data.length) {
    slices.push(slice(data, pos, 1, "capability", `0x${data[pos].toString(16).padStart(2, "0")}`));
    pos += 1;
  }
  if (pos < data.length) {
    if (encrypted && data.length - pos >= 7) {
      const cipherLen = data.length - pos - 7;
      if (cipherLen > 0) {
        slices.push(slice(data, pos, cipherLen, "ciphertext", `${cipherLen} bytes (encrypted MiBeacon object)`));
        pos += cipherLen;
      }
      slices.push(slice(data, pos, 3, "extCounter", `${data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16)}`));
      slices.push(slice(data, pos + 3, 4, "mic", "4-byte AES-CCM tag"));
    } else {
      slices.push(slice(data, pos, data.length - pos, "objectData", `${data.length - pos} bytes`));
    }
  }
  return { summary: `MiBeacon ${pidName} #${cnt} (${encrypted ? "encrypted" : "plain"}, ${data.length}B)`, slices };
}

export function analyzeTraffic(id: number, direction: TrafficDirection, channel: string, data: Uint8Array, time = new Date().toLocaleTimeString()): TrafficEntry {
  const copy = data.slice();
  const decoded = channel === "MIoT"
    ? decodeMiot(copy)
    : channel === "ADV 0xFE95"
      ? decodeAdvertisement(copy)
      : decodeGattPacket(channel, copy);
  return { id, time, direction, channel, summary: decoded.summary, hex: toHex(copy), raw: copy, slices: decoded.slices };
}

function joinBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

export function groupTraffic(entries: TrafficEntry[]): TrafficGroup[] {
  const groups: TrafficGroup[] = [];
  let activeTxMiot: TrafficGroup | null = null;
  let pendingRxWire: TrafficEntry[] = [];
  let activeAuth: { group: TrafficGroup; tag: number; expected: number; chunks: Uint8Array[] } | null = null;

  const flushPendingRx = () => {
    if (!pendingRxWire.length) return;
    const first = pendingRxWire[0];
    groups.push({
      id: first.id, time: first.time, direction: first.direction, category: "gatt",
      channel: first.channel, summary: `Encrypted parcel (${pendingRxWire.length} BLE packet${pendingRxWire.length === 1 ? "" : "s"})`,
      hex: first.hex, slices: first.slices, wire: pendingRxWire
    });
    pendingRxWire = [];
  };

  for (const entry of entries) {
    const ch = entry.channel.toLowerCase();

    if (entry.channel === "MIoT" && entry.direction === "tx") {
      const g: TrafficGroup = {
        id: entry.id, time: entry.time, direction: "tx", category: "miot",
        channel: "MIoT", summary: entry.summary, hex: entry.hex, slices: entry.slices, wire: []
      };
      groups.push(g);
      activeTxMiot = g;
      continue;
    }

    if (ch === "0x001a") {
      if (activeTxMiot) {
        activeTxMiot.wire.push(entry);
        if (isOkAck(entry.raw)) activeTxMiot = null;
      } else {
        groups.push({
          id: entry.id, time: entry.time, direction: entry.direction, category: "gatt",
          channel: entry.channel, summary: entry.summary, hex: entry.hex, slices: entry.slices, wire: []
        });
      }
      continue;
    }

    if (ch === "0x001b") {
      if (isParcelStart(entry.raw)) flushPendingRx();
      pendingRxWire.push(entry);
      continue;
    }

    if (entry.channel === "MIoT" && entry.direction === "rx") {
      groups.push({
        id: entry.id, time: entry.time, direction: "rx", category: "miot",
        channel: "MIoT", summary: entry.summary, hex: entry.hex, slices: entry.slices, wire: pendingRxWire
      });
      pendingRxWire = [];
      continue;
    }

    if (ch === "0x0019") {
      if (isParcelStart(entry.raw)) {
        const tag = entry.raw[3];
        const expected = entry.raw[4] | (entry.raw[5] << 8);
        const who = entry.direction === "tx" ? "App" : "Device";
        const kind = tag === 0x0b ? "random" : tag === 0x0a ? "HMAC-SHA256" : `auth parcel (0x${tag.toString(16)})`;
        const g: TrafficGroup = {
          id: entry.id, time: entry.time, direction: entry.direction, category: "auth",
          channel: "0x0019", summary: `${who} ${kind}`, hex: entry.hex, slices: [], wire: [entry]
        };
        groups.push(g);
        activeAuth = { group: g, tag, expected, chunks: [] };
      } else if (activeAuth) {
        activeAuth.group.wire.push(entry);
        if (!isReadyAck(entry.raw) && !isOkAck(entry.raw) && entry.raw.length > 2) {
          activeAuth.chunks.push(entry.raw.subarray(2));
        }
        if (isOkAck(entry.raw) || activeAuth.chunks.length >= activeAuth.expected) {
          const payload = joinBytes(activeAuth.chunks);
          const who = activeAuth.group.direction === "tx" ? "App" : "Device";
          const label = activeAuth.tag === 0x0b ? "random_nonce" : activeAuth.tag === 0x0a ? "hmac_sha256" : "auth_payload";
          activeAuth.group.hex = toHex(payload);
          activeAuth.group.summary = `${who} ${activeAuth.tag === 0x0b ? "random" : activeAuth.tag === 0x0a ? "HMAC-SHA256" : "auth payload"} (${payload.length}B)`;
          activeAuth.group.slices = [slice(payload, 0, payload.length, label, `${payload.length} bytes reassembled from ${activeAuth.chunks.length} fragment${activeAuth.chunks.length === 1 ? "" : "s"}`)];
          if (isOkAck(entry.raw)) activeAuth = null;
        }
      } else {
        groups.push({
          id: entry.id, time: entry.time, direction: entry.direction, category: "auth",
          channel: entry.channel, summary: entry.summary, hex: entry.hex, slices: entry.slices, wire: []
        });
      }
      continue;
    }

    const category = ch === "0x0010" ? "auth" : entry.direction === "adv" ? "adv" : "gatt";
    groups.push({
      id: entry.id, time: entry.time, direction: entry.direction, category,
      channel: entry.channel, summary: entry.summary, hex: entry.hex, slices: entry.slices, wire: []
    });
  }

  flushPendingRx();
  return groups;
}
