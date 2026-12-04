import BodyComposition from "./body-composition.ts";
import { errorMessage, type AppBackup, type AppData, type Credentials, type Measurement, type MeasurementRecord, type Metrics, type Profile, type ProfileInput, type Setup } from "../types.ts";

export const keys = {
  setup: "s400.setup.v1",
  credentials: "s400.credentials.v1",
  legacyProfile: "s400.profile.v1",
  data: "s400.data.v1"
};

type StorageAdapter = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function read(storage: StorageAdapter, key: string): unknown {
  const value = storage.getItem(key);
  if (value === null) return null;
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`Saved data (${key}) is invalid: ${errorMessage(error)}`);
  }
}

function write(storage: StorageAdapter, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch (error) {
    throw new Error(`Could not save local data (${key}): ${errorMessage(error)}`);
  }
}

export function validatePerson(person: ProfileInput, people: Profile[] = [], allowExpired = false): Profile {
  const name = typeof person.name === "string" ? person.name.trim() : "";
  if (!name || name.length > 60) throw new Error("Enter a name of up to 60 characters.");
  const scaleProfileId = person.scaleProfileId === "" || person.scaleProfileId == null
    ? null : Number(person.scaleProfileId);
  if (scaleProfileId !== null && (!Number.isInteger(scaleProfileId) || scaleProfileId < 0 || scaleProfileId > 255)) {
    throw new Error("Scale slot must be a whole number between 0 and 255.");
  }
  if (scaleProfileId !== null && people.some(other => other.id !== person.id && other.scaleProfileId === scaleProfileId)) {
    throw new Error("That scale slot is already assigned to another person.");
  }
  if (person.sex !== "male" && person.sex !== "female") throw new Error("Select the sex used by the formulas.");
  if (person.mode !== "xiaomi" && person.mode !== "science" && person.mode !== "s400" && person.mode !== "xiaomi_home") {
    throw new Error("Select a calculation mode.");
  }
  const result: Profile = {
    id: person.id || crypto.randomUUID(), name, sex: person.sex, birthday: person.birthday,
    height: Number(person.height), mode: person.mode, scaleProfileId
  };
  const age = BodyComposition.ageOn(result.birthday);
  const validationDate = allowExpired && age > 100 ? new Date(Number(result.birthday.slice(0, 4)) + 100, 11, 31) : new Date();
  BodyComposition.validateProfile(result, validationDate);
  return result;
}

export function profileForMeasurement(people: Profile[], scaleProfileId: number | null) {
  if (!Number.isInteger(scaleProfileId)) return null;
  return people.find(person => person.scaleProfileId === scaleProfileId) || null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function profileInput(value: unknown): ProfileInput {
  if (!isObject(value) || typeof value.name !== "string" || typeof value.sex !== "string" ||
      typeof value.birthday !== "string" || typeof value.mode !== "string" ||
      !(typeof value.height === "number" || typeof value.height === "string") ||
      !(value.scaleProfileId == null || typeof value.scaleProfileId === "number" || typeof value.scaleProfileId === "string") ||
      !(value.id === undefined || typeof value.id === "string")) {
    throw new Error("Saved profile has an invalid format.");
  }
  return { id: value.id, name: value.name, sex: value.sex, birthday: value.birthday, mode: value.mode,
    height: value.height, scaleProfileId: value.scaleProfileId ?? null };
}
function isMetrics(value: unknown): value is Metrics {
  if (!isObject(value)) return false;
  for (const key of ["weight", "age", "bmi", "idealWeight"]) {
    if (typeof value[key] !== "number" || !Number.isFinite(value[key])) return false;
  }
  if (typeof value.bmiLabel !== "string") return false;
  for (const key of ["impedance", "impedanceLow", "heartRate", "bmr", "visceralFat", "bodyFat", "fatMass",
    "fatMassToIdeal", "leanBodyMass", "water", "boneMass", "muscleMass", "protein", "metabolicAge",
    "bodyScore", "ecw", "icw", "ecwTbwRatio", "bcm", "skeletalMuscleMass"]) {
    if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]))) return false;
  }
  if (value.bodyScorePenalties !== undefined) {
    if (!Array.isArray(value.bodyScorePenalties)) return false;
    for (const item of value.bodyScorePenalties) {
      if (!isObject(item) || typeof item.label !== "string" || typeof item.penalty !== "number" || !Number.isFinite(item.penalty)) return false;
    }
  }
  return value.bodyType === undefined || typeof value.bodyType === "string";
}
function isMeasurementRecord(value: unknown): value is MeasurementRecord {
  if (!isObject(value)) return false;
  const nullableNumber = (item: unknown) => item === null || typeof item === "number" && Number.isFinite(item);
  return typeof value.id === "string" && !!value.id &&
    (value.sessionKey === null || typeof value.sessionKey === "string") &&
    typeof value.receivedAt === "string" && Number.isFinite(Date.parse(value.receivedAt)) &&
    typeof value.weight === "number" && Number.isFinite(value.weight) && value.weight >= 10 && value.weight <= 200 &&
    (value.personId === null || typeof value.personId === "string") &&
    nullableNumber(value.scaleProfileId) && nullableNumber(value.impedance) && nullableNumber(value.impedanceLow) &&
    nullableNumber(value.heartRate) && (value.metrics === null || isMetrics(value.metrics)) &&
    (value.weightOverride === undefined || typeof value.weightOverride === "number" && Number.isFinite(value.weightOverride) && value.weightOverride >= 10 && value.weightOverride <= 200) &&
    (value.ignoreImpedance === undefined || typeof value.ignoreImpedance === "boolean") &&
    typeof value.missingImpedance === "boolean" && (value.calculationError === null || typeof value.calculationError === "string");
}

