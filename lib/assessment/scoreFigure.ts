import {dimensionChartRows} from './reportVisuals';
import type {AssessmentProfile} from './profile';

const axisLabels=['心智','人际','变革','推进','自知','迁移','驱动','创造'];
const point=(index:number,r:number)=>{
  const angle=index*Math.PI/4;
  return {x:50+r*Math.sin(angle),y:50-r*Math.cos(angle)};
};
const pct=(value:number)=>value.toFixed(3)+'%';
const polygon=(points:Array<{x:number;y:number}>)=>'polygon('+points.map(p=>pct(p.x)+' '+pct(p.y)).join(',')+')';
const radius=35;
export const gridPolygon=polygon(axisLabels.map((_,i)=>point(i,50)));
export const rings=[1,2,3,4,5].map(n=>pct(2*radius*n/5));
export const starWidths=(score:number)=>[0,1,2,3,4].map(i=>Math.min(1,Math.max(0,score-i))*100+'%');

export function scoreFigure(profile:AssessmentProfile){
  const rows=dimensionChartRows(profile);
  if(rows.some(d=>d.score===null))return {rows,radar:null};
  const points=rows.map(({score},i)=>point(i,radius*score!/5));
  const axes=points.map((p,i)=>{
    const next=points[(i+1)%points.length],label=point(i,46);
    const dx=next.x-p.x,dy=next.y-p.y;
    const offset=i%2===0?0:1;
    return {id:rows[i].id,short:axisLabels[i],axis:i*45+'deg',
      x:pct(p.x),y:pct(p.y),labelX:pct(label.x),labelY:pct(label.y+offset*(i===1||i===7?-1:1)),
      width:pct(Math.hypot(dx,dy)),angle:Math.atan2(dy,dx)+'rad'};
  });
  return {rows,radar:{axes,shape:polygon(points)}};
}

export const SCORE_VISUAL_CSS=`
.potential-viz{container-type:inline-size;margin:0;min-width:0;--viz-color:var(--hr-brand);--viz-line:var(--hr-border);--viz-ink:var(--hr-text);print-color-adjust:exact;-webkit-print-color-adjust:exact}
.potential-viz .viz-layout{display:grid;grid-template-columns:minmax(250px,0.86fr) minmax(0,1.14fr);align-items:center;gap:28px}
.potential-viz .viz-layout[data-partial]{grid-template-columns:minmax(0,1fr)}
.potential-viz .viz-radar{position:relative;isolation:isolate;aspect-ratio:1;width:100%;max-width:390px;margin:auto;color:var(--viz-ink)}
.potential-viz .viz-ring,.potential-viz .viz-spoke,.potential-viz .viz-shape,.potential-viz .viz-edge,.potential-viz .viz-mark,.potential-viz .viz-axis{position:absolute;display:block}
.potential-viz .viz-ring{left:50%;top:50%;transform:translate(-50%,-50%);aspect-ratio:1;background:var(--viz-line)}
.potential-viz .viz-ring::after{content:"";position:absolute;inset:1px;clip-path:inherit;background:var(--hr-surface)}
.potential-viz .viz-spoke{height:35%;width:1px;left:50%;top:15%;transform-origin:bottom;background:var(--viz-line)}
.potential-viz .viz-shape{inset:0;background:color-mix(in srgb,var(--viz-color) 16%,transparent)}
.potential-viz .viz-edge{height:2px;margin-top:-1px;transform-origin:0 50%;background:var(--viz-color)}
.potential-viz .viz-mark{transform:translate(-50%,-50%);width:9px;height:9px;border:2px solid var(--hr-surface);border-radius:50%;background:var(--viz-color);box-shadow:0 0 0 1px var(--viz-color)}
.potential-viz .viz-axis{transform:translate(-50%,-50%);font-size:14px;line-height:1.3;font-weight:550;white-space:nowrap}
.potential-viz .viz-radar .viz-axis[data-side="left"]{transform:translate(-30%,-50%)}
.potential-viz .viz-radar .viz-axis[data-side="right"]{transform:translate(-70%,-50%)}
.potential-viz .viz-scores{list-style:none;display:grid;grid-template-columns:minmax(0,1fr);margin:0;padding:0;gap:0;font-variant-numeric:tabular-nums}
.potential-viz .viz-scores .score-row{display:grid;grid-template-columns:minmax(0,1fr) max-content 2.1em;align-items:center;gap:4px 12px;min-height:46px;font-size:16px;padding:8px 0;margin:0;border-bottom:1px solid var(--viz-line)}
.potential-viz .viz-scores .score-row:last-child{border-bottom:0}
.potential-viz .viz-scores .score-row strong{font-size:17px;color:var(--viz-ink);text-align:right;font-weight:650;white-space:nowrap}
.potential-viz .score-row[data-missing] strong{grid-column:2/4;font-size:14px;color:var(--color-text-muted,var(--hr-text))}
.potential-viz .viz-stars{display:inline-flex;align-items:center;justify-content:flex-end;gap:3px;white-space:nowrap;line-height:1}
.potential-viz .viz-star{display:block;width:19px;height:19px;clip-path:polygon(50% 1%,64% 33%,99% 37%,73% 61%,80% 97%,50% 79%,20% 97%,27% 61%,1% 37%,36% 33%);background:color-mix(in srgb,var(--viz-ink) 16%,var(--hr-surface))}
.potential-viz .viz-star i{display:block;height:100%;background:var(--viz-color)}
@container (max-width:810px){
 .potential-viz .viz-layout{grid-template-columns:minmax(220px,.78fr) minmax(0,1.22fr);gap:18px}
 .potential-viz .viz-scores .score-row{font-size:14px;column-gap:8px}
 .potential-viz .viz-star{width:17px;height:17px}
}
@container (max-width:650px){
 .potential-viz .viz-layout{grid-template-columns:minmax(0,1fr);gap:12px}
 .potential-viz .viz-radar{max-width:308px}
}
@container (max-width:365px){
 .potential-viz .viz-stars{gap:2px}
 .potential-viz .viz-star{width:16px;height:16px}
}
@media print{.potential-viz{break-inside:avoid}.potential-viz .viz-radar{max-width:270px}}
`;
