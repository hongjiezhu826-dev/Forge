import { expectedHttpError } from "../../lib/server/httpErrors";
import { hasCapability } from "../../app/auth/capabilities";
import { tenantTransactionCheck } from "../tenantTransactions";
import { prepareSuccessionDevelopmentAction } from "../talentDevelopment/developmentPlans";
import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles, mapRoleGuard, requireMapRole, type Predicate } from "./access";
import { command, version as inputVersion } from "./commands";
import { editStoredPeriod, snapshotPeriodRole } from "./internalStorage";
import { field, date, bands, grade, invalid, readiness, type Input } from "./internalInputs";
import { canSign, directory, entries, internalPreview, internalAbilityPreview, linked, periodRow, reviewEmployeeDirectory } from "./internalRead";
import type { Action, Assessment, Grade, Period, PeriodRole, Revision } from "./internalTypes";
import {prepareProbationEvidence} from "../probation/evidenceReferences";
import { dispatchReview, scoreReview } from "./departmentReview";
export { internalView, internalSummary, internalPreview, internalAbilityPreview } from "./internalRead";
export { personalActions, personalSubmit } from "./internalPersonal";
const conflict = () => expectedHttpError("state_conflict"),
  missing = () => expectedHttpError("resource_not_found");
const activeActionMember = `FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
  WHERE m.account_group_id=? AND m.status='active' AND u.status='active'`;

async function resolveActionMember(db: D1Database, group: string, username: string, eligibility: Predicate, checks: D1PreparedStatement[]) {
  const sql = `SELECT u.id ${activeActionMember} AND u.username=? COLLATE NOCASE AND (${eligibility.sql})`;
  const bindings = [group, username, ...eligibility.bindings];
  const id = await db.prepare(sql).bind(...bindings).first<string>("id");
  if (!id) throw conflict();
  checks.push(tenantTransactionCheck(db, `EXISTS(${sql} AND u.id=?)`, ...bindings, id));
  return id;
}

