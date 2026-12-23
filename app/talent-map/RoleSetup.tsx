"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { useEffect, useId, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronDown, Plus, ShieldCheck, X } from "lucide-react";
import type { mapSetup } from "../../db/talentMap/roles";
import type { MapRole } from "../../db/talentMap/access";
import type { Overview } from "../../db/talentMap/overview";
import { roleStandardLabel, type RoleStandard } from "../../lib/qualificationRoleStandard";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { selectRoleJd, type RoleJdPreview } from "../../lib/talent/roleJdExcerpt";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { MapRecordDialog } from "./MapRecordDialog";
import { mapFetch, message, useCommandKey } from "./client";
import { RoleJdText } from "./RoleJdText";
import { RoleHistory } from "./RoleHistory";
import { RoleSetupPicker, type SetupOption } from "./RoleSetupPicker";
import "./role-setup.css";

type Setup = Awaited<ReturnType<typeof mapSetup>>;
type Position = Setup["positions"][number];
type Props = {
  roles: Overview["roles"]; username: string; initialPositionId?: string; initialStandardId?: string; embedded?: boolean;
  onSaved: (id: string) => void; onCancel: () => void;
};
const setupUrl = "/api/talent-map?view=setup";
const orgLabel = (v: { centerName?: string | null; departmentName?: string | null }) => [v.centerName, v.departmentName].filter(Boolean).join(" / ");
const standardKey = (s: Pick<RoleStandard, "id" | "version">) => JSON.stringify([s.id, s.version]);
const accessKey = (kind: string, username: string) => JSON.stringify([kind, username]);
const byKey = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));
type RoleDraft = { requirement: string; jobs: string[]; reference: RoleStandard | null; automatic: string; preferredJd: string };

function matchingRecruitment(data: Setup, position: Position) {
  const matches = (p: { title: string; centerName: string; departmentName: string }) =>
    [position.title, position.centerName, position.departmentName].every(s => Boolean(s.trim())) &&
    p.title === position.title && p.centerName === position.centerName && p.departmentName === position.departmentName;
  const active = data.recruitment.filter(matches);
  return active.length === 1 && data.positions.filter(matches).length === 1 ? active[0].id : "";
}

export function RegisterPosition({ departments, onClose, onAdded }: {
  departments: Setup["departments"]; onClose: () => void; onAdded: (deptId: string, name: string) => Promise<void>;
}) {
  const formId = useId();
  const [deptId, setDept] = useState(departments.length === 1 ? departments[0].id : "");
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dept = departments.find(d => d.id === deptId);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dept || !name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await tenantFetch("/api/admin/organization", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "position", label: name.trim(), centerId: dept.centerId, departmentId: dept.id }),
      });
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        throw new Error(body.error || "登记岗位失败。");
      }
      await onAdded(dept.id, name.trim());
      onClose();
    } catch (reason) { setError(message(reason)); setBusy(false); }
  }
  return <MapRecordDialog title="登记组织岗位" className="tm-role-register" onClose={onClose} closeDisabled={busy}
    secondary={<Button variant="secondary" onClick={onClose} disabled={busy}>取消</Button>}
    primary={departments.length > 0 && <Button form={formId} type="submit" variant="primary" loading={busy} disabled={!dept || !name.trim()}>登记岗位</Button>}>
    {departments.length ? <form id={formId} className="tm-role-stack" onSubmit={save}>
      <div className="tm-role-field"><span>所在部门</span>{departments.length > 1 ?
        <CardButton type="button" className="tm-role-trigger" onClick={() => setPicking(true)}>{dept ? dept.centerName + " / " + dept.name : "选择部门"}<ChevronDown size={15} /></CardButton> :
        <strong>{dept?.centerName} / {dept?.name}</strong>}</div>
      <label className="tm-role-field">岗位名称<input value={name} required maxLength={120} onChange={event => setName(event.target.value)} /></label>
      {error && <p role="alert" className="tm-error">{error}</p>}
    </form> : <p>暂无部门，请前往<a href="/admin/users">系统治理</a>维护。</p>}
    {picking && <RoleSetupPicker title="选择部门" options={departments.map(d => ({ id: d.id, title: d.name, group: d.centerName }))}
      selected={deptId ? [deptId] : []} onPick={([id]) => setDept(id)} onClose={() => setPicking(false)} />}
  </MapRecordDialog>;
}

