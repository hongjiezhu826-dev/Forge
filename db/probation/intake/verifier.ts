import { revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import type { PreparedRosterEmployee } from "../../../lib/probation/rosterTypes";
import type { ProbationCase } from "../../../lib/probation/types";
import { FeishuError, feishuPersonIdPatterns } from "../../../lib/server/feishuClient";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import type { TenantScope } from "../../accountGroupTypes";
import { runTenantTransaction } from "../../tenantTransactions";
import { requireHr } from "../people";
import { loadCase } from "../reads";
import { rosterDirectory, type DirectoryCheck, type RosterApps } from "../rosterDirectory";
import { listProbationRoster, prepareMaster, probationIdentitySources } from "./matcher";
import { lifetime } from "./orgBridge";
import { planAccount } from "./recipientPlanner";
import { conflict, hasIdentity } from "./shared";
import type { Employee, RosterAccountResult, Source } from "./types";

export async function verifyEmployeeDuringIntake(
  db: D1Database,
  scope: TenantScope,
  employeeId: string,
  departmentId: string,
) {
  const { apps, verify } = rosterDirectory(scope);
  if (!apps) return false;
  const group = scope.accountGroupId;
  const options = await listProbationRoster(db, scope, employeeId);
  if (options.expired || options.people.length !== 1) return false;
  const person = options.people[0];
  if (
    person.pendingMasters?.some(candidate => candidate.id === employeeId) ||
    !person.canVerifyIdentity ||
    person.conflict ||
    (person.suggestedDepartmentId &&
      departmentId !== person.suggestedDepartmentId)
  )
    return false;
  const exists = await db
    .prepare(
      `SELECT 1 FROM probation_cases WHERE account_group_id=? AND employee_id=? AND deleted_at IS NULL AND stage<>'archived'
    UNION ALL SELECT 1 FROM employee_account_bindings WHERE account_group_id=? AND employee_id=?`,
    )
    .bind(group, employeeId, group, employeeId)
    .first();
  if (exists) return false;
  try {
    return (
      await prepareProbationRosterEmployee(
        db,
        scope,
        { employeeId, departmentId, sourceId: person.id },
        apps,
        verify,
      )
    ).linked;
  } catch (error) {
    if (
      error instanceof DomainError &&
      (error.status === 409 || error.status === 404)
    )
      return false;
    throw error;
  }
}

async function prepareAccount(db:D1Database,scope:TenantScope,r:Source,e:Employee,tenantUser:string,record?:ProbationCase):Promise<RosterAccountResult> {
  const plan=await planAccount(db,scope,r,e,tenantUser,record);
  if (plan.kind!=="ready") return plan;
  try {
    await runTenantTransaction(db,scope,plan.statements,{checks:plan.checks});
  } catch (error) {
    if (
      error instanceof DomainError &&
      error.code === "STATE_CONFLICT"
    )
      return {kind:"unverified"};
    throw error;
  }
  return {kind:"linked",userId:plan.userId};
}

async function retryConcurrentWrite<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (
      !(error instanceof DomainError && error.code === "STATE_CONFLICT") &&
      !(
        error instanceof Error &&
        /UNIQUE constraint failed/i.test(error.message)
      )
    )
      throw error;
    return action();
  }
}

export async function prepareProbationRosterEmployee(
  db: D1Database,
  scope: TenantScope,
  input: { sourceId: string; departmentId: string; employeeId?: string; distinct?: boolean; caseId?:string },
  apps: RosterApps | null,
  verify: DirectoryCheck,
): Promise<PreparedRosterEmployee> {
  requireHr(scope);
  await revalidateTenantScope(db, scope);
  const row = await db
    .prepare(
      `SELECT * FROM ${probationIdentitySources} WHERE account_group_id=? AND source_id=?`,
    )
    .bind(scope.accountGroupId, input.sourceId)
    .first<Source & { archive_employee_id: string | null }>();
  if (!row) throw expectedHttpError("resource_not_found");
  if (row.archive_employee_id && input.employeeId && input.employeeId !== row.archive_employee_id) {
    throw expectedHttpError("resource_not_found");
  }
  const employeeId = row.archive_employee_id ?? input.employeeId;
  if (row.conflict || !row.employee_no || !row.name)
    conflict("花名册人员标识有冲突，请 HR 核对源记录。");
  if (
    row.observed_at < Date.now() - lifetime ||
    row.observed_at > Date.now() + 60000
  )
    conflict("花名册同步已超时，请刷新后重试。");
  async function caseForVerification(id:string,employeeId:string|undefined) {
    const view=await loadCase(db,scope,id);
    if (!view.rights.hr) throw expectedHttpError("access_denied");
    if (view.record.employeeId!==employeeId) throw expectedHttpError("resource_not_found");
    if (view.record.stage==="archived" || view.record.employeeUserId) throw expectedHttpError("state_conflict");
    return view.record;
  }
  let record=input.caseId ? await caseForVerification(input.caseId,employeeId) : undefined;
  const employee = await retryConcurrentWrite(() =>
    prepareMaster(db, scope, row, input.departmentId, employeeId, input.distinct),
  );
  if (!record) {
    const existing=await db.prepare("SELECT id FROM probation_cases WHERE account_group_id=? AND employee_id=? AND employee_user_id='' AND deleted_at IS NULL AND stage<>'archived'")
      .bind(scope.accountGroupId,employee.id).first<string>("id");
    if (existing) record=await caseForVerification(existing,employee.id);
  }
  let account: RosterAccountResult = {kind:"unverified"};
  let directoryUnavailable=false;
  if (
    hasIdentity(row) &&
    apps &&
    row.web_app === apps.webApp &&
    row.hr_app === apps.hrApp &&
    row.tenant_key === apps.tenant
  ) {
    let profile;
    try {
      profile = await verify(row.union_id);
    } catch (error) {
      if (
        !(error instanceof FeishuError) &&
        !(
          error instanceof DOMException &&
          (error.name === "TimeoutError" || error.name === "AbortError")
        )
      )
        throw error;
      directoryUnavailable=true;
    }
    if (
      profile &&
      profile.openId === row.hr_open_id &&
      profile.unionId === row.union_id
    ) {
      const tenantUser =
        profile.userId && feishuPersonIdPatterns.user_id.test(profile.userId)
          ? profile.userId
          : "";
      account = await retryConcurrentWrite(async () => {
        await revalidateTenantScope(db,scope);
        const currentCase=record ? await caseForVerification(record.id,employee.id) : undefined;
        return prepareAccount(db, scope, row, employee, tenantUser,currentCase);
      });
    }
  }
  if (account.kind==="review") return {
    employeeId:employee.id,linked:false,review:account.review,
    message:account.review.roles.length ? "请先调整本案的经办人。" : "网页登录和企业通讯录各有一个账号，需要核对飞书连接。",
  };
  if (account.kind==="linked") return {
    employeeId:employee.id,linked:true,linkedUserId:account.userId,
    message:record ? "员工业务账号已核实。" : "员工业务账号已核实，可以继续建档。",
  };
  return {
    employeeId:employee.id,linked:false,
    message:directoryUnavailable ? "飞书通讯录暂时未返回身份，档案已保留，可稍后再核对。" : input.employeeId ? "暂未核实员工的公司账号，请核对花名册工号和本人飞书信息后再试。" : "员工主档已准备好，可以先建立试用期档案。核实本人账号后，主管就能发出目标。",
  };
}
