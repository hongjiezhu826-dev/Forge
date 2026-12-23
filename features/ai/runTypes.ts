export const AI_RUN_STATUSES = [
  "queued",
  "running",
  "canceling",
  "canceled",
  "failed",
  "succeeded",
  "reviewed",
  "applied",
  "rejected",
  "audited",
] as const;

export const AI_RUN_STORES = ["generic", "recruitment"] as const;

export const AI_RUN_SURFACES = [
  'feishu-meeting-actions',
  "feishu-assistant",
  "quickstart",
  "rookie",
  "workbench",
  "project-partner",
  "project-deliverable-lens",
  "project-stakeholder-strategy",
  "recruitment",
  "recruitment-mail",
  "qualification",
  "compensation",
  "performance",
  "talent-development",
  "ai-runs",
] as const;

export const AI_REVIEW_DECISIONS = ["accept", "revise", "overturn", "reject"] as const;

export type AiRunStatus = typeof AI_RUN_STATUSES[number];
export type AiRunStore = typeof AI_RUN_STORES[number];
export type AiRunSurface = typeof AI_RUN_SURFACES[number];
export type AiReviewDecision = typeof AI_REVIEW_DECISIONS[number];
export type AiRunPreflightStatus = "not-ready" | "ready";
export type AiRunKey = string & { readonly __aiRunKey: unique symbol };

export type AiRunRef = Readonly<{
  /** Server-pinned enterprise for background execution; public run keys are not authority. */
  accountGroupId?: string;
  id: string;
  store: AiRunStore;
}>;

export type AiRunProgress = Readonly<{
  elapsedMs: number;
  heartbeatAt: string;
  percent: number;
  phase: string;
  queuedAt: string;
}>;

export type AiRunError = Readonly<{
  code: string;
  correlationId: string;
  dataPreserved: boolean;
  diagnostics?: Readonly<Record<string, boolean | number | string>>;
  nextAction: "retry" | "fix-input" | "request-access" | "contact-owner";
  reason: string;
  title: string;
}>;

export type AiReview = Readonly<{
  decision: AiReviewDecision | "pending";
  note: string;
  reviewedAt: string;
  reviewerUsername: string;
}>;

export type AiApplyReceipt = Readonly<{
  accountGroupId?: string;
  afterSnapshot: unknown;
  auditId: string;
  beforeSnapshot: unknown;
  correctionOfReceiptId: string;
  createdAt: string;
  errorCode: string;
  id: string;
  idempotencyKey: string;
  plannedSnapshot: unknown;
  reviewerUsername: string;
  runKey: AiRunKey;
  status: "pending" | "applied" | "failed";
  surface: AiRunSurface;
  targetId: string;
  targetType: string;
  targetVersionAfter: number;
  targetVersionBefore: number;
  updatedAt: string;
}>;

export type AiApplyReceiptRef = Pick<AiApplyReceipt, "id" | "accountGroupId">;

export type AiRunView = Readonly<{
  completedAt: string;
  error: AiRunError | null;
  inputSnapshot: unknown;
  model: string;
  outputSnapshot: unknown;
  progress: AiRunProgress;
  projectId: string;
  promptVersion: string;
  receipt: AiApplyReceipt | null;
  ref: AiRunRef;
  retryOfRunKey: AiRunKey | null;
  review: AiReview;
  runKey: AiRunKey;
  schemaVersion: string;
  sourceId: string;
  sourcePath: string;
  startedAt: string;
  status: AiRunStatus;
  surface: AiRunSurface;
  /** Display label; sourceId remains the original business identity. */
  taskName?: string;
  updatedAt: string;
  username: string;
}>;

export const AI_RUN_TRANSITIONS = {
  queued: ["running", "canceling", "canceled"],
  running: ["canceling", "canceled", "failed", "succeeded"],
  canceling: ["canceled", "failed"],
  canceled: [],
  failed: [],
  succeeded: ["reviewed", "rejected"],
  reviewed: ["applied", "rejected"],
  applied: ["audited"],
  rejected: ["audited"],
  audited: [],
} as const satisfies Record<AiRunStatus, readonly AiRunStatus[]>;

export function canTransitionAiRun(from: AiRunStatus, to: AiRunStatus) {
  return (AI_RUN_TRANSITIONS[from] as readonly AiRunStatus[]).includes(to);
}

const RUN_KEY_PREFIX = "ar1.";
const BASE64_URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function encodeBase64Url(bytes: Uint8Array) {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const value = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    output += BASE64_URL_ALPHABET[(value >>> 18) & 63];
    output += BASE64_URL_ALPHABET[(value >>> 12) & 63];
    if (second !== undefined) output += BASE64_URL_ALPHABET[(value >>> 6) & 63];
    if (third !== undefined) output += BASE64_URL_ALPHABET[value & 63];
  }
  return output;
}

function decodeBase64Url(value: string) {
  if (!value || !/^[A-Za-z0-9_-]+$/u.test(value) || value.length % 4 === 1) {
    throw new Error("AI_RUN_KEY_INVALID");
  }
  const bytes: number[] = [];
  let bits = 0;
  let buffer = 0;
  for (const character of value) {
    const digit = BASE64_URL_ALPHABET.indexOf(character);
    if (digit < 0) throw new Error("AI_RUN_KEY_INVALID");
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 255);
      buffer &= (1 << bits) - 1;
    }
  }
  if (bits > 0 && buffer !== 0) throw new Error("AI_RUN_KEY_INVALID");
  return new Uint8Array(bytes);
}

function validRef(value: unknown): value is [AiRunStore, string] {
  return Array.isArray(value)
    && value.length === 2
    && AI_RUN_STORES.includes(value[0] as AiRunStore)
    && typeof value[1] === "string"
    && value[1].length > 0
    && value[1].length <= 512
    && !/[\u0000-\u001f\u007f]/u.test(value[1]);
}

export function encodeAiRunRef(ref: AiRunRef): AiRunKey {
  if (!validRef([ref.store, ref.id])) throw new Error("AI_RUN_REF_INVALID");
  const payload = new TextEncoder().encode(JSON.stringify([ref.store, ref.id]));
  return `${RUN_KEY_PREFIX}${encodeBase64Url(payload)}` as AiRunKey;
}

export function decodeAiRunKey(runKey: string): AiRunRef {
  try {
    if (!runKey.startsWith(RUN_KEY_PREFIX)) throw new Error("AI_RUN_KEY_INVALID");
    const payload = new TextDecoder("utf-8", { fatal: true })
      .decode(decodeBase64Url(runKey.slice(RUN_KEY_PREFIX.length)));
    const parsed: unknown = JSON.parse(payload);
    if (!validRef(parsed)) throw new Error("AI_RUN_KEY_INVALID");
    return { store: parsed[0], id: parsed[1] };
  } catch {
    throw new Error("AI_RUN_KEY_INVALID");
  }
}
