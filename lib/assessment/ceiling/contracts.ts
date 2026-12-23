import { DEEPSEEK_MODEL } from '../../ai/longContext.mjs';
import { excessiveEnglish } from '../profile';
import type { PotentialTierResult } from '../potentialTier';
import {
  CEILING_OPEN_QUESTIONS,
  composeOpenSubAnswers,
  type CeilingOpenQuestionSpec,
} from './openQuestions';
import { CEILING_SCENARIO_MAP, drawCeilingScenarioIds, resolveCeilingScenarios } from './scenarios';
import {
  CEILING_TRAIT_MAP,
  computeDeterministicTraitSummary,
  drawCeilingTraitIds,
  ORG_STAGES,
  WORK_OBJECTS,
  type DeterministicTraitSummary,
  type OrgStageId,
  type WorkObjectId,
} from './traitsPool';

export const CEILING_ASSESSMENT_VERSION = 'potential-ceiling/v1';
export const CEILING_TIER_RULE_VERSION = 'ceiling-tier-v2';
export const CEILING_ASSESSMENT_MODEL = DEEPSEEK_MODEL;

export const CEILING_DIMENSIONS = [
  {
    id: 'conceptual',
    label: '复杂问题拆解',
    focus: '面对陌生复杂问题时，能否分清主次、抓住关键原因，想出简单可行又好复用的办法。',
  },
  {
    id: 'transfer',
    label: '应变重构与迁移',
    focus: '当原本的假设被推翻或条件突变时，能否快速调整思路，分清哪些做法该留、哪些必须换。',
  },
  {
    id: 'calibration',
    label: '反例复盘与校准',
    focus: '发现自己判断出错或遇到相反事实时，能否坦诚面对、找出当时漏看的地方，并把教训变成新习惯。',
  },
  {
    id: 'driveSlope',
    label: '自我驱动与长期投入',
    focus: '没人催、没考核时，是否仍愿意长期投入并做出实在成果，同时清楚什么事让自己有劲、什么事会消耗自己。',
  },
] as const;

export type CeilingDimensionId = typeof CEILING_DIMENSIONS[number]['id'];

export type CeilingScenarioState = {
  scenarioId: string;
  step1Answer: string;
  /** 提交 Step 1 后锁定时间戳；锁定后不可再修改 step1Answer */
  step1LockedAt?: string;
  /** 动态生成或标准兜底的 Step 2 反转追问 */
  step2Prompt?: string;
  step2Source?: 'ai' | 'fallback';
  step2Answer: string;
};

export type CeilingOpenAnswerState = {
  answer: string;
  /** 拆分式开放题（如 c3_resource_energy）的子框原稿；存在时同步合成 answer，同时 100% 兼容历史单框答卷 */
  subAnswers?: Record<string, string>;
  followUpPrompt?: string;
  followUpSource?: 'ai' | 'fallback';
  followUpAnswer?: string;
  /** 是否已完成条件自动追问核验（已核验且无追问表示主答关键要素齐备） */
  followUpChecked?: boolean;
};

/** 仅用于 Owner 侧作答过程客观参考，不参与 AI 评分且不对受测者展示 */
export type CeilingFieldTelemetry = {
  activeSeconds: number;
  pastedChars: number;
  pasteCount: number;
  firstInputAt?: string;
};

export type CeilingTelemetryMap = Record<string, CeilingFieldTelemetry>;

export type CeilingTelemetryFlag = {
  key: string;
  label: string;
  chars: number;
  activeSeconds: number;
  pastedChars: number;
  pasteCount: number;
  pasteRatio: number;
  reason: string;
};

export type CeilingTelemetrySummary = {
  hasData: boolean;
  level: 'none' | 'normal' | 'attention' | 'high_attention';
  label: string;
  note: string;
  totalChars: number;
  totalActiveSeconds: number;
  totalPastedChars: number;
  totalPasteCount: number;
  pasteRatio: number;
  charsPerMinute: number | null;
  flaggedFields: CeilingTelemetryFlag[];
};

export type CeilingAnswers = {
  instrumentVersion: typeof CEILING_ASSESSMENT_VERSION;
  /** 3 套跨类型微场景编号（system / stakeholder / ruleShift 各 1 套） */
  scenarioIds: [string, string, string];
  scenarios: Record<string, CeilingScenarioState>;
  /** 从 60 题池分层抽取的 30 道特质/能量权衡题 */
  traitIds: string[];
  traitChoices: Record<string, string>;
  /** 3 道“未被定价信号”开放题 */
  openAnswers: Record<CeilingOpenQuestionSpec['id'], CeilingOpenAnswerState>;
  /** 可选输入过程遥测（仅 Owner 侧查看参考，不送入评分模型） */
  telemetry?: CeilingTelemetryMap;
};

export type CeilingAuditItem = {
  sourceId: string;
  strengths: string;
  defects: string;
  hasHardFlaw: boolean;
};

export type CeilingAuditDimension = {
  id: CeilingDimensionId;
  score: number | null;
  substantive: boolean;
  capApplied: string;
  auditRationale: string;
  evidenceFacts: Array<{ sourceId: string; fact: string }>;
};

export type CeilingAuditResult = {
  itemAudits: CeilingAuditItem[];
  dimensions: CeilingAuditDimension[];
};

export type CeilingDimensionScore = {
  id: CeilingDimensionId;
  score: number | null;
  substantive: boolean;
  judgment: string;
  evidence: Array<{ sourceId: string; observation: string }>;
};

export type TraitValueCostItem = {
  trait: string;
  value: string;
  cost: string;
  bestEnvironment: string;
};

export type CeilingWorkDirection = {
  name: string;
  workObject: WorkObjectId;
  bestStage: OrgStageId;
  roles: string[];
  fit: string;
  pitfallRoles: string;
  experiment: string;
  successSignal: string;
  stopSignal: string;
};

export type CeilingProfile = {
  analysisVersion: 1;
  summary: string;
  dimensions: CeilingDimensionScore[];
  /** 确定性计算的模块 B 向量摘要，随报告快照保存 */
  traitSummary: DeterministicTraitSummary;
  traitMatrix: TraitValueCostItem[];
  energyFormula: {
    energizers: string;
    learnedTraps: string;
    managerFit: string;
  };
  workDirections: CeilingWorkDirection[];
  nextStep: string;
};

export type CeilingTierLevel = 'high' | 'upper_mid' | 'steady' | 'foundation' | 'insufficient';

