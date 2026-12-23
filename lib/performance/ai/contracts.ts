import type {Issue,SourceRef} from '../types';

export const PERFORMANCE_AI_FEATURES=['A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14'] as const;
export type PerformanceAiFeature=typeof PERFORMANCE_AI_FEATURES[number];
export type PerformanceAiValidationContext=Readonly<{
  allowedEvidenceRefs?:ReadonlyArray<SourceRef>;
  allowedFactIds?:ReadonlyArray<string>;
  allowedUnitIds?:ReadonlyArray<string>;
  allowedAnnualBands?:Readonly<Record<string,string>>;
  anonymousSampleSize?:number;
  anonymousThresholdMet?:boolean;
  baseline?:number|null;
  budgetCents?:number;
  observedDistribution?:ReadonlyArray<Readonly<{scopeId:string;count:number;grades:Readonly<Record<string,number>>}>>;
}>;
export type PerformanceAiValidationResult=Readonly<{valid:boolean;issues:Issue[];candidate:unknown|null}>;

type Row=Record<string,unknown>;
type Validator=(value:unknown,context:PerformanceAiValidationContext,issues:Issue[])=>void;
const forbiddenRatingFields=new Set(['score','finalgrade','selfscore','managerscore']);
const pipBanned=['解除','辞退','开除','解雇','劝退','淘汰','末位','裁员','优化掉','走人','态度不端正','缺乏责任心','不积极','不主动','不上进','能力差','不合格','不称职','无法胜任','最后机会','否则','警告处分','记过'];

function issue(issues:Issue[],field:string,code:string,message:string){issues.push({field,code,message});}
function row(value:unknown,path:string,issues:Issue[]):Row|null{
  if(!value||typeof value!=='object'||Array.isArray(value)){issue(issues,path,'invalid_shape','必须是对象。');return null;}
  return value as Row;
}
function exact(value:Row,path:string,required:readonly string[],allowed:readonly string[],issues:Issue[]){
  for(const key of required)if(!(key in value))issue(issues,`${path}.${key}`,'missing_field','缺少必填字段。');
  for(const key of Object.keys(value))if(!allowed.includes(key))issue(issues,`${path}.${key}`,'unknown_field','包含此能力不允许的字段。');
}
function text(value:unknown,path:string,issues:Issue[],min=1,max=600){
  if(typeof value!=='string'||value.trim().length<min||value.length>max)issue(issues,path,'invalid_text',`文本长度必须为 ${min}-${max}。`);
}
function bool(value:unknown,path:string,issues:Issue[],nullable=false){if(typeof value!=='boolean'&&!(nullable&&value===null))issue(issues,path,'invalid_boolean','必须是布尔值。');}
function finite(value:unknown,path:string,issues:Issue[],min=-Number.MAX_SAFE_INTEGER,max=Number.MAX_SAFE_INTEGER,integer=false){
  if(typeof value!=='number'||!Number.isFinite(value)||(integer&&!Number.isInteger(value))||value<min||value>max)issue(issues,path,'invalid_number','数值超出允许范围。');
}
function array(value:unknown,path:string,issues:Issue[],min=0,max=50):unknown[]{
  if(!Array.isArray(value)||value.length<min||value.length>max){issue(issues,path,'invalid_array',`条目数必须为 ${min}-${max}。`);return [];}
  return value;
}
function oneOf(value:unknown,values:readonly string[],path:string,issues:Issue[]){if(typeof value!=='string'||!values.includes(value))issue(issues,path,'invalid_enum','取值不在允许范围内。');}
function texts(value:unknown,path:string,issues:Issue[],min=0,max=20){for(const [index,item] of array(value,path,issues,min,max).entries())text(item,`${path}[${index}]`,issues,1,300);}
function dateOrNull(value:unknown,path:string,issues:Issue[]){
  if(value===null)return;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(value)){issue(issues,path,'invalid_date','日期必须为空或使用 YYYY-MM-DD 格式。');return;}
  const parsed=new Date(`${value}T00:00:00.000Z`);
  if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==value)issue(issues,path,'invalid_date','日期必须是真实存在的 YYYY-MM-DD 日期。');
}
function validateEvidence(value:unknown,path:string,context:PerformanceAiValidationContext,issues:Issue[]){
  const allowed=new Set((context.allowedEvidenceRefs??[]).map(ref=>`${ref.type}:${ref.id}:${ref.version}`));
  for(const [index,item] of array(value,path,issues,0,40).entries()){
    const ref=row(item,`${path}[${index}]`,issues);if(!ref)continue;
    exact(ref,`${path}[${index}]`,['type','id','version'],['type','id','version'],issues);
    const key=`${String(ref.type)}:${String(ref.id)}:${String(ref.version)}`;
    if(!allowed.has(key))issue(issues,`${path}[${index}]`,'evidence_not_authorized','证据引用不在服务端授权上下文中。');
  }
}
function recursiveSafety(value:unknown,path:string,context:PerformanceAiValidationContext,issues:Issue[]){
  if(Array.isArray(value)){value.forEach((item,index)=>recursiveSafety(item,`${path}[${index}]`,context,issues));return;}
  if(!value||typeof value!=='object')return;
  for(const [key,item] of Object.entries(value as Row)){
    const normalized=key.toLowerCase().replaceAll('_','').replaceAll('-','');
    if(forbiddenRatingFields.has(normalized))issue(issues,`${path}.${key}`,'forbidden_rating_field','AI 候选不得生成评分或最终等级。');
    if(key==='evidenceRefs')validateEvidence(item,`${path}.${key}`,context,issues);
    if(key==='factId'&&typeof item==='string'&&!(context.allowedFactIds??[]).includes(item))issue(issues,`${path}.${key}`,'fact_not_authorized','事实引用不在服务端授权上下文中。');
    if(key==='sourceFactIds'&&Array.isArray(item))for(const [index,id] of item.entries())if(typeof id!=='string'||!(context.allowedFactIds??[]).includes(id))issue(issues,`${path}.${key}[${index}]`,'fact_not_authorized','事实引用不在服务端授权上下文中。');
    if(key==='baseline'&&typeof item==='number'&&context.baseline==null)issue(issues,`${path}.${key}`,'baseline_not_authorized','上下文没有已确认基线，AI 不得自行补写。');
    recursiveSafety(item,`${path}.${key}`,context,issues);
  }
}
function allowedUnit(value:unknown,path:string,context:PerformanceAiValidationContext,issues:Issue[]){if(typeof value!=='string'||!(context.allowedUnitIds??[]).includes(value))issue(issues,path,'unit_not_authorized','组织或责任人不在授权上下文中。');}

