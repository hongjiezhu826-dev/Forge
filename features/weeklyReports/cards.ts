import { reportFields, reportNotes, shanghaiTime, textLimit, type Answers } from "./contracts";

export type NoticeKind = "invite" | "submission" | "feedback";
export type WeeklyCardMode = "invite" | "form" | "submitted" | "review" | "reviewForm" | "reviewed" | "feedback";
type CardReport = {
  week: string; authorName: string; ownerName: string; dueAt: number; submittedAt: number | null;
  answers: Answers; feedback: string;
};
const plain = (content: string) => ({ tag: "plain_text" as const, content });
const paragraph = (content: string) => ({ tag: "div", text: plain(content) });
function input(name: string, label: string, hint: string, required: boolean) {
  return { tag: "input", name, label: plain(label), label_position: "top", placeholder: plain(hint),
    required, max_length: textLimit, input_type: "multiline_text", rows: 2, auto_resize: true, max_rows: 5, width: "fill" };
}
export function buildWeeklyCard(mode: WeeklyCardMode, deliveryId: string, report: CardReport) {
  const elements: Record<string, unknown>[] = [];
  const button = (action: string, label: string) => ({
    tag: "button", text: plain(label), type: "primary", value: { action, delivery: deliveryId },
  });
  const form = (name: string, inputs: Record<string, unknown>[], action: string, label: string) => ({
    tag: "form", name, elements: [...inputs, { ...button(action, label), name: name + "_submit", action_type: "form_submit" }],
  });
  const titles: Record<WeeklyCardMode, string> = {
    invite: "请填写本周周报", form: "填写本周周报", submitted: "周报已提交",
    review: report.authorName + "提交了周报", reviewForm: "给" + report.authorName + "写反馈",
    reviewed: "周报已反馈", feedback: report.ownerName + "反馈了你的周报",
  };
  elements.push(paragraph(`报告周　${report.week} 起\n填写人　${report.authorName}\n收报人　${report.ownerName}\n截止　${shanghaiTime(report.dueAt)}（北京时间）`));
  if (mode === "invite") {
    elements.push(paragraph(reportFields.map(f => f.label).join(" · ")),
      { tag: "action", actions: [button("weekly-fill", "填写周报")] });
  } else if (mode === "form") {
    elements.push(paragraph(reportNotes.join("\n")),
      form("weekly_report", reportFields.map(f => input(f.key, f.label, f.hint, f.required)), "weekly-submit", "提交周报"));
  } else {
    if (report.submittedAt !== null) elements.push(paragraph("提交时间　" + shanghaiTime(report.submittedAt)));
    for (const f of reportFields) elements.push(paragraph(f.label + "\n" + (report.answers[f.key] || "未填写")));
    if (report.feedback) elements.push({ tag: "hr" }, paragraph("反馈\n" + report.feedback));
    if (mode === "review") elements.push({ tag: "action", actions: [button("weekly-review", "写反馈")] });
    if (mode === "reviewForm") elements.push(form("weekly_feedback",
      [input("feedback", "反馈", "写下对本周结果的反馈，或说明下一步由谁处理。", true)], "weekly-feedback", "发送反馈"));
  }
  return { config: { wide_screen_mode: true, update_multi: true, enable_forward: false },
    header: { title: plain(titles[mode]), template: mode === "reviewed" || mode === "feedback" ? "green" : "orange" }, elements };
}
export type WeeklyCard = ReturnType<typeof buildWeeklyCard>;
