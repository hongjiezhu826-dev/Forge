import { isQualificationLevelCode, qualificationLevelOrder, type QualificationLevelCode } from "./parameters";
import type { QualificationLevel } from "./types";

const DEFAULT_EXTRACTION_LEVELS: QualificationLevelCode[] = ["L1", "L2", "L3"];

export type QualificationLevelExtraction = {
  levels: QualificationLevelCode[];
  inferredLevels: QualificationLevelCode[];
};

function addQualificationLevels(source: string, detected: Set<string>, inferred: Set<string>) {
  for (const match of source.matchAll(/\bL[1-5]\b/ig)) detected.add(match[0].toUpperCase());
  // A joined pair is an intentional grade range, including the compact
  // spreadsheet notation "L2 / L4".  Do not join levels that merely occur in
  // separate source fragments, or alternatives such as "L2 或 L4".
  for (const match of source.matchAll(/\bL([1-5])\s*(?:-|—|～|~|至|到|、|，|,|\/|／)\s*L?([1-5])\b/ig)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    for (let level = Math.min(start, end); level <= Math.max(start, end); level += 1) {
      detected.add(`L${level}`);
      if (level !== start && level !== end) inferred.add(`L${level}`);
    }
  }
}

/**
 * Returns the source levels plus only the intermediate levels of an explicit
 * joined range, or the approved L1-L3 default when no level is named at all.
 */
export function qualificationLevelsFromSource(source: string): QualificationLevelCode[] {
  return qualificationLevelsFromSources([source]);
}

/** Scans all bounded source fragments so a long attachment cannot hide a later level. */
export function qualificationLevelsFromSources(sources: Iterable<string>): QualificationLevelCode[] {
  return qualificationLevelExtractionFromSources(sources).levels;
}

/** Identifies system-generated intermediate drafts separately from source-stated grades. */
export function qualificationLevelExtractionFromSources(sources: Iterable<string>): QualificationLevelExtraction {
  const detected = new Set<string>();
  const inferred = new Set<string>();
  for (const source of sources) addQualificationLevels(source, detected, inferred);
  const levels = [...detected]
    .filter(isQualificationLevelCode)
    .sort((left, right) => qualificationLevelOrder(left) - qualificationLevelOrder(right));
  return {
    levels: levels.length ? levels : [...DEFAULT_EXTRACTION_LEVELS],
    inferredLevels: levels.length ? [...inferred].filter(isQualificationLevelCode).sort((left, right) => qualificationLevelOrder(left) - qualificationLevelOrder(right)) : [],
  };
}

function normalizedQualificationDimension(value: string) {
  return value.replace(/[\s、，,\/／|]/gu, "").toLocaleLowerCase();
}

/** Treats equivalent list punctuation as the same qualification dimension. */
export function qualificationDimensionsMatch(left: string, right: string) {
  const normalizedLeft = normalizedQualificationDimension(left);
  const normalizedRight = normalizedQualificationDimension(right);
  return Boolean(normalizedLeft && normalizedRight)
    && (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft));
}

/**
 * Keeps the source-approved level set intact when an AI response incompletely
 * fills it, while allowing returned content to refine each matching level.
 */
export function mergeExtractedQualificationLevels(fallback: QualificationLevel[], extracted: QualificationLevel[]) {
  const extractedByLevel = new Map(extracted.map((level) => [level.level, level]));
  return fallback.map((baseline) => {
    const generated = extractedByLevel.get(baseline.level);
    return generated
      ? { ...baseline, ...generated, requirements: generated.requirements.length ? generated.requirements : baseline.requirements }
      : baseline;
  });
}
