"use client";

import { useId, useState } from "react";
import { ToneFileDropzone } from "../../../vendor/tone/ui/file-dropzone";
import "./file-upload-field.css";

export type FileUploadFieldProps = {
  id?: string;
  name?: string;
  label: string;
  accept?: string;
  typeHint?: string;
  sizeHint?: string;
  required?: boolean;
  disabled?: boolean;
  file?: File | null;
  onFileChange?: (file: File | null) => void;
};

export function FileUploadField({
  id, name, label, accept, typeHint, sizeHint, required, disabled, file: controlledFile, onFileChange,
}: FileUploadFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [selected, setSelected] = useState<File | null>(null);
  const file = controlledFile === undefined ? selected : controlledFile;
  const hint = [typeHint, sizeHint].filter(Boolean).join(" · ");

  function selectFile(next: File | null) {
    if (controlledFile === undefined) setSelected(next);
    onFileChange?.(next);
  }

  return (
    <div className="ui-file-upload">
      <label htmlFor={inputId} className="ui-file-upload__label">
        <span id={inputId + "-label"}>{label}</span>{required && <span aria-hidden="true" className="ui-field__required"> *</span>}
      </label>
      <ToneFileDropzone
        id={inputId}
        name={name}
        accept={accept}
        hint={hint || undefined}
        multiple={false}
        disabled={disabled}
        required={required}
        aria-labelledby={inputId + "-label"}
        aria-describedby={inputId + "-hint " + inputId + "-status"}
        files={file ? [{ id: file.name, name: file.name, size: String(file.size), progress: 0 }] : []}
        onFilesSelected={files => selectFile(files[0] ?? null)}
        onRemoveFile={() => selectFile(null)}
      />
      <span className="sr-only" id={inputId + "-status"} aria-live="polite">
        {file ? "已选择 " + file.name : "未选择文件"}
      </span>
    </div>
  );
}
