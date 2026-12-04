import type { FinalMeasurement, LiveMeasurement } from "../types.ts";

export type MiScaleModel = "mi-body" | "mi-weight";

export function scaleModel(name: string | undefined): "s400" | "s800" | MiScaleModel | null {
  const value = (name ?? "").toLowerCase();
  if (value.startsWith("xiaomi scale s400")) return "s400";
  if (value.startsWith("mijia scale s800")) return "s800";
  if (value === "mi scale2") return "mi-weight";
  if (["mibcs", "mibfs", "mi scale", "mi_scale"].some(prefix => value.startsWith(prefix))) return "mi-body";
  return null;
}

export function parseMiFrame(model: MiScaleModel, data: Uint8Array) {
  if (data.length !== (model === "mi-body" ? 13 : 10)) return null;
  const flags = data[model === "mi-body" ? 1 : 0];
  const removed = !!(flags & 0x80);
  const stable = !!(flags & 0x20);
  const pounds = !!(data[0] & 1);
  const catty = !!(flags & (model === "mi-body" ? 0x40 : 0x10));
  const offset = model === "mi-body" ? 11 : 1;
  const raw = data[offset] | data[offset + 1] << 8;
  const weight = pounds ? raw / 100 * 0.45359237 : catty ? raw / 100 * 0.5 : raw / 200;
  const impedance = model === "mi-body" && (flags & 2) ? data[9] | data[10] << 8 : 0;
  return { weight, stable, removed, impedance };
}

export function createMiSession(
  model: MiScaleModel,
  emit: (measurement: LiveMeasurement | FinalMeasurement) => void,
  setTimer: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>,
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void
) {
  let sessionId: string | null = null;
  let pending: { weight: number; impedance: number } | null = null;
  let sentImpedance: number | null = null;
  let finalizeTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  function finalize() {
    if (finalizeTimer !== null) clearTimer(finalizeTimer);
    finalizeTimer = null;
    if (!pending || !sessionId || sentImpedance === pending.impedance) return;
    sentImpedance = pending.impedance;
    emit({ type: "final", stable: true, weight: pending.weight, impedance: pending.impedance || null, sessionId });
  }
  function reset() {
    if (finalizeTimer !== null) clearTimer(finalizeTimer);
    if (idleTimer !== null) clearTimer(idleTimer);
    finalizeTimer = idleTimer = null;
    sessionId = null;
    pending = null;
    sentImpedance = null;
  }
  function accept(data: Uint8Array) {
    const frame = parseMiFrame(model, data);
    if (!frame) return;
    if (frame.removed) { finalize(); reset(); return; }
    if (frame.weight <= 10 || frame.weight > 200) return;
    if (!frame.stable && sentImpedance !== null) reset();
    if (idleTimer !== null) clearTimer(idleTimer);
    idleTimer = setTimer(() => { finalize(); reset(); }, 15000);
    if (!sessionId) sessionId = crypto.randomUUID();
    if (sentImpedance === null) emit({ type: "live", weight: frame.weight, stable: frame.stable });
    if (!frame.stable) {
      if (finalizeTimer !== null) clearTimer(finalizeTimer);
      finalizeTimer = null;
      pending = null;
      return;
    }
    pending = { weight: frame.weight, impedance: frame.impedance || pending?.impedance || 0 };
    if (model === "mi-weight" || pending.impedance) finalize();
    else if (finalizeTimer === null && sentImpedance === null) finalizeTimer = setTimer(finalize, 8000);
  }
  return { accept, reset };
}
