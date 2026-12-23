import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function requisitionActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    create_requisition: namedActionHandler(operations, "createRequisition"), update_requisition: namedActionHandler(operations, "updateRequisition"), transition_requisition: namedActionHandler(operations, "transitionRequisition"),
    assign: namedActionHandler(operations, "assign"), unassign: namedActionHandler(operations, "unassign"), add_participant: namedActionHandler(operations, "addParticipant"), remove_participant: namedActionHandler(operations, "removeParticipant"), delete_requisition: namedActionHandler(operations, "deleteRequisition"),
  };
}
