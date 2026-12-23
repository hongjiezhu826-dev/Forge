"use client";

import { FileIcon } from "@react-symbols/icons/utils";
import { AlertCircle, CheckCircle2, Clock, RotateCcw } from "lucide-react";
import { m as motion } from "motion/react";
import * as React from "react";
import { useDropzone } from "react-dropzone";
import { toneCn } from "../cn";
import type { ToneLocale } from "../format";
import { TONE_ICON_STROKE, ToneIconTrash, ToneIconUpload } from "../icons";
import { resolveToneTransition, TONE_SPRING_SNAPPY } from "../motion-tokens";
import { useToneLocale, useToneMotionMode } from "../runtime";
import { ToneAnimatedItem, ToneAnimatedList } from "./animated-list";
import { useToneFieldContext, useToneFormError } from "./field";
import { ToneCollapse } from "./presence";
import { ToneProgress } from "./progress";

/**
 * 5. ToneFileDropzone — Drag-over spring frame + popLayout upload queue with File[] delivery,
 * validation rejection feedback, upload state machine, retry, and thumbnail preview.
 */
export type ToneUploadFileStatus = "queued" | "uploading" | "done" | "error";

export interface ToneUploadFile {
  id: string;
  name: string;
  size: string;
  progress: number;
  status?: ToneUploadFileStatus;
  error?: string;
}

export interface ToneRejectedFile {
  file: File;
  reason: "accept" | "maxSize" | "maxFiles";
}

function fileMatchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const rules = accept
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  const lowerName = file.name.toLowerCase();
  const lowerType = (file.type || "").toLowerCase();
  return rules.some((rule) => {
    if (rule === "*" || rule === "*/*") return true;
    if (rule.startsWith(".")) return lowerName.endsWith(rule);
    if (rule.endsWith("/*")) return lowerType.startsWith(rule.slice(0, -1));
    return lowerType === rule;
  });
}

function formatMaxBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export interface ToneFileDropzoneProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "onDrop"
> {
  files: ReadonlyArray<ToneUploadFile>;
  onAddFiles?: (names: string[]) => void;
  onFiles?: (names: string[]) => void;
  onFilesSelected?: (files: File[]) => void;
  onReject?: (rejected: ToneRejectedFile[]) => void;
  onRemoveFile: (id: string) => void;
  onRetryFile?: (id: string) => void;
  accept?: string;
  required?: boolean;
  maxSizeBytes?: number;
  maxFiles?: number;
  multiple?: boolean;
  disabled?: boolean;
  error?: string | boolean | null;
  id?: string;
  name?: string;
  hint?: string;
  locale?: ToneLocale;
  className?: string;
}

function resolveToneUploadFileStatus(file: ToneUploadFile): ToneUploadFileStatus {
  if (file.status) return file.status;
  if (file.error) return "error";
  if (file.progress >= 100) return "done";
  if (file.progress > 0) return "uploading";
  return "queued";
}

