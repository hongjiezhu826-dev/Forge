import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";

export type CompensationActor = Pick<AuthenticatedUser, "userId" | "username" | "role" | "accountGroup">;

export async function compensationScope(database: D1Database, actor: CompensationActor): Promise<TenantScope> {
  const scope = await revalidateTenantScope(database, requireTenantScope(actor));
  if (scope.actorUserId !== actor.userId || scope.actorUsername.toLowerCase() !== actor.username.toLowerCase()
    || scope.effectiveRole !== actor.role) throw expectedHttpError("access_denied");
  return scope;
}

/** Metadata authorization is required as well; legacy objects belong only to the one-time Example Organization migration. */
export function compensationObjectBelongsToGroup(scope: TenantScope, key: string): boolean {
  if (!key || key.length > 1024 || /[\\\u0000-\u001f\u007f]/u.test(key)
    || key.split("/").some((part) => !part || part === "." || part === "..")) return false;
  return key.startsWith(`account-groups/${scope.accountGroupId}/compensation-intelligence/`)
    || (scope.accountGroupId === "ag_example" && key.startsWith("compensation-intelligence/"));
}
