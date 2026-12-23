import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles, rolePermission } from "./access";
import { internalRoleOverview, type ReviewDateRange } from "./internalRead";
import { mapOrgDirectory, type MapSide } from "./relationship";
import { withCurrentRoleJds } from "./roleJd";
import { listMapRoles } from "./roles";
import { listSuccessionRosterSummaries } from "./successionRoster";
import { externalSummary } from "./sourcing";
import {sourcingRoleLabels} from "./sourcingJobs";
import { roleStandardChoices } from "./roleStandards";

type OverviewOptions = { period?: string; today?: string; side?: MapSide; successionOnly?: boolean };

async function visiblePeriods(db: D1Database, scope: TenantScope) {
  const internal = rolePermission(scope, "internal");
  const result = await db
    .prepare(
      `SELECT DISTINCT p.starts_on AS start, p.ends_on AS end
    FROM tm_review_periods p
    WHERE p.account_group_id=? AND EXISTS(
      SELECT 1 FROM ${currentMapRoles} r
      WHERE r.account_group_id=p.account_group_id AND r.center_id=p.center_id
        AND r.department_id=p.department_id AND (${internal.sql})
    )
    ORDER BY p.starts_on DESC, p.ends_on DESC`,
    )
    .bind(scope.accountGroupId, ...internal.bindings)
    .all<ReviewDateRange>();
  return result.results.map((item) => ({
    ...item,
    id: `${item.start}/${item.end}`,
  }));
}

export async function mapOverview(
  db: D1Database,
  scope: TenantScope,
  options: OverviewOptions = {},
) {
  const allowedRoles = await listMapRoles(db, scope);
  const canConfigure = managesTalentDevelopment(scope.effectiveRole);
  const activePositions = new Set(allowedRoles.map(role => role.orgPositionId));
  const availableStandards = canConfigure
    ? (await roleStandardChoices(db, scope)).standards.filter(standard => !activePositions.has(standard.orgPositionId))
    : undefined;
  const side = options.side;
  const roles = await withCurrentRoleJds(db,scope.accountGroupId,side ? allowedRoles.filter((role) => role[side]) : allowedRoles);
  const successionRosters = await listSuccessionRosterSummaries(db, scope,
    side === "external" ? [] : roles.filter(role => role.internal), options.successionOnly);
  const recruitingLabels=side==="external" ? await sourcingRoleLabels(db,scope.accountGroupId,roles.map(r=>r.id)) : undefined;
  const periods = !options.successionOnly && side !== "external" && roles.some((role) => role.internal)
    ? await visiblePeriods(db, scope)
    : [];
  const today =
    options.today ??
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
      new Date(),
    );
  const period = options.period
    ? (periods.find((item) => item.id === options.period) ?? null)
    : (periods.find((item) => item.start <= today && today <= item.end) ??
      periods.find((item) => item.start <= today) ??
      periods[0] ??
      null);
  if (options.period && !period) throw expectedHttpError("resource_not_found");

  const rows = [];
  // Bound concurrent reads for the SQLite-backed runtime, even for a large department.
  for (let start = 0; start < roles.length; start += 6) {
    rows.push(
      ...(await Promise.all(
        roles.slice(start, start + 6).map(async (r) => {
          const [internal, external] = await Promise.all([
            !options.successionOnly && side !== "external" && r.internal ? internalRoleOverview(db, scope, r.id, period) : null,
            side !== "internal" && r.external ? externalSummary(db, scope, r.id) : null,
          ]);
          const source=recruitingLabels?.get(r.id);
          return { ...r,...(source && {title:source.title ?? r.title,sourcingJobId:source.id}),
            ...successionRosters.get(r.id), internal: internal?.summary ?? null, succession: internal?.succession ?? null, canSource: Boolean(r.external), external };
        }),
      )),
    );
  }
  return {
    roles: rows,
    ...(availableStandards && { availableStandards }),
    directory: (side === "external" ? managesTalentDevelopment(scope.effectiveRole) : !roles.length)
      ? await mapOrgDirectory(db, scope) : null,
    periods,
    period,
    canConfigure,
    username: scope.actorUsername,
  };
}
export type Overview = Awaited<ReturnType<typeof mapOverview>>;
