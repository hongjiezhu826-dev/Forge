export function archiveRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const statuses: Record<string, string> = {
  pending: "待确认", pass: "通过", conditional: "有条件通过", "not-pass": "未通过",
  approved: "已批准", rejected: "已驳回", active: "进行中", completed: "已完成", draft: "草稿", published: "已发布",
  "not-started": "未开始", "in-progress": "进行中", overdue: "逾期", ready: "可用",
  "needs-review": "待核对", failed: "处理失败", confirmed: "已确认", probation: "试用期", leave: "离职/离岗",
};
export function archiveStatusLabel(value: unknown): string {
  if (value === null || value === undefined || value === "") return "未记录";
  const text = String(value);
  return statuses[text] ?? (/\p{Script=Han}/u.test(text) ? text : `待核对（${text}）`);
}
export const employeeFieldLabels: Record<string, string> = {
  employeeNo: "工号", name: "姓名", email: "邮箱", centerId: "中心", centerName: "中心", departmentId: "部门", departmentName: "部门",
  position: "岗位", jobLevel: "职等", hireDate: "入职日期", employmentStatus: "在职状态", currentSalary: "当前薪资", salaryCurrency: "币种",
  fixedSalary: "固薪", performanceSalary: "绩效", hasCommission: "是否有提成", currentJobGrade: "当前职级",
  qualificationLevel: "认证等级", qualificationResult: "认证结果", qualificationHistory: "资格历史", qualificationMaterials: "认证材料",
  idpPlan: "个人发展计划", idpProgress: "计划完成度", performanceHistory: "绩效历史", talentReviews: "人才盘点",
};
export function changedEmployeeFields(original: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => JSON.stringify(original[key]) !== JSON.stringify(value)));
}
export function updateArchiveItem(items: unknown[], index: number, key: string, value: unknown): unknown[] {
  return items.map((item, offset) => offset === index ? { ...archiveRecord(item), [key]: value } : item);
}
export function archiveDate(value: unknown) {
  if (!value) return "未记录";
  const date = new Date(String(value));
  return Number.isNaN(date.valueOf()) ? String(value) : date.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
}
export const archiveEventLabels: Record<string, string> = {
  create: "建立档案", update: "更新档案", submit_change: "提交档案变更", change_approved: "批准档案变更", change_rejected: "驳回档案变更",
  delete: "移入回收站", purge: "彻底删除档案", restore: "恢复档案", bulk_import_update: "导入更新档案", bulk_import_create: "导入建立档案",
  qualification_sync: "同步任职资格", qualification_employee_reset: "重置资格资料", qualification_review_decide: "确认资格结果",
  idp_save: "保存发展计划", talent_idp_create: "建立人才发展计划", talent_idp_update: "更新人才发展计划",
};

/** Only known business fields are shown. Storage and access credentials never enter the display. */
export const archiveLabels: Record<string, string> = {
  title: "名称", name: "名称", planName: "计划名称", goal: "目标", objective: "目标", goals: "目标", actions: "行动",
  level: "等级", result: "结果", conclusion: "结论", decidedAt: "认证日期", date: "日期", position: "适用岗位",
  standardVersion: "标准版本", version: "版本", reviewer: "评审人", note: "说明", reviewId: "评审记录", standardId: "标准记录",
  type: "文件类型", uploadedAt: "上传日期", size: "文件大小", status: "状态", period: "周期", cycleName: "周期", cycle: "周期",
  rating: "评价结果", score: "得分", confirmedAt: "确认日期", source: "来源", sourceId: "来源记录", resultId: "结果记录",
  summary: "摘要", comment: "说明", owner: "负责人", responsible: "负责人", dueDate: "期限", deadline: "期限",
  progress: "进展（%）", startDate: "开始日期", endDate: "结束日期", gap: "发展目标", category: "类别", completionStandard: "完成标准",
  evidence: "完成依据", strategyLabel: "发展方向", strategyRationale: "计划依据", targetLevel: "目标等级", currentLevel: "当前等级",
  potential: "潜力", performance: "表现", assessment: "评价", recommendation: "建议", updatedAt: "更新时间", publicationId: "发布记录", taskId: "盘点记录",
  quarters: "季度计划", quarter: "季度", milestone: "阶段目标", deliverable: "交付成果", confirmationStatus: "确认状态",
};
