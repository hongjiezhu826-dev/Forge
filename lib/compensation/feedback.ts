const MESSAGES: Record<string, string> = {
  COMPENSATION_SALARY_INVALID: "所选员工缺少有效薪酬金额，请先到员工档案补充当前薪资。",
  COMPENSATION_EMPLOYEE_SELECTION_INVALID: "请至少选择一名当前有权限查看的员工。",
  COMPENSATION_EMPLOYEE_VERSION_CONFLICT: "员工档案已更新，请重新加载数据后再计算和归档。",
  COMPENSATION_BAND_REQUIRED: "请先发布职级薪酬带宽，或在薪酬比率中明确选择样本带宽。",
  COMPENSATION_BAND_AMBIGUOUS: "同一职级存在多个带宽，请在职级映射中明确选择适用行。",
  COMPENSATION_SAMPLE_EMPTY: "所选员工未匹配到有效职级带宽，请检查职级映射。",
  COMPENSATION_CURRENCY_CONFLICT: "所选数据的币种不一致，请按同一币种分别计算。",
  COMPENSATION_BAND_MONEY_CONTEXT_CONFLICT: "员工薪酬和职级带宽的币种或月薪／年薪口径不一致。",
  COMPENSATION_PAYROLL_ROWS_MISSING: "工资文件没有匹配到所选员工，请核对工号和员工选择。",
  COMPENSATION_PAYROLL_POLICY_INVALID: "规则参数无效，请检查差异阈值和 CR 上下限。",
  COMPENSATION_PAYROLL_MONEY_INVALID: "工资金额或带宽无效，请检查金额单位、小数位和上下限。",
  COMPENSATION_MONEY_AMOUNT_INVALID: "金额格式无效：元最多保留两位小数，分必须为整数。",
  COMPENSATION_MARKET_ROWS_INVALID: "没有识别到有效市场样本，请下载模板，保留全部表头并填入数据。",
  COMPENSATION_MARKET_UNIT_INVALID: "市场样本的单位需填写元/月、分/月、元/年或分/年。",
  COMPENSATION_MARKET_PROVENANCE_INVALID: "市场样本缺少来源、许可证或有效数据日期，请补充后重新上传。",
  COMPENSATION_MARKET_PERCENTILES_INVALID: "市场分位金额需满足 P25 ≤ P50 ≤ P75，且 P50 大于零。",
  COMPENSATION_MARKET_ROW_DUPLICATE: "市场样本存在重复的岗位族、职级、城市和币种组合，请先合并或区分。",
  COMPENSATION_MARKET_MATCH_AMBIGUOUS: "同一员工匹配到了多个市场样本，请检查映射或关闭降级匹配。",
  COMPENSATION_MARKET_KEY_INVALID: "市场样本缺少岗位族、标准职级、城市或币种，请补齐模板必填列。",
  COMPENSATION_MARKET_AMOUNT_INVALID: "市场样本金额无效，请检查单位和分位金额的小数位。",
  COMPENSATION_AS_OF_DATE_INVALID: "请选择有效的口径日期。",
};

export function compensationMessage(code: string) {
  return MESSAGES[code];
}

export function compensationErrorMessage(cause: unknown, fallback = "本次操作未完成，请检查输入后重试。") {
  if (!(cause instanceof Error)) return fallback;
  return compensationMessage(cause.message)
    ?? (/^COMPENSATION_/u.test(cause.message) ? fallback : cause.message || fallback);
}
