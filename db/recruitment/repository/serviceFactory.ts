import { createNamedRecruitmentActionHandlers, createRecruitmentService, type RecruitmentService } from "../service";
import { createRecruitmentRepository, readRecruitmentWorkspace } from "../repository";
import { createRecruitmentNamedActionPersistence } from "./actions";
import { ready, scopeFor } from "./core";
import { projectRecruitmentWorkspace } from "./workspace";
import type { RecruitmentActor } from "../types";
import { requireTenantScope } from "../../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../../lib/server/httpErrors";

export type RecruitmentServiceFactoryDependencies = {
  clock: () => Date;
  idFactory: () => string;
};

/** Production-only composition root; the public facade never receives D1 access. */
export async function createProductionRecruitmentService(
  dependencies: RecruitmentServiceFactoryDependencies,
  actor: RecruitmentActor,
): Promise<RecruitmentService> {
  const database = await ready();
  const tenant = requireTenantScope(actor);
  const repository = createRecruitmentRepository(database, tenant);
  function assertServiceActor(requester: RecruitmentActor) {
    const current = requireTenantScope(requester);
    if (current.accountGroupId !== tenant.accountGroupId || current.actorUserId !== tenant.actorUserId) {
      throw expectedHttpError("access_denied");
    }
  }

  const service = createRecruitmentService({
    repository,
    clock: dependencies.clock,
    idFactory: dependencies.idFactory,
    readWorkspace: (requester, options) => {
      assertServiceActor(requester);
      return readRecruitmentWorkspace(database, requester, options);
    },
    projectWorkspace: (actor, scope, rows, at) => projectRecruitmentWorkspace(database, actor, scope, rows, at),
    handlers: createNamedRecruitmentActionHandlers(createRecruitmentNamedActionPersistence({
      database,
      repository,
      idFactory: dependencies.idFactory,
    })),
  });
  return {
    getWorkspace: service.getWorkspace,
    async runAction(requester, action, input) {
      assertServiceActor(requester);
      await scopeFor(database, requester);
      return service.runAction(requester, action, input);
    },
  };
}
