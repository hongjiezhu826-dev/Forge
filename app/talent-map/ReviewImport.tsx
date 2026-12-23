"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import type { AbilityImportRow, CsvRow, InternalView } from "../../db/talentMap/internalTypes";
import { Button } from "../components/ui/Button";
import { MapRecordDialog } from "./MapRecordDialog";
import { mapFetch, message } from "./client";
import type { Values } from "./internalForms";

const abilityHeader = "姓名,能力,潜力";
const performanceHeader = "工号,原始等级,考核期间,来源,证据日期,绩效档";
type Preview<T> = { version:number; token:string; rows:T[] };
type ImportPreview = ({kind:"ability"} & Preview<AbilityImportRow>) | ({kind:"performance"} & Preview<CsvRow>);

async function readMaterial(file: File) {
  if (/\.csv$/i.test(file.name)) {
    if (file.size > 240000) throw Error("CSV 过大，请分批导入。");
    return file.text();
  }
  if (!/\.xlsx?$/i.test(file.name)) throw Error("请选择 Excel 或 CSV 文件。");
  if (file.size > 5*1024*1024) throw Error("单个 Excel 文件最多 5 MB。");
  const {read,utils,SSF} = await import("xlsx");
  const book = read(await file.arrayBuffer(), {type:"array",sheets:0,sheetRows:502,cellNF:true});
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet?.["!ref"]) throw Error("首张工作表没有数据。");
  const range = utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
  if (range.e.r > 500 || range.e.c > 24) throw Error("首张工作表每批最多 500 行数据，请只保留导入所需的列。");
  if (sheet.E1?.v === "证据日期") {
    for (let r=1;r<=range.e.r;r++) {
      const cell = sheet[utils.encode_cell({r,c:4})];
      if (cell?.t !== "n" || !SSF.is_date(cell.z || "")) continue;
      const date = SSF.parse_date_code(cell.v,{date1904:book.Workbook?.WBProps?.date1904});
      if (date) sheet[utils.encode_cell({r,c:4})] = {t:"s",v:[date.y,String(date.m).padStart(2,"0"),String(date.d).padStart(2,"0")].join("-")};
    }
  }
  return utils.sheet_to_csv(sheet,{blankrows:false,strip:true});
}

export function ReviewImport({view,roleId,save,saveError}: {
  view:InternalView;roleId:string;save:(op:string,values:Values)=>Promise<boolean>;saveError:string;
}) {
  const [open,setOpen]=useState(false), [csv,setCsv]=useState(""), [error,setError]=useState("");
  const [source,setSource]=useState(""), [working,setWorking]=useState(false), [preview,setPreview]=useState<ImportPreview>();
  function change(value:string) { setCsv(value);setPreview(undefined);setError(""); }
  async function loadFile(file:File) {
    setWorking(true);change("");setSource("");
    try {
      const value=await readMaterial(file);
      if (value.length>60000) throw Error("转换后的表格超过 60,000 字，请分批导入。");
      setCsv(value);setSource(file.name);
    } catch(problem) {setError(message(problem));}
    finally {setWorking(false);}
  }
  async function inspect() {
    setError("");setWorking(true);setPreview(undefined);
    try {
      const material=csv.replace(/^\uFEFF/u,"").trimStart();
      const performance=material.split(/\r?\n/u,1)[0].replaceAll('"',"").split(",").map(part=>part.trim()).join(",")===performanceHeader;
      const input={op:performance?"preview":"previewAbility",roleId,periodId:view.periodId,csv:material};
      if(performance) setPreview({kind:"performance",...await mapFetch<Preview<CsvRow>>("/api/talent-map/internal",input)});
      else setPreview({kind:"ability",...await mapFetch<Preview<AbilityImportRow>>("/api/talent-map/internal",input)});
    } catch(problem) {setError(message(problem));}
    finally {setWorking(false);}
  }
  async function confirmImport(preview: ImportPreview) {
    setWorking(true);
    try {
      const values = { csv: csv.replace(/^\uFEFF/u, "").trimStart(), token: preview.token };
      const saved = preview.kind === "ability" ? await save("importAbility", { ...values, source: source.trim() }) : await save("import", values);
      if (saved) setOpen(false);
    } finally { setWorking(false); }
  }
  const matched=preview?.rows.filter(row=>!row.issue).length || 0;
  const needsPreview=!preview || matched!==preview.rows.length || preview.version!==view.version;
  return <><Button size="small" variant="secondary" icon={<Upload size={15}/>} onClick={()=>{setOpen(true);change("");setSource("");}}>导入 Excel / CSV</Button>
    {open && <MapRecordDialog title="导入盘点数据" context={view.frozenTitle+" · "+(view.periods.find(item=>item.id===view.periodId)?.label || "")}
      className="tc-import-dialog" closeDisabled={working} onClose={()=>setOpen(false)}
      secondary={<Button variant="secondary" disabled={working} onClick={()=>setOpen(false)}>取消</Button>}
      primary={needsPreview ? <Button variant="primary" disabled={working || !csv.trim()} onClick={()=>void inspect()}>预览并匹配员工</Button> :
        <Button variant="primary" disabled={working || (preview.kind==="ability" && !source.trim())} onClick={()=>void confirmImport(preview)}>确认导入 {matched} 行</Button>}>
      <div className="tc-import-body"><p>首张工作表填写姓名、能力（1–3）、潜力（1–3）。</p>
        <label>选择 Excel 或 CSV 文件<input disabled={working} type="file" accept=".xlsx,.xls,.csv" onChange={e=>{const file=e.target.files?.[0];if(file)void loadFile(file);}}/></label>
        <details open={csv.length>0 || undefined}><summary>粘贴或核对表格内容</summary>
          <label>CSV 内容<textarea disabled={working} rows={4} placeholder={abilityHeader} value={csv} onChange={e=>change(e.target.value)}/></label>
          <small>导入既有工作表现材料时，使用六列表头“{performanceHeader}”，日期填写 YYYY-MM-DD。</small></details>
        {(error || saveError) && <p role="alert">{error || saveError}</p>}
        {preview && <section className="tc-import-preview" aria-label="匹配结果"><strong role="status">已匹配 {matched} / {preview.rows.length} 行</strong>
          <ul>{preview.rows.map(row=><li key={row.row}>第 {row.row} 行 · {[row.employeeNo,row.name].filter(Boolean).join(" ") || "无姓名或工号"}　{row.issue || ("grade" in row && row.grade ? "能力 "+row.grade[0]+" · 潜力 "+row.grade[1] : "material" in row ? row.material.raw+" → 工作表现 "+row.material.band+" 档" : "")}{"warning" in row && row.warning ? " · "+row.warning : ""}</li>)}</ul>
          {preview.kind==="ability" && <label>评估依据或来源<input disabled={working} required maxLength={400} placeholder="填写盘点表名称或评估记录编号" value={source} onChange={e=>setSource(e.target.value)}/></label>}
        </section>}
      </div>
    </MapRecordDialog>}</>;
}
