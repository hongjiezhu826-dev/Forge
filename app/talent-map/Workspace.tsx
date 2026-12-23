"use client";
import { ReadableText } from "../components/ui/ReadableText";
import {RoleStandardSummary} from "../qualification/RoleStandardSummary";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Target,
} from "lucide-react";
import type { MapSide } from "../../db/talentMap/relationship";
import type { Overview } from "../../db/talentMap/overview";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { NewDevelopmentAction } from "./NewDevelopmentAction";
import { NewDepartmentReviewPeriod } from "./NewDepartmentReviewPeriod";
import { DepartmentReviewTasks } from "./DepartmentReviewTasks";
import { useSectionNavigation } from "../navigation/sectionNavigation";
import { Button } from "../components/ui/Button";
import { employeeArchiveHref } from "../admin/employees/archiveLocation";
import { TabLink, Tabs } from "../components/ui/Tabs";
import { mapFetch, message } from "./client";
import { BenchmarkDialog } from "./BenchmarkForm";
import { RoleSetup } from "./RoleSetup";
import { InternalPanel, InternalPersonalActions } from "./InternalPanel";
import { SourcingPanel } from "./SourcingPanel";
import { Handoffs, MySourcingTasks } from "./Handoffs";
import { AtlasOverview } from "./AtlasOverview";
import { isSuccessionTask, successionTasks } from "./SuccessionBench";
import { MapDialogWorkspace, MapRecordDialog } from "./MapRecordDialog";
import { TalentAnalysisWorkspace } from "./TalentAnalysisWorkspace";
import { NineBoxWorkspace } from "./NineBoxWorkspace";
import {
  currentMapTab,
  closeMapRecord,
  mapRecord,
  mapTabHref,
  mapTabs,
  type MapTab,
  openRecord,
  selectMapTab,
  selectMapItem,
  updateMapLocation,
  useMapLocation,
} from "./atlasLocation";

function useOverview(side:MapSide, period:string, revision:number, deletionRevision:number, enabled:boolean, successionOnly=false) {
  const [result,setResult] = useState<{period:string;successionOnly:boolean;deletionRevision:number;data?:Overview;error?:string}>();
  useEffect(()=>{
    if (!enabled) return;
    const controller = new AbortController();
    const params = new URLSearchParams({side});
    if (period) params.set("period",period);
    if (successionOnly) params.set("view","succession-overview");
    mapFetch<Overview>("/api/talent-map?"+params,undefined,controller.signal).then(data=>{
      if(!controller.signal.aborted) setResult({period,successionOnly,deletionRevision,data});
    }).catch(e=>{if(!controller.signal.aborted) setResult({period,successionOnly,deletionRevision,error:message(e)});});
    return ()=>controller.abort();
  },[side,period,revision,deletionRevision,enabled,successionOnly]);
  return result?.period===period && result.successionOnly===successionOnly && result.deletionRevision===deletionRevision ? result : undefined;
}

function RoleRequirements({role,label}:{role:Overview["roles"][number];label:string}) {
  if(!role.standard && !role.qualificationStandard) return null;
  return <div className="tm-role-references">
    {role.standard && <details className="tm-record-standard"><summary tabIndex={0}>{label}</summary><ReadableText text={role.standard} /></details>}
    {role.qualificationStandard && <details className="tm-record-standard"><summary tabIndex={0}>任职资格标准</summary><RoleStandardSummary standard={role.qualificationStandard}/></details>}
  </div>;
}