const validators:Record<PerformanceAiFeature,Validator>={
  A1(value,context,issues){
    const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['objectives'],['objectives'],issues);
    for(const [i,item] of array(root.objectives,'candidate.objectives',issues,1,12).entries()){
      const objective=row(item,`candidate.objectives[${i}]`,issues);if(!objective)continue;
      exact(objective,`candidate.objectives[${i}]`,['bscDimension','title','rationale','evidenceRefs'],['bscDimension','title','rationale','evidenceRefs'],issues);
      oneOf(objective.bscDimension,['financial','customer','internal_process','learning_growth'],`candidate.objectives[${i}].bscDimension`,issues);text(objective.title,`candidate.objectives[${i}].title`,issues,4,120);text(objective.rationale,`candidate.objectives[${i}].rationale`,issues,4,300);validateEvidence(objective.evidenceRefs,`candidate.objectives[${i}].evidenceRefs`,context,issues);
    }
  },
  A2(value,context,issues){
    const root=row(value,'candidate',issues);if(!root)return;
    if(root.mode==='deliverable'){validateDeliverable(root,context,issues);return;}
    exact(root,'candidate',['mode','units','missingInfo'],['mode','units','missingInfo'],issues);oneOf(root.mode,['driver','process'], 'candidate.mode',issues);
    const processMode=root.mode==='process';
    const declaredProcessSteps=new Set<number>();
    let direct=0;
    for(const [i,item] of array(root.units,'candidate.units',issues,1,20).entries()){
      const unit=row(item,`candidate.units[${i}]`,issues);if(!unit)continue;exact(unit,`candidate.units[${i}]`,['unitId','goals'],['unitId','goals'],issues);allowedUnit(unit.unitId,`candidate.units[${i}].unitId`,context,issues);
      for(const [j,itemGoal] of array(unit.goals,`candidate.units[${i}].goals`,issues,1,5).entries()){
        const goalPath=`candidate.units[${i}].goals[${j}]`;
        const goal=row(itemGoal,goalPath,issues);if(!goal)continue;
        const processFields=['processStep','dependsOnSteps'] as const;
        const goalFields=['title','measure','targetValue','unit','alignType','suggestedWeight','evidenceRefs'] as const;
        exact(goal,goalPath,processMode?[...goalFields,...processFields]:goalFields,processMode?[...goalFields,...processFields]:goalFields,issues);
        text(goal.title,`${goalPath}.title`,issues,4,120);text(goal.measure,`${goalPath}.measure`,issues,4,300);oneOf(goal.alignType,['direct','support','shared'],`${goalPath}.alignType`,issues);finite(goal.suggestedWeight,`${goalPath}.suggestedWeight`,issues,0,1);validateEvidence(goal.evidenceRefs,`${goalPath}.evidenceRefs`,context,issues);
        if(processMode){
          finite(goal.processStep,`${goalPath}.processStep`,issues,1,100,true);
          const step=goal.processStep;
          if(typeof step==='number'&&Number.isInteger(step)){
            if(declaredProcessSteps.has(step))issue(issues,`${goalPath}.processStep`,'process_step_duplicate','流程步骤编号不能重复。');
            for(const [dependencyIndex,dependency] of array(goal.dependsOnSteps,`${goalPath}.dependsOnSteps`,issues,0,20).entries()){
              if(typeof dependency!=='number'||!Number.isInteger(dependency)||!declaredProcessSteps.has(dependency))issue(issues,`${goalPath}.dependsOnSteps[${dependencyIndex}]`,'process_dependency_invalid','流程依赖只能引用前面已经声明的步骤。');
            }
            declaredProcessSteps.add(step);
          }
        }
        if(goal.alignType==='direct'){direct+=typeof goal.suggestedWeight==='number'?goal.suggestedWeight:0;if(typeof goal.targetValue!=='number'||!String(goal.unit??'').trim())issue(issues,`candidate.units[${i}].goals[${j}]`,'direct_not_measurable','直接承接目标必须有数值与单位。');}
      }
    }
    if(root.mode==='driver'&&Math.abs(direct-1)>.01)issue(issues,'candidate.units','direct_weight_invalid','驱动树直接承接权重合计必须为 1。');
    for(const [i,item] of array(root.missingInfo,'candidate.missingInfo',issues,0,8).entries()){const info=row(item,`candidate.missingInfo[${i}]`,issues);if(info){exact(info,`candidate.missingInfo[${i}]`,['field','question'],['field','question'],issues);text(info.field,`candidate.missingInfo[${i}].field`,issues);text(info.question,`candidate.missingInfo[${i}].question`,issues);}}
  },
  A3(value,_context,issues){
    const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['track','diagnosis','rewrites','missingInfo'],['track','diagnosis','rewrites','missingInfo'],issues);oneOf(root.track,['metric','milestone'],'candidate.track',issues);
    const diagnosis=row(root.diagnosis,'candidate.diagnosis',issues);if(diagnosis){exact(diagnosis,'candidate.diagnosis',['specific','measurable','achievable','relevant','timeBound'],['specific','measurable','achievable','relevant','timeBound'],issues);for(const key of ['specific','measurable','achievable','relevant','timeBound'])bool(diagnosis[key],`candidate.diagnosis.${key}`,issues,true);}
    const rewrites=array(root.rewrites,'candidate.rewrites',issues,1,3);
    for(const [i,item] of rewrites.entries()){const rewrite=row(item,`candidate.rewrites[${i}]`,issues);if(!rewrite)continue;const milestone=root.track==='milestone';exact(rewrite,`candidate.rewrites[${i}]`,['version','title','measure','dataSource','deadline'],['version','title','measure','dataSource','deadline','stages','acceptance'],issues);oneOf(rewrite.version,['strict','balanced','light'],`candidate.rewrites[${i}].version`,issues);text(rewrite.title,`candidate.rewrites[${i}].title`,issues,4,160);text(rewrite.measure,`candidate.rewrites[${i}].measure`,issues,4,300);text(rewrite.dataSource,`candidate.rewrites[${i}].dataSource`,issues,1,200);dateOrNull(rewrite.deadline,`candidate.rewrites[${i}].deadline`,issues);if(milestone){text(rewrite.acceptance,`candidate.rewrites[${i}].acceptance`,issues,4,400);if(/完成度\s*(从\s*)?0\s*%?.*100\s*%/u.test(String(rewrite.title)+String(rewrite.acceptance)))issue(issues,`candidate.rewrites[${i}]`,'pseudo_quantification','里程碑不得使用完成度百分比伪量化。');for(const [j,stageItem] of array(rewrite.stages,`candidate.rewrites[${i}].stages`,issues,2,5).entries()){const stage=row(stageItem,`candidate.rewrites[${i}].stages[${j}]`,issues);if(stage)exact(stage,`candidate.rewrites[${i}].stages[${j}]`,['name','deliverable','accept','due'],['name','deliverable','accept','due'],issues);}}}
    const missing=array(root.missingInfo,'candidate.missingInfo',issues,0,8);
    for(const [i,item] of missing.entries()){
      const info=row(item,`candidate.missingInfo[${i}]`,issues);if(!info)continue;
      exact(info,`candidate.missingInfo[${i}]`,['field','question'],['field','question','blocking'],issues);text(info.field,`candidate.missingInfo[${i}].field`,issues,1,120);text(info.question,`candidate.missingInfo[${i}].question`,issues,2,300);if('blocking'in info)bool(info.blocking,`candidate.missingInfo[${i}].blocking`,issues);
    }
    if(diagnosis?.achievable===null&&!missing.some(item=>{const info=item as Row;return /baseline|基线/iu.test(String(info?.field)+String(info?.question));}))issue(issues,'candidate.missingInfo','missing_baseline_question','无法判断可达性时必须追问基线。');
  },
  A4(value,context,issues){validateIssueList(value,'issues',['orphan','weight','duplicate','scope'],context,issues);},
  A5(value,context,issues){validateIssueList(value,'risks',['stalled','blocked','late','missing'],context,issues,'goalId','level');},
  A6(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['summary','evidenceRefs'],['summary','evidenceRefs'],issues);text(root.summary,'candidate.summary',issues,10,1200);validateEvidence(root.evidenceRefs,'candidate.evidenceRefs',context,issues);},
  A7(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['topics'],['topics'],issues);for(const [i,item] of array(root.topics,'candidate.topics',issues,1,12).entries()){const topic=row(item,`candidate.topics[${i}]`,issues);if(topic){exact(topic,`candidate.topics[${i}]`,['title','questions','followUp','evidenceRefs'],['title','questions','followUp','evidenceRefs'],issues);text(topic.title,`candidate.topics[${i}].title`,issues);texts(topic.questions,`candidate.topics[${i}].questions`,issues,1,6);text(topic.followUp,`candidate.topics[${i}].followUp`,issues);validateEvidence(topic.evidenceRefs,`candidate.topics[${i}].evidenceRefs`,context,issues);}}},
  A8(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['summary','actions','sourceFactIds'],['summary','actions','sourceFactIds'],issues);text(root.summary,'candidate.summary',issues,4,1200);texts(root.sourceFactIds,'candidate.sourceFactIds',issues,1,40);for(const [i,item] of array(root.actions,'candidate.actions',issues,1,20).entries()){const action=row(item,`candidate.actions[${i}]`,issues);if(action){exact(action,`candidate.actions[${i}]`,['title','ownerId','acceptance'],['title','ownerId','acceptance'],issues);text(action.title,`candidate.actions[${i}].title`,issues);allowedUnit(action.ownerId,`candidate.actions[${i}].ownerId`,context,issues);text(action.acceptance,`candidate.actions[${i}].acceptance`,issues);}}},
  A9(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['sampleSize','thresholdMet','themes'],['sampleSize','thresholdMet','themes'],issues);finite(root.sampleSize,'candidate.sampleSize',issues,0,100000,true);bool(root.thresholdMet,'candidate.thresholdMet',issues);if(root.thresholdMet!==true||context.anonymousThresholdMet===false)issue(issues,'candidate.thresholdMet','anonymous_threshold_required','未达到匿名门槛时不得生成主题。');if(context.anonymousSampleSize!==undefined&&root.sampleSize!==context.anonymousSampleSize)issue(issues,'candidate.sampleSize','anonymous_sample_size_changed','匿名样本数必须与服务器聚合结果一致。');for(const [i,item] of array(root.themes,'candidate.themes',issues,1,6).entries()){const theme=row(item,`candidate.themes[${i}]`,issues);if(theme){exact(theme,`candidate.themes[${i}]`,['label','tendency','basis'],['label','tendency','basis'],issues);text(theme.label,`candidate.themes[${i}].label`,issues);text(theme.tendency,`candidate.themes[${i}].tendency`,issues);text(theme.basis,`candidate.themes[${i}].basis`,issues);}}},
  A10(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['comment','evidenceRefs'],['comment','evidenceRefs'],issues);text(root.comment,'candidate.comment',issues,10,1200);validateEvidence(root.evidenceRefs,'candidate.evidenceRefs',context,issues);},
  A11(value,_context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['findings'],['findings'],issues);for(const [i,item] of array(root.findings,'candidate.findings',issues,1,20).entries()){const finding=row(item,`candidate.findings[${i}]`,issues);if(finding){exact(finding,`candidate.findings[${i}]`,['text','issue','rewrite'],['text','issue','rewrite'],issues);text(finding.text,`candidate.findings[${i}].text`,issues);text(finding.issue,`candidate.findings[${i}].issue`,issues);text(finding.rewrite,`candidate.findings[${i}].rewrite`,issues);}}},
  A12(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['distribution','observations'],['distribution','observations'],issues);const actual:unknown[]=[];for(const [i,item] of array(root.distribution,'candidate.distribution',issues,1,100).entries()){const group=row(item,`candidate.distribution[${i}]`,issues);if(!group)continue;exact(group,`candidate.distribution[${i}]`,['scopeId','count','grades'],['scopeId','count','grades'],issues);text(group.scopeId,`candidate.distribution[${i}].scopeId`,issues);allowedUnit(group.scopeId,`candidate.distribution[${i}].scopeId`,context,issues);finite(group.count,`candidate.distribution[${i}].count`,issues,0,100000,true);const grades=row(group.grades,`candidate.distribution[${i}].grades`,issues);if(grades)for(const [grade,count] of Object.entries(grades))finite(count,`candidate.distribution[${i}].grades.${grade}`,issues,0,100000,true);actual.push({scopeId:group.scopeId,count:group.count,grades:grades??{}});}if(context.observedDistribution&&distributionSignature(actual)!==distributionSignature(context.observedDistribution))issue(issues,'candidate.distribution','distribution_changed','评分分布必须与服务器确定性聚合结果一致。');for(const [i,item] of array(root.observations,'candidate.observations',issues,0,100).entries()){const observation=row(item,`candidate.observations[${i}]`,issues);if(observation){exact(observation,`candidate.observations[${i}]`,['scopeId','reason'],['scopeId','reason'],issues);text(observation.scopeId,`candidate.observations[${i}].scopeId`,issues);allowedUnit(observation.scopeId,`candidate.observations[${i}].scopeId`,context,issues);text(observation.reason,`candidate.observations[${i}].reason`,issues);}}},
  A13(value,context,issues){validatePip(value,context,issues);},
  A14(value,context,issues){const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',['budgetCents','rows','risks'],['budgetCents','rows','risks'],issues);finite(root.budgetCents,'candidate.budgetCents',issues,0,Number.MAX_SAFE_INTEGER,true);if(context.budgetCents!==undefined&&root.budgetCents!==context.budgetCents)issue(issues,'candidate.budgetCents','budget_changed','预算必须与服务器确认的场景输入一致。');for(const [i,item] of array(root.rows,'candidate.rows',issues,1,100).entries()){const scenario=row(item,`candidate.rows[${i}]`,issues);if(!scenario)continue;exact(scenario,`candidate.rows[${i}]`,['subjectId','annualBand','increaseBasisPoints'],['subjectId','annualBand','increaseBasisPoints'],issues);allowedUnit(scenario.subjectId,`candidate.rows[${i}].subjectId`,context,issues);if(typeof scenario.annualBand!=='string'||!/^[A-Za-z0-9]+\s*-\s*[A-Za-z0-9]+$/u.test(scenario.annualBand))issue(issues,`candidate.rows[${i}].annualBand`,'invalid_band','只能使用薪酬带宽区间。');else if(context.allowedAnnualBands?.[String(scenario.subjectId)]!==undefined&&context.allowedAnnualBands[String(scenario.subjectId)]!==scenario.annualBand)issue(issues,`candidate.rows[${i}].annualBand`,'band_changed','薪酬带宽必须与服务器确认的场景输入一致。');finite(scenario.increaseBasisPoints,`candidate.rows[${i}].increaseBasisPoints`,issues,0,10000,true);}texts(root.risks,'candidate.risks',issues,0,20);},
};

