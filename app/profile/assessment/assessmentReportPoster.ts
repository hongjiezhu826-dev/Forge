'use client';

import type {AssessmentReport} from '../../../lib/assessment/contracts';
import {assessmentBriefText} from '../../../lib/assessment/profile';
import {jpegPagesPdf} from '../../../lib/client/jpegPdf';
import {reportBlocks} from '../../../lib/assessment/reportPresentation';

// Same paper / orange rule / square card language as qualificationStandardPoster.
const WIDTH=1600,HEIGHT=2260,MARGIN=72,GAP=28,PADDING=30;
const COLUMN=(WIDTH-MARGIN*2-GAP)/2,TOP=268,BOTTOM=HEIGHT-100;
type Row={text:string;heading:boolean;height:number};
type Card={title:string;rows:Row[]};
type PlacedCard=Card&{x:number;y:number;height:number};
type Palette={paper:string;ink:string;accent:string;line:string;subtle:string;muted:string};
function palette():Palette{
  const styles=getComputedStyle(document.documentElement);
  const token=(name:string,fallback:string)=>styles.getPropertyValue(name).trim()||fallback;
  return {paper:token('--color-surface','#FFFFFF'),ink:token('--color-ink','#111111'),accent:token('--color-accent','#EA580C'),line:token('--color-line','#D6D6D2'),subtle:token('--color-surface-subtle','#F4F4F2'),muted:token('--color-text-secondary','#555555')};
}
function font(ctx:CanvasRenderingContext2D,size=24,weight=400){ctx.font=`${weight} ${size}px 'Microsoft YaHei', 'PingFang SC', Helvetica, Arial, sans-serif`;}
function lines(ctx:CanvasRenderingContext2D,text:string,width:number){
  const result:string[]=[];
  for(const paragraph of text.split('\n')){
    let line='';for(const character of paragraph){
      if(line&&ctx.measureText(line+character).width>width){
        const chars=Array.from(line);
        if(/[，。？！：；、）》】」』”’%]/u.test(character)||/[（《【「『“‘]$/u.test(line)){
          const carry=chars.pop()!;result.push(chars.join(''));line=carry;
        }else{result.push(line);line='';}
      }
      line+=character;
    }
    result.push(line);
  }
  return result;
}
function cards(ctx:CanvasRenderingContext2D,text:string,title:string):Card[]{
  const result:Card[]=[];let current:Card={title,rows:[]};
  for(const block of reportBlocks(text)){
    if(block.kind==='heading'&&block.level===2){
      if(current.rows.length)result.push(current);
      current={title:block.text.slice(0,80),rows:[]};
      if(block.text.length>80){font(ctx,24,700);current.rows.push(...lines(ctx,block.text.slice(80),COLUMN-PADDING*2).map(text=>({text,heading:true,height:36})));}
      continue;
    }
    const heading=block.kind==='heading';font(ctx,24,heading?700:400);
    const wrapped=lines(ctx,(block.kind==='list'?'• ':'')+block.text,COLUMN-PADDING*2);
    current.rows.push(...wrapped.map((text,index)=>({text,heading,height:36+(index===wrapped.length-1?16:0)})));
  }
  if(current.rows.length)result.push(current);return result;
}
function paginate(ctx:CanvasRenderingContext2D,input:Card[]):PlacedCard[][]{
  const pages:PlacedCard[][]=[[]];let column=0,y=TOP;
  const advance=()=>{if(column===0)column=1;else{column=0;pages.push([]);}y=TOP;};
  for(const card of input){
    let offset=0,continued=false;
    while(offset<card.rows.length){
      const title=card.title+(continued?'（续）':'');font(ctx,28,700);
      const header=lines(ctx,title,COLUMN-PADDING*2).length*38+PADDING*2;
      // Keep each title with at least two text lines.
      if(BOTTOM-y<header+PADDING+104)advance();
      let end=offset,height=header+PADDING;
      while(end<card.rows.length&&y+height+card.rows[end].height<=BOTTOM){height+=card.rows[end].height;end++;}
      // Don't strand a subheading at the foot of a column.
      const fitted=end,fittedHeight=height;
      while(end<card.rows.length&&end>offset&&card.rows[end-1].heading){end--;height-=card.rows[end].height;}
      if(end===offset&&fitted>offset){end=fitted;height=fittedHeight;}
      if(end===offset){advance();continue;}
      pages.at(-1)!.push({title,rows:card.rows.slice(offset,end),x:MARGIN+column*(COLUMN+GAP),y,height});
      y+=height+GAP;offset=end;continued=true;
      if(offset<card.rows.length)advance();
    }
  }
  return pages;
}
function draw(ctx:CanvasRenderingContext2D,cards:PlacedCard[],colors:Palette,page:number,total:number,date:string){
  ctx.fillStyle=colors.paper;ctx.fillRect(0,0,WIDTH,HEIGHT);
  ctx.fillStyle=colors.ink;ctx.fillRect(0,0,WIDTH,12);ctx.fillStyle=colors.accent;ctx.fillRect(0,12,WIDTH,8);
  ctx.textBaseline='top';ctx.fillStyle=colors.accent;font(ctx,22,700);ctx.fillText('FORGE HR OS / 个人发展',MARGIN,64);
  ctx.fillStyle=colors.ink;font(ctx,54,800);ctx.fillText('个人测评报告',MARGIN,112);
  ctx.fillStyle=colors.muted;font(ctx,22);ctx.fillText(`生成于 ${date} · 多维简报与全文`,MARGIN,192);
  ctx.textAlign='right';ctx.fillText(`${page} / ${total}`,WIDTH-MARGIN,128);ctx.textAlign='left';
  for(const card of cards){
    const {x,y,height}=card;
    ctx.strokeStyle=colors.line;ctx.lineWidth=2;ctx.strokeRect(x+1,y+1,COLUMN-2,height-2);
    ctx.fillStyle=colors.accent;ctx.fillRect(x,y,7,height);
    font(ctx,28,700);const titleLines=lines(ctx,card.title,COLUMN-PADDING*2),header=titleLines.length*38+PADDING*2;
    ctx.fillStyle=colors.subtle;ctx.fillRect(x+8,y+2,COLUMN-10,header-2);
    ctx.fillStyle=colors.ink;titleLines.forEach((line,i)=>ctx.fillText(line,x+PADDING,y+PADDING+i*38));
    let cursor=y+header;
    for(const row of card.rows){font(ctx,24,row.heading?700:400);ctx.fillStyle=colors.ink;ctx.fillText(row.text,x+PADDING,cursor);cursor+=row.height;}
  }
  ctx.fillStyle=colors.muted;font(ctx,20);ctx.fillText('个人测评报告 · 按左列、右列顺序阅读',MARGIN,HEIGHT-54);
}
export async function assessmentPosterPages(report:AssessmentReport,generatedAt:string,format:'image/png'|'image/jpeg'='image/png'){
  await document.fonts?.ready;
  const canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=HEIGHT;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('当前浏览器无法生成报告图片，请使用文字全文导出。');
  const input=[...(report.profile?cards(ctx,assessmentBriefText(report.profile),'多维简报'):report.snapshot?cards(ctx,report.snapshot,'历史摘要'):[]),...cards(ctx,report.narrative,'展开分析')];
  const pages=paginate(ctx,input),colors=palette(),date=new Date(generatedAt).toLocaleDateString('zh-CN');
  const result:Array<{name:string;blob:Blob}>=[];
  try{
    for(let index=0;index<pages.length;index++){
      draw(ctx,pages[index],colors,index+1,pages.length,date);
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,format,0.94));
      if(!blob)throw new Error('报告图片生成失败，请重试，或使用文字全文导出。');
      result.push({name:`个人测评报告-${String(index+1).padStart(2,'0')}.${format==='image/jpeg'?'jpg':'png'}`,blob});
    }
    return result;
  }finally{canvas.width=0;canvas.height=0;}
}
export async function downloadAssessmentPdf(report:AssessmentReport,generatedAt:string){
  const pages=await assessmentPosterPages(report,generatedAt,'image/jpeg');
  const blob=await jpegPagesPdf(pages.map(page=>page.blob),WIDTH,HEIGHT);
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;
  link.download=`个人测评报告-${generatedAt.slice(0,10).replace(/[^0-9-]/g,'')}.pdf`;
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
