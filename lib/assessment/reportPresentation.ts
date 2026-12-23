export type ReportInline={text:string;strong:boolean};
export type ReportBlock={kind:'heading';level:2|3;text:string;id:string}|{kind:'paragraph'|'list'|'takeaway';text:string;id:string;inlines:ReportInline[]}|{kind:'table';text:string;id:string;inlines:ReportInline[];headers:ReportInline[][];rows:ReportInline[][][]};
type ReportHeading=Extract<ReportBlock,{kind:'heading'}>;
export function reportContents(blocks:ReportBlock[]){
  const sections:Array<{heading:ReportHeading;number:string;children:Array<{heading:ReportHeading;number:string}>}>=[];
  for(const heading of blocks){
    if(heading.kind!=='heading')continue;
    if(heading.level===2||!sections.length)sections.push({heading,number:String(sections.length+1),children:[]});
    else{const parent=sections.at(-1)!;parent.children.push({heading,number:`${parent.number}.${parent.children.length+1}`});}
  }
  return sections;
}

export function reportInlines(text:string):ReportInline[]{
  const parts:ReportInline[]=[];let cursor=0;
  for(const match of text.matchAll(/\*\*([^*]+)\*\*/gu)){
    if(match.index!>cursor)parts.push({text:text.slice(cursor,match.index),strong:false});
    parts.push({text:match[1],strong:true});cursor=match.index!+match[0].length;
  }
  if(cursor<text.length)parts.push({text:text.slice(cursor),strong:false});
  return parts.map(part=>({...part,text:part.text.replace(/\*\*/g,'')}));
}
function inlineSlice(parts:ReportInline[],start:number,end:number){
  let offset=0;const result:ReportInline[]=[];
  for(const part of parts){const from=Math.max(0,start-offset),to=Math.min(part.text.length,end-offset);if(to>from)result.push({...part,text:part.text.slice(from,to)});offset+=part.text.length;}
  return result;
}
export function splitLead(text:string){
  const plain=text.replace(/\*\*/g,'').trim(),match=plain.match(/^[\s\S]*?[。！？][”’」』]?/u);
  const lead=match?.[0]??plain;return {lead,rest:plain.slice(lead.length).trim()};
}
export function chapterLeadIds(blocks:ReportBlock[]){
  let first=true;const ids=new Set<string>();
  for(const block of blocks){if(block.kind==='heading'){if(block.level===2)first=true;}else if(block.kind==='takeaway'){first=false;}else if(first&&block.kind==='paragraph'){ids.add(block.id);first=false;}}
  return ids;
}

const retiredChapters=['任务方向的取舍与起步条件','实践安排与回看方式'];
function markdownHeading(line:string){
  const match=line.trim().match(/^(#{1,3})\s+(.+?)\s*#*$/u);
  if(match)return {level:match[1].length<3?2 as const:3 as const,text:match[2].replace(/\*\*/g,'').trim()};
}

// Exclude whole sections, including subheadings, without touching the saved report.
export function reportNarrative(text:string){
  text=text.replace(/^\s*(?:#{1,3}\s+)?(?:\*\*)?(?:《个人测评报告》|个人测评报告)(?:\*\*)?[ \t]*(?:\r?\n\s*|$)/u,'');
  if(!retiredChapters.some(title=>text.includes(title)))return text;
  let hiddenLevel=0;
  return text.split('\n').filter(line=>{
    const heading=markdownHeading(line);
    if(heading&&(!hiddenLevel||heading.level<=hiddenLevel)){
      const title=heading.text.replace(/^(?:第[一二三四五六七八九十\d]+章\s*|[一二三四五六七八九十\d]+[、.．]\s*)/u,'');
      hiddenLevel=retiredChapters.includes(title)?heading.level:0;
    }
    return !hiddenLevel;
  }).join('\n').trim();
}

// Model text stays text: no HTML injection, links, or executable Markdown.
export function reportBlocks(text:string):ReportBlock[]{
  const blocks:ReportBlock[]=[];
  let paragraph:string[]=[];
  const push=(kind:'paragraph'|'list'|'takeaway',value:string)=>{
    const inlines=reportInlines(value.trim()),cleaned=inlines.map(part=>part.text).join('');if(!cleaned)return;
    let offset=0;
    const append=(text:string)=>{blocks.push({kind,text,inlines:inlineSlice(inlines,offset,offset+text.length),id:`report-part-${blocks.length}`});offset+=text.length;};
    if(kind!=='paragraph'||cleaned.length<=240){append(cleaned);return;}
    const sentences=cleaned.match(/[\s\S]*?[。！？]+[”’」』]?|[\s\S]+$/gu)??[cleaned];
    let part='';
    for(const sentence of sentences){
      if(part.length>=100&&part.length+sentence.length>240){append(part);part='';}
      part+=sentence;
    }
    if(part)append(part);
  };
  const flush=()=>{push('paragraph',paragraph.join('\n'));paragraph=[];};
  const lines=reportNarrative(text).replace(/\r\n/g,'\n').split('\n');
  const cells=(line:string)=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split(/(?<!\\)\|/u).map(cell=>cell.trim().replace(/\\\|/g,'|'));
  for(let index=0;index<lines.length;index++){
    const line=lines[index];
    const header=cells(line),separator=cells(lines[index+1]??'');
    if(line.includes('|')&&header.length>=2&&header.length<=4&&separator.length===header.length&&separator.every(cell=>/^:?-{3,}:?$/.test(cell))){
      const rows:string[][]=[];let next=index+2;
      while(next<lines.length&&lines[next].includes('|')){const row=cells(lines[next]);if(row.length!==header.length)break;rows.push(row);next++;}
      if(rows.length){flush();blocks.push({kind:'table',id:`report-part-${blocks.length}`,text:lines.slice(index,next).join('\n'),inlines:[],headers:header.map(reportInlines),rows:rows.map(row=>row.map(reportInlines))});index=next-1;continue;}
    }
    if(/^\s*([-*_])(?:\s*\1){2,}\s*$/u.test(line)){flush();continue;}
    const heading=markdownHeading(line);
    if(heading){flush();blocks.push({kind:'heading',...heading,id:`report-part-${blocks.length}`});}
    else if(/^\s*>\s?/u.test(line)){flush();const takeaway=[line.replace(/^\s*>\s?/u,'')];while(/^\s*>\s?/u.test(lines[index+1]??'')){index++;takeaway.push(lines[index].replace(/^\s*>\s?/u,''));}push('takeaway',takeaway.join('\n'));}
    else if(/^\s*(?:[-*•]|\d+[.)、])\s+/u.test(line)){flush();push('list',line.replace(/^\s*(?:[-*•]|\d+[.)、])\s+/u,''));}
    else if(!line.trim())flush();else paragraph.push(line.trim());
  }
  flush();return blocks;
}
