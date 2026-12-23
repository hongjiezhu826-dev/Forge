import {useCallback,useEffect,useId,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {CSSProperties,PointerEvent} from 'react';
import {Button} from '../../components/ui/Button';
import {CardButton} from '../../components/ui/CardButton';
import {PersonAvatar} from '../../components/ui/PersonAvatar';
import type {ProjectStakeholder,StakeholderHistoryItem,StakeholderScore} from '../../../lib/projects/stakeholders/types';

const quadrants = [
  {tone:'priority',short:'重点争取',label:'重点争取区',description:'（高影响 · 低支持）'},
  {tone:'alliance',short:'核心同盟',label:'核心同盟区',description:'（高影响 · 高支持）'},
  {tone:'routine',short:'常规同步',label:'常规同步区',description:''},
  {tone:'friendly',short:'友好维护',label:'友好维护区',description:''},
] as const;

export function stakeholderQuadrant(power:number,support:number){
  return quadrants[(power>=5?0:2)+(support>=5?1:0)];
}

const compactQuery = '(max-width: 767px), (pointer: coarse)';
const isCompact = () => window.matchMedia?.(compactQuery).matches ?? false;
const serverCompact = () => false;

function subscribeCompact(listener:()=>void){
  const media = window.matchMedia?.(compactQuery);
  media?.addEventListener('change',listener);
  return () => media?.removeEventListener('change',listener);
}

type Scores = Pick<StakeholderScore,'power'|'support'>;
type ScoreHandler = (id:string,power:number,support:number)=>Promise<void>;
type Preview = Scores & {id:string; dragging:boolean};
type Gesture = Scores & {
  id:string;
  pointerId:number;
  button:HTMLButtonElement;
  x:number;
  y:number;
  width:number;
  height:number;
  moved:boolean;
};

type MapProps = {
  people:ProjectStakeholder[];
  selectedId:string;
  history:StakeholderHistoryItem[];
  visible:boolean;
  editable:boolean;
  busy:boolean;
  onSelect:(id:string,source?:HTMLElement)=>void;
  onScore:ScoreHandler;
};

const scoreFields = [{key:'power',label:'影响力'},{key:'support',label:'支持度'}] as const;
const boundedScore = (value:number) => Math.max(0,Math.min(10,value));
const point = ({power,support}:Scores) => ({x:support*10,y:(10-power)*10});

function coordinateLabel({power,support}:Scores,dragging=false){
  const format = dragging ? (value:number)=>value.toFixed(1) : String;
  return `支持度 ${format(support)} · 影响力 ${format(power)}`;
}

function concernExcerpt(concern:string){
  const trimmed = concern.trim();
  return trimmed.length>40 ? `${trimmed.slice(0,40)}…` : trimmed;
}

function positionSlots(people:ProjectStakeholder[]){
  const coincident = new Map<string,ProjectStakeholder[]>();
  for(const person of people){
    const key = `${person.support}:${person.power}`;
    const group = coincident.get(key) ?? [];
    group.push(person);
    coincident.set(key,group);
  }
  return [...coincident.values()].flatMap(group =>
    group.sort((a,b)=>a.id.localeCompare(b.id)).map((person,index)=>({
      person,
      overlap:group.length,
      offset:group.length>1 ? (index/(group.length-1)-0.5)*2 : 0,
    })),
  );
}

function dragScores(gesture:Gesture,event:PointerEvent<HTMLButtonElement>):Scores|undefined{
  const dx = event.clientX-gesture.x;
  const dy = event.clientY-gesture.y;
  if(!gesture.moved && Math.hypot(dx,dy)<=4)return;
  gesture.moved = true;
  // Preserve the grab point within a pill, including its overlap offset.
  return {
    power:boundedScore(gesture.power-dy/gesture.height*10),
    support:boundedScore(gesture.support+dx/gesture.width*10),
  };
}

function releaseCapture(gesture:Gesture){
  if(gesture.button.hasPointerCapture(gesture.pointerId)){
    gesture.button.releasePointerCapture(gesture.pointerId);
  }
}

function ScoreStepper({person,busy,onScore}:{person:ProjectStakeholder;busy:boolean;onScore:ScoreHandler}){
  const [scores,setScores] = useState<Scores>({power:person.power,support:person.support});
  const unchanged = person.positioned && scores.power===person.power && scores.support===person.support;
  return <div className="stakeholder-score-controls" role="group" aria-label={`调整 ${person.name} 的定位`}>
    {scoreFields.map(({key,label})=><div className="stakeholder-score-field" role="group" aria-label={label} key={key}>
      <span>{label}</span>
      <Button aria-label={`减少${label}`} disabled={busy||scores[key]===0}
        onClick={()=>setScores(current=>({...current,[key]:boundedScore(current[key]-1)}))}>−</Button>
      <output aria-label={label}>{scores[key]}</output>
      <Button aria-label={`增加${label}`} disabled={busy||scores[key]===10}
        onClick={()=>setScores(current=>({...current,[key]:boundedScore(current[key]+1)}))}>+</Button>
    </div>)}
    <Button variant="primary" disabled={busy||unchanged} onClick={()=>void onScore(person.id,scores.power,scores.support)}>更新定位</Button>
  </div>;
}

export function StakeholderMap({people,selectedId,history,visible,editable,busy,onSelect,onScore}:MapProps){
  const mapId = useId();
  const plot = useRef<HTMLDivElement>(null);
  const press = useRef<Gesture|null>(null);
  const suppressClick = useRef<string|null>(null);
  const [preview,setPreview] = useState<Preview|null>(null);
  const [prevCoords,setPrevCoords] = useState<Record<string,Scores>>(() =>
    Object.fromEntries(people.map(person => [person.id, { power: person.power, support: person.support }])),
  );
  const [leaps,setLeaps] = useState<Array<{ id: string; key: string; from: { x: number; y: number }; to: { x: number; y: number } }>>([]);

  const coordSignature = people.map(person => `${person.id}:${person.power}:${person.support}`).join("|");
  const prevSignature = Object.entries(prevCoords).map(([id, score]) => `${id}:${score.power}:${score.support}`).join("|");
  if (coordSignature !== prevSignature) {
    const nextLeaps: Array<{ id: string; key: string; from: { x: number; y: number }; to: { x: number; y: number } }> = [];
    for (const person of people) {
      const before = prevCoords[person.id];
      if (before && (before.power !== person.power || before.support !== person.support)) {
        nextLeaps.push({
          id: person.id,
          key: `${person.id}:${before.power},${before.support}->${person.power},${person.support}`,
          from: point(before),
          to: point(person),
        });
      }
    }
    setPrevCoords(Object.fromEntries(people.map(person => [person.id, { power: person.power, support: person.support }])));
    if (nextLeaps.length) setLeaps(nextLeaps);
  }

  useEffect(() => {
    if (!leaps.length) return;
    const timer = window.setTimeout(() => setLeaps([]), 800);
    return () => window.clearTimeout(timer);
  }, [leaps]);
  const compact = useSyncExternalStore(subscribeCompact,isCompact,serverCompact);
  const canDrag = visible && editable && !busy && !compact;
  const isDragging = canDrag && preview?.dragging === true;
  const slots = useMemo(()=>positionSlots(people),[people]);
  const trails = useMemo(()=>[...history].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)),[history]);
  const selected = people.find(person=>person.id===selectedId);
  const selectedConcern = selected ? concernExcerpt(selected.concern) : '';

  const cancelDrag = useCallback((pointerId?:number)=>{
    const gesture = press.current;
    if(!gesture || (pointerId!==undefined && pointerId!==gesture.pointerId))return;
    press.current = null;
    suppressClick.current = gesture.id;
    releaseCapture(gesture);
    setPreview(null);
  },[]);

  useEffect(()=>{
    if(canDrag)return ()=>cancelDrag();
  },[canDrag,cancelDrag]);

  function startDrag(event:PointerEvent<HTMLButtonElement>,person:ProjectStakeholder){
    suppressClick.current = null;
    if(!canDrag || !event.isPrimary || event.button!==0 || event.pointerType==='touch')return;
    const {width,height} = plot.current!.getBoundingClientRect();
    if(!width || !height)return;
    const button = event.currentTarget;
    button.setPointerCapture(event.pointerId);
    press.current = {
      id:person.id,button,pointerId:event.pointerId,x:event.clientX,y:event.clientY,
      power:person.power,support:person.support,width,height,moved:false,
    };
  }

  function moveDrag(event:PointerEvent<HTMLButtonElement>){
    const gesture = press.current;
    if(!canDrag || gesture?.pointerId!==event.pointerId)return;
    const scores = dragScores(gesture,event);
    if(scores)setPreview({id:gesture.id,...scores,dragging:true});
  }

  function finishDrag(event:PointerEvent<HTMLButtonElement>){
    const gesture = press.current;
    if(gesture?.pointerId!==event.pointerId)return;
    if(!canDrag){cancelDrag(event.pointerId);return;}
    const scores = dragScores(gesture,event);
    press.current = null;
    releaseCapture(gesture);
    if(!scores)return;
    suppressClick.current = gesture.id;
    const pending:Preview = {id:gesture.id,power:Math.round(scores.power),support:Math.round(scores.support),dragging:false};
    setPreview(pending);
    void onScore(pending.id,pending.power,pending.support).finally(()=>{
      setPreview(current=>current===pending?null:current);
    });
  }

  if(!visible)return null;
  return <section className="stakeholder-map" aria-label="干系人影响力与支持度四象限">
    <div className="stakeholder-chart" data-compact={compact} data-draggable={canDrag} data-dragging={isDragging}>
      <div className="stakeholder-quadrants">
        {quadrants.map(quadrant=><div className="stakeholder-quadrant-corner" key={quadrant.tone}>
          <span className="stakeholder-quadrant" data-quadrant={quadrant.tone}>
            {compact?quadrant.short:quadrant.label+quadrant.description}
          </span>
        </div>)}
      </div>
      <span className="stakeholder-axis stakeholder-axis--power">影响力 0 → 10</span>
      <span className="stakeholder-axis stakeholder-axis--support">支持度 0 → 10</span>
      <div className="stakeholder-plot" ref={plot}>
        <svg className="stakeholder-trails" aria-hidden="true">
          <defs>
            <marker id={`${mapId}-arrow`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M 0 0 L 8 4 L 0 8 Z" fill="currentColor"/>
            </marker>
          </defs>
          {trails.map(item=>{
            const before = point(item.before), after = point(item.after);
            const middleX = `${(before.x+after.x)/2}%`, middleY = `${(before.y+after.y)/2}%`;
            return <g key={item.id}>
              <line x1={`${before.x}%`} y1={`${before.y}%`} x2={middleX} y2={middleY} markerEnd={`url(#${mapId}-arrow)`}/>
              <line x1={middleX} y1={middleY} x2={`${after.x}%`} y2={`${after.y}%`}/>
            </g>;
          })}
          {leaps.map(leap => (
            <line
              key={leap.key}
              className="stakeholder-leap-trail"
              x1={`${leap.from.x}%`}
              y1={`${leap.from.y}%`}
              x2={`${leap.to.x}%`}
              y2={`${leap.to.y}%`}
            />
          ))}
        </svg>
        {slots.map(({person,overlap,offset})=>{
          const picked = person.id===selectedId;
          const dragging = isDragging && preview.id===person.id;
          const score = editable && preview?.id===person.id && (!preview.dragging || dragging) ? preview : person;
          const {x,y} = point(score);
          const style = {
            '--stakeholder-x':x,
            '--stakeholder-y':y,
            '--stakeholder-offset-x':`${8*offset}px`,
            '--stakeholder-offset-y':`${12*offset}px`,
            '--stakeholder-avatar-size':`${26+score.power}px`,
          } as CSSProperties;
          const tipId = `${mapId}-tip-${person.id}`;
          const concern = concernExcerpt(person.concern);
          return <div className="stakeholder-position" key={person.id} style={style} data-selected={picked} data-dragging={dragging} data-leaping={leaps.some(leap => leap.id === person.id) || undefined}>
            <div className="stakeholder-marker" data-tip-side={score.power>=5?'below':'above'}>
              <CardButton className="stakeholder-bubble"
                aria-label={`在地图上选择 ${person.name}`}
                aria-pressed={picked}
                aria-describedby={tipId}
                onPointerDown={event=>startDrag(event,person)}
                onPointerMove={moveDrag}
                onPointerUp={finishDrag}
                onPointerCancel={event=>cancelDrag(event.pointerId)}
                onLostPointerCapture={event=>cancelDrag(event.pointerId)}
                onClick={event=>{
                  if(event.detail>0 && suppressClick.current===person.id){
                    suppressClick.current = null;
                    return;
                  }
                  onSelect(person.id,event.currentTarget);
                }}>
                <PersonAvatar name={person.name} size="sm"/>
                <span className="stakeholder-bubble-copy"><strong>{person.name}</strong><span>{person.orgRole||'角色未填'}</span></span>
                {overlap>1 && !dragging && <span className="stakeholder-bubble-overlap" title={`同坐标 ${overlap} 人`} aria-hidden="true">{overlap} 人</span>}
              </CardButton>
              <span className="stakeholder-bubble-tip" id={tipId} role="tooltip">
                <span>{coordinateLabel(score,dragging)}</span>
                {!dragging && concern && <span>顾虑 {concern}</span>}
                {!dragging && overlap>1 && <span>同坐标 {overlap} 人</span>}
              </span>
            </div>
          </div>;
        })}
      </div>
    </div>
    {selected && <p className="stakeholder-selection-tip">
      <strong>{selected.name}</strong>
      <span>{coordinateLabel(selected)}</span>
      {selectedConcern && <span>顾虑 {selectedConcern}</span>}
    </p>}
    {compact && editable && selected && <ScoreStepper key={`${selected.id}:${selected.revision}`}
      person={selected} busy={busy} onScore={onScore}/>}
  </section>;
}
