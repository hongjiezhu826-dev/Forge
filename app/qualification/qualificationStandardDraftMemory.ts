import type { QualificationStandard, Requirement } from "./types";
import { tenantStorageKey } from "../../lib/client/tenantStorage";

export const QUALIFICATION_STANDARD_DRAFT_STORAGE_KEY = "forge:qualification-standard-draft:v1";
export const QUALIFICATION_STANDARD_NEW_DRAFT_KEY = "owner:new";
export const QUALIFICATION_STANDARD_SCOPED_NEW_DRAFT_KEY = "hrbp:new";

export type QualificationStandardDraftMemory = Readonly<{
  centerId: string;
  departmentId: string;
  position: string;
  ownerName?: string;
  minimumLevel: string;
  maximumLevel: string;
  activeLevel: string;
  extractedLevels: string[] | null;
  drafts: Record<string, Requirement[]>;
  sourceFileNames: string[];
  runKey: string;
  appliedRunKey: string;
  updatedAt: string;
}>;

type DraftMap = Record<string, QualificationStandardDraftMemory>;

function text(value: unknown, max = 4_000) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function requirement(value: unknown): Requirement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const category = item.category === "key-difference" || item.category === "key-capability" || item.category === "key-contribution"
    ? item.category
    : undefined;
  return {
    id: text(item.id, 180) || crypto.randomUUID(),
    ...(text(item.draftGroupId, 180) ? { draftGroupId: text(item.draftGroupId, 180) } : {}),
    ...(category ? { category } : {}),
    ...(text(item.groupCode, 180) ? { groupCode: text(item.groupCode, 180) } : {}),
    dimension: text(item.dimension, 240),
    ...(text(item.code, 180) ? { code: text(item.code, 180) } : {}),
    ...(text(item.name, 240) ? { name: text(item.name, 240) } : {}),
    description: text(item.description),
  };
}

function requirements(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map(requirement).filter((item): item is Requirement => Boolean(item)).slice(0, 300);
}

function draft(value: unknown): QualificationStandardDraftMemory | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const rawDrafts = item.drafts && typeof item.drafts === "object" && !Array.isArray(item.drafts)
    ? item.drafts as Record<string, unknown>
    : {};
  const drafts = Object.fromEntries(Object.entries(rawDrafts).slice(0, 20).map(([level, value]) => [text(level, 40), requirements(value)]));
  const rawLevels = Array.isArray(item.extractedLevels)
    ? [...new Set(item.extractedLevels.map((level) => text(level, 40)).filter(Boolean))].slice(0, 20)
    : null;
  return {
    centerId: text(item.centerId, 180),
    departmentId: text(item.departmentId, 180),
    position: text(item.position, 240),
    ownerName: text(item.ownerName, 160),
    minimumLevel: text(item.minimumLevel, 40),
    maximumLevel: text(item.maximumLevel, 40),
    activeLevel: text(item.activeLevel, 40),
    extractedLevels: rawLevels,
    drafts,
    sourceFileNames: Array.isArray(item.sourceFileNames)
      ? [...new Set(item.sourceFileNames.map((name) => text(name, 240)).filter(Boolean))].slice(0, 5)
      : [],
    runKey: text(item.runKey, 2_048),
    appliedRunKey: text(item.appliedRunKey, 2_048),
    updatedAt: text(item.updatedAt, 80),
  };
}

function readMap(): DraftMap {
  if (typeof window === "undefined") return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(tenantStorageKey(QUALIFICATION_STANDARD_DRAFT_STORAGE_KEY)) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
      const parsed = draft(item);
      return parsed ? [[key.slice(0, 180), parsed]] : [];
    }));
  } catch {
    return {};
  }
}

function writeMap(value: DraftMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(tenantStorageKey(QUALIFICATION_STANDARD_DRAFT_STORAGE_KEY), JSON.stringify(value));
  } catch {
    // Draft memory is best-effort and must never interrupt form editing.
  }
}

export function readQualificationStandardDraft(key: string) {
  return readMap()[key] ?? null;
}

export function writeQualificationStandardDraft(key: string, value: QualificationStandardDraftMemory) {
  writeMap({ ...readMap(), [key]: draft(value) ?? value });
}

export function updateQualificationStandardDraft(key: string, patch: Partial<QualificationStandardDraftMemory>) {
  const current = readQualificationStandardDraft(key);
  const baseline: QualificationStandardDraftMemory = {
    centerId: "",
    departmentId: "",
    position: "",
    minimumLevel: "",
    maximumLevel: "",
    activeLevel: "",
    extractedLevels: null,
    drafts: {},
    sourceFileNames: [],
    runKey: "",
    appliedRunKey: "",
    updatedAt: new Date().toISOString(),
  };
  const next: QualificationStandardDraftMemory = {
    ...baseline,
    ...(current ?? {}),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeQualificationStandardDraft(key, next);
  return next;
}

export function clearQualificationStandardDraft(key: string) {
  const map = readMap();
  delete map[key];
  writeMap(map);
}

export function standardFromAiRun(run: unknown): QualificationStandard | null {
  if (!run || typeof run !== "object" || Array.isArray(run)) return null;
  const output = (run as Record<string, unknown>).outputSnapshot;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;
  const result = (output as Record<string, unknown>).result;
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const standard = result as QualificationStandard;
  return Array.isArray(standard.levels) ? standard : null;
}
