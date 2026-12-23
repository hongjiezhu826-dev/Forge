"use client";
import { useEffect, useRef, useState } from "react";
import { EmployeePayFields } from "./EmployeePayFields";
import { OrgAvatar } from "./OrgAvatar";
import { ChevronRight, Search } from "lucide-react";
import { MobileButton, MobileChip, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { MobileSheet } from "../../components/ui/mobile/MobileSheet";
import { archiveStatusLabel } from "../../admin/employees/archiveFields";
import type { RosterEmployee } from "./roster";

const PAGE_SIZE = 8;
export function MobileOrgClient({ employees, scopeLabel, canOpenArchive, canReadPay, initialEmployeeId, focusSearch }: { employees: RosterEmployee[]; scopeLabel: string; canOpenArchive: boolean; canReadPay: boolean; initialEmployeeId?: string; focusSearch: boolean }) {
  const [query, setQuery] = useState("");
  const [center, setCenter] = useState("");
  const [page, setPage] = useState(1);
  const [employee, select] = useState<RosterEmployee | null>(() => employees.find(e => e.id === initialEmployeeId) ?? null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusSearch) input.current?.focus(); }, [focusSearch]);
  const centers = [...new Set(employees.map(e => e.centerName).filter(Boolean))];
  const text = query.trim().toLocaleLowerCase();
  const matches = employees.filter(e => (!center || center === e.centerName) &&
    [e.name, e.employeeNo, e.centerName, e.departmentName, e.position].some(field => field.toLocaleLowerCase().includes(text)));
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  return <>
    <header className="m-org-heading">
      <h2>在岗花名册</h2>
      <span>{scopeLabel !== "员工档案" && scopeLabel + " · "}{employees.length} 人</span>
    </header>
    <label className="m-org-search"><Search size={16}/><input ref={input} id="m-roster-search" aria-label="搜索姓名、部门或岗位" placeholder="搜索姓名、部门或岗位" type="search" value={query}
      onChange={event => { setQuery(event.target.value); setPage(1); }}/></label>
    {centers.length > 0 && scopeLabel !== "本人档案" && <div className="m-chip-strip" role="group" aria-label="所属中心筛选">
      {["", ...centers].map(c => <MobileChip key={c} active={center === c} onClick={() => { setCenter(c); setPage(1); }}>{c || "全部"}</MobileChip>)}</div>}
    <div className="m-card m-org-group">
      {matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(e => <MobileRowButton className="m-org-row" key={e.id} onClick={() => select(e)}>
        <OrgAvatar id={e.id} name={e.name}/>
        <span className="m-org-row-copy"><b>{e.name}</b><small>{[e.position, [e.centerName, e.departmentName].filter(Boolean).join(" / ")].filter(Boolean).join(" · ")}</small></span>
        <span className="m-org-status">{(e.currentJobGrade || e.jobLevel) && <span className="m-badge">{e.currentJobGrade || e.jobLevel}</span>}
          <small>{e.employmentStatus === "probation" ? "试用期" : "正式"}</small></span>
        <ChevronRight size={15}/></MobileRowButton>)}
      {!matches.length && <p className="m-org-empty">{employees.length ? "未找到匹配的员工。" : "当前范围暂无在岗员工档案。"}</p>}
    </div>
    <nav className="m-org-pager m-roster-pages" aria-label="花名册分页">
      <MobileButton size="sm" disabled={current === 1} onClick={() => setPage(current - 1)}>上一页</MobileButton>
      <span><span>第 {current} / {pages} 页</span> <span>共 {matches.length} 人</span></span>
      <MobileButton size="sm" disabled={current === pages} onClick={() => setPage(current + 1)}>下一页</MobileButton></nav>
    <MobileSheet title={employee?.name ?? "员工档案"} open={employee !== null} onClose={() => select(null)}
      subtitle={employee ? [employee.centerName, employee.departmentName].filter(Boolean).join(" / ") : ""}
      footer={employee && canOpenArchive && <a className="m-org-sheet-action" href={"/admin/employees?employeeId=" + encodeURIComponent(employee.id)}>查看员工档案 ↗</a>}>
      {employee && <dl className="m-org-sheet-fields">{[
        ["工号", employee.employeeNo], ["岗位", employee.position], ["职级", employee.currentJobGrade || employee.jobLevel],
        ["入职日期", employee.hireDate], ["在职状态", employee.employmentStatus === "probation" ? "试用期" : "正式"],
        ["资格等级", employee.qualificationLevel], ["认证结果", archiveStatusLabel(employee.qualificationResult)],
      ].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || "未登记"}</dd></div>)}</dl>}
      {employee && canReadPay && <EmployeePayFields key={employee.id} employeeId={employee.id}/>}
    </MobileSheet>
  </>;
}
