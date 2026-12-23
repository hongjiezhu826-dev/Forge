export const P_LEVEL_CODES = ["P1", "P2", "P3", "P4", "P5", "P6", "P7"] as const;
export const QUALIFICATION_LEVEL_CODES = ["L1", "L2", "L3", "L4", "L5"] as const;

export type PLevelCode = (typeof P_LEVEL_CODES)[number];
export type QualificationLevelCode = (typeof QUALIFICATION_LEVEL_CODES)[number];

const qualificationLevelByPLevel: Record<PLevelCode, QualificationLevelCode> = {
  P1: "L1",
  P2: "L1",
  P3: "L2",
  P4: "L2",
  P5: "L3",
  P6: "L4",
  P7: "L5",
};

export function isPLevelCode(value: unknown): value is PLevelCode {
  return P_LEVEL_CODES.includes(String(value).toUpperCase() as PLevelCode);
}

export function pLevelOrder(value: string) {
  const index = P_LEVEL_CODES.indexOf(value.toUpperCase() as PLevelCode);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

export function isQualificationLevelCode(value: unknown): value is QualificationLevelCode {
  return QUALIFICATION_LEVEL_CODES.includes(String(value).toUpperCase() as QualificationLevelCode);
}

export function qualificationLevelFrom(value: unknown, fallback: QualificationLevelCode = "L2"): QualificationLevelCode {
  const code = String(value ?? "").trim().toUpperCase();
  if (isQualificationLevelCode(code)) return code;
  return isPLevelCode(code) ? qualificationLevelByPLevel[code] : fallback;
}

export function qualificationLevelOrder(value: string) {
  const index = QUALIFICATION_LEVEL_CODES.indexOf(qualificationLevelFrom(value));
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}
