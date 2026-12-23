import type { QualificationEmployee } from "../../../app/qualification/types";
import { isPLevelCode, qualificationLevelFrom } from "../../../app/qualification/parameters";
import { evidenceLines, materialList, selectedRecord, sourceText, stableId, stringList, text } from "./shared";

export function fallbackProfile(input: Record<string, unknown>): QualificationEmployee {
  const existing = selectedRecord(input, ["employee", "profile"], "employees", "employeeId");
  const corpus = sourceText({ ...input, employee: existing });
  const lines = evidenceLines(corpus);
  const experiences = stringList(existing.experiences ?? input.experiences, 20, 2_000);
  const achievements = stringList(existing.achievements ?? input.achievements, 20, 2_000);
  const certifications = stringList(existing.certifications ?? input.certifications, 20, 1_000);
  if (!experiences.length) experiences.push(...lines.filter((line) => /(?:19|20)\d{2}|至今|任职|负责|经历/.test(line)).slice(0, 8));
  if (!achievements.length) achievements.push(...lines.filter((line) => /主导|完成|提升|降低|缩短|实现|推动|建立/.test(line)).slice(0, 8));
  if (!certifications.length) certifications.push(...lines.filter((line) => /认证|证书|资质/.test(line)).slice(0, 6));
  const name = text(existing.name ?? input.name, "待确认姓名", 80);
  const materials = materialList(existing.materials ?? input.materials ?? input.attachments);
  return {
    id: text(existing.id ?? input.id, stableId("EMP", name, text(existing.position ?? input.position)), 100),
    name,
    department: text(existing.department ?? input.department, "待确认部门", 120),
    position: text(existing.position ?? input.position, "待确认岗位", 120),
    currentJobLevel: text(existing.currentJobLevel ?? input.currentJobLevel, "P3", 40),
    currentLevel: qualificationLevelFrom(existing.currentLevel ?? input.currentLevel, "L2"),
    targetLevel: qualificationLevelFrom(existing.targetLevel ?? input.targetLevel, "L2"),
    summary: text(existing.summary ?? input.summary, lines[0] ?? "请根据职业经历补充个人专业概述。", 3_000),
    experiences,
    achievements,
    certifications,
    qualificationHistory: Array.isArray(existing.qualificationHistory)
      ? existing.qualificationHistory as QualificationEmployee["qualificationHistory"]
      : [],
    materials,
    updatedAt: new Date().toISOString(),
  };
}

export function employeeFromInput(input: Record<string, unknown>) {
  const existing = selectedRecord(input, ["employee", "profile"], "employees", "employeeId");
  return fallbackProfile({ ...input, employee: existing });
}

export function normalizeProfileRecord(value: Record<string, unknown>, fallback: QualificationEmployee) {
  return {
    ...fallback,
    name: text(value.name, fallback.name, 80),
    department: text(value.department, fallback.department, 120),
    position: text(value.position, fallback.position, 120),
    currentJobLevel: isPLevelCode(value.currentJobLevel) ? String(value.currentJobLevel).toUpperCase() : fallback.currentJobLevel,
    currentLevel: qualificationLevelFrom(value.currentLevel, fallback.currentLevel as "L2"),
    targetLevel: qualificationLevelFrom(value.targetLevel, fallback.targetLevel as "L2"),
    summary: text(value.summary, fallback.summary, 3_000),
    experiences: stringList(value.experiences, 20, 2_000).length ? stringList(value.experiences, 20, 2_000) : fallback.experiences,
    achievements: stringList(value.achievements, 20, 2_000).length ? stringList(value.achievements, 20, 2_000) : fallback.achievements,
    certifications: stringList(value.certifications, 20, 1_000).length ? stringList(value.certifications, 20, 1_000) : fallback.certifications,
  } satisfies QualificationEmployee;
}
