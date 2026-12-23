import { DEEPSEEK_MODEL } from '../../ai/longContext.mjs';
import { excessiveEnglish, POTENTIAL_DIMENSIONS, type AssessmentProfile } from '../profile';
import type { PotentialTierResult } from '../potentialTier';
import {
  CEILING_DIMENSIONS,
  type CeilingDimensionId,
  type CeilingReport,
  type CeilingTierResult,
  type CrossDiagnosis,
} from '../ceiling/contracts';
import type { DeterministicTraitSummary, OrgStageId, WorkObjectId } from '../ceiling/traitsPool';
import { ORG_STAGES, WORK_OBJECTS } from '../ceiling/traitsPool';

export const COMBINED_ASSESSMENT_VERSION = 'potential-combined/v1';
export const COMBINED_ASSESSMENT_MODEL = DEEPSEEK_MODEL;

export type CombinedPathStrategy = 'current_upgrade' | 'adjacent_stretch' | 'pivot_track';

export const COMBINED_STRATEGY_LABELS: Record<CombinedPathStrategy, string> = {
  current_upgrade: '低门槛深耕方向',
  adjacent_stretch: '跨职能拓展方向',
  pivot_track: '远期换道方向',
};

export type CombinedIntegratedDirection = {
  name: string;
  strategy: CombinedPathStrategy;
  workObject: WorkObjectId;
  bestStage: OrgStageId;
  roles: string[];
  synthesisRationale: string;
  pitfallWarning: string;
  plan30Days: string;
  plan90Days: string;
  stopSignal: string;
};

export type CombinedProfile = {
  analysisVersion: 1;
  executiveSummary: string;
  gapAnalysis: {
    activatedStrengths: string;
    suppressedPotentials: string;
    roleDividendOrStretch: string;
    realCapabilityGaps: string;
  };
  environmentFit: {
    idealStageAndObject: string;
    highLeverageConditions: string[];
    burnoutTriggers: string[];
    managementAdvice: string;
  };
  integratedDirections: CombinedIntegratedDirection[];
  nextStep: string;
};

/** 确定性双测快照：保留两套原始维度分数和分档，AI 不得篡改 */
export type CombinedSourceSnapshot = {
  fulfillmentAssessmentId: string;
  fulfillmentCompletedAt: string;
  fulfillmentTier: PotentialTierResult;
  fulfillmentDimensions: Array<{ id: string; label: string; score: number | null }>;
  ceilingAssessmentId: string;
  ceilingCompletedAt: string;
  ceilingTier: CeilingTierResult;
  ceilingDimensions: Array<{ id: CeilingDimensionId; label: string; score: number | null }>;
  traitSummary: DeterministicTraitSummary;
  crossDiagnosis: CrossDiagnosis;
};

export type CombinedAssessmentReport = {
  version: typeof COMBINED_ASSESSMENT_VERSION;
  snapshot: CombinedSourceSnapshot;
  profile: CombinedProfile;
  narrative: string;
  generatedAt: string;
  model: string;
};

export type CombinedAssessmentSummary = {
  id: string;
  version: number;
  status: 'analyzing' | 'completed' | 'failed';
  fulfillmentAssessmentId: string;
  ceilingAssessmentId: string;
  quadrantTitle?: string;
  isMisfitAlert?: boolean;
  ceilingAverage?: number | null;
  fulfillmentAverage?: number | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string;
};

