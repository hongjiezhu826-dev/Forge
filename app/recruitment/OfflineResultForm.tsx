"use client";

import { DateInput } from "../components/ui/DateInput";
import { useState } from "react";
import { offlineResultLabels, type OfflineResult } from "../../lib/recruitment/offlineResult";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { beijingDate } from "./applicationNextAction";

export function OfflineResultForm({result, disabled, onSave}: {
  result: Exclude<OfflineResult,"hired">; disabled: boolean;
  onSave: (occurredOn:string, evidence:string, key:string) => Promise<void>;
}) {
  const [date,setDate] = useState("");
  const [evidence,setEvidence] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const [today] = useState(() => beijingDate(Date.now()));
  const ready = Boolean(!disabled && date && date <= today && evidence.trim());
  return <form className="ros-feedback-form" aria-label={offlineResultLabels[result] + "线下补录"} onSubmit={event => {
    event.preventDefault();
    if (ready) void onSave(date,evidence.trim(),key);
  }}>
    <Field label="实际发生日期" required><DateInput type="date" max={today} required disabled={disabled} value={date} onValueChange={setDate}/></Field>
    <Field label="记录依据" required><textarea maxLength={6000} disabled={disabled} value={evidence} onChange={e=>setEvidence(e.target.value)}
      placeholder={result === "offer" ? "填写已发邮件、签收单等凭据" : "填写面试官结论或评估表记录"}/></Field>
    <Button type="submit" variant="primary" disabled={!ready}>保存线下结果</Button>
  </form>;
}
