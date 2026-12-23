import { env } from "cloudflare:workers";

import type {
  KnowledgeKind,
  KnowledgeVisibility,
} from "../app/knowledge/knowledgeSeeds";
import type { ForgeRouteCode, ForgeSkillSurface } from "../app/ai/forgeSkillTypes";
import type { UserRole } from "../app/auth/singleUserAuth";
import { hasOwnerPermissions } from "../app/auth/roles";
import { storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { knowledgeReadPredicate, knowledgeScope, type KnowledgeActor } from "./knowledgeTenancy";
import { projectScope, projectAccessCheck, projectAccessPredicate } from "./projectTenancy";
import { tenantMutationGuard, tenantObjectKey } from "./tenantScope";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";

type CandidateStatus = "pending" | "approved" | "rejected";
export type FeedbackAdoption = "adopted" | "modified" | "rejected";

export type KnowledgeProposal = {
  kind: KnowledgeKind;
  title: string;
  domain: string;
  summary: string;
  reuse: string;
  boundary: string;
  evidenceGrade: "E3" | "E4";
  visibility: KnowledgeVisibility;
  reviewDue: string;
  sourceAnchor: string;
  tags: string[];
};

type KnowledgeCandidateRow = {
  id: string;
  source_name: string;
  source_object_key: string;
  source_type: string;
  source_size: number;
  source_locations: string;
  submitted_by: string;
  kind: string;
  title: string;
  domain: string;
  summary: string;
  reuse_rule: string;
  boundary: string;
  evidence_grade: string;
  visibility: string;
  review_due: string;
  source_anchor: string;
  tags: string;
  status: string;
  extraction_mode: string;
  created_at: string;
  reviewed_at: string;
  reviewer: string;
  review_note: string;
  library_scope: string;
};

type UsageRow = {
  knowledge_ids: string;
};

type FeedbackRow = {
  id: string;
  project_id: string;
  project_name: string;
  username: string;
  adoption: string;
  change_summary: string;
  outcome: string;
  outcome_signal: string;
  knowledge_ids: string;
  created_at: string;
};

export type KnowledgeCandidate = KnowledgeProposal & {
  id: string;
  sourceName: string;
  sourceObjectKey: string;
  sourceType: string;
  sourceSize: number;
  sourceLocations: string[];
  submittedBy: string;
  status: CandidateStatus;
  extractionMode: "ai" | "fallback";
  createdAt: string;
  reviewedAt: string;
  reviewer: string;
  reviewNote: string;
  libraryScope: "personal" | "shared";
};

export type ProjectFeedbackRecord = {
  id: string;
  projectId: string;
  projectName: string;
  username: string;
  adoption: FeedbackAdoption;
  changeSummary: string;
  outcome: string;
  outcomeSignal: string;
  knowledgeIds: string[];
  createdAt: string;
};

function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function fromCandidateRow(row: KnowledgeCandidateRow): KnowledgeCandidate {
  const kind: KnowledgeKind =
    row.kind === "case" || row.kind === "method" ? row.kind : "background";
  return {
    id: row.id,
    sourceName: row.source_name,
    sourceObjectKey: row.source_object_key,
    sourceType: row.source_type,
    sourceSize: row.source_size,
    sourceLocations: parseStringArray(row.source_locations),
    submittedBy: row.submitted_by,
    kind,
    title: row.title,
    domain: row.domain,
    summary: row.summary,
    reuse: row.reuse_rule,
    boundary: row.boundary,
    evidenceGrade: row.evidence_grade === "E4" ? "E4" : "E3",
    visibility:
      row.visibility === "owner" || row.visibility === "personal"
        ? row.visibility
        : "members",
    reviewDue: row.review_due,
    sourceAnchor: row.source_anchor,
    tags: parseStringArray(row.tags),
    status:
      row.status === "approved" || row.status === "rejected"
        ? row.status
        : "pending",
    extractionMode: row.extraction_mode === "ai" ? "ai" : "fallback",
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewer: row.reviewer,
    reviewNote: row.review_note,
    libraryScope: row.library_scope === "personal" ? "personal" : "shared",
  };
}

function fromFeedbackRow(row: FeedbackRow): ProjectFeedbackRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name,
    username: row.username,
    adoption:
      row.adoption === "adopted" || row.adoption === "modified"
        ? row.adoption
        : "rejected",
    changeSummary: row.change_summary,
    outcome: row.outcome,
    outcomeSignal: row.outcome_signal,
    knowledgeIds: parseStringArray(row.knowledge_ids),
    createdAt: row.created_at,
  };
}

