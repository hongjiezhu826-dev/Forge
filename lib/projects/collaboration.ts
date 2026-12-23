import type {ProjectHub} from '../../app/projects/projectHubTypes';
export type ProjectLifecycle='active'|'paused'|'completed'|'archived';
export const lifecycleLabels:Record<ProjectLifecycle,string>={active:'进行中',paused:'暂停',completed:'已完成',archived:'已归档'};
export type ProjectFilters={query:string;lifecycle:string;owner:string;from:string;to:string};
export function filterProjects(projects:ProjectHub[],filters:ProjectFilters){
 return projects.filter(p=>{
  const state=p.lifecycle??'active',date=new Date(p.updatedAt).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  return p.name.toLocaleLowerCase().includes(filters.query.trim().toLocaleLowerCase())&&
   (filters.lifecycle==='all'||(filters.lifecycle==='active'?['active','paused'].includes(state):state===filters.lifecycle))&&
   (!filters.owner||p.ownerUsername===filters.owner)&&(!filters.from||date>=filters.from)&&(!filters.to||date<=filters.to);
 });
}
export function reminderKind(dueDate:string,now:string,days:number[],overdue:boolean):'due'|'overdue'|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))return null;
 const today=new Date(now).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
 const delta=(Date.parse(dueDate)-Date.parse(today))/86400000;
 return delta<0?(overdue?'overdue':null):days.includes(delta)?'due':null;
}
