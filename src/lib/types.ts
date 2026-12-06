export type Sex = "male" | "female";
export type CalculationMode = "xiaomi" | "science" | "s400" | "xiaomi_home";

export interface Profile {
  id: string;
  name: string;
  sex: Sex;
  birthday: string;
  height: number;
  mode: CalculationMode;
  scaleProfileId: number | null;
}

export interface ProfileInput {
  id?: string;
  name: string;
  sex: string;
  birthday: string;
  height: number | string;
  mode: string;
  scaleProfileId: number | string | null;
}

export interface BodyScorePenalty {
  label: string;
  penalty: number;
}

export interface Metrics {
  weight: number;
  age: number;
  bmi: number;
  bmiLabel: string;
  idealWeight: number;
  impedance?: number;
  impedanceLow?: number;
  heartRate?: number;
  bmr?: number;
  visceralFat?: number;
  bodyFat?: number;
  fatMass?: number;
  fatMassToIdeal?: number;
  leanBodyMass?: number;
  water?: number;
  boneMass?: number;
  muscleMass?: number;
  protein?: number;
  metabolicAge?: number;
  bodyType?: string;
  bodyScore?: number;
  bodyScorePenalties?: BodyScorePenalty[];
  ecw?: number;
  icw?: number;
  ecwTbwRatio?: number;
  bcm?: number;
  skeletalMuscleMass?: number;
}

export type WorkMode = "normal" | "baby" | "balance" | "visitor" | "once";
export type ScaleUnit = "kg" | "lb";
export interface ScaleStatus {
  battery: number | null;
  unit: ScaleUnit | null;
  heartRateDetection: boolean | null;
  scaleTime: number | null;
  workMode: WorkMode | null;
}
export interface ScaleUserProfile {
  slot: number;
  age: number;
  sex: Sex;
  height: number;
  weight: number | null;
  userType?: number | null;
  bfp?: number | null;
  bindTime?: number | null;
  opTime?: number | null;
  miid?: string | null;
}
export interface ScaleDeviceInfo {
  manufacturer: string | null;
  model: string | null;
  serialNo: string | null;
  firmwareRevision: string | null;
  hardwareRevision: string | null;
}
export interface ScaleDiagnostics {
  fetchedAt: string;
  deviceInfo: ScaleDeviceInfo;
  status: ScaleStatus;
  user: ScaleUserProfile | null;
}
export interface ProfileMismatch {
  slot: number;
  scale: ScaleUserProfile;
  site: Profile;
}
export interface Measurement {
  weight: number;
  sessionId?: string;
  profile?: number | null;
  timestamp?: number | null;
  impedance?: number | null;
  impedanceLow?: number | null;
  heartRate?: number | null;
  historical?: boolean;
}
export interface LiveMeasurement {
  type: "live";
  weight: number;
  stable: boolean;
}
export interface FinalMeasurement extends Measurement {
  type: "final";
  stable: boolean;
}
export interface BroadcastPart {
  profile: number;
  timestamp: number;
  weight: number | null;
  heartRate: number | null;
  impedance: number | null;
  impedanceKind: "low" | "high" | null;
}
export interface MeasurementRecord {
  id: string;
  sessionKey: string | null;
  receivedAt: string;
  scaleProfileId: number | null;
  personId: string | null;
  weight: number;
  impedance: number | null;
  impedanceLow: number | null;
  heartRate: number | null;
  metrics: Metrics | null;
  missingImpedance: boolean;
  calculationError: string | null;
  weightOverride?: number;
  ignoreImpedance?: boolean;
}
export interface AppData {
  profiles: Profile[];
  selectedId: string | null;
  history: MeasurementRecord[];
}
export interface Setup { deviceId: string; deviceName: string; imported?: boolean }
export interface Credentials { token: string; bleKey: string; mac: string }
export interface AppBackup {
  version: number;
  exportedAt: string;
  data: AppData;
  setup: Setup | null;
  credentials: Credentials;
}
export interface Connection {
  status: "stopped" | "connecting" | "connected" | "listening" | "waiting" | "needs-device" | "needs-token" | "error";
  message: string;
}
export type Reading = (LiveMeasurement | FinalMeasurement | { type: "broadcast"; weight: number }) & { status: string };
export const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);
