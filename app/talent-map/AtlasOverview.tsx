"use client";
import type { ReactNode } from "react";
import { SplitPaneWorkspace } from "../components/ui/SplitPaneWorkspace";
import { ChevronRight, Search, SlidersHorizontal, Map as MapIcon } from "lucide-react";
import type { MapSide } from "../../db/talentMap/relationship";
import type { Overview } from "../../db/talentMap/overview";
import { Pagination } from "../components/ui/Pagination";
import {
  openRecord,
  updateMapLocation,
} from "./atlasLocation";
import { RoleAtlas, type AtlasRole } from "./RoleAtlas";
import { DirectoryAtlas } from "./DirectoryAtlas";
import { OrganizationScopePicker, organizationRows, allOrganizations, type OrganizationChoice } from "./OrganizationScopePicker";
import { MapSummary } from "./MapSummary";
import { riskLabels, roleRisk, rosterViewLabels, successionLists, type Risk, type RosterView } from "./successionMetrics";
import { SuccessionMetricList } from "./SuccessionMetricList";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { StatusTag } from "../components/ui/StatusTag";

export function groupRolesByDepartment(roles: AtlasRole[]) {
  const departments = new Map<string, { name: string; roles: AtlasRole[] }>();
  for (const role of roles) {
    const department = departments.get(role.departmentId);
    if (department) department.roles.push(role);
    else departments.set(role.departmentId, { name: role.departmentName || "未分配部门", roles: [role] });
  }
  return departments;
}

export function DepartmentRoleGroups({ roles, renderRole }: { roles: AtlasRole[]; renderRole: (role: AtlasRole) => ReactNode }) {
  return <div className="tc-role-groups">
    {Array.from(groupRolesByDepartment(roles), ([id, department]) => <details key={id} aria-label={department.name} open>
      <summary><span><ChevronRight size={14} aria-hidden="true" />{department.name}</span><small>{department.roles.length} 个岗位</small></summary>
      <ul>{department.roles.map(role => <li key={role.id}>{renderRole(role)}</li>)}</ul>
    </details>)}
  </div>;
}

function CenterRoleGroups({ roles, renderRole }: { roles: AtlasRole[]; renderRole: (role: AtlasRole) => ReactNode }) {
  const centers = new Map<string, { name: string; roles: AtlasRole[] }>();
  for (const role of roles) {
    const center = centers.get(role.centerId);
    if (center) center.roles.push(role);
    else centers.set(role.centerId, { name: role.centerName || "未分配中心", roles: [role] });
  }
  return <div className="tc-role-groups">
    {Array.from(centers, ([id, center]) => <details key={id} className="tc-role-center" aria-label={center.name} open>
      <summary><span><ChevronRight size={14} aria-hidden="true" />{center.name}</span><small>{center.roles.length} 个岗位</small></summary>
      <DepartmentRoleGroups roles={center.roles} renderRole={renderRole} />
    </details>)}
  </div>;
}

