import { invalid } from "../../lib/probation/validation";
import type { TenantScope } from "../accountGroupTypes";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
export async function hash(data: unknown) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(canonical(data))),
  );
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export function requestKey(id: string) {
  if (typeof id !== "string" || !id.trim() || id.length > 128)
    invalid("请重新提交本次操作。");
}
export function recordCaseRequest(
  db: D1Database,
  scope: TenantScope,
  id: string,
  requestId: string,
  digest: string,
  json: string,
) {
  return db.prepare(
    "INSERT INTO probation_requests(account_group_id,actor_id,request_id,case_id,payload_hash,result_json) VALUES(?,?,?,?,?,?)",
  ).bind(scope.accountGroupId, scope.actorUserId, requestId, id, digest, json);
}
