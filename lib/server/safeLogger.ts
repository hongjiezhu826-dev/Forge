export type SafeLogInput = {
  event: string;
  requestId: string;
  route: string;
  status?: number;
  outcome?: "succeeded" | "failed" | "denied" | "retrying";
  reasonCode?: string;
  subjectHash?: string;
  errorName?: "DomainError" | "UnknownError" | "CredentialError" | "UpstreamResponseError" | "StorageError";
};

const FORBIDDEN_LOG_KEY = /password|token|cookie|authorization|body|content|attachment|username|email|phone|sql/iu;
const ALLOWED_LOG_KEYS = new Set([
  "event", "requestId", "route", "status", "outcome", "reasonCode", "subjectHash", "errorName",
]);
const EVENT = /^(?=.{3,64}$)[a-z0-9]+(?:[._-][a-z0-9]+){1,7}$/u;
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/u;
const ROUTE = /^\/api\/[a-z0-9/_-]{1,120}$/u;
const REASON = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const SUBJECT_HASH = /^[a-f0-9]{64}$/u;
const LEVELS: ReadonlySet<string> = new Set(["info", "warn", "error"]);
const OUTCOMES: ReadonlySet<string> = new Set(["succeeded", "failed", "denied", "retrying"]);
const ERROR_NAMES: ReadonlySet<string> = new Set(["DomainError", "UnknownError", "CredentialError", "UpstreamResponseError", "StorageError"]);

function readLogInputOnce(input: SafeLogInput): Record<string, unknown> {
  let keys: (string | symbol)[];
  try {
    keys = Reflect.ownKeys(input);
  } catch {
    throw new Error("unsafe log field");
  }

  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    if (typeof key !== "string" || !ALLOWED_LOG_KEYS.has(key) || FORBIDDEN_LOG_KEY.test(key)) {
      throw new Error("unsafe log field");
    }

    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(input, key);
    } catch {
      throw new Error("unsafe log field");
    }
    if (!descriptor?.enumerable) throw new Error("unsafe log field");

    try {
      values[key] = "value" in descriptor ? descriptor.value : descriptor.get?.call(input);
    } catch {
      throw new Error("unsafe log value");
    }
  }
  return values;
}

function safeLogSnapshot(input: SafeLogInput): SafeLogInput {
  const values = readLogInputOnce(input);
  const event = values.event;
  const requestId = values.requestId;
  const route = values.route;
  if (typeof event !== "string" || !EVENT.test(event)) throw new Error("unsafe log value");
  if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) throw new Error("unsafe log value");
  if (typeof route !== "string" || !ROUTE.test(route)) throw new Error("unsafe log value");

  const status = values.status;
  if (status !== undefined && (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599)) {
    throw new Error("unsafe log value");
  }
  const outcome = values.outcome;
  if (outcome !== undefined && (typeof outcome !== "string" || !OUTCOMES.has(outcome))) {
    throw new Error("unsafe log value");
  }
  const reasonCode = values.reasonCode;
  if (reasonCode !== undefined && (typeof reasonCode !== "string" || !REASON.test(reasonCode))) {
    throw new Error("unsafe log value");
  }
  const subjectHash = values.subjectHash;
  if (subjectHash !== undefined && (typeof subjectHash !== "string" || !SUBJECT_HASH.test(subjectHash))) {
    throw new Error("unsafe log value");
  }
  const errorName = values.errorName;
  if (errorName !== undefined && (typeof errorName !== "string" || !ERROR_NAMES.has(errorName))) {
    throw new Error("unsafe log value");
  }

  return {
    event,
    requestId,
    route,
    ...(status === undefined ? {} : { status }),
    ...(outcome === undefined ? {} : { outcome: outcome as NonNullable<SafeLogInput["outcome"]> }),
    ...(reasonCode === undefined ? {} : { reasonCode }),
    ...(subjectHash === undefined ? {} : { subjectHash }),
    ...(errorName === undefined ? {} : { errorName: errorName as NonNullable<SafeLogInput["errorName"]> }),
  };
}

export async function hashLogSubject(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function logServerEvent(level: "info" | "warn" | "error", input: SafeLogInput): void {
  if (typeof level !== "string" || !LEVELS.has(level)) throw new Error("unsafe log value");
  const snapshot = safeLogSnapshot(input);
  const record: Record<string, string | number> = {
    timestamp: new Date().toISOString(),
    level,
    event: snapshot.event,
    requestId: snapshot.requestId,
    route: snapshot.route,
  };
  if (snapshot.status !== undefined) record.status = snapshot.status;
  if (snapshot.outcome !== undefined) record.outcome = snapshot.outcome;
  if (snapshot.reasonCode !== undefined) record.reasonCode = snapshot.reasonCode;
  if (snapshot.subjectHash !== undefined) record.subjectHash = snapshot.subjectHash;
  if (snapshot.errorName !== undefined) record.errorName = snapshot.errorName;
  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
