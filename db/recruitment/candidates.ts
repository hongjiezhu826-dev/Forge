import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function candidateActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    set_candidate_position_link: namedActionHandler(operations, "setCandidatePositionLink"),
    create_candidate: namedActionHandler(operations, "createCandidate"), update_candidate: namedActionHandler(operations, "updateCandidate"), promote_candidate: namedActionHandler(operations, "promoteCandidate"), archive_candidate: namedActionHandler(operations, "archiveCandidate"), delete_candidate: namedActionHandler(operations, "deleteCandidate"),
  };
}
