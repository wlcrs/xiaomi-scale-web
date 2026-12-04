import test from "node:test";
import assert from "node:assert/strict";
import { createMiSession, parseMiFrame, scaleModel } from "../src/lib/core/mi-scale.ts";
import Broadcast from "../src/lib/core/broadcast.ts";
import S400 from "../src/lib/core/protocol.ts";
import type { FinalMeasurement, LiveMeasurement } from "../src/lib/types.ts";

test("recognizes the selected Xiaomi models and decodes their flags and units", () => {
  assert.equal(scaleModel("MI SCALE2"), "mi-weight");
  assert.equal(scaleModel("MIBFS"), "mi-body");
  assert.equal(scaleModel("Mijia Scale S800 A1AB"), "s800");
  assert.equal(scaleModel("Other"), null);
  assert.deepEqual(parseMiFrame("mi-body", S400.bytes("0222ea0701010c0000f401983a")),
    { weight: 75, stable: true, removed: false, impedance: 500 });
  assert.deepEqual(parseMiFrame("mi-weight", S400.bytes("226e46ea070818103913")),
    { weight: 90.15, stable: true, removed: false, impedance: 0 });
  assert.ok(Math.abs(parseMiFrame("mi-weight", S400.bytes("238e4eea070818103913"))!.weight - 91.22) < 0.01);
  assert.equal(parseMiFrame("mi-body", new Uint8Array(2)), null);
  assert.equal(parseMiFrame("mi-weight", S400.bytes("a38e4eea070818103913"))?.removed, true);
});

test("body scale streams stability, waits for impedance and merges late impedance once", () => {
  const events: (LiveMeasurement | FinalMeasurement)[] = [];
  const timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  const session = createMiSession("mi-body", value => events.push(value),
    (fn, _delay) => { const id = setTimeout(() => {}, 86400000); timers.set(id, fn); return id; },
    id => { clearTimeout(id); timers.delete(id); });
  session.accept(S400.bytes("0200ea0701010c00000000983a"));
  session.accept(S400.bytes("0220ea0701010c00000000983a"));
  assert.deepEqual(events.map(event => [event.type, event.stable]), [["live", false], ["live", true]]);
  const finalize = [...timers.values()].at(-1)!;
  finalize();
  const first = events.at(-1) as FinalMeasurement;
  assert.equal(first.impedance, null);
  session.accept(S400.bytes("0222ea0701010c0000f401983a"));
  const updated = events.at(-1) as FinalMeasurement;
  assert.equal(updated.impedance, 500);
  assert.equal(updated.sessionId, first.sessionId);
  const count = events.length;
  session.accept(S400.bytes("0222ea0701010c0000f401983a"));
  assert.equal(events.length, count);
  session.reset();
  assert.equal(timers.size, 0);
});

test("unstable frames cancel a pending stable weight and removed frames finish only stable sessions", () => {
  const events: (LiveMeasurement | FinalMeasurement)[] = [];
  const timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  const session = createMiSession("mi-body", value => events.push(value),
    fn => { const id = setTimeout(() => {}, 86400000); timers.set(id, fn); return id; },
    id => { clearTimeout(id); timers.delete(id); });
  session.accept(S400.bytes("0220ea0701010c00000000983a"));
  session.accept(S400.bytes("0200ea0701010c00000000983a"));
  session.accept(S400.bytes("02a0ea0701010c00000000983a"));
  assert.ok(events.every(event => event.type === "live"));
  assert.equal(timers.size, 0);
});

test("S800 decrypts a weight broadcast without claiming stability", () => {
  const key = S400.bytes("000102030405060708090a0b0c0d0e0f");
  const frame = S400.bytes("5859e2515b01000000000226d226b545cd7ec33c97c7b80100000bb875c8");
  assert.equal(Broadcast.decodeS800(frame, key, null), 82.4);
  assert.throws(() => Broadcast.decodeS800(frame, new Uint8Array(16), null), /authentication failed/);
  assert.equal(Broadcast.decodeS800(S400.bytes("5859d9305b"), key, null), null);
});
