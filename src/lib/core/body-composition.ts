/* Adapted from BodyMiScale, Copyright its contributors, Apache-2.0.
 * https://github.com/dckiller51/bodymiscale/tree/a745a61cc15cde4945107ab7ef459ffdda30f33c
 * See LICENSE. */
import type { CalculationMode, Measurement, Metrics, Sex } from "../types.ts";

"use strict";

const BodyComposition = (() => {
  const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
  const round1 = (x: number) => (x < 0 ? Math.ceil(x * 10 - 0.5) : Math.floor(x * 10 + 0.5)) / 10;
  function pythonRound1(x: number) {
    let result = Number(x.toFixed(1));
    if (Number.isInteger(x * 4) && !Number.isInteger(x * 2) && Math.round(Math.abs(result) * 10) % 2 === 1) {
      result = Math.sign(x) * (Math.round(Math.abs(result) * 10) - 1) / 10;
    }
    return result;
  }
  const regress = (k: number[], h: number, w: number, z50: number, z250: number) =>
    (k[0] * h + k[1] * w + k[2] * z50 + k[3] * z250 +
     k[4] * Math.sqrt(h) + k[5] * Math.sqrt(w) + k[6] * Math.sqrt(z50) +
     k[7] * Math.sqrt(z250) + k[8]) / 1e6;
  const WATER = [2935892, 149065, -468183, 589094, -63286091, -778045, 23941529, -29784715, 424044966];
  const BONE = [118543, 26106, -45544, 48749, -2271994, -155662, 2151182, -2248649, 12272558];
  const SOLIDS = [160696, 28769, -60093, 65412, -3163648, -169504, 2860478, -3043837, 18045896];
  const SKELETAL = [2475795, 118673, -457174, 556218, -53616294, -574893, 23989719, -28648257, 352065003];
  const VISCERAL = [-1849883, 424124, 366784, -455322, 39648934, -359012, -20035428, 24213934, -265509571];
  const fatScales: [number, number[], number[]][] = [
    [12, [12,21,30,34], [7,16,25,30]], [14, [15,24,33,37], [7,16,25,30]],
    [16, [18,27,36,40], [7,16,25,30]], [18, [20,28,37,41], [7,16,25,30]],
    [40, [21,28,35,40], [11,17,22,27]], [60, [22,29,36,41], [12,18,23,28]],
    [Infinity, [23,30,37,42], [14,20,25,30]]
  ];
  const bmiMid = {
    female: [14.95,15.15,15.4,15.85,16.35,17,17.75,18.5,19.25,19.9,20.3,20.65,21],
    male: [15,15.2,15.45,15.8,16.25,16.75,17.35,18,18.75,19.5,20.2,20.75,22]
  };
  const modes = ["xiaomi", "science", "s400", "xiaomi_home"];

  function ageOn(birthday: string, date = new Date()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) throw new Error("Enter a valid date of birth.");
    const [year, month, day] = birthday.split("-").map(Number);
    const born = new Date(year, month - 1, day);
    if (born.getFullYear() !== year || born.getMonth() !== month - 1 || born.getDate() !== day) {
      throw new Error("Enter a valid date of birth.");
    }
    return date.getFullYear() - year - (date.getMonth() + 1 < month || (date.getMonth() + 1 === month && date.getDate() < day) ? 1 : 0);
  }
  function validateProfile(profile: { sex: string; height: number; birthday: string; mode: string }, date = new Date()) {
    if (!profile || !["male", "female"].includes(profile.sex)) throw new Error("Select the sex used by the formulas.");
    if (!Number.isFinite(profile.height) || profile.height < 50 || profile.height > 220) throw new Error("Height must be between 50 and 220 cm.");
    const age = ageOn(profile.birthday, date);
    if (age < 6 || age > 100) throw new Error("Enter a date of birth for an age between 6 and 100 years.");
    if (!modes.includes(profile.mode)) throw new Error("Select a calculation mode.");
    return age;
  }
  function schofield(w: number, age: number, male: boolean) {
    const data = male
      ? [[59.512,-30.4],[22.706,504.3],[17.686,658.2],[15.057,692.2],[11.472,873.1],[11.711,587.7]]
      : [[58.317,-31.1],[20.315,485.9],[13.384,692.6],[14.818,486.6],[8.126,845.6],[9.082,658.5]];
    const i = age < 3 ? 0 : age < 10 ? 1 : age < 18 ? 2 : age < 30 ? 3 : age < 60 ? 4 : 5;
    return data[i][0] * w + data[i][1];
  }
  function malus(x: number, x1: number, x2: number, y1: number, y2: number) {
    if (x1 === x2) return 0;
    if (x2 < x1) [x1, x2, y1, y2] = [x2, x1, y2, y1];
    if (x <= x1) return y1;
    if (x >= x2) return y2;
    return Math.max(0, (y2 - y1) / (x2 - x1) * (x - x1) + y1);
  }
  type ScoreMetrics = Metrics & Required<Pick<Metrics, "bodyFat" | "muscleMass" | "water" | "visceralFat" | "boneMass" | "bmr" | "protein">>;
  function bodyScore(m: ScoreMetrics, male: boolean, age: number, h: number, dual: boolean, fatScale: number[], muscleScale: number[]) {
    const common = (x: number, min: number, max: number) => x >= max ? 0 : malus(x, min, max, 10, 5);
    let bmiPenalty = 0;
    if (h >= 90) {
      if (m.bmi < 15) bmiPenalty = malus(m.bmi, 14, 15, 30, 15);
      else if (m.bmi < 18.5 && !(m.bodyFat < fatScale[2] && age < 18)) bmiPenalty = malus(m.bmi, 15, 18.5, 15, 5);
      else if (m.bmi >= 28 && m.bodyFat >= fatScale[2]) bmiPenalty = malus(m.bmi, 28, 32, 5, 10);
    }
    const best = fatScale[2] - (male ? 3 : 2);
    const fatPenalty = m.bodyFat < fatScale[0] ? malus(m.bodyFat, 1, fatScale[0], 10, 3) :
      m.bodyFat < best ? 0 : m.bodyFat < fatScale[2] ? malus(m.bodyFat, best, fatScale[2], 3, 9) :
      malus(m.bodyFat, fatScale[2], fatScale[3], 10, 20);
    const muscle = dual ? m.skeletalMuscleMass ?? 0 : m.muscleMass;
    const low = dual ? (male ? 8.51 : 5.76) * (h / 100) ** 2 : muscleScale[0] - 5;
    const high = dual ? (male ? 10.75 : 6.75) * (h / 100) ** 2 : muscleScale[0];
    const musclePenalty = muscle > 0 ? common(muscle, low, high) : 0;
    const expectedBone = male ? (m.weight >= 75 ? 2 : m.weight >= 60 ? 1.9 : 1.6) :
      (m.weight >= 60 ? 1.8 : m.weight >= 45 ? 1.5 : 1.3);
    const coefficient = age < 30 ? (male ? 21.6 : 21.24) : age < 50 ? (male ? 20.07 : 19.53) :
      age < 100 ? (male ? 19.35 : 18.63) : null;
    const normalBmr = coefficient === null ? 20 : m.weight * coefficient;
    const bmrPenalty = m.bmr >= normalBmr ? 0 : malus(m.bmr, normalBmr - 300, normalBmr, 6, 3);
    const proteinPenalty = m.protein <= 16 ? malus(m.protein, 10, 16, 10, 5) :
      m.protein <= 17 ? malus(m.protein, 16, 17, 5, 3) : 0;
    const waterPenalty = common(m.water, (male ? 55 : 45) - 5, male ? 55 : 45);
    const visceralPenalty = m.visceralFat < 10 ? 0 : malus(m.visceralFat, 10, 15, 10, 15);
    const bonePenalty = common(m.boneMass, expectedBone - 0.3, expectedBone);
    const penalties = [
      { label: "BMI", penalty: bmiPenalty },
      { label: "Body fat", penalty: fatPenalty },
      { label: "Muscle mass", penalty: musclePenalty },
      { label: "Body water", penalty: waterPenalty },
      { label: "Visceral fat", penalty: visceralPenalty },
      { label: "Bone mass", penalty: bonePenalty },
      { label: "Basal metabolism", penalty: bmrPenalty },
      { label: "Protein", penalty: proteinPenalty }
    ]
      .filter(p => p.penalty >= 0.05)
      .sort((a, b) => b.penalty - a.penalty);
    m.bodyScorePenalties = penalties;
    return clamp(100 - bmiPenalty - fatPenalty - musclePenalty -
      waterPenalty - visceralPenalty - bonePenalty - bmrPenalty - proteinPenalty, 10, 100);
  }
  function homeValues(male: boolean, h: number, w: number, age: number, z50: number, z250: number) {
    const c = male ? [-0.3315,0.6216,0.0183,0.0085,22.554] : [-0.3332,0.7509,0.0196,0.0072,22.7193];
    const fat = clamp(100 * (c[0] * h + c[1] * w + c[2] * age + c[3] * z50 + c[4]) / w, 3, 55);
    const lbm = w - round1(round1(fat) / 100 * w);
    const solids = round1(regress(SOLIDS, h, w, z50, z250));
    let waterMass = round1(round1(regress(WATER, h, w, z50, z250)) + 3 * w / 100);
    waterMass = round1(clamp(round1(waterMass / w * 100), 20, 85) * w / 100);
    const protein = (round1(lbm) - solids - waterMass) / w * 100;
    const proteinMass = round1(clamp(round1(protein), 5, 32) * w / 100);
    waterMass = round1(lbm) - solids - proteinMass;
    let bone = regress(BONE, h, w, z50, z250);
    bone = round1(bone) < 0.3 ? 0 : clamp(bone, 0, 5);
    const muscle = clamp(lbm - round1(bone), 7, 141.5);
    const skeletal = clamp(regress(SKELETAL, h, w, z50, z250), 0.45 * round1(muscle), 0.70 * round1(muscle));
    const bmr = clamp(21.6 * round1(lbm) + 370, 400, 3500);
    const band = clamp(age, 6, 18) - 6;
    const fatMid = male ? 15 : age >= 14 ? 23 : [16,16,17,18,19,20,21,22][clamp(age, 6, 13) - 6];
    const standardWeight = round1(bmiMid[male ? "male" : "female"][band] * h * h / 10000);
    const referenceLbm = round1((100 - fatMid) * standardWeight / 100);
    const referenceBmr = Math.trunc(21.6 * referenceLbm + 370.5);
    const referenceMuscle = round1((100 - fatMid) * 0.944);
    const coefficients = age < 18 ? [-1.0136192,0.107155831,0.277336024,-0.0349702346] :
      [-1.48615435,0.129089458,0.591458258,-0.000405611446];
    const score = ((w - standardWeight) * coefficients[0] + (Math.trunc(bmr + 0.5) - referenceBmr) * coefficients[1] +
      (round1(fat) - fatMid) * coefficients[2] + (round1(muscle / w * 100) - referenceMuscle) * coefficients[3]) / 2.5;
    const shift = age < 18 ? (score < -2 ? -1 : score >= 2 ? 1 : 0) :
      score < -10 ? -10 : score >= 2 ? 2 : score >= 0 ? Math.trunc(score) + 1 : Math.trunc(score);
    return {
      bodyFat: fat, leanBodyMass: lbm, water: round1(waterMass) / w * 100,
      protein: clamp(protein, 5, 32), boneMass: bone, muscleMass: muscle,
      skeletalMuscleMass: skeletal, bmr,
      visceralFat: clamp(Math.trunc(regress(VISCERAL, h, w, z50, z250) + 0.5), 1, 59),
      metabolicAge: age < 18 ? clamp(age + shift, 6, 17) : clamp(age - shift - 4, 18, 100)
    };
  }
  function calculate(profile: { sex: Sex; height: number; birthday: string; mode: CalculationMode }, measurement: Measurement, date = new Date()) {
    const age = validateProfile(profile, date), { height: h, mode } = profile;
    const w = measurement.weight, male = profile.sex === "male", dual = mode === "s400" || mode === "xiaomi_home";
    if (!Number.isFinite(w) || w < 10 || w > 200) throw new Error("Weight must be between 10 and 200 kg.");
    const validZ = (z: number | null | undefined): z is number => typeof z === "number" && Number.isFinite(z) && z >= 50 && z <= 3000;
    const z1 = measurement.impedance, z2 = measurement.impedanceLow;
    const complete = dual ? validZ(z1) && validZ(z2) : validZ(z1) || validZ(z2);
    const z50 = validZ(z1) && validZ(z2) ? Math.max(z1, z2) : validZ(z1) ? z1 : validZ(z2) ? z2 : null;
    const z250 = dual && validZ(z1) && validZ(z2) ? Math.min(z1, z2) : null;
    const fatScale = fatScales.find(row => age < row[0])![male ? 2 : 1];
    const muscleScale = male ? h >= 170 ? [49.4,59.5] : h >= 160 ? [44,52.5] : [38.5,46.6] :
      h >= 160 ? [36.5,42.6] : h >= 150 ? [32.9,37.6] : [29.1,34.8];
    const bmi = clamp(w / (h / 100) ** 2, 10, 90);
    const bmiLabel = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal or healthy weight" :
      bmi < 27 ? "Slight overweight" : bmi < 30 ? "Overweight" : bmi < 35 ? "Moderate obesity" :
      bmi < 40 ? "Severe obesity" : "Massive obesity";
    const idealWeight = pythonRound1(male ? (h - 80) * 0.7 : (h - 70) * 0.6);
    const m: Metrics = { weight: w, age, bmi, bmiLabel, idealWeight };
    if (validZ(z1)) m.impedance = z1;
    if (validZ(z2)) m.impedanceLow = z2;
    if (typeof measurement.heartRate === "number" && Number.isFinite(measurement.heartRate) && measurement.heartRate > 0) m.heartRate = measurement.heartRate;
    if (mode !== "xiaomi_home") {
      m.bmr = clamp(dual || mode === "science" ? schofield(w, age, male) :
        male ? 877.8 + w * 14.916 - h * 0.726 - age * 8.976 :
        864.6 + w * 10.2036 - h * 0.39336 - age * 6.204, 500, 5000);
      m.visceralFat = clamp(male
        ? h < w * 1.6 + 63 ? age * 0.15 + w * 305 / (h * 0.0826 * h - h * 0.4 + 48) - 2.9
          : age * 0.15 + w * (h * -0.0015 + 0.765) - h * 0.143 - 5
        : w <= h * 0.5 - 13 ? age * 0.07 + w * (h * -0.0024 + 0.691) - h * 0.027 - 10.5
          : age * 0.07 + w * 500 / (h * 1.45 + h * 0.1158 * h - 120) - 6, 1, 50);
    }
    if (!complete || z50 === null || (dual && z250 === null)) return { metrics: m, missingImpedance: true };
    if (mode === "xiaomi_home") {
      if (z250 === null) throw new Error("Missing dual-frequency impedance.");
      Object.assign(m, homeValues(male, h, w, age, z50, z250));
    }
    else {
      let lbm = h * 9.058 / 100 * (h / 100) + w * 0.32 + 12.226 - z50 * 0.0068 - age * 0.0542;
      if (!male && (dual || mode === "science")) lbm *= 0.84;
      m.leanBodyMass = Math.min(lbm, w * 0.98);
      if (m.leanBodyMass <= 0) throw new Error("The measurement is outside the calculation's usable range.");
      if (dual || mode === "science") m.bodyFat = clamp((w - m.leanBodyMass) / w * 100, male ? 5 : 10, 75);
      else {
        const adjust = male ? 0.8 : age <= 49 ? 9.25 : 7.25;
        const coeff = male ? (w < 61 ? 0.98 : 1) : w > 60 ? 0.96 * (h > 160 ? 1.03 : 1) :
          w < 50 ? 1.02 * (h > 160 ? 1.03 : 1) : 1;
        m.bodyFat = clamp((1 - (m.leanBodyMass - adjust) * coeff / w) * 100, 5, 75);
      }
      if (dual || mode === "science") m.water = clamp((100 - m.bodyFat) * 0.73, 35, 73);
      else {
        const water = (100 - m.bodyFat) * 0.7;
        m.water = clamp(water * (water <= 50 ? 1.02 : 0.98), 35, 75);
      }
      let bone = m.leanBodyMass * 0.05158 - (male ? 0.18016894 : 0.245691014);
      bone += bone > 2.2 ? 0.1 : -0.1;
      if (bone > (male ? 5.2 : 5.1)) bone = 8;
      m.boneMass = clamp(bone, 0.5, 8);
      let muscle = w - m.bodyFat * 0.01 * w - m.boneMass;
      if (muscle >= (male ? 93.5 : 84)) muscle = 120;
      m.muscleMass = clamp(muscle, 10, 120);
      m.protein = clamp(dual || mode === "science" ? m.leanBodyMass * 0.195 / w * 100 : m.muscleMass / w * 100 - m.water, 5, 32);
      if (dual) {
        m.bmr = clamp(370 + 21.6 * m.leanBodyMass, 500, 5000);
        m.skeletalMuscleMass = Math.max(0, h * h / z50 * 0.401 + (male ? 3.825 : 0) - age * 0.071 + 5.102);
        const expected = male ? 88.362 + 13.397 * w + 4.799 * h - 5.677 * age :
          447.593 + 9.247 * w + 3.098 * h - 4.330 * age;
        m.metabolicAge = clamp(Math.trunc(age * expected / (370 + 21.6 * m.leanBodyMass)), 12, Math.min(95, age + 25));
      } else {
        const metabolic = male ? h * -0.7471 + w * 0.9161 + age * 0.4184 + z50 * 0.0517 + 54.2267 :
          h * -1.1165 + w * 1.5784 + age * 0.4615 + z50 * 0.0415 + 83.2548;
        m.metabolicAge = mode === "xiaomi" ? clamp(metabolic, 15, 80) : clamp(Math.trunc(metabolic), 12, Math.min(95, age + 25));
      }
    }
    if (m.bodyFat === undefined || m.muscleMass === undefined || m.water === undefined || m.visceralFat === undefined ||
        m.boneMass === undefined || m.bmr === undefined || m.protein === undefined) {
      throw new Error("Body composition calculation is incomplete.");
    }
    const scoreMetrics: ScoreMetrics = { ...m, bodyFat: m.bodyFat, muscleMass: m.muscleMass, water: m.water,
      visceralFat: m.visceralFat, boneMass: m.boneMass, bmr: m.bmr, protein: m.protein };
    if (dual && z250 !== null) {
      const tbw = (1 - m.bodyFat / 100) * 0.73 * w;
      m.ecw = tbw * (0.32 + 0.08 * z250 / z50);
      m.icw = Math.max(0, tbw - m.ecw);
      m.ecwTbwRatio = m.ecw / tbw * 100;
      m.bcm = m.icw / 0.73;
    }
    m.fatMass = w * m.bodyFat / 100;
    m.fatMassToIdeal = w * (fatScale[2] / 100) - m.fatMass;
    const fatFactor = m.bodyFat > fatScale[2] ? 0 : m.bodyFat < fatScale[1] ? 2 : 1;
    const muscleFactor = m.muscleMass > muscleScale[1] ? 2 : m.muscleMass < muscleScale[0] ? 0 : 1;
    m.bodyType = ["Obese", "Overweight", "Thick set", "Lack of exercise", "Balanced", "Balanced muscular", "Skinny", "Balanced skinny", "Skinny muscular"][muscleFactor + fatFactor * 3];
    m.bodyScore = bodyScore(scoreMetrics, male, age, h, dual, fatScale, muscleScale);
    m.bodyScorePenalties = scoreMetrics.bodyScorePenalties;
    return { metrics: m, missingImpedance: false };
  }
  return { calculate, validateProfile, ageOn };
})();

export default BodyComposition;