export function AtlasOverview({
  side,
  data,
  query,
  revision,
  onAddCompany,
  onSuccessionChange,
  onRoleDeleted,
}: {
  revision: number;
  onAddCompany: (positionId: string, existingCompany?:string, withContact?:boolean) => void;
  onSuccessionChange?: () => void;
  onRoleDeleted: (id: string) => void;
  side: MapSide;
  data: Overview;
  query: URLSearchParams;
}) {
  const { roles, directory } = data;
  const orgPosition = query.get("organizationPosition") || "";
  if (side === "external") {
    const selected = roles.find(role => role.id === query.get("focus"))
      ?? roles.find(role => role.id === query.get("roleId"))
      ?? roles.find(role => role.orgPositionId === orgPosition)
      ?? (roles.length === 1 ? roles[0] : undefined);
    const choose = (roleId: string) => updateMapLocation({ view: "external", focus: roleId, roleId: "", organizationPosition: "",
      center: "", department: "", q: "", layout: "", page: "", open: "", benchmark: "", channel: "", leadState: "", sourceDetail: "" });
    const rolePicker = roles.length > 1 && <ChoiceSelect aria-label="选择寻访关键岗位" placeholder="选择关键岗位" searchable searchPlaceholder="搜索岗位、中心或部门" value={selected?.id || ""}
      options={roles.map(role => ({ value: role.id, label: role.title, detail: [role.centerName, role.departmentName].filter(Boolean).join(" / ") }))}
      onValueChange={choose}/>;
    if (!selected) return <section className="tm-external-guide" aria-labelledby="tm-external-guide-title">
      <span className="tm-external-guide-icon"><MapIcon size={24} aria-hidden="true"/></span>
      <h2 id="tm-external-guide-title">{roles.length ? "选择要寻访的关键岗位" : "外部寻访地图"}</h2>
      {!roles.length && <p>当前范围暂无关键岗位。</p>}
      {rolePicker || (data.canConfigure && <Button variant="primary" onClick={() => openRecord("setup")}>选择关键岗位</Button>)}
    </section>;
    return <RoleAtlas key={side+selected.id} role={selected} side={side} revision={revision} toolbar={rolePicker}
      onAddCompany={onAddCompany} canConfigure={data.canConfigure} onSuccessionChange={onSuccessionChange} onRoleDeleted={() => onRoleDeleted(selected.id)}/>;
  }

  const requestedView = query.get("rosterView");
  const rosterView = requestedView && Object.hasOwn(rosterViewLabels, requestedView) ? requestedView as RosterView : undefined;
  const pageParam = Math.max(1, Math.floor(Number(query.get("page")) || 1));
  const lists = successionLists(roles);
  const selectView = (view: RosterView | undefined) => updateMapLocation({ tab: "internal", rosterView: view, page: "" });
  const summary = <MapSummary lists={lists} view={rosterView} onSelect={selectView} />;
  if (rosterView) {
    const roleTarget = (role: AtlasRole) => ({
      tab: "internal", focus: role.id, rosterView: "", center: "", department: "", organizationPosition: "", q: "", risk: "", page: "",
    });
    return <>{summary}<SuccessionMetricList view={rosterView} lists={lists} page={pageParam}
      onPageChange={n => updateMapLocation({ tab: "internal", page: String(n) })} onClose={() => selectView(undefined)}
      roleHref={role => {
        const destination = new URLSearchParams(query);
        for (const [key, value] of Object.entries(roleTarget(role))) {
          if (value) destination.set(key, value);
          else destination.delete(key);
        }
        return "/talent-map?" + destination;
      }}
      onOpenRole={role => updateMapLocation(roleTarget(role))} /></>;
  }

  const center = query.get("center") || "", department = query.get("department") || "", search = query.get("q") || "", risk = query.get("risk") || "";
  const term = search.trim().toLocaleLowerCase();
  const inScope = (centerId: string, departmentId: string) => (!center || centerId === center) && (!department || departmentId === department);
  const change = (choice: OrganizationChoice) => updateMapLocation({ center: choice.center, department: choice.department, organizationPosition: choice.position,
    focus: choice.role, page: "", q: "", risk: "", open: "", benchmark: "", channel: "", leadState: "", sourceDetail: "" });
  const filtering = Boolean(center || department || search || orgPosition || risk);
  const clear = <Button size="small" variant="quiet" className="tm-clear-scope" onClick={() => change(allOrganizations)}>清除筛选</Button>;
  if (roles.length) {
    const visible = roles.filter(role => inScope(role.centerId, role.departmentId) && (!risk || roleRisk(role) === risk)
      && [role.title, role.centerName, role.departmentName].join(" ").toLocaleLowerCase().includes(term));
    const focused = visible.find(role => role.id === query.get("focus"))
      ?? (orgPosition ? visible.find(role => role.orgPositionId === orgPosition) : visible[0]);
    const pageSize = 12;
    const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
    const page = query.has("page") ? Math.min(pageParam, pageCount)
      : Math.max(1, Math.ceil((visible.findIndex(role => role.id === focused?.id) + 1) / pageSize));
    return <>{summary}
      <SplitPaneWorkspace className="tc-succession-layout" sidebar={
      <aside className="tc-role-panel" aria-label="关键岗位目录">
        <header><div className="tc-role-title"><h3>关键岗位</h3><span>{roles.length}</span></div>
          {data.canConfigure && <Button size="small" variant="secondary" icon={<SlidersHorizontal size={14}/>} onClick={()=>openRecord("setup")}>管理</Button>}
        </header>
        <label className="tc-role-search"><Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="搜索关键岗位" placeholder="搜索岗位、中心或部门" value={search}
            onChange={event=>updateMapLocation({q:event.target.value,page:""},true)}/>
        </label>
        <ChoiceSelect
          compact
          className="tc-role-filter"
          aria-label="按风险筛选岗位"
          placeholder="全部风险"
          value={risk}
          options={[{ value: "", label: "全部风险" }, ...(Object.keys(riskLabels) as Risk[]).map(key => ({ value: key, label: riskLabels[key] }))]}
          onValueChange={next => updateMapLocation({ risk: next, focus: "", organizationPosition: "", page: "" })}
        />
        <CenterRoleGroups roles={visible.slice((page-1)*pageSize,page*pageSize)} renderRole={r=>{
          const roleStatus=roleRisk(r);
          return <Button size="small" variant="quiet" className="tc-role-choice tc-succession-role" aria-pressed={focused?.id===r.id}
            onClick={()=>updateMapLocation({tab:"internal",focus:r.id,organizationPosition:"",open:""})}>
            <span className="tc-succession-role-copy"><strong>{r.title}</strong>
              {r.successionRoster && <small>成熟后备 {r.successionRoster.successors} 人 · 高潜 {r.successionRoster.highPotential} 人</small>}
            </span>
            <StatusTag status={roleStatus==="high" ? "danger" : roleStatus==="warn" ? "warning" : roleStatus==="ok" ? "success" : "neutral"}>
              {riskLabels[roleStatus]}
            </StatusTag>
          </Button>;
        }}/>
        {pageCount > 1 && <Pagination label="关键岗位分页" total={visible.length} page={page} pageCount={pageCount}
          onPageChange={n=>updateMapLocation({page:String(n),focus:visible[(n-1)*pageSize]?.id})}/>}
        {!visible.length && <p className="tc-role-directory-note">没有符合筛选条件的岗位。</p>}
        <footer className="tc-role-directory-note"><span>共 {visible.length} 个关键岗位</span>{filtering && clear}</footer>
      </aside>}
      detail={focused ? <RoleAtlas key={focused.id} side="internal" role={focused} revision={revision} onAddCompany={onAddCompany}
          canConfigure={data.canConfigure} onSuccessionChange={onSuccessionChange} onRoleDeleted={()=>onRoleDeleted(focused.id)}/> :
        <section className="atlas-blank"><h3>没有符合筛选条件的岗位</h3></section>}
    /></>;
  }
  const rows = organizationRows(data);
  const matchingPositions = new Set(rows.filter(row => row.type === "岗位" && inScope(row.center, row.department)
    && (!orgPosition || orgPosition === row.position) && [row.name, row.meta].join(" ").toLocaleLowerCase().includes(term)).map(row => row.position));
  const positions = (directory?.positions ?? []).filter(position => matchingPositions.has(position.id));
  return <>{summary}<div className="atlas-explorer">
    <div className="tm-atlas-browse-head"><div>
      <h2>{directory || data.availableStandards?.length ? "继任梯队" : "当前范围暂无关键岗位"}</h2>
      {(directory || !!data.availableStandards?.length) && <p>当前范围尚未设置关键岗位。</p>}
      {rows.length > 1 && <OrganizationScopePicker rows={rows} onSelect={change}
        selected={{ center, department, position: orgPosition, role: query.get("focus") || "" }} />}{filtering && clear}
    </div></div>
    <DirectoryAtlas directory={directory} positions={positions} standards={data.availableStandards} canConfigure={data.canConfigure}
      page={pageParam} onChange={onSuccessionChange}/>
  </div></>;
}
