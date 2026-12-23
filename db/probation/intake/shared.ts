import { feishuPersonIdPatterns } from "../../../lib/server/feishuClient";
import { DomainError } from "../../../lib/server/httpErrors";
import type { TenantScope } from "../../accountGroupTypes";
import type { Source } from "./types";

export const employeeFields =
  "id,employee_no,name,center_id,department_id,position,employment_status,status,deleted_at,version";

export function conflict(message: string): never {
  throw new DomainError({
    code: "PROBATION_ROSTER_REVIEW",
    status: 409,
    publicMessage: message,
    reasonCode: "probation_roster_review",
  });
}

export function names(row: Source): string[] {
  const aliases: unknown = JSON.parse(row.aliases_json);
  return [
    row.name,
    ...(Array.isArray(aliases)
      ? aliases.filter((s): s is string => typeof s === "string" && !!s)
      : []),
  ];
}

export function hasIdentity(row: Source) {
  return (
    !!row.web_app &&
    !!row.hr_app &&
    !!row.tenant_key &&
    !row.conflict &&
    feishuPersonIdPatterns.open_id.test(row.web_open_id) &&
    feishuPersonIdPatterns.open_id.test(row.hr_open_id) &&
    feishuPersonIdPatterns.union_id.test(row.union_id)
  );
}

export function audit(
  db: D1Database,
  scope: TenantScope,
  id: string,
  action: string,
  detail: string,
  now: string,
) {
  return db
    .prepare(
      `INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
    VALUES(?,?,?,?,?,?,'{}','{}',?)`,
    )
    .bind(
      scope.accountGroupId,
      crypto.randomUUID(),
      id,
      scope.actorUsername,
      action,
      detail,
      now,
    );
}
