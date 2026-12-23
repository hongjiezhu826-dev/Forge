import { useState } from "react";
import { Button } from "../components/ui/Button";
import { ProbationDialog, type CasePresenceProps } from "./CaseDialog";
import { type IntakeRow, type IntakeTarget } from "./intakeCandidates";

export function IntakeBatch({ rows, loading, error, retry, onBatch, onClose, ...presence }: CasePresenceProps & {
  rows:IntakeRow[];loading:boolean;error?:string;retry:()=>void;
  onBatch: (targets: IntakeTarget[]) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const eligible = rows.filter(person=>checked.includes(person.key));
  const term = search.trim().toLocaleLowerCase();
  const matches = rows.filter(p => [p.name, p.employeeNo, p.department, p.position].some(v => v?.toLocaleLowerCase().includes(term)));
  return <ProbationDialog {...presence} title="批量建档" onClose={onClose}
    secondary={<Button onClick={onClose}>取消</Button>}
    primary={
      <Button variant="primary" disabled={!eligible.length} onClick={() => onBatch(eligible)}>逐人建档{eligible.length > 0 && "（" + eligible.length + " 人）"}</Button>}>
    {error ? <p role="alert">{error} <Button onClick={retry}>重新读取</Button></p>
      : loading ? <p role="status">正在读取待建档名单…</p>
      : <div className="pb-intake-full"><label>查找员工<input type="search" value={search} onChange={e => setSearch(e.target.value)}/></label>
        {matches.length > 0 && <label className="pb-batch-row"><input type="checkbox" checked={matches.every(p => checked.includes(p.key))}
          onChange={e => setChecked(e.target.checked ? [...new Set([...checked, ...matches.map(p => p.key)])] : checked.filter(id => !matches.some(p => p.key === id)))}/>
          选择当前结果（{matches.length} 人）</label>}
        {matches.map(p => <label className="pb-batch-row" key={p.key}><input type="checkbox" checked={checked.includes(p.key)}
          onChange={e => setChecked(e.target.checked ? [...checked, p.key] : checked.filter(id => id !== p.key))}/>
          <span>{p.name}<small>{[p.employeeNo, p.department, p.position].filter(Boolean).join(" · ")}</small></span></label>)}
        {!matches.length && <p>{rows.length ? "没有找到匹配的员工。" : "当前花名册和员工主档中暂无待建档人员。"}</p>}
      </div>}
  </ProbationDialog>;
}