export type CeilingTierResult = {
  tier: CeilingTierLevel;
  label: '高潜能上限' | '中高潜能上限' | '稳健潜能上限' | '基础潜能上限' | '信息不足';
  ruleVersion: string;
  averageScore: number | null;
  substantiveCount: number;
  assertion: string;
};

export type CeilingReport = {
  profile: CeilingProfile;
  tier: CeilingTierResult;
  narrative: string;
  generatedAt: string;
  model: string;
};

export type CeilingSummary = {
  id: string;
  version: number;
  status: 'draft' | 'analyzing' | 'completed' | 'failed';
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  tierLabel?: CeilingTierResult['label'];
  averageScore?: number | null;
};

export type CeilingRecord = {
  id: string;
  version: number;
  status: 'draft' | 'analyzing' | 'completed' | 'failed';
  instrumentVersion: string;
  answers: CeilingAnswers;
  report: CeilingReport | null;
  model: string;
  error: string;
  startedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type CeilingOwnerSummary = {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  completedAt: string;
  tierLabel: CeilingTierResult['label'];
  averageScore: number | null;
};

export type CeilingOwnerExport = CeilingOwnerSummary & {
  answers: CeilingAnswers;
  report: CeilingReport;
};

export type CrossDiagnosisQuadrant =
  | 'core_expansion'
  | 'partially_activated'
  | 'role_suppressed_alert'
  | 'fully_realized'
  | 'steady_backbone'
  | 'friction_or_gap'
  | 'effort_dividend'
  | 'stable_delivery'
  | 'foundation_build'
  | 'insufficient';

export type CrossDiagnosis = {
  quadrant: CrossDiagnosisQuadrant;
  title: string;
  badgeTone: 'star' | 'alert' | 'growth' | 'steady' | 'neutral';
  ceilingLabel: CeilingTierResult['label'];
  ceilingAverage: number | null;
  fulfillmentLabel: PotentialTierResult['label'];
  fulfillmentAverage: number | null;
  diagnosis: string;
  actionAdvice: string;
  isMisfitAlert: boolean;
};

export function createEmptyCeilingAnswers(random: () => number = Math.random): CeilingAnswers {
  const scenarioIds = drawCeilingScenarioIds(random);
  const scenarios: Record<string, CeilingScenarioState> = {};
  for (const id of scenarioIds) {
    scenarios[id] = { scenarioId: id, step1Answer: '', step2Answer: '' };
  }
  const traitIds = drawCeilingTraitIds(random);
  return {
    instrumentVersion: CEILING_ASSESSMENT_VERSION,
    scenarioIds,
    scenarios,
    traitIds,
    traitChoices: {},
    openAnswers: {
      c1_obsession: { answer: '' },
      c2_falsified: { answer: '' },
      c3_resource_energy: { answer: '' },
    },
  };
}

const cleanText = (value: unknown, max = 4000): string => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error('作答内容必须是文本。');
  if (value.length > max) throw new Error(`单题作答请控制在 ${max} 字以内。`);
  return value.trim();
};

function sanitizeTelemetry(raw: unknown): CeilingTelemetryMap | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: CeilingTelemetryMap = {};
  let count = 0;
  for (const [k, v] of Object.entries(src)) {
    if (count >= 30) break;
    if (!/^(?:scenario:[a-z0-9-]+:step[12]|open:[a-z0-9_]+(?::[a-zA-Z0-9_]+)?)$/.test(k)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const obj = v as Record<string, unknown>;
    const clampInt = (n: unknown, max: number) => {
      const num = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 0;
      return Math.max(0, Math.min(max, num));
    };
    const activeSeconds = clampInt(obj.activeSeconds, 86400);
    const pastedChars = clampInt(obj.pastedChars, 50000);
    const pasteCount = clampInt(obj.pasteCount, 500);
    const firstInputAt =
      typeof obj.firstInputAt === 'string' && obj.firstInputAt.length <= 40 ? obj.firstInputAt : undefined;
    if (activeSeconds === 0 && pastedChars === 0 && pasteCount === 0 && !firstInputAt) continue;
    out[k] = {
      activeSeconds,
      pastedChars,
      pasteCount,
      ...(firstInputAt ? { firstInputAt } : {}),
    };
    count += 1;
  }
  return count > 0 ? out : undefined;
}