function candidateAccess(scope: TenantScope) {
  return { sql: `c.account_group_id=? AND ?<>'visitor' AND (?=1 OR lower(c.submitted_by)=lower(?) OR (c.library_scope='shared' AND ?=1))`,
    bindings: [scope.accountGroupId, scope.effectiveRole, scope.platformRole === "platform_owner" ? 1 : 0, scope.actorUsername, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0] };
}

function candidateReviewAccess(scope: TenantScope) {
  return { sql: `c.account_group_id=? AND ?<>'visitor' AND (?=1 OR (c.library_scope='personal' AND lower(c.submitted_by)=lower(?))
    OR (c.library_scope='shared' AND ?=1))`, bindings: [scope.accountGroupId, scope.effectiveRole, scope.platformRole === "platform_owner" ? 1 : 0,
    scope.actorUsername, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0] };
}

/** New uploads are actor-scoped; reusing an existing original requires its canonical metadata. */
function candidateSourcePredicate(scope: TenantScope, key: string) {
  if (!key) return { sql: "1=1", bindings: [] as unknown[] };
  if (!storedObjectBelongsToGroup(scope.accountGroupId, key)) throw expectedHttpError("access_denied");
  const ownPrefix = `${tenantObjectKey(scope, `knowledge-intake/${scope.actorUserId}`)}/`;
  const candidate = candidateAccess(scope);
  const project = projectAccessPredicate(scope);
  const management = projectAccessPredicate(scope, true);
  return { sql: `(?=1 OR EXISTS(SELECT 1 FROM knowledge_candidates c WHERE c.source_object_key=? AND ${candidate.sql})
    OR EXISTS(SELECT 1 FROM project_deliverables d JOIN project_hubs p ON p.account_group_id=d.account_group_id AND p.id=d.project_id
      JOIN forge_action_items t ON t.account_group_id=d.account_group_id AND t.id=d.task_id AND t.project_id=d.project_id AND t.deleted_at=''
      WHERE d.account_group_id=? AND d.source_object_key=? AND p.deleted_at='' AND ${project.sql}
        AND (d.visibility='project' OR ${management.sql})))`,
  bindings: [key.startsWith(ownPrefix) ? 1 : 0, key, ...candidate.bindings, scope.accountGroupId, key, ...project.bindings, ...management.bindings] };
}

type CandidateInput = {
  accountGroup?: AccountGroupContext; sourceName: string; sourceObjectKey: string; sourceType: string; sourceSize: number; sourceLocations: string[];
  submittedBy: string; libraryScope: "personal" | "shared"; extractionMode: "ai" | "fallback"; proposals: KnowledgeProposal[];
};

export async function createKnowledgeCandidates(input: CandidateInput) {
  const db = getD1();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.submittedBy, input.accountGroup);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  if (!["shared", "personal"].includes(input.libraryScope) || !input.proposals.length) throw expectedHttpError("invalid_request");
  const source = candidateSourcePredicate(scope, input.sourceObjectKey);
  if (!await db.prepare(`SELECT 1 WHERE ${source.sql}`).bind(...source.bindings).first()) throw expectedHttpError("resource_not_found");
  const now = new Date().toISOString();
  const created = input.proposals.slice(0, 3).map((proposal): KnowledgeCandidate => ({
    ...proposal, id: `KC-${crypto.randomUUID()}`, sourceName: input.sourceName, sourceObjectKey: input.sourceObjectKey, sourceType: input.sourceType,
    sourceSize: input.sourceSize, sourceLocations: input.sourceLocations, submittedBy: scope.actorUsername, status: "pending", extractionMode: input.extractionMode,
    createdAt: now, reviewedAt: "", reviewer: "", reviewNote: "", libraryScope: input.libraryScope,
  }));
  const statements = created.map((candidate) => db.prepare(`INSERT INTO knowledge_candidates
    (account_group_id,id,source_name,source_object_key,source_type,source_size,source_locations,submitted_by,kind,title,domain,summary,reuse_rule,boundary,
     evidence_grade,visibility,review_due,source_anchor,tags,status,extraction_mode,created_at,reviewed_at,reviewer,review_note,library_scope)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,'','','',?)`)
    .bind(scope.accountGroupId, candidate.id, candidate.sourceName, candidate.sourceObjectKey, candidate.sourceType, candidate.sourceSize,
      JSON.stringify(candidate.sourceLocations), candidate.submittedBy, candidate.kind, candidate.title, candidate.domain, candidate.summary,
      candidate.reuse, candidate.boundary, candidate.evidenceGrade, candidate.visibility, candidate.reviewDue, candidate.sourceAnchor,
      JSON.stringify(candidate.tags), candidate.extractionMode, now, candidate.libraryScope));
  await runTenantTransaction(db, scope, statements, { requiredChanges: statements.map((_, index) => index),
    checks: [tenantTransactionCheck(db, source.sql, ...source.bindings), ...(input.sourceObjectKey ? [tenantObjectKeyReferenceCheck(db, scope, input.sourceObjectKey)] : [])] });
  return created;
}

