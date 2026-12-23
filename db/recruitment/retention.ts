import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function retentionActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    delete_offer_delivery: namedActionHandler(operations, "deleteOfferDelivery"),
    restore_recycle_item: namedActionHandler(operations, "restoreRecycleItem"),
    purge_recycle_item: namedActionHandler(operations, "purgeRecycleItem"),
  };
}