function validateAppData(data: unknown): AppData {
  if (!isObject(data) || !Array.isArray(data.profiles) ||
      !(data.selectedId === null || typeof data.selectedId === "string")) {
    throw new Error("Saved profiles have an invalid format.");
  }
  const profiles: Profile[] = [];
  for (const person of data.profiles) {
    if (!isObject(person) || typeof person.id !== "string" || !person.id || profiles.some(existing => existing.id === person.id)) {
      throw new Error("Saved profiles have an invalid or duplicate ID.");
    }
    profiles.push(validatePerson(profileInput(person), profiles, true));
  }
  if (data.selectedId !== null && !profiles.some(person => person.id === data.selectedId)) {
    throw new Error("The selected profile is missing.");
  }
  const history = data.history;
  if (!Array.isArray(history) || !history.every(isMeasurementRecord) ||
      history.some(record => !(record.personId === null || profiles.some(person => person.id === record.personId))) ||
      new Set(history.map(record => record.id)).size !== history.length ||
      new Set(history.filter(record => record.sessionKey != null).map(record => record.sessionKey)).size !== history.filter(record => record.sessionKey != null).length) {
    throw new Error("Saved measurements have an invalid format.");
  }
  return { profiles, selectedId: data.selectedId, history };
}

function validateSetup(setup: unknown): Setup | null {
  if (setup === null || setup === undefined) return null;
  if (!isObject(setup) || typeof setup.deviceId !== "string" || !setup.deviceId || typeof setup.deviceName !== "string") {
    throw new Error("Saved scale settings have an invalid format.");
  }
  const result: Setup = { deviceId: setup.deviceId, deviceName: setup.deviceName };
  if (setup.imported === true) result.imported = true;
  return result;
}

function validateCredentials(credentials: unknown): Credentials {
  const raw = credentials ?? { token: "", bleKey: "", mac: "" };
  if (!isObject(raw) || typeof raw.token !== "string" || typeof raw.bleKey !== "string" ||
      (raw.mac !== undefined && typeof raw.mac !== "string")) {
    throw new Error("Saved credentials have an invalid format.");
  }
  return { token: raw.token, bleKey: raw.bleKey, mac: raw.mac || "" };
}

export function createLocalData(storage: StorageAdapter) {
  function load() {
    let raw = read(storage, keys.data);
    if (raw === null) {
      const old = read(storage, keys.legacyProfile);
      if (old !== null) {
        if (!isObject(old)) throw new Error("Saved profile has an invalid format.");
        const person = validatePerson(profileInput({ ...old, id: "legacy", name: "You", scaleProfileId: null }), [], true);
        raw = { profiles: [person], selectedId: person.id, history: [] };
        write(storage, keys.data, raw);
      } else {
        raw = { profiles: [], selectedId: null, history: [] };
      }
    }
    const { profiles, selectedId, history } = validateAppData(raw);
    const setup = validateSetup(read(storage, keys.setup));
    const credentials = validateCredentials(read(storage, keys.credentials));
    return { profiles, selectedId, history, setup, credentials };
  }

  function saveData(data: AppData) { write(storage, keys.data, data); }
  function saveSetup(setup: Setup) { write(storage, keys.setup, setup); }
  function saveCredentials(credentials: Credentials) { write(storage, keys.credentials, credentials); }
  function forgetCredentials() {
    try { storage.removeItem(keys.credentials); }
    catch (error) { throw new Error(`Could not remove saved credentials: ${errorMessage(error)}`); }
  }
  return { load, saveData, saveSetup, saveCredentials, forgetCredentials };
}

