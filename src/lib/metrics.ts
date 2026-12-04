import type { BodyScorePenalty, MeasurementRecord } from "./types.ts";

export const metrics = {
  bodyFat: ["Body fat", "%"], muscleMass: ["Muscle mass", "kg"], water: ["Body water", "%"],
  bmi: ["BMI", ""], bodyScore: ["Body score", "/ 100"], visceralFat: ["Visceral fat", ""],
  fatMass: ["Fat mass", "kg"], fatMassToIdeal: ["Fat mass to target", "kg"],
  leanBodyMass: ["Lean body mass", "kg"], boneMass: ["Bone mass", "kg"], protein: ["Protein", "%"],
  skeletalMuscleMass: ["Skeletal muscle mass", "kg"], bcm: ["Body cell mass", "kg"],
  ecw: ["Extracellular water", "L"], icw: ["Intracellular water", "L"], ecwTbwRatio: ["ECW / total water", "%"],
  bmiLabel: ["BMI category", ""], idealWeight: ["Ideal weight", "kg"], bmr: ["Basal metabolism", "kcal/day"],
  metabolicAge: ["Metabolic age", "years"], bodyType: ["Body type", ""], age: ["Age", "years"],
  impedance: ["Impedance 1", "Ω"], impedanceLow: ["Impedance 2", "Ω"], heartRate: ["Heart rate", "bpm"]
} as const;

export type MetricKey = keyof typeof metrics;

export interface LiveResultStage { value: number; unit: "%" | "bpm"; label: string }

export function liveResultStages(record: MeasurementRecord): LiveResultStage[] {
  const stages: LiveResultStage[] = [];
  const fat = record.metrics?.bodyFat;
  if (typeof fat === "number" && Number.isFinite(fat)) stages.push({ value: fat, unit: "%", label: "Body fat estimate" });
  if (typeof record.heartRate === "number" && Number.isFinite(record.heartRate) && record.heartRate > 0) {
    stages.push({ value: record.heartRate, unit: "bpm", label: "Heart rate" });
  }
  return stages;
}

export function recordMetric(record: MeasurementRecord, key: MetricKey) {
  if (record.ignoreImpedance && (key === "impedance" || key === "impedanceLow")) return undefined;
  const value = record.metrics?.[key];
  if (value != null) return value;
  return key === "impedance" || key === "impedanceLow" || key === "heartRate" ? record[key] : undefined;
}

export function formatMetric(value: number | string | null | undefined, key: MetricKey) {
  if (value == null || (typeof value === "number" && !Number.isFinite(value))) return "—";
  if (typeof value !== "number") return value;
  if (key === "visceralFat") {
    const level = Math.round(value);
    const label = level <= 9 ? "Normal" : level <= 14 ? "High" : "Very high";
    return `${level} (${label})`;
  }
  const digits = ["age", "heartRate", "bmr", "visceralFat", "metabolicAge", "bodyScore"].includes(key) ? 0 : 1;
  return `${value.toFixed(digits)}${metrics[key]?.[1] ? ` ${metrics[key][1]}` : ""}`;
}

export interface MetricRangeSegment {
  label: string;
  from: number;
  to: number;
  color: string;
}

export interface MetricRange {
  min: number;
  max: number;
  value: number;
  unit: string;
  currentLabel: string;
  description?: string;
  details?: { label: string; value: string }[];
  segments: MetricRangeSegment[];
}

