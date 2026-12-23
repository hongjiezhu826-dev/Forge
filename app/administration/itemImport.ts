import {localizeSupplyItem,type SupplyLocale} from '../../features/administration/locale';
import {administrationText,administrationMessage} from '../../features/administration/uiMessages';
import type JSZip from 'jszip';
import type {SupplyItem} from '../../features/administration/contracts';
import {parseImportItem,supplyIdentity,type ImportItemInput} from '../../features/administration/importContracts';

export const ITEM_IMPORT_HEADERS=['物品名称','规格','分类','单位','初始库存','入库时间','安全库存'];
export type ItemImportRow={sourceRow:number;values:string[];input:ImportItemInput|null;errors:string[]};
export type ItemImportPreview={rows:ItemImportRow[];blankCount:number};
const MIB=1024*1024,MAX_FILE=5*MIB,MAX_EXPANDED=30*MIB,MAX_XML=8*MIB,MAX_PHYSICAL_ROW=10000;
/** Zero-stock rows have no user-supplied time; back-date by 5 minutes so a fast browser clock cannot fail the server's future-time guard. */
const CLOCK_SKEW_MS=5*60000;
const fail=()=>new Error('文件不是受支持的无密码 xlsx 工作簿，请使用导入模板。');

/** Inspect central directory before any decompression. ZIP64, encryption and unsupported methods are rejected. */
function zipMetadata(buffer:ArrayBuffer){
 const view=new DataView(buffer),length=view.byteLength;let end=-1;
 for(let i=length-22;i>=Math.max(0,length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===length){end=i;break;}
 if(end<0||view.getUint16(end+4,true)||view.getUint16(end+6,true))throw fail();
 const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true),offset=view.getUint32(end+16,true);
 if(!count||count>2000||view.getUint16(end+8,true)!==count||offset+size!==end)throw fail();
 let position=offset,total=0;const entries=new Map<string,number>(),decoder=new TextDecoder();
 for(let i=0;i<count;i++){
  if(position+46>end||view.getUint32(position,true)!==0x02014b50)throw fail();
  const flags=view.getUint16(position+8,true),method=view.getUint16(position+10,true),compressed=view.getUint32(position+20,true),expanded=view.getUint32(position+24,true),nameLength=view.getUint16(position+28,true),extra=view.getUint16(position+30,true),comment=view.getUint16(position+32,true),local=view.getUint32(position+42,true);
  if(flags&0x41||![0,8].includes(method)||expanded===0xffffffff||compressed===0xffffffff||position+46+nameLength+extra+comment>end||local+30>offset)throw fail();
  const name=decoder.decode(new Uint8Array(buffer,position+46,nameLength));
  if(entries.has(name)||name.includes('..')||name.includes('\\')||name.startsWith('/')||/vba|macro|activex|externallinks|embeddings|encryptedpackage/i.test(name))throw new Error('工作簿包含宏、外部链接、加密内容或不安全的文件路径。');
  if(view.getUint32(local,true)!==0x04034b50||view.getUint16(local+6,true)&0x41||view.getUint16(local+8,true)!==method)throw fail();
  const dataStart=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);if(dataStart+compressed>offset)throw fail();
  total+=expanded;if(total>MAX_EXPANDED)throw new Error('工作簿解压后不能超过 30 MiB。');
  if(expanded>Math.max(1,compressed)*100)throw new Error('工作簿压缩比例超过 100，请重新另存为 xlsx。');
  if(/\.xml$|\.rels$/i.test(name)&&expanded>MAX_XML)throw new Error('工作簿 XML 过大，请精简后导入。');
  entries.set(name,expanded);position+=46+nameLength+extra+comment;
 }
 if(position!==end||!entries.has('[Content_Types].xml')||!entries.has('xl/workbook.xml'))throw fail();return entries;
}
type EntryStream={on(event:'data',handler:(chunk:Uint8Array)=>void):void;on(event:'error'|'end',handler:(error?:Error)=>void):void;pause():void;resume():void};
function boundedEntry(entry:JSZip.JSZipObject,max:number):Promise<Uint8Array>{
 return new Promise((resolve,reject)=>{const chunks:Uint8Array[]=[],stream=(entry as unknown as {internalStream(type:'uint8array'):EntryStream}).internalStream('uint8array');let size=0,stopped=false;
  stream.on('data',chunk=>{if(stopped)return;size+=chunk.length;if(size>max){stopped=true;stream.pause();reject(new Error('工作簿实际解压大小超出声明范围。'));return;}chunks.push(chunk);});
  stream.on('error',reject);stream.on('end',()=>{if(stopped)return;if(size!==max){reject(fail());return;}const output=new Uint8Array(size);let offset=0;for(const chunk of chunks){output.set(chunk,offset);offset+=chunk.length;}resolve(output);});stream.resume();
 });
}
/** Row-index bound only: scanning opening tags keeps this linear even when a sheet tail is full of self-closing cells. */
export function assertWorksheetXmlBounds(xml:string){
 for(const match of xml.matchAll(/<(?:\w+:)?row\b[^>]*\br\s*=\s*["'](\d+)["']/gi))if(Number(match[1])>MAX_PHYSICAL_ROW)throw new Error('工作簿行号不能超过 10000，请删除多余空白行。');
}
export async function preflightItemWorkbook(buffer:ArrayBuffer){
 if(buffer.byteLength>MAX_FILE)throw new Error('文件不能超过 5 MiB。');const entries=zipMetadata(buffer),Zip=(await import('jszip')).default,zip=await Zip.loadAsync(buffer),decoder=new TextDecoder();
 for(const [name,size] of entries){const entry=zip.file(name);if(name.endsWith('/'))continue;if(!entry)throw fail();const bytes=await boundedEntry(entry,size);if(!/\.xml$|\.rels$/i.test(name))continue;const xml=decoder.decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw fail();
  if(/\.rels$/i.test(name)&&/TargetMode\s*=\s*["']External["']/i.test(xml))throw new Error('工作簿含有外部链接，请移除后导入。');
  if(name==='[Content_Types].xml')for(const override of xml.matchAll(/<(?:\w+:)?Override\b[^>]*>/gi))if(/PartName\s*=\s*["']\/xl\/workbook\.xml["']/i.test(override[0])&&/ContentType\s*=\s*["'][^"']*(?:macroEnabled|vbaProject|activeX)[^"']*["']/i.test(override[0]))throw new Error('不支持带宏的工作簿。');
  if(/^xl\/worksheets\/[^/]+\.xml$/i.test(name))assertWorksheetXmlBounds(xml);
 }
 return buffer;
}
function dateText(value:string,now:Date){
 const match=/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);if(!match)throw new Error('入库时间格式须为 yyyy-MM-dd HH:mm 或 yyyy-MM-dd HH:mm:ss。');
 const [,y,m,d,h,min,seconds='00']=match,local=`${y}-${m}-${d}T${h}:${min}:${seconds}.000Z`,ms=Date.parse(local);
 if(!Number.isFinite(ms)||new Date(ms).toISOString()!==local)throw new Error('入库时间无效，请检查日期和时分秒。');
 const utc=new Date(ms-8*3600000).toISOString();parseImportItem({id:'00000000-0000-4000-8000-000000000000',name:'x',unit:'x',specification:'',category:'',stockQuantity:0,safetyStock:0,occurredAt:utc},now);return utc;
}
export async function parseItemImportFile(file:File,items:SupplyItem[],now=new Date()):Promise<ItemImportPreview>{
 if(!/\.xlsx$/i.test(file.name))throw new Error('仅支持 .xlsx 文件。');if(!file.size)throw new Error('导入文件为空。');if(file.size>MAX_FILE)throw new Error('文件不能超过 5 MiB。');
 const buffer=await preflightItemWorkbook(await file.arrayBuffer()),XLSX=await import('xlsx');
 const book=XLSX.read(buffer,{type:'array',cellNF:true,cellDates:false,sheetRows:MAX_PHYSICAL_ROW,sheets:['zh','th','vi'].map(locale=>administrationText(locale as SupplyLocale,'物品清单'))}),sheet=['zh','th','vi'].map(locale=>book.Sheets[administrationText(locale as SupplyLocale,'物品清单')]).find(Boolean);if(!sheet)throw new Error('缺少“物品清单”工作表，请使用模板。');
 const range=XLSX.utils.decode_range(sheet['!ref']??'A1:A1');if(range.e.r>=MAX_PHYSICAL_ROW)throw new Error('工作表行号超出范围。');if(range.e.c>6)throw new Error('物品清单只能包含模板中的 7 列，请删除 H 列及之后的内容。');
 const headingAliases=new Map((['zh','th','vi'] as const).flatMap(locale=>ITEM_IMPORT_HEADERS.map(header=>[administrationText(locale,header),header] as const)));
 const headings=Array.from({length:7},(_,i)=>{const value=String(sheet[XLSX.utils.encode_cell({r:0,c:i})]?.v??'').trim();return headingAliases.get(value)??value;});
 if(new Set(headings).size!==7||ITEM_IMPORT_HEADERS.some(h=>!headings.includes(h))||headings.some(h=>!ITEM_IMPORT_HEADERS.includes(h)))throw new Error('表头缺失、重复或包含未知列，请使用完整的 7 列模板。');
 if(headings.some((_,i)=>sheet[XLSX.utils.encode_cell({r:0,c:i})]?.f!==undefined))throw new Error('表头不能使用公式。');
 const indexes=ITEM_IMPORT_HEADERS.map(h=>headings.indexOf(h)),rows:ItemImportRow[]=[];let blankCount=0;
 for(let r=1;r<=range.e.r;r++){
  const cells=indexes.map(c=>sheet[XLSX.utils.encode_cell({r,c})]),values=cells.map(c=>String(c?.v??'').trim());
  if(!values.some(Boolean)&&!cells.some(c=>c?.f!==undefined)){blankCount++;continue;}if(rows.length===200)throw new Error('一次最多导入 200 条物品，请分批处理。');
  const errors:string[]=[],row:ItemImportRow={sourceRow:r+1,values,input:null,errors};rows.push(row);
  if(cells.some(c=>c?.f!==undefined)){errors.push('不支持公式，请改为明确的文字、数字或日期值。');continue;}
  try{
   const quantity=(index:number,label:string)=>{const value=values[index];if(value&&!/^\d+$/.test(value))throw new Error(`${label}须为 0 至 99999999 的整数。`);return value?Number(value):0;};
   const stockQuantity=quantity(4,'初始库存'),safetyStock=quantity(6,'安全库存');let time=values[5];
   if(typeof cells[5]?.v==='number'){
    if(!XLSX.SSF.is_date(cells[5].z??''))throw new Error('入库时间须使用 Excel 日期或模板规定的文字格式。');
    const date=XLSX.SSF.parse_date_code(cells[5].v,{date1904:book.Workbook?.WBProps?.date1904});if(!date||date.u>0.001)throw new Error('入库时间无效。');
    time=`${String(date.y).padStart(4,'0')}-${String(date.m).padStart(2,'0')}-${String(date.d).padStart(2,'0')} ${String(date.H).padStart(2,'0')}:${String(date.M).padStart(2,'0')}:${String(date.S).padStart(2,'0')}`;
   }
   if(!time&&stockQuantity>0)throw new Error('初始库存大于 0 时必须填写实际入库时间。');
   row.input=parseImportItem({id:crypto.randomUUID(),name:values[0],specification:values[1],category:values[2],unit:values[3],stockQuantity,safetyStock,occurredAt:time?dateText(time,now):new Date(now.getTime()-CLOCK_SKEW_MS).toISOString()},now);
  }catch(error){errors.push(error instanceof Error?error.message:'请检查此行内容。');}
 }
 const existing=new Set(items.flatMap(item=>(['zh','th','vi'] as const).map(locale=>supplyIdentity(localizeSupplyItem(item,locale))))),identities=new Map<string,ItemImportRow[]>();
 for(const row of rows){if(!row.input)continue;const identity=supplyIdentity(row.input);if(existing.has(identity))row.errors.push('清单中已存在相同名称、规格和单位的物品（包含停用物品）。');const group=identities.get(identity)??[];group.push(row);identities.set(identity,group);}
 for(const group of identities.values())if(group.length>1)for(const row of group)row.errors.push('文件内名称、规格和单位重复。');
 if(!rows.length)throw new Error('物品清单中没有可导入的数据行。');return {rows,blankCount};
}
const xmlEscape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
function worksheet(rows:string[][]){return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${rows[0].map((_,i)=>`<col min="${i+1}" max="${i+1}" width="${i===5?24:20}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row,r)=>`<row r="${r+1}">${row.map((value,c)=>`<c r="${String.fromCharCode(65+c)}${r+1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;}
type ItemWorkbookSheet={name:string;rows:string[][]};
/** One minimal OOXML package shared by the template, the list export and the failed-row export. */
async function buildItemWorkbook(sheets:ItemWorkbookSheet[]):Promise<ArrayBuffer>{
 const Zip=(await import('jszip')).default,zip=new Zip(),ns='http://schemas.openxmlformats.org';
 zip.file('[Content_Types].xml',`<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_,index)=>`<Override PartName="/xl/worksheets/sheet${index+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
 zip.file('_rels/.rels',`<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
 zip.file('xl/workbook.xml',`<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${sheets.map((sheet,index)=>`<sheet name="${xmlEscape(sheet.name)}" sheetId="${index+1}" r:id="rId${index+1}"/>`).join('')}</sheets></workbook>`);
 zip.file('xl/_rels/workbook.xml.rels',`<Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_,index)=>`<Relationship Id="rId${index+1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index+1}.xml"/>`).join('')}</Relationships>`);
 sheets.forEach((sheet,index)=>zip.file(`xl/worksheets/sheet${index+1}.xml`,worksheet(sheet.rows)));
 return zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'});
}
const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function shanghaiDateStamp(now:Date){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),value=(type:string)=>parts.find(part=>part.type===type)?.value??'';
 return `${value('year')}${value('month')}${value('day')}`;
}
function saveItemWorkbook(bytes:ArrayBuffer,fileName:string){
 const url=URL.createObjectURL(new Blob([bytes],{type:XLSX_MIME})),link=document.createElement('a');
 link.href=url;link.download=fileName;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function createItemImportTemplate(locale:SupplyLocale='zh'):Promise<ArrayBuffer>{
 const t=(key:string)=>administrationText(locale,key);
 return buildItemWorkbook([{name:t('物品清单'),rows:[ITEM_IMPORT_HEADERS.map(t)]},{name:t('填写说明'),rows:[['填写说明','要求'],['文件','仅 xlsx，最多 200 条物品，文件不超过 5 MiB。保留物品清单的全部 7 列表头。'],['文字','名称必填，最多 100 字；单位必填，最多 12 字；规格最多 120 字；分类最多 40 字。'],['库存','初始库存、安全库存留空视为 0，须为 0 至 99999999 的整数。正初始库存会生成入库明细。'],['时间','北京时间，格式 yyyy-MM-dd HH:mm 或 yyyy-MM-dd HH:mm:ss，也支持 Excel 日期；初始库存大于 0 时必填。时间不得早于 2000 年或晚于当前时间。'],['重复','名称、规格、单位相同视为重复，包含停用物品；不合并库存。'],['确认','上传后先预览，全部通过校验后再确认。请勿使用公式、宏、外部链接或密码。']].map(row=>row.map(t))}]);
}
export async function downloadItemImportTemplate(locale:SupplyLocale='zh'){saveItemWorkbook(await createItemImportTemplate(locale),administrationText(locale,'物品批量导入模板')+'.xlsx');}
/** Re-export the current catalog with the template's columns so the file can round-trip through the importer. */
export async function createItemListWorkbook(items:SupplyItem[],locale:SupplyLocale='zh'):Promise<ArrayBuffer>{
 const rows=items.map(item=>localizeSupplyItem(item,locale)).map(item=>[item.name,item.specification,item.category,item.unit,'0','',String(item.safetyStock??0)]);
 return buildItemWorkbook([{name:administrationText(locale,'物品清单'),rows:[ITEM_IMPORT_HEADERS.map(header=>administrationText(locale,header)),...rows]}]);
}
export async function downloadItemList(items:SupplyItem[],now=new Date(),locale:SupplyLocale='zh'){
 saveItemWorkbook(await createItemListWorkbook(items,locale),`${administrationText(locale,'物品清单')}-${shanghaiDateStamp(now)}.xlsx`);
}
export const ITEM_FAILURE_HEADERS=['行号',...ITEM_IMPORT_HEADERS,'错误原因'];
export type ItemImportFailure={sourceRow:number;values:string[];reason:string};
/** Failed rows keep their source row number, all seven original columns and the combined reason. */
export async function createItemFailureWorkbook(failures:ItemImportFailure[],locale:SupplyLocale='zh'):Promise<ArrayBuffer>{
 const rows=failures.map(failure=>[String(failure.sourceRow),...ITEM_IMPORT_HEADERS.map((_,index)=>failure.values[index]??''),administrationMessage(locale,failure.reason)]);
 return buildItemWorkbook([{name:administrationText(locale,'导入失败行'),rows:[ITEM_FAILURE_HEADERS.map(header=>administrationText(locale,header)),...rows]}]);
}
export async function downloadItemFailures(failures:ItemImportFailure[],now=new Date(),locale:SupplyLocale='zh'){
 if(!failures.length)return;
 saveItemWorkbook(await createItemFailureWorkbook(failures,locale),`${administrationText(locale,'导入失败行')}-${shanghaiDateStamp(now)}.xlsx`);
}
