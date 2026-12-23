export type FeishuWorkStatusItem = {
  id: string; kind: string; status: string; deliveryStatus: string;
  errorCode: string; updatedAt: string; path: string | null;
  recoveryDeliveryId?: string;
};
export type FeishuIntegrationStatus = {
  work: FeishuWorkStatusItem[];
  backlog?: { pending: number; failed: number; needsReview: number; deliveryFailed?: number; deliveryNeedsReview?: number; errors?: { category: string; count: number }[] };
};
