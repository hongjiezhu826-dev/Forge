import type { MarketPerson } from "../../lib/talent/sourcingResearch";
import type { TenantScope } from "../accountGroupTypes";
import { hasRecruitmentWorkbenchAccessWithDb } from "../recruitment/policy";

import { companyIdentity, companyKey, matchesEmployer, workFactsFromProfile, type CandidateWorkFact } from "../../lib/recruitment/candidateWorkHistory";
import { candidateContactBlockedSql } from "../talentContactPolicies";

export { companyIdentity, companyKey };
type Row = Record<string, unknown>;
type Work = CandidateWorkFact;
const object = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
export const careerFacts = (profile: Row, query: string, mayReadRegistration: boolean): Work[] =>
  workFactsFromProfile(profile, mayReadRegistration).filter(job => matchesEmployer(job.company, query));

// D1 has no Unicode normalization. Use a coarse text filter; careerFacts verifies the employer afterwards.
// JSON escapes and text outside printable ASCII / unified Han may normalize to a different spelling.
function mayMentionEmployer(column:string) {
  return "(lower("+column+") LIKE ? OR instr("+column+",'\\u')>0 OR "+column+" GLOB '*[^ -~一-龿]*')";
}
export const libraryEmployerLimit=24;

export async function libraryPeopleForCompany(db: D1Database, scope: TenantScope, query: string, opts?: { deepLegacyScan?: boolean }): Promise<MarketPerson[]> {
  const stem = companyKey(query);
  if (stem.length < 2 || !await hasRecruitmentWorkbenchAccessWithDb(db, scope)) return [];
  const { results } = await db.prepare(`SELECT c.id AS candidateId,c.name,w.company_name AS company,w.job_title AS role,
      w.start_ym AS start,w.end_ym AS end,max(w.is_current) AS current
    FROM candidate_work_experiences w INDEXED BY idx_cwe_company_lookup
    JOIN recruitment_candidates c ON c.account_group_id=w.account_group_id AND c.id=w.candidate_id
    WHERE w.account_group_id=? AND w.normalized_company_key=? AND c.deleted_at='' AND c.status='active'
      AND NOT ${candidateContactBlockedSql}
    GROUP BY c.id,w.company_name,w.job_title,w.start_ym,w.end_ym
    ORDER BY c.id,w.company_name,w.start_ym,w.end_ym,w.job_title LIMIT ?`)
    .bind(scope.accountGroupId, stem, libraryEmployerLimit)
    .all<{ candidateId: string; name: string; company: string; role: string; start: string; end: string; current: number }>();
  const month = new Date().toISOString().slice(0, 7);
  const indexed: MarketPerson[] = results.filter(row => matchesEmployer(row.company, query)).map(row => {
    const { candidateId, name, company, role, start, end } = row;
    const period = [start, end].filter(Boolean).join(" 至 ");
    const former = end && (end.length === 4 ? end + "-12" : end) < month;
    return { candidateId, name, company, role, period, origin: "library",
      relationship: row.current ? "current" : former ? "former" : "worked",
      evidence: [company, role, period].filter(Boolean).join(" · ") };
  });
  if (opts?.deepLegacyScan !== true) return indexed;
  return indexed.concat(await legacyPeopleForCompany(db, scope, query));
}

async function legacyPeopleForCompany(db: D1Database, scope: TenantScope, query: string): Promise<MarketPerson[]> {
  const stem = companyKey(query);
  // The professional talent library grants tenant-wide candidate visibility; interview-only access does not grant this search.
  const hint="%"+[...stem].filter(ch=>/[a-z0-9一-龿]/u.test(ch)).slice(0,8).join("%")+"%";
  const out:MarketPerson[]=[], seenByEmployer=new Map<string, Set<string>>();
  const documentMatch="((d.extraction_status='confirmed' AND "+mayMentionEmployer("d.confirmed_fields")+") OR (d.document_type='resume' AND "+mayMentionEmployer("d.extracted_text")+"))";
  let cursor="";
  for (;;) {
    const rows=(await db.prepare(`SELECT c.id,c.name,c.profile_payload,c.current_title FROM recruitment_candidates c
      WHERE c.account_group_id=? AND c.id>? AND c.deleted_at='' AND c.status='active'
      AND (${mayMentionEmployer("c.profile_payload")} OR EXISTS (SELECT 1 FROM recruitment_documents d WHERE d.account_group_id=c.account_group_id
        AND d.entity_type='candidate' AND d.entity_id=c.id AND d.deleted_at='' AND ${documentMatch}))
      AND NOT EXISTS (SELECT 1 FROM candidate_work_experiences w WHERE w.account_group_id=c.account_group_id AND w.candidate_id=c.id)
      AND NOT ${candidateContactBlockedSql}
      ORDER BY c.id LIMIT 60`)
      .bind(scope.accountGroupId,cursor,hint,hint,hint).all<{id:string;name:string;profile_payload:string;current_title:string}>()).results;
    if(!rows.length) break;
    cursor=rows[rows.length-1].id;
    const documents=(await db.prepare(`SELECT d.entity_id,d.extraction_status,d.confirmed_fields,d.document_type,d.extracted_text FROM recruitment_documents d
      WHERE d.account_group_id=? AND d.entity_type='candidate' AND d.entity_id IN (SELECT value FROM json_each(?)) AND d.deleted_at='' AND ${documentMatch}`)
      .bind(scope.accountGroupId,JSON.stringify(rows.map(row=>row.id)),hint,hint).all<{entity_id:string;extraction_status:string;confirmed_fields:string;document_type:string;extracted_text:string}>()).results;
    const extracted=new Map<string,Work[]>();
    for(const doc of documents){
      let confirmed:Row={};
      if(doc.extraction_status==="confirmed"){try{confirmed=object(JSON.parse(doc.confirmed_fields));}catch{/* Older documents may have no structured fields. */}}
      const facts=careerFacts({...confirmed,resumeText:doc.document_type==="resume" ? doc.extracted_text : ""},query,false);
      extracted.set(doc.entity_id,[...(extracted.get(doc.entity_id) || []),...facts]);
    }
    for(const row of rows) {
      let profile:Row={};
      try {profile=object(JSON.parse(row.profile_payload));} catch {/* The candidate may still have a verified résumé document. */}
      const facts=careerFacts({...profile,currentTitle:row.current_title || profile.currentTitle},query,true);
      for(const job of facts.concat(extracted.get(row.id) || [])) {
        if(job.role.length>95 || job.company.length>180 || /@|手机号|联系电话|微信号|\d{7,}/u.test(job.role+job.company)) continue;
        const period=job.period || [job.start,job.end].filter(Boolean).join(" 至 ");
        const identity=companyIdentity(job.company);
        const seen=seenByEmployer.get(identity) ?? new Set<string>();
        const key=[row.id,job.role,period].join("|");
        if(seen.size>=libraryEmployerLimit || seen.has(key)) continue;
        seenByEmployer.set(identity,seen);
        seen.add(key);
        const current=job.current || /至今|现在|present|current/i.test(job.end || period || "");
        const until=(job.end||"").match(/^\s*((?:19|20)\d\d)(?:[年./-](\d{1,2}))?/);
        const former=until && Number(until[1])*12+(until[2]?Number(until[2]):12)<new Date().getUTCFullYear()*12+new Date().getUTCMonth()+1;
        out.push({origin:"library",candidateId:row.id,name:row.name,company:job.company,role:job.role,period,
          relationship:current?"current":former?"former":"worked",evidence:[job.company,job.role,period].filter(Boolean).join(" · ")});
      }
    }
    if(rows.length<60) break;
  }
  return out;
}