function distributionSignature(value:unknown){
  if(!Array.isArray(value))return '';
  return JSON.stringify(value.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return item;
    const row=item as Row,grades=row.grades&&typeof row.grades==='object'&&!Array.isArray(row.grades)?row.grades as Row:{};
    return {scopeId:String(row.scopeId??''),count:Number(row.count),grades:Object.fromEntries(Object.entries(grades).sort(([left],[right])=>left.localeCompare(right)))};
  }).sort((left,right)=>String((left as Row)?.scopeId??'').localeCompare(String((right as Row)?.scopeId??''))));
}

function validateIssueList(value:unknown,listKey:string,kinds:readonly string[],context:PerformanceAiValidationContext,issues:Issue[],idKey='subjectId',kindKey='type'){
  const root=row(value,'candidate',issues);if(!root)return;exact(root,'candidate',[listKey],[listKey],issues);
  for(const [i,item] of array(root[listKey],`candidate.${listKey}`,issues,1,100).entries()){
    const entry=row(item,`candidate.${listKey}[${i}]`,issues);if(!entry)continue;exact(entry,`candidate.${listKey}[${i}]`,[idKey,kindKey,'reason','evidenceRefs'],[idKey,kindKey,'reason','evidenceRefs'],issues);text(entry[idKey],`candidate.${listKey}[${i}].${idKey}`,issues);oneOf(entry[kindKey],kinds,`candidate.${listKey}[${i}].${kindKey}`,issues);text(entry.reason,`candidate.${listKey}[${i}].reason`,issues,4,500);validateEvidence(entry.evidenceRefs,`candidate.${listKey}[${i}].evidenceRefs`,context,issues);
  }
}

