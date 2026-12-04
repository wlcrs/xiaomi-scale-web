import test from "node:test";
import assert from "node:assert/strict";
import { createLocalData, validatePerson, createRecord, assignRecord, editRecord, createBackup, parseBackup, reconcileDeviceId, exportWeighInsCsv, importWeighInsCsv, keys } from "../src/lib/core/local-data.ts";
import { liveResultStages, metricDelta, metricRange, formatMetric, recordMetric } from "../src/lib/metrics.ts";
import type { Profile } from "../src/lib/types.ts";

function memory(initial: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
}
const person: Profile = { id: "p1", name: "Alex", sex: "male", birthday: "1990-01-01", height: 175, mode: "s400", scaleProfileId: 2 };

test("live result previews include only available composition and heart rate, in order", () => {
  const measurement = { weight: 75, profile: 2, timestamp: 1, impedance: 620, impedanceLow: 510, heartRate: 82 };
  const record = createRecord(measurement, "device", [person]);
  assert.deepEqual(liveResultStages(record), [
    { value: record.metrics?.bodyFat, unit: "%", label: "Body fat estimate" },
    { value: 82, unit: "bpm", label: "Heart rate" }
  ]);
  assert.equal(typeof record.metrics?.bodyFat, "number");
  assert.deepEqual(liveResultStages({ ...record, metrics: null, heartRate: 0 }), []);
  assert.deepEqual(liveResultStages({ ...record, heartRate: null }).map(stage => stage.unit), ["%"]);
  assert.deepEqual(liveResultStages({ ...record, metrics: null }).map(stage => stage.unit), ["bpm"]);
});

test("migrates the old profile without assuming a scale profile ID", () => {
  const storage = memory({ [keys.legacyProfile]: { sex: "male", birthday: "1990-01-01", height: 175, mode: "s400" } });
  const loaded = createLocalData(storage).load();
  assert.equal(loaded.profiles[0].name, "You");
  assert.equal(loaded.profiles[0].scaleProfileId, null);
  assert.ok(storage.values.has(keys.legacyProfile));
  assert.equal(createLocalData(storage).load().selectedId, "legacy");
});

test("requires unique scale IDs and does not guess the person", () => {
  assert.throws(() => validatePerson({ ...person, id: "p2" }, [person]), /already assigned/);
  const record = createRecord({ weight: 75, profile: 7, timestamp: 9 }, "device", [person]);
  assert.equal(record.personId, null);
  assert.equal(record.metrics, null);
  const assigned = assignRecord(record, person.id, [person]);
  assert.equal(assigned.personId, person.id);
  assert.ok(assigned.metrics && assigned.metrics.bmi > 0);
});

test("merges only the matching session and preserves manual assignment and original date", () => {
  const other = { ...person, id: "p2", scaleProfileId: 3, birthday: "1980-12-31" };
  const first = createRecord({ weight: 75, profile: 2, timestamp: 1, impedance: 620 }, "device", [person, other], null, new Date("2020-06-01T12:00:00Z"));
  const assigned = assignRecord(first, "p2", [person, other]);
  const updated = createRecord({ weight: 75, profile: 2, timestamp: 1, impedance: 0, impedanceLow: 510 }, "device", [person, other], assigned, new Date("2026-01-01T12:00:00Z"));
  assert.equal(updated.id, first.id);
  assert.equal(updated.receivedAt, first.receivedAt);
  assert.equal(updated.personId, "p2");
  assert.equal(updated.impedance, 620);
  assert.equal(updated.metrics?.age, 39);
  assert.equal(updated.missingImpedance, false);
  const separate = createRecord({ weight: 75, profile: 2, timestamp: 2, impedanceLow: 510 }, "device", [person]);
  assert.notEqual(separate.sessionKey, first.sessionKey);
  assert.equal(separate.impedance, null);
});

test("local live session IDs keep late impedance attached to the same unassigned record", () => {
  const first = createRecord({ weight: 75, sessionId: "session-a" }, "device", [person]);
  const updated = createRecord({ weight: 75, sessionId: "session-a", impedance: 500 }, "device", [person], first);
  const other = createRecord({ weight: 75, sessionId: "session-b" }, "device", [person]);
  assert.equal(first.personId, null);
  assert.equal(updated.sessionKey, first.sessionKey);
  assert.equal(updated.id, first.id);
  assert.equal(updated.impedance, 500);
  assert.notEqual(other.sessionKey, first.sessionKey);
});

test("editing weight and ignoring impedance survive fragments, reload and reassignment", () => {
  const other = { ...person, id: "p2", scaleProfileId: 3 };
  const original = createRecord({ weight: 75, profile: 2, timestamp: 1, impedance: 620, impedanceLow: 510 }, "device", [person, other], null, new Date("2020-06-01T12:00:00Z"));
  const edited = editRecord(original, 80, true, [person, other]);
  assert.equal(edited.metrics?.weight, 80);
  assert.equal(edited.metrics?.bodyFat, undefined);
  assert.equal(recordMetric(edited, "impedance"), undefined);
  assert.equal(edited.impedance, 620);
  const updated = createRecord({ weight: 75, profile: 2, timestamp: 1, impedanceLow: 520 }, "device", [person, other], edited);
  assert.equal(updated.weight, 80);
  assert.equal(updated.metrics?.bodyFat, undefined);
  assert.equal(assignRecord(updated, "p2", [person, other]).metrics?.bodyFat, undefined);
  const store = createLocalData(memory());
  store.saveData({ profiles: [person, other], selectedId: person.id, history: [updated] });
  const restored = editRecord(store.load().history[0], 80, false, [person, other]);
  assert.ok(restored.metrics?.bodyFat);
  assert.equal(restored.impedanceLow, 520);
  assert.throws(() => editRecord(restored, NaN, false, [person]), /Weight must/);
  assert.throws(() => editRecord(restored, 201, false, [person]), /Weight must/);
});