export function metricRange(
  key: MetricKey,
  value: number | string | null | undefined,
  sex: "male" | "female" = "male",
  penalties?: BodyScorePenalty[]
): MetricRange | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  let min = 0, max = 100, description: string | undefined, details: { label: string; value: string }[] | undefined, segments: MetricRangeSegment[] = [];
  if (key === "bmi") {
    min = 14; max = 36;
    segments = [
      { label: "Underweight", from: 14, to: 18.5, color: "#5b9bd5" },
      { label: "Normal", from: 18.5, to: 25, color: "#32906c" },
      { label: "Overweight", from: 25, to: 30, color: "#d9822b" },
      { label: "Obese", from: 30, to: 36, color: "#c94a38" }
    ];
  } else if (key === "bodyFat") {
    if (sex === "female") {
      min = 10; max = 46;
      segments = [
        { label: "Essential", from: 10, to: 14, color: "#5b9bd5" },
        { label: "Fit", from: 14, to: 25, color: "#32906c" },
        { label: "Normal", from: 25, to: 32, color: "#68b684" },
        { label: "High", from: 32, to: 46, color: "#d9822b" }
      ];
    } else {
      min = 4; max = 38;
      segments = [
        { label: "Essential", from: 4, to: 6, color: "#5b9bd5" },
        { label: "Fit", from: 6, to: 18, color: "#32906c" },
        { label: "Normal", from: 18, to: 25, color: "#68b684" },
        { label: "High", from: 25, to: 38, color: "#d9822b" }
      ];
    }
  } else if (key === "visceralFat") {
    min = 1; max = 25;
    segments = [
      { label: "Normal (1–9)", from: 1, to: 9.5, color: "#32906c" },
      { label: "High (10–14)", from: 9.5, to: 14.5, color: "#d9822b" },
      { label: "Very high (15+)", from: 14.5, to: 25, color: "#c94a38" }
    ];
  } else if (key === "water") {
    if (sex === "female") {
      min = 35; max = 70;
      segments = [
        { label: "Low", from: 35, to: 45, color: "#d9822b" },
        { label: "Normal", from: 45, to: 60, color: "#32906c" },
        { label: "High", from: 60, to: 70, color: "#5b9bd5" }
      ];
    } else {
      min = 40; max = 75;
      segments = [
        { label: "Low", from: 40, to: 55, color: "#d9822b" },
        { label: "Normal", from: 55, to: 65, color: "#32906c" },
        { label: "High", from: 65, to: 75, color: "#5b9bd5" }
      ];
    }
  } else if (key === "heartRate") {
    min = 40; max = 130;
    segments = [
      { label: "Low", from: 40, to: 60, color: "#5b9bd5" },
      { label: "Normal", from: 60, to: 100, color: "#32906c" },
      { label: "Elevated", from: 100, to: 130, color: "#d9822b" }
    ];
  } else if (key === "bodyScore") {
    min = 10; max = 100;
    if (penalties && penalties.length > 0) {
      description = "Deductions from 100:";
      details = penalties.map(p => ({ label: p.label, value: `-${p.penalty.toFixed(1)}` }));
    } else if (penalties && penalties.length === 0) {
      description = "No deductions — all metrics are within their target ranges.";
    } else {
      description = "Overall 10–100 score starting at 100 with deductions for out-of-range BMI, body fat, muscle, water, visceral fat, bone, BMR, or protein.";
    }
    segments = [
      { label: "Low", from: 10, to: 60, color: "#c94a38" },
      { label: "Fair", from: 60, to: 75, color: "#d9822b" },
      { label: "Good", from: 75, to: 88, color: "#68b684" },
      { label: "Excellent", from: 88, to: 100, color: "#32906c" }
    ];
  } else {
    return null;
  }
  const hit = segments.find(s => value <= s.to) ?? segments[segments.length - 1];
  return { min, max, value, unit: metrics[key][1], currentLabel: hit.label, description, details, segments };
}

export interface MetricDelta {
  direction: "up" | "down" | "same";
  tone: "good" | "warn" | "neutral";
  symbol: "↑" | "↓" | "=";
  label: string;
}

const LOWER_IS_BETTER = new Set<MetricKey>(["bodyFat", "fatMass", "visceralFat"]);
const HIGHER_IS_BETTER = new Set<MetricKey>(["muscleMass", "skeletalMuscleMass", "leanBodyMass", "water", "protein", "boneMass", "bodyScore"]);

export function metricDelta(
  current: MeasurementRecord,
  previous: MeasurementRecord | undefined,
  key: MetricKey | "weight"
): MetricDelta | null {
  if (!previous) return null;
  const curVal = key === "weight" ? current.weight : recordMetric(current, key);
  const prevVal = key === "weight" ? previous.weight : recordMetric(previous, key);
  if (typeof curVal !== "number" || typeof prevVal !== "number" || !Number.isFinite(curVal) || !Number.isFinite(prevVal)) {
    return null;
  }
  const diff = curVal - prevVal;
  const integerMetric = key !== "weight" && ["age", "heartRate", "bmr", "visceralFat", "metabolicAge", "bodyScore"].includes(key);
  const threshold = integerMetric ? 0.5 : 0.05;
  if (Math.abs(diff) < threshold) {
    return { direction: "same", tone: "neutral", symbol: "=", label: "No significant change since previous" };
  }
  const direction = diff > 0 ? "up" : "down";
  const symbol = direction === "up" ? "↑" : "↓";
  let tone: "good" | "warn" | "neutral" = "neutral";
  if (key !== "weight") {
    if (LOWER_IS_BETTER.has(key)) tone = direction === "down" ? "good" : "warn";
    else if (HIGHER_IS_BETTER.has(key)) tone = direction === "up" ? "good" : "warn";
  }
  const unit = key === "weight" ? " kg" : metrics[key][1] ? ` ${metrics[key][1]}` : "";
  const formatted = `${diff > 0 ? "+" : ""}${diff.toFixed(integerMetric ? 0 : 1)}${unit}`;
  return { direction, tone, symbol, label: `${formatted} since previous` };
}