function validateDeliverable(root:Row,context:PerformanceAiValidationContext,issues:Issue[]){
  exact(root,'candidate',['mode','matrix','missingInfo'],['mode','matrix','missingInfo'],issues);
  const matrix=row(root.matrix,'candidate.matrix',issues);if(!matrix)return;
  exact(matrix,'candidate.matrix',['rows','cols','cells','dodLinks'],['rows','cols','cells','dodLinks'],issues);
  const rowIds=new Set<string>(),colIds=new Set<string>();
  for(const [index,item] of array(matrix.rows,'candidate.matrix.rows',issues,1,12).entries()){
    const dimension=row(item,`candidate.matrix.rows[${index}]`,issues);if(!dimension)continue;
    exact(dimension,`candidate.matrix.rows[${index}]`,['id','name'],['id','name'],issues);allowedUnit(dimension.id,`candidate.matrix.rows[${index}].id`,context,issues);text(dimension.name,`candidate.matrix.rows[${index}].name`,issues);if(typeof dimension.id==='string')rowIds.add(dimension.id);
  }
  for(const [index,item] of array(matrix.cols,'candidate.matrix.cols',issues,1,8).entries()){
    const dimension=row(item,`candidate.matrix.cols[${index}]`,issues);if(!dimension)continue;
    exact(dimension,`candidate.matrix.cols[${index}]`,['id','name'],['id','name'],issues);text(dimension.id,`candidate.matrix.cols[${index}].id`,issues);text(dimension.name,`candidate.matrix.cols[${index}].name`,issues);if(typeof dimension.id==='string')colIds.add(dimension.id);
  }
  const cells=row(matrix.cells,'candidate.matrix.cells',issues);if(!cells)return;
  for(const [key,item] of Object.entries(cells)){
    const [rowId,colId,...extra]=key.split(':');if(extra.length||!rowIds.has(rowId)||!colIds.has(colId))issue(issues,`candidate.matrix.cells.${key}`,'matrix_coordinate_invalid','矩阵格子不属于已声明的行列。');
    const cell=row(item,`candidate.matrix.cells.${key}`,issues);if(!cell)continue;
    exact(cell,`candidate.matrix.cells.${key}`,['owners','na','deliverable','dod','checkpoints','dependsOn'],['owners','na','deliverable','dod','checkpoints','dependsOn'],issues);bool(cell.na,`candidate.matrix.cells.${key}.na`,issues);
    const owners=array(cell.owners,`candidate.matrix.cells.${key}.owners`,issues,0,20);
    if(owners.length>1)issue(issues,`candidate.matrix.cells.${key}.owners`,'deliverable_owner_collision','交付物只能有一个主责。');
    for(const [index,owner] of owners.entries())allowedUnit(owner,`candidate.matrix.cells.${key}.owners[${index}]`,context,issues);
    for(const [index,dependency] of array(cell.dependsOn,`candidate.matrix.cells.${key}.dependsOn`,issues,0,8).entries())allowedUnit(dependency,`candidate.matrix.cells.${key}.dependsOn[${index}]`,context,issues);
    if(cell.na!==true&&owners.length){text(cell.deliverable,`candidate.matrix.cells.${key}.deliverable`,issues,2,300);text(cell.dod,`candidate.matrix.cells.${key}.dod`,issues,2,400);array(cell.checkpoints,`candidate.matrix.cells.${key}.checkpoints`,issues,2,8).forEach((checkpoint,index)=>text(checkpoint,`candidate.matrix.cells.${key}.checkpoints[${index}]`,issues));}
    const acceptance=String(cell.dod??'');if(/(?:完成度|进度|百分比)\s*(?:达到|为|至)?\s*100\s*%/u.test(acceptance)&&!/(?:单据|业务单据|覆盖)\s*100\s*%/u.test(acceptance))issue(issues,`candidate.matrix.cells.${key}.dod`,'pseudo_acceptance','请使用可回答是或否的验收标准，不要使用完成度百分比。');
  }
  for(const [index,item] of array(matrix.dodLinks,'candidate.matrix.dodLinks',issues,1,12).entries()){
    const link=row(item,`candidate.matrix.dodLinks[${index}]`,issues);if(!link)continue;exact(link,`candidate.matrix.dodLinks[${index}]`,['text','cell'],['text','cell'],issues);text(link.text,`candidate.matrix.dodLinks[${index}].text`,issues,4,400);if(typeof link.cell!=='string'||!cells[link.cell])issue(issues,`candidate.matrix.dodLinks[${index}].cell`,'matrix_coordinate_invalid','完成判据必须指向存在的格子。');
  }
  for(const [index,item] of array(root.missingInfo,'candidate.missingInfo',issues,0,8).entries()){const info=row(item,`candidate.missingInfo[${index}]`,issues);if(info){exact(info,`candidate.missingInfo[${index}]`,['field','question'],['field','question'],issues);text(info.field,`candidate.missingInfo[${index}].field`,issues);text(info.question,`candidate.missingInfo[${index}].question`,issues);}}
}

