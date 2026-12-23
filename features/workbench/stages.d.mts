export const FORGE_STAGES: readonly [
  { id: "outcome"; index: 0; code: "01"; label: "看结果"; subtitle: "先把业务差距说清楚"; apiName: "业务结果、目标与差距"; guidance: string },
  { id: "causality"; index: 1; code: "02"; label: "判归因"; subtitle: "决定 HR 是否应该介入"; apiName: "归因、证据与责任边界"; guidance: string },
  { id: "diagnosis"; index: 2; code: "03"; label: "收问题"; subtitle: "用证据收敛主要矛盾"; apiName: "主辅路由与主要矛盾"; guidance: string },
  { id: "solution"; index: 3; code: "04"; label: "定抓手"; subtitle: "每个动作对应一个问题"; apiName: "最小有效抓手"; guidance: string },
  { id: "mechanisms"; index: 4; code: "05"; label: "做机制"; subtitle: "把规则接到动作和应用"; apiName: "运行机制"; guidance: string },
  { id: "execution"; index: 5; code: "06"; label: "做工具"; subtitle: "生成表单并进入试点"; apiName: "表单、试点与复盘"; guidance: string },
];

export type ForgeStage = (typeof FORGE_STAGES)[number];
export type ForgeStageId = ForgeStage["id"];
export type ForgeStageIndex = ForgeStage["index"];
export function resolveForgeStageIndex(value: unknown): ForgeStageIndex;
export function resolveForgeApiStage(value: unknown): ForgeStage | null;
