"use client";

import { DateInput } from "../components/ui/DateInput";
import { ArrowRight, ArrowUpRight, CalendarDays, Clock3, Download, Mail, MailCheck, MessagesSquare, UserX, UsersRound } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useReportChoice } from "../../lib/client/useReportChoice";
import { downloadCsvFile } from "../../lib/client/downloadCsv";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DataTable } from "../components/ui/DataTable";
import { SectionHeader } from "../components/ui/SectionHeader";
import { OdometerNumber } from "../components/ui/motion/primitives";
import { beijingDate } from "./applicationNextAction";
import {
  analyticsDateRange, buildRecruitmentReport, formatAnalyticsDuration, formatConversion, prepareRecruitmentAnalytics,
  recruitmentAnalyticsCsv, recruitmentFunnelForRange, recruitmentMailResumesForRange, recruitmentScreeningRejectionForRange,
  type AnalyticsDateRange, type AnalyticsPreset, type MailResumeSummary, type RecruitmentAnalyticsReport,
} from "./recruitmentAnalyticsModel";
import { timestampMs } from "./recruitmentTime";
import type { RecruitmentView, RecruitmentWorkspace } from "./recruitmentTypes";
import "./recruitment-analytics.css";

type Navigate = (view: RecruitmentView, params?: Record<string, string>) => void;
const presets: ReadonlyArray<[AnalyticsPreset, string]> = [["7", "近 7 天"], ["30", "近 30 天"], ["90", "近 90 天"], ["year", "本年度"]];
const emptyDates: AnalyticsDateRange = { start: "", end: "" };
const updateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function useReportSource(workspace: RecruitmentWorkspace) {
  const [readAt] = useState(() => Date.now());
  const updated = timestampMs(workspace.generatedAt);
  const asOf = Number.isFinite(updated) ? updated : readAt;
  return useMemo(() => prepareRecruitmentAnalytics(workspace, asOf), [workspace, asOf]);
}

function rangeLabel({ start, end }: AnalyticsDateRange) {
  if (start && end) return start === end ? start : start + " 至 " + end;
  if (start) return start + " 起";
  return end ? "截至 " + end : "全部日期";
}

function readMeasurement(value: string) {
  return /^(\d+(?:\.\d+)?)(%| (?:天|小时|分钟|份))$/u.exec(value);
}

function rollNumber(value: string, suffix?: string) {
  return <OdometerNumber value={Number(value)} decimals={value.split(".")[1]?.length ?? 0} suffix={suffix} />;
}

function rollMeasurement(value: string) {
  const measured = readMeasurement(value);
  return measured ? rollNumber(measured[1], measured[2]) : value;
}

function useAnimatedBarReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setReady(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);
  return ready;
}

function barMotionStyle(ratio: number, index: number, ready: boolean): CSSProperties {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return {
    "--bar-scale": String(ready ? clamped : 0),
    "--bar-index": String(index),
  } as CSSProperties;
}