export function parseCeilingAnswers(raw: unknown, complete = false): CeilingAnswers {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('测评作答格式无效。');
  const v = raw as Record<string, unknown>;
  if (v.instrumentVersion !== CEILING_ASSESSMENT_VERSION) {
    throw new Error('不支持的潜能上限测评题本版本。');
  }

  if (!Array.isArray(v.scenarioIds) || v.scenarioIds.length !== 3) {
    throw new Error('微场景抽题记录不完整。');
  }
  const scenarioIds = v.scenarioIds.map(id => {
    if (typeof id !== 'string' || !CEILING_SCENARIO_MAP.has(id)) throw new Error('包含无效微场景编号。');
    return id;
  }) as [string, string, string];
  const cats = new Set(resolveCeilingScenarios(scenarioIds).map(s => s.category));
  if (cats.size !== 3) throw new Error('微场景须覆盖系统拆解、多方博弈与规则突变三类。');

  const rawScenarios = (v.scenarios && typeof v.scenarios === 'object' && !Array.isArray(v.scenarios))
    ? v.scenarios as Record<string, unknown>
    : {};
  const scenarios: Record<string, CeilingScenarioState> = {};
  for (const id of scenarioIds) {
    const entry = rawScenarios[id];
    const obj = (entry && typeof entry === 'object' && !Array.isArray(entry))
      ? entry as Record<string, unknown>
      : {};
    const step1Answer = cleanText(obj.step1Answer, 3000);
    const step2Answer = cleanText(obj.step2Answer, 3000);
    const step1LockedAt = typeof obj.step1LockedAt === 'string' && obj.step1LockedAt ? obj.step1LockedAt : undefined;
    const step2Prompt = typeof obj.step2Prompt === 'string' && obj.step2Prompt ? cleanText(obj.step2Prompt, 2000) : undefined;
    const step2Source = obj.step2Source === 'ai' || obj.step2Source === 'fallback' ? obj.step2Source : undefined;
    scenarios[id] = {
      scenarioId: id,
      step1Answer,
      ...(step1LockedAt ? { step1LockedAt } : {}),
      ...(step2Prompt ? { step2Prompt } : {}),
      ...(step2Source ? { step2Source } : {}),
      step2Answer,
    };
    if (complete) {
      if (step1Answer.length < 30) throw new Error(`请先完成微场景「${CEILING_SCENARIO_MAP.get(id)!.title}」的第一步推演（至少 30 字）。`);
      if (!step1LockedAt) throw new Error(`请先锁定微场景「${CEILING_SCENARIO_MAP.get(id)!.title}」初判并触发反转题。`);
      if (step2Answer.length < 30) throw new Error(`请完成微场景「${CEILING_SCENARIO_MAP.get(id)!.title}」的第二步反转应对（至少 30 字）。`);
    }
  }

  if (!Array.isArray(v.traitIds) || v.traitIds.length !== 30) {
    throw new Error('特质权衡抽题记录不完整。');
  }
  const traitIds: string[] = [];
  const seenTraits = new Set<string>();
  for (const id of v.traitIds) {
    if (typeof id !== 'string' || !CEILING_TRAIT_MAP.has(id) || seenTraits.has(id)) {
      throw new Error('包含无效或重复的特质权衡题编号。');
    }
    seenTraits.add(id);
    traitIds.push(id);
  }

  const rawChoices = (v.traitChoices && typeof v.traitChoices === 'object' && !Array.isArray(v.traitChoices))
    ? v.traitChoices as Record<string, unknown>
    : {};
  const traitChoices: Record<string, string> = {};
  for (const id of traitIds) {
    const chosen = rawChoices[id];
    if (chosen === undefined || chosen === null || chosen === '') {
      if (complete) throw new Error('请完成全部 30 道特质与能量权衡题后再提交。');
      continue;
    }
    const q = CEILING_TRAIT_MAP.get(id)!;
    if (typeof chosen !== 'string' || !q.options.some(o => o.value === chosen)) {
      throw new Error(`特质权衡题 ${id} 选项无效。`);
    }
    traitChoices[id] = chosen;
  }

  const rawOpen = (v.openAnswers && typeof v.openAnswers === 'object' && !Array.isArray(v.openAnswers))
    ? v.openAnswers as Record<string, unknown>
    : {};
  const openAnswers = {} as Record<CeilingOpenQuestionSpec['id'], CeilingOpenAnswerState>;
  for (const spec of CEILING_OPEN_QUESTIONS) {
    const entry = rawOpen[spec.id];
    const obj = (entry && typeof entry === 'object' && !Array.isArray(entry))
      ? entry as Record<string, unknown>
      : {};
    let subAnswers: Record<string, string> | undefined;
    if (spec.parts && obj.subAnswers && typeof obj.subAnswers === 'object' && !Array.isArray(obj.subAnswers)) {
      const rawSub = obj.subAnswers as Record<string, unknown>;
      const parsedSub: Record<string, string> = {};
      let hasAnyKey = false;
      for (const part of spec.parts) {
        if (rawSub[part.key] !== undefined && rawSub[part.key] !== null) {
          hasAnyKey = true;
          parsedSub[part.key] = cleanText(rawSub[part.key], part.maxLength);
        } else {
          parsedSub[part.key] = '';
        }
      }
      if (hasAnyKey) subAnswers = parsedSub;
    }
    const composed = subAnswers ? composeOpenSubAnswers(spec, subAnswers) : '';
    const answer = composed || cleanText(obj.answer, 4000);
    const followUpPrompt = typeof obj.followUpPrompt === 'string' && obj.followUpPrompt ? cleanText(obj.followUpPrompt, 1000) : undefined;
    const followUpSource = obj.followUpSource === 'ai' || obj.followUpSource === 'fallback' ? obj.followUpSource : undefined;
    const followUpAnswer = cleanText(obj.followUpAnswer, 2500);
    const followUpChecked = obj.followUpChecked === true || Boolean(followUpPrompt);
    openAnswers[spec.id] = {
      answer,
      ...(subAnswers ? { subAnswers } : {}),
      ...(followUpPrompt ? { followUpPrompt } : {}),
      ...(followUpSource ? { followUpSource } : {}),
      ...(followUpAnswer ? { followUpAnswer } : {}),
      ...(followUpChecked ? { followUpChecked: true } : {}),
    };
    if (complete) {
      if (spec.parts && subAnswers) {
        for (const part of spec.parts) {
          if ((subAnswers[part.key] ?? '').length < part.minLength) {
            throw new Error(`请完成开放题「${spec.title}」的「${part.label}」（至少 ${part.minLength} 字）。`);
          }
        }
      } else if (answer.length < 30) {
        throw new Error(`请完成开放题「${spec.title}」（至少 30 字）。`);
      }
    }
  }

  const telemetry = sanitizeTelemetry(v.telemetry);

  return {
    instrumentVersion: CEILING_ASSESSMENT_VERSION,
    scenarioIds,
    scenarios,
    traitIds,
    traitChoices,
    openAnswers,
    ...(telemetry ? { telemetry } : {}),
  };
}

/** 保护服务端锁定状态：客户端普通 save 不能篡改已锁定的 Step 1 或伪造反转题/追问 */
export function mergeClientCeilingAnswers(existing: CeilingAnswers, incoming: CeilingAnswers): CeilingAnswers {
  if (JSON.stringify(existing.scenarioIds) !== JSON.stringify(incoming.scenarioIds) ||
      JSON.stringify(existing.traitIds) !== JSON.stringify(incoming.traitIds)) {
    throw new Error('题本抽题序列不可修改。');
  }
  const scenarios: Record<string, CeilingScenarioState> = {};
  for (const id of existing.scenarioIds) {
    const prev = existing.scenarios[id];
    const next = incoming.scenarios[id];
    if (prev?.step1LockedAt) {
      // Step 1 已锁定，只允许编辑 step2Answer
      scenarios[id] = {
        ...prev,
        step2Answer: next.step2Answer,
      };
    } else {
      scenarios[id] = {
        scenarioId: id,
        step1Answer: next.step1Answer,
        step2Answer: '',
      };
    }
  }
  const openAnswers = {} as Record<CeilingOpenQuestionSpec['id'], CeilingOpenAnswerState>;
  for (const spec of CEILING_OPEN_QUESTIONS) {
    const prev = existing.openAnswers[spec.id];
    const next = incoming.openAnswers[spec.id];
    const answerUnchanged = (prev?.answer ?? '') === next.answer;
    const keepChecked = Boolean(prev?.followUpPrompt) || (Boolean(prev?.followUpChecked) && answerUnchanged);
    openAnswers[spec.id] = {
      answer: next.answer,
      ...(next.subAnswers ? { subAnswers: next.subAnswers } : {}),
      ...(prev?.followUpPrompt ? { followUpPrompt: prev.followUpPrompt } : {}),
      ...(prev?.followUpPrompt && prev?.followUpSource ? { followUpSource: prev.followUpSource } : {}),
      ...(prev?.followUpPrompt && next.followUpAnswer ? { followUpAnswer: next.followUpAnswer } : {}),
      ...(keepChecked ? { followUpChecked: true } : {}),
    };
  }
  // 遥测指标单调累加保护，防止覆盖清零
  let mergedTelemetry: CeilingTelemetryMap | undefined;
  if (existing.telemetry || incoming.telemetry) {
    const keys = new Set([...Object.keys(existing.telemetry ?? {}), ...Object.keys(incoming.telemetry ?? {})]);
    const nextMap: CeilingTelemetryMap = {};
    for (const key of keys) {
      const prev = existing.telemetry?.[key];
      const next = incoming.telemetry?.[key];
      if (!prev && next) {
        nextMap[key] = next;
      } else if (prev && !next) {
        nextMap[key] = prev;
      } else if (prev && next) {
        nextMap[key] = {
          activeSeconds: Math.max(prev.activeSeconds, next.activeSeconds),
          pastedChars: Math.max(prev.pastedChars, next.pastedChars),
          pasteCount: Math.max(prev.pasteCount, next.pasteCount),
          ...(prev.firstInputAt ?? next.firstInputAt ? { firstInputAt: prev.firstInputAt ?? next.firstInputAt } : {}),
        };
      }
    }
    if (Object.keys(nextMap).length > 0) mergedTelemetry = nextMap;
  }
  return {
    instrumentVersion: existing.instrumentVersion,
    scenarioIds: existing.scenarioIds,
    scenarios,
    traitIds: existing.traitIds,
    traitChoices: incoming.traitChoices,
    openAnswers,
    ...(mergedTelemetry ? { telemetry: mergedTelemetry } : {}),
  };
}