export type CombinedAssessmentRecord = {
  id: string;
  version: number;
  status: 'analyzing' | 'completed' | 'failed';
  fulfillmentAssessmentId: string;
  ceilingAssessmentId: string;
  report: CombinedAssessmentReport | null;
  model: string;
  error: string;
  startedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type CombinedEligibility = {
  eligible: boolean;
  latestFulfillmentId: string | null;
  latestFulfillmentAt: string | null;
  latestCeilingId: string | null;
  latestCeilingAt: string | null;
  crossDiagnosis: CrossDiagnosis | null;
  /** 最新已完成的两份独立报告是否已经对应一份最新综合报告 */
  latestCombinedMatchesCurrentPair: boolean;
};

export type CombinedOwnerSummary = {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  status: 'analyzing' | 'completed' | 'failed';
  fulfillmentAssessmentId: string;
  ceilingAssessmentId: string;
  quadrantTitle: string;
  isMisfitAlert: boolean;
  ceilingAverage: number | null;
  fulfillmentAverage: number | null;
  completedAt: string;
};

export type CombinedOwnerExport = CombinedOwnerSummary & {
  report: CombinedAssessmentReport;
};

const VALID_WORK_OBJECTS = new Set<string>(WORK_OBJECTS.map(w => w.id));
const VALID_ORG_STAGES = new Set<string>(ORG_STAGES.map(s => s.id));
const VALID_STRATEGIES = new Set<string>(['current_upgrade', 'adjacent_stretch', 'pivot_track']);

function requireChineseText(val: unknown, min: number, max: number, field: string): string {
  if (typeof val !== 'string' || val.trim().length < min || val.length > max || excessiveEnglish(val)) {
    throw new Error(`${field} 须为 ${min}—${max} 字的中文为主具体内容。`);
  }
  return val.trim();
}

export function buildCombinedSourceSnapshot(options: {
  fulfillmentId: string;
  fulfillmentCompletedAt: string;
  fulfillmentProfile: AssessmentProfile;
  fulfillmentTier: PotentialTierResult;
  ceilingId: string;
  ceilingCompletedAt: string;
  ceilingReport: CeilingReport;
  crossDiagnosis: CrossDiagnosis;
}): CombinedSourceSnapshot {
  return {
    fulfillmentAssessmentId: options.fulfillmentId,
    fulfillmentCompletedAt: options.fulfillmentCompletedAt,
    fulfillmentTier: options.fulfillmentTier,
    fulfillmentDimensions: POTENTIAL_DIMENSIONS.map(def => ({
      id: def.id,
      label: def.label,
      score: options.fulfillmentProfile.dimensions.find(d => d.id === def.id)?.score ?? null,
    })),
    ceilingAssessmentId: options.ceilingId,
    ceilingCompletedAt: options.ceilingCompletedAt,
    ceilingTier: options.ceilingReport.tier,
    ceilingDimensions: CEILING_DIMENSIONS.map(def => ({
      id: def.id,
      label: def.label,
      score: options.ceilingReport.profile.dimensions.find(d => d.id === def.id)?.score ?? null,
    })),
    traitSummary: options.ceilingReport.profile.traitSummary,
    crossDiagnosis: options.crossDiagnosis,
  };
}

export type CombinedProfileCore = Omit<CombinedProfile, 'integratedDirections' | 'nextStep'>;
export type CombinedBlindDirectionsOutput = Pick<CombinedProfile, 'integratedDirections' | 'nextStep'>;

export function validateCombinedProfileCore(raw: unknown): CombinedProfileCore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('双测综合画像格式无效。');
  }
  const v = raw as Record<string, unknown>;
  const executiveSummary = requireChineseText(v.executiveSummary, 60, 1200, 'executiveSummary');

  const gap = (v.gapAnalysis && typeof v.gapAnalysis === 'object' && !Array.isArray(v.gapAnalysis))
    ? (v.gapAnalysis as Record<string, unknown>)
    : null;
  if (!gap) throw new Error('缺少 gapAnalysis 交叉归因对象。');
  const gapAnalysis = {
    activatedStrengths: requireChineseText(gap.activatedStrengths, 25, 800, 'gapAnalysis.activatedStrengths'),
    suppressedPotentials: requireChineseText(gap.suppressedPotentials, 25, 800, 'gapAnalysis.suppressedPotentials'),
    roleDividendOrStretch: requireChineseText(gap.roleDividendOrStretch, 25, 800, 'gapAnalysis.roleDividendOrStretch'),
    realCapabilityGaps: requireChineseText(gap.realCapabilityGaps, 25, 800, 'gapAnalysis.realCapabilityGaps'),
  };

  const env = (v.environmentFit && typeof v.environmentFit === 'object' && !Array.isArray(v.environmentFit))
    ? (v.environmentFit as Record<string, unknown>)
    : null;
  if (!env) throw new Error('缺少 environmentFit 生态适配对象。');
  const requireStringList = (val: unknown, field: string, minItems: number, maxItems: number): string[] => {
    if (!Array.isArray(val) || val.length < minItems || val.length > maxItems) {
      throw new Error(`${field} 须包含 ${minItems}—${maxItems} 条具体中文说明。`);
    }
    return val.map((item, idx) => requireChineseText(item, 10, 260, `${field}[${idx}]`));
  };
  const environmentFit = {
    idealStageAndObject: requireChineseText(env.idealStageAndObject, 25, 600, 'environmentFit.idealStageAndObject'),
    highLeverageConditions: requireStringList(env.highLeverageConditions, 'environmentFit.highLeverageConditions', 2, 4),
    burnoutTriggers: requireStringList(env.burnoutTriggers, 'environmentFit.burnoutTriggers', 2, 4),
    managementAdvice: requireChineseText(env.managementAdvice, 25, 600, 'environmentFit.managementAdvice'),
  };

  return {
    analysisVersion: 1,
    executiveSummary,
    gapAnalysis,
    environmentFit,
  };
}

