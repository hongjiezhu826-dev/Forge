import { ReadableText } from "../components/ui/ReadableText";
import { useRef, type ReactNode } from "react";
import { BriefcaseBusiness, CalendarDays, CalendarPlus, CheckCircle2, ClipboardList, Layers3, type LucideIcon } from "lucide-react";
import type { InternalView } from "../../db/talentMap/internalTypes";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";

type EmptyAction = { label: string; run: () => void; primary?: boolean };

export function AnalysisEmpty({icon:Icon,title,description,action}: {icon:LucideIcon;title:string;description?:string;action?:EmptyAction}) {
  return <section className="tm-analysis-empty">
    <span className="tm-analysis-empty-icon" aria-hidden="true"><Icon size={21}/></span>
    <div><h3>{title}</h3>{description && <p>{description}</p>}
      {action && <Button size="small" variant={action.primary?"primary":"secondary"} onClick={action.run}>{action.label}</Button>}
    </div>
  </section>;
}

export function AnalysisReviewHeader({view,title,organization,onPeriod,onPeriodReady,onManage,onCreate,onChooseRole,action}: {
  view:InternalView;title?:string;organization?:string;onPeriod:(id:string)=>void;onManage:()=>void;onCreate:()=>void;onChooseRole?:()=>void;
  onPeriodReady?:(control:HTMLElement)=>void; action?:ReactNode;
}) {
  const chooser=useRef<HTMLButtonElement>(null);
  const current=view.periods.find(option=>option.id===view.periodId);
  const attached=Boolean(current?.attached);
  const scoresPending=view.assignedReview && view.entries.some(entry=>!entry.assessment?.grade);
  const single=view.periods.length===1 && current;
  const canCreate=view.canManage && view.available.length>0;
  const choice=onChooseRole ? {label:"选择其他岗位",run:onChooseRole} : undefined;
  return <>
    <header className="tm-analysis-context">
      <div className="tm-analysis-identity"><span aria-hidden="true"><BriefcaseBusiness size={21}/></span>
        <div><h3>{title || view.frozenTitle}</h3><p>{organization || view.frozenDepartment}</p></div>
      </div>
      <div className="tm-analysis-period-tools">
        {view.periods.length>0 && (single ? <div className="tm-analysis-period">
          <span><CalendarDays size={14} aria-hidden="true"/>部门盘点周期</span><strong>{single.label}</strong>
        </div> : <label className="tm-analysis-period"><span><CalendarDays size={14} aria-hidden="true"/>部门盘点周期</span>
          <ChoiceSelect
            compact
            aria-label="部门盘点周期"
            placeholder="选择部门周期"
            triggerRef={element=>{chooser.current=element;if(element)onPeriodReady?.(element);}}
            value={view.periodId}
            options={view.periods.map(p=>({value:p.id,label:p.label,detail:p.attached?undefined:"本岗位尚未加入"}))}
            onValueChange={onPeriod}
          />
        </label>)}
        {attached && view.canManage && <Button size="small" variant="secondary" icon={<ClipboardList size={15}/>} onClick={onManage}>管理盘点周期</Button>}
        {action}
      </div>
    </header>
    {attached ? <div className="tm-analysis-cycle">
      <span className="tm-analysis-cycle-state" data-published={view.published}>
        {view.published?<CheckCircle2 size={15} aria-hidden="true"/>:<ClipboardList size={15} aria-hidden="true"/>}{view.published?"已发布":scoresPending?"待部门经理评分":"校准中"}
      </span>
      {view.published && <small>{[view.publishedBy,view.publishedAt?.slice(0,10)].filter(Boolean).join(" · ")}</small>}
      <details><summary>本期岗位要求</summary><dl>
        {view.frozenTitle && title && view.frozenTitle!==title && <div><dt>本期岗位</dt><dd>{view.frozenTitle}</dd></div>}
        {view.standard && <div><dt>岗位标准</dt><dd><ReadableText text={view.standard} /></dd></div>}
        {view.nextLevel && <div><dt>下一层职责</dt><dd><ReadableText text={view.nextLevel} /></dd></div>}
      </dl></details>
    </div> : !view.periods.length ? <AnalysisEmpty icon={CalendarPlus} title="本部门尚未建立盘点周期"
      description={!canCreate && view.canManage ? "本部门暂无可参评员工" : undefined}
      action={canCreate?{label:"建立盘点周期",run:onCreate,primary:true}:choice}/> :
      current ? <AnalysisEmpty icon={Layers3} title="本岗位尚未加入所选周期"
        action={view.canManage?{label:"将岗位加入本期",run:onManage,primary:true}:choice}/> :
      <AnalysisEmpty icon={CalendarDays} title="请选择部门盘点周期"
        action={{label:"选择部门周期",run:()=>chooser.current?.focus()}}/>}
  </>;
}
