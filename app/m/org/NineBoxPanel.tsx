"use client";

import { GripVertical } from "lucide-react";
import { useState } from "react";
import { cellOf, nineBoxAxis, unassessedTarget, type NineBoxMember } from "../../../lib/talent/nineBox";
import { Button } from "../../components/ui/Button";
import { MobileChip } from "../../components/ui/mobile/MobilePrimitives";
import { Pagination } from "../../components/ui/Pagination";
import { useNineBoxMove } from "../../talent-map/useNineBoxMove";

const pageSize = 5;
type Member = NineBoxMember & { department: string };

export function NineBoxPanel({ people, canEdit }: { people: Member[]; canEdit: boolean }) {
  const [members, setMembers] = useState(people);
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(1);
  const { horizontal, vertical } = nineBoxAxis;
  const { grid, ...move } = useNineBoxMove(canEdit, (id, assessment, key) => {
    setMembers(previous => previous.map(person => person.id === id ? { ...person, assessment } : person));
    setSelected(key);
    setPage(1);
  });
  const groups = new Map<string, Member[]>();
  for (const person of members) {
    const key = cellOf(person.assessment);
    const group = groups.get(key);
    if (group) group.push(person);
    else groups.set(key, [person]);
  }
  const pending = groups.get("unassessed")?.length ?? 0;
  const active = selected || move.cells.find(box => groups.has(box.key))?.key || "unassessed";
  const list = groups.get(active) ?? [];
  const label = move.cells.find(box => box.key === active)?.title ?? "待评估";
  function select(key: string) {
    move.clear();
    setSelected(key);
    setPage(1);
  }

  return <section className="m-card">
    <header className="m-org-heading"><h2>人才九宫格</h2><span className="m-badge">已盘点 {members.length-pending} 人</span></header>
    <details className="m-org-nine" onToggle={event=>{if (!event.currentTarget.open) move.clear();}}>
      <summary>展开九宫格分布</summary>
      <div className="m-nine-board" ref={grid}>
        <div className="m-nine-axes"><span>↑ {vertical}</span><span>{horizontal} →</span></div>
        <div className="m-nine-matrix" role="group" aria-label={horizontal+"和"+vertical+"九宫格"}>
          {move.cells.map(box => {
            const count=groups.get(box.key)?.length ?? 0;
            return <MobileChip key={box.key} {...move.dropZone(box)} active={active===box.key}
              aria-label={box.label+"，"+count+" 人"} onClick={()=>move.choose(box,()=>select(box.key))}>
              <span>{box.title}</span><strong>{count}</strong>
            </MobileChip>;
          })}
        </div>
        <div className="m-nine-selection">
          <strong>{label} · {list.length} 人</strong>
          {active !== "unassessed" && <Button variant="quiet" {...move.dropZone(unassessedTarget)}
            onClick={()=>move.choose(unassessedTarget,()=>select("unassessed"))}>待评估 {pending} 人</Button>}
          {move.picked && <Button variant="quiet" onClick={move.cancel}>取消移动</Button>}
        </div>
      </div>
      {move.error ? <p role="alert">{move.error}<Button variant="quiet" onClick={()=>window.location.reload()}>刷新名单</Button></p>
        : canEdit && <p role="status">{move.picked ? "请为"+move.picked.name+"选择目标格" : move.status || "拖动右侧手柄，或点击手柄再选目标格"}</p>}
      {list.length ? <ul className="m-nine-members">
        {list.slice((page-1)*pageSize,page*pageSize).map(person => <li key={person.id}>
          <strong>{person.name}</strong><span>{person.department}</span>
          {canEdit && <button type="button" {...move.source(person, true)} aria-label={"移动 "+person.name}
            disabled={move.saving} aria-pressed={move.picked?.id===person.id} onClick={()=>move.pick(person)}>
            <GripVertical size={19} aria-hidden="true"/>
          </button>}
        </li>)}
      </ul> : <p>暂无人员</p>}
      {list.length>pageSize && <Pagination label="九宫格名单分页" page={page} pageCount={Math.ceil(list.length/pageSize)}
        onPageChange={next=>{move.clear();setPage(next);}}/>}
    </details>
  </section>;
}