export function validateCombinedBlindDirections(raw: unknown): CombinedBlindDirectionsOutput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('双测跨领域方向推演格式无效。');
  }
  const v = raw as Record<string, unknown>;
  const nextStep = requireChineseText(v.nextStep, 30, 900, 'nextStep');

  if (!Array.isArray(v.integratedDirections) || v.integratedDirections.length < 2 || v.integratedDirections.length > 3) {
    throw new Error('integratedDirections 须给出 2—3 条差异化的综合发展路径。');
  }
  const integratedDirections: CombinedIntegratedDirection[] = v.integratedDirections.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`integratedDirections[${idx}] 格式无效。`);
    }
    const w = item as Record<string, unknown>;
    if (typeof w.strategy !== 'string' || !VALID_STRATEGIES.has(w.strategy)) {
      throw new Error(`integratedDirections[${idx}].strategy 须为合法路径类型。`);
    }
    if (typeof w.workObject !== 'string' || !VALID_WORK_OBJECTS.has(w.workObject)) {
      throw new Error(`integratedDirections[${idx}].workObject 须为合法工作对象编号。`);
    }
    if (typeof w.bestStage !== 'string' || !VALID_ORG_STAGES.has(w.bestStage)) {
      throw new Error(`integratedDirections[${idx}].bestStage 须为合法组织阶段编号。`);
    }
    const rolesRaw = Array.isArray(w.roles) ? w.roles : [];
    if (rolesRaw.length < 1 || rolesRaw.length > 4) {
      throw new Error(`integratedDirections[${idx}].roles 须为 1—4 项真实标准岗名。`);
    }
    const roles = rolesRaw.map((r, rIdx) => {
      if (typeof r !== 'string' || r.trim().length < 2 || r.trim().length > 40 || !/\p{Script=Han}/u.test(r)) {
        throw new Error(`integratedDirections[${idx}].roles[${rIdx}] 须为含中文的真实标准岗位名。`);
      }
      return r.trim();
    });
    return {
      name: requireChineseText(w.name, 4, 34, `integratedDirections[${idx}].name`),
      strategy: w.strategy as CombinedPathStrategy,
      workObject: w.workObject as WorkObjectId,
      bestStage: w.bestStage as OrgStageId,
      roles,
      synthesisRationale: requireChineseText(w.synthesisRationale, 45, 700, `integratedDirections[${idx}].synthesisRationale`),
      pitfallWarning: requireChineseText(w.pitfallWarning, 15, 400, `integratedDirections[${idx}].pitfallWarning`),
      plan30Days: requireChineseText(w.plan30Days, 20, 400, `integratedDirections[${idx}].plan30Days`),
      plan90Days: requireChineseText(w.plan90Days, 20, 400, `integratedDirections[${idx}].plan90Days`),
      stopSignal: requireChineseText(w.stopSignal, 15, 300, `integratedDirections[${idx}].stopSignal`),
    };
  });

  const uniqueStrategies = new Set(integratedDirections.map(d => d.strategy));
  if (integratedDirections.length >= 2 && uniqueStrategies.size < 2) {
    throw new Error('integratedDirections 须涵盖至少 2 种不同策略层级（如低门槛深耕、跨职能拓展或远期换道）。');
  }
  const uniqueObjects = new Set(integratedDirections.map(d => d.workObject));
  if (integratedDirections.length >= 2 && uniqueObjects.size < 2) {
    throw new Error('integratedDirections 须覆盖至少 2 类不同的核心工作对象，不可全部挤在同一职族。');
  }

  return { integratedDirections, nextStep };
}

export function validateCombinedProfile(raw: unknown): CombinedProfile {
  const core = validateCombinedProfileCore(raw);
  const blind = validateCombinedBlindDirections(raw);
  return {
    ...core,
    integratedDirections: blind.integratedDirections,
    nextStep: blind.nextStep,
  };
}

export function validateCombinedNarrative(text: unknown): string {
  if (typeof text !== 'string') throw new Error('综合报告正文必须是文本。');
  const trimmed = text.trim();
  const nonWs = trimmed.replace(/\s+/g, '').length;
  if (nonWs < 1000 || nonWs > 12000) {
    throw new Error(`双测综合报告正文长度须在 1000—12000 字之间（当前约 ${nonWs} 字）。`);
  }
  if (excessiveEnglish(trimmed)) {
    throw new Error('综合报告正文请使用自然中文表达，避免过多英文或内部编号。');
  }
  return trimmed;
}
