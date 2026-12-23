import type {FeishuCardContent} from "../server/feishuClient";
import type {GoalVersion} from "./types";

export function probationGoalCardPath(caseId: string, version: number): string {
  return "/probation/" + encodeURIComponent(caseId) + "/sign?version=" + version + "&entry=card";
}

export function probationGoalCard(caseId:string, deliveryId:string, version:GoalVersion): FeishuCardContent {
  const details=version.items.map((item,index)=>{
    const measure=item.kind==="deliverable" ? "" : (item.kind==="quantity" ? "累计 " :
      item.direction==="gte" ? "不低于 " : "不高于 ") + item.target + " " + item.unit;
    return [
      `${index+1}. ${item.title}`, "验收标准　"+item.standard,
      [measure,item.period,item.source,"截止 "+item.dueOn].filter(Boolean).join(" · "),
      item.roleStandard && `岗位标准 ${item.roleStandard.version}　${item.roleStandard.requirement}`,
      item.fileIds.length>0 && `目标附件 ${item.fileIds.length} 份，见目标原单`,
      item.carryIds.length>0 && `沿用 ${item.carryIds.length} 条验收记录，见目标原单`,
    ].filter(Boolean).join("\n");
  });
  const full=[version.reason && "本次调整　"+version.reason,...details].filter(Boolean).join("\n\n");
  const detail=full.length<=4000 ? full : full.slice(0,3900)+"…\n其余条目请在完整目标中核对。";
  return {title:`请确认 V${version.number} 试用期目标`,detail,detailLimit:4000,
    path:probationGoalCardPath(caseId,version.number),buttonLabel:"查看完整目标",
    actions:[{text:`确认 V${version.number} 目标`,value:{action:"probation_goal_confirm",deliveryId}}],
    probationReturnForm:{value:{action:"probation_goal_return",deliveryId}},
  };
}