function FunnelRows({ funnel, mailResumes, screeningRejection }: {
  funnel: RecruitmentAnalyticsReport["funnel"];
  mailResumes?: MailResumeSummary;
  screeningRejection?: RecruitmentAnalyticsReport["screeningRejection"];
}) {
  const base = Math.max(mailResumes?.total ?? 0, ...funnel.map(stage => stage.count));
  const showMailImportRate = Boolean(mailResumes && mailResumes.source === "inbox" && mailResumes.total > 0);
  const mailImportRate = showMailImportRate && mailResumes ? mailResumes.imported / mailResumes.total : null;
  const rowOffset = mailResumes ? 1 : 0;
  const ready = useAnimatedBarReady();
  return <div className="ros-cohort-layout">
    <table className="ros-cohort-funnel">
      <caption className="sr-only">申请转化明细</caption>
      <colgroup><col/><col className="ros-cohort-count-col"/><col className="ros-cohort-rate-col"/></colgroup>
      <thead><tr><th scope="col">招聘阶段</th><th scope="col">数量</th><th scope="col">上一步转化率</th></tr></thead>
      <tbody>
        {mailResumes && <tr key="mail_resume" data-funnel-stage="mail_resume">
          <th scope="row"><div className="ros-cohort-stage">
            <span>邮箱简历</span>
            <span aria-hidden="true" className="ros-cohort-track"><i style={barMotionStyle(base ? mailResumes.total / base : 0, 0, ready)}/></span>
          </div></th>
          <td className="ros-cohort-count"><OdometerNumber value={mailResumes.total} /></td>
          <td className="ros-cohort-rate">
            {mailResumes.source === "inbox" ? "收件入口" : "邮箱来源"}
            {mailResumes.source === "inbox" && mailResumes.pending > 0 && <small>待处理 {mailResumes.pending} 份</small>}
          </td>
        </tr>}
        {funnel.map((stage, index) => <tr key={stage.id} data-funnel-stage={stage.id}>
          <th scope="row"><div className="ros-cohort-stage">
            <span>{stage.label}</span>
            <span aria-hidden="true" className="ros-cohort-track"><i style={barMotionStyle(base ? stage.count / base : 0, index + rowOffset, ready)}/></span>
          </div></th>
          <td className="ros-cohort-count"><OdometerNumber value={stage.count} /></td>
          <td className="ros-cohort-rate">{index === 0
            ? (showMailImportRate && mailResumes
              ? <>{rollMeasurement(formatConversion(mailImportRate))}<small>邮箱入库 {mailResumes.imported} 份</small></>
              : "基准")
            : rollMeasurement(formatConversion(stage.conversion))}</td>
        </tr>)}
      </tbody>
    </table>
    {screeningRejection && <div className="ros-cohort-rejection" role="group" aria-label="初筛流失" data-funnel-stage="screening_rejected">
      <div className="ros-cohort-stage">
        <span>简历不通过</span>
        <span aria-hidden="true" className="ros-cohort-track"><i style={barMotionStyle(screeningRejection.rate ?? 0, funnel.length + rowOffset, ready)} /></span>
      </div>
      <div className="ros-cohort-count"><OdometerNumber value={screeningRejection.count} /></div>
      <div className="ros-cohort-rate">{rollMeasurement(formatConversion(screeningRejection.rate))}<small>占本期申请入库</small></div>
    </div>}
  </div>;
}

export function RecruitmentFunnelSummary({ workspace, onOpen }: { workspace: RecruitmentWorkspace; onOpen: () => void }) {
  const source = useReportSource(workspace);
  const { funnel, mailResumes, screeningRejection } = useMemo(() => {
    const range = analyticsDateRange("30", source.asOf);
    return {
      funnel: recruitmentFunnelForRange(source, range),
      mailResumes: recruitmentMailResumesForRange(source, range),
      screeningRejection: recruitmentScreeningRejectionForRange(source, range),
    };
  }, [source]);
  return <section className="rw-panel ros-funnel-summary" aria-label="近 30 天招聘漏斗">
    <header className="rw-panel-title"><h3>近 30 天招聘漏斗</h3>
      <Button size="small" variant="quiet" onClick={onOpen}>查看分析<ArrowUpRight aria-hidden="true" size={14} /></Button>
    </header>
    <FunnelRows funnel={funnel} mailResumes={mailResumes} screeningRejection={screeningRejection} />
  </section>;
}

function Metric({ label, value, detail, icon, accent }: { label: string; value: string; detail: string; icon: ReactNode; accent: "performance" | "risk" | "complete" | "active" | "evidence" }) {
  const measured = readMeasurement(value);
  return <div className="ros-report-metric" data-workflow-accent={accent} data-measured={Boolean(measured)}>
    <dt>{label}{icon}</dt>
    <dd className="ros-report-metric__value">{measured ? <>{rollNumber(measured[1])}<small>{measured[2].trim()}</small></> : value}</dd>
    <dd className="ros-report-metric__detail">{detail}</dd>
  </div>;
}

function StageDurations({ durations }: { durations: RecruitmentAnalyticsReport["durations"] }) {
  const [definitions, setDefinitions] = useState(false);
  const longest = Math.max(...durations.map(row => row.medianHours ?? 0));
  const ready = useAnimatedBarReady();
  return <section className="ros-report-panel">
    <header className="ros-durations-heading"><h3>阶段耗时</h3>
      <Button size="small" variant="quiet" aria-expanded={definitions} onClick={()=>setDefinitions(!definitions)}>计算口径</Button>
    </header>
    <dl className="ros-report-durations">{durations.map((row, index) => <div key={row.id} data-duration-stage={row.id}>
      <dt>{row.label}{row.samples > 0 && <small> · {row.samples} {row.unit}</small>}</dt>
      <dd className="ros-report-durations__value">{rollMeasurement(formatAnalyticsDuration(row.medianHours))}</dd>
      {row.samples > 0 && <dd className="ros-report-durations__track" aria-hidden="true"><i style={barMotionStyle(longest && row.medianHours ? row.medianHours / longest : 0, index, ready)} /></dd>}
      {definitions && <dd className="ros-report-durations__note">{row.definition}</dd>}
    </div>)}</dl>
  </section>;
}

