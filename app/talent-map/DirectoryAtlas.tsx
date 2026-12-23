"use client";

import { Pagination } from "../components/ui/Pagination";
import { Button } from "../components/ui/Button";
import { useState } from "react";
import type { RoleStandard } from "../../lib/qualificationRoleStandard";
import type { OrgDirectory } from "../../db/talentMap/relationship";
import { openRecord, updateMapLocation } from "./atlasLocation";
import { mapFetch, message, useCommandKey } from "./client";

export function DirectoryAtlas({directory,positions,standards,canConfigure,page,onChange}:{
  directory:OrgDirectory | null | undefined;positions:OrgDirectory["positions"];standards?:RoleStandard[];
  canConfigure:boolean;page:number;onChange?:()=>void;
}) {
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const command = useCommandKey();
  async function setKeyRole(standard: RoleStandard) {
    if (saving) return;
    setSaving(standard.id); setError("");
    try {
      const role = await mapFetch<{ id: string }>("/api/talent-map", command({ action: "role", section: "settings", roleStandardId: standard.id }));
      updateMapLocation({ focus: role.id, page: "", organizationPosition: "", risk: "", coverage: "", center: "", department: "", q: "" }, true);
      onChange?.();
    } catch (reason) { setError(message(reason)); setSaving(""); }
  }
  const pages=Math.max(1,Math.ceil(positions.length/12)),current=Math.max(1,Math.min(page,pages));
  const centers=new Map(directory?.centers.map(row=>[row.id,row.name])), departments=new Map(directory?.departments.map(row=>[row.id,row.name]));
  return <>
  {!!standards?.length && <section className="tm-standard-directory" aria-labelledby="tm-standard-directory-title">
    <h3 id="tm-standard-directory-title">从任职资格标准选择关键岗位</h3>
    {error && <p role="alert">{error}</p>}
    <ul>{standards.map(standard => <li key={standard.id}>
      <div><strong>{standard.title}</strong><small>{[standard.centerName, standard.departmentName, standard.jobFamily].filter(Boolean).join(" / ")}</small>
        <small>{standard.levels?.length ?? 0} 个职级</small></div>
      {canConfigure && <Button size="small" variant="secondary" loading={saving === standard.id} disabled={Boolean(saving)}
        onClick={() => void setKeyRole(standard)}>设为关键岗位</Button>}
    </li>)}</ul>
  </section>}
  {directory && <section aria-label="组织岗位目录" className="tm-org-directory">
    <header><h3>组织岗位目录</h3><span>{positions.length} 个岗位</span></header>
    {positions.length ? <ul>{positions.slice((current-1)*12,current*12).map(pos=><li key={pos.id}>
      <div><strong>{pos.name}</strong><small>{[centers.get(pos.centerId),departments.get(pos.departmentId)].filter(Boolean).join(" / ")}</small></div>
      {canConfigure && <Button size="small" variant="quiet" aria-label={"将"+pos.name+"设为关键岗位"}
        onClick={()=>openRecord("setup",undefined,{positionId:pos.id})}>设为关键岗位</Button>}
    </li>)}</ul> : <p>当前筛选范围内没有组织岗位。</p>}
    {pages>1 && <Pagination label="组织岗位目录分页" page={current} pageCount={pages} total={positions.length} onPageChange={n=>updateMapLocation({page:String(n)})}/>}
  </section>}
  </>;
}
