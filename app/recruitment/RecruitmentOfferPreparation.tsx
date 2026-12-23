"use client";

import { RefreshCw, X } from "lucide-react";

import {useEffect, useId, useRef, useState} from "react";
import {tenantFetch} from "../../lib/client/tenantFetch";
import {Button} from "../components/ui/Button";
import {ChoiceSelect} from "../components/ui/ChoiceSelect";
import {Field} from "../components/ui/Field";
import {SectionHeader} from "../components/ui/SectionHeader";
import "./recruitment-offer-preparation.css";
import type {OfferPreparationData} from "../../lib/recruitmentOffer/preparation";

export function RecruitmentOfferPreparation({applicationId}: {applicationId: string}) {
  return <OfferPreparationForm key={applicationId} applicationId={applicationId} />;
}

function OfferPreparationForm({applicationId}: {applicationId: string}) {
  const headingId = useId();
  const [templateKind, setTemplateKind] = useState<"social" | "campus">("social");
  const [result, setResult] = useState<OfferPreparationData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

  function cancel() {
    request.current?.abort(); request.current = null; setBusy(false);
  }

  async function check() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await tenantFetch("/api/recruitment/offers/prepare", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({applicationId, templateKind}), signal: controller.signal,
      });
      const body = await response.json() as {ok?: boolean; data?: OfferPreparationData; error?: string; message?: string};
      if (!response.ok || !body.ok || !body.data) throw new Error(body.error || body.message || "核对未完成，请重试。");
      if (request.current === controller && !controller.signal.aborted) setResult(body.data);
    } catch (cause) {
      if (request.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "核对未完成，请重试。");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  return <section className="ros-offer-preparation" aria-labelledby={headingId}>
    <SectionHeader headingLevel={3} title={<span id={headingId}>飞书录用通知书</span>} />
    <form className="ros-offer-preparation__controls" onSubmit={event => {event.preventDefault(); void check();}}>
      <Field label="通知书模板"><ChoiceSelect aria-label="通知书模板" value={templateKind} options={[{value: "social", label: "社招录用通知书"}, {value: "campus", label: "校招录用通知书"}]} onValueChange={next => {cancel(); setTemplateKind(next as "social" | "campus"); setResult(null); setError("");}}/></Field>
      <Button icon={<RefreshCw size={16} strokeWidth={1.8}/>}  type="submit" variant="secondary" loading={busy}>核对审批字段</Button>
      {busy && <Button icon={<X size={16} strokeWidth={1.8}/>}  onClick={cancel}>取消核对</Button>}
    </form>
    {busy && <p role="status">正在核对审批字段…</p>}
    {error && <p className="ros-offer-preparation__error" role="alert">{error}</p>}
    {result && <div className="ros-offer-preparation__result" aria-live="polite">
      <p>审批来源：<strong>{result.source.approvalName}</strong></p>
      <dl className="ros-offer-preparation__fields">{result.fields.map(field => <div key={field.key}>
        <dt>{field.label}</dt><dd>{field.source === "recruiter" ? "待招聘补填" : field.available ? "已有字段来源" : "待补充来源"}{field.sourceLabel && <small>{field.sourceLabel}</small>}</dd>
      </div>)}</dl>
      {result.missingFields.length > 0 && <div><h4>需补充的字段</h4><ul>{result.missingFields.map(field => <li key={field.key}><strong>{field.label}</strong><span>{field.reason}</span></li>)}</ul></div>}
      <p>{result.message}</p>
    </div>}

  </section>;
}
