import { isPLevelCode, isQualificationLevelCode } from "../../../app/qualification/parameters";
import { IDP_QUARTERS } from "../../../app/qualification/idpStrategy";
import type { ReviewItem } from "../../../app/qualification/types";
import { qualificationOutputError } from "../../validation/runtimeSchemas";
import { ASSESSMENT_STATUSES } from "./review";
import { record, text } from "./shared";
import type { GenerateAction } from "./types";

function nonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function stringArray(value: unknown) {
  return Array.isArray(value) && value.every(nonEmptyString);
}

export function hasProviderSignal(action: GenerateAction, value: Record<string, unknown>) {
  if (action === "standard") {
    const levels = Array.isArray(value.levels) ? value.levels.map(record) : [];
    return nonEmptyString(value.jobFamily) || nonEmptyString(value.position)
      || levels.some((level) => isQualificationLevelCode(level.level)
        && (nonEmptyString(level.summary) || (Array.isArray(level.requirements) && level.requirements.length > 0)));
  }
  if (action === "profile") {
    return nonEmptyString(value.department) || nonEmptyString(value.position) || nonEmptyString(value.summary)
      || isPLevelCode(value.currentJobLevel) || isQualificationLevelCode(value.currentLevel) || isQualificationLevelCode(value.targetLevel)
      || [value.experiences, value.achievements, value.certifications].some((items) => Array.isArray(items) && items.some(nonEmptyString));
  }
  if (action === "review") {
    return (Array.isArray(value.items) && value.items.some((raw) => {
      const item = record(raw);
      return nonEmptyString(item.dimension) || nonEmptyString(item.requirement) || nonEmptyString(item.evidence) || nonEmptyString(item.note);
    })) || [value.strengths, value.gaps].some((items) => Array.isArray(items) && items.some(nonEmptyString));
  }
  return Array.isArray(value.actions) && value.actions.some((raw) => {
    const item = record(raw);
    return nonEmptyString(item.gap) || nonEmptyString(item.title) || nonEmptyString(item.completionStandard);
  });
}

export function assertNormalizedProviderResult(action: GenerateAction, value: Record<string, unknown>) {
  let valid = false;
  if (action === "standard") {
    valid = nonEmptyString(value.jobFamily) && nonEmptyString(value.position) && nonEmptyString(value.version)
      && Array.isArray(value.levels) && value.levels.length > 0 && value.levels.every((raw) => {
        const level = record(raw);
        return isQualificationLevelCode(level.level) && nonEmptyString(level.summary)
          && Array.isArray(level.requirements) && level.requirements.length > 0
          && level.requirements.every((requirement) => {
            const item = record(requirement);
            return nonEmptyString(item.dimension) && nonEmptyString(item.description);
          });
      });
  } else if (action === "profile") {
    valid = nonEmptyString(value.name) && isQualificationLevelCode(value.currentLevel)
      && isQualificationLevelCode(value.targetLevel)
      && stringArray(value.experiences) && stringArray(value.achievements) && stringArray(value.certifications);
  } else if (action === "review") {
    valid = Array.isArray(value.items) && value.items.length > 0 && value.items.every((raw) => {
      const item = record(raw);
      return nonEmptyString(item.dimension) && nonEmptyString(item.requirement)
        && ASSESSMENT_STATUSES.has(text(item.systemStatus) as ReviewItem["systemStatus"])
        && ASSESSMENT_STATUSES.has(text(item.finalStatus) as ReviewItem["systemStatus"])
        && nonEmptyString(item.evidence) && nonEmptyString(item.note);
    }) && stringArray(value.strengths) && stringArray(value.gaps)
      && ["pending", "pass", "conditional", "not-pass"].includes(text(value.conclusion));
  } else {
    valid = nonEmptyString(value.startDate) && nonEmptyString(value.endDate)
      && ["next-level-gap", "current-gap-next-level", "current-level-gap"].includes(text(value.strategy))
      && Array.isArray(value.actions) && value.actions.length === 2 && value.actions.every((raw) => {
        const item = record(raw);
        return nonEmptyString(item.gap) && nonEmptyString(item.category) && nonEmptyString(item.title)
          && nonEmptyString(item.owner) && nonEmptyString(item.dueDate) && nonEmptyString(item.completionStandard)
          && Number.isFinite(Number(item.progress)) && nonEmptyString(item.evidence)
          && ["not-started", "in-progress", "overdue", "completed"].includes(text(item.status))
          && Array.isArray(item.quarters) && item.quarters.length === 4
          && item.quarters.every((quarter: unknown, index: number) => {
            const value = record(quarter);
            return value.quarter === IDP_QUARTERS[index]
              && nonEmptyString(value.milestone)
              && nonEmptyString(value.deliverable);
          });
      });
  }
  if (!valid) {
    throw qualificationOutputError();
  }
}
