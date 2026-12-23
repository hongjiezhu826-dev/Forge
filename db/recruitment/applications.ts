import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function applicationActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    create_application: namedActionHandler(operations, "createApplication"), transition_application: namedActionHandler(operations, "transitionApplication"), restore_recycled_application: namedActionHandler(operations, "restoreRecycledApplication"), delete_application: namedActionHandler(operations, "deleteApplication"),
  };
}
