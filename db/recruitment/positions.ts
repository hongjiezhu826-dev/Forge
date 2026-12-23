import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function positionActionHandlers(operations: RecruitmentNamedActionOperations) {
  return { create_position: namedActionHandler(operations, "createPosition"), update_position: namedActionHandler(operations, "updatePosition"), delete_position: namedActionHandler(operations, "deletePosition") };
}