function PositionEfficiency({ rows, navigate }: { rows: RecruitmentAnalyticsReport["positions"]; navigate: Navigate }) {
  return <section className="ros-report-panel ros-report-positions">
    <header><div><h3>岗位招聘效率</h3></div>
      <Button size="small" variant="quiet" onClick={() => navigate("jobs")}>查看岗位<ArrowRight aria-hidden="true" size={15} /></Button>
    </header>
    <DataTable caption={<span className="sr-only">岗位招聘效率明细</span>} mobileLayout="card-stack" rows={rows} getRowKey={row => row.key}
      emptyMessage="所选期间没有可查看的岗位申请。" columns={[
        { key: "position", header: "岗位", render: row => <div className="ros-report-position-name">
          {row.positionId ? <Button size="small" variant="quiet" onClick={() => navigate("jobs", { jobId: row.positionId })}>{row.title}<ArrowUpRight size={14} aria-hidden="true" /></Button> : <b>{row.title}</b>}
          {(row.organization || row.recruitmentStartDate) && <small>{[row.organization, row.recruitmentStartDate ? `始于 ${row.recruitmentStartDate}` : ""].filter(Boolean).join(" · ")}</small>}
        </div> },
        { key: "mailResumes", header: "邮箱简历", align: "right", render: row => row.mailResumes },
        { key: "applications", header: "入库申请", align: "right", render: row => row.applications },
        { key: "screeningRejections", header: "简历不通过", align: "right", render: row => row.screeningRejections },
        { key: "screeningRejectionRate", header: "简历不通过率", align: "right", render: row => formatConversion(row.screeningRejections / row.applications) },
        { key: "interviews", header: "进入面试", align: "right", render: row => row.interviews },
        { key: "conversion", header: "面试转化率", align: "right", render: row => formatConversion(row.interviews / row.applications) },
        { key: "hired", header: "实际入职", align: "right", render: row => row.hires },
        { key: "completionCycle", header: "任务完成周期", align: "right", render: row => formatAnalyticsDuration(row.completionCycle.medianHours) },
      ]} />
  </section>;
}