export function createRecord(measurement: Measurement, deviceId: string, people: Profile[], existing: MeasurementRecord | null = null, now = new Date()): MeasurementRecord {
  const scaleProfileId = typeof measurement.profile === "number" && Number.isInteger(measurement.profile) ? measurement.profile : null;
  const timestamp = typeof measurement.timestamp === "number" && Number.isInteger(measurement.timestamp) && measurement.timestamp > 0 ? measurement.timestamp : null;
  const sessionKey = measurement.sessionId
    ? JSON.stringify([deviceId, "live", measurement.sessionId])
    : timestamp === null ? null : JSON.stringify([deviceId, scaleProfileId, timestamp]);
  const person = existing
    ? people.find(profile => profile.id === existing.personId) || null
    : profileForMeasurement(people, scaleProfileId);
  const record: MeasurementRecord = {
    id: existing?.id || crypto.randomUUID(),
    sessionKey,
    receivedAt: existing?.receivedAt || now.toISOString(),
    scaleProfileId,
    personId: existing ? existing.personId : person?.id || null,
    weight: existing?.weightOverride ?? measurement.weight,
    impedance: typeof measurement.impedance === "number" && measurement.impedance > 0 ? measurement.impedance : existing?.impedance ?? null,
    impedanceLow: typeof measurement.impedanceLow === "number" && measurement.impedanceLow > 0 ? measurement.impedanceLow : existing?.impedanceLow ?? null,
    heartRate: measurement.heartRate ?? existing?.heartRate ?? null,
    metrics: null,
    missingImpedance: false,
    calculationError: null
  };
  if (existing?.weightOverride !== undefined) record.weightOverride = existing.weightOverride;
  if (existing?.ignoreImpedance) record.ignoreImpedance = true;
  if (!Number.isFinite(record.weight) || record.weight < 10 || record.weight > 200) {
    throw new Error("Weight must be between 10 and 200 kg.");
  }
  if (person) {
    try {
      const result = calculateRecord(person, record);
      record.metrics = result.metrics;
      record.missingImpedance = result.missingImpedance;
    } catch (error) {
      record.calculationError = errorMessage(error);
    }
  }
  return record;
}

function calculateRecord(person: Profile, record: MeasurementRecord) {
  const measurement = record.ignoreImpedance ? { ...record, impedance: null, impedanceLow: null } : record;
  return BodyComposition.calculate(person, measurement, new Date(record.receivedAt));
}

export function assignRecord(record: MeasurementRecord, personId: string, people: Profile[]): MeasurementRecord {
  const person = people.find(item => item.id === personId);
  if (!person) throw new Error("Select an existing profile.");
  const result = calculateRecord(person, record);
  return { ...record, personId, metrics: result.metrics, missingImpedance: result.missingImpedance, calculationError: null };
}

export function editRecord(record: MeasurementRecord, weight: number, ignoreImpedance: boolean, people: Profile[]): MeasurementRecord {
  if (!Number.isFinite(weight) || weight < 10 || weight > 200) throw new Error("Weight must be between 10 and 200 kg.");
  const updated = { ...record, weight, ignoreImpedance };
  if (weight !== record.weight || record.weightOverride !== undefined) updated.weightOverride = weight;
  return updated.personId ? assignRecord(updated, updated.personId, people) : updated;
}

export function createBackup(data: AppData, setup: Setup | null, credentials: Credentials): AppBackup {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
    setup: setup ? { deviceId: setup.deviceId, deviceName: setup.deviceName } : null,
    credentials
  };
}

export function parseBackup(raw: unknown): AppBackup {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.exportedAt !== "string") {
    throw new Error("Backup file has an unsupported format or version.");
  }
  const data = validateAppData(raw.data);
  const setup = validateSetup(raw.setup);
  const credentials = validateCredentials(raw.credentials);
  return {
    version: 1,
    exportedAt: raw.exportedAt,
    data,
    setup: setup ? { ...setup, imported: true } : null,
    credentials
  };
}

