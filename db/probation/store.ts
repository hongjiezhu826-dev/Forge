import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { rebindCase } from "../../lib/probation/rebind";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { parseProbationRecord, serializeProbationRecord } from "../../lib/validation/runtimeSchemas";
import {
  date,
  conflict,
  invalid,
  localProbationDate,
  managerAssignment,
  note,
  object,
} from "../../lib/probation/validation";
import { applyCaseCommand, caseActionRole, handlingOutcome, hasDocumentedManualClosure } from "../../lib/probation/workflow";
import type {
  CaseCommand,
  CaseView,
  CreateCaseInput,
  Person,
  ProbationCase,
} from "../../lib/probation/types";
import type { TenantScope } from "../accountGroupTypes";
import { planGoalRecipient, verifyEmployeeDuringIntake } from "../probationRosterIntake";
import { employeeOperatorReferences } from "../probationOrganization";
import { prepareProbationOrgParticipants } from "../probationOrgIdentity";
import { probationTaskStatements } from "../probationTasks";
import {
  runTenantTransaction,
  tenantTransactionCheck,
} from "../tenantTransactions";
import { boundEmployees, caseRecipient, probationAccess } from "./access";
import {
  actorName,
  employeeForCreate,
  intakeEmployees,
  managerLookup,
  replacementBinding,
  requireHr,
} from "./people";
import { loadCase, project } from "./reads";
import { probationExtension, probationOutcomeReceipt } from "./regularization";
import { setGoalDelivery } from "./goalDelivery";
import { goalStandardChecks, withApplicableStandard } from "./roleStandard";
import { hash, recordCaseRequest, requestKey } from "./requests";
import { convertProbationIntake, resolveProbationIntake } from "./intakeQueue";
import { probationHireOutcomeStatements } from "../recruitment/hireOutcomes";

export { listCases, listTrashedCases, getCase } from "./reads";
export { caseOptions } from "./people";
export { changeCaseTrash } from "./trash";
export { clearProbationTrash } from "./clearTrash";

export type ProbationSourceGuard = {sql:string; bindings:(string|number)[]};
async function replay(
  db: D1Database,
  scope: TenantScope,
  requestId: string,
  digest: string,
  sourceGuard?: ProbationSourceGuard,
): Promise<CaseView | null> {
  const row = await db
    .prepare(
      "SELECT case_id,payload_hash,result_json FROM probation_requests WHERE account_group_id=? AND actor_id=? AND request_id=?",
    )
    .bind(scope.accountGroupId, scope.actorUserId, requestId)
    .first<{ case_id: string; payload_hash: string; result_json: string }>();
  if (!row) return null;
  if (sourceGuard && !await db.prepare("SELECT 1 WHERE ("+sourceGuard.sql+")").bind(...sourceGuard.bindings).first())
    throw expectedHttpError("access_denied");
  const live = await loadCase(db, scope, row.case_id);
  if (row.payload_hash !== digest) throw expectedHttpError("state_conflict");
  const record = parseProbationRecord(row.result_json);
  await setGoalDelivery(db,scope.accountGroupId,record);
  return withApplicableStandard(db,scope,project(
    record,
    live.rights,
    live.recipientAvailable,
  ));
}

async function persist(
  db: D1Database,
  scope: TenantScope,
  record: ProbationCase,
  json: string,
  requestId: string,
  digest: string,
  write: D1PreparedStatement,
  checks: D1PreparedStatement[],
  participants: D1PreparedStatement[] = [],
  sourceGuard?: ProbationSourceGuard,
) {
  if (new TextEncoder().encode(json).length > 1_800_000)
    throw expectedHttpError("payload_too_large");
  const insert = recordCaseRequest(db, scope, record.id, requestId, digest, json);
  try {
    await runTenantTransaction(
      db,
      scope,
      [
        ...participants,
        write,
        insert,
        ...probationTaskStatements(db, scope.accountGroupId, record),
          prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
      ],
      {
        checks,
        requiredChanges: [participants.length, participants.length + 1],
      },
    );
  } catch (e) {
    const previous = await replay(db, scope, requestId, digest, sourceGuard);
    if (previous) return previous;
    if (
      e instanceof Error &&
      /UNIQUE constraint failed: probation_(cases|requests)/i.test(e.message)
    )
      throw expectedHttpError("state_conflict");
    throw e;
  }
  const live = await loadCase(db, scope, record.id);
  await setGoalDelivery(db,scope.accountGroupId,record);
  return withApplicableStandard(db,scope,project(record, live.rights, live.recipientAvailable));
}