export function RecruitmentAnalytics({ workspace, navigate }: { workspace: RecruitmentWorkspace; navigate: Navigate }) {
  const [savedPreset,setPreset] = useReportChoice("recruitmentDatePreset");
  const preset:AnalyticsPreset | "custom" = savedPreset==="7" || savedPreset==="90" || savedPreset==="year" || savedPreset==="custom" ? savedPreset : "30";
  const [storedDates,rememberDates] = useReportChoice("recruitmentCustomDates");
  const custom = useMemo<AnalyticsDateRange | null>(() => {
    if (!storedDates) return null;
    const params = new URLSearchParams(storedDates);
    return {start:params.get("start") || "",end:params.get("end") || ""};
  },[storedDates]);
  const setCustom=(dates:AnalyticsDateRange)=>rememberDates(new URLSearchParams({start:dates.start,end:dates.end}).toString());
  const source = useReportSource(workspace);
  const { asOf } = source;
  const [selectedPosition,setSelectedPosition]=useReportChoice("recruitmentPosition");
  const position=source.choices.some(item=>item.key===selectedPosition) ? selectedPosition : "";
  const range = useMemo(() => preset === "custom" ? custom ?? emptyDates : analyticsDateRange(preset, asOf), [preset, custom, asOf]);
  const invalidRange = Boolean(range.start && range.end && range.start > range.end);
  const report = useMemo(() => buildRecruitmentReport(source, range, position), [source, range, position]);
  const [base, interview] = report.funnel;
  const offers = report.offerAcceptance;
  const feedback = report.durations[2];
  const exportReport = () => downloadCsvFile(recruitmentAnalyticsCsv(report),
    `招聘数据分析_${range.start || "不限"}_${range.end || beijingDate(asOf)}.csv`);

  return <section className="ros-page ros-analytics-report">
    <SectionHeader className="ros-page-title ros-report-heading" title="招聘数据分析"
      actions={<Button icon={<Download size={16} />} onClick={exportReport} disabled={invalidRange}>导出分析</Button>} />
    <div className="ros-report-filter">
      {(source.choices.length>1 || position) && <label className="ros-report-role-filter"><span>岗位范围</span>
        <ChoiceSelect compact aria-label="分析岗位" placeholder="全部岗位" value={position} onValueChange={setSelectedPosition}
          options={[{value:"",label:"全部岗位"},...source.choices.map(item=>({value:item.key,label:item.title,detail:item.organization}))]}/>
      </label>}
      <div className="ros-report-preset" role="group" aria-label="分析时间范围">
        {presets.map(([id, label]) => <Button key={id} variant="quiet" size="small" aria-pressed={preset === id} onClick={() => setPreset(id)}>{label}</Button>)}
        <Button size="small" variant="secondary" icon={<CalendarDays size={15} />} aria-pressed={preset === "custom"}
          onClick={() => { if (!custom) setCustom(range); setPreset("custom"); }}>自定义日期</Button>
      </div>
      <small>{Number.isFinite(timestampMs(workspace.generatedAt)) ? "数据更新于 " : "读取于 "}<time dateTime={new Date(asOf).toISOString()}>{updateFormatter.format(asOf)}</time></small>
    </div>
    {preset === "custom" && <div className="ros-report-dates" role="group" aria-label="自定义申请日期">
      <label>开始日期<DateInput type="date" max={range.end || undefined} value={range.start} aria-invalid={invalidRange}
        onValueChange={dateValue => setCustom({ ...range, start: dateValue })} /></label>
      <label>结束日期<DateInput type="date" min={range.start || undefined} value={range.end} aria-invalid={invalidRange}
        onValueChange={dateValue => setCustom({ ...range, end: dateValue })} /></label>
      {(range.start || range.end) && <Button size="small" variant="quiet" onClick={() => setCustom(emptyDates)}>清除日期范围</Button>}
    </div>}
    {invalidRange ? <p role="alert" className="ros-report-empty">结束日期应当等于或晚于开始日期。</p> : <>
      <dl className="ros-report-kpis" aria-label="招聘效率指标">
        <Metric accent="active" label="邮箱简历数" value={`${report.mailResumes.total} 份`} detail={report.mailResumes.source === "inbox" ? `${position ? "已关联本岗位 · " : ""}已入库 ${report.mailResumes.imported} 份 · 待处理 ${report.mailResumes.pending} 份` : `来自招聘邮箱的入库申请 / 共 ${base.count} 份`} icon={<Mail size={16} aria-hidden="true" />} />
        <Metric accent="risk" label="简历不通过率" value={formatConversion(report.screeningRejection.rate)} detail={`${report.screeningRejection.count} 份简历不通过 / ${base.count} 份申请`} icon={<UserX size={16} aria-hidden="true" />} />
        <Metric accent="performance" label="面试转化率" value={formatConversion(interview.conversion)} detail={`${interview.count} 份进入面试 / ${base.count} 份申请`} icon={<UsersRound size={16} aria-hidden="true" />} />
        <Metric accent="complete" label="录用通知书接受率" value={formatConversion(offers.sent ? offers.accepted / offers.sent : null)} detail={`${offers.sent} 份申请有发放记录，${offers.accepted} 份已接受`} icon={<MailCheck size={16} aria-hidden="true" />} />
        <Metric accent="active" label="任务完成周期" value={formatAnalyticsDuration(report.completionCycle.medianHours)}
          detail={report.completionCycle.samples ? `${report.completionCycle.samples} 份已入职申请` : "暂无已入职闭环样本"}
          icon={<Clock3 size={16} aria-hidden="true" />} />
        <Metric accent="evidence" label="面试反馈中位数" value={formatAnalyticsDuration(feedback.medianHours)} detail={`${feedback.samples} 场面试`} icon={<MessagesSquare size={16} aria-hidden="true" />} />
      </dl>
      <div className="ros-report-charts">
        <section className="ros-report-panel ros-report-conversion">
          <header><h3>招聘转化漏斗</h3><p>{rangeLabel(range)} · 邮箱简历 {report.mailResumes.total} 份 · 本期入库 {base.count} 份
            {report.previousIntake && <span> · 此前 {report.previousIntake.days} 天入库 {report.previousIntake.count} 份</span>}</p></header>
          <FunnelRows funnel={report.funnel} mailResumes={report.mailResumes} screeningRejection={report.screeningRejection} />
          {!base.count && <p className="ros-report-empty">所选期间暂无申请记录。</p>}
        </section>
        <StageDurations durations={report.durations} />
      </div>
      <PositionEfficiency rows={report.positions} navigate={navigate} />
    </>}
  </section>;
}
