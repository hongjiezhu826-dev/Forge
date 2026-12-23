import type { RecruitmentActor } from "./types";

export type LegacyMigrationDependencies = {
  migrate(actor: RecruitmentActor): Promise<Record<string, unknown>>;
};

export async function migrateLegacyRecruitment(
  dependencies: LegacyMigrationDependencies,
  actor: RecruitmentActor,
): Promise<Record<string, unknown>> {
  return dependencies.migrate(actor);
}
