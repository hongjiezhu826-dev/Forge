import { hasCapability } from "../app/auth/capabilities";
import { isHrInterview, parseHrAssessment } from "../lib/recruitment/hrAssessment";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { probationAccess } from "./probation/access";
import { runTenantTransaction } from "./tenantTransactions";

const privateTopic = /薪|工资|总包|年包|月包|收入|报酬|奖金|提成|佣金|股权|期权|津贴|补贴|现金|社保|公积金|人民币|身份证|证件号|手机|电话|联系方式|邮箱|salary|compensation|payroll|bonus|\bpay\b|\b(?:CNY|RMB|USD|EUR|HKD)\b|[$€£¥￥]/iu;
const chineseAmount = /[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟点]+(?:元|块|圆|港币|美金|人民币)/gu;

export function redactRecruitmentSummary(source: string) {
  const clauses = source.normalize("NFKC").replace(/\p{Cf}/gu, "")
    .replace(/[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]+|https?:\/\/[^\s，；。]+/giu, "")
    .split(/[。！？!?;；\r\n，、]|(?<!\p{N}),(?!\p{N})/u);
  const summary = clauses.filter(clause => !privateTopic.test(clause)).map(clause => clause
    .replace(chineseAmount, "")
    .replace(/[+\-]?(?:\p{N}[\s,.·/\-]*)+\p{N}(?:[xX]|\s*[kKwW万千百]|元|块|圆)?|\p{N}+(?:\s*[kKwW万千百]|元|块|圆)?/gu, "")
    .replace(/[\p{Cc}<>]/gu, " ").trim()
    .replace(/^[\s:：。,.]+|[\s:：。,.]+$/gu, ""))
    .filter(clause => /\p{L}/u.test(clause) && !/^(?:请)?(?:联系|联络|邮件)$/u.test(clause));
  return Array.from(summary.join("；")).slice(0, 1200).join("");
}

type Feedback = {
  id: string; version: number; evidence_payload: string; round_number: number; interview_type: string; title: string;
};

export async function prepareRecruitmentEvidence(
  db: D1Database, scope: TenantScope, applicationId: string, employeeId: string, now: string,
) {
  const { results } = await db.prepare(`WITH feedback AS (
    SELECT f.id,f.version,f.evidence_payload,i.round_number,i.interview_type,i.title,
      row_number() OVER (PARTITION BY f.interview_id,lower(f.reviewer_username)
        ORDER BY f.version DESC,f.submitted_at DESC,f.id) AS latest
    FROM recruitment_interviews i JOIN recruitment_interview_feedback f
      ON f.account_group_id=i.account_group_id AND f.interview_id=i.id
    WHERE i.account_group_id=? AND i.application_id=? AND i.status<>'cancelled' AND f.status='submitted'
  ) SELECT id,version,evidence_payload,round_number,interview_type,title FROM feedback WHERE latest=1 ORDER BY id`)
    .bind(scope.accountGroupId, applicationId).all<Feedback>();
  return results.flatMap(row => {
    const payload = JSON.parse(row.evidence_payload) as { hrAssessment?: unknown; risks?: unknown };
    const assessment = parseHrAssessment(payload.hrAssessment);
    const hr = isHrInterview(row) || !!assessment;
    const excerpt = redactRecruitmentSummary(assessment?.weaknessesAndRisks
      ?? (typeof payload.risks === "string" ? payload.risks : ""));
    if (!excerpt) return [];
    return [db.prepare(`INSERT INTO hr_evidence_links(account_group_id,id,target_module,target_entity_id,
      source_module,source_entity_type,source_entity_id,source_version,visibility,label,summary_excerpt,created_by,created_at)
      VALUES(?,?,'probation',?,'recruitment','interview_feedback',?,?,'manager_summary',?,?,?,?)`)
      .bind(scope.accountGroupId, "probation:" + row.id, employeeId, row.id, String(row.version),
        hr ? "招聘 HR 评估关注项" : "招聘业务面待核验项", excerpt, scope.actorUsername, now)];
  });
}

type EvidenceRow = { id: string; label: string; summary_excerpt: string; visibility: string; hidden_by_hr: number };
function publicEvidence(row: EvidenceRow) {
  return { id: row.id, label: redactRecruitmentSummary(row.label), summaryExcerpt: redactRecruitmentSummary(row.summary_excerpt) };
}

export async function probationEvidence(db: D1Database, scope: TenantScope, caseId: string, hr: boolean) {
  const access = probationAccess(scope, hr ? "hr" : "manager");
  const { results } = await db.prepare(`WITH permitted AS MATERIALIZED (
    SELECT c.account_group_id,c.id FROM probation_cases c WHERE c.id=? AND (${access.sql})
  ) SELECT r.id,r.label,r.summary_excerpt,r.visibility,r.hidden_by_hr FROM hr_evidence_links r
    JOIN permitted p ON p.account_group_id=r.account_group_id AND p.id=r.target_entity_id
    WHERE r.target_module='probation' AND (? OR (r.visibility='manager_summary' AND r.hidden_by_hr=0)) ORDER BY r.created_at,r.id`)
    .bind(caseId, ...access.bindings, Number(hr)).all<EvidenceRow>();
  return results.map(row => ({
    ...publicEvidence(row),
    ...(hr ? { visibility: row.visibility, hiddenByHr: Boolean(row.hidden_by_hr) } : {}),
  }));
}

export async function updateHrEvidence(db: D1Database, scope: TenantScope, id: string, input: unknown) {
  if (!hasCapability(scope.effectiveRole, "probation.hr.manage")
    && !hasCapability(scope.effectiveRole, "recruitment.workbench.operate")) throw expectedHttpError("access_denied");
  if (!id || id.length > 200 || !input || typeof input !== "object" || Array.isArray(input))
    throw expectedHttpError("invalid_request");
  const { hiddenByHr, summaryExcerpt } = input as Record<string, unknown>;
  if ((hiddenByHr === undefined && summaryExcerpt === undefined)
    || (hiddenByHr !== undefined && typeof hiddenByHr !== "boolean")
    || (summaryExcerpt !== undefined && (typeof summaryExcerpt !== "string" || summaryExcerpt.length > 8000)))
    throw expectedHttpError("invalid_request");
  const excerpt = typeof summaryExcerpt === "string" ? redactRecruitmentSummary(summaryExcerpt) : null;
  if (excerpt === "") throw expectedHttpError("invalid_request");
  const [result] = await runTenantTransaction(db, scope, [db.prepare(`UPDATE hr_evidence_links
    SET hidden_by_hr=coalesce(?,hidden_by_hr),summary_excerpt=coalesce(?,summary_excerpt)
    WHERE account_group_id=? AND id=? RETURNING id,label,summary_excerpt,visibility,hidden_by_hr`)
    .bind(hiddenByHr === undefined ? null : Number(hiddenByHr), excerpt, scope.accountGroupId, id)]);
  const row = result.results[0] as EvidenceRow | undefined;
  if (!row) throw expectedHttpError("resource_not_found");
  return { ...publicEvidence(row), visibility: row.visibility, hiddenByHr: Boolean(row.hidden_by_hr) };
}
