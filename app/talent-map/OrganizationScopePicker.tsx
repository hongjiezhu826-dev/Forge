"use client";

import { CardButton } from "../components/ui/CardButton";
import { useRef, useState } from "react";
import { Search } from "lucide-react";
import { MapRecordDialog } from "./MapRecordDialog";
import { Button } from "../components/ui/Button";
import { Pagination } from "../components/ui/Pagination";
import type { Overview } from "../../db/talentMap/overview";

export type OrganizationChoice = { center: string; department: string; position: string; role: string };
type BrowseRow = OrganizationChoice & { type: "中心" | "部门" | "岗位"; name: string; meta: string };
export const allOrganizations: OrganizationChoice = { center: "", department: "", position: "", role: "" };

export function organizationRows(data: Overview, rolesOnly = false) {
  const byPosition = new Map(data.roles.map(role => [role.orgPositionId, role]));
  const centers = new Map(data.directory?.centers.map(center => [center.id, center.name]));
  const departments = new Map(data.directory?.departments.map(dept => [dept.id, dept]));
  const positions = new Map((rolesOnly ? [] : data.directory?.positions ?? []).map(pos => [pos.id, pos]));
  for (const role of data.roles) {
    centers.set(role.centerId, role.centerName);
    departments.set(role.departmentId, { id: role.departmentId, name: role.departmentName, centerId: role.centerId });
    positions.set(role.orgPositionId, { id: role.orgPositionId, name: role.title, centerId: role.centerId, departmentId: role.departmentId });
  }
  const rows: BrowseRow[] = [];
  const centerCounts = new Map<string,number>(), deptCounts = new Map<string,number>();
  for (const pos of positions.values()) {
    centerCounts.set(pos.centerId,(centerCounts.get(pos.centerId) ?? 0)+1);
    deptCounts.set(pos.departmentId,(deptCounts.get(pos.departmentId) ?? 0)+1);
    rows.push({type:"岗位",center:pos.centerId,department:pos.departmentId,position:pos.id,role:byPosition.get(pos.id)?.id ?? "",name:pos.name,
      meta:[centers.get(pos.centerId),departments.get(pos.departmentId)?.name].filter(Boolean).join(" / ")});
  }
  if (!rolesOnly) {
    for (const dept of departments.values()) rows.push({ ...allOrganizations, type:"部门", center:dept.centerId, department:dept.id, name:dept.name,
      meta:[centers.get(dept.centerId),`${deptCounts.get(dept.id) ?? 0} 个岗位`].filter(Boolean).join(" · ") });
    for (const [id,name] of centers) rows.push({ ...allOrganizations, type:"中心",center:id,name,meta:`${centerCounts.get(id) ?? 0} 个岗位` });
  }
  return rows;
}

export function OrganizationScopePicker({rows,selected,onSelect,rolesOnly=false}:{
  rows:BrowseRow[];selected:OrganizationChoice;onSelect:(choice:OrganizationChoice)=>void;rolesOnly?:boolean;
}) {
  const [open,setOpen] = useState(false), [query,setQuery] = useState(""), [kind,setKind] = useState(""), [page,setPage] = useState(1);
  const search = useRef<HTMLInputElement>(null);
  const active = selected.position ? rows.find(row=>row.position===selected.position) : selected.role ? rows.find(row=>row.role===selected.role)
    : selected.department ? rows.find(row=>row.type==="部门"&&row.department===selected.department) : rows.find(row=>row.type==="中心"&&row.center===selected.center);
  const title = rolesOnly ? "选择盘点岗位" : "选择组织或岗位";
  const term = query.trim().toLocaleLowerCase();
  const matches = rows.filter(row=>(!kind || row.type===kind) && (row.name+" "+row.meta).toLocaleLowerCase().includes(term));
  const pages = Math.max(1,Math.ceil(matches.length/10)), current = Math.min(page,pages);
  const pick=(choice:OrganizationChoice)=>{onSelect(choice);setOpen(false);};
  return <>
    <Button className="tm-org-trigger" aria-haspopup="dialog" aria-expanded={open} aria-label={title+"，"+(active?.name || "全部可见岗位")} icon={<Search size={15}/>}
      onClick={()=>{setQuery("");setKind("");setPage(1);setOpen(true);}}>{active?.name || (rolesOnly ? "选择岗位" : "全部组织与岗位")}</Button>
    <MapRecordDialog open={open} title={title} closeLabel="关闭选择窗口" initialFocusRef={search} backdropClassName="atlas-dialog-backdrop" className="tm-org-dialog" onClose={()=>setOpen(false)}
      secondary={!rolesOnly && <Button variant="secondary" onClick={()=>pick(allOrganizations)}>查看全部可见岗位</Button>}>
      <label className="tm-org-search"><Search size={16} aria-hidden="true"/><input ref={search} aria-label="搜索组织或岗位" type="search" placeholder="输入中心、部门或岗位名称" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>
      {!rolesOnly && <div className="tm-org-kinds" role="group" aria-label="选项类型">{["","中心","部门","岗位"].map(type=><Button size="small" variant="quiet" type="button" key={type} aria-pressed={kind===type} onClick={()=>{setKind(type);setPage(1);}}>{type||"全部"}</Button>)}</div>}
      <p role="status">共 {matches.length} 个匹配项</p>
      <ul className="tm-org-results">{matches.slice((current-1)*10,current*10).map(row=><li key={row.type+":"+(row.position||row.department||row.center)}>
        <CardButton type="button" aria-label={(row.type==="岗位"?"选择岗位":"按"+row.type+"筛选")+" "+row.name+" "+row.meta} aria-pressed={row===active}
          onClick={()=>pick(row)}><span><strong>{row.name}</strong><small>{row.meta}</small></span><em>{row.type}</em></CardButton>
      </li>)}</ul>
      {!matches.length && <p>没有匹配项，请换个名称查找。</p>}
      {pages>1 && <Pagination label="组织和岗位结果分页" page={current} pageCount={pages} onPageChange={setPage}/>}
    </MapRecordDialog>
  </>;
}
