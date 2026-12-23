import { readAiInput } from "../inputSnapshotStorage";
import { toGenericAiRunView, toRecruitmentAiRunView, type AiRunRow } from "../runAdapters";
import type { AiRunRef } from "../runTypes";

export async function adapt(database:D1Database,row: AiRunRow, ref: AiRunRef, receipt?: AiRunRow | null) {
  row={...row,input_snapshot:JSON.stringify(await readAiInput(database,{accountGroupId:String(row.account_group_id),store:ref.store,id:ref.id},row.input_snapshot))};
  return ref.store === "generic"
    ? toGenericAiRunView(row, receipt)
    : toRecruitmentAiRunView(row, receipt);
}

export function statusView(row:AiRunRow,ref:AiRunRef){
  const compact={...row,input_snapshot:''};
  return ref.store==='generic'?toGenericAiRunView(compact):toRecruitmentAiRunView(compact);
}

export { aiInputChunkWrites, prepareAiInput, readAiInput, serializeAiInput } from "../inputSnapshotStorage";