export async function hasRecentKnowledgeUpload(input: Pick<CandidateInput, "accountGroup" | "sourceName" | "sourceSize" | "submittedBy" | "libraryScope">) {
  const db = getD1();
  if (!db) return false;
  const scope = await projectScope(db, input.submittedBy, input.accountGroup);
  const row = await db.prepare(`SELECT 1 FROM knowledge_candidates WHERE account_group_id=? AND lower(submitted_by)=lower(?)
    AND source_name=? AND source_size=? AND library_scope=? AND created_at>=? LIMIT 1`)
    .bind(scope.accountGroupId, scope.actorUsername, input.sourceName, input.sourceSize, input.libraryScope, new Date(Date.now() - 600_000).toISOString()).first();
  return Boolean(row);
}

export async function listKnowledgeCandidates(actor: KnowledgeActor) {
  const db = getD1();
  if (!db) return [] as KnowledgeCandidate[];
  const scope = await knowledgeScope(db, actor);
  const access = candidateAccess(scope);
  const guard = tenantMutationGuard(scope);
  const result = await db.prepare(`SELECT c.* FROM knowledge_candidates c WHERE ${access.sql} AND ${guard.sql} AND c.library_scope='shared'
    ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END,c.created_at DESC LIMIT 80`)
    .bind(...access.bindings, ...guard.bindings).all<KnowledgeCandidateRow>();
  return (result.results ?? []).filter((row) => !row.source_object_key || storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key)).map(fromCandidateRow);
}

export async function getKnowledgeCandidateById(id: string, actor?: KnowledgeActor) {
  const db = getD1();
  if (!db) return null;
  const scope = await knowledgeScope(db, actor);
  const access = candidateAccess(scope);
  const guard = tenantMutationGuard(scope);
  const row = await db.prepare(`SELECT c.* FROM knowledge_candidates c WHERE c.id=? AND ${access.sql} AND ${guard.sql}`)
    .bind(id, ...access.bindings, ...guard.bindings).first<KnowledgeCandidateRow>();
  return row && (!row.source_object_key || storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key)) ? fromCandidateRow(row) : null;
}

export async function getActiveSharedCandidateBySourceAnchor(input: { accountGroup?: AccountGroupContext; sourceAnchor: string; submittedBy: string }) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, input.submittedBy, input.accountGroup);
  const row = await db.prepare(`SELECT * FROM knowledge_candidates WHERE account_group_id=? AND source_anchor=? AND lower(submitted_by)=lower(?)
    AND library_scope='shared' AND status<>'rejected' ORDER BY created_at DESC LIMIT 1`)
    .bind(scope.accountGroupId, input.sourceAnchor, scope.actorUsername).first<KnowledgeCandidateRow>();
  return row ? fromCandidateRow(row) : null;
}

function knowledgeIdForCandidate(candidate: KnowledgeCandidate, legacy = false) {
  const prefix = candidate.kind === "background" ? "LAB-BG" : candidate.kind === "method" ? "LAB-M" : "LAB-C";
  return `${prefix}-${legacy ? candidate.id.slice(-8).toUpperCase() : candidate.id.replace(/^KC-/, "").toUpperCase()}`;
}

