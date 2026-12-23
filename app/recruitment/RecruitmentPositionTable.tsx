import { useState } from "react";
import { ChevronRight, Search, Star } from "lucide-react";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { StatusTag } from "../components/ui/StatusTag";
import { Pagination } from "../components/ui/Pagination";
import { needsApplicants, type PositionActivity } from "./positionActivity";
import { positionStatusLabels, type RecruitmentPosition, type RecruitmentWorkspace } from "./recruitmentTypes";

export function RecruitmentPositionTable({ rows, people, selectedId, onSelect, canToggleKeyPosition, busy, onToggleKeyPosition }: {
  rows: PositionActivity[];
  people: RecruitmentWorkspace["people"];
  selectedId: string;
  onSelect: (id: string, source?: HTMLElement) => void;
  canToggleKeyPosition?: boolean;
  busy?: boolean;
  onToggleKeyPosition?: (position: RecruitmentPosition) => void;
}) {
  const [query, setQuery] = useState("");
  const [organization, setOrganization] = useState("");
  const [status, setStatus] = useState("");
  const [classification, setClassification] = useState("");
  const [page, setPage] = useState(1);
  const organizations = [...new Set(rows.map(({position}) => position.businessUnit).filter(Boolean))].sort((a,b) => a.localeCompare(b,"zh-CN"));
  const peopleByName = new Map(people.map(person => [person.username.toLowerCase(), person.displayName || person.username]));
  const keyword = query.trim().toLocaleLowerCase();
  const filtered = rows.filter(row => {
    const p = row.position;
    return (!organization || p.businessUnit === organization) && (!status || (status === "needs-applicants" ? needsApplicants(row) : p.status === status))
      && (!classification || Boolean(p.isKeyPosition) === (classification === "key"))
      && [p.title, p.businessUnit, p.department].some(value => value?.toLocaleLowerCase().includes(keyword));
  });
  const pageSize = 12;
  const lastPage = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(lastPage, page);
  return <section className="rw-positions" aria-label="岗位清单" data-motion-scope="recruitment-positions">
    <div className="rw-position-filters">
      <label className="rw-search ui-search-field"><Search size={17} aria-hidden="true"/><input aria-label="搜索岗位、中心或部门" placeholder="搜索岗位、中心或部门" type="search" value={query} onChange={e => {setQuery(e.target.value);setPage(1);}}/></label>
      <ChoiceSelect compact aria-label="筛选中心" placeholder="全部中心" value={organization} options={[{ value: "", label: "全部中心" }, ...organizations.map(name => ({ value: name, label: name }))]} onValueChange={next => { setOrganization(next); setPage(1); }} />
      <ChoiceSelect compact aria-label="筛选岗位状态" placeholder="全部状态" value={status} options={[
        { value: "", label: "全部状态" },
        { value: "active", label: positionStatusLabels.active },
        { value: "needs-applicants", label: "开放中 · 待补人选" },
        { value: "paused", label: positionStatusLabels.paused },
        { value: "archived", label: positionStatusLabels.archived },
      ]} onValueChange={next => { setStatus(next); setPage(1); }} />
      <ChoiceSelect compact className="rw-position-classification" aria-label="筛选岗位分类" placeholder="全部岗位" value={classification} options={[
        { value: "", label: "全部岗位" },
        { value: "key", label: "关键岗位" },
        { value: "standard", label: "非关键岗位" },
      ]} onValueChange={next => { setClassification(next); setPage(1); }} />
    </div>
    <div className="rw-table-wrap" data-motion-region="page"><table><caption className="sr-only">岗位编制与招聘进展</caption><thead><tr>
      {["岗位 / 组织","编制与在岗","活跃申请","面试中","招聘开始时间","在招天数","维护人","岗位状态"].map(text => <th key={text} scope="col">{text}</th>)}
    </tr></thead><tbody>{filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(row => {
      const p = row.position;
      return <tr key={p.id}><th scope="row">
        <div className="rw-position-title-row">
          {canToggleKeyPosition && onToggleKeyPosition ? <IconButton
            variant="quiet" tooltip={false} disabled={busy} aria-pressed={Boolean(p.isKeyPosition)}
            className={p.isKeyPosition ? "rw-key-star-btn is-key" : "rw-key-star-btn"}
            label={p.isKeyPosition ? `取消“${p.title}”关键岗位标星` : `将“${p.title}”标记为关键岗位`}
            onClick={() => onToggleKeyPosition(p)}>
            <Star size={15} fill={p.isKeyPosition ? "currentColor" : "none"} />
          </IconButton> : p.isKeyPosition && <Star size={14} fill="currentColor" className="rw-key-star-mark" aria-label="关键岗位" />}
          <button type="button" className="rw-position-open" aria-pressed={p.id === selectedId} onClick={event => onSelect(p.id === selectedId ? "" : p.id, event.currentTarget)}>
            <strong title={p.title}>{p.title}</strong><ChevronRight size={14} aria-hidden="true"/>
          </button>
        </div>
        <small>{[p.businessUnit,p.department].filter(Boolean).join(" / ") || "组织待补充"}</small>
      </th>
        <td data-label="编制与在岗"><span>核定 {p.authorizedHeadcount} · 在岗 {p.filledHeadcount}</span><small>空缺 {p.availableHeadcount}</small></td>
        <td data-label="活跃申请">{row.active}</td><td data-label="面试中">{row.interviewing}</td>
        <td data-label="招聘开始时间">{row.recruitmentStartDate || "未设置"}</td>
        <td data-label="在招天数" title={row.openDays === null ? "尚未设置招聘开始时间或岗位未启用" : `按招聘开始时间 ${row.recruitmentStartDate} 计算`}>{row.openDays === null ? "—" : row.openDays + " 天"}</td>
        <td data-label="维护人">{peopleByName.get(p.maintainedBy?.toLowerCase()) || p.maintainedBy || "—"}</td>
        <td data-label="岗位状态">
          <div><StatusTag status={p.status === "active" ? "success" : "neutral"}>{positionStatusLabels[p.status]}</StatusTag></div>
          {needsApplicants(row) && <small>待补人选</small>}
        </td>
      </tr>;
    })}</tbody></table></div>
    {!filtered.length && <div className="rw-empty-copy"><p>{rows.length ? "没有符合筛选条件的岗位。" : "尚无岗位编制。"}</p>{rows.length > 0 && <Button size="small" onClick={() => {setQuery("");setOrganization("");setStatus("");setClassification("");setPage(1);}}>清除筛选</Button>}</div>}
    {lastPage > 1 && <Pagination label="岗位分页" summary={`第 ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filtered.length)} 项，共 ${filtered.length} 项`} page={currentPage} pageCount={lastPage} onPageChange={setPage}/>}
  </section>;
}
