"use client";
import { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ClipboardCheck, UsersRound } from "lucide-react";
import { ActionBar } from "../components/ui/ActionBar";
import { Button } from "../components/ui/Button";
import { Drawer, DrawerSubView, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { CaseResultBody, type CasePresenceProps, type CaseResult } from "./CaseDialog";
import { History } from "./CaseHistory";
import Link from "next/link";
import { PageShell } from "../components/ui/PageShell";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { TalentBreadcrumbs } from "../talent-development/TalentPageShell";
import { Tabs, Tab } from "../components/ui/Tabs";
import { pendingTasks } from "../../lib/probation/tasks";
import { probationTaskLink } from "../../lib/probation/taskLink";
import type { CaseSummary, CaseView } from "../../lib/probation/types";
import { Goals, VersionBody, versionStatuses } from "./Goals";
import { TrashCaseButton, useCaseDeletion } from "./CaseTrash";
import { Checkins } from "./Checkins";
import { Review } from "./Review";
import { RosterIntake } from "./RosterIntake";
import { CaseAccountReview } from "./CaseAccountReview";
import { UserRoundCheck } from "lucide-react";
import { assignee, casePriority, detailLink, goalEntry, goalsLabel, shanghaiToday, sortedTasks, StageTrack, taskAction, TaskDeadline, type CaseTask, type GoalIntent } from "./CaseProgress";
import {
  casePath,
  currentStage,
  FileNames,
  localDate,
  personLabel,
  request,
  stages,
  useResource,
  useSave,
  type PanelProps,
} from "./shared";

const tabNames = {
  goals: "目标与进展",
  checkins: "阶段回顾",
  review: "期末评估",
  history: "办理记录",
};

type RecruitmentExcerpt = NonNullable<CaseView["recruitmentEvidence"]>[number];

function RecruitmentEvidence({ items, hr, onChanged }: {
  items: RecruitmentExcerpt[]; hr: boolean; onChanged: (item: RecruitmentExcerpt) => void;
}) {
  const save = useSave(onChanged);
  return <section className="pb-card" aria-label="招聘交接摘要">
    <h3>招聘交接摘要</h3>
    <ul>{items.map(item => <li key={item.id}>
      <strong>{item.label}</strong>
      <p>{item.summaryExcerpt}</p>
      {hr && item.visibility === "manager_summary" && <Button size="small" disabled={save.busy}
        onClick={() => void save.send("/api/hr-evidence-links/" + encodeURIComponent(item.id), { hiddenByHr: !item.hiddenByHr }, "PATCH")}>
        {item.hiddenByHr ? "恢复主管可见" : "对主管隐藏"}
      </Button>}
      {hr && item.visibility !== "manager_summary" && <small>主管不可见</small>}
    </li>)}</ul>
    {save.error && <p role="alert">{save.error}</p>}
  </section>;
}

type CaseStep = { key: string; title: string; content: ReactNode; back: () => void; footer?: ReactNode };

function CaseDrawer({ title, href, onClose, busy = false, footer, children, step, open = true, ...presence }: CasePresenceProps & {
  title: string;
  href: string;
  onClose: () => void;
  busy?: boolean;
  footer?: ReactNode;
  children: ReactNode;
  step?: CaseStep | null;
}) {
  return <Drawer {...presence} open={open} size="wide" ariaLabel={step?.title ?? title} className="pb-shell pb-profile-drawer"
    onClose={step?.back ?? onClose} closeOnEscape={!busy} closeOnBackdrop={!busy}>
    <OverlayHeader hidden={!!step} title={title} deepLinkHref={href} deepLinkLabel="完整页面" onClose={onClose} closeDisabled={busy}/>
    <OverlayBody hidden={!!step}>{children}</OverlayBody>
    {footer && <Activity mode={step ? "hidden" : "visible"}><OverlayFooter>{footer}</OverlayFooter></Activity>}
    {step && <DrawerSubView key={step.key} title={step.title} onBack={step.back} backDisabled={busy} onClose={busy ? undefined : step.back}
      footer={step.footer}>{step.content}</DrawerSubView>}
  </Drawer>;
}

export function Detail({
  id,
  backQuery,
  initialTab = "",
  requestedVersion,
  goalIntent,
  modal,
  ...presence
}: CasePresenceProps & {
  id: string;
  backQuery: string;
  initialTab?: string;
  requestedVersion?: string;
  goalIntent?:GoalIntent;
  modal?: { onClose: () => void; onChanged: () => void; onDeleted: (record: CaseSummary) => void; task?: CaseTask };
}) {
  const endpoint = casePath(id),
    resource = useResource<CaseView>(endpoint),
    data = resource.data;
  const record = data?.record;
  const recruitmentEvidence = data?.recruitmentEvidence?.length ? <RecruitmentEvidence items={data.recruitmentEvidence} hr={data.rights.hr}
    onChanged={item => resource.setData({ ...data, recruitmentEvidence: data.recruitmentEvidence?.map(row => row.id === item.id ? item : row) })}/> : null;
  const today = shanghaiToday();
  const tasks = record ? sortedTasks({ ...record, openTasks: record.openTasks ?? pendingTasks(record) }, today) : [];
  const nextTask = data && tasks.find(task => taskAction(task.key, data.rights));
  const taskTab = useCallback((key: string) => new URLSearchParams(probationTaskLink(id, key).split("?")[1]).get("tab") || "goals",[id]);
  const [operation, setOperation] = useState<"handoff" | "date" | "account" | null>(modal?.task?.key==="bind-employee" ? "account" : null);
  const [choosingManager, setChoosingManager] = useState(false);
  const stepTrigger = useRef<HTMLElement | null>(null);
  const deletion = useCaseDeletion(() => { if (modal && record) modal.onDeleted(record); }, resource.refresh);
  const [explicitEdit,setEditRequest]=useState(goalIntent==="edit" ? 1 : 0);
  const notifiedGoal=!modal && !requestedVersion && initialTab==="goals" && data?.rights.manager && tasks.some(t=>t.key==="goals");
  const editRequest=explicitEdit || (notifiedGoal ? 1 : 0);
  const handledEntry=useRef(false);
  const [result, setResult] = useState<CaseResult | null>(null);
  const [tab, setTab] = useState(
      Object.hasOwn(tabNames, initialTab) ? initialTab : "",
    ),
    [visited, setVisited] = useState<string[]>([]),
    [notice, setNotice] = useState(""),
    [notes, setNotes] = useState<string[]>([]);
  const selected =
    tab ||
    (data?.rights.manager && record?.stage==="goals" ? "goals" : nextTask ? taskTab(nextTask.key) : data && data.record.goalDelivery === "needs-review"
      ? "history"
      : data &&
          ["self", "manager", "approval", "closing", "archived"].includes(
            data.record.stage,
          )
        ? "review"
        : "goals");
  function selectTab(next: string) {
    setVisited((previous) =>
      previous.includes(selected) ? previous : [...previous, selected],
    );
    setTab(next);
  }
  const inStep = !!(operation || result || deletion.record);
  const wasInStep = useRef(false);
  useLayoutEffect(() => {
    if (wasInStep.current && !inStep) stepTrigger.current?.focus({ preventScroll: true });
    wasInStep.current = inStep;
  }, [inStep]);
  function rememberTrigger() {
    if (!inStep && document.activeElement instanceof HTMLElement) stepTrigger.current = document.activeElement;
  }
  function openOperation(next: NonNullable<typeof operation>) {
    rememberTrigger();
    setOperation(next);
  }
  function openHandoff() {
    if (modal) { openOperation("handoff"); return; }
    selectTab("history");
    requestAnimationFrame(() => {
      const section = document.getElementById("pb-transfer-manager");
      if (section instanceof HTMLDetailsElement) {
        section.open = true;
        section.querySelector("summary")?.focus();
      }
    });
  }
  const focusPanel=useCallback((key:string) => {
    requestAnimationFrame(()=>{
      const panel=document.getElementById((modal ? "pb-dialog-panel-" : "pb-")+key);
      const control=panel?.querySelector<HTMLElement>('form:not([hidden]) :is(input:not([type="hidden"]),textarea,select):not(:disabled), .pb-signatures .pb-primary, .pb-primary:not(:disabled)');
      if (control && !control.closest('details:not([open])')) control.focus(); else panel?.focus();
    });
  },[modal]);
  function openGoals() {
    if(!data || !record) return;
    selectTab("goals");
    if(goalEntry(record,data.rights).intent==="edit") setEditRequest(n=>Math.max(n,editRequest)+1); else focusPanel("goals");
  }
  function showTask(task:CaseTask) {
    if(task.key==="goals" || task.key.startsWith("confirm-")) {openGoals(); return;}
    if(task.key==="bind-employee" && data?.rights.hr) {
      if(modal) openOperation("account");
      else {selectTab("history");requestAnimationFrame(()=>document.getElementById("pb-bind-employee")?.focus());}
      return;
    }
    const section=taskTab(task.key);selectTab(section);focusPanel(section);
  }
  useEffect(()=>{
    if(!data || handledEntry.current || requestedVersion) return;
    handledEntry.current=true;
    if(goalIntent==="view") focusPanel("goals");
    else if(modal?.task && !["goals","bind-employee"].includes(modal.task.key)) focusPanel(taskTab(modal.task.key));
  },[data,goalIntent,modal,requestedVersion,focusPanel,taskTab]);
  function refresh() {
    const fields =
      document.querySelectorAll<HTMLTextAreaElement>(".pb-shell textarea");
    setNotes([
      ...new Set([...fields].map((t) => t.value.trim()).filter(Boolean)),
    ]);
    resource.refresh();
  }
  const save = useSave<CaseView>((updated) => {
    resource.setData(updated);
    const saved = updated.record;
    const action = saved.events.at(-1)?.action;
    const handedOver = action === "transfer";
    if (updated.rights.hr && (!saved.employeeUserId || (handedOver && (data?.accountReview || data?.rebindCandidate)))) resource.refresh();
    const handoffs: Record<string, string> = {
      issue: "目标已发给" + saved.employeeName + "确认。",
      draft: "目标草稿已保存。", edit:"目标草稿已更新。",
      confirm: "双方已确认目标，可以开始填报进展。",
      checkin: "进展已交给" + personLabel(saved.manager) + "验收。",
      start: "评估已发起，由" + saved.employeeName + "填写自评。",
      self: "自评已交给" + personLabel(saved.manager) + "。",
      manager: "主管评估已提交，由" + personLabel(saved.hr) + "办理试用期结果。",
      record: "结果办理回执已登记。", acknowledge: "员工已收悉试用期结果。",
      rebind: "已核对员工本人账号。",
      transfer: "主管已交接给" + personLabel(saved.manager) + "。",
    };
    const message = handoffs[action || ""] || "办理记录已保存。";
    setNotice(message);
    if (modal) {
      modal.onChanged();
      setOperation(null);
      const next = sortedTasks(saved, today)[0];
      setResult({
        title: action === "check-date" ? "阶段回顾日期已更新" : handedOver ? "交接已完成" : "办理记录已保存",
        description: message,
        details: [["员工", saved.employeeName], ["当前阶段", stages[currentStage(saved.stage)]],
          ...(action === "check-date" ? [["阶段回顾日期", localDate(saved.checkOn)] as [string, string]] : []),
          ["下一步", next ? next.title + " · " + assignee(saved, next.assigneeId) : "当前没有待办事项"]],
      });
    }
    setNotes([]);
  }, resource.refresh);
  const send: PanelProps["send"] = async (
    path,
    payload = {},
    method = "POST",
  ) => {
    if (!data) return false;
    setNotice("");
    return save.send(
      endpoint + "/" + path,
      { ...payload, expectedRevision: data.record.revision },
      method,
    );
  };
  const back = "/probation" + (backQuery ? "?" + backQuery : "");
  const backView = new URLSearchParams(backQuery).get("view");
  const backLabel = backView === "hr" ? "返回 HR 台账" : backView === "mine" || backView === "team" ? "返回与我相关" : "返回试用期工作台";
  const caseBreadcrumbs = (title: string) => <TalentBreadcrumbs parent={<Link href={back} prefetch={false} aria-label={"试用期管理，" + backLabel}>试用期管理</Link>}>{title}</TalentBreadcrumbs>;
  const feedback = <>
    {notice && <p role="status">{notice}</p>}
    {save.error && <section className="pb-error" role="alert">{save.error} <Button onClick={refresh}>查看最新版本</Button></section>}
    {notes.length > 0 && <details className="pb-card"><summary>刷新前填写的意见</summary>{notes.map(n => <p key={n}>{n}</p>)}</details>}
  </>;
  const resultStep = result && {
    key: "result", title: result.title, content: <CaseResultBody result={result}/>, back: () => setResult(null),
    footer: <Button variant="primary" onClick={() => setResult(null)}>完成</Button>,
  };
  if (record && requestedVersion !== undefined) {
    const snapshot = record.versions.find(
      (v) => String(v.number) === requestedVersion,
    );
    if (
      !snapshot ||
      snapshot.number !== record.pendingVersion ||
      snapshot.status !== "offered"
    ) {
      const current =
        "/probation/" +
        encodeURIComponent(id) +
        (backQuery ? "?" + backQuery : "");
      const signed = snapshot?.employee && snapshot.manager && ["active", "superseded"].includes(snapshot.status);
      const canReport = signed && data.rights.employee && snapshot.number === record.activeVersion && record.stage === "tracking";
      if (modal) return <CaseDrawer {...presence} step={resultStep} title={signed ? "目标已确认" : "目标确认记录"} href={current} onClose={modal.onClose}>
        <p role="status">{signed ? "主管和员工均已确认此版本。" : "此确认待办已失效。"}</p>
        {snapshot && <FileNames.Provider value={data.files || {}}><VersionBody record={record} version={snapshot}/></FileNames.Provider>}

      </CaseDrawer>;
      const title = signed ? "目标已确认" : "目标确认记录";
      return (
        <PageShell
          className="pb-shell"
          breadcrumbs={caseBreadcrumbs(title)}
          title={title}
        >
          <section className="pb-card">
            <p role="status">{signed ? "主管和员工均已确认此版本。" : "此确认待办已失效。"}</p>
            {canReport && <Link className="pb-text-action" href={current + (backQuery ? "&" : "?") + "tab=checkins"} prefetch={false}>填写阶段进展</Link>}
            {snapshot && (
              <FileNames.Provider value={data.files || {}}>
                <h2>
                  {versionStatuses[snapshot.status]}
                </h2>
                <VersionBody record={record} version={snapshot} />
              </FileNames.Provider>
            )}
            <Link href={current} prefetch={false}>
              查看当前个案
            </Link>
          </section>
        </PageShell>
      );
    }
    if (data.rights.employee && !modal) {
      const full = "/probation/" + encodeURIComponent(record.id) + "?tab=goals" + (backQuery ? "&" + backQuery : "");
      const title = "确认 V" + snapshot.number + " 试用期目标";
      return <PageShell className="pb-shell pb-signing" title={title} breadcrumbs={caseBreadcrumbs(title)}>
        <p className="pb-signing-meta">{record.employeeName} · {record.position || record.department}　主管　{personLabel(record.manager)}</p>
        {feedback}
        <FileNames.Provider value={data.files || {}}><fieldset className="pb-reset" disabled={save.busy} aria-busy={save.busy}>
          <Goals {...data} send={send} signingCard/>
        </fieldset></FileNames.Provider>
        <Link href={full} prefetch={false} className="pb-full-case">查看完整档案</Link>
      </PageShell>;
    }
  }
  const accountCard = data && record && (record.goalDelivery === "needs-review" || record.goalDelivery === "unavailable" ||
    (!record.goalDelivery && !record.employeeUserId) ||
    data.accountReview || data.bindingRoleConflict || (data.rebindCandidate && (modal || !record.employeeUserId))) && data.rights.hr && record.stage !== "archived" && (
              <section className="pb-card pb-account-card" id="pb-bind-employee" tabIndex={-1} aria-labelledby="pb-bind-title">
                <header><h2 id="pb-bind-title"><UserRoundCheck size={20} aria-hidden="true" />核对员工本人账号</h2>
                  <p className="pb-account-employee"><strong>{record.employeeName}</strong>{record.employeeNo && <span>工号 {record.employeeNo}</span>}{record.department && <span>{record.department}</span>}</p>
                </header>
                {data.accountReview ? (
                  <CaseAccountReview review={data.accountReview} onHandoff={openHandoff} onRefresh={resource.refresh} />
                ) : record.employeeUserId && data.rebindCandidate ? (
                  <History {...data} send={send} mode="account"/>
                ) : data.rebindCandidate ? (
                  <>
                    <p>
                      员工主档登记的账号为 {personLabel(data.rebindCandidate)}。请核对是否属于这名员工。
                    </p>
                    <Button
                      type="button"
                      variant="primary"
                      className="pb-primary"
                      disabled={save.busy}
                      onClick={() =>
                        void send("rebind", {
                          reason: "首次关联员工主档已核验的本人账号",
                          expectedEmployeeUserId: data.rebindCandidate!.id,
                        })
                      }
                    >
                      确认本人账号
                    </Button>
                  </>
                ) : data.bindingRoleConflict==="manager" ? (
                  <CaseAccountReview review={{kind:"role-conflict",roles:[data.bindingRoleConflict]}} onHandoff={openHandoff} onRefresh={resource.refresh}/>
                ) : (
                  <>
                    <RosterIntake
                      key={record.id}
                      employeeId={record.employeeId}
                      caseId={record.id}
                      onPrepared={async (employeeId, prepared) => {
                        if (employeeId !== record.employeeId) { resource.refresh(); return; }
                        if (!prepared.linked) {
                          if (prepared.review) resource.setData({ ...data, accountReview: prepared.review });
                          else resource.refresh();
                          return;
                        }
                        const latest = await request<CaseView>(endpoint);
                        resource.setData(latest);
                        if (latest.record.id !== record.id || latest.record.employeeId !== employeeId || latest.record.employeeUserId || !latest.rights.hr || latest.accountReview || latest.bindingRoleConflict) return;
                        if (prepared.linkedUserId && latest.rebindCandidate?.id === prepared.linkedUserId) {
                          await save.send(endpoint + "/rebind", { expectedRevision: latest.record.revision,
                            expectedEmployeeUserId: prepared.linkedUserId, reason: "核对飞书花名册并关联员工本人账号" });
                        } else {
                          setNotice("核验后主档账号已更改，请先核对本案的最新账号。");
                        }
                      }}
                    />
                  </>
                )}
              </section>
            );
  if (modal) {
    const title = record ? record.employeeName + " · 试用期档案" : "试用期档案";
    const current = tasks.find(t => t.key === modal.task?.key) || tasks[0];
    const risk = record ? casePriority(record, today) : null;
    const archive = record?.stage === "archived";
    const canHandOff = data?.rights.hr && !archive;
    const fullQuery=new URLSearchParams(backQuery);
    if(tab) fullQuery.set("tab",tab);
    if(tab==="goals" && editRequest) fullQuery.set("edit","goals");
    const href = detailLink(id, fullQuery.toString(), tab && tab !== initialTab ? undefined : modal.task, tab && tab !== "goals" ? undefined : goalIntent);
    const operationTitle = choosingManager ? "选择接任主管" : operation === "account" ? "核对飞书收件人" : operation === "date" ? "调整阶段回顾日期" : "办理主管交接";
    function backToCase() {
      if (choosingManager) setChoosingManager(false);
      else setOperation(null);
    }
    const operationStep = operation && data?.rights.hr && (operation !== "account" || accountCard) ? {
      key: operation, title: operationTitle, back: backToCase,
      content: <>
        {operation === "account" ? <>{accountCard}{notice && <p role="status">{notice}</p>}</> :
          <fieldset disabled={save.busy} className="pb-reset"><History key={operation} mode={operation} {...data} send={send}
            choosingManager={choosingManager} onBrowse={() => setChoosingManager(true)} onChosen={() => setChoosingManager(false)}/></fieldset>}
        {save.error && <p role="alert" className="pb-error">{save.error} <Button onClick={refresh}>查看最新版本</Button></p>}
      </>,
    } : null;
    const deleteStep = deletion.record && {
      key: "delete", title: deletion.title, back: deletion.close, content: deletion.body,
      footer: <ActionBar surface="footer" secondary={deletion.secondary} primary={deletion.primary}/>,
    };
    return <CaseDrawer {...presence} title={title} href={href} onClose={modal.onClose} busy={save.busy || deletion.busy}
      step={deleteStep || resultStep || operationStep}
      footer={record && <>
        {canHandOff && <Button disabled={save.busy} onClick={openHandoff}><UsersRound size={15}/>办理主管交接</Button>}
        {data?.rights.hr && !save.busy && <Button aria-label={"删除" + record.employeeName + "的试用期档案"}
          onClick={event => { stepTrigger.current = event.currentTarget; deletion.begin(record); }}>删除档案</Button>}
        <Button variant="primary" disabled={save.busy} onClick={modal.onClose}>完成</Button>
      </>}>
      {resource.error ? <p role="alert">{resource.error} <Button onClick={resource.refresh}>重新加载</Button></p>
        : !data || !record || !risk ? <p role="status">正在读取档案…</p>
        : <FileNames.Provider value={data.files || {}}>
          <header className="pb-profile-hero">
            <div className="pb-profile-hero__top">
              <div className="pb-person-cell">
                <PersonAvatar name={record.employeeName} size="lg" />
                <div className="pb-profile-hero__copy">
                  <strong>{record.employeeName}</strong>
                  <p>{[record.position, record.department, record.employeeNo && "工号 " + record.employeeNo].filter(Boolean).join(" · ")}<br/>
                  试用期　{localDate(record.startsOn) || "日期待补"} 至 {localDate(record.endsOn) || "日期待补"}</p>
                  <div className="pb-task-heading">
                    <span className="pb-risk" data-tone={risk.tone}>{risk.label}</span>
                    <span className="pb-stage-label">{goalsLabel(record)}</span>
                    {current && <span className="pb-stage-label">经办人　{assignee(record, current.assigneeId)}</span>}
                  </div>
                </div>
              </div>
              <Button className="pb-profile-goals" size="small" variant="primary" onClick={openGoals}>{goalEntry(record,data.rights).label}</Button>
            </div>
          </header>
          <StageTrack stage={record.stage} labelled/>
          {current ? <section className="pb-current-task">
            <div className="pb-current-task__head">
              <h3><span className="pb-current-task__eyebrow">当前事项</span><span>{current.title}</span></h3>
              <TaskDeadline task={current} today={today} compact/>
            </div>
            <p>{risk.note}</p>
            <div className="pb-task-meta">
              <span>负责人　{assignee(record, current.assigneeId)}</span>
              {current.key!=="goals" && !current.key.startsWith("confirm-") && <Button size="small" variant="secondary" icon={<ClipboardCheck size={14}/>} onClick={() => showTask(current)}>
                {taskAction(current.key, data.rights) || "查看进度"}</Button>}
            </div>
            {tasks.length > 1 && <details><summary>其他待办（{tasks.length - 1}）</summary>
              {tasks.filter(t => t !== current).map(t => <Button key={t.key} type="button" onClick={() => showTask(t)}>{t.title} · {assignee(record, t.assigneeId)}</Button>)}
            </details>}
          </section> : <p className="pb-current-task pb-current-task--empty">{archive ? "本次试用期已归档。" : "当前没有待办事项。"}</p>}
          <Tabs className="ui-tabs--underline pb-tabs" label="档案内容" value={selected} onValueChange={selectTab}>
            {Object.entries(tabNames).map(([key, label]) => <Tab key={key} value={key} id={"pb-dialog-tab-" + key} controls={"pb-dialog-panel-" + key}>{label}</Tab>)}
          </Tabs>
          {data.rights.hr && <section className="pb-card pb-account-summary">
            <div><h3>飞书收件人</h3><p>{accountCard ? "请核对员工对应的飞书身份。" : record.goalDelivery === "roster-ready" ? "已匹配" : record.employeeUserId ? "已关联" : "发送时自动匹配"}</p></div>
            {accountCard && <Button size="small" onClick={() => openOperation("account")}>核对飞书收件人</Button>}
          </section>}
          {save.error && <section className="pb-error" role="alert">{save.error} <Button onClick={refresh}>查看最新版本</Button></section>}
          {notes.length > 0 && <details><summary>刷新前填写的意见</summary>{notes.map(note => <p key={note}>{note}</p>)}</details>}
          <fieldset className="pb-reset" disabled={save.busy}>{Object.entries({ goals: Goals, checkins: Checkins, review: Review, history: History }).map(([key, Panel]) =>
            <section role="tabpanel" tabIndex={-1} key={key} id={"pb-dialog-panel-" + key} hidden={selected !== key} aria-labelledby={"pb-dialog-tab-" + key}>
              {(selected === key || visited.includes(key)) && <>
                {key === "goals" && recruitmentEvidence}
                {key === "checkins" && <div className="pb-check-date"><span>阶段回顾　{localDate(record.checkOn) || "日期待定"}</span>
                  {data.rights.hr && ["goals", "tracking"].includes(record.stage) && <Button size="small" onClick={() => openOperation("date")}>调整阶段回顾日期</Button>}</div>}
                <Panel {...data} send={send} mode="log" editRequest={editRequest}/>
              </>}
            </section>)}
          </fieldset>
        </FileNames.Provider>}
    </CaseDrawer>;
  }
  const title = "试用期档案";
  return (
    <PageShell
      className="pb-shell pb-detail-page"
      breadcrumbs={caseBreadcrumbs(title)}
      title={record ? <span className="pb-person-cell"><PersonAvatar name={record.employeeName} size="lg" /><span>{record.employeeName}<span className="pb-case-kind"> · {title}</span></span></span> : title}
      actions={
        record &&
        data?.rights.hr && (
          <TrashCaseButton
            record={record}
            onDeleted={() => window.location.assign(back)}
            onReload={resource.refresh}
          />
        )
      }
    >
      {resource.error ? (
        <p role="alert">
          {resource.error} <Button onClick={resource.refresh}>重新加载</Button>
        </p>
      ) : !data || !record ? (
        <p role="status">正在读取档案…</p>
      ) : (
        <FileNames.Provider value={data.files || {}}>
          <div className="pb-stack">
            <div className="pb-case-intro">
            <section className="pb-card pb-profile" aria-label="档案概况">
              <div className="pb-profile-meta"><div>
                <h2>{record.position || "岗位待补"}</h2>
                <small>{[record.department, record.employeeNo && "工号 " + record.employeeNo].filter(Boolean).join(" · ")}</small>
              </div><span className="pb-stage-label">{stages[currentStage(record.stage)]}</span></div>
              <div className="pb-profile-dates">
                <p><span>试用期</span><span>
                  <time dateTime={record.startsOn || undefined}>{localDate(record.startsOn) || "待补日期"}</time>{" "}
                  <span className="pb-date-end">至 <time dateTime={record.endsOn || undefined}>{localDate(record.endsOn) || "待补日期"}</time></span>
                </span></p>
                <p><span>阶段回顾</span><time dateTime={record.checkOn || undefined}>{localDate(record.checkOn) || "日期待定"}</time></p>
                <p>{record.activeVersion ? "当前已有生效目标" : "尚无生效目标"}</p>
              </div>
              <div className="pb-profile-tools"><Button size="small" variant="primary" onClick={openGoals}>{goalEntry(record,data.rights).label}</Button>
                <details className="pb-process"><summary>查看阶段进度</summary><StageTrack stage={record.stage} labelled /></details>
                {data.rights.hr && record.stage !== "archived" && <Button size="small" onClick={openHandoff}>更换负责主管</Button>}
              </div>
            </section>
            <section className="pb-card pb-current-tasks" aria-label="当前经办">
              <h2>当前经办</h2>
              {tasks.length ? <ul>{tasks.map(task => {
                const target = taskTab(task.key);
                const section = task.key === "bind-employee" ? "pb-bind-employee" : "pb-" + target;
                return <li key={task.key}><div><strong>{task.title}</strong><small>经办人　{assignee(record, task.assigneeId)}</small></div>
                  <TaskDeadline task={task} today={today}/>
                  {task.key!=="goals" && !task.key.startsWith("confirm-") && <a href={"#" + section} onClick={event => {
                    event.preventDefault();
                    showTask(task);
                  }}>{taskAction(task.key, data.rights) || "查看进度"}</a>}
                </li>;
              })}</ul> : <p>{record.stage === "archived" ? "已办结" : "暂无待办"}</p>}
            </section>
            </div>
            {accountCard}
            <Tabs className="ui-tabs--underline pb-tabs" label="试用期档案" value={selected} onValueChange={selectTab}>
              {Object.entries(tabNames).map(([key, label]) => (
                <Tab
                  key={key}
                  value={key}
                  controls={"pb-" + key}
                  id={"pb-tab-" + key}
                >
                  {label}
                </Tab>
              ))}
            </Tabs>
            {feedback}
            <fieldset
              disabled={save.busy}
              aria-busy={save.busy}
              className="pb-reset"
            >
              {Object.entries({
                goals: Goals,
                checkins: Checkins,
                review: Review,
                history: History,
              }).map(([key, Panel]) => (
                <section
                  role="tabpanel"
                  tabIndex={-1}
                  id={"pb-" + key}
                  aria-labelledby={"pb-tab-" + key}
                  hidden={selected !== key}
                  key={key}
                >
                  {(selected === key || visited.includes(key)) && <>
                    {key === "goals" && recruitmentEvidence}
                    <Panel {...data} send={send} editRequest={editRequest}/>
                  </>}
                </section>
              ))}
            </fieldset>
          </div>
        </FileNames.Provider>
      )}
    </PageShell>
  );
}