/** 汇总作答输入过程遥测（纯客观事实指标，仅在 Owner 后台展示供访谈核验参考） */
export function summarizeCeilingTelemetry(answers: CeilingAnswers): CeilingTelemetrySummary {
  const telemetry = answers.telemetry;
  if (!telemetry || Object.keys(telemetry).length === 0) {
    return {
      hasData: false,
      level: 'none',
      label: '历史答卷（未采集过程参考）',
      note: '该答卷提交于过程参考上线之前，暂无编辑时长与粘贴分布数据。',
      totalChars: 0,
      totalActiveSeconds: 0,
      totalPastedChars: 0,
      totalPasteCount: 0,
      pasteRatio: 0,
      charsPerMinute: null,
      flaggedFields: [],
    };
  }

  const fieldDefs: Array<{ key: string; label: string; chars: number }> = [];
  for (const sid of answers.scenarioIds) {
    const spec = CEILING_SCENARIO_MAP.get(sid);
    const title = spec?.title ?? sid;
    const st = answers.scenarios[sid];
    fieldDefs.push({ key: `scenario:${sid}:step1`, label: `场景「${title}」第一步`, chars: (st?.step1Answer ?? '').trim().length });
    fieldDefs.push({ key: `scenario:${sid}:step2`, label: `场景「${title}」第二步`, chars: (st?.step2Answer ?? '').trim().length });
  }
  for (const q of CEILING_OPEN_QUESTIONS) {
    const st = answers.openAnswers[q.id];
    if (q.parts && st?.subAnswers) {
      for (const part of q.parts) {
        fieldDefs.push({
          key: `open:${q.id}:${part.key}`,
          label: `开放题「${q.title} · ${part.label}」`,
          chars: (st.subAnswers[part.key] ?? '').trim().length,
        });
      }
    } else {
      fieldDefs.push({ key: `open:${q.id}`, label: `开放题「${q.title}」`, chars: (st?.answer ?? '').trim().length });
    }
    if ((st?.followUpAnswer ?? '').trim().length > 0) {
      fieldDefs.push({ key: `open:${q.id}:followup`, label: `开放题「${q.title}」补充追问`, chars: (st?.followUpAnswer ?? '').trim().length });
    }
  }

  let totalChars = 0;
  let totalActiveSeconds = 0;
  let totalPastedChars = 0;
  let totalPasteCount = 0;
  const flaggedFields: CeilingTelemetryFlag[] = [];

  for (const field of fieldDefs) {
    totalChars += field.chars;
    const t = telemetry[field.key];
    if (!t) continue;
    totalActiveSeconds += t.activeSeconds;
    totalPastedChars += t.pastedChars;
    totalPasteCount += t.pasteCount;

    if (field.chars >= 120) {
      const ratio = Math.min(1, t.pastedChars / Math.max(1, field.chars));
      const cpm = t.activeSeconds >= 10 ? Math.round((field.chars / t.activeSeconds) * 60) : null;
      const reasons: string[] = [];
      if (ratio >= 0.55 && t.pastedChars >= 120) {
        reasons.push(`粘贴占比 ${Math.round(ratio * 100)}%（${t.pastedChars} 字）`);
      } else if (t.pastedChars >= 250 && t.activeSeconds < 25) {
        reasons.push(`短时大段粘贴（${t.pastedChars} 字 / 活跃 ${t.activeSeconds} 秒）`);
      }
      if (cpm !== null && cpm >= 450 && field.chars >= 200) {
        reasons.push(`输入速率异常高（约 ${cpm} 字/分钟）`);
      }
      if (reasons.length > 0) {
        flaggedFields.push({
          key: field.key,
          label: field.label,
          chars: field.chars,
          activeSeconds: t.activeSeconds,
          pastedChars: t.pastedChars,
          pasteCount: t.pasteCount,
          pasteRatio: ratio,
          reason: reasons.join('；'),
        });
      }
    }
  }

  const pasteRatio = totalChars > 0 ? Math.min(1, totalPastedChars / totalChars) : 0;
  const charsPerMinute = totalActiveSeconds >= 15 ? Math.round((totalChars / totalActiveSeconds) * 60) : null;

  let level: CeilingTelemetrySummary['level'] = 'normal';
  let label = '自然手写特征';
  let note = '各题活跃编辑时长与粘贴分布未见异常，整体呈现自然手写推演特征。';
  if ((pasteRatio >= 0.5 && totalPastedChars >= 400) || flaggedFields.length >= 2) {
    level = 'high_attention';
    label = '高比例粘贴 / 极速输入（建议访谈核验）';
    note =
      '检测到较高比例的成段粘贴或极短输入耗时（可能源于外部文档草拟后迁入，或借助外部工具辅助撰写）。本标记不影响系统打分，建议 Owner 结合 5 分钟现场追问核验真实思路。';
  } else if ((pasteRatio >= 0.25 && totalPastedChars >= 200) || flaggedFields.length === 1) {
    level = 'attention';
    label = '局部存在成段粘贴（参考提示）';
    note = '个别题目检测到成段粘贴（常见于先在本地笔记起草再贴入），不影响打分，可按需在访谈中抽问该题细节。';
  }

  return {
    hasData: true,
    level,
    label,
    note,
    totalChars,
    totalActiveSeconds,
    totalPastedChars,
    totalPasteCount,
    pasteRatio,
    charsPerMinute,
    flaggedFields,
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export function assessCeilingTier(dimensions: readonly CeilingDimensionScore[]): CeilingTierResult {
  const valid = dimensions.filter(d => d.substantive && typeof d.score === 'number' && Number.isFinite(d.score));
  const substantiveCount = valid.length;
  if (substantiveCount < 3) {
    return {
      tier: 'insufficient',
      label: '信息不足',
      ruleVersion: CEILING_TIER_RULE_VERSION,
      averageScore: null,
      substantiveCount,
      assertion: `有效实证仅覆盖 ${substantiveCount}/4 维（不足 3 维），作答信息不足以稳健评估潜能上限，暂不硬判低档也不算高上限。`,
    };
  }
  const scores = valid.map(d => d.score as number);
  const averageScore = round2(scores.reduce((a, b) => a + b, 0) / scores.length);
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const severeCount = scores.filter(s => s <= 2).length;
  const conceptualOrTransferHigh = valid.some(
    d => (d.id === 'conceptual' || d.id === 'transfer') && (d.score ?? 0) >= 4,
  );

  if (substantiveCount === 4 && averageScore >= 4.15 && minScore >= 3.5 && conceptualOrTransferHigh) {
    return {
      tier: 'high',
      label: '高潜能上限',
      ruleVersion: CEILING_TIER_RULE_VERSION,
      averageScore,
      substantiveCount,
      assertion: `四项评估证据完整，综合均分 ${averageScore}（最低 ${minScore} 分），在复杂问题拆解或应变重构上表现突出，归为高潜能上限。`,
    };
  }
  if ((averageScore >= 3.5 && severeCount === 0) || (averageScore >= 3.35 && maxScore >= 4 && severeCount === 0)) {
    return {
      tier: 'upper_mid',
      label: '中高潜能上限',
      ruleVersion: CEILING_TIER_RULE_VERSION,
      averageScore,
      substantiveCount,
      assertion: `四项中已有 ${substantiveCount} 项充分证据，综合均分 ${averageScore}，没有明显硬短板，具备较高发展空间，归为中高潜能上限。`,
    };
  }
  if (averageScore < 2.7 || severeCount >= 2) {
    return {
      tier: 'foundation',
      label: '基础潜能上限',
      ruleVersion: CEILING_TIER_RULE_VERSION,
      averageScore,
      substantiveCount,
      assertion: `四项中已有 ${substantiveCount} 项充分证据，综合均分 ${averageScore}（含 ${severeCount} 项偏弱维度），当前展现的问题拆解与应变偏稳，建议优先匹配规则清晰、分工明确的工作。`,
    };
  }
  return {
    tier: 'steady',
    label: '稳健潜能上限',
    ruleVersion: CEILING_TIER_RULE_VERSION,
    averageScore,
    substantiveCount,
    assertion: `四项中已有 ${substantiveCount} 项充分证据，综合均分 ${averageScore}，问题拆解与应变表现稳健，适合在匹配的工作环境里持续深耕，归为稳健潜能上限。`,
  };
}

/** 工具二「潜能上限」× 工具一「潜能发挥度」自动交叉诊断 */
export function buildCrossDiagnosis(
  ceiling: CeilingTierResult,
  fulfillment: PotentialTierResult,
): CrossDiagnosis {
  const base = {
    ceilingLabel: ceiling.label,
    ceilingAverage: ceiling.averageScore,
    fulfillmentLabel: fulfillment.label,
    fulfillmentAverage: fulfillment.basis.averageScore,
  };
  if (ceiling.tier === 'insufficient' || fulfillment.tier === null || fulfillment.tier === 'insufficient') {
    return {
      ...base,
      quadrant: 'insufficient',
      title: '双测信息尚不完整',
      badgeTone: 'neutral',
      diagnosis: '两套测评中至少有一份处于“信息不足”或“暂不判定”状态，暂不生成交叉定性结论。',
      actionAdvice: '建议针对信息不足的测评补充真实细节后再复核双测交叉结果。',
      isMisfitAlert: false,
    };
  }

  const ceilingHigh = ceiling.tier === 'high' || ceiling.tier === 'upper_mid';
  const ceilingSteady = ceiling.tier === 'steady';
  const fTier = fulfillment.tier; // 'high' | 'general' | 'low'

  if (ceilingHigh && fTier === 'high') {
    return {
      ...base,
      quadrant: 'core_expansion',
      title: '双高一致 · 能力已充分展现',
      badgeTone: 'star',
      diagnosis: '两份测评结果很一致：面对没做过的陌生难题时思路很稳，在现在的岗位上也把大部分能力真正用了出来。',
      actionAdvice: '可以多接一些跨部门难题、新业务起步或流程搭建类任务，同时留出足够的自主空间，少把时间耗在纯重复琐事上。',
      isMisfitAlert: false,
    };
  }
  if (ceilingHigh && fTier === 'general') {
    return {
      ...base,
      quadrant: 'partially_activated',
      title: '上限高于现岗 · 仍有发挥空间',
      badgeTone: 'growth',
      diagnosis: '你在陌生难题里展现出的拆解和应变潜力，比现在日常工作用到的要高出一截，说明手头事务只发挥了你的一部分本事。',
      actionAdvice: '不用急着换岗，先在现有团队里挑一两件更有难度的流程梳理或试点方案接手，观察两三个月看看施展空间有没有打开。',
      isMisfitAlert: false,
    };
  }
  if (ceilingHigh && fTier === 'low') {
    return {
      ...base,
      quadrant: 'role_suppressed_alert',
      title: '岗位压制 / 人岗错配 · 建议优先沟通',
      badgeTone: 'alert',
      diagnosis: '两份结果落差很大：面对陌生难题时思路和应变都不错，但在现有岗位上的日常发挥偏低，很可能不是能力不够，而是现岗偏琐碎、权责受限，或者刚好撞上了你最消耗精力的工作内容。',
      actionAdvice: '千万别只看日常发挥就下“潜力不高”的结论；建议对照潜能上限报告里的适合方向和耗精力项，花 15 分钟当面聊聊，优先考虑调整工作内容或内部转岗。',
      isMisfitAlert: true,
    };
  }
  if (ceilingSteady && fTier === 'high') {
    return {
      ...base,
      quadrant: 'fully_realized',
      title: '充分兑现 · 熟悉领域很稳',
      badgeTone: 'growth',
      diagnosis: '你在当前熟悉的业务里做得非常扎实，把自己的经验和方法充分用到了位，人和岗位磨合得很顺。',
      actionAdvice: '很适合继续深耕本专业、带新人或沉淀标准化做法；如果突然接手完全没边界、规则天天变的全新业务，要提前做好心理和节奏准备。',
      isMisfitAlert: false,
    };
  }
  if (ceilingSteady && fTier === 'general') {
    return {
      ...base,
      quadrant: 'steady_backbone',
      title: '匹配平稳 · 稳健推进',
      badgeTone: 'steady',
      diagnosis: '你的潜能上限和现有岗位的日常发挥基本一致，个人能力和当前工作难度大致对得上。',
      actionAdvice: '挑出两份报告共同提醒的 1–2 个薄弱点，结合手头工作做有针对性的练习，稳步把专业深度和交付效率往上提。',
      isMisfitAlert: false,
    };
  }
  if (ceilingSteady && fTier === 'low') {
    return {
      ...base,
      quadrant: 'friction_or_gap',
      title: '环境摩擦 · 发挥受阻',
      badgeTone: 'neutral',
      diagnosis: '基础拆解和应变能力并不差，但近期在岗位上展现出的有效做法偏弱，可能跟协作不顺、近期负荷太重或作答偏简略有关。',
      actionAdvice: '先排查现岗里哪些协作最磨人、哪些任务最消耗精力，再针对薄弱环节安排带教示范和阶段复盘。',
      isMisfitAlert: false,
    };
  }
  // foundation ceiling
  if (fTier === 'high') {
    return {
      ...base,
      quadrant: 'effort_dividend',
      title: '熟练扎实 · 现岗交付强',
      badgeTone: 'steady',
      diagnosis: '凭着对业务的熟悉和认真投入，你在现岗上执行力很强、交付靠谱；只是突然碰到完全陌生的突发变化时，调整思路的速度会偏慢一些。',
      actionAdvice: '在规则清楚、流程成熟的业务里非常靠得住；接手全新或高频变动任务时，最好先跟上级对齐边界和步骤再开干。',
      isMisfitAlert: false,
    };
  }
  if (fTier === 'general') {
    return {
      ...base,
      quadrant: 'stable_delivery',
      title: '稳定交付 · 按步推进',
      badgeTone: 'steady',
      diagnosis: '两份测评结果都处于平稳区间，更适合目标清楚、要求明确、按既定节奏推进的工作。',
      actionAdvice: '优先承接边界清晰、流程成熟的任务，平时善用检查清单和阶段复盘，把稳定产出保持住。',
      isMisfitAlert: false,
    };
  }
  return {
    ...base,
    quadrant: 'foundation_build',
    title: '打牢基础 · 先练基本功',
    badgeTone: 'neutral',
    diagnosis: '无论面对陌生难题还是日常工作方法，目前都还有不少成长空间，现阶段先把基本功练扎实最要紧。',
    actionAdvice: '先别急着碰跨界探索或复杂多方协调，从手头核心工作的步骤拆解、自查清单和及时复盘做起，先把每一件小事做稳。',
    isMisfitAlert: false,
  };
}

const VALID_WORK_OBJECTS = new Set<string>(WORK_OBJECTS.map(w => w.id));
const VALID_ORG_STAGES = new Set<string>(ORG_STAGES.map(s => s.id));

function requireChineseText(val: unknown, min: number, max: number, field: string): string {
  if (typeof val !== 'string' || val.trim().length < min || val.length > max || excessiveEnglish(val)) {
    throw new Error(`${field} 须为 ${min}—${max} 字的中文为主具体内容。`);
  }
  return val.trim();
}

export function validateCeilingWorkDirections(rawDirections: unknown): CeilingWorkDirection[] {
  if (!Array.isArray(rawDirections) || rawDirections.length < 2 || rawDirections.length > 3) {
    throw new Error('workDirections 须给出 2—3 条差异化的职业方向。');
  }
  const workDirections: CeilingWorkDirection[] = rawDirections.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`workDirections[${idx}] 格式无效。`);
    const w = item as Record<string, unknown>;
    if (typeof w.workObject !== 'string' || !VALID_WORK_OBJECTS.has(w.workObject)) {
      throw new Error(`workDirections[${idx}].workObject 须为合法工作对象编号。`);
    }
    if (typeof w.bestStage !== 'string' || !VALID_ORG_STAGES.has(w.bestStage)) {
      throw new Error(`workDirections[${idx}].bestStage 须为合法组织阶段编号。`);
    }
    const rolesRaw = Array.isArray(w.roles) ? w.roles : [];
    if (rolesRaw.length < 1 || rolesRaw.length > 4) throw new Error(`workDirections[${idx}].roles 须为 1—4 项真实标准岗名。`);
    const roles = rolesRaw.map((r, rIdx) => {
      if (typeof r !== 'string' || r.trim().length < 2 || r.trim().length > 40 || !/\p{Script=Han}/u.test(r)) {
        throw new Error(`workDirections[${idx}].roles[${rIdx}] 须为含中文的真实标准岗位名。`);
      }
      return r.trim();
    });
    return {
      name: requireChineseText(w.name, 4, 30, `workDirections[${idx}].name`),
      workObject: w.workObject as WorkObjectId,
      bestStage: w.bestStage as OrgStageId,
      roles,
      fit: requireChineseText(w.fit, 50, 600, `workDirections[${idx}].fit`),
      pitfallRoles: requireChineseText(w.pitfallRoles, 15, 400, `workDirections[${idx}].pitfallRoles`),
      experiment: requireChineseText(w.experiment, 25, 450, `workDirections[${idx}].experiment`),
      successSignal: requireChineseText(w.successSignal, 15, 300, `workDirections[${idx}].successSignal`),
      stopSignal: requireChineseText(w.stopSignal, 15, 300, `workDirections[${idx}].stopSignal`),
    };
  });
  const uniqueObjects = new Set(workDirections.map(d => d.workObject));
  if (workDirections.length >= 2 && uniqueObjects.size < 2) {
    throw new Error('workDirections 须覆盖至少 2 类不同的核心工作对象，不可全部挤在同一种职族。');
  }
  return workDirections;
}

