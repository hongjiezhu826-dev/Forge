/** A retry or receipt belongs to the Feishu app that sent the original card. */
export function probationDeliveryBinding(appId: string, bindingId: string) {
  return appId + ":" + bindingId;
}
