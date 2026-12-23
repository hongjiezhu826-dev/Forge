import type { TenantScope } from "../accountGroupTypes";
import {
  runTenantTransaction,
  tenantTransactionCheck,
} from "../tenantTransactions";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { Predicate } from "./access";

export type Data = Record<string, unknown>;
export type Entity = { id: string; version: number };
export function text(value: unknown, max = 160, required = true): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (v.length > max || (required && !v))
    throw expectedHttpError("invalid_request");
  return v;
}
export function version(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw expectedHttpError("invalid_request");
  return value;
}
export function date(value: unknown, required = true) {
  const v = text(value, 10, required);
  if (!v) return "";
  const d = new Date(v + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(d.getTime()) ||
    d.toISOString().slice(0, 10) !== v
  )
    throw expectedHttpError("invalid_request");
  return v;
}
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, ordered(v)]),
    );
  return value;
}
export async function commandHash(value: unknown) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(ordered(value))),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
type Work = {
  entity: Entity;
  statements: D1PreparedStatement[];
  checks?: D1PreparedStatement[];
  required?: number[];
};
export async function commandReceipt(
  db: D1Database,
  scope: TenantScope,
  action: string,
  input: Data,
  access: Predicate,
) {
  const requestId = text(input.requestId, 128),
    group = scope.accountGroupId;
  const fingerprint = await commandHash({ action, input });
  async function replay() {
    const result = await db
      .prepare(
        `SELECT fingerprint,entity_id id,entity_version version FROM tm_commands WHERE account_group_id=? AND actor_id=? AND request_id=? AND (${access.sql})`,
      )
      .bind(group, scope.actorUserId, requestId, ...access.bindings)
      .first<Entity & { fingerprint: string }>();
    if (result && result.fingerprint !== fingerprint)
      throw expectedHttpError("state_conflict");
    return result ? { id: result.id, version: result.version } : null;
  }
  const insert = (entity: Entity) =>
    db
      .prepare(
        "INSERT INTO tm_commands(account_group_id,actor_id,request_id,fingerprint,entity_id,entity_version,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        group,
        scope.actorUserId,
        requestId,
        fingerprint,
        entity.id,
        entity.version,
        new Date().toISOString(),
      );
  return { replay, insert };
}
export async function command(
  db: D1Database,
  scope: TenantScope,
  action: string,
  input: Data,
  access: Predicate,
  work: () => Promise<Work>,
): Promise<Entity> {
  const { replay, insert } = await commandReceipt(
    db,
    scope,
    action,
    input,
    access,
  );
  const prior = await replay();
  if (prior) return prior;
  try {
    const { entity, statements, checks = [], required = [] } = await work();
    const receipt = insert(entity);
    await runTenantTransaction(db, scope, [...statements, receipt], {
      checks: [
        tenantTransactionCheck(db, access.sql, ...access.bindings),
        ...checks,
      ],
      requiredChanges: required,
    });
    return entity;
  } catch (error) {
    const won = await replay();
    if (won) return won;
    if (
      error instanceof Error &&
      /UNIQUE constraint failed/.test(error.message)
    )
      throw expectedHttpError("state_conflict");
    throw error;
  }
}