export function validateBlindDirectionsOutput(raw: unknown): {
  workDirections: CeilingWorkDirection[];
  nextStep: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('去履历方向推演格式无效。');
  const v = raw as Record<string, unknown>;
  return {
    workDirections: validateCeilingWorkDirections(v.workDirections),
    nextStep: requireChineseText(v.nextStep, 40, 900, 'nextStep'),
  };
}

export function validateCeilingAuditOutput(raw: unknown, answers: CeilingAnswers): CeilingAuditResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('审卷定分结果格式无效。');
  const v = raw as Record<string, unknown>;

  const expectedSources = [...answers.scenarioIds, ...CEILING_OPEN_QUESTIONS.map(q => q.id)];
  const expectedSourceSet = new Set<string>(expectedSources);
  const scenarioIdSet = new Set<string>(answers.scenarioIds);

  if (!Array.isArray(v.itemAudits) || v.itemAudits.length < expectedSources.length) {
    throw new Error(`itemAudits 须逐题核验全部 ${expectedSources.length} 道作答（3 个微场景 + 3 道开放题）。`);
  }
  const seenSources = new Set<string>();
  const itemAudits: CeilingAuditItem[] = [];
  for (const item of v.itemAudits) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('itemAudits 项格式无效。');
    const a = item as Record<string, unknown>;
    const sourceId = typeof a.sourceId === 'string' ? a.sourceId.trim() : '';
    if (!expectedSourceSet.has(sourceId) || seenSources.has(sourceId)) {
      throw new Error(`itemAudits 包含无效或重复的 sourceId：${sourceId}`);
    }
    seenSources.add(sourceId);
    const strengths = requireChineseText(a.strengths, 10, 400, `itemAudits[${sourceId}].strengths`);
    const defects = requireChineseText(a.defects, 4, 500, `itemAudits[${sourceId}].defects`);
    const hasHardFlaw = a.hasHardFlaw === true;
    itemAudits.push({ sourceId, strengths, defects, hasHardFlaw });
  }
  if (seenSources.size !== expectedSources.length) {
    throw new Error('itemAudits 缺少部分作答题目的逐题核验记录。');
  }
  const orderedAudits = expectedSources.map(id => itemAudits.find(a => a.sourceId === id)!);

  if (!Array.isArray(v.dimensions) || v.dimensions.length !== 4) {
    throw new Error('dimensions 须包含全部 4 个潜能上限维度。');
  }
  const seenDims = new Set<string>();
  const dimensions: CeilingAuditDimension[] = [];
  for (const item of v.dimensions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('维度定分项格式无效。');
    const d = item as Record<string, unknown>;
    const id = d.id as CeilingDimensionId;
    if (!CEILING_DIMENSIONS.some(def => def.id === id) || seenDims.has(id)) {
      throw new Error(`维度 id 无效或重复：${String(d.id)}`);
    }
    seenDims.add(id);
    const substantive = d.substantive !== false;
    const score = d.score === null ? null : Number(d.score);
    if (score !== null && (!Number.isFinite(score) || score < 1 || score > 5 || (score * 2) % 1 !== 0)) {
      throw new Error(`${id}.score 须为 1—5 分（允许半分）或 null。`);
    }
    if (substantive && score === null) throw new Error(`${id} 标记为有效实证时必须给出分数。`);
    const capApplied = typeof d.capApplied === 'string' && d.capApplied.trim().length >= 1 && d.capApplied.trim().length <= 200
      ? d.capApplied.trim()
      : '无';
    const auditRationale = requireChineseText(d.auditRationale, 30, 600, `${id}.auditRationale`);
    const evRaw = Array.isArray(d.evidenceFacts) ? d.evidenceFacts : [];
    if (evRaw.length < 1 || evRaw.length > 4) {
      throw new Error(`${id}.evidenceFacts 须提供 1—4 条客观作答事实。`);
    }
    const evidenceFacts = evRaw.map((e, idx) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`${id}.evidenceFacts[${idx}] 格式无效。`);
      const ev = e as Record<string, unknown>;
      const sourceId = typeof ev.sourceId === 'string' && expectedSourceSet.has(ev.sourceId.trim()) ? ev.sourceId.trim() : '';
      if (!sourceId) throw new Error(`${id}.evidenceFacts[${idx}].sourceId 须为有效题号。`);
      const fact = requireChineseText(ev.fact, 10, 300, `${id}.evidenceFacts[${idx}].fact`);
      return { sourceId, fact };
    });
    dimensions.push({ id, score, substantive, capApplied, auditRationale, evidenceFacts });
  }
  const orderedDimensions = CEILING_DIMENSIONS.map(def => dimensions.find(d => d.id === def.id)!);

  // 代码层硬伤与分数一致性守卫：杜绝“嘴上指出硬伤、手里仍给礼貌高分”的分裂判分
  const scenarioHardFlaws = orderedAudits.filter(a => scenarioIdSet.has(a.sourceId) && a.hasHardFlaw).length;
  const auditById = new Map(orderedAudits.map(a => [a.sourceId, a]));
  const dimById = new Map(orderedDimensions.map(d => [d.id, d]));

  const transferScore = dimById.get('transfer')?.score;
  if (transferScore !== null && transferScore !== undefined) {
    if (scenarioHardFlaws >= 2 && transferScore > 3.0) {
      throw new Error(
        `你在 itemAudits 中已标记 ${scenarioHardFlaws} 个微场景存在硬伤（hasHardFlaw=true），按封顶红线 transfer 最高不得超过 3.0 分（当前给了 ${transferScore} 分），请核实并修正分数与判分依据。`,
      );
    }
    if (scenarioHardFlaws === 1 && transferScore > 3.5) {
      throw new Error(
        `你在 itemAudits 中已标记 1 个微场景存在硬伤（hasHardFlaw=true），按封顶红线 transfer 最高不得超过 3.5 分（当前给了 ${transferScore} 分），请核实并修正分数与判分依据。`,
      );
    }
  }

  const conceptualScore = dimById.get('conceptual')?.score;
  if (conceptualScore !== null && conceptualScore !== undefined && scenarioHardFlaws >= 2 && conceptualScore > 3.5) {
    throw new Error(
      `你在 itemAudits 中已标记 ${scenarioHardFlaws} 个微场景存在硬伤（hasHardFlaw=true），conceptual 最高不得超过 3.5 分（当前给了 ${conceptualScore} 分），请核实并修正分数与判分依据。`,
    );
  }

  const calibrationScore = dimById.get('calibration')?.score;
  if (calibrationScore !== null && calibrationScore !== undefined && auditById.get('c2_falsified')?.hasHardFlaw && calibrationScore > 3.5) {
    throw new Error(
      `你在 itemAudits 中已标记开放题 c2_falsified 存在漏问或缺乏可验证实证（hasHardFlaw=true），calibration 最高不得超过 3.5 分（当前给了 ${calibrationScore} 分），请修正。`,
    );
  }

  const driveScore = dimById.get('driveSlope')?.score;
  if (driveScore !== null && driveScore !== undefined) {
    const c1Flaw = auditById.get('c1_obsession')?.hasHardFlaw === true;
    const c3Flaw = auditById.get('c3_resource_energy')?.hasHardFlaw === true;
    if (c1Flaw && c3Flaw && driveScore > 3.5) {
      throw new Error(
        `c1_obsession 与 c3_resource_energy 均存在硬伤，driveSlope 最高不得超过 3.5 分（当前给了 ${driveScore} 分），请修正。`,
      );
    }
    if ((c1Flaw || c3Flaw) && driveScore > 4.0) {
      throw new Error(
        `c1_obsession 或 c3_resource_energy 存在明显短板（hasHardFlaw=true），driveSlope 最高不得超过 4.0 分（当前给了 ${driveScore} 分），请修正。`,
      );
    }
  }

  return { itemAudits: orderedAudits, dimensions: orderedDimensions };
}