export function TalentWorkspace({ initialSearch, archiveEmployeeId }: { initialSearch: string; archiveEmployeeId: string | null }) {
  const query = useMapLocation(initialSearch);
  const tab = currentMapTab(query);
  const directStandard = query.get("panel") === "setup" ? query.get("standardId") || "" : "";
  const [setupStandard, setSetupStandard] = useState(directStandard);
  if (directStandard && directStandard !== setupStandard) setSetupStandard(directStandard);
  useEffect(() => {
    if (directStandard) updateMapLocation({ panel: "", standardId: "" }, true);
  }, [directStandard]);
  const standardId = directStandard || setupStandard;
  const record = mapRecord(query) ?? (standardId ? new URLSearchParams({ view: "setup" }) : null);
  const overlay = Boolean(record && (query.has("panel") || standardId));
  const recordView = record?.get("view");
  useSectionNavigation("/talent-map", value => {
    const target = mapTabs.find(item => item.id === value);
    if (target) selectMapTab(target.id);
  });
  const analysis = tab === "grid" || tab === "skills";
  const internal = tab !== "external" && !(tab === "actions" && recordView === "external");
  const side: MapSide = internal ? "internal" : "external";
  const view = query.get("view") ?? "overview",
    roleId = record?.get("roleId") || query.get("roleId") || "",
    period = recordView === "internal" ? record?.get("period") ?? "" : "";
  const independentGrid = tab === "grid" && (!record || overlay);
  const [revision, setRevision] = useState(0);
  const [deletionRevision, setDeletionRevision] = useState(0);
  const [companyTarget, setCompanyTarget] = useState<{position:string;name?:string;withContact?:boolean}>();
  const openCompany = (position:string,name?:string,withContact?:boolean) => setCompanyTarget({position,name,withContact});
  const [sourceNotice,setSourceNotice]=useState("");
  useEffect(()=>{
    if(!sourceNotice)return;
    const clear=window.setTimeout(()=>setSourceNotice(""),4500);
    return ()=>window.clearTimeout(clear);
  },[sourceNotice]);
  useEffect(() => {
    const close = () => { setCompanyTarget(undefined); setSetupStandard(""); };
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);
  const successionOnly = tab === "internal" && (!record || (overlay && recordView === "setup"));
  const internalOverview = useOverview("internal",period,revision,deletionRevision,!independentGrid || Boolean(record),successionOnly);
  const externalOverview = useOverview("external","",revision,deletionRevision,!internal || recordView==="external");
  const current = internal ? internalOverview : externalOverview;
  const data = current?.data;
  const error = current?.error;
  const canDispatchReview = internalOverview?.data?.canConfigure;
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  function onRoleDeleted(id: string) {
    setDeletionRevision(n => n + 1);
    if (window.location.pathname !== "/talent-map") return;
    const location = new URLSearchParams(window.location.search);
    const activeTab = currentMapTab(location);
    if (location.toString() !== query.toString()) {
      const selected = mapRecord(location)?.get("roleId") || (activeTab === "skills" && location.get("roleId")) || location.get("focus");
      if (selected && selected !== id) return;
      if (!selected && (activeTab !== tab || location.get("organizationPosition") !== query.get("organizationPosition"))) return;
    }
    const fields = { focus: "", roleId: "" };
    if (activeTab === "skills") updateMapLocation({ ...fields, skillEmployee: "" }, true);
    else if (activeTab === "external") updateMapLocation({ ...fields, view: "external", organizationPosition: "", benchmark: "",
      companyId: "", leadId: "", sourceDetail: "" }, true);
    else if (activeTab === "internal") updateMapLocation({ ...fields, organizationPosition: "" }, true);
  }
  useEffect(()=>{
    if(internal) return;
    window.addEventListener("focus",refresh);
    return ()=>window.removeEventListener("focus",refresh);
  },[internal,refresh]);
  const role = data?.roles.find((r) => r.id === roleId);
  const employeeId = record?.get("employeeId") ?? query.get("employeeId") ?? undefined,
    periodId = record?.get("periodId") ?? query.get("periodId") ?? undefined;
  const companyId = record?.get("companyId") ?? undefined,
    leadId = record?.get("leadId") ?? undefined,
    positionId = record?.get("positionId") ?? undefined;
  const detail = recordView === "internal" || recordView === "external";
  const archiveHref = !overlay && detail && internal && employeeId && employeeId === archiveEmployeeId && query.get("from") === "employees"
    ? employeeArchiveHref(employeeId, query.get("archiveQ") || "", Number(query.get("archivePage")))
    : null;
  const entry = record?.get("entry") ?? "";
  const sourceDialog = overlay && recordView === "external";
  const internalDialog = overlay && recordView === "internal";
  const registering = sourceDialog && entry === "lead";
  const legacyCompany = !internal && entry === "company" && (recordView === "setup" || detail);
  const targetId = !internal && (companyTarget?.position || (legacyCompany ? positionId || role?.orgPositionId : ""));
  const targetRole = targetId ? data?.roles.find(r => r.orgPositionId === targetId) : undefined;
  const targetTitle = targetRole?.title ?? data?.directory?.positions.find(p => p.id === targetId)?.name;
  const closeCompany = () => {
    setCompanyTarget(undefined);
    if (overlay && legacyCompany) closeMapRecord();
    else if (legacyCompany) {
      updateMapLocation(view === "setup" ? { view: "", positionId: "", entry: "", organizationPosition: positionId } : { entry: "" }, true);
    }
  };
  const closeSetup = () => {
    if (standardId) setSetupStandard("");
    else closeMapRecord();
  };
  const savedRole = (id: string) => {
    refresh();
    if (overlay) {
      if (internal) closeSetup();
      else {
        setSetupStandard("");
        updateMapLocation({ panel: "", standardId: "", recordPositionId: "", focus: id, organizationPosition: "", layout: "", channel: "", sourceDetail: "" }, true);
      }
    } else openRecord("overview", id);
  };
  const successionTask = recordView === "internal" && isSuccessionTask(entry) ? entry : undefined;
  const recordContent = !data ? error ? <div className="tm-record-feedback"><p role="alert">{error}</p>
    <Button size="small" onClick={refresh}>重新加载</Button></div> : <p role="status">正在读取岗位资料…</p> : recordView === "setup" && !legacyCompany ? (
    data.canConfigure ? <RoleSetup key={positionId || standardId} embedded={overlay} roles={data.roles} username={data.username}
      initialPositionId={positionId} initialStandardId={standardId} onSaved={savedRole} onCancel={closeSetup}/> : <p role="status">当前账号无权设置关键岗位。</p>
  ) : detail && role ? (
<>
            {!overlay && <Button size="small" variant="quiet" type="button" className="tm-back" onClick={closeMapRecord}><ArrowLeft size={15}/> 岗位总览</Button>}
            {!overlay && <header className="tm-role-head">
              <span className="atlas-detail-marker">
                <BriefcaseBusiness size={21} />
              </span>
              <div>
                <p>
                  {role.centerName} / {role.departmentName}
                </p>
                <h2>{role.title}</h2>
              </div>
            </header>}
            {recordView==="internal" && <RoleRequirements role={role} label="关键岗位要求"/>}
            {recordView === "internal" && role.internal ? (
              <InternalPanel
                roleId={role.id}
                roleTitle={role.title}
                organization={[role.centerName,role.departmentName].filter(Boolean).join(" / ")}
                task={successionTask}
                employeeOnly={overlay && Boolean(employeeId)}
                initialPeriodId={periodId}
                initialRange={record?.get("period") || period || undefined}
                initialEmployeeId={employeeId}
                onChange={refresh}
                onTaskSaved={op=>setSourceNotice(op==="action" ? "发展行动已保存。" : op==="nominate" ? "继任提名已保存。" : "盘点记录已更新。")}
              />
            ) : recordView === "external" && role.external ? (
              <SourcingPanel
                key={JSON.stringify([role.id, companyId, leadId, entry, record?.get("source")])}
                roleId={role.id}
                username={data.username}
                readOnly={!role.externalManage}
                onAddCompany={() => openCompany(role.orgPositionId)}
                initialCompanyId={companyId}
                initialLeadId={leadId}
                entry={entry}
                initialSource={record?.get("source") ?? ""}
                embedded={sourceDialog}
                registrationOnly={registering}
                onRegistered={registering ? ()=>{
                  if(new URLSearchParams(window.location.search).toString()===query.toString())closeMapRecord();
                  setSourceNotice("寻访人选已登记。");
                } : undefined}
                onChange={refresh}
              />
            ) : (
              <p>当前账号无权查看此资料。</p>
            )}
            {!registering && ((recordView === "internal" && role.internalManage) ||
              (recordView === "external" && role.externalManage)) && (
              <Handoffs
                key={role.id + recordView}
                roleId={role.id}
                onChange={refresh}
                side={recordView === "external" ? "external" : "internal"}
              />
            )}
            {recordView==="external" && !registering && <RoleRequirements role={role} label="岗位要求"/>}
          </>
  ) : <p role="status">该记录不存在或不在当前授权范围。</p>;
  return (
    <MapDialogWorkspace><TalentPageShell module="talent" className="tm-shell tm-atlas-shell tc-map-page"
      actions={
        data?.canConfigure && (
          <Button
            variant="primary"
            icon={<Target size={16} />}
            onClick={() => openRecord("setup")}
          >
            关键岗位设置
          </Button>
        )
      }
      tabs={
        <div className="atlas-page-nav">
          <Tabs
            className="ui-tabs--underline atlas-main-tabs"
            label="人才地图分页"
            value={tab}
            onValueChange={value => selectMapTab(value as MapTab)}
          >
            {mapTabs.map(item => (
              <TabLink key={item.id} id={"talent-tab-" + item.id} controls="talent-map-panel"
                value={item.id} href={mapTabHref(item.id, query)} localActivation
                onClick={event => {
                  if (item.id === tab && (detail || view === "setup") && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault();
                    selectMapTab(item.id);
                  }
                }}>{item.label}</TabLink>
            ))}
          </Tabs>
        </div>
      }
    >
      <div id="talent-map-panel" role="tabpanel" aria-labelledby={"talent-tab-" + tab}>
        {sourceNotice && <p className="tm-source-notice" role="status">{sourceNotice}</p>}
        {archiveHref && <a className="tm-back" href={archiveHref + "#employee-reviews"}><ArrowLeft size={15} /> 返回员工档案</a>}
        {error && !independentGrid && (
          <p className="tm-error" role="alert">
            {error}{" "}
            <Button size="small" variant="quiet" type="button" onClick={refresh}>
              重新加载
            </Button>
            {period && (
              <Button size="small" variant="quiet"
                type="button"
                onClick={() => updateMapLocation({ period: "" })}
              >
                返回默认期间
              </Button>
            )}
          </p>
        )}
        {view === "actions" ? (
          <div className="tm-action-dashboard">

            <DepartmentReviewTasks refreshKey={revision} periodId={query.get("reviewPeriod") ?? ""}
              onNew={canDispatchReview ? () => selectMapItem("entry", "new-period") : undefined} />
            <InternalPersonalActions refreshKey={revision} onChange={refresh}/>
            <MySourcingTasks refreshKey={revision}/>
            {query.get("entry")==="new-period" && !record && canDispatchReview &&
              <NewDepartmentReviewPeriod onClose={()=>selectMapItem("entry","")} onCreated={()=>{
                selectMapItem("entry","");
                setSourceNotice("部门盘点评分待办已发送。");
                refresh();
              }}/>}
            {query.get("entry")==="new-action" && !record && internalOverview?.data && <NewDevelopmentAction data={internalOverview.data}/>}
          </div>
        ) : independentGrid ? <NineBoxWorkspace revision={revision}/> : !data ? (
          !error && (
            <p role="status" className="atlas-message">
              正在载入岗位…
            </p>
          )
        ) : record && !overlay && !legacyCompany ? recordContent
        : analysis ? (
          <TalentAnalysisWorkspace data={data} query={query} onChange={refresh} onRoleDeleted={onRoleDeleted}/>
        ) : (
          <AtlasOverview side={side} data={data} query={query} revision={revision} onAddCompany={openCompany}
            onSuccessionChange={refresh} onRoleDeleted={onRoleDeleted}/>
        )}
        {overlay && !legacyCompany && (
          <MapRecordDialog title={recordView==="setup" ? "关键岗位设置" : recordView==="internal" ? successionTask ? successionTasks[successionTask] : "内部盘点记录" : registering?"登记寻访人选":"外部寻访记录"}
            icon={(sourceDialog || internalDialog) && <BriefcaseBusiness size={20} strokeWidth={1.8}/>}
            className={sourceDialog ? "tm-record-dialog--sourcing" : internalDialog ? "tm-record-dialog--internal" : undefined}
            context={(sourceDialog || internalDialog) && role && <><strong>{role.title}</strong><span>{[role.centerName, role.departmentName].filter(Boolean).join(" / ")}</span></>}
            onClose={recordView === "setup" ? closeSetup : closeMapRecord}>
            {recordContent}
          </MapRecordDialog>
        )}
        {targetId && targetTitle && <BenchmarkDialog key={targetId + (companyTarget?.name || "")} positionId={targetId} title={targetTitle} roleId={targetRole?.id} existingCompany={companyTarget?.name}
          withContact={companyTarget?.withContact}
          onClose={closeCompany} onSaved={(id, company) => {
            refresh();
            if(companyTarget?.withContact) setSourceNotice("对标公司与联系人已保存。");
            if (registering && company) openRecord("external", roleId, {companyId:company, entry:"lead", source:record?.get("source") || undefined});
            else if (detail && company && overlay) openRecord("external",roleId,{companyId:company});
            else if (detail && company) updateMapLocation({ companyId: company, leadId: "", entry: "", source: "" }, true);
            else if (company) {
              const expanded = new Set((query.get("open") || "").split(",").filter(Boolean));
              expanded.add("companies");
              updateMapLocation({ open: [...expanded].join(","), benchmark: company }, true);
            } else updateMapLocation({ focus: id, organizationPosition: targetId }, true);
          }} />}
      </div>
    </TalentPageShell></MapDialogWorkspace>
  );
}
