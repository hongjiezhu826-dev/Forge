import type {SupplyRecordView} from './recordContracts';
import {localizeSupplyRecordItem,type SupplyLocale} from './locale';
export const RECORD_EXPORT_LIMIT=5000;
export const RECORD_EXPORT_HEADERS=['申请单号','领用人','账号','领用时间','物品名称','规格','申请数量','实发数量','退回数量','有效扣减量','单位','用途','状态','发放时间','行政确认时间'] as const;
const labels={
 zh:{headers:RECORD_EXPORT_HEADERS,title:'领用记录',limit:'仅导出前 5000 行',pending:'待发放',fulfilled:'已发放',rejected:'已拒绝',ended:'未发放（已结束）'},
 th:{headers:['เลขที่คำขอ','ผู้เบิก','บัญชี','เวลาเบิก','ชื่อสิ่งของ','รายละเอียด','จำนวนที่ขอ','จำนวนที่จ่ายจริง','จำนวนที่คืน','จำนวนหักสต็อกสุทธิ','หน่วย','วัตถุประสงค์','สถานะ','เวลาจ่าย','เวลายืนยันรับคำขอ'],title:'ประวัติการเบิก',limit:'ส่งออกเฉพาะ 5000 แถวแรก',pending:'รอจ่าย',fulfilled:'จ่ายแล้ว',rejected:'ปฏิเสธแล้ว',ended:'ไม่ได้จ่าย (สิ้นสุดแล้ว)'},
 vi:{headers:['Mã yêu cầu','Người nhận','Tài khoản','Thời gian yêu cầu','Tên vật tư','Quy cách','Số lượng yêu cầu','Số lượng thực cấp','Số lượng hoàn kho','Số lượng trừ kho thực tế','Đơn vị','Mục đích','Trạng thái','Thời gian cấp','Thời gian xác nhận'],title:'Lịch sử nhận vật tư',limit:'Chỉ xuất 5000 dòng đầu',pending:'Chờ cấp',fulfilled:'Đã cấp',rejected:'Đã từ chối',ended:'Chưa cấp (đã kết thúc)'},
};
/** Timezone remains the same as the existing ledger; locale changes display labels only. */
function beijingTime(value:string){if(!value)return '';const time=Date.parse(value);if(!Number.isFinite(time))return value;return new Date(time+8*60*60*1000).toISOString().slice(0,19).replace('T',' ');}
export function recordExportRows(records:SupplyRecordView[],truncated:boolean,locale:SupplyLocale='zh'):unknown[][]{
 const rows:unknown[][]=[],w=labels[locale];if(truncated)rows.push([w.limit]);rows.push([...w.headers]);
 for(const source of records){
  const r=localizeSupplyRecordItem(source,locale),issued=r.status==='fulfilled'?(r.issuedQuantity??r.quantity):0,returned=r.status==='rejected'?r.quantity:r.status==='fulfilled'?r.quantity-issued:0,effective=r.quantity-returned,unissued=r.status==='fulfilled'&&issued===0;
  rows.push([r.applicationId??'',r.requesterName,r.requesterUsername,beijingTime(r.createdAt),r.itemName,r.specification,r.quantity,issued,returned,effective,r.unit,r.note,unissued?w.ended:w[r.status],r.status==='fulfilled'&&!unissued?beijingTime(r.fulfilledAt):'',beijingTime(r.receivedAt??'')]);
 }return rows;
}
export function recordExportFilename(now=new Date(),locale:SupplyLocale='zh'){return `${labels[locale].title}-${new Date(now.getTime()+8*60*60*1000).toISOString().slice(0,10).replace(/-/g,'')}.xlsx`;}
export async function buildRecordWorkbook(records:SupplyRecordView[],truncated:boolean,locale:SupplyLocale='zh'):Promise<ArrayBuffer>{
 const XLSX=await import('xlsx'),sheet=XLSX.utils.aoa_to_sheet(recordExportRows(records,truncated,locale));
 sheet['!cols']=[22,16,18,20,28,20,16,16,16,20,12,28,20,20,20].map(wch=>({wch}));
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,labels[locale].title);
 return XLSX.write(book,{type:'array',bookType:'xlsx',compression:true}) as ArrayBuffer;
}
