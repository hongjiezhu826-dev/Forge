"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { extractProjectMaterial } from "../workbench/materialReader";
import type { Material } from "./types";
import {
  MAX_QUALIFICATION_ATTACHMENT_BYTES,
  QUALIFICATION_UPLOAD_PART_BYTES,
  readQualificationUploadJson,
} from "./uploadPolicy";

export type QualificationAttachmentEntityType = "employee" | "standard" | "review_case";

function noExtractionMaterial(file: File) {
  return {
    id: crypto.randomUUID(),
    name: file.name,
    mimeType: file.type || "application/octet-stream",
    size: file.size,
    addedAt: new Date().toISOString(),
    status: "ready" as const,
    excerpt: "",
    locations: [],
    content: "",
  };
}

export async function extractQualificationMaterial(file: File) {
  if (file.size > MAX_QUALIFICATION_ATTACHMENT_BYTES) {
    throw new Error("单个附件支持最大 512MB，请拆分后再上传。");
  }
  try {
    const material = await extractProjectMaterial(file);
    return { material, extracted: Boolean(material.content.trim()) };
  } catch {
    return { material: noExtractionMaterial(file), extracted: false };
  }
}

export async function uploadQualificationAttachment(
  file: File,
  entityType: QualificationAttachmentEntityType,
  entityId: string,
  excerpt: string,
  onProgress: (progress: number) => void,
  onPrepared?: (objectKey: string) => void,
): Promise<Material> {
  if (file.size > MAX_QUALIFICATION_ATTACHMENT_BYTES) {
    throw new Error("单个附件支持最大 512MB，请拆分后再上传。");
  }
  const initResponse = await fetch("/api/qualification/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "multipart-init", entityType, entityId, name: file.name, size: file.size }),
  });
  const init = await readQualificationUploadJson(initResponse, "无法创建附件上传。");
  const objectKey = String(init.objectKey ?? "");
  const uploadId = String(init.uploadId ?? "");
  if (!objectKey || !uploadId) throw new Error("无法创建附件上传会话。");
  onPrepared?.(objectKey);

  const parts: Array<{ partNumber: number; etag: string }> = [];
  try {
    const partCount = Math.max(1, Math.ceil(file.size / QUALIFICATION_UPLOAD_PART_BYTES));
    for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
      const start = (partNumber - 1) * QUALIFICATION_UPLOAD_PART_BYTES;
      const end = Math.min(file.size, start + QUALIFICATION_UPLOAD_PART_BYTES);
      const partResponse = await fetch("/api/qualification/files", {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Qualification-Object-Key": objectKey,
          "X-Qualification-Upload-Id": uploadId,
          "X-Qualification-Part-Number": String(partNumber),
        },
        body: file.slice(start, end),
      });
      const part = await readQualificationUploadJson(partResponse, "附件分片上传失败。");
      const etag = String(part.etag ?? "");
      if (!etag) throw new Error("附件分片上传结果无效。");
      parts.push({ partNumber, etag });
      onProgress(Math.round((end / file.size) * 100));
    }
    const completeResponse = await fetch("/api/qualification/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "multipart-complete", objectKey, uploadId, parts, excerpt }),
    });
    const complete = await readQualificationUploadJson(completeResponse, "附件上传未完成。");
    return (complete.material ?? {}) as Material;
  } catch (cause) {
    void fetch("/api/qualification/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "multipart-abort", objectKey, uploadId }),
    }).catch(() => undefined);
    throw cause;
  }
}
