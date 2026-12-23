export const offlineResultLabels = {
  interview_passed: "面试通过",
  offer: "已发OFFER",
  hired: "已入职",
} as const;

export type OfflineResult = keyof typeof offlineResultLabels;

/** A company decision precedes delivery and the candidate's own response. */
export function canRecordEmployerHire(stage: string) {
  return ["new", "screening", "interview", "interview_passed"].includes(stage);
}

const offlineFrom: Record<OfflineResult, readonly string[]> = {
  interview_passed: ["new", "screening", "interview"],
  offer: ["new", "screening", "interview", "interview_passed"],
  hired: ["new", "screening", "interview", "interview_passed", "offer", "accepted"],
};

export function canRecordOfflineResult(from: string, to: string): to is OfflineResult {
  return Object.hasOwn(offlineFrom, to) && offlineFrom[to as OfflineResult].includes(from);
}