function accessOptions(data: Setup, grants: Setup["members"]) {
  const options: SetupOption[] = [];
  for (const kind of ["internal", "external"]) {
    const group = kind === "internal" ? "内部盘点" : "外部寻访";
    const eligible = data.people.filter(p => kind === "internal" || p.recruiting);
    for (const person of eligible) options.push({ id: accessKey(kind, person.username), group,
      title: person.name || person.username, detail: person.name !== person.username ? person.username : undefined });
    for (const member of grants.filter(m => m.kind === kind && !eligible.some(p => p.username === m.username))) {
      options.push({ id: accessKey(kind, member.username), title: data.people.find(p => p.username === member.username)?.name || member.username,
        group, detail: "历史协作记录 · 当前账号已停用或经办角色已变更" });
    }
  }
  return options;
}

function RoleForm({ data, role, position, drafts, initialStandard, onSaved, onAccessSaved }: {
  data: Setup; role?: MapRole; position: Position; drafts: Map<string, RoleDraft>; onSaved: Props["onSaved"];
  initialStandard?: RoleStandard;
  onAccessSaved: (id: string, version: number, members: Setup["members"]) => void;
}) {
  const originalLinks = data.links.filter(item => item.roleId === role?.id);
  const savedDraft = drafts.get(position.id);
  const [automatic, setAutomatic] = useState(() => savedDraft?.automatic ?? (role ? "" : matchingRecruitment(data, position)));
  const [requirement, setRequirement] = useState(savedDraft?.requirement ?? role?.standard ?? "");
  const [jobs, setJobs] = useState(() => savedDraft?.jobs ?? (automatic ? [automatic] : originalLinks.map(item => item.positionId)));
  const [reference, setReference] = useState<RoleStandard | null>(initialStandard ?? (savedDraft ? savedDraft.reference : role?.qualificationStandard ?? null));
  const [preferredJd, setPreferredJd] = useState(savedDraft?.preferredJd ?? "");
  const [jdRequest, retryJd] = useState(0);
  const [jdResult, setJdResult] = useState<{url:string; preview?:RoleJdPreview; error?:string}>();
  const jdParams = new URLSearchParams({view:"role-jd",positionId:position.id});
  for (const job of jobs) jdParams.append("job",job);
  if (!jobs.length) jdParams.set("job","");
  const jdUrl = "/api/talent-map?" + jdParams;
  useEffect(() => {
    const controller = new AbortController();
    mapFetch<RoleJdPreview>(jdUrl,undefined,controller.signal).then(preview=>{
      if (!controller.signal.aborted) setJdResult({url:jdUrl,preview});
    }).catch(e=>{if (!controller.signal.aborted) setJdResult({url:jdUrl,error:message(e)});});
    return ()=>controller.abort();
  },[jdUrl,jdRequest]);
  const loaded = jdResult?.url === jdUrl ? jdResult : undefined;
  const preview = loaded?.preview, sources = preview?.sources ?? [];
  const selectedJd = selectRoleJd(sources,preferredJd || preview?.savedKey || "");
  const needsJd = sources.length > 1 && !selectedJd;
  useEffect(() => { drafts.set(position.id, { automatic, requirement, jobs, reference, preferredJd }); }, [automatic, requirement, jobs, reference, preferredJd, position.id, drafts]);
  const changeJobs = (ids: string[]) => { setAutomatic(""); setJobs(ids); };
  const [picker, setPicker] = useState<"jobs" | "access" | "standard" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useCommandKey();
  const standards = data.standards.filter(s => s.orgPositionId === position.id);
  const grants = data.members.filter(m => m.roleId === role?.id);
  const priorIds = originalLinks.map(l => l.positionId);
  const jobOptions: SetupOption[] = data.recruitment.map(j => ({ id: j.id, title: j.title, group: orgLabel(j) || "在招岗位" }));
  for (const old of originalLinks) if (!jobOptions.some(j => j.id === old.positionId)) {
    jobOptions.push({ id: old.positionId, title: old.title || "已停用的招聘岗位", group: "已有关联", detail: orgLabel(old) || "当前已不在招聘目录中" });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!preview || needsJd || busy) return;
    setBusy(true);
    setError("");
    const previous = role?.qualificationStandard;
    const sameStandard = reference?.id === previous?.id && reference?.version === previous?.version;
    try {
      const result = await mapFetch<{ id: string }>("/api/talent-map", key({ action: "role", section: "settings", positionId: position.id,
        ...(selectedJd ? {jdSource:selectedJd.key,jdDigest:selectedJd.digest} : {standard:requirement.trim()}), version: role?.version ?? 0,
        ...(!sameStandard && { standardReference: reference ? { id: reference.id, version: reference.version } : null }),
        ...(!byKey(jobs, priorIds) && { recruitmentPositionIds: jobs }),
      }));
      onSaved(result.id);
    } catch (reason) {
      setError(message(reason));
      if (reason instanceof Error && "code" in reason && reason.code === "ROLE_JD_CHANGED") {
        setJdResult(undefined);
        retryJd(attempt=>attempt+1);
      }
    }
    finally { setBusy(false); }
  }
  async function saveAccess(values: string[]) {
    if (!role) return;
    const selected = values.map(value => JSON.parse(value) as [string, string]);
    const result = await mapFetch<{ id: string; version: number }>("/api/talent-map", key({ action: "role", section: "access",
      positionId: position.id, version: role.version,
      internalManagers: selected.filter(([kind]) => kind === "internal").map(([, username]) => username),
      recruiters: selected.filter(([kind]) => kind === "external").map(([, username]) => username),
    }));
    onAccessSaved(role.id, result.version, selected.map(([kind, username]) => ({ roleId: role.id, kind, username })));
  }
  return <>
    <form className="tm-role-stack" onSubmit={save}>
      <section className="tm-role-jd" aria-label="关键岗位要求与招聘 JD">
        <div className="tm-role-line"><h3>关键岗位要求</h3>{selectedJd && <span className="tm-role-jd-source">招聘 JD 原文</span>}</div>
        {!loaded ? <p role="status">正在读取岗位 JD…</p> : loaded.error ? <p role="alert">{loaded.error} <Button size="small" variant="quiet" type="button" className="tm-role-text" onClick={()=>{setJdResult(undefined);retryJd(n=>n+1);}}>重新读取</Button></p> : <>
          {sources.length>1 && <label className="tm-role-field">采用哪份 JD<ChoiceSelect aria-label="采用哪份 JD" value={selectedJd?.key || ""} placeholder="选择一份招聘 JD"
            options={[{ value: "", label: "选择一份招聘 JD" }, ...sources.map(source => ({ value: source.key, label: `${source.organization} / ${source.label}` }))]}
            onValueChange={setPreferredJd} /></label>}
          {selectedJd ? <><small>{selectedJd.organization} / {selectedJd.title}</small>
            <RoleJdText key={selectedJd.digest} text={selectedJd.text}/>
            {role?.standard && role.standard!==selectedJd.text && <details className="tm-role-jd-prior"><summary>查看上次保存的要求</summary><ReadableText text={role.standard} /></details>}
          </> : !sources.length && <label className="tm-role-field"><small>{requirement ? "已保存的要求" : "暂无可摘录的 JD，可关联招聘岗位或稍后补充。"}</small>
            <textarea aria-label="关键岗位要求" value={requirement} rows={3} maxLength={Math.max(4000,role?.standard.length ?? 0)}
              placeholder="补充岗位要求（选填）" onChange={event=>setRequirement(event.target.value)}/></label>}
        </>}
      </section>
      {(standards.length > 0 || reference) && <div className="tm-role-reference"><span>任职资格标准</span>
        {reference && <><strong>{roleStandardLabel(reference)}</strong>
          <Button size="small" variant="quiet" type="button" className="tm-role-text" onClick={() => setReference(null)}>解除关联</Button></>}
        {standards.length > 0 && <Button size="small" variant="quiet" type="button" className="tm-role-text" onClick={() => setPicker("standard")}>{reference ? "更换标准" : "关联已发布标准"}</Button>}
      </div>}
      {jobOptions.length > 0 && <section className="tm-role-jobs" aria-label="关联招聘岗位">
        <div className="tm-role-line"><h3>关联招聘岗位 <small>选填</small></h3>
          <Button size="small" variant="quiet" type="button" className="tm-role-secondary" onClick={() => setPicker("jobs")}><Plus size={14} />选择招聘岗位</Button></div>
        {jobs.length ? <ul aria-label="已关联招聘岗位">{jobs.map(id => {
          const job = jobOptions.find(j => j.id === id);
          return <li key={id}><span><strong>{job?.title || "已停用的招聘岗位"}</strong><small>{job?.detail || job?.group}</small></span>
            <IconButton type="button" className="tm-role-text" tooltip={false} label={"移除关联 " + (job?.title || "招聘岗位")} onClick={() => changeJobs(jobs.filter(item => item !== id))}><X size={15} /></IconButton>
          </li>;
        })}</ul> : null}
      </section>}
      {error && <p role="alert" className="tm-error">{error}</p>}
      <div className="tm-role-actions tm-role-save"><Button variant="primary" type="submit" loading={busy} disabled={busy || !preview || needsJd}>保存关键岗位</Button></div>
    </form>
    {role && <Button size="small" variant="quiet" type="button" className="tm-role-aux-action" onClick={() => setPicker("access")}><ShieldCheck size={15} /> 协作权限</Button>}
    {picker === "jobs" && <RoleSetupPicker title="选择招聘岗位" multiple options={jobOptions} selected={jobs} applyLabel="确定关联"
      onPick={changeJobs} onClose={() => setPicker(null)} />}
    {picker === "standard" && <RoleSetupPicker title="选择任职资格标准" options={standards.map(s => ({ id: standardKey(s),
      title: roleStandardLabel(s), group: position.title, detail: s.requirements.join("、") }))}
      selected={reference ? [standardKey(reference)] : []} onPick={([id]) => setReference(standards.find(s => standardKey(s) === id) || null)}
      onClose={() => setPicker(null)} />}
    {picker === "access" && <RoleSetupPicker title="协作权限" note="外部寻访仅可授权给已有招聘权限的账号。"
      multiple applyLabel="保存权限" selected={grants.map(m => accessKey(m.kind, m.username))} options={accessOptions(data, grants)}
      onPick={saveAccess} onClose={() => setPicker(null)} />}
  </>;
}

