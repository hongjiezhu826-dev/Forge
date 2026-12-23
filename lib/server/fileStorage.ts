import type { FileCompensationInput } from "../../db/fileCompensations";
import { hashLogSubject, logServerEvent } from "./safeLogger";

function defaultRecordId(value: unknown): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "";
  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = Object.getOwnPropertyDescriptor(value, "id");
  } catch {
    return "";
  }
  return descriptor && "value" in descriptor && typeof descriptor.value === "string"
    ? descriptor.value
    : "";
}

function recordIdForValue<T>(value: T, selector?: (value: T) => string): string {
  if (!selector) return defaultRecordId(value);
  try {
    const selected = selector(value);
    return typeof selected === "string" ? selected : "";
  } catch {
    return "";
  }
}

async function logQueueFailure(objectKey: string, reasonCode: string): Promise<void> {
  try {
    logServerEvent("error", {
      event: "storage.registration.failed",
      requestId: crypto.randomUUID(),
      route: "/api/internal/file-storage",
      outcome: "failed",
      reasonCode,
      subjectHash: await hashLogSubject(objectKey),
      errorName: "StorageError",
    });
  } catch {
    // Cleanup ordering and the original registration result remain authoritative.
  }
}

export async function persistStoredFile<T>(input: {
  bucket: Pick<R2Bucket, "delete">;
  objectKey: string;
  domain: string;
  persist: () => Promise<T>;
  afterPersist?: (value: T) => Promise<void>;
  enqueueCompensation: (job: FileCompensationInput) => Promise<void>;
  recordId?: (value: T) => string;
}): Promise<{ value: T; warning?: "post_registration_failed" }> {
  let value: T;
  try {
    value = await input.persist();
  } catch (cause) {
    try {
      await input.bucket.delete(input.objectKey);
    } catch {
      try {
        await input.enqueueCompensation({
          kind: "delete-unregistered-object",
          objectKey: input.objectKey,
          domain: input.domain,
          reasonCode: "registration_failed_rollback_failed",
        });
      } catch {
        await logQueueFailure(input.objectKey, "rollback_compensation_enqueue_failed");
      }
    }
    throw cause;
  }

  if (!input.afterPersist) return { value };
  try {
    await input.afterPersist(value);
    return { value };
  } catch {
    try {
      await input.enqueueCompensation({
        kind: "post-registration-failure",
        objectKey: input.objectKey,
        domain: input.domain,
        recordId: recordIdForValue(value, input.recordId),
        reasonCode: "post_registration_failed",
      });
    } catch {
      await logQueueFailure(input.objectKey, "post_registration_compensation_enqueue_failed");
    }
    return { value, warning: "post_registration_failed" };
  }
}
