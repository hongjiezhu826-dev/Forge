"use client";
import { DateInput } from "../components/ui/DateInput";
import { CardButton } from "../components/ui/CardButton";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { RemoveSourcingRecord, SourcingRemovalConfirmation } from "./RemoveSourcingRecord";
import type { sourceAction, sourceWorkspace, Lead } from "../../db/talentMap/sourcing";
import { applicationHref, interviewHref } from "../recruitment/applicationLinks";

import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { CompanyPeopleLookup } from "./MarketResearch";
import { RecordDisclosure } from "./RecordDisclosure";
import {
  CommandForm,
  day,
  Field,
  mapFetch,
  message,
  useCommandKey,
  useInitialRecordFocus,
} from "./client";

type Sourcing = Awaited<ReturnType<typeof sourceWorkspace>>;
type Hit = { id: string; name: string; title: string };
const endpoint = "/api/talent-map/sourcing";
function LeadCompanyChoice({companies,initial}:{companies:Sourcing["companies"];initial:string}){
  const [value,setValue]=useState(initial);
  return <ChoiceSelect aria-label="对标公司与职务" required name="companyId" value={value} placeholder="选择对标公司与职务"
    options={companies.map(c=>({value:c.id,label:c.name,detail:c.targetTitle}))} onValueChange={setValue}/>;
}
const transferStage: Record<string, string> = {
  screening: "已进入简历筛选", interview: "面试中", offer: "录用审批", accepted: "待入职",
  hired: "已入职", rejected: "已淘汰", withdrawn: "候选人退出", talent_pool: "已转为备选", new: "新申请",
};
const outcomes: Record<string, string> = {
  contacted: "已联系",
  interested: "愿进一步了解",
  declined: "暂不考虑",
  unreachable: "未接通",
  stopped: "停止联系",
};
function CandidatePicker({
  roleId,
  initial = "",
  onPick,
}: {
  roleId: string;
  initial?: string;
  onPick: (candidate: Hit | null) => void;
}) {
  const [query, setQuery] = useState(initial),
    [hits, setHits] = useState<Hit[]>([]),
    [value, setValue] = useState(""),
    [error, setError] = useState("");
  const seq = useRef(0);
  async function search() {
    const current = ++seq.current;
    try {
      const results = await mapFetch<Hit[]>(
        endpoint + "?" + new URLSearchParams({ roleId, q: query }),
      );
      if (seq.current === current) {
        setHits(results);
        setError(results.length ? "" : "没有找到可见的在库人选。");
      }
    } catch (e) {
      if (seq.current === current) setError(message(e));
    }
  }
  return (
    <div className="tm-picker">
      <Field label="检索已有人才">
        <input
          value={query}
          onChange={(e) => {
            ++seq.current;
            setQuery(e.target.value);
            setValue("");
            setHits([]);
            onPick(null);
          }}
          placeholder="输入姓名或候选人编号"
        />
      </Field>
      <Button
        type="button"
        variant="secondary"
        onClick={() => void search()}
        disabled={!query.trim()}
      >
        查找人才库
      </Button>
      {hits.length > 0 && (
        <Field label="匹配的人才档案">
          <ChoiceSelect
            aria-label="匹配的人才档案"
            value={value}
            placeholder="选择要关联的档案"
            options={[
              { value: "", label: "选择要关联的档案" },
              ...hits.map((h) => ({ value: h.id, label: `${h.name} · ${h.title || "岗位待补"}` })),
            ]}
            onValueChange={(next) => {
              setValue(next);
              onPick(hits.find((h) => h.id === next) ?? null);
            }}
          />
        </Field>
      )}
      {error && <p role="status">{error}</p>}
    </div>
  );
}
function LeadForms({
  lead,
  data,
  username,
  act,
  busy,
}: {
  lead: Lead;
  data: Sourcing;
  username: string;
  act: (action: string, input: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
}) {
  const [candidate, setCandidate] = useState<Hit | null>(null);
  const mutate = (action: string, input: Record<string, unknown>) =>
    act(action, { leadId: lead.id, version: lead.version, ...input });
  const transfers = data.transfers.filter((t) => t.leadId === lead.id);
  const history = data.followups.filter((f) => f.leadId === lead.id);
  const positions = data.positions.filter(
    (p) => !transfers.some((t) => t.positionId === p.id),
  );
  return (
    <div className="tm-person tm-ledger-person-detail">
      <dl className="tm-facts">
        <div>
          <dt>资料来源</dt>
          <dd>{lead.source}</dd>
        </div>
        <div>
          <dt>核实日期</dt>
          <dd>{lead.verifiedOn}</dd>
        </div>
        <div>
          <dt>资料复核日</dt>
          <dd>{lead.reviewOn}</dd>
        </div>
        <div>
          <dt>下次联系</dt>
          <dd>{lead.nextOn || "待安排"}</dd>
        </div>
      </dl>
      {lead.candidateId && (
        <a
          href={
            "/recruitment?view=talents&candidateId=" +
            encodeURIComponent(lead.candidateId)
          }
        >
          打开招聘人才档案
        </a>
      )}
      {transfers.map((t) => (
        <p key={t.positionId}>
          <a href={applicationHref(t.applicationId)}>查看岗位申请 · {t.title}</a>
          {" · "}{transferStage[t.stage] || t.stage}{" "}
          {t.canScheduleFirst && <a href={applicationHref(t.applicationId,true)}>安排首轮面试</a>}
          {t.interviewId && ["screening","interview"].includes(t.stage) &&
            <a href={interviewHref(t.applicationId,t.interviewId)}>查看面试安排</a>}
        </p>
      ))}
      {lead.contact !== "stopped" && (
        <>
          <RecordDisclosure
            className="tm-disclosure"
            defaultExpanded={lead.contact === "pending" || !lead.verified}
            label="核实线索资料"
          >
            <CommandForm
              busy={busy}
              label="保存核实结果"
              submit={(f) => mutate("verify", Object.fromEntries(f))}
            >
              <Field label="核实依据">
                <input name="source" defaultValue={lead.source} required />
              </Field>
              <Field label="核实日期">
                <DateInput
                  type="date"
                  name="verifiedOn"
                  defaultValue={day()}
                  required
                />
              </Field>
              <Field label="下次资料复核日">
                <DateInput
                  type="date"
                  name="reviewOn"
                  defaultValue={lead.reviewOn}
                  required
                />
              </Field>
              <Field label="联系偏好">
                <ChoiceSelect
                  aria-label="联系偏好"
                  name="contact"
                  defaultValue={lead.contact}
                  options={[
                    { value: "pending", label: "待核实" },
                    { value: "allowed", label: "可以联系" },
                  ]}
                />
              </Field>
            </CommandForm>
          </RecordDisclosure>
          {lead.contact === "allowed" && (
            <>
              <RecordDisclosure className="tm-disclosure" defaultExpanded={!lead.contacted} label="联系跟进">
                <CommandForm
                  busy={busy}
                  label="保存跟进"
                  formLabel="记录联系跟进"
                  className="tm-lead-follow-form"
                  submit={(f) => mutate("follow", Object.fromEntries(f))}
                >
                  <Field label="沟通结果">
                    <ChoiceSelect
                      aria-label="沟通结果"
                      name="outcome"
                      defaultValue="contacted"
                      options={Object.entries(outcomes)
                        .filter(([k]) => k !== "stopped")
                        .map(([k, n]) => ({ value: k, label: n }))}
                    />
                  </Field>
                  <Field label="下次联系日期">
                    <DateInput type="date" name="nextOn" />
                  </Field>
                  <Field label="跟进负责人">
                    <ChoiceSelect
                      aria-label="跟进负责人"
                      name="owner"
                      defaultValue={lead.owner}
                      options={[
                        ...new Set([
                          username,
                          lead.owner,
                          ...data.members.map((m) => m.username),
                        ]),
                      ].map((n) => ({ value: n, label: data.members.find(member => member.username === n)?.name || n }))}
                    />
                  </Field>
                  <Field label="沟通记录">
                    <textarea name="note" required maxLength={2000} rows={3} />
                  </Field>
                </CommandForm>
              </RecordDisclosure>
              {lead.verified && !lead.candidateId && (
                <RecordDisclosure className="tm-disclosure" label="确认招聘人才档案">
                  <CandidatePicker
                    roleId={lead.roleId}
                    initial={lead.name}
                    onPick={setCandidate}
                  />
                  <CommandForm
                    busy={busy}
                    label={candidate ? "关联所选档案" : "确认新建人才档案"}
                    submit={(f) =>
                      mutate("promote", {
                        candidateId: candidate?.id ?? "",
                        distinct: f.has("distinct"),
                      })
                    }
                  >
                    {!candidate && (
                      <label>
                        <input type="checkbox" name="distinct" />{" "}
                        已核实与库内同名人员为不同人
                      </label>
                    )}
                  </CommandForm>
                </RecordDisclosure>
              )}
              {!!lead.candidateId && !!lead.interested && (
                <RecordDisclosure className="tm-disclosure" defaultExpanded={!transfers.length} label="转入招聘岗位">
                  {positions.length ? (
                    <CommandForm
                      busy={busy}
                      label="转入岗位申请"
                      submit={(f) => {
                        const p = positions.find(
                          (p) => p.id === f.get("positionId"),
                        );
                        return p
                          ? mutate("convert", {
                              positionId: p.id,
                              positionVersion: p.version,
                            })
                          : Promise.resolve(false);
                      }}
                    >
                      <Field label="开放招聘岗位">
                        <ChoiceSelect
                          key={positions.map(p => p.id).join(",")}
                          aria-label="开放招聘岗位"
                          name="positionId"
                          defaultValue={positions.length === 1 ? positions[0].id : ""}
                          required
                          placeholder="请选择本次招聘岗位"
                          options={positions.map((p) => ({
                            value: p.id,
                            label: [p.title, p.businessUnit, p.department].filter(Boolean).join(" · "),
                          }))}
                        />
                      </Field>
                    </CommandForm>
                  ) : (
                    <p>当前没有其他可关联的开放岗位。</p>
                  )}
                </RecordDisclosure>
              )}
            </>
          )}
          <RecordDisclosure className="tm-disclosure" label="停止联系">
            <CommandForm
              busy={busy}
              label="确认停止联系"
              submit={(f) => mutate("stop", Object.fromEntries(f))}
            >
              <Field label="停止联系原因">
                <input name="note" required />
              </Field>
            </CommandForm>
          </RecordDisclosure>
        </>
      )}
      {history.length > 0 && (
        <div className="tm-history">
          <h4>往来记录</h4>
          {history.map((f) => (
            <article key={f.id} className={f.withdrawnReason?"tm-withdrawn-note":undefined}>
              <b>{outcomes[f.outcome] || f.outcome}</b>
              <p>{f.note}</p>
              <small>
                {f.actor} · {f.createdAt.slice(0, 10)}
                {f.nextOn ? " · 下次联系 " + f.nextOn : ""}
              </small>
              {f.withdrawnReason ? <p>已撤回 · {f.withdrawnBy} · {f.withdrawnAt?.slice(0,10)} · {f.withdrawnReason}</p>
                : f.outcome!=="stopped" && <RecordDisclosure label="撤回这次跟进">
                  <CommandForm busy={busy} label="确认撤回" submit={fields=>mutate("withdrawFollowup",{followupId:f.id,reason:fields.get("reason")})}>
                    <Field label="撤回原因"><input name="reason" required maxLength={500}/></Field>
                  </CommandForm></RecordDisclosure>}
            </article>
          ))}
        </div>
      )}
      <RemoveSourcingRecord busy={busy} label={"移除人选 "+lead.name} detail="将移入本岗位已移除记录。" onRemove={()=>mutate("archive",{})}/>
    </div>
  );
}
export function SourcingPanel({
  roleId,
  username,
  initialCompanyId,
  initialLeadId = "",
  entry = "",
  initialSource = "",
  embedded = false,
  registrationOnly = false,
  readOnly = false,
  onRegistered,
  onAddCompany,
  onChange,
}: {
  roleId: string;
  username: string;
  initialCompanyId?: string;
  initialLeadId?: string;
  entry?: string;
  initialSource?: string;
  embedded?: boolean;
  registrationOnly?: boolean;
  readOnly?: boolean;
  onRegistered?: () => void;
  onAddCompany: () => void;
  onChange: () => void;
}) {
  const [data, setData] = useState<Sourcing>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [companyFilter, setCompany] = useState<string>(),
    [leadId, setLead] = useState(initialLeadId),
    [candidate, setCandidate] = useState<Hit | null>(null);
  const [entryRevision, setEntryRevision] = useState(0);
  const [removingCompany,setRemovingCompany] = useState("");
  const [readRevision, reload] = useState(0);
  const key = useCommandKey();
  const focusRecord = useInitialRecordFocus();
  const initialLead = initialLeadId ? data?.leads.find((lead) => lead.id === initialLeadId) : undefined;
  const companyId = companyFilter ?? initialLead?.companyId ?? initialCompanyId;
  const activeCompany = data?.companies.find((company) => company.id === companyId)?.id ?? "";
  const visibleLeads = data?.leads.filter((lead) => !activeCompany || lead.companyId === activeCompany) ?? [];
  const load = useCallback(
    (signal?: AbortSignal) =>
      mapFetch<Sourcing>(
        endpoint + "?roleId=" + encodeURIComponent(roleId),
        undefined,
        signal,
      ),
    [roleId],
  );
  useEffect(() => {
    const c = new AbortController();
    void load(c.signal)
      .then((result) => {
        if (!c.signal.aborted) { setData(result); setError(""); }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(message(e));
      });
    return () => c.abort();
  }, [load, readRevision]);
  async function act(action: string, input: Record<string, unknown>) {
    if (busy || readOnly) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await mapFetch<Awaited<ReturnType<typeof sourceAction>>>(
        endpoint,
        key({ roleId, action, ...input }),
      );
      if (result.transfer) {
        const transfer = result.transfer;
        setData(current => current && ({...current,
          leads:current.leads.map(l=>l.id===transfer.leadId ? {...l,version:result.version} : l),
          transfers:[transfer,...current.transfers.filter(t=>t.leadId!==transfer.leadId || t.positionId!==transfer.positionId)]}));
        setNotice(transfer.title + " · " + (transferStage[transfer.stage] || transfer.stage));
        onChange();
        return true;
      }
      setData(await load());
      onChange();
      if (action === "lead") {
        if (activeCompany && typeof input.companyId === "string") setCompany(input.companyId);
        setLead(result.id);
        setCandidate(null);
        setEntryRevision((n) => n + 1);
        onRegistered?.();
      }
      if (action === "archive") setLead("");
      setNotice("已保存。");
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const registrationForm = data && data.companies.length>0 && <>
                <CandidatePicker
                  key={roleId + entryRevision}
                  roleId={roleId}
                  onPick={setCandidate}
                />
                <CommandForm
                  label="保存人选线索"
                  busy={busy}
                  submit={(f) =>
                    act("lead", {
                      ...Object.fromEntries(f),
                      candidateId: candidate?.id ?? "",
                      name: candidate?.name || f.get("name"),
                      distinct: f.has("distinct"),
                      verified: f.has("verified"),
                    })
                  }
                >
                  <Field label="对标公司与职务">
                    <LeadCompanyChoice key={activeCompany} companies={data.companies} initial={activeCompany || data.companies[0].id}/>
                  </Field>
                  <Field label="人选姓名">
                    <input
                      name="name"
                      key={candidate?.id ?? "local"}
                      defaultValue={candidate?.name ?? ""}
                      readOnly={!!candidate}
                      required
                    />
                  </Field>
                  <Field label="人选任职岗位">
                    <input name="title" required />
                  </Field>
                  <Field label="资料来源">
                    <input name="source" defaultValue={initialSource} required maxLength={1000} />
                  </Field>
                  <Field label="核实日期">
                    <DateInput
                      name="verifiedOn"
                      type="date"
                      required
                      defaultValue={day()}
                    />
                  </Field>
                  <Field label="资料复核日">
                    <DateInput name="reviewOn" type="date" required />
                  </Field>
                  <Field label="联系偏好">
                    <ChoiceSelect
                      aria-label="联系偏好"
                      name="contact"
                      defaultValue="pending"
                      options={[
                        { value: "pending", label: "待核实" },
                        { value: "allowed", label: "可以联系" },
                      ]}
                    />
                  </Field>
                  <label>
                    <input type="checkbox" name="verified" />{" "}
                    已核实人选身份及任职信息
                  </label>
                  <label>
                    <input type="checkbox" name="distinct" />{" "}
                    已核实与本项目内同名人员为不同人
                  </label>
                </CommandForm>
  </>;
  const readError = error && <div className="tm-record-feedback">
    <p role="alert">{error}</p>
    <Button size="small" onClick={() => reload(revision => revision + 1)}>刷新</Button>
  </div>;
  const firstCompany = <div className="tm-record-first-company">
    <h3>尚未添加对标公司</h3>
    {!readOnly && <Button variant="primary" icon={<Plus size={15}/>} onClick={onAddCompany}>添加对标公司</Button>}
  </div>;
  const trashCount=(data?.removedCompanies?.length??0)+(data?.removedLeads?.length??0);
  if (registrationOnly && !readOnly) return <section className="tm-sourcing-registration">
    {readError}
    {data ? registrationForm || firstCompany : !error && <p role="status">正在读取可选对标职务…</p>}
  </section>;
  return (
    <section className="tm-sourcing tm-record-ledger" aria-label="寻访台账">
      {!embedded && <div className="tm-card-head"><h2>外部寻访</h2></div>}
      {readError}
      <span role="status" className="tm-notice">
        {notice}
      </span>
      {data ? (
        <>
          {data.companies.length === 0 ? firstCompany : (
            <>
              <header className="tm-record-ledger-head">
                <h3>对标公司与寻访岗位</h3>
                {!readOnly && <Button size="small" icon={<Plus size={14}/>} onClick={onAddCompany}>添加对标公司</Button>}
              </header>
              <div className="tm-table-wrap">
                <table className="tm-table tm-sourcing-company-table" aria-label="对标公司与寻访岗位">
                  <thead>
                    <tr>
                      <th scope="col">公司与职务</th>
                      <th scope="col">人选数</th>
                      {!readOnly && <th scope="col">操作</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.companies.map((c) => {
                      const leadCount=data.leads.filter(l=>l.companyId===c.id).length, contactCount=c.contactCount??0;
                      return <Fragment key={c.id}><tr>
                        <th scope="row">
                          <Button size="small" variant="quiet"
                            aria-pressed={c.id === activeCompany}
                            onClick={() => {
                              setCompany(c.id);
                              setLead("");
                            }}
                          >
                            {c.name}
                          </Button>
                          <span className="tm-record-company-title">{c.targetTitle}</span>
                          {c.reason && <small>对标理由 · {c.reason}</small>}
                        </th>
                        <td>
                          {leadCount}
                        </td>
                        {!readOnly && <td><div className="tm-company-record-actions">
                          <CompanyPeopleLookup company={c.name} title={c.targetTitle} roleId={roleId} disabled={busy}/>
                          <Button size="small" variant="quiet" disabled={busy} aria-label={"移除公司 "+c.name+" · "+c.targetTitle}
                          aria-expanded={removingCompany===c.id} onClick={()=>setRemovingCompany(c.id)}>移除</Button>
                        </div></td>}
                      </tr>
                      {removingCompany===c.id && <tr><td colSpan={3}><SourcingRemovalConfirmation busy={busy} label={"移除公司 "+c.name+" · "+c.targetTitle}
                        detail={`移除「${c.name} · ${c.targetTitle}」后，${leadCount} 名人选、${contactCount} 名公司联系人将一并隐藏。`}
                        onClose={()=>setRemovingCompany("")} onRemove={()=>act("removeCompany",{companyId:c.id,version:c.version,leadCount,contactCount})}/>
                      </td></tr>}</Fragment>;
                    })}
                  </tbody>
                </table>
              </div>
              {!readOnly && <RecordDisclosure className="tm-disclosure" defaultExpanded={entry === "lead"} focusOnMount={entry === "lead"} label="登记寻访人选">
                {registrationForm}
              </RecordDisclosure>}
            </>
          )}
          {(data.leads.length > 0 || activeCompany) && (
            <>
              <div className="tm-card-head">
                <h3>寻访人选</h3>
                <ChoiceSelect
                  compact
                  aria-label="按对标公司筛选人选"
                  placeholder="全部对标公司"
                  triggerRef={!entry && !initialLead && initialCompanyId === activeCompany && activeCompany ? focusRecord : undefined}
                  value={activeCompany}
                  options={[
                    { value: "", label: "全部对标公司" },
                    ...data.companies.map((c) => ({ value: c.id, label: `${c.name} · ${c.targetTitle}` })),
                  ]}
                  onValueChange={(next) => {
                    setCompany(next);
                    setLead("");
                  }}
                />
              </div>
              {activeCompany && !visibleLeads.length && <p>这家公司尚未登记寻访人选。</p>}
              <div className="tm-lead-list">
                {visibleLeads.map(l=>{
                  const expanded=l.id===leadId, company=data.companies.find(c=>c.id===l.companyId);
                  const status=l.contact==="stopped"?"已停联":l.contact==="pending"?"联系偏好待核实":l.interested?"已有效沟通":l.contacted?"已联系":"可联系";
                  return <article key={l.id} className="tm-lead-row" data-expanded={expanded}>
                    <h3 aria-label={l.name} tabIndex={-1} ref={l.id===initialLeadId?focusRecord:undefined}>
                      <CardButton type="button" className="tm-lead-toggle" aria-expanded={expanded} aria-controls={"tm-lead-body-"+l.id}
                        onClick={()=>setLead(expanded?"":l.id)}>
                        <span><strong>{l.name}</strong><small>{[company?.name,company?.targetTitle && "寻访"+company.targetTitle,
                          l.title!==company?.targetTitle && l.title && "现任"+l.title].filter(Boolean).join(" · ")}</small></span>
                        <span className="tm-lead-state">{status}</span><ChevronDown size={16} aria-hidden="true"/>
                      </CardButton>
                    </h3>
                    <div id={"tm-lead-body-"+l.id} hidden={!expanded}>
                      {expanded && (readOnly ? <><p>来源 · {l.source || "未登记"}　经办人 · {l.owner || "待指派"}</p>
                        <p>复核日 · {l.reviewOn || "未登记"}　下次跟进 · {l.nextOn || "未登记"}</p>
                        {data.followups.filter(f=>f.leadId===l.id && !f.withdrawnReason).map(f=><p key={f.id}>{f.createdAt.slice(0,10)} · {f.outcome}　{f.note}</p>)}</>
                        : <LeadForms lead={l} data={data} username={username} act={act} busy={busy}/>)}
                    </div>
                  </article>;
                })}
              </div>
            </>
          )}
          {!readOnly && trashCount>0 && <RecordDisclosure className="tm-record-trash" label={`已移除的公司和人选（${trashCount}）`}>
            <ul>{data.removedCompanies.map(c=><li key={"c"+c.id}><span>公司 · {c.name} · {c.title}</span>
              <Button size="small" variant="secondary" disabled={busy} aria-label={"恢复公司 "+c.name+" · "+c.title}
                onClick={()=>void act("restoreCompany",{companyId:c.id,version:c.version})}>恢复</Button></li>)}
            {data.removedLeads.map(l=><li key={"l"+l.id}><span>人选 · {l.name} · {l.company} · {l.title}</span>
              <Button size="small" variant="secondary" disabled={busy} aria-label={"恢复人选 "+l.name}
                onClick={()=>void act("restoreLead",{leadId:l.id,version:l.version})}>恢复</Button></li>)}</ul>
          </RecordDisclosure>}
        </>
      ) : (
        !error && <p role="status">正在读取寻访记录…</p>
      )}
    </section>
  );
}
