import type { RecruitmentActionContext } from "./service";

export type RecruitmentNamedActionOperation = (
  context: RecruitmentActionContext,
) => Promise<Record<string, unknown>>;

export type RecruitmentNamedActionOperations = Partial<Record<string, RecruitmentNamedActionOperation>>;

export function namedActionHandler(
  operations: RecruitmentNamedActionOperations,
  operationName: string,
) {
  return async (context: RecruitmentActionContext) => {
    const operation = operations[operationName];
    if (!operation) throw new Error(`recruitment_named_action_missing:${operationName}`);
    return operation(context);
  };
}
