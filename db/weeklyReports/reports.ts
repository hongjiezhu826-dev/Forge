import { emptyAnswers, reportFields, textLimit, type Answers, type ReportSummary } from "../../features/weeklyReports/contracts";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { businessError, objectInput } from "./access";

const summaryColumns = `r.id,r.week,r.author_name AS authorName,r.owner_name AS ownerName,r.opens_at AS opensAt,
  r.due_at AS dueAt,r.status,r.submitted_at AS submittedAt,r.reviewed_at AS reviewedAt,
  (SELECT d.status FROM weekly_report_deliveries d WHERE d.account_group_id=r.account_group_id AND d.report_id=r.id
    AND d.kind=CASE r.status WHEN 'open' THEN 'invite' WHEN 'submitted' THEN 'submission' ELSE 'feedback' END) AS delivery`;
export const detailColumns = `${summaryColumns},r.answers_json AS answersJson,r.feedback,r.version`;
export type ReportRow = ReportSummary & { answersJson: string; feedback: string; version: number };
export function reportAnswers(row: ReportRow): Answers { return { ...emptyAnswers, ...JSON.parse(row.answersJson) }; }


function fieldText(value: unknown, label: string, required: boolean) {
  if (value == null && !required) return "";
  if (typeof value !== "string" || (required && !value.trim())) throw businessError("WEEKLY_TEXT_REQUIRED", "请填写「" + label + "」。", 400);
  const result = value.trim();
  if ([...result].length > textLimit) throw businessError("WEEKLY_TEXT_LONG", "「" + label + "」最多可填写 " + textLimit + " 个字。", 400);
  if (Array.from(result).some(c => c.charCodeAt(0) < 32 && !"\t\r\n".includes(c))) throw expectedHttpError("invalid_request");
  return result;
}
/** Card identity must still match at the time of the report update. */
export type WriteProof = { sql: string; bindings: unknown[] };
export async function recordSubmission(db: D1Database, group: string, id: string, form: unknown, proof: WriteProof, now: number) {
  const inputs = objectInput(form), answers = { ...emptyAnswers };
  for (const f of reportFields) answers[f.key] = fieldText(inputs[f.key], f.label, f.required);
  const result = await db.prepare(`UPDATE weekly_reports AS r SET answers_json=?,status='submitted',submitted_at=?,version=version+1
    WHERE r.account_group_id=? AND r.id=? AND r.status='open' AND (${proof.sql}) RETURNING id`)
    .bind(JSON.stringify(answers), now, group, id, ...proof.bindings).first();
  return !!result;
}
export async function recordFeedback(db: D1Database, group: string, id: string, feedback: unknown, proof: WriteProof, now: number) {
  const text = fieldText(feedback, "反馈", true);
  const result = await db.prepare(`UPDATE weekly_reports AS r SET feedback=?,status='reviewed',reviewed_at=?,version=version+1
    WHERE r.account_group_id=? AND r.id=? AND r.status='submitted' AND (${proof.sql}) RETURNING id`)
    .bind(text, now, group, id, ...proof.bindings).first();
  return !!result;
}
