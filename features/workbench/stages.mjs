export const FORGE_STAGES = Object.freeze([
  Object.freeze({
    id: "outcome", index: 0, code: "01", label: "看结果",
    subtitle: "先把业务差距说清楚", apiName: "业务结果、目标与差距",
    guidance: "只校准业务结果、目标口径、差距分布和业务影响。此阶段不应直接下 HR 归因结论；信息不够时返回 unreviewed 或 insufficient_evidence，并明确下一项取证任务。",
  }),
  Object.freeze({
    id: "causality", index: 1, code: "02", label: "判归因",
    subtitle: "决定 HR 是否应该介入", apiName: "归因、证据与责任边界",
    guidance: "逐条区分事实、假设和缺失信息；并列检查市场/客户、战略/产品、资源/财务、流程/权责、组织/协同、能力/人才、干部/管理、绩效/激励等竞争性解释。检查支持证据与反证，给出五类责任结论之一；没有至少两类来源时优先返回 insufficient_evidence。",
  }),
  Object.freeze({
    id: "diagnosis", index: 2, code: "03", label: "收问题",
    subtitle: "用证据收敛主要矛盾", apiName: "主辅路由与主要矛盾",
    guidance: "按事实→异常分布→竞争性假设→交叉验证→主要矛盾收敛。主路由只能有一个，辅路由最多两个。证据不足的根因必须明确标为待验证，不能把现象改写成根因。",
  }),
  Object.freeze({
    id: "solution", index: 3, code: "04", label: "定抓手",
    subtitle: "每个动作对应一个问题", apiName: "最小有效抓手",
    guidance: "每个抓手必须对应一个已识别矛盾，说明具体解决什么、由谁负责、试点范围、预期结果和主要风险。只选 1-3 个月能看到信号的最小组合；若判定为 non_hr、business_led 或 insufficient_evidence，不得扩展成完整 HR 方案。",
  }),
  Object.freeze({
    id: "mechanisms", index: 4, code: "05", label: "做机制",
    subtitle: "把规则接到动作和应用", apiName: "运行机制",
    guidance: "把每个抓手编译成独立运行机制。规则必须包含对象、指标、标准、数据来源、节奏、A/R、触发后的具体动作、连续异常升级、例外、结果应用、复盘和成功信号；缺项要明确指出。",
  }),
  Object.freeze({
    id: "execution", index: 5, code: "06", label: "做工具",
    subtitle: "生成表单并进入试点", apiName: "表单、试点与复盘",
    guidance: "把判断和机制转换成真实可填写的表单、台账、SOP 或跟踪工具，并检查试点动作、期限、责任人、业务结果信号和复盘证据。每个交付物必须列出具体字段，区分过程完成与结果变化。",
  }),
]);

const STAGE_BY_ID = new Map(FORGE_STAGES.map((stage) => [stage.id, stage]));
const LEGACY_STAGE_IDS = new Map([
  ["gap", "outcome"],
  ["intervention", "causality"],
  ["evidence", "causality"],
  ["hypothesis", "causality"],
  ["route", "diagnosis"],
  ["contradictions", "diagnosis"],
  ["levers", "solution"],
  ["mechanism", "mechanisms"],
  ["artifact", "execution"],
  ["artifacts", "execution"],
  ["deliverables", "execution"],
  ["pilot", "execution"],
  ["review", "execution"],
]);

export function resolveForgeApiStage(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) ? (FORGE_STAGES[value] ?? null) : null;
  }
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (/^[0-5]$/.test(normalized)) return FORGE_STAGES[Number(normalized)];
  return STAGE_BY_ID.get(normalized)
    ?? STAGE_BY_ID.get(LEGACY_STAGE_IDS.get(normalized))
    ?? null;
}

export function resolveForgeStageIndex(value) {
  return resolveForgeApiStage(value)?.index ?? 0;
}