export function RoleSetup({ roles, initialPositionId = "", initialStandardId = "", embedded = false, onCancel, onSaved }: Props) {
  const [data, setData] = useState<Setup>();
  const [positionId, setPosition] = useState(initialPositionId);
  const [standardId, setStandard] = useState(initialStandardId);
  const [picker, setPicker] = useState<"positions" | "standards" | "register" | null>(null);
  const [revision, retry] = useState(0);
  const [error, setError] = useState("");
  const [savingStandard, setSavingStandard] = useState(false);
  const [standardError, setStandardError] = useState("");
  const command = useCommandKey();
  const [accessNotice, setAccessNotice] = useState("");
  const [drafts] = useState(() => new Map<string, RoleDraft>());
  useEffect(() => {
    const controller = new AbortController();
    mapFetch<Setup>(setupUrl, undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) { setData(result); setError(""); }
    }).catch(reason => { if (!controller.signal.aborted) setError(message(reason)); });
    return () => controller.abort();
  }, [revision]);
  const standard = data?.standards.find(s => s.id === standardId);
  const position = standard ? data?.positions.find(p => p.id === standard.orgPositionId) :
    data?.positions.find(p => p.id === positionId) ?? (!positionId && data?.positions.length === 1 ? data.positions[0] : undefined);
  const role = (data?.roles ?? roles).find(r => r.orgPositionId === position?.id);
  function choosePosition(id: string) {
    setPosition(id); setStandard(""); setAccessNotice(""); setStandardError("");
  }
  async function saveStandard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!standard || savingStandard) return;
    setSavingStandard(true); setStandardError("");
    try {
      const result = await mapFetch<{ id: string }>("/api/talent-map", command({ action: "role", roleStandardId: standard.id,
        section: "settings", standard: String(new FormData(event.currentTarget).get("standard")).trim() }));
      onSaved(result.id);
    } catch (reason) { setStandardError(message(reason)); }
    finally { setSavingStandard(false); }
  }
  const updateAccess = (id: string, version: number, members: Setup["members"]) => {
    setData(current => current && ({ ...current, members: [...current.members.filter(m => m.roleId !== id), ...members],
      roles: (current.roles ?? roles).map(r => r.id === id ? { ...r, version } : r) }));
    setAccessNotice("岗位协作权限已更新。");
  };
  return <section className={"tm-role-setup" + (embedded ? " tm-role-setup--embedded" : "")} aria-label="设置关键岗位">
    {!embedded && <header className="tm-role-line"><h2>关键岗位设置</h2><Button variant="quiet" icon={<ArrowLeft size={15} />} onClick={onCancel}>返回总览</Button></header>}
    {error && <p role="alert" className="tm-error">{error} <Button size="small" variant="quiet" type="button" onClick={() => retry(n => n + 1)}>重新读取</Button></p>}
    {!data && !error && <p role="status">正在读取组织岗位…</p>}
    {data && <>
      {data.standards.length > 0 && <div className="tm-role-field tm-role-org">
        <span>已发布任职资格标准</span>
        <CardButton className="tm-role-trigger" aria-label={standard ? "更换任职资格标准" : "选择已发布任职资格标准"}
          onClick={() => setPicker("standards")} disabled={savingStandard}>
          <span>{standard ? <><strong>{roleStandardLabel(standard)}</strong><small>{orgLabel(standard)}</small></> : "选择已发布任职资格标准"}</span>
          <ChevronDown size={16} aria-hidden="true"/>
        </CardButton>
      </div>}
      {standardId && !standard && <p role="status">该任职资格标准未发布或不在当前授权范围内。</p>}
      <div className="tm-role-field tm-role-org"><div className="tm-role-line"><span>组织岗位</span>
        <Button size="small" variant="quiet" type="button" className="tm-role-text" onClick={() => setPicker("register")}>登记组织岗位</Button></div>
        {position && data.positions.length === 1 ? <div className="tm-role-current"><strong>{position.title}</strong><small>{orgLabel(position)}</small></div> :
          data.positions.length > 0 ? <CardButton type="button" className="tm-role-trigger" aria-label={position ? "更换组织岗位" : "选择组织岗位"} onClick={() => setPicker("positions")}>
            <span>{position ? <><strong>{position.title}</strong><small>{orgLabel(position)}</small></> : "选择组织岗位"}</span><ChevronDown size={16} /></CardButton> :
            <p>组织目录中尚无可用岗位。</p>}
      </div>
      {position && <RoleForm key={standard ? standardKey(standard) : position.id} data={data} role={role} position={position}
        initialStandard={standard} drafts={drafts} onSaved={onSaved} onAccessSaved={updateAccess} />}
      {standard && !position && <form key={standard.id} className="tm-role-stack" onSubmit={saveStandard}>
        <label className="tm-role-field"><span>关键岗位要求</span><textarea name="standard" rows={3} maxLength={4000} placeholder="补充岗位要求（选填）"/></label>
        {standardError && <p role="alert" className="tm-error">{standardError}</p>}
        <div className="tm-role-actions tm-role-save"><Button variant="primary" type="submit" loading={savingStandard}>保存关键岗位</Button></div>
      </form>}
      {accessNotice && <p role="status">{accessNotice}</p>}
      <RoleHistory initialRoleId={role?.id} />
      {picker === "positions" && <RoleSetupPicker title="选择组织岗位" selected={position ? [position.id] : []}
        options={data.positions.map(p => ({ id: p.id, title: p.title, group: orgLabel(p) }))}
        onPick={([id]) => choosePosition(id)} onClose={() => setPicker(null)} />}
      {picker === "standards" && <RoleSetupPicker title="选择任职资格标准" selected={standard ? [standard.id] : []}
        options={data.standards.map(s => ({ id: s.id, title: roleStandardLabel(s), group: orgLabel(s) || s.jobFamily || "已发布任职资格标准" }))}
        onPick={([id]) => { setStandard(id); setAccessNotice(""); setStandardError(""); }} onClose={() => setPicker(null)} />}
      {picker === "register" && <RegisterPosition departments={data.departments} onClose={() => setPicker(null)} onAdded={async (deptId, name) => {
        const next = await mapFetch<Setup>(setupUrl);
        const added = next.positions.find(p => p.departmentId === deptId && p.title === name);
        setData(next); choosePosition(added?.id || "");
      }} />}
    </>}
  </section>;
}