export function validateCeilingProfileCore(
  raw: unknown,
  answers: CeilingAnswers,
  lockedAudit?: CeilingAuditResult,
): Omit<CeilingProfile, 'workDirections' | 'nextStep'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('潜能上限画像格式无效。');
  const v = raw as Record<string, unknown>;
  const summary = requireChineseText(v.summary, 60, 1200, 'summary');

  if (!Array.isArray(v.dimensions) || v.dimensions.length !== 4) {
    throw new Error('dimensions 须包含全部 4 个潜能上限维度。');
  }
  const lockedById = lockedAudit ? new Map(lockedAudit.dimensions.map(d => [d.id, d])) : null;
  const seen = new Set<string>();
  const dimensions: CeilingDimensionScore[] = [];
  for (const item of v.dimensions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('维度项格式无效。');
    const d = item as Record<string, unknown>;
    const id = d.id as CeilingDimensionId;
    if (!CEILING_DIMENSIONS.some(def => def.id === id) || seen.has(id)) {
      throw new Error(`维度 id 无效或重复：${String(d.id)}`);
    }
    seen.add(id);
    const locked = lockedById?.get(id);
    const substantive = locked ? locked.substantive : d.substantive !== false;
    const score = locked ? locked.score : d.score === null ? null : Number(d.score);
    if (score !== null && (!Number.isFinite(score) || score < 1 || score > 5 || (score * 2) % 1 !== 0)) {
      throw new Error(`${id}.score 须为 1—5 分（允许半分）或 null。`);
    }
    if (substantive && score === null) throw new Error(`${id} 标记为有效实证时必须给出分数。`);
    const judgment = requireChineseText(d.judgment, 60, 1000, `${id}.judgment`);
    const evidenceRaw = Array.isArray(d.evidence) ? d.evidence : [];
    if (evidenceRaw.length < 1 || evidenceRaw.length > 4) {
      throw new Error(`${id}.evidence 须提供 1—4 条具体作答依据。`);
    }
    const evidence = evidenceRaw.map((e, idx) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`${id}.evidence[${idx}] 格式无效。`);
      const ev = e as Record<string, unknown>;
      const sourceId = typeof ev.sourceId === 'string' && ev.sourceId.trim() ? ev.sourceId.trim() : '';
      if (!sourceId) throw new Error(`${id}.evidence[${idx}].sourceId 不能为空。`);
      const observation = requireChineseText(ev.observation, 10, 300, `${id}.evidence[${idx}].observation`);
      return { sourceId, observation };
    });
    dimensions.push({ id, score, substantive, judgment, evidence });
  }
  const orderedDimensions = CEILING_DIMENSIONS.map(def => dimensions.find(d => d.id === def.id)!);

  if (!Array.isArray(v.traitMatrix) || v.traitMatrix.length < 3 || v.traitMatrix.length > 5) {
    throw new Error('traitMatrix 须包含 3—5 条“特质—价值—代价—适用环境”对照。');
  }
  const traitMatrix: TraitValueCostItem[] = v.traitMatrix.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`traitMatrix[${idx}] 格式无效。`);
    const t = item as Record<string, unknown>;
    return {
      trait: requireChineseText(t.trait, 2, 40, `traitMatrix[${idx}].trait`),
      value: requireChineseText(t.value, 12, 260, `traitMatrix[${idx}].value`),
      cost: requireChineseText(t.cost, 12, 260, `traitMatrix[${idx}].cost`),
      bestEnvironment: requireChineseText(t.bestEnvironment, 12, 260, `traitMatrix[${idx}].bestEnvironment`),
    };
  });

  const ef = (v.energyFormula && typeof v.energyFormula === 'object' && !Array.isArray(v.energyFormula))
    ? v.energyFormula as Record<string, unknown>
    : null;
  if (!ef) throw new Error('缺少 energyFormula 对象。');
  const energyFormula = {
    energizers: requireChineseText(ef.energizers, 20, 500, 'energyFormula.energizers'),
    learnedTraps: requireChineseText(ef.learnedTraps, 20, 500, 'energyFormula.learnedTraps'),
    managerFit: requireChineseText(ef.managerFit, 20, 500, 'energyFormula.managerFit'),
  };

  return {
    analysisVersion: 1,
    summary,
    dimensions: orderedDimensions,
    traitSummary: computeDeterministicTraitSummary(answers.traitIds, answers.traitChoices),
    traitMatrix,
    energyFormula,
  };
}

export function validateCeilingProfile(raw: unknown, answers: CeilingAnswers): CeilingProfile {
  const core = validateCeilingProfileCore(raw, answers);
  const blind = validateBlindDirectionsOutput(raw);
  return {
    ...core,
    workDirections: blind.workDirections,
    nextStep: blind.nextStep,
  };
}

export function validateCeilingNarrative(text: unknown): string {
  if (typeof text !== 'string') throw new Error('报告正文必须是文本。');
  const trimmed = text.trim();
  const nonWs = trimmed.replace(/\s+/g, '').length;
  if (nonWs < 900 || nonWs > 12000) {
    throw new Error(`深度报告正文长度须在 900—12000 字之间（当前约 ${nonWs} 字）。`);
  }
  if (excessiveEnglish(trimmed)) {
    throw new Error('报告正文请使用自然中文表达，避免过多英文或内部编号。');
  }
  return trimmed;
}