function validatePip(value:unknown,context:PerformanceAiValidationContext,issues:Issue[]){
  const root=row(value,'candidate',issues);if(!root)return;
  const keys=['contextSummary','gaps','objectives','supportPlan','checkpoints','successCriteria','evaluationMethod','managerCommitments','employeeRightsNote','riskFlags','legalNotes'];exact(root,'candidate',keys,keys,issues);
  text(root.contextSummary,'candidate.contextSummary',issues,10,800);text(root.successCriteria,'candidate.successCriteria',issues,10,600);text(root.evaluationMethod,'candidate.evaluationMethod',issues,4,600);text(root.employeeRightsNote,'candidate.employeeRightsNote',issues,10,600);texts(root.managerCommitments,'candidate.managerCommitments',issues,1,10);texts(root.riskFlags,'candidate.riskFlags',issues,0,20);texts(root.legalNotes,'candidate.legalNotes',issues,2,10);
  for(const [i,item] of array(root.gaps,'candidate.gaps',issues,1,6).entries()){const gap=row(item,`candidate.gaps[${i}]`,issues);if(gap){exact(gap,`candidate.gaps[${i}]`,['factId','area','current','expected','gapType','typeNote'],['factId','area','current','expected','gapType','typeNote'],issues);text(gap.factId,`candidate.gaps[${i}].factId`,issues);text(gap.area,`candidate.gaps[${i}].area`,issues);text(gap.current,`candidate.gaps[${i}].current`,issues);text(gap.expected,`candidate.gaps[${i}].expected`,issues);oneOf(gap.gapType,['skill','will','environment'],`candidate.gaps[${i}].gapType`,issues);text(gap.typeNote,`candidate.gaps[${i}].typeNote`,issues);if(!(context.allowedFactIds??[]).includes(String(gap.factId)))issue(issues,`candidate.gaps[${i}].factId`,'fact_not_authorized','差距必须来自已授权事实。');}}
  let weight=0;for(const [i,item] of array(root.objectives,'candidate.objectives',issues,1,4).entries()){const objective=row(item,`candidate.objectives[${i}]`,issues);if(objective){exact(objective,`candidate.objectives[${i}]`,['title','measure','target','deadline','weight'],['title','measure','target','deadline','weight'],issues);text(objective.title,`candidate.objectives[${i}].title`,issues);text(objective.measure,`candidate.objectives[${i}].measure`,issues);text(objective.target,`candidate.objectives[${i}].target`,issues);finite(objective.weight,`candidate.objectives[${i}].weight`,issues,0,1);weight+=typeof objective.weight==='number'?objective.weight:0;}}if(Math.abs(weight-1)>.01)issue(issues,'candidate.objectives','pip_weight_invalid','PIP 目标权重合计必须为 1。');
  const supportTypes=new Set<string>();for(const [i,item] of array(root.supportPlan,'candidate.supportPlan',issues,2,20).entries()){const support=row(item,`candidate.supportPlan[${i}]`,issues);if(support){exact(support,`candidate.supportPlan[${i}]`,['type','item','provider','frequency'],['type','item','provider','frequency'],issues);oneOf(support.type,['training','mentoring','tooling','workload'],`candidate.supportPlan[${i}].type`,issues);supportTypes.add(String(support.type));text(support.item,`candidate.supportPlan[${i}].item`,issues,4,300);text(support.provider,`candidate.supportPlan[${i}].provider`,issues,1,200);text(support.frequency,`candidate.supportPlan[${i}].frequency`,issues,1,200);}}if(supportTypes.size<2)issue(issues,'candidate.supportPlan','pip_support_types_insufficient','支持措施必须覆盖至少两个不同类型。');
  for(const [i,item] of array(root.checkpoints,'candidate.checkpoints',issues,1,20).entries()){const checkpoint=row(item,`candidate.checkpoints[${i}]`,issues);if(checkpoint){exact(checkpoint,`candidate.checkpoints[${i}]`,['dateOffsetDays','focus','form'],['dateOffsetDays','focus','form'],issues);finite(checkpoint.dateOffsetDays,`candidate.checkpoints[${i}].dateOffsetDays`,issues,1,365,true);text(checkpoint.focus,`candidate.checkpoints[${i}].focus`,issues);text(checkpoint.form,`candidate.checkpoints[${i}].form`,issues);}}
  const serialized=JSON.stringify(root);for(const word of pipBanned)if(serialized.includes(word))issue(issues,'candidate','pip_redline','PIP 草案包含惩罚性、威胁性或人格化措辞。');
}

export function validatePerformanceAiOutput(feature:string,value:unknown,context:PerformanceAiValidationContext={}):PerformanceAiValidationResult{
  const issues:Issue[]=[];
  if(!PERFORMANCE_AI_FEATURES.includes(feature as PerformanceAiFeature)){issue(issues,'feature','invalid_feature','未知的绩效 AI 能力。');return {valid:false,issues,candidate:null};}
  recursiveSafety(value,'candidate',context,issues);
  validators[feature as PerformanceAiFeature](value,context,issues);
  return issues.length?{valid:false,issues,candidate:null}:{valid:true,issues:[],candidate:value};
}
