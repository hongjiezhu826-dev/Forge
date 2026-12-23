import { companyKey, workFactsFromProfile } from "../../lib/recruitment/candidateWorkHistory";

type Experience = {
  companyName: string;
  companyId?: string;
  jobTitle?: string;
  startYm?: string;
  endYm?: string;
  isCurrent?: boolean;
};

type ExperienceSource = {
  candidateId: string;
  sourceKind: "resume_confirmed" | "intake" | "mail_parsed" | "sourcing" | "manual";
  sourceDocId?: string;
  profile?: Record<string, unknown>;
  resumeText?: string;
  experiences?: readonly Experience[];
  updatedAt: string;
};

function yearMonth(value = "") {
  const match = /^(\d{4})(?:[年./-](\d{1,2})(?:[月./-]\d{0,2})?)?年?$/u.exec(value.trim());
  if (!match || (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 12))) return "";
  return match[2] ? `${match[1]}-${match[2].padStart(2, "0")}` : match[1];
}

/** Refresh only this source's evidence, leaving other documents and sourcing history intact. */
export function buildCandidateWorkExperienceStatements(db: D1Database, accountGroupId: string, source: ExperienceSource) {
  const { candidateId, sourceKind, updatedAt, sourceDocId = "" } = source;
  const profile = { ...source.profile, ...(source.resumeText === undefined ? {} : { resumeText: source.resumeText }) };
  const facts = workFactsFromProfile(profile, sourceKind === "intake").map(fact => ({
    companyName: fact.company,
    jobTitle: fact.role,
    startYm: fact.start,
    endYm: fact.end,
    isCurrent: fact.current || /至今|现在|present|current/i.test(fact.end || fact.period || ""),
  }));
  const rows = new Map<string, [string, string, string, string, string, string, string, number]>();
  for (const experience of [...facts, ...(source.experiences ?? [])] as Experience[]) {
    const company = experience.companyName.trim();
    const key = companyKey(company);
    const title = experience.jobTitle?.trim() ?? "";
    if (key.length < 2 || company.length > 180 || title.length > 240 || /@|手机号|联系电话|微信号|\d{7,}/u.test(company + title)) continue;
    const start = yearMonth(experience.startYm), end = yearMonth(experience.endYm);
    rows.set(JSON.stringify([key, title, start, end]), [crypto.randomUUID(), experience.companyId ?? "", company, key, title, start, end, Number(experience.isCurrent === true)]);
  }
  const remove = db.prepare(`DELETE FROM candidate_work_experiences
    WHERE account_group_id=? AND candidate_id=? AND source_kind=? AND source_doc_id=?`)
    .bind(accountGroupId, candidateId, sourceKind, sourceDocId);
  if (!rows.size) return [remove];
  return [remove, db.prepare(`INSERT INTO candidate_work_experiences
    (account_group_id,id,candidate_id,company_id,company_name,normalized_company_key,job_title,start_ym,end_ym,is_current,source_kind,source_doc_id,updated_at)
    SELECT ?1,work.value->>0,?2,
      coalesce(nullif(work.value->>1,''),company.id,''),work.value->>2,work.value->>3,work.value->>4,
      work.value->>5,work.value->>6,work.value->>7,?3,?4,?5
    FROM json_each(?6) work LEFT JOIN shared_target_companies company ON company.account_group_id=?1
      AND company.normalized_company_key=work.value->>3`)
    .bind(accountGroupId, candidateId, sourceKind, sourceDocId, updatedAt, JSON.stringify([...rows.values()]))];
}