function candidateLibraryInsert(db: D1Database, scope: TenantScope, candidate: KnowledgeCandidate, now: string) {
  return db.prepare(`INSERT INTO knowledge_items
    (account_group_id,id,pack_id,kind,title,domain,summary,reuse_rule,boundary,evidence_grade,visibility,status,review_due,source_ref,tags,seed_version,owner_username,updated_at)
    VALUES(?,?,'lab',?,?,?,?,?,?,?,?,'approved',?,?,?,?,?,?)`)
    .bind(scope.accountGroupId, knowledgeIdForCandidate(candidate), candidate.kind, candidate.title, candidate.domain, candidate.summary, candidate.reuse,
      candidate.boundary, candidate.evidenceGrade, candidate.libraryScope === "personal" ? "personal" : "members", candidate.reviewDue,
      candidate.sourceAnchor, JSON.stringify(candidate.tags), `candidate:${candidate.id}`, candidate.libraryScope === "personal" ? candidate.submittedBy : "", now);
}

export async function reviewKnowledgeCandidate(input: { accountGroup?: AccountGroupContext; id: string; decision: "approved" | "rejected"; reviewer: string; reviewNote: string; personalOwner?: string }) {
  const db = getD1();
  if (!db) return null;
  const scope = await projectScope(db, input.reviewer, input.accountGroup);
  if (!["approved", "rejected"].includes(input.decision)) throw expectedHttpError("invalid_request");
  const access = candidateReviewAccess(scope);
  const row = await db.prepare(`SELECT c.* FROM knowledge_candidates c WHERE c.id=? AND ${access.sql}`)
    .bind(input.id, ...access.bindings).first<KnowledgeCandidateRow>();
  if (!row || (row.source_object_key && !storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key))) return null;
  const candidate = fromCandidateRow(row);
  if (candidate.status !== "pending") return candidate;
  const now = new Date().toISOString();
  const update = db.prepare(`UPDATE knowledge_candidates SET status=?,reviewed_at=?,reviewer=?,review_note=?
    WHERE account_group_id=? AND id=? AND status='pending'`)
    .bind(input.decision, now, scope.actorUsername, input.reviewNote, scope.accountGroupId, candidate.id);
  const statements = input.decision === "approved" ? [candidateLibraryInsert(db, scope, candidate, now), update] : [update];
  await runTenantTransaction(db, scope, statements, { requiredChanges: statements.map((_, index) => index),
    checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM knowledge_candidates c WHERE c.id=? AND c.status='pending' AND ${access.sql})`, candidate.id, ...access.bindings)] });
  return { ...candidate, status: input.decision, reviewedAt: now, reviewer: scope.actorUsername, reviewNote: input.reviewNote };
}

/** Repair only genuinely missing approved copies. Never overwrite edits, pauses or tombstones. */
export async function reconcileApprovedSharedCandidates(actor?: KnowledgeActor) {
  const db = getD1();
  if (!db) return 0;
  const scope = await knowledgeScope(db, actor);
  if (!hasOwnerPermissions(scope.effectiveRole)) return 0;
  const rows = await db.prepare(`SELECT c.* FROM knowledge_candidates c WHERE c.account_group_id=? AND c.status='approved' AND c.library_scope='shared'
    AND NOT EXISTS(SELECT 1 FROM knowledge_items k WHERE k.account_group_id=c.account_group_id AND k.seed_version='candidate:'||c.id)
    ORDER BY c.reviewed_at LIMIT 80`).bind(scope.accountGroupId).all<KnowledgeCandidateRow>();
  let count = 0;
  for (const row of rows.results ?? []) {
    const candidate = fromCandidateRow(row);
    const ids = [knowledgeIdForCandidate(candidate), knowledgeIdForCandidate(candidate, true)];
    const missing = `NOT EXISTS(SELECT 1 FROM knowledge_items k WHERE k.account_group_id=? AND k.seed_version=?)
      AND NOT EXISTS(SELECT 1 FROM knowledge_item_tombstones z WHERE z.account_group_id=? AND z.id IN (?,?))`;
    const bindings = [scope.accountGroupId, `candidate:${candidate.id}`, scope.accountGroupId, ...ids];
    if (!await db.prepare(`SELECT 1 WHERE ${missing}`).bind(...bindings).first()) continue;
    if (row.source_object_key && !storedObjectBelongsToGroup(scope.accountGroupId, row.source_object_key)) continue;
    await runTenantTransaction(db, scope, [candidateLibraryInsert(db, scope, candidate, new Date().toISOString())], { requiredChanges: [0],
      checks: [tenantTransactionCheck(db, missing, ...bindings), tenantTransactionCheck(db,
        "EXISTS(SELECT 1 FROM knowledge_candidates WHERE account_group_id=? AND id=? AND status='approved' AND library_scope='shared' AND reviewed_at=?)",
        scope.accountGroupId, candidate.id, row.reviewed_at)] });
    count++;
  }
  return count;
}

async function knowledgeReferenceChecks(db: D1Database, scope: TenantScope, ids: string[]) {
  const access = knowledgeReadPredicate(scope);
  const checks: D1PreparedStatement[] = [];
  for (const id of [...new Set(ids)].slice(0, 40)) {
    const predicate = `EXISTS(SELECT 1 FROM knowledge_items k WHERE k.id=? AND ${access.sql})`;
    if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(id, ...access.bindings).first()) throw expectedHttpError("resource_not_found");
    checks.push(tenantTransactionCheck(db, predicate, id, ...access.bindings));
  }
  if (ids.length > 40) throw expectedHttpError("invalid_request");
  return checks;
}

export async function recordKnowledgeUsage(input: { accountGroup?: AccountGroupContext; username: string; role: UserRole; surface: ForgeSkillSurface; phase: string; route: ForgeRouteCode; projectId: string; knowledgeIds: string[] }) {
  const db = getD1();
  if (!db) return;
  try {
    const scope = await knowledgeScope(db, input);
    const checks = await knowledgeReferenceChecks(db, scope, input.knowledgeIds);
    // Some historical callers used recruitment subject IDs here. Only canonical projects become project references.
    const access = projectAccessPredicate(scope);
    const projectId = input.projectId && await db.prepare(`SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`)
      .bind(scope.accountGroupId, input.projectId, ...access.bindings).first() ? input.projectId : "";
    if (projectId) checks.push(projectAccessCheck(db, scope, projectId));
    await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO knowledge_usage_events(account_group_id,id,username,role,surface,phase,route,project_id,knowledge_ids,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, scope.effectiveRole, input.surface,
        input.phase, input.route, projectId, JSON.stringify(input.knowledgeIds), new Date().toISOString())], { checks, requiredChanges: [0] });
  } catch {
    // Optional analytics must neither block AI nor write after an authorization failure.
  }
}

export async function createProjectFeedback(input: Omit<ProjectFeedbackRecord, "id" | "createdAt"> & { accountGroup?: AccountGroupContext }) {
  const db = getD1();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.username, input.accountGroup);
  if (scope.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  if (!["adopted", "modified", "rejected"].includes(input.adoption)) throw expectedHttpError("invalid_request");
  const checks = await knowledgeReferenceChecks(db, scope, input.knowledgeIds);
  let projectName = input.projectName;
  if (input.projectId && !/^manual-[0-9a-f-]{36}$/i.test(input.projectId)) {
    const access = projectAccessPredicate(scope);
    const project = await db.prepare(`SELECT p.name FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND ${access.sql}`)
      .bind(scope.accountGroupId, input.projectId, ...access.bindings).first<{ name: string }>();
    if (!project) throw expectedHttpError("resource_not_found");
    projectName = project.name;
    checks.push(projectAccessCheck(db, scope, input.projectId));
  }
  const record: ProjectFeedbackRecord = { id: crypto.randomUUID(), projectId: input.projectId, projectName, username: scope.actorUsername,
    adoption: input.adoption, changeSummary: input.changeSummary, outcome: input.outcome, outcomeSignal: input.outcomeSignal,
    knowledgeIds: input.knowledgeIds, createdAt: new Date().toISOString() };
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO project_feedback(account_group_id,id,project_id,project_name,username,adoption,change_summary,outcome,outcome_signal,knowledge_ids,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, record.id, record.projectId, record.projectName, record.username,
      record.adoption, record.changeSummary, record.outcome, record.outcomeSignal, JSON.stringify(record.knowledgeIds), record.createdAt)], { checks, requiredChanges: [0] });
  return record;
}

export async function listProjectFeedback(limit = 30, actor?: KnowledgeActor) {
  const db = getD1();
  if (!db) return [] as ProjectFeedbackRecord[];
  const scope = await knowledgeScope(db, actor);
  if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const guard = tenantMutationGuard(scope);
  const result = await db.prepare(`SELECT f.* FROM project_feedback f WHERE f.account_group_id=? AND ${guard.sql}
    AND (f.project_id='' OR f.project_id LIKE 'manual-%' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=f.account_group_id AND p.id=f.project_id AND p.deleted_at=''))
    ORDER BY f.created_at DESC LIMIT ?`).bind(scope.accountGroupId, ...guard.bindings, Math.max(1, Math.min(100, limit))).all<FeedbackRow>();
  return (result.results ?? []).map(fromFeedbackRow);
}

export type KnowledgeMetrics = {
  totalRuns: number; runsWithKnowledge: number; backgroundHits: number; caseHits: number; methodHits: number; pendingCandidates: number;
  approvedCandidates: number; rejectedCandidates: number; feedbackTotal: number; adopted: number; modified: number; rejected: number; outcomeRecorded: number;
};

export async function getKnowledgeMetrics(actor?: KnowledgeActor): Promise<KnowledgeMetrics> {
  const db = getD1();
  const empty: KnowledgeMetrics = { totalRuns: 0, runsWithKnowledge: 0, backgroundHits: 0, caseHits: 0, methodHits: 0,
    pendingCandidates: 0, approvedCandidates: 0, rejectedCandidates: 0, feedbackTotal: 0, adopted: 0, modified: 0, rejected: 0, outcomeRecorded: 0 };
  if (!db) return empty;
  const scope = await knowledgeScope(db, actor);
  if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const guard = tenantMutationGuard(scope);
  const [usageResult, candidateResult, feedbackResult] = await Promise.all([
    db.prepare(`SELECT knowledge_ids FROM knowledge_usage_events WHERE account_group_id=? AND ${guard.sql} ORDER BY created_at DESC LIMIT 2000`)
      .bind(scope.accountGroupId, ...guard.bindings).all<UsageRow>(),
    db.prepare(`SELECT status,COUNT(*) AS count FROM knowledge_candidates WHERE account_group_id=? AND ${guard.sql} GROUP BY status`)
      .bind(scope.accountGroupId, ...guard.bindings).all<{ status: string; count: number }>(),
    db.prepare(`SELECT f.* FROM project_feedback f WHERE f.account_group_id=? AND ${guard.sql}
      AND (f.project_id='' OR f.project_id LIKE 'manual-%' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=f.account_group_id AND p.id=f.project_id AND p.deleted_at=''))
      ORDER BY f.created_at DESC LIMIT 1000`).bind(scope.accountGroupId, ...guard.bindings).all<FeedbackRow>(),
  ]);
  const usage = usageResult.results ?? [];
  empty.totalRuns = usage.length;
  for (const row of usage) {
    const ids = parseStringArray(row.knowledge_ids);
    if (ids.length) empty.runsWithKnowledge++;
    empty.backgroundHits += ids.filter((id) => id.startsWith("BT-") || id.startsWith("LAB-BG")).length;
    empty.caseHits += ids.filter((id) => /^H\d+/.test(id) || id.startsWith("LAB-C")).length;
    empty.methodHits += ids.filter((id) => /^M\d+/.test(id) || id.startsWith("LAB-M")).length;
  }
  for (const row of candidateResult.results ?? []) {
    if (row.status === "pending") empty.pendingCandidates = Number(row.count);
    if (row.status === "approved") empty.approvedCandidates = Number(row.count);
    if (row.status === "rejected") empty.rejectedCandidates = Number(row.count);
  }
  const feedback = (feedbackResult.results ?? []).map(fromFeedbackRow);
  empty.feedbackTotal = feedback.length;
  empty.adopted = feedback.filter((item) => item.adoption === "adopted").length;
  empty.modified = feedback.filter((item) => item.adoption === "modified").length;
  empty.rejected = feedback.filter((item) => item.adoption === "rejected").length;
  empty.outcomeRecorded = feedback.filter((item) => item.outcome.trim() || item.outcomeSignal.trim()).length;
  return empty;
}