export const ToneFileDropzone = React.forwardRef<HTMLDivElement, ToneFileDropzoneProps>(
  function ToneFileDropzone(
    {
      files,
      onAddFiles,
      onFiles,
      onFilesSelected,
      onReject,
      onRemoveFile,
      onRetryFile,
      accept,
      required,
      maxSizeBytes,
      maxFiles,
      multiple = true,
      disabled: disabledProp,
      error,
      id: idProp,
      name,
      hint,
      locale: localeProp,
      className = "",
      "aria-labelledby": ariaLabelledbyProp,
      "aria-describedby": ariaDescribedbyProp,
      ...rest
    },
    ref
  ) {
    const locale = useToneLocale(localeProp);
    const isZh = locale === "zh";
    const motionMode = useToneMotionMode();
    const reduced = motionMode !== "normal";
    const dragSpringTx = resolveToneTransition(TONE_SPRING_SNAPPY, motionMode);
    const fieldCtx = useToneFieldContext();
    const resolvedName = name ?? fieldCtx?.name;
    const formError = useToneFormError(resolvedName);
    const effectiveDisabled = Boolean(disabledProp ?? fieldCtx?.disabled);
    const effectiveId = idProp ?? fieldCtx?.controlId;
    const [rejectMessage, setRejectMessage] = React.useState<string | null>(null);

    const inheritedError = fieldCtx ? null : formError;
    const externalError =
      typeof error === "string" && error.length > 0
        ? error
        : error === false
          ? null
          : inheritedError;
    const displayedError = externalError ?? rejectMessage;
    const [lastError, setLastError] = React.useState(displayedError);
    if (displayedError && displayedError !== lastError) setLastError(displayedError);
    const hasError = Boolean(error) || Boolean(fieldCtx?.invalid) || Boolean(displayedError);

    const inputRef = React.useRef<HTMLInputElement>(null);
    const dispatchFiles = React.useCallback(
      (rawList: File[], dropped = false) => {
        if (effectiveDisabled || rawList.length === 0) return;
        const valid: File[] = [];
        const rejected: ToneRejectedFile[] = [];
        const remainingSlots =
          maxFiles !== undefined ? Math.max(0, maxFiles - files.length) : Number.POSITIVE_INFINITY;

        for (const file of rawList) {
          if (!fileMatchesAccept(file, accept)) {
            rejected.push({ file, reason: "accept" });
            continue;
          }
          if (maxSizeBytes !== undefined && file.size > maxSizeBytes) {
            rejected.push({ file, reason: "maxSize" });
            continue;
          }
          if (valid.length >= remainingSlots) {
            rejected.push({ file, reason: "maxFiles" });
            continue;
          }
          valid.push(file);
          if (!multiple) break;
        }

        if (rejected.length > 0) {
          onReject?.(rejected);
          const first = rejected[0]!;
          const msg =
            first.reason === "accept"
              ? isZh
                ? `不支持的文件格式：${first.file.name}`
                : `Unsupported file type: ${first.file.name}`
              : first.reason === "maxSize"
                ? isZh
                  ? `${first.file.name} 超过大小上限 (${formatMaxBytes(maxSizeBytes!)})`
                  : `${first.file.name} exceeds ${formatMaxBytes(maxSizeBytes!)}`
                : isZh
                  ? `最多仅支持上传 ${maxFiles} 个文件`
                  : `Maximum ${maxFiles} files allowed`;
          setRejectMessage(msg);
        } else {
          setRejectMessage(null);
        }

        if (valid.length === 0) {
          inputRef.current!.value = "";
          onFilesSelected?.([]);
          return;
        }
        if (dropped) {
          const transfer = new DataTransfer();
          valid.forEach(file => transfer.items.add(file));
          inputRef.current!.files = transfer.files;
        }
        onFilesSelected?.(valid);
        const names = valid.map((f) => f.name);
        onAddFiles?.(names);
        onFiles?.(names);
      },
      [
        effectiveDisabled,
        maxFiles,
        files.length,
        accept,
        maxSizeBytes,
        multiple,
        onReject,
        isZh,
        onFilesSelected,
        onAddFiles,
        onFiles,
      ]
    );

    // The same native input holds browser selections and drops for FormData.
    const { getRootProps, isDragActive } = useDropzone({
      disabled: effectiveDisabled,
      noClick: true,
      noKeyboard: true,
      noDragEventsBubbling: true,
      onDrop: accepted => dispatchFiles(accepted, true),
    });
    const dragging = isDragActive && !effectiveDisabled;

    const resolvedHint =
      hint ??
      (() => {
        const parts: string[] = [];
        if (accept) parts.push(accept.replace(/\./g, "").toUpperCase());
        if (maxSizeBytes !== undefined) {
          parts.push(
            isZh ? `最大 ${formatMaxBytes(maxSizeBytes)}` : `max ${formatMaxBytes(maxSizeBytes)}`
          );
        }
        if (maxFiles !== undefined) {
          parts.push(isZh ? `最多 ${maxFiles} 个` : `up to ${maxFiles} files`);
        }
        if (parts.length > 0) return parts.join(" · ");
        return isZh ? "支持任意格式文件" : "Any file type supported";
      })();

    return (
      <div ref={ref} className={toneCn("space-y-2.5", className)} {...rest}>
        <div {...getRootProps()}>
        <motion.div
          data-dragging={dragging ? "true" : "false"}
          animate={reduced ? undefined : { scale: dragging ? 1.01 : 1 }}
          transition={dragSpringTx}
          className={toneCn(
            "tone-dropzone tone-focus relative flex flex-col items-center justify-center gap-1.5 px-4 py-5 text-center",
            hasError && "border-[var(--tone-danger)]",
            effectiveDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
          )}
        >
          <input
            ref={inputRef}
            id={effectiveId}
            name={resolvedName}
            type="file"
            multiple={multiple}
            accept={accept}
            required={required ?? fieldCtx?.required}
            disabled={effectiveDisabled}
            aria-invalid={hasError || undefined}
            aria-labelledby={ariaLabelledbyProp ?? fieldCtx?.labelId}
            aria-describedby={[ariaDescribedbyProp, fieldCtx?.describedBy].filter(Boolean).join(" ") || undefined}
            onChange={event => dispatchFiles(Array.from(event.currentTarget.files ?? []))}
          />
          <span className="flex h-9 w-9 items-center justify-center rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink)]">
            <ToneIconUpload size={16} hovered={dragging} />
          </span>
          <div className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
            {dragging
              ? isZh
                ? "松开即可选择"
                : "Release to upload"
              : isZh
                ? (!multiple && files.length ? "更换文件" : "拖入文件或点击选择")
                : (!multiple && files.length ? "Replace file" : "Drop files here or click to browse")}
          </div>
          <div id={effectiveId ? effectiveId + "-hint" : undefined} className="text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
            {resolvedHint}
          </div>
        </motion.div>
        </div>

        <ToneCollapse open={Boolean(displayedError)} unmountOnExit>
          <p
            role="alert"
            className="flex items-center gap-1.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]"
          >
            <AlertCircle
              size={12}
              strokeWidth={TONE_ICON_STROKE}
              absoluteStrokeWidth
              className="shrink-0"
            />
            <span>{displayedError ?? lastError}</span>
          </p>
        </ToneCollapse>

        <ToneAnimatedList className="space-y-1.5">
          {files.map((file) => {
            const status = resolveToneUploadFileStatus(file);
            return (
              <ToneAnimatedItem
                key={file.id}
                className={toneCn(
                  "tone-upload-row flex items-center gap-2.5 rounded-[var(--tone-radius-lg)] border border-[var(--tone-border)] bg-[var(--tone-bg-surface)] px-3 py-2",
                  status === "error" && "border-[var(--tone-danger-border)]"
                )}
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--tone-radius-sm)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink-muted)]">
                    {status === "error" ? (
                      <AlertCircle
                        size={14}
                        strokeWidth={TONE_ICON_STROKE}
                        absoluteStrokeWidth
                        className="text-[var(--tone-danger)]"
                      />
                    ) : status === "done" ? (
                      <CheckCircle2
                        size={14}
                        strokeWidth={TONE_ICON_STROKE}
                        absoluteStrokeWidth
                        className="text-[var(--tone-success)]"
                      />
                    ) : status === "queued" ? (
                      <Clock size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
                    ) : (
                      <FileIcon
                        fileName={file.name}
                        autoAssign
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0"
                      />
                    )}
                </span>
                <div className="tone-upload-info min-w-0 flex-1 space-y-1">
                  <div className="tone-upload-meta flex items-center justify-between gap-2 text-[length:var(--tone-text-sm)]">
                    <span title={file.name} className="tone-upload-name min-w-0 font-medium text-[var(--tone-ink)] [overflow-wrap:anywhere]">{file.name}</span>
                    <span className="tone-tabular shrink-0 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                      {status === "uploading"
                        ? `${file.progress}%`
                        : status === "queued"
                          ? isZh
                            ? "已选择"
                            : "Queued"
                          : status === "error"
                            ? isZh
                              ? "失败"
                              : "Failed"
                            : file.size}
                    </span>
                  </div>
                  {status === "uploading" && <ToneProgress value={file.progress} size="sm" />}
                  {status === "error" && file.error && (
                    <p className="truncate text-[length:var(--tone-text-sm)] text-[var(--tone-danger-ink)]">
                      {file.error}
                    </p>
                  )}
                </div>
                <div className="tone-upload-actions flex shrink-0 items-center gap-1">
                  {status === "error" && onRetryFile && (
                    <button
                      type="button"
                      aria-label={isZh ? `重试 ${file.name}` : `Retry ${file.name}`}
                      onClick={() => onRetryFile(file.id)}
                      className="tone-pressable tone-focus tone-touch-target cursor-pointer rounded-[var(--tone-radius-sm)] p-1 text-[var(--tone-ink-muted)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
                    >
                      <RotateCcw size={13} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={multiple ? (isZh ? "移除 " + file.name : "Remove " + file.name) : isZh ? "清除" : "Clear"}
                    title={isZh ? "移除 " + file.name : "Remove " + file.name}
                    disabled={effectiveDisabled}
                    onClick={() => {
                      inputRef.current!.value = "";
                      inputRef.current!.focus();
                      setRejectMessage(null);
                      onRemoveFile(file.id);
                    }}
                    className="tone-pressable tone-focus tone-touch-target cursor-pointer rounded-[var(--tone-radius-sm)] p-1 text-[var(--tone-ink-muted)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ToneIconTrash size={13} />
                  </button>
                </div>
              </ToneAnimatedItem>
            );
          })}
        </ToneAnimatedList>
      </div>
    );
  }
);

ToneFileDropzone.displayName = "ToneFileDropzone";

export const FileDropzone = ToneFileDropzone;
export type FileDropzoneProps = ToneFileDropzoneProps;
export type UploadFile = ToneUploadFile;
export type UploadFileStatus = ToneUploadFileStatus;
export type RejectedFile = ToneRejectedFile;
