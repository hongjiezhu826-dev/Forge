import type {ProjectAction, ProjectHub} from '../../app/projects/projectHubTypes';

function mergeActions(base:ProjectAction[], submitted:ProjectAction[], latest:ProjectAction[]) {
 const original=new Map(base.map(item=>[item.id,item]));
 const local=new Map(latest.map(item=>[item.id,item]));
 const merged:ProjectAction[]=[];
 const editable=['task','owner','startDate','dueDate','milestoneId','progress','deliverable','status','priority'] as const;
 for(const saved of submitted){
  const before=original.get(saved.id), current=local.get(saved.id);
  local.delete(saved.id);
  if(!before||current===before){
   merged.push(saved);
  }else if(current){
   // Only overlay edits made after submission. The receipt owns the task version and normalized fields.
   const edits:Partial<ProjectAction>=Object.fromEntries(editable.filter(key=>current[key]!==before[key]).map(key=>[key,current[key]]));
   if(current.dependsOn.length!==before.dependsOn.length||current.dependsOn.some((id,i)=>id!==before.dependsOn[i])){
    edits.dependsOn=current.dependsOn;
   }
   merged.push({...saved,...edits});
  }
 }
 // A prior task missing from the receipt has been removed. Keep only local additions.
 for(const added of local.values())if(!original.has(added.id))merged.push(added);
 return merged;
}

/** Preserve edits made while the submitted snapshot was in flight, including an appended import. */
export function mergeProjectSubmission(base:ProjectHub|undefined, submitted:ProjectHub, latest:ProjectHub|undefined):ProjectHub {
 if(!base||!latest||latest===base)return submitted;
 return Object.fromEntries(Object.entries(submitted).map(([field,value])=>{
  if(field==='actions'&&latest.actions!==base.actions)return [field,mergeActions(base.actions,submitted.actions,latest.actions)];
  const key=field as keyof ProjectHub;
  return [field,latest[key]!==base[key]?latest[key]:value];
 })) as ProjectHub;
}