function assessment(doc: Period, id: string, owner: string, due: string) {
  let a = doc.assessments.find(a => a.employeeId === id);
  if (a) return a;
  const empty = () => ({
    text: "",
    date: "",
    source: ""
  });
  a = {
    employeeId: id,
    initial: null,
    grade: null,
    performance: empty(),
    potential: empty(),
    skills: "",
    owner,
    due,
    history: []
  };
  doc.assessments.push(a);
  return a;
}
function recordAssessment(a: Assessment, b: Input, operator: string, at: string) {
  if (a.grade) throw conflict();
  const proof = (axis: string) => ({
    text: field(b, axis + "Evidence", false),
    source: field(b, axis + "Source", false),
    date: date(b, axis + "Date", false)
  });
  a.performance = proof("performance");
  a.potential = proof("potential");
  a.skills = field(b, "skills", false);
  if (a.performance.text && a.performance.source && a.performance.date && a.potential.text && a.potential.source && a.potential.date && b.performance && b.potential) {
    a.grade = grade(b);
    a.initial = [...a.grade];
    a.history.push({
      op: "assess",
      before: null,
      after: a.grade,
      reason: "主管初评",
      by: operator,
      at
    });
  } else {
    a.owner = field(b, "owner");
    a.due = date(b, "due");
  }
}
export async function internalWrite(db: D1Database, scope: TenantScope, b: Input) {
  const op = field(b, "op");
  if (op === "dispatchReview") return dispatchReview(db, scope, b);
  if (op === "scoreReview") return scoreReview(db, scope, b);
  const roleId = field(b, "roleId"),
    v = inputVersion(b.version);
  const manage = ["create", "attach", "import", "importAbility", "calibrate", "publish", "correct", "correctPending", "will"].includes(op);
  const permission = manage ? "internalManage" : "internal",
    role = await requireMapRole(db, scope, roleId, permission);
  if (["sign", "priority", "confirm"].includes(op) && !canSign(scope)) throw expectedHttpError("access_denied");
  const canSubstitute = hasCapability(scope.effectiveRole, "talentMap.action.reassignOrSignFallback");
  if (op === "reassignAction" && !canSubstitute) throw expectedHttpError("access_denied");
  const access = mapRoleGuard(scope, roleId, permission);
  const result = await command(db, scope, "internal." + op, b, access, async () => {
    const available = await directory(db, scope, role);
    const check = (sql: string, ...args: unknown[]) => tenantTransactionCheck(db, sql, ...args);
    const checks = [check(`EXISTS(SELECT 1 FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.id=?
      AND r.version=? AND r.center_id=? AND r.department_id=? AND r.title=?)`,
      scope.accountGroupId, roleId, role.version, role.centerId, role.departmentId, role.title)];
    function checkRoster(ids: string[]) {
      if (!ids.length || ids.some(id => !available.some(e => e.id === id))) throw missing();
      checks.push(check(`(SELECT count(*) FROM ${reviewEmployeeDirectory} WHERE account_group_id=? AND center_id=? AND department_id=? AND id IN (SELECT value FROM json_each(?)))=?`, scope.accountGroupId, role.centerId, role.departmentId, JSON.stringify(ids), ids.length));
    }
    const operator = scope.actorUsername,
      at = new Date().toISOString();
    if (op === "create") {
      const start = date(b, "start"),
        end = date(b, "end");
      if (start > end || v !== 0) invalid("请检查盘点起止日期与版本。");
      if (!Array.isArray(b.employeeIds) || b.employeeIds.length > 500 || !b.employeeIds.every(x => typeof x === "string")) invalid("请选择本期参评员工。");
      const roster = [...new Set(b.employeeIds as string[])];
      checkRoster(roster);
      const id = crypto.randomUUID(),
        doc: Period = {
          roster,
          performanceBands: bands(b, "performanceBands"),
          potentialBands: bands(b, "potentialBands"),
          roles: [await snapshotPeriodRole(db, scope.accountGroupId, role, field(b, "nextLevel"))],
          assessments: [],
          priorities: []
        };
      for (const emp of roster) assessment(doc, emp, operator, end);
      checks.push(check("NOT EXISTS(SELECT 1 FROM tm_review_periods WHERE account_group_id=? AND center_id=? AND department_id=? AND starts_on<=? AND ends_on>=?)", scope.accountGroupId, role.centerId, role.departmentId, end, start));
      const insert = db.prepare("INSERT INTO tm_review_periods(account_group_id,id,center_id,department_id,starts_on,ends_on,version,document) VALUES(?,?,?,?,?,?,1,?)").bind(scope.accountGroupId, id, role.centerId, role.departmentId, start, end, JSON.stringify(doc));
      return {
        entity: {
          id,
          version: 1
        },
        statements: [insert],
        required: [0],
        checks
      };
    }
    const row = await periodRow(db, scope, role, field(b, "periodId"));
    if (!row) throw missing();
    if (row.version !== v) throw conflict();
    const { doc, statements } = await editStoredPeriod(db, scope, row, roleId);
    if (doc.reviewerUserId && (op === "assess" || op === "correctPending")) throw expectedHttpError("access_denied");
    let actionWrite: { role: PeriodRole; employeeId: string; action: Action } | undefined;
    const liveRoster = available.filter(e => doc.roster.includes(e.id));
    if (op === "attach") {
      if (doc.roles.some(r => r.id === roleId)) throw conflict();
      doc.roles.push(await snapshotPeriodRole(db, scope.accountGroupId, role, field(b, "nextLevel")));
    } else {
      const side = linked(doc, roleId);
      if (side.publication && ["publish", "assess", "calibrate", "import", "importAbility", "confirm"].includes(op)) throw conflict();
      if (op === "import") {
        const preview = await internalPreview(db, scope, b);
        if (preview.version !== row.version || preview.token !== b.token || preview.rows.some(r => r.issue)) invalid("请核对预览并解决所有问题后再确认。");
        checkRoster(preview.rows.map(x => x.employeeId));
        for (const item of preview.rows) {
          const a = assessment(doc, item.employeeId, operator, row.ends_on);
          if (a.material && JSON.stringify(a.material) !== JSON.stringify(item.material)) throw conflict();
          a.material = item.material;
        }
      } else if (op === "importAbility") {
        const preview = await internalAbilityPreview(db, scope, b);
        if (preview.version !== row.version || preview.token !== b.token || preview.rows.some(r => !r.grade || r.issue))
          invalid("请核对预览并解决所有问题后再确认。");
        const source = field(b,"source",true,400);
        checkRoster(preview.rows.map(item => item.employeeId));
        // A changed name or a new namesake in this roster invalidates the name match.
        checks.push(check(`NOT EXISTS(
          SELECT id,employee_no,name FROM ${reviewEmployeeDirectory} WHERE account_group_id=? AND center_id=? AND department_id=?
          AND id IN (SELECT value FROM json_each(?))
          EXCEPT SELECT json_extract(value,'$.id'),json_extract(value,'$.employeeNo'),json_extract(value,'$.name') FROM json_each(?)
        )`,scope.accountGroupId,role.centerId,role.departmentId,JSON.stringify(doc.roster),JSON.stringify(liveRoster)));
        const rows: { employeeId:string; grade:Grade }[] = [];
        for (const item of preview.rows) if (item.grade) rows.push({employeeId:item.employeeId,grade:item.grade});
        (side.abilityImports ??= []).push({by:operator,at,source,rows});
        delete side.confirmed;
      } else if (op === "publish" || op === "confirm") {
        checkRoster(liveRoster.map(e => e.id));
        // Recheck the full roster and its displayed identities in the publication transaction.
        checks.push(check(`NOT EXISTS(
          SELECT id,employee_no,name,position FROM ${reviewEmployeeDirectory}
          WHERE account_group_id=? AND center_id=? AND department_id=? AND id IN (SELECT value FROM json_each(?))
          EXCEPT SELECT json_extract(value,'$.id'),json_extract(value,'$.employeeNo'),json_extract(value,'$.name'),json_extract(value,'$.position') FROM json_each(?)
        )`, scope.accountGroupId, role.centerId, role.departmentId, JSON.stringify(doc.roster), JSON.stringify(liveRoster)));
        const current = entries(doc, side, liveRoster);
        if (doc.reviewerUserId && current.some(entry => !entry.assessment?.grade)) throw conflict();
        if (current.some(e => e.conflict && e.nomination)) invalid("请先确认重复提名的优先岗位。");
        if (op === "confirm") side.confirmed = {
          by: operator,
          at
        };else {
          if (!canSign(scope) && !side.confirmed) invalid("请先由部门负责人确认校准结果。");
          side.publication = {
            by: operator,
            at,
            version: v + 1,
            entries: structuredClone(current),
            start: row.starts_on,
            end: row.ends_on,
            performanceBands: doc.performanceBands,
            potentialBands: doc.potentialBands,
            standard: side.standard,
            title: side.title,
            department: side.department
          };
          delete side.abilityImports;
        }
      } else {
        const id = field(b, "employeeId");
        if (!doc.roster.includes(id)) throw missing();
        if (!["action", "reassignAction", "communicate", "sign"].includes(op)) checkRoster([id]);
        const a = assessment(doc, id, operator, row.ends_on);
        const nomination = side.nominations.find(n => n.employeeId === id);
        switch (op) {
          case "assess":
            recordAssessment(a, b, operator, at);
            break;
          case "correctPending":
            {
              if (!side.publication) throw conflict();
              const frozen = entries(doc, side, liveRoster).find(e => e.employee.id === id)?.assessment;
              if (!frozen || frozen.grade) throw conflict();
              const supplement = structuredClone(frozen);
              recordAssessment(supplement, b, operator, at);
              if (!supplement.grade) invalid("更正待评记录须补齐两轴依据与档位。");
              const revision: Revision = {
                op,
                before: null,
                after: supplement.grade,
                reason: field(b, "reason"),
                by: operator,
                at
              };
              supplement.history = frozen.history;
              side.corrections.push({
                employeeId: id,
                revision,
                supplement
              });
              break;
            }
          case "calibrate":
          case "correct":
            {
              if (op === "correct" && !side.publication) throw conflict();
              const current = op === "correct" ? entries(doc, side, liveRoster).find(e => e.employee.id === id)?.assessment : a;
              if (!current?.grade) invalid("缺证员工须先完成初评。");
              const revision: Revision = {
                op,
                before: [...current.grade],
                after: grade(b),
                reason: field(b, "reason"),
                by: operator,
                at
              };
              if (op === "correct") side.corrections.push({
                employeeId: id,
                revision
              });else {
                a.grade = revision.after;
                a.history.push(revision);
              }
              break;
            }
          case "nominate":
          case "will":
            {
              if (op === "nominate" && side.publication) throw conflict();
              if (op === "will" && !nomination) throw missing();
              const willing = field(b, "willingness");
              if (!["yes", "no", "pending"].includes(willing)) invalid("请选择员工意愿。");
              if (willing !== "pending" || op === "will") {
                await requireMapRole(db, scope, roleId, "internalManage");
                const g = mapRoleGuard(scope, roleId, "internalManage");
                checks.push(check(g.sql, ...g.bindings));
              }
              const confirmedOn = date(b, "confirmedOn", willing !== "pending");
              if (op === "will" && nomination) {
                nomination.willingness = willing;
                nomination.confirmedOn = confirmedOn;
                break;
              }
              const preserveWill = nomination && scope.effectiveRole === "department_manager";
              let probationEvidence = nomination?.probationEvidence;
              if (b.probationEvidence !== undefined) {
                if (b.probationEvidence === null) {
                  if (probationEvidence) checks.push((await prepareProbationEvidence(db,scope,id,probationEvidence)).check);
                  probationEvidence=undefined;
                } else {
                  const source=await prepareProbationEvidence(db,scope,id,b.probationEvidence);
                  checks.push(source.check);
                  probationEvidence=source.ref;
                }
              }
              const next = {
                employeeId: id,
                probationEvidence,
                readiness: readiness(b),
                willingness: preserveWill ? nomination.willingness : willing,
                confirmedOn: preserveWill ? nomination.confirmedOn : confirmedOn,
                gap: field(b, "gap"),
                reviewOn: date(b, "reviewOn"),
                actions: nomination?.actions ?? []
              };
              if (nomination) Object.assign(nomination, next);else {
                side.nominations.push(next);
              }
              break;
            }
          case "priority":
            {
              const competing = doc.roles.filter(r => r.nominations.some(n => n.employeeId === id));
              if (competing.length < 2 || !nomination) throw conflict();
              for (const r of competing) {
                await requireMapRole(db, scope, r.id, "internal");
                const g = mapRoleGuard(scope, r.id, "internal");
                checks.push(check(g.sql, ...g.bindings));
              }
              doc.priorities.push({
                candidates: competing.map(r => r.id).sort(),
                employeeId: id,
                roleId,
                reason: field(b, "reason"),
                by: operator,
                at
              });
              break;
            }
          case "action":
          case "reassignAction":
            {
              if (!nomination) throw missing();
              const reviewer = field(b, "reviewer");
              const reviewerUserId = await resolveActionMember(db, scope.accountGroupId, reviewer, {
                sql: `(m.role IN ('owner','site_admin','hrvp','hr_specialist') OR (m.role='department_manager' AND EXISTS(
                  SELECT 1 FROM employee_manager_scopes s WHERE s.account_group_id=m.account_group_id AND s.user_id=m.user_id
                    AND s.center_id=? AND s.department_id=? AND s.status='active')))
                  AND NOT EXISTS(SELECT 1 FROM employee_account_bindings x WHERE x.account_group_id=m.account_group_id AND x.user_id=m.user_id AND x.employee_id=?)`,
                bindings: [role.centerId, role.departmentId, id],
              }, checks);
              if (op === "reassignAction") {
                const actionId = field(b, "actionId");
                const action = nomination.actions.find(item => item.id === actionId);
                if (!action) throw missing();
                if (action.signedAt) throw conflict();
                (action.reviewerChanges ??= []).push({
                  from: action.reviewer, fromUserId: action.reviewerUserId,
                  to: reviewer, toUserId: reviewerUserId, by: operator, at,
                });
                action.reviewer = reviewer;
                action.reviewerUserId = reviewerUserId;
                actionWrite = { role: side, employeeId: id, action };
                break;
              }
              const assignee = field(b, "assignee");
              const assigneeUserId = await resolveActionMember(db, scope.accountGroupId, assignee, { sql: "m.role<>'visitor'", bindings: [] }, checks);
              const action: Action = {
                id: crypto.randomUUID(),
                task: field(b, "task"),
                assignee,
                assigneeUserId,
                reviewer,
                reviewerUserId,
                due: date(b, "due"),
                acceptance: field(b, "acceptance"),
                communicated: b.communicated === true,
                evidence: "",
                signedBy: "",
                signedAt: "",
                reason: ""
              };
              nomination.actions.push(action);
              actionWrite = { role: side, employeeId: id, action };
              break;
            }
          case "communicate":
          case "sign":
            {
              const action = nomination?.actions.find(x => x.id === field(b, "actionId"));
              if (!action || !nomination) throw missing();
              actionWrite = { role: side, employeeId: id, action };
              if (op === "communicate") {
                action.communicated = true;
                break;
              }
              const originalReviewer = action.reviewerUserId
                ? action.reviewerUserId === scope.actorUserId : action.reviewer.toLowerCase() === operator.toLowerCase();
              if (!originalReviewer) {
                if (!canSubstitute) throw expectedHttpError("access_denied");
                const key = action.reviewerUserId ? "u.id=?" : "u.username=? COLLATE NOCASE";
                const absent = `NOT EXISTS(SELECT 1 ${activeActionMember} AND ${key})`;
                const bindings = [scope.accountGroupId, action.reviewerUserId ?? action.reviewer];
                if (!await db.prepare(`SELECT 1 WHERE ${absent}`).bind(...bindings).first()) throw expectedHttpError("access_denied");
                checks.push(check(absent, ...bindings));
              }
              if (!action.evidence || action.signedAt) throw conflict();
              checks.push(check("NOT EXISTS(SELECT 1 FROM employee_account_bindings WHERE account_group_id=? AND user_id=? AND employee_id=?)", scope.accountGroupId, scope.actorUserId, id));
              action.signedBy = operator;
              action.signedAt = at;
              action.reason = field(b, "reason");
              nomination.readiness = readiness(b);
              break;
            }
          default:
            invalid("盘点操作无效。");
        }
      }
      if (["assess", "import", "calibrate"].includes(op)) for (const r of doc.roles) delete r.confirmed;
      if (["nominate", "priority"].includes(op)) delete side.confirmed;
    }
    const writes = statements();
    const required = [0];
    if (actionWrite) {
      const { role: side, employeeId, action } = actionWrite;
      required.push(writes.length + 1);
      writes.push(...await prepareSuccessionDevelopmentAction(db, scope, row, side, employeeId, action, at, op === "sign" ? "sign" : "edit"));
    }
    return {
      entity: {
        id: row.id,
        version: v + 1
      },
      statements: writes,
      checks,
      required
    };
  });
  return {
    periodId: result.id,
    version: result.version
  };
}
