import type { AiRunSurface, AiRunView } from "./runTypes";

const providerPhases = new Map([
  ["preparing-provider-request", "正在整理输入与证据"],
  ["waiting-for-provider", "正在生成结果"],
  ["receiving-provider-output", "正在接收分析结果"],
  ["reconnecting-provider", "连接波动，正在恢复运行"],
  ["validating-provider-output", "正在校验分析结果"],
  ["repairing-provider-output", "正在修正结果格式"],
  ["validating-repaired-output", "正在复核分析结果"],
]);

export function providerPhaseLabel(phase: string) {
  return providerPhases.get(phase.trim().toLowerCase());
}

const TASK_NAMES: Record<AiRunSurface, string> = {
  "feishu-meeting-actions": "纪要行动项提取",
  "feishu-assistant": "飞书问答",
  quickstart: "快速起手分析",
  rookie: "新人陪跑分析",
  workbench: "专业工作台分析",
  "project-partner": "项目 AI 伙伴",
  "project-deliverable-lens": "交付物核对",
  "project-stakeholder-strategy": "干系人策略分析",
  recruitment: "招聘分析",
  "recruitment-mail": "简历收件箱分析",
  qualification: "任职资格分析",
  compensation: "薪酬分析",
  performance: "绩效分析",
  "talent-development": "人才发展分析",
  "ai-runs": "AI 分析",
};

export function recruitmentAiTaskName(analysisType: string) {
  switch (analysisType) {
    case "application_match": return "岗位匹配分析";
    case "candidate_profile": return "人才事实分析";
    case "interview_transcript": return "逐字稿分析";
    case "job_extraction": return "岗位材料提取";
    default: return TASK_NAMES.recruitment;
  }
}

export function aiRunTaskName(run: Pick<AiRunView, "surface" | "taskName">) {
  const name = run.taskName?.trim() || TASK_NAMES[run.surface];
  return typeof name === "string" ? name : "AI 分析";
}