function employeeAmongOperators(group: string, employeeId: string, refs: string[]) {
  const self = employeeOperatorReferences(group, employeeId);
  return {
    sql: `EXISTS(SELECT 1 FROM (${self.sql}) s JOIN json_each(?) selected ON s.ref=selected.value)`,
    bindings: [...self.bindings, JSON.stringify([...new Set(refs)])],
  };
}

async function prepareOtherOperators(
  db: D1Database,
  scope: TenantScope,
  employeeId: string,
  refs: string[],
) {
  const known = employeeAmongOperators(scope.accountGroupId, employeeId, refs);
  if (await db.prepare("SELECT 1 WHERE " + known.sql).bind(...known.bindings).first())
    invalid("员工本人负责签署，请为这份档案选择其他主管。");
  const { people, statements } = await prepareProbationOrgParticipants(db, scope, refs);
  // 通讯录提名可在本次事务中建立本地身份。
  const selected = people.size
    ? employeeAmongOperators(scope.accountGroupId, employeeId, [...refs, ...Array.from(people.values(), person => person.id)])
    : known;
  statements.push(tenantTransactionCheck(db, "NOT " + selected.sql, ...selected.bindings));
  return { people, statements };
}

export async function createCase(
  db: D1Database,
  scope: TenantScope,
  input: CreateCaseInput,
  requestId: string,
): Promise<CaseView> {
  requireHr(scope);
  requestKey(requestId);
  const digest = await hash(["create", input]);
  const previous = await replay(db, scope, requestId, digest);
  if (previous) return previous;
  const group = scope.accountGroupId;
  const intake = await resolveProbationIntake(db, scope, input.employeeId, input.intakeQueueId);
  let employee = await employeeForCreate(
    db,
    scope,
    note(intake?.employeeId ?? input.employeeId, true, 128),
  );
  const startsOn = date(input.startsOn || intake?.startsOn, true),
    endsOn = date(input.endsOn || intake?.endsOn, true),
    checkOn = date(input.checkOn);
  if (
    startsOn > endsOn ||
    (checkOn && (checkOn < startsOn || checkOn > endsOn))
  )
    invalid("请核对试用起止日与阶段回顾日期。");
  const managerRef = note(input.managerUserId || intake?.managerUserId, true, 128);
  const { people, statements } = await prepareOtherOperators(
    db,
    scope,
    employee.id,
    [managerRef],
  );
  const usesSuggestedManager = intake && !input.managerUserId && input.managerAssignment === undefined;
  const suggestedDepartmentManager = usesSuggestedManager && await db.prepare(managerLookup("department"))
    .bind(group, people.get(managerRef)?.id ?? managerRef, employee.id).first<Person>();
  const assignment = managerAssignment(usesSuggestedManager && !suggestedDepartmentManager ? "case" : input.managerAssignment);
  const managerArgs = [group, people.get(managerRef)?.id ?? managerRef, employee.id];
  const managerQuery = managerLookup(assignment);
  const [manager, name] = await Promise.all([
    people.get(managerRef) ??
      db
        .prepare(managerQuery)
        .bind(...managerArgs)
        .first<Person>(),
    actorName(db, scope),
  ]);
  if (!manager) invalid("请选择在岗且有权经办的负责主管。");
  if (
    !employee.registeredSubject &&
    (await verifyEmployeeDuringIntake(
      db,
      scope,
      employee.id,
      employee.department_id,
    ))
  )
    employee = await employeeForCreate(db, scope, employee.id);
  if (manager.id === employee.registeredSubject)
    invalid("员工本人不能兼任本案主管，请重新选择。");
  const hr = { id: scope.actorUserId, name },
    now = new Date().toISOString();
  const record: ProbationCase = {
    id: crypto.randomUUID(),
    employeeId: employee.id,
    employeeName: employee.name,
    employeeNo: employee.employeeNo,
    department: employee.department,
    position: employee.position,
    employeeUserId: employee.employeeUserId,
    manager,
    managerAssignment: assignment,
    hr,
    startsOn,
    endsOn,
    checkOn,
    stage: "goals",
    revision: 1,
    activeVersion: null,
    pendingVersion: null,
    updatedAt: now,
    versions: [],
    checkins: [],
    review: null,
    events: [
      {
        id: crypto.randomUUID(),
        at: now,
        actor: hr,
        action: "create",
        note:
          assignment === "case"
            ? `HR 为本档案指定负责主管 ${manager.name}（${manager.id}）。`
            : "",
        version: null,
      },
    ],
  };
  const checks = [
    tenantTransactionCheck(
      db,
      `EXISTS(SELECT 1 FROM (${intakeEmployees}) WHERE account_group_id=? AND id=? AND version=? AND binding=? AND employeeUserId=? AND registeredSubject=? AND employment_status='probation')`,
      group,
      employee.id,
      employee.version,
      employee.binding,
      employee.employeeUserId,
      employee.registeredSubject,
    ),
    tenantTransactionCheck(
      db,
      "NOT EXISTS(SELECT 1 FROM probation_cases WHERE account_group_id=? AND employee_id=? AND deleted_at IS NULL AND stage<>'archived')",
      group,
      employee.id,
    ),
  ];
  const recordJson = serializeProbationRecord(record);
  const write = db
    .prepare(
      `INSERT INTO probation_cases(account_group_id,id,employee_id,employee_user_id,binding_version,manager_id,approver_id,revision,stage,ends_on,record_json)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      group,
      record.id,
      employee.id,
      employee.employeeUserId,
      employee.binding,
      manager.id,
      "",
      1,
      "goals",
      endsOn,
      recordJson,
    );
  return persist(db, scope, record, recordJson, requestId, digest, write, checks, [
    ...statements,
    tenantTransactionCheck(db, `EXISTS(${managerQuery})`, ...managerArgs),
    ...(intake ? convertProbationIntake(db, scope, intake, record.id, now) : []),
  ]);
}

function receiptCheck(
  db: D1Database,
  scope: TenantScope,
  record: ProbationCase,
) {
  const rev = record.review!;
  // 审批通过的申请可能包含修订内容，须核对实际生效的审计记录和当前员工主档。
  const query = `EXISTS(SELECT 1 FROM employee_audit_events a JOIN employee_records e ON e.account_group_id=a.account_group_id AND e.id=a.employee_id
 LEFT JOIN employee_change_requests r ON r.account_group_id=a.account_group_id AND r.employee_id=a.employee_id AND r.id=?
 AND r.status='approved' AND r.reviewed_at=a.created_at AND r.reviewed_by=a.actor_username AND a.action='change_approved'
 AND r.base_version=json_extract(a.before_snapshot,'$.version')
 WHERE a.account_group_id=? AND a.employee_id=? AND (a.id=? OR r.id IS NOT NULL)
 AND a.action IN ('update','change_approved') AND a.created_at>=?
 AND (json_extract(a.after_snapshot,'$.employmentStatus')=e.employment_status OR
 (e.employment_status='leave' AND EXISTS(SELECT 1 FROM employee_audit_events later
 WHERE later.account_group_id=a.account_group_id AND later.employee_id=a.employee_id AND later.created_at>=a.created_at AND later.id<>a.id
 AND later.action IN ('update','change_approved') AND json_extract(later.before_snapshot,'$.employmentStatus')=json_extract(a.after_snapshot,'$.employmentStatus')
 AND json_extract(later.after_snapshot,'$.employmentStatus')='leave'))) AND
 (CASE ? WHEN '转正' THEN json_extract(a.before_snapshot,'$.employmentStatus')='probation' AND json_extract(a.after_snapshot,'$.employmentStatus')='active'
 WHEN '不予录用' THEN json_extract(a.before_snapshot,'$.employmentStatus')='probation' AND json_extract(a.after_snapshot,'$.employmentStatus')='leave'
 ELSE json_extract(a.before_snapshot,'$.employmentStatus')<>json_extract(a.after_snapshot,'$.employmentStatus') OR instr(r.reason,?)>0 END))`;
  return tenantTransactionCheck(
    db,
    query,
    rev.archiveRef,
    scope.accountGroupId,
    record.employeeId,
    rev.archiveRef,
    rev.decided?.at ?? rev.managerBy!.at,
    rev.decision,
    record.id,
  );
}
export function caseFileIds(record: ProbationCase) {
  return new Set([
    ...record.versions.flatMap((v) => v.items.flatMap((g) => g.fileIds)),
    ...record.checkins.flatMap((c) => c.fileIds),
    ...(record.review?.manualClosure?.deliveryProofFileIds ?? []),
  ]);
}
export async function mutateCase(
  db: D1Database,
  scope: TenantScope,
  id: string,
  command: CaseCommand,
  requestId: string,
  expectedRevision: number,
  sourceGuard?: ProbationSourceGuard,
): Promise<CaseView> {
  requestKey(requestId);
  const digest = await hash(["mutate", id, expectedRevision, command]);
  const previous = await replay(db, scope, requestId, digest, sourceGuard);
  if (previous) return previous;
  const { record, rights, binding, recipientAvailable } = await loadCase(
    db,
    scope,
    id,
  );
  const automatic = command.action === "record" && !Object.hasOwn(command.input, "archiveRef");
  if (automatic && rights.hr && record.review?.recorded && (record.review.decision === "转正" || record.review.decision === "不予录用")) {
    for (const field of ["decision","effectiveOn","rationale"] as const) {
      if (Object.hasOwn(command.input, field) && command.input[field] !== record.review[field])
        conflict("该档案已有不同的办理结果，请查看最新记录。");
    }
    return project(record, rights, recipientAvailable);
  }
  if (record.revision !== expectedRevision) {
    const committed = await replay(db, scope, requestId, digest, sourceGuard);
    if (committed) return committed;
    throw expectedHttpError("state_conflict");
  }
  const role = caseActionRole[command.action];
  if (command.action === "decide" || command.action === "transfer-approver") conflict("试用期结果由 HR 直接办理。");
  if (!role || !rights[role]) throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const outgoing = command.action === "transfer" ? record.manager : null;
  const changedBinding = command.action === "rebind" || (outgoing && record.employeeUserId)
    ? await replacementBinding(db, scope, id) : null;
  const replacement = command.action === "rebind" ? changedBinding : null;
  if (command.action === "rebind" && !replacement)
    throw expectedHttpError("state_conflict");
  if (command.action === "rebind" && command.input.expectedEmployeeUserId !== undefined && replacement?.id !== command.input.expectedEmployeeUserId)
    throw expectedHttpError("state_conflict");
  // 移交可解除错误的角色分配，更新员工身份及绑定版本须另行重新绑定。
  const publishing = command.action === "issue" || (["draft","edit"].includes(command.action) && command.input.publish === true);
  const recipient = publishing ? await planGoalRecipient(db,scope,record) : undefined;
  const bindingVersion = recipient?.binding ?? replacement?.binding ?? binding;
  const checks: D1PreparedStatement[] = [];
  const participants: D1PreparedStatement[] = [];
  if (sourceGuard) checks.push(tenantTransactionCheck(db,sourceGuard.sql,...sourceGuard.bindings));
  if (recipient) {
    checks.push(...recipient.checks);
    participants.push(...recipient.statements,tenantTransactionCheck(db,
      `EXISTS(SELECT 1 FROM (${boundEmployees}) WHERE account_group_id=? AND id=? AND subject=? AND binding=?)`,
      group,record.employeeId,recipient.userId,recipient.binding));
  }
  if (replacement) {
    const overlap = employeeAmongOperators(group, record.employeeId, [record.manager.id]);
    if (replacement.conflict || await db.prepare("SELECT 1 WHERE " + overlap.sql).bind(...overlap.bindings).first())
      conflict("请先办理主管交接，更换与员工本人重复的主管，再确认本人账号。");
    checks.push(tenantTransactionCheck(db, "NOT " + overlap.sql, ...overlap.bindings));
  } else if (outgoing && changedBinding) {
    const overlap = employeeAmongOperators(group, record.employeeId, [outgoing.id]);
    checks.push(tenantTransactionCheck(db, overlap.sql, ...overlap.bindings));
  }
  const beforeBinding = !record.employeeUserId && (
    ["transfer", "check-date"].includes(command.action) ||
    (record.stage === "goals" && ["draft","edit","withdraw"].includes(command.action) && command.input.publish !== true)
  );
  if (command.action === "acknowledge") {
    checks.push(
      tenantTransactionCheck(
        db,
        `EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=? AND c.id=? AND
          EXISTS(${caseRecipient} AND b.subject=c.employee_user_id AND b.binding=c.binding_version))`,
        group,
        id,
      ),
    );
  } else if (!["record", "manual-close", "extend"].includes(command.action) && !beforeBinding && !recipient) {
    checks.push(
      tenantTransactionCheck(
        db,
        `EXISTS(SELECT 1 FROM (${boundEmployees}) WHERE account_group_id=? AND id=? AND subject=? AND binding=?)`,
        group,
        record.employeeId,
        changedBinding?.id ?? record.employeeUserId,
        changedBinding?.binding ?? binding,
      ),
    );
  }
  if (command.action === "transfer") {
    const assignment = managerAssignment(command.input.managerAssignment);
    const ref = note(object(command.input.manager).id, true, 128);
    const managerQuery = managerLookup(assignment);
    const prepared = await prepareOtherOperators(db, scope, record.employeeId, [ref]);
    const args = [group, prepared.people.get(ref)?.id ?? ref, record.employeeId];
    const manager =
      prepared.people.get(ref) ??
      (await db
        .prepare(managerQuery)
        .bind(...args)
        .first<Person>());
    if (!manager) invalid("主管名单已变化，请重新选择接手人。");
    command = {
      ...command,
      input: { ...command.input, manager, managerAssignment: assignment },
    };
    participants.push(
      ...prepared.statements,
      tenantTransactionCheck(db, `EXISTS(${managerQuery})`, ...args),
    );
  }
  const name = await actorName(db, scope);
  const actor = {
    userId: scope.actorUserId,
    recipientUnavailable: !recipientAvailable,
    name,
    rights,
    now: new Date().toISOString(),
    eventId: crypto.randomUUID(),
  };
  if (command.action === "record") {
    if (record.stage !== "closing" || !record.review || record.review.recorded) conflict("当前没有待办理的结果。");
    const outcome = handlingOutcome(record.review, command.input);
    const today = localProbationDate(actor.now);
    if ((outcome.decision === "转正" || outcome.decision === "不予录用") && today < outcome.effectiveOn)
      conflict("办理结果尚未到生效日。");
    if (automatic) {
      const prepared = { ...record, review: { ...record.review, ...outcome } };
      const result = await probationOutcomeReceipt(db, scope, prepared, actor.now);
      command = { ...command, input: { ...command.input, archiveRef: result.archiveRef } };
      participants.push(...result.statements);
    }
  }
  const next = replacement
    ? rebindCase(record, replacement, command.input.reason, actor)
    : applyCaseCommand(recipient ? {...record,employeeUserId:recipient.userId} : record, command, actor);
  if (command.action === "extend") {
    participants.push(...await probationExtension(db, scope, next), ...probationHireOutcomeStatements(db, scope, {
      employeeId: next.employeeId, caseId: id, outcome: "extended", at: actor.now,
    }));
  }
  const manualReview = command.action === "manual-close" ? next.review! : undefined;
  if (manualReview && !hasDocumentedManualClosure(manualReview, actor.now)) {
    checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM probation_cases c
      WHERE c.account_group_id=? AND c.id=? AND NOT EXISTS(${caseRecipient}))`, group, id));
  }
  if (recipient) {
    const offered=next.versions.find(version=>version.number===next.pendingVersion && version.status==="offered");
    if (!offered) conflict("目标版本已变化，请核对后重试。");
    offered.feishuRecipient=recipient.snapshot;
  }
  if (command.action === "draft" || command.action === "edit") {
    const items = next.versions.find(v => v.number === next.pendingVersion)?.items || [];
    checks.push(...await goalStandardChecks(db, scope, record, items));
  }
  if (command.action === "record") {
    const review = next.review!;
    const outcome = review.decision === "转正" ? "regularized" : review.decision === "不予录用" ? "not_passed" : "manual_closed";
    participants.push(receiptCheck(db, scope, next), ...probationHireOutcomeStatements(db, scope, {
      employeeId: next.employeeId, caseId: id, outcome, at: actor.now, effectiveOn: review.effectiveOn,
    }));
  }
  const visible = caseFileIds(project(structuredClone(record), rights).record);
  const oldRefs = caseFileIds(record);
  const newRefs = [...caseFileIds(next)].filter((fid) => !oldRefs.has(fid));
  // 单独校验提交的附件标识，防止通过标识重新引用不可见的草稿附件。
  const requested =
    manualReview ? (manualReview.manualClosure!.deliveryProofFileIds ?? [])
      : command.action === "checkin"
      ? (next.checkins.at(-1)?.fileIds ?? [])
      : ["draft", "edit"].includes(command.action)
        ? (next.versions
            .find((v) => v.number === next.pendingVersion)
            ?.items.flatMap((g) => g.fileIds) ?? [])
        : [];
  const refs = [...new Set([...newRefs, ...requested])];
  if (refs.length)
    checks.push(
      tenantTransactionCheck(
        db,
        `(SELECT count(*) FROM probation_files WHERE account_group_id=? AND case_id=?
 AND id IN (SELECT value FROM json_each(?)) AND (uploaded_by=? OR id IN (SELECT value FROM json_each(?))))=?`,
        group,
        id,
        JSON.stringify(refs),
        scope.actorUserId,
        JSON.stringify([...visible]),
        refs.length,
      ),
    );
  const access = probationAccess(scope, role);
  const recordJson = serializeProbationRecord(next);
  const write = db
    .prepare(
      `UPDATE probation_cases AS c SET manager_id=?,employee_user_id=?,binding_version=?,stage=?,ends_on=?,revision=?,record_json=?
 WHERE c.id=? AND c.revision=? AND (${access.sql})`,
    )
    .bind(
      next.manager.id,
      next.employeeUserId,
      bindingVersion,
      next.stage,
      next.endsOn,
      next.revision,
      recordJson,
      id,
      expectedRevision,
      ...access.bindings,
    );
  return persist(
    db,
    scope,
    next,
    recordJson,
    requestId,
    digest,
    write,
    checks,
    participants,
    sourceGuard,
  );
}
