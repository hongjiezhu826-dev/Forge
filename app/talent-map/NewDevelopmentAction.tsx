"use client";
import { CardButton } from "../components/ui/CardButton";
import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import type { Overview } from "../../db/talentMap/overview";
import { Button } from "../components/ui/Button";
import { MapRecordDialog } from "./MapRecordDialog";
import { openRecord, selectMapItem } from "./atlasLocation";

export function NewDevelopmentAction({data}: {data:Overview}) {
  const [search,setSearch] = useState("");
  const roles = data.roles.filter(role => role.internal);
  const filtered = roles.filter(role => [role.title,role.centerName,role.departmentName].join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <MapRecordDialog title="新增发展行动" onClose={()=>selectMapItem("entry","")}><div className="tc-action-picker">
    {roles.length ? <>
      <label><Search size={15}/><input type="search" aria-label="搜索目标岗位" placeholder="搜索岗位或部门" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <ul>{filtered.map(role=><li key={role.id}><CardButton type="button" onClick={()=>{
        const nominated = Boolean(role.succession?.nominees);
        const entry = nominated ? "development" : role.succession?.assessed && !role.internal?.reviewed ? "nomination" : undefined;
        openRecord("internal",role.id,{period:data.period?.id,entry});
      }}><span><strong>{role.title}</strong><small>{[role.centerName,role.departmentName].filter(Boolean).join(" / ")}</small></span>
        <small>{role.succession?.nominees ? "选择人选" : role.succession?.assessed && !role.internal?.reviewed ? "先提名人选" : "查看盘点安排"}</small><ChevronRight size={15}/></CardButton></li>)}</ul>
      {!filtered.length && <p role="status">没有匹配的岗位。</p>}</> :
      <><p>当前没有可安排继任发展行动的岗位。</p>
        {data.canConfigure && <Button onClick={()=>openRecord("setup")}>设置关键岗位</Button>}</>}
  </div></MapRecordDialog>;
}
