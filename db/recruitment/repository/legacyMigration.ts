import { recruitmentTenant } from "../tenancy";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import type { RecruitmentActor } from "../types";
import { refreshCandidateIdentityKeys } from "../candidateIdentityKeys";

type Row = Record<string, unknown>;

type LegacyMigrationDependencies = {
  ready: () => Promise<D1Database>;
  hasOwnerPermissions: (role: RecruitmentActor["role"]) => boolean;
  id: (prefix: string) => string;
  now: () => string;
  text: (value: unknown, max?: number) => string;
  integer: (value: unknown, fallback?: number, min?: number, max?: number) => number;
  decimal: (value: unknown, fallback?: number, min?: number, max?: number, precision?: number) => number;
  object: (value: unknown) => Row;
  array: (value: unknown) => unknown[];
  parse: (value: unknown, fallback?: unknown) => unknown;
  json: (value: unknown, max?: number) => string;
  digest: (value: string) => Promise<string>;
  audit: (database: D1Database, actor: RecruitmentActor, action: string, entityType: string, entityId: string, before: unknown, after: unknown, metadata?: unknown) => Promise<void>;
};

/** Private, idempotent importer for the 7.x recruitment library records. */
export function createRecruitmentLegacyMigrationRepository(dependencies: LegacyMigrationDependencies) {

  return {
    async migrateLegacyRecruitment(actor: RecruitmentActor, database?: D1Database) {
      if (!dependencies.hasOwnerPermissions(actor.role)) throw expectedHttpError("access_denied");
      database ??= await dependencies.ready();
      const scope = await recruitmentTenant(database, actor);
      const group = scope.accountGroupId;
      const statements: D1PreparedStatement[] = [];
      const requiredChanges: number[] = [];
      const queue = (statement: D1PreparedStatement) => { requiredChanges.push(statements.length); statements.push(statement); };
      const sourceSql = `SELECT json_group_array(json_object('id',id,'user',username,'kind',kind,'title',title,'summary',summary,
        'status',status,'links',linked_job_ids,'payload',payload,'created',created_at,'updated',updated_at)) AS snapshot
        FROM (SELECT * FROM recruitment_library_records WHERE account_group_id=?1 AND kind IN ('job','talent','talent-map') ORDER BY id)`;
      const source = await database.prepare(sourceSql).bind(group).first<{ snapshot: string }>();
  const legacyTarget = async (database: D1Database, legacyType: string, legacyId: string, targetType: string) => {
    const row = await database.prepare("SELECT target_id FROM recruitment_legacy_id_map WHERE recruitment_legacy_id_map.account_group_id=?1 AND ( legacy_type=?2 AND legacy_id=?3 AND target_type=?4) ").bind(group,legacyType, legacyId, targetType).first<{ target_id: string }>();
    if (row?.target_id) return row.target_id;
    const table = targetType === "candidate" ? "recruitment_candidates" : targetType === "requisition" ? "recruitment_requisitions" : null;
    if (!table) return "";
    const projected = await database.prepare("SELECT id FROM " + table + " WHERE account_group_id=? AND legacy_id=?").bind(group, legacyId).first<{id: string}>();
    if (!projected) return "";
    await insertLegacyMap(database, runId, legacyType, legacyId, targetType, projected.id, await dependencies.digest(legacyId), {});
    return projected.id;
  };
  const insertLegacyMap = async (database: D1Database, runId: string, legacyType: string, legacyId: string, targetType: string, targetId: string, sourceHash: string, relationshipSnapshot: unknown) => {
    queue(database.prepare("INSERT INTO recruitment_legacy_id_map(account_group_id,id,legacy_type,legacy_id,target_type,target_id,source_hash,relationship_snapshot,migration_run_id,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
      .bind(group,dependencies.id("LMP"), legacyType, legacyId, targetType, targetId, sourceHash, dependencies.json(relationshipSnapshot), runId, dependencies.now()));
  };


      const runId = dependencies.id("MIG"); const startedAt = dependencies.now();
      const previousRuns = await database.prepare(`SELECT count(*) total,count(CASE WHEN status='running' THEN 1 END) running
        FROM recruitment_migration_runs WHERE account_group_id=?`).bind(group).first<{ total: number; running: number }>();
      if (previousRuns!.running) throw expectedHttpError("state_conflict");
      const [jobs, talents, mails] = await Promise.all([
        database.prepare("SELECT * FROM recruitment_library_records WHERE recruitment_library_records.account_group_id=?1 AND ( kind='job') ").bind(group).all<Row>(),
        database.prepare("SELECT * FROM recruitment_library_records WHERE recruitment_library_records.account_group_id=?1 AND ( kind IN ('talent','talent-map')) ").bind(group).all<Row>(),
        database.prepare("SELECT count(*) AS count FROM recruitment_mail_inbox WHERE recruitment_mail_inbox.account_group_id=?1 ").bind(group).first<{ count: number }>(),
      ]);
      const talentRows = talents.results ?? []; const jobRows = jobs.results ?? [];
      const linkCount = talentRows.reduce((total, row) => total + dependencies.array(dependencies.parse(row.linked_job_ids, [])).filter((item) => typeof item === "string").length, 0);
      queue(database.prepare("INSERT INTO recruitment_migration_runs(account_group_id,id,status,job_count_before,talent_count_before,link_count_before,mail_count_before,started_by,started_at) VALUES(?1,?2,'running',?3,?4,?5,?6,?7,?8)")
        .bind(group,runId, jobRows.length, talentRows.length, linkCount, Number(mails?.count ?? 0), actor.username, startedAt));
        const jobMap = new Map<string, string>(); const candidateMap = new Map<string, string>();
        for (const row of jobRows) {
          const legacyId = String(row.id); const existing = await legacyTarget(database, "job", legacyId, "requisition");
          if (existing) { jobMap.set(legacyId, existing); continue; }
          const requisitionId = dependencies.id("REQ"); const payload = dependencies.object(dependencies.parse(row.payload)); const createdAt = String(row.created_at || startedAt); const updatedAt = String(row.updated_at || createdAt);
          const migratedBusinessUnit = dependencies.text(payload.businessUnit, 120) || "未分配"; const migratedDepartment = dependencies.text(payload.department, 120) || migratedBusinessUnit; const migratedBusinessReason = dependencies.text(payload.businessReason, 6_000) || dependencies.text(row.summary, 6_000);
          queue(database.prepare("INSERT INTO recruitment_requisitions(account_group_id,id,legacy_id,title,business_unit,department,status,headcount,reason,business_reason,job_profile_payload,hrbp_username,approved_by,approved_at,version,created_by,deleted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,1,?15,'',?16,?17)")
            .bind(group,requisitionId, legacyId, dependencies.text(row.title, 240) || "旧岗位", migratedBusinessUnit, migratedDepartment, String(row.status) === "archived" ? "closed" : "open", dependencies.integer(payload.headcount, 1, 1, 10_000), migratedBusinessReason, migratedBusinessReason, dependencies.json(payload), String(row.username || actor.username), actor.username, createdAt, String(row.username || actor.username), createdAt, updatedAt));
          const profileId = dependencies.id("JPV");
          queue(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,1,?4,'published',?5,?6,?7,?8)")
            .bind(group,profileId, requisitionId, dependencies.json(payload), actor.username, createdAt, String(row.username || actor.username), createdAt));
          queue(database.prepare("INSERT INTO recruitment_openings(account_group_id,id,requisition_id,profile_version_id,title,status,channels,opened_at,closed_at,created_by,version,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'[]',?7,?8,?9,1,?10,?11)")
            .bind(group,dependencies.id("OPEN"), requisitionId, profileId, dependencies.text(row.title, 240) || "旧岗位", String(row.status) === "archived" ? "closed" : "open", createdAt, String(row.status) === "archived" ? updatedAt : "", String(row.username || actor.username), createdAt, updatedAt));
          await insertLegacyMap(database, runId, "job", legacyId, "requisition", requisitionId, await dependencies.digest(dependencies.json(row)), { linkedJobIds: [] }); jobMap.set(legacyId, requisitionId);
        }
        for (const row of talentRows) {
          const legacyId = String(row.id); const existing = await legacyTarget(database, "talent", legacyId, "candidate");
          if (existing) { candidateMap.set(legacyId, existing); continue; }
          const payload = dependencies.object(dependencies.parse(row.payload)); const candidateId = dependencies.id("CAN"); const createdAt = String(row.created_at || startedAt); const updatedAt = String(row.updated_at || createdAt);
          const name = dependencies.text(row.title, 160) || "待确认候选人";
          const email = dependencies.text(payload.candidateEmail ?? payload.email, 320);
          const phone = dependencies.text(payload.candidatePhone ?? payload.phone, 80);
          const profile = dependencies.json(payload);
          queue(database.prepare("INSERT INTO recruitment_candidates(account_group_id,id,legacy_id,owner_username,name,email,phone,current_title,experience_years,education,location,summary,profile_payload,status,version,deleted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,1,'',?15,?16)")
            .bind(group,candidateId, legacyId, String(row.username || actor.username), name, email, phone, dependencies.text(payload.currentTitle, 240), payload.experienceYears === null || payload.experienceYears === undefined ? null : dependencies.decimal(payload.experienceYears, 0, 0, 80, 1), dependencies.text(payload.education, 240), dependencies.text(payload.location, 240), dependencies.text(row.summary, 6_000), profile, String(row.status) === "archived" ? "archived" : "active", createdAt, updatedAt));
          statements.push(...await refreshCandidateIdentityKeys(database, group, { id: candidateId, name, email, phone, profile_payload: profile }, createdAt));
          const links = dependencies.array(dependencies.parse(row.linked_job_ids, [])).filter((item): item is string => typeof item === "string");
          await insertLegacyMap(database, runId, "talent", legacyId, "candidate", candidateId, await dependencies.digest(dependencies.json(row)), { linkedJobIds: links }); candidateMap.set(legacyId, candidateId);
        }
        for (const row of talentRows) {
          const candidateId = candidateMap.get(String(row.id)); if (!candidateId) continue; const payload = dependencies.object(dependencies.parse(row.payload));
          for (const legacyJobId of dependencies.array(dependencies.parse(row.linked_job_ids, [])).filter((item): item is string => typeof item === "string")) {
            const requisitionId = jobMap.get(legacyJobId); if (!requisitionId) continue; const legacyApplicationId = `${row.id}:${legacyJobId}`;
            let applicationId = await legacyTarget(database, "talent_job", legacyApplicationId, "application");
            if (!applicationId) {
              const projected = await database.prepare("SELECT id FROM recruitment_applications WHERE account_group_id=? AND candidate_id=? AND requisition_id=? AND deleted_at='' ORDER BY created_at LIMIT 1")
                .bind(group, candidateId, requisitionId).first<{id: string}>();
              if (projected) {
                applicationId = projected.id;
                await insertLegacyMap(database, runId, "talent_job", legacyApplicationId, "application", applicationId, await dependencies.digest(legacyApplicationId), { candidateId, requisitionId });
              }
            }
            if (!applicationId) {
              applicationId = dependencies.id("APP"); const createdAt = String(row.created_at || startedAt);
              queue(database.prepare("INSERT INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at) VALUES(?1,?2,?3,?4,?5, 'new','active','legacy-library',?6,1,'',?7,?8,?9)")
                .bind(group,applicationId, legacyApplicationId, candidateId, requisitionId, String(row.username || actor.username), String(row.username || actor.username), createdAt, String(row.updated_at || createdAt)));
              queue(database.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?1,?2,?3,'','new','旧人才库兼容迁移','',?4,?5,?6)")
                .bind(group,dependencies.id("ASE"), applicationId, actor.username, `legacy:${legacyApplicationId}`, createdAt));
              await insertLegacyMap(database, runId, "talent_job", legacyApplicationId, "application", applicationId, await dependencies.digest(legacyApplicationId), { candidateId, requisitionId });
            }
            if (payload.fitAnalysis) {
              const legacyAnalysisId = `${legacyApplicationId}:fitAnalysis`;
              if (!await legacyTarget(database, "fit_analysis", legacyAnalysisId, "analysis")) {
                const analysisId = dependencies.id("AIR"); const at = String(row.updated_at || startedAt);
                queue(database.prepare("INSERT INTO recruitment_ai_analysis_runs(account_group_id,id,legacy_id,analysis_type,subject_type,subject_id,requisition_id,application_id,model,prompt_version,schema_version,version,input_snapshot,output_snapshot,status,review_status,reviewed_by,review_note,supersedes_run_id,error_message,created_by,started_at,completed_at,updated_at) VALUES(?1,?2,?3, 'application_match','application',?4,?5,?6,'legacy-import','legacy-import','recruitment-v1',1,'{}',?7,'succeeded','accepted',?8,'旧人才库导入','','',?9,?10,?11,?12)")
                  .bind(group,analysisId, legacyAnalysisId, applicationId, requisitionId, applicationId, dependencies.json(payload.fitAnalysis), actor.username, String(row.username || actor.username), at, at, at));
                await insertLegacyMap(database, runId, "fit_analysis", legacyAnalysisId, "analysis", analysisId, await dependencies.digest(dependencies.json(payload.fitAnalysis)), { applicationId });
              }
            }
          }
        }

        queue(database.prepare(`UPDATE recruitment_migration_runs SET status='succeeded',
          requisition_count_after=(SELECT count(*) FROM recruitment_requisitions WHERE account_group_id=?1 AND deleted_at=''),
          candidate_count_after=(SELECT count(*) FROM recruitment_candidates WHERE account_group_id=?1 AND deleted_at=''),
          application_count_after=(SELECT count(*) FROM recruitment_applications WHERE account_group_id=?1 AND deleted_at=''),
          analysis_count_after=(SELECT count(*) FROM recruitment_ai_analysis_runs WHERE account_group_id=?1),
          finished_at=?2 WHERE account_group_id=?1 AND id=?3 AND status='running'`).bind(group, dependencies.now(), runId));
        queue(database.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
          SELECT ?1,?2,?3,'migrate_legacy','migration_run',id,?4,
            json_object('requisitions',requisition_count_after,'candidates',candidate_count_after,'applications',application_count_after,'analyses',analysis_count_after),'{}',?5
          FROM recruitment_migration_runs WHERE account_group_id=?1 AND id=?6 AND status='succeeded'`)
          .bind(group, dependencies.id("RAE"), actor.username, dependencies.json({ jobs: jobRows.length, talents: talentRows.length, links: linkCount, mails: Number(mails?.count || 0) }), dependencies.now(), runId));
        await runTenantTransaction(database, scope, statements, { requiredChanges, checks: [
          tenantTransactionCheck(database, `(${sourceSql})=?2`, group, source!.snapshot),
          tenantTransactionCheck(database, "(SELECT count(*) FROM recruitment_migration_runs WHERE account_group_id=?)=?", group, previousRuns!.total),
        ] });
        const result = await database.prepare("SELECT requisition_count_after,candidate_count_after,application_count_after,analysis_count_after FROM recruitment_migration_runs WHERE account_group_id=? AND id=?")
          .bind(group, runId).first<Row>();
        return { id: runId, status: "succeeded", before: { jobs: jobRows.length, talents: talentRows.length, links: linkCount, mails: Number(mails?.count || 0) },
          after: { requisitions: Number(result?.requisition_count_after || 0), candidates: Number(result?.candidate_count_after || 0),
            applications: Number(result?.application_count_after || 0), analyses: Number(result?.analysis_count_after || 0) } };
    },
  };
}
