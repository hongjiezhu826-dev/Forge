import { ArrowLeft } from "lucide-react";
import { Button } from "../components/ui/Button";
import { Pagination } from "../components/ui/Pagination";
import { riskLabels, roleRisk, rosterViewLabels, type RosterView, type SuccessionLists } from "./successionMetrics";
import type { AtlasRole } from "./RoleAtlas";

type RoleNavigation = { roleHref: (role: AtlasRole) => string; onOpenRole: (role: AtlasRole) => void };

function RoleLink({ role, roleHref, onOpenRole }: RoleNavigation & { role: AtlasRole }) {
  return <a className="tc-roster-role-link" href={roleHref(role)} aria-label={role.title} onClick={event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpenRole(role);
  }}>
    <strong>{role.title}</strong>
    <small>{[role.centerName, role.departmentName].filter(Boolean).join(" / ")}</small>
  </a>;
}

export function SuccessionMetricList({ view, lists, page, onPageChange, onClose, ...navigation }: RoleNavigation & {
  view: RosterView; lists: SuccessionLists; page: number; onPageChange: (page: number) => void;
  onClose: () => void;
}) {
  const peopleView = view === "high-potential";
  const title = view === "mature" ? "已有成熟后备的岗位" : rosterViewLabels[view];
  const total = lists[view].length;
  const pageSize = 15;
  const pageCount = Math.ceil(total / pageSize);
  const current = Math.max(1, Math.min(page, pageCount));
  const start = (current - 1) * pageSize;
  return <section className="atlas-list tc-roster-results" aria-labelledby="tc-roster-results-title">
    <header><h2 id="tc-roster-results-title">{title}</h2>
      <Button size="small" variant="quiet" icon={<ArrowLeft size={15} />} onClick={onClose}>返回梯队详情</Button>
    </header>
    {total ? <div className="tm-table-wrap">
      <table className="tm-table" aria-labelledby="tc-roster-results-title">
        <thead>{peopleView ? <tr><th scope="col">员工</th><th scope="col">登记岗位</th></tr> :
          <tr><th scope="col">关键岗位</th><th scope="col">盘点状态</th><th scope="col">成熟后备</th><th scope="col">高潜人才</th><th scope="col">负责人</th></tr>}</thead>
        <tbody>{peopleView ? lists[view].slice(start, start + pageSize).map(person => <tr key={person.id}>
          <th scope="row">{person.name}{person.employeeNo && <small>{person.employeeNo}</small>}</th>
          <td><ul className="tc-roster-memberships">{person.roles.map(role => <li key={role.id}>
            <RoleLink role={role} {...navigation} />
          </li>)}</ul></td>
        </tr>) : lists[view].slice(start, start + pageSize).map(role => <tr className="tc-roster-role-row" key={role.id}>
          <th scope="row"><RoleLink role={role} {...navigation} /></th>
          <td><span className="tc-roster-state" data-risk={roleRisk(role)}>{riskLabels[roleRisk(role)]}</span></td>
          <td>{role.successionRoster?.successors ?? "—"}</td>
          <td>{role.successionRoster?.highPotential ?? "—"}</td>
          <td>{role.ownerUsername || "—"}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="tc-roster-empty" role="status">{peopleView ? "当前范围暂无高潜人才。" : "当前范围没有符合条件的岗位。"}</p>}
    {!!total && <footer><Pagination label={peopleView ? "高潜人才分页" : "关键岗位分页"} page={current} pageCount={pageCount}
      total={total} summary={`共 ${total} ${peopleView ? "人" : "个岗位"}`} onPageChange={onPageChange} /></footer>}
  </section>;
}
