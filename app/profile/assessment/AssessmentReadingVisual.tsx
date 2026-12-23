import {ArrowRight,Compass,BatteryCharging,Footprints} from 'lucide-react';
import type {ReadingVisual} from '../../../lib/assessment/reportReadingVisuals';

export function AssessmentReadingVisual({visual}:{visual:ReadingVisual}){
 const Icon=visual.kind==='directions'?Compass:visual.kind==='conditions'?BatteryCharging:Footprints;
 return <figure className="assessment-reading-visual" data-reading-visual={visual.kind} aria-label={visual.title}>
  <figcaption><Icon size={22} aria-hidden="true"/>{visual.title}</figcaption>
  {visual.rows.map((row,index)=><div className="assessment-visual-row" key={index}>
   {visual.kind!=='conditions'&&<div className="assessment-visual-row-title"><span>{String(index+1).padStart(2,'0')}</span><b>{row.title}</b></div>}
   <div className="assessment-visual-cells">{row.cells.map((cell,i)=><div className="assessment-visual-cell" key={cell.label}>
    <div className="assessment-visual-label">{visual.kind==='practice'&&<span className="assessment-visual-step" aria-hidden="true">{i+1}</span>}<b>{cell.label}</b>{visual.kind!=='conditions'&&i<row.cells.length-1&&<ArrowRight size={18} aria-hidden="true"/>}</div>
    {cell.items?<ul>{cell.items.map((item,n)=><li key={n}>{item}</li>)}</ul>:<p>{cell.text}</p>}
   </div>)}</div>
  </div>)}
 </figure>;
}