test("ignoring impedance without changing weight does not override later weight fragments", () => {
  const original = createRecord({ weight: 75, profile: 2, timestamp: 1 }, "device", [person]);
  const edited = editRecord(original, 75, true, [person]);
  const updated = createRecord({ weight: 76, profile: 2, timestamp: 1, impedance: 620 }, "device", [person], edited);
  assert.equal(updated.weight, 76);
  assert.equal(updated.metrics?.bodyFat, undefined);
});

test("expired profiles remain readable and unsupported calculations preserve the raw record", () => {
  const expired = { ...person, birthday: "1920-01-01" };
  const store = createLocalData(memory({ [keys.data]: { profiles: [expired], selectedId: expired.id, history: [] } }));
  assert.equal(store.load().profiles[0].id, expired.id);
  const record = createRecord({ weight: 75, profile: 2, timestamp: 1 }, "device", [expired]);
  assert.equal(record.weight, 75);
  assert.match(record.calculationError ?? "", /age between 6 and 100/);
  const past = createRecord({ weight: 75, profile: 2, timestamp: 2 }, "device", [expired], null, new Date("2000-06-01T12:00:00Z"));
  assert.equal(assignRecord(past, expired.id, [expired]).metrics?.age, 80);
});

test("storage failures and corrupt history are surfaced without overwriting data", () => {
  const storage = memory();
  const store = createLocalData(storage);
  storage.setItem = () => { throw new Error("quota exceeded"); };
  assert.throws(() => store.saveData({ profiles: [], selectedId: null, history: [] }), /quota exceeded/);
  assert.equal(storage.values.has(keys.data), false);
  const corrupt = memory({ [keys.data]: { profiles: [], selectedId: null, history: [{ id: "a", personId: "missing", weight: 75, receivedAt: "2020-01-01" }] } });
  assert.throws(() => createLocalData(corrupt).load(), /invalid format/);
});

test("metricDelta computes directional indicators, tones, and visceral fat context", () => {
  const prev = createRecord({ weight: 75.0, profile: 2, timestamp: 1, impedance: 620, impedanceLow: 510, heartRate: 70 }, "device", [person]);
  const curr = createRecord({ weight: 74.5, profile: 2, timestamp: 2, impedance: 635, impedanceLow: 525, heartRate: 70 }, "device", [person]);
  assert.equal(metricDelta(curr, undefined, "weight"), null);
  assert.equal(metricDelta(curr, prev, "weight")?.symbol, "↓");
  assert.equal(metricDelta(curr, prev, "weight")?.tone, "neutral");
  assert.equal(metricDelta(curr, prev, "heartRate")?.symbol, "=");
  assert.equal(metricDelta(curr, prev, "bodyFat")?.tone, "good");
  assert.equal(metricDelta(curr, prev, "muscleMass")?.tone, "warn");
  assert.equal(formatMetric(8, "visceralFat"), "8 (Normal)");
  assert.equal(formatMetric(12, "visceralFat"), "12 (High)");
  assert.equal(formatMetric(16, "visceralFat"), "16 (Very high)");
  assert.equal(metricRange("bmi", 22.5)?.currentLabel, "Normal");
  assert.equal(metricRange("bodyFat", 20, "female")?.currentLabel, "Fit");
  assert.equal(metricRange("visceralFat", 12)?.currentLabel, "High (10–14)");
  assert.equal(metricRange("impedance", 500), null);
  assert.ok((curr.metrics?.bodyScorePenalties?.length ?? 0) > 0);
  const scoreGauge = metricRange("bodyScore", curr.metrics?.bodyScore, "male", curr.metrics?.bodyScorePenalties);
  assert.ok(scoreGauge?.details && scoreGauge.details.length > 0);
});

test("backup export/import marks setup imported, reconciles deviceId, and round-trips CSV", () => {
  const rec = createRecord({ weight: 74.5, profile: 2, timestamp: 1700000100, impedance: 620, impedanceLow: 510, heartRate: 68, historical: true }, "old-dev", [person], null, new Date(1700000100 * 1000));
  const backup = createBackup(
    { profiles: [person], selectedId: person.id, history: [rec] },
    { deviceId: "old-dev", deviceName: "Xiaomi Scale S400" },
    { token: "00112233445566778899aabb", bleKey: "00112233445566778899aabbccddeeff", mac: "AA:BB:CC:DD:EE:FF" }
  );
  const restored = parseBackup(JSON.parse(JSON.stringify(backup)));
  assert.equal(restored.setup?.imported, true);
  assert.equal(restored.credentials.mac, "AA:BB:CC:DD:EE:FF");
  const reconciled = reconcileDeviceId(restored.data.history, "old-dev", "new-dev");
  assert.equal(reconciled[0].sessionKey, JSON.stringify(["new-dev", 2, 1700000100]));

  const csv = exportWeighInsCsv(reconciled, restored.data.profiles);
  assert.match(csv, /^date,person,slot,weight_kg,/);
  const imported = importWeighInsCsv(csv, "new-dev", restored.data.profiles, []);
  assert.equal(imported.added, 1);
  assert.equal(imported.history[0].personId, person.id);
  assert.equal(imported.history[0].weight, 74.5);
  const dedup = importWeighInsCsv(csv, "new-dev", restored.data.profiles, imported.history);
  assert.equal(dedup.added, 0);
});