export function reconcileDeviceId(history: MeasurementRecord[], oldDeviceId: string, newDeviceId: string): MeasurementRecord[] {
  if (!oldDeviceId || oldDeviceId === newDeviceId) return history;
  const used = new Set(history.map(r => r.sessionKey).filter((k): k is string => k !== null));
  return history.map(record => {
    if (!record.sessionKey) return record;
    try {
      const parsed = JSON.parse(record.sessionKey);
      if (Array.isArray(parsed) && parsed[0] === oldDeviceId) {
        const nextKey = JSON.stringify([newDeviceId, ...parsed.slice(1)]);
        if (!used.has(nextKey)) {
          used.add(nextKey);
          return { ...record, sessionKey: nextKey };
        }
      }
    } catch { /* ignore non-JSON keys */ }
    return record;
  });
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined || (typeof value === "number" && !Number.isFinite(value))) return "";
  const str = String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function exportWeighInsCsv(history: MeasurementRecord[], profiles: Profile[]): string {
  const byId = new Map(profiles.map(p => [p.id, p]));
  const header = [
    "date", "person", "slot", "weight_kg", "body_fat_pct", "muscle_kg", "water_pct",
    "bmi", "heart_rate_bpm", "visceral_fat", "bone_kg", "protein_pct", "bmr_kcal",
    "body_score", "impedance_50k", "impedance_250k"
  ];
  const rows = history
    .slice()
    .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))
    .map(r => {
      const person = r.personId ? byId.get(r.personId) : null;
      const m = r.metrics;
      return [
        r.receivedAt,
        person?.name ?? "",
        r.scaleProfileId ?? person?.scaleProfileId ?? "",
        r.weight.toFixed(1),
        m?.bodyFat?.toFixed(1) ?? "",
        m?.muscleMass?.toFixed(1) ?? "",
        m?.water?.toFixed(1) ?? "",
        m?.bmi?.toFixed(1) ?? "",
        r.heartRate ?? m?.heartRate ?? "",
        m?.visceralFat !== undefined ? Math.round(m.visceralFat) : "",
        m?.boneMass?.toFixed(1) ?? "",
        m?.protein?.toFixed(1) ?? "",
        m?.bmr !== undefined ? Math.round(m.bmr) : "",
        m?.bodyScore !== undefined ? Math.round(m.bodyScore) : "",
        r.impedance ?? "",
        r.impedanceLow ?? ""
      ].map(csvCell).join(",");
    });
  return [header.join(","), ...rows].join("\n") + "\n";
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function importWeighInsCsv(
  csvText: string,
  deviceId: string,
  profiles: Profile[],
  existingHistory: MeasurementRecord[]
): { history: MeasurementRecord[]; added: number } {
  const lines = csvText.replace(/^\uFEFF/, "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error("CSV file has no measurement rows.");
  const header = parseCsvLine(lines[0]).map(h => h.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const dateIdx = col("date"), weightIdx = col("weight_kg");
  if (dateIdx < 0 || weightIdx < 0) throw new Error("CSV must include 'date' and 'weight_kg' columns.");
  const personIdx = col("person"), slotIdx = col("slot"), hrIdx = col("heart_rate_bpm"),
    z50Idx = col("impedance_50k"), z250Idx = col("impedance_250k");
  const numOrNull = (v: string | undefined) => v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

  let nextHistory = existingHistory.slice();
  let added = 0;
  for (let i = 1; i < lines.length; i++) {
    const row = parseCsvLine(lines[i]);
    const ms = Date.parse(row[dateIdx] || "");
    const weight = numOrNull(row[weightIdx]);
    if (!Number.isFinite(ms) || weight === null) continue;
    const timestamp = Math.floor(ms / 1000);
    const slotRaw = slotIdx >= 0 ? numOrNull(row[slotIdx]) : null;
    const slot = slotRaw !== null && Number.isInteger(slotRaw) && slotRaw >= 0 && slotRaw <= 255 ? slotRaw : null;
    const personName = personIdx >= 0 ? row[personIdx] : "";
    const matchedPerson = personName ? profiles.find(p => p.name.toLowerCase() === personName.toLowerCase()) : undefined;
    const effectiveSlot = slot ?? matchedPerson?.scaleProfileId ?? null;
    const sessionKey = JSON.stringify([deviceId, effectiveSlot, timestamp]);
    if (nextHistory.some(r => r.sessionKey === sessionKey)) continue;

    let record = createRecord({
      weight,
      profile: effectiveSlot,
      timestamp,
      heartRate: hrIdx >= 0 ? numOrNull(row[hrIdx]) : null,
      impedance: z50Idx >= 0 ? numOrNull(row[z50Idx]) : null,
      impedanceLow: z250Idx >= 0 ? numOrNull(row[z250Idx]) : null,
      historical: true
    }, deviceId, profiles, null, new Date(ms));
    if (!record.personId && matchedPerson) {
      record = assignRecord(record, matchedPerson.id, profiles);
    }
    nextHistory = [record, ...nextHistory];
    added++;
  }
  return { history: nextHistory, added };
}
