"use client";

import { ArrowUpRight, CalendarClock, BriefcaseBusiness, Check, ChevronDown, ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { extractMatchDisplay, resolveOwnerDisplayName, shortPositionTitle, selectLatestApplicationMatchReport, selectOpenPositions } from "../../../lib/mobile/recruitmentSelectors";
import type { BackgroundOfferOption } from "../../../lib/recruitmentBackgroundCheck/schema";
import { Button, ButtonLink } from "../../components/ui/Button";
import { ToneAvatar } from "../../../vendor/tone/avatar";
import { ToneBadge } from "../../../vendor/tone/ui/badge";
import { ToneCard } from "../../../vendor/tone/ui/card";
import { ToneSegmentedControl } from "../../../vendor/tone/ui/segmented-control";
import { MobileButton, MobileChip, MobileIconButton, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { PersonAvatar } from "../../components/ui/PersonAvatar";
import { ReadableText } from "../../components/ui/ReadableText";
import { RecruitmentPositionDescription } from "../../recruitment/PositionDescription";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { MobileSubpageFrame } from "../../components/ui/mobile/MobileSubpageFrame";
import { SegmentedControl } from "../../components/ui/mobile/SegmentedControl";
import { candidateCardRecords, positionsWithoutApplication, recruitmentWorkspaceApiHref, unavailableCandidateMessage } from "../../recruitment/candidateCardRecords";
import { applicationNextActions, applicationPosition } from "../../recruitment/applicationNextAction";
import { interviewerName, outstandingFeedbackMode } from "../../recruitment/interviewerIdentity";
import { activeRecruitmentApplications, positionActivity } from "../../recruitment/positionActivity";
import { offerSummaryLabels, positionStatusLabels, type RecruitmentApplication, type RecruitmentCandidateArchive, type RecruitmentInterview, type RecruitmentWorkspace } from "../../recruitment/recruitmentTypes";
import { timestampMs } from "../../recruitment/recruitmentTime";
import { Badge, dateLabel, Fields, RecruitmentCard, RecruitmentNarrative, SearchBox, StageBadge, stageLabels, StateCard } from "./RecruitmentCards";
import { MobileRecruitmentMail } from "./MobileRecruitmentMail";
import { RecruitmentInterviewDetail } from "./RecruitmentInterviewDetail";
import { backgroundLabel, RecruitmentOfferDetail } from "./RecruitmentOfferDetail";
import { useRecruitmentData, useRecruitmentMutation } from "./recruitmentData";
import { mobileRecruitmentHref, recruitmentRoute, recruitmentTabs, recruitmentWorkspaceHref, type RecruitmentRoute, type RecruitmentTab } from "./recruitmentRoute";

const tabs = (Object.keys(recruitmentTabs) as RecruitmentTab[]).map(value => ({ value, label: recruitmentTabs[value] }));
const stages = [
  { value: "全部", label: "全部" },
  { value: "简历筛选中", label: "简历筛选" },
  { value: "面试中", label: "面试中" },
  { value: "面试通过", label: "面试通过" },
  { value: "Offer 跟进", label: "Offer" },
];
const PAGE_SIZE = 4;

function PositionPicker({ options, value, onChange }: {
  options: RecruitmentWorkspace["positions"];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const query = term.trim().toLowerCase();
  const matches = options.filter(job => [job.title, job.department, job.businessUnit].join(" ").toLowerCase().includes(query));
  function close() {
    setOpen(false);
    setTerm("");
  }
  function choose(id: string) {
    close();
    onChange(id);
  }
  return <>
    <MobileRowButton className="m-rec-job-picker" aria-label="按岗位筛选" aria-haspopup="dialog"
      aria-expanded={open} onClick={() => setOpen(true)}>
      岗位<ChevronDown size={14} aria-hidden />
    </MobileRowButton>
    <MobileSheet open={open} title="按岗位筛选" onClose={close}>
      <div className="m-rec-page m-rec-position-picker">
        <SearchBox label="搜索岗位或部门" value={term} onChange={setTerm} />
        <MobileRowButton aria-pressed={!value} onClick={() => choose("")}>
          <span>全部岗位</span>{!value && <Check size={16} aria-hidden />}
        </MobileRowButton>
        {matches.map(job => <MobileRowButton key={job.id} aria-pressed={value === job.id} onClick={() => choose(job.id)}>
          <span><strong>{job.title}</strong>
            {(job.department || job.businessUnit) && <small>{[job.businessUnit, job.department].filter(Boolean).join(" · ")}</small>}
          </span>
          {value === job.id && <Check size={16} aria-hidden />}
        </MobileRowButton>)}
        {!matches.length && <p role="status">没有匹配的岗位</p>}
      </div>
    </MobileSheet>
  </>;
}

export function MobileRecruitmentClient({ canView, allowed, personalAccess, initialRoute }: {
  canView: boolean; allowed: RecruitmentTab[]; personalAccess?: "assignment" | "interview"; initialRoute: RecruitmentRoute;
}) {
  const [route, setRoute] = useState(initialRoute);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);
  const mutation = useRecruitmentMutation(refresh);
  const ws = useRecruitmentData<{ workspace: RecruitmentWorkspace }>(canView ? recruitmentWorkspaceApiHref(route.candidateId) : null, revision);
  const workspace = ws.data?.workspace;
  const focusCandidate = route.tab === "candidates" && !!route.candidateId && !route.applicationId;
  const interviewOnly = !allowed.includes("candidates") && allowed.includes("interviews");
  const tab = focusCandidate && interviewOnly ? "interviews" : route.tab;
  const enabled = canView && allowed.includes(tab);
  const bg = useRecruitmentData<{ data: { offers: BackgroundOfferOption[] } }>(
    workspace && enabled && route.tab === "offers" ? "/api/recruitment/background-checks" : null, revision);
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("全部");
  const [page, setPage] = useState(1);
  const [openJobs, setOpenJobs] = useState(true);
  const [archiveQuery, setArchiveQuery] = useState("");
  const [archiveStage, setArchiveStage] = useState("全部");
  const [archivesOpen, setArchivesOpen] = useState(false);

  useEffect(() => {
    function restore() {
      setRoute(recruitmentRoute(new URLSearchParams(window.location.search)));
      const entry = window.history.state;
      window.requestAnimationFrame(() => {
        if (entry?.recruitmentFocus) document.getElementById(entry.recruitmentFocus)?.focus({ preventScroll: true });
        if (typeof entry?.recruitmentScroll === "number") window.scrollTo(0, entry.recruitmentScroll);
      });
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function navigate(next: RecruitmentRoute, replace = false) {
    const detail = Boolean(next.candidateId || next.applicationId || next.interviewId || next.archiveId || next.mailId || next.tab === "jobs" && next.jobId);
    if (replace) {
      window.history.replaceState({ ...window.history.state }, "", mobileRecruitmentHref(next));
    } else {
      window.history.replaceState({ ...window.history.state, recruitmentScroll: window.scrollY, recruitmentFocus: document.activeElement?.id }, "");
      window.history.pushState({ recruitmentPushed: true }, "", mobileRecruitmentHref(next));
    }
    setRoute(next);
    if (!replace && !detail) window.scrollTo(0, 0);
  }

  const { candidateId, applicationId, interviewId, jobId, mailId, archiveId } = route;
  const profile = workspace && candidateId && focusCandidate && enabled ? candidateCardRecords(workspace, candidateId,
    interviewOnly ? "interview" : personalAccess) : undefined;
  const applications = useMemo(() => workspace ? activeRecruitmentApplications(workspace) : [], [workspace]);
  const activity = useMemo(() => workspace ? positionActivity(workspace, applications) : [], [workspace, applications]);
  const nextActions = useMemo(() => workspace ? applicationNextActions(workspace) : undefined, [workspace]);
  const candidateMap = useMemo(() => new Map(workspace?.candidates.map(c => [c.id, c])), [workspace]);
  const appMap = useMemo(() => new Map(workspace?.applications.map(app => [app.id, app])), [workspace]);
  const openPositions = selectOpenPositions(workspace?.positions ?? []);

  function nameOf(app?: RecruitmentApplication) { return app && candidateMap.get(app.candidateId)?.name || "候选人"; }
  function positionOf(app?: RecruitmentApplication) {
    return workspace && app && (applicationPosition(workspace, app)?.title || workspace.requisitions.find(req => req.id === app.requisitionId)?.title) || "岗位待确认";
  }
  function ownerOf(app?: RecruitmentApplication) { return resolveOwnerDisplayName(app?.ownerUsername, workspace?.people ?? []); }

  const requestedApp = applicationId ? appMap.get(applicationId) : undefined;
  const activeApp = !candidateId || requestedApp?.candidateId === candidateId ? requestedApp : undefined;
  const activeInterview = workspace?.interviews.find(i => i.id === interviewId && (!applicationId || i.applicationId === applicationId)
    && (!candidateId || appMap.get(i.applicationId)?.candidateId === candidateId));
  const activeJob = activity.find(row => row.position.id === jobId);
  const archives = workspace?.candidateArchives.filter(a => a.status === "active" && a.archiveType === "resume_recycle") ?? [];
  const archive = archives.find(a => a.id === archiveId);
  const detail = focusCandidate || (tab === "interviews" ? Boolean(interviewId) : tab === "jobs" ? Boolean(jobId) : tab === "mail" ? Boolean(mailId)
    : tab === "bin" ? Boolean(archiveId) : Boolean(applicationId));
  const title = !detail || !enabled ? "招聘管理" : focusCandidate ? "候选人档案" : tab === "interviews" ? "面试详情" : tab === "jobs" ? "岗位详情"
    : tab === "mail" ? "简历邮件" : tab === "bin" ? "回收流程" : tab === "offers" ? "Offer 与背调" : "候选人详情";
  function back() {
    if (window.history.state?.recruitmentPushed) window.history.back();
    else navigate({ tab, ...(tab === "candidates" && jobId ? { jobId } : {}) }, true);
  }
  function archiveSource(item: RecruitmentCandidateArchive) {
    return workspace?.stageEvents.filter(e => e.applicationId === item.applicationId && e.toStage === item.sourceStage && e.createdAt <= item.archivedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.fromStage;
  }
  function interviewCard(item: RecruitmentInterview, openFeedback = false) {
    const app = appMap.get(item.applicationId);
    const names = workspace && item.interviewers.map(ref => interviewerName(workspace, item, ref)).join("、");
    return <MobileRowButton key={item.id} id={"m-rec-round-" + item.id} className="m-card m-rec-feed"
      onClick={() => navigate({ tab: "interviews", interviewId: item.id, ...(openFeedback ? {task:'feedback'} : {}), ...(focusCandidate ? { candidateId, applicationId: item.applicationId } : {}) })}>
      <span className="m-rec-section-head"><strong className="m-rec-interview-time"><span>{dateLabel(item.scheduledAt)}</span><small>{item.durationMinutes} 分钟</small></strong>
        <Badge tone={item.status === "scheduled" ? "brand" : "positive"}>{item.status === "scheduled" ? "已排期" : "已结束"}</Badge></span>
      <span className="m-rec-feed-copy"><b>{nameOf(app)} · {positionOf(app)}</b>
        <span className="m-rec-meta">{[`第 ${item.roundNumber} 轮`, names, item.roundName].filter(Boolean).join(" · ")}</span></span>
    </MobileRowButton>;
  }
  function content(listOnly = false): ReactNode {
    const applicationId = listOnly && tab !== "interviews" ? undefined : route.applicationId;
    const interviewId = listOnly ? undefined : route.interviewId;
    const mailId = listOnly ? undefined : route.mailId;
    const archiveId = listOnly ? undefined : route.archiveId;
    const jobId = listOnly && tab === "jobs" ? undefined : route.jobId;
    if (!canView || !enabled) return <StateCard>当前账号没有{recruitmentTabs[tab]}的访问权限。</StateCard>;
    if (ws.error) return <StateCard>{ws.error}<MobileButton onClick={refresh}>重新加载</MobileButton></StateCard>;
    if (!workspace) return <StateCard>正在读取招聘记录…</StateCard>;
    if (focusCandidate && !listOnly) {
      const candidate = profile?.candidate;
      if (!profile || !candidate) return <StateCard>{unavailableCandidateMessage}</StateCard>;
      const categories = personalAccess || interviewOnly ? [] : positionsWithoutApplication(workspace, candidate, profile.applications);
      const hasPositions = categories.length + profile.applications.length > 0;
      const facts: [string, string | undefined][] = personalAccess ? [] : [
        ["所在地", candidate.location], ["联系电话", candidate.phone],
        ["邮箱", candidate.email], ["最高学历", candidate.education],
      ];
      return <div className="m-rec-stack">
        <article className="m-card m-rec-profile" aria-labelledby="candidate-profile-name">
          <header className="m-rec-profile-identity">
            <PersonAvatar name={candidate.name} size="sm" shape="square" />
            <div><h3 id="candidate-profile-name">{candidate.name}</h3>
              {!interviewOnly && candidate.currentTitle && <p>{candidate.currentTitle}</p>}
            </div>
          </header>
          {facts.some(([, value]) => value) && <Fields items={facts} />}
          {!personalAccess && <RecruitmentNarrative title="履历摘要" text={candidate.summary} />}
          {!interviewOnly && !hasPositions && <p className="m-rec-profile-empty">
            <BriefcaseBusiness size={16} aria-hidden="true" />暂无关联岗位
          </p>}
          {!personalAccess && <a className="m-rec-profile-full" href={recruitmentWorkspaceHref("talents", { candidateId: candidate.id })}>
            查看人才档案<ChevronRight size={17} aria-hidden="true"/>
          </a>}
        </article>
        {interviewOnly ? <section className="m-rec-stack"><h2>可查看的面试</h2>{profile.interviews.map(item=>interviewCard(item))}</section>
          : hasPositions && <section className="m-rec-stack"><h2>关联岗位</h2>
            {categories.map(position => <article className="m-card m-rec-section-head" key={position.id}>
              <b>{position.title}</b><Badge>仅分类</Badge>
            </article>)}
            {profile.applications.map(app =>
            <RecruitmentCard key={app.id} avatar={false} name={positionOf(app)} subtitle={ownerOf(app)} tag={<StageBadge stage={app.stage}/>}
              onClick={() => navigate({ tab: "candidates", applicationId: app.id, candidateId })}/>)}</section>}
      </div>;
    }
    if (tab === "mail") return <MobileRecruitmentMail mailId={mailId} positions={openPositions} open={navigate} revision={revision} refresh={refresh} mutation={mutation}/>;
    if (tab === "interviews") {
      if (interviewId) {
        if (!activeInterview) return <StateCard>当前账号无法查看这场面试。</StateCard>;
        const app = appMap.get(activeInterview.applicationId);
        return <RecruitmentInterviewDetail key={activeInterview.id} interview={activeInterview} name={nameOf(app)} position={positionOf(app)} owner={ownerOf(app)} workspace={workspace} mutation={mutation}
          openFeedback={route.task === 'feedback'} onFeedbackClose={() => { if (route.task) navigate({...route,task:undefined},true); }}/>;
      }
      const rounds = workspace.interviews.filter(i => i.status !== "cancelled" && (!applicationId || i.applicationId === applicationId));
      const scheduled = rounds.filter(i => i.status === "scheduled").sort((a, b) => timestampMs(a.scheduledAt) - timestampMs(b.scheduledAt));
      const completed = rounds.filter(i => i.status === "completed").sort((a, b) => timestampMs(b.scheduledAt) - timestampMs(a.scheduledAt));
      const pending = completed.filter(i => outstandingFeedbackMode(i));
      const filed = completed.filter(i => !outstandingFeedbackMode(i));
      return <div className="m-rec-stack">
        {pending.length > 0 && <><h2>待我反馈 · {pending.length} 场</h2>{pending.map(item=>interviewCard(item,true))}</>}
        <h2>面试日程 · {scheduled.length} 场</h2>{scheduled.length ? scheduled.map(item=>interviewCard(item)) : <StateCard>暂无已排期面试</StateCard>}
        <details className="m-card m-rec-disclosure" open={archivesOpen} onToggle={e => setArchivesOpen(e.currentTarget.open)}><summary>已归档面试 · {filed.length} 场</summary><div className="m-rec-stack">{filed.length ? filed.map(item=>interviewCard(item)) : <p>暂无归档面试</p>}</div></details></div>;
    }
    if (tab === "offers") {
      const options = bg.data?.data.offers;
      const offers = workspace.applications.filter(app => app.canViewOffer !== false && !app.duplicateScreeningCard &&
        (app.offer || app.legacyOfferDispatch || nextActions?.get(app.id)?.kind === "offer" || ["offer", "accepted"].includes(app.stage)));
      const bgStatus = bg.error ? "背调状态读取失败" : !options ? "正在读取背调" : "";
      const selected = offers.find(app => app.id === applicationId);
      return <div className="m-rec-stack">{bg.error && <StateCard>{bg.error}<MobileButton onClick={refresh}>重新读取背调</MobileButton></StateCard>}
        {applicationId ? selected ? <RecruitmentOfferDetail candidateId={candidateId} key={selected.id} app={selected} name={nameOf(selected)} position={positionOf(selected)} owner={ownerOf(selected)}
          backgroundState={bgStatus} background={options?.find(o => o.applicationId === selected.id && o.offerId === selected.offer?.id)} readOnly={workspace.readOnly} mutation={mutation} revision={revision} refresh={refresh}/>
          : <StateCard>这份录用申请不在当前可见范围内。</StateCard>
          : offers.length ? offers.map(app => <RecruitmentCard key={app.id} id={"m-rec-offer-" + app.id} name={nameOf(app)} subtitle={positionOf(app) + " · " + ownerOf(app)}
            badge={<Badge tone="warning">{app.offer ? offerSummaryLabels[app.offer.status] : stageLabels[app.stage]}</Badge>}
            next={bgStatus || "背调 · " + backgroundLabel(options?.find(o => o.applicationId === app.id && o.offerId === app.offer?.id))} action="查看"
            onClick={() => navigate({ tab, applicationId: app.id })} />) : <StateCard>暂无可见的录用申请</StateCard>}
      </div>;
    }
    if (tab === "jobs") {
      if (jobId) {
        if (!activeJob) return <StateCard>当前账号无法查看这个岗位。</StateCard>;
        const { position, recruitmentStartDate, openDays } = activeJob;
        return <div className="m-rec-stack"><section className="m-card m-rec-stack"><h2>{position.title}</h2><Fields items={[
          ["状态", positionStatusLabels[position.status]], ["部门", [position.businessUnit, position.department].filter(Boolean).join(" / ")], ["招聘开始", recruitmentStartDate],
          ["已开放", openDays === null ? undefined : openDays + " 天"],
        ]}/>
          {(position.summary?.trim() || position.profile?.trim()) && <section className="m-rec-narrative" aria-label="岗位说明">
            <RecruitmentPositionDescription summary={position.summary} profile={position.profile} />
          </section>}
        </section><MobileButton onClick={() => { setQuery(""); setStage("全部"); setPage(1); navigate({ tab: "candidates", jobId }); }}>查看岗位候选人</MobileButton></div>;
      }
      const rows = activity.filter(row => (row.position.status === "active") === openJobs);
      return <div className="m-rec-stack"><div className="m-rec-chips">{[true, false].map(value => <MobileChip key={String(value)} active={openJobs === value} onClick={() => setOpenJobs(value)}>{value ? "开放中" : "未开放"}</MobileChip>)}</div>
        <p>{rows.length} 个{openJobs ? "开放" : "未开放"}岗位</p>
        {rows.map(({ position: p, recruitmentStartDate, openDays }) => <RecruitmentCard avatar={false} key={p.id} id={"m-rec-job-" + p.id} name={p.title}
          subtitle={[p.department, recruitmentStartDate ? "招聘开始 " + recruitmentStartDate : "招聘开始时间未设置", openDays === null ? "" : "开放 " + openDays + " 天"].filter(Boolean).join(" · ")}
          badge={<Badge tone={p.status === "active" ? "positive" : "neutral"}>{positionStatusLabels[p.status]}</Badge>}
          onClick={() => navigate({ tab, jobId: p.id })}/>)}{!rows.length && <StateCard>此范围内暂无岗位</StateCard>}</div>;
    }
    if (tab === "bin") {
      if (archiveId) {
        if (!archive) return <StateCard>这条流程已移出回收站。</StateCard>;
        const app = appMap.get(archive.applicationId), source = archiveSource(archive);
        return <section className="m-card m-rec-stack"><h2>{nameOf(app)}</h2><Fields items={[["岗位", positionOf(app)], ["经办人", ownerOf(app)],
          ["原阶段", source ? stageLabels[source] : undefined], ["流程状态", stageLabels[archive.sourceStage]], ["回收日期", dateLabel(archive.archivedAt)]]}/>
          <RecruitmentNarrative title="原因" text={archive.reason} />
          {!workspace.readOnly && app?.canScheduleInterview && <HoldConfirmButton label="长按复位到简历筛选" chargingLabel="按住确认" disabled={mutation.busy}
            onConfirm={async () => { await mutation.mutate("/api/recruitment-os", { action: "restore_recycled_application", id: archive.id, version: app?.version }, "已复位至简历筛选"); back(); }} />}</section>;
      }
      const rows = archives.filter(a => {
        const app = appMap.get(a.applicationId), source = archiveSource(a);
        return (archiveStage === "全部" || (archiveStage === "面试" ? source === "interview" || source === "interview_passed" : source === "screening" || source === "new"))
          && [nameOf(app), positionOf(app), ownerOf(app)].join(" ").toLowerCase().includes(archiveQuery.trim().toLowerCase());
      });
      return <div className="m-rec-stack"><SearchBox label="搜索回收流程、岗位或经办人" placeholder="流程、岗位或经办人" value={archiveQuery} onChange={setArchiveQuery}/>
        <div className="m-rec-chips">{["全部", "简历筛选", "面试"].map(s => <MobileChip key={s} active={s === archiveStage} onClick={() => setArchiveStage(s)}>{s}</MobileChip>)}</div>
        {rows.map(a => { const app = appMap.get(a.applicationId); return <RecruitmentCard avatar={false} key={a.id} id={"m-rec-bin-" + a.id} name={nameOf(app)}
          subtitle={positionOf(app) + " · " + dateLabel(a.archivedAt)} badge={<Badge>{stageLabels[a.sourceStage]}</Badge>} onClick={() => navigate({ tab, archiveId: a.id })}/>; })}
        {!rows.length && <StateCard>没有符合条件的回收流程</StateCard>}</div>;
    }
    if (applicationId) {
      if (!activeApp) return <StateCard>当前账号无法查看这份候选人申请。</StateCard>;
      const candidate = candidateMap.get(activeApp.candidateId);
      const report = selectLatestApplicationMatchReport(workspace.analyses, activeApp.id);
      const match = extractMatchDisplay(report);
      const position = applicationPosition(workspace, activeApp);
      const next = nextActions?.get(activeApp.id);
      const rounds = workspace.interviews.filter(i => i.applicationId === activeApp.id && i.status !== "cancelled").sort((a,b) => b.roundNumber-a.roundNumber);
      const round = rounds.find(item => item.id === next?.interviewId) ?? rounds[0];
      const scheduled = round?.status === "scheduled" && next?.kind === "round";
      const feedback = next?.kind === "feedback" && next.interviewId;
      const showOffer = allowed.includes("offers") && activeApp.canViewOffer !== false && (activeApp.offer || next?.kind === "offer");
      const primary = feedback ? "interview" : showOffer ? "offer" : round && next?.kind === "round" ? "interview" : "application";
      const applicationHref = recruitmentWorkspaceHref("applications", {
        applicationId, ...(next?.kind === "schedule" ? { action: "schedule-first" } : {}),
      }, candidateId);
      const interviewAction = round && <Button className="m-rec-action" variant={primary === "interview" ? "primary" : "quiet"}
        onClick={() => navigate(feedback
          ? { tab: "interviews", interviewId: feedback, applicationId, candidateId, task: "feedback" }
          : { tab: "interviews", interviewId: round.id, ...(candidateId && { candidateId, applicationId }) })}>
        {feedback ? next.label : scheduled ? "查看面试安排" : "查看面试记录"}<ChevronRight size={15} aria-hidden />
      </Button>;
      const offerAction = showOffer && <Button className="m-rec-action" variant={primary === "offer" ? "primary" : "quiet"}
        onClick={() => navigate({ tab: "offers", applicationId, candidateId })}>
        Offer 与背调<ChevronRight size={15} aria-hidden />
      </Button>;
      const applicationAction = <ButtonLink className="m-rec-action" variant={primary === "application" ? "primary" : "quiet"} href={applicationHref}>
        {next?.kind === "schedule" ? next.label : "办理候选人流程"}<ArrowUpRight size={15} aria-hidden />
      </ButtonLink>;

      return <div className="m-rec-stack m-rec-application">
        <header className="m-rec-identity">
          <ToneAvatar name={nameOf(activeApp)} compactInitials aria-hidden="true" size="lg" />
          <h3>{nameOf(activeApp)}</h3>
          <ToneBadge>{stageLabels[activeApp.stage]}</ToneBadge>
        </header>
        <ToneCard className="m-rec-current">
          {scheduled ? <>
            <h3>{round.roundName}</h3>
            <p className="m-rec-timing"><CalendarClock size={16} aria-hidden />
              <time dateTime={round.scheduledAt}>{dateLabel(round.scheduledAt)}</time>
              <span>{round.durationMinutes} 分钟</span>
            </p>
            {round.interviewers.length > 0 && <p>面试官　{round.interviewers.map(ref => interviewerName(workspace, round, ref)).join("、")}</p>}
          </> : next && <p>{next.fact}</p>}
          {primary === "interview" ? interviewAction : primary === "offer" ? offerAction : applicationAction}
        </ToneCard>
        <ToneCard className="m-rec-application-info">
          <Fields items={[["应聘岗位", positionOf(activeApp)], ["所属部门", position?.department],
            ["经办人", ownerOf(activeApp)], ["当前职位", candidate?.currentTitle]]} />
          {position && allowed.includes("jobs") && <Button className="m-rec-action" variant="quiet"
            onClick={() => navigate({ tab: "jobs", jobId: position.id })}>查看关联岗位<ChevronRight size={15} aria-hidden /></Button>}
          {primary !== "interview" && interviewAction}
          {primary !== "offer" && offerAction}
          {primary !== "application" && applicationAction}
        </ToneCard>
        {report && <ToneCard className="m-rec-stack m-rec-report">
          <div className="m-rec-section-head"><h3>最新岗位匹配评估</h3>{match && <Badge tone={match.tone}>{match.label}</Badge>}</div>
          <ReadableText text={[report.conclusion, report.summary].filter(Boolean).join("\n")} />
          {([["匹配依据", report.strengths], ["待核验", [...report.gaps, ...report.risks]]] as const).map(([label, items]) => items.length > 0 && <div className="m-tile m-rec-evidence" key={label}>
            <strong>{label}</strong><ul>{items.map((item, index) => <li key={index}><ReadableText text={item} /></li>)}</ul></div>)}
        </ToneCard>}
      </div>;
    }

    const pool = jobId ? workspace.applications.filter(app => (applications.includes(app) || app.stage === "hired" && !app.duplicateScreeningCard && candidateMap.get(app.candidateId)?.status !== "deleted") && applicationPosition(workspace, app)?.id === jobId) : applications;
    const rows = pool.filter(app => (stage === "全部" || (app.stage === "accepted" ? "Offer 跟进" : stageLabels[app.stage]) === stage)
      && [nameOf(app), positionOf(app), ownerOf(app)].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), current = Math.min(page, pages);
    return <div className="m-rec-stack">
      <div className="m-rec-filters"><SearchBox label="搜索候选人、岗位或经办人" placeholder="姓名/岗位/经办人" value={query} onChange={s => { setQuery(s); setPage(1); }}/>
        <PositionPicker value={jobId || ""} options={[...openPositions, ...(activeJob && activeJob.position.status !== "active" ? [activeJob.position] : [])]}
          onChange={id => { setPage(1); navigate({ tab, jobId: id || undefined }, true); }} />
      </div>
      <div className="m-rec-stages">
        <ToneSegmentedControl ariaLabel="候选人阶段" scrollable value={stage}
          options={stages}
          onChange={value => { setStage(value); setPage(1); }} />
      </div>
      {jobId && <div className="m-rec-job-scope">
        <strong title={activeJob?.position.title}>{activeJob ? shortPositionTitle(activeJob.position.title) : "所选岗位"}</strong>
        <span>{rows.length} 人</span>
        <MobileIconButton aria-label="清除岗位" onClick={() => { setPage(1); navigate({ tab }, true); }}>
          <X size={16} />
        </MobileIconButton>
      </div>}
      {rows.length > 0 && <ToneCard className="m-rec-candidates">
        {rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(app => {
          const report = selectLatestApplicationMatchReport(workspace.analyses, app.id);
          const match = extractMatchDisplay(report);
          const next = nextActions?.get(app.id);
          const subtitle = jobId ? next?.fact.split(" · ")[0] || "经办人 " + ownerOf(app) : shortPositionTitle(positionOf(app));
          return <MobileRowButton key={app.id} id={"m-rec-candidate-" + app.id} className="m-rec-candidate"
            onClick={() => navigate({ ...route, applicationId: app.id })}>
            <ToneAvatar name={nameOf(app)} size="md" compactInitials aria-hidden="true" />
            <span className="m-rec-candidate-copy">
              <span className="m-rec-candidate-name">
                <strong>{nameOf(app)}</strong>
                <StageBadge stage={app.stage} />
              </span>
              <span className="m-rec-candidate-meta">{subtitle}</span>
              {match && <span className="m-rec-candidate-match">岗位匹配 · {match.label}</span>}
            </span>
            <span className="sr-only">查看详情</span><ChevronRight aria-hidden size={16} />
          </MobileRowButton>;
        })}
      </ToneCard>}
      {!rows.length && <StateCard>当前没有匹配的候选人</StateCard>}
      {pages > 1 && <nav className="m-rec-section-head m-rec-pager" aria-label="候选人分页"><MobileButton disabled={current === 1} onClick={() => setPage(current-1)} size="sm" icon={<ChevronLeft size={16}/>}>上一页</MobileButton>
        <span><span>第 {current} / {pages} 页</span> <span>共 {rows.length} 人</span></span><MobileButton disabled={current === pages} onClick={() => setPage(current+1)} size="sm" icon={<ChevronRight size={16}/>}>下一页</MobileButton></nav>}
    </div>;
  }
  const refreshButton = canView && <MobileIconButton aria-label="刷新招聘数据" disabled={ws.loading || mutation.busy} onClick={refresh}><RefreshCw size={18}/></MobileIconButton>;
  return <>
    <MobileScrollShell className="m-rec-page" title="招聘管理" headerRight={refreshButton}>
      <SegmentedControl ariaLabel="招聘视图切换" options={tabs} value={tab} onChange={value => navigate({ tab: value })}/>
      <section role="tabpanel" aria-label={recruitmentTabs[tab]}>{(!detail || tab !== "mail") && content(true)}</section>
    </MobileScrollShell>
    <MobileSubpageFrame open={detail} title={title} onBack={back} headerRight={refreshButton}>
      <div className="m-os-root m-rec-page m-rec-subpage" data-candidate-profile={focusCandidate || undefined}>{detail && content()}</div>
    </MobileSubpageFrame>
  </>;
}
