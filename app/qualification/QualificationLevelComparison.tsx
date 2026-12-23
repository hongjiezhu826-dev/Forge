import type { QualificationLevel, Requirement } from "./types";
import { groupQualificationCriteria } from "./standardCriteria";
import { QualificationLevelPill } from "./QualificationStandardLabels";

type ComparisonRow = {id:string; label:string; group:string; entries:Map<string, Requirement[]>};

function comparisonRows(levels:QualificationLevel[]) {
  const rows=new Map<string,ComparisonRow>();
  function include(level:string,group:string,identity:string,label:string,requirement:Requirement) {
    const id=JSON.stringify([group,identity]);
    const row=rows.get(id) ?? {id,label,group,entries:new Map<string,Requirement[]>()};
    const cell=row.entries.get(level) ?? [];
    cell.push(requirement);
    row.entries.set(level,cell);
    rows.set(id,row);
  }
  for(const level of levels) {
    const grouped=groupQualificationCriteria(level);
    for(const item of grouped.differences)include(level.level,"关键差异",item.dimension || item.id,item.dimension || "未命名差异",item);
    for(const capability of grouped.capabilities) for(const item of capability.elements) {
      const identity=JSON.stringify([capability.groupCode || capability.dimension,item.code || item.name || item.id]);
      const label=[capability.dimension,item.name].filter(Boolean).join(" · ") || item.code || "未命名能力";
      include(level.level,"关键能力",identity,label,item);
    }
    for(const item of grouped.contributions.caseExperience)include(level.level,"关键贡献","case","案例经验要求",item);
    for(const item of grouped.contributions.organizationFeedback)include(level.level,"关键贡献","organization","组织回馈要求",item);
    for(const item of grouped.legacy)include(level.level,"历史结构",item.dimension || item.id,item.dimension || "历史条目",item);
  }
  return [...rows.values()];
}

export function QualificationLevelComparison({levels}:{levels:QualificationLevel[]}) {
  if(!levels.length)return <p className="q-criteria-empty">请选择需要对比的等级。</p>;
  const rows=comparisonRows(levels);
  return <div className="q-standard-comparison" role="region" aria-label="等级对照内容" tabIndex={0}>
    <table aria-label="资格等级对照" className="q-compare-table">
      <thead><tr><th scope="col">对照项目</th>{levels.map(level=><th scope="col" key={level.level}><QualificationLevelPill level={level.level} /></th>)}</tr></thead>
      <tbody><tr><th scope="row">等级要求</th>{levels.map(level=><td key={level.level} data-level={level.level}>
        <p>{level.summary || "—"}</p>
        {Boolean(level.applicableJobLevels?.length) && <small>适用职级　{level.applicableJobLevels!.join(" / ")}</small>}
        {level.decisionScope && <small>决策范围　{level.decisionScope}</small>}
      </td>)}</tr></tbody>
      {["关键差异","关键能力","关键贡献","历史结构"].map(group=>{
        const grouped=rows.filter(row=>row.group===group);
        return grouped.length>0 && <tbody key={group}>
          <tr className="q-compare-group"><th colSpan={levels.length+1} scope="rowgroup">{group}</th></tr>
          {grouped.map(row=><tr key={row.id}><th scope="row">{row.label}</th>{levels.map(level=>{
            const items=row.entries.get(level.level);
            return <td key={level.level} data-level={level.level}>{items?.length ? items.map(item=><div className="q-compare-requirement" key={item.id}>
              <p>{item.description || "—"}</p>{item.code && <small>{item.code}</small>}
            </div>) : <span aria-label="该等级没有此项">—</span>}</td>;
          })}</tr>)}
        </tbody>;
      })}
    </table>
  </div>;
}
