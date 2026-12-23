import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { InterviewEvaluationDetails, InterviewEvaluationDrawer } from "../../recruitment/InterviewEvaluationDrawer";
import { feedbackLinkNotice, interviewerName, outstandingFeedbackMode } from "../../recruitment/interviewerIdentity";
import { canRoleCompleteInterview, resolveOwnerDisplayName } from "../../../lib/mobile/recruitmentSelectors";
import { INTERVIEW_DECISION_LABELS } from "../../../lib/recruitment/interviewEvaluation";
import { HR_ASSESSMENT_FIELDS } from "../../../lib/recruitment/hrAssessment";
import type { RecruitmentInterview, RecruitmentWorkspace } from "../../recruitment/recruitmentTypes";
import { Badge, dateLabel, Fields, RecruitmentNarrative } from "./RecruitmentCards";
import type { RecruitmentMutation } from "./recruitmentData";

export function RecruitmentInterviewDetail({ interview, workspace, name, position, owner, mutation, openFeedback, onFeedbackClose }: {
  interview: RecruitmentInterview; workspace: RecruitmentWorkspace; name: string; position: string; owner: string; mutation: RecruitmentMutation;
  openFeedback?: boolean; onFeedbackClose?: () => void;
}) {
  const feedback = workspace.feedback.filter(item => item.interviewId === interview.id);
  const interviewers = interview.interviewers.map(ref => interviewerName(workspace, interview, ref)).join("、") || "待指派";
  const feedbackMode = outstandingFeedbackMode(interview);
  return <div className="m-rec-stack">
    <section className="m-card m-rec-stack"><div className="m-rec-section-head"><h2>{interview.roundName || `第 ${interview.roundNumber} 轮面试`}</h2>
      <Badge tone={interview.status === "scheduled" ? "brand" : "neutral"}>{interview.status === "scheduled" ? "已排期" : interview.status === "completed" ? "已结束" : "已取消"}</Badge></div>
      <Fields items={[["候选人", name], ["应聘岗位", position], ["排期", `${dateLabel(interview.scheduledAt)} · ${interview.durationMinutes} 分钟`], ["本轮面试官", interviewers], ["招聘经办人", owner],
        ["创建排期", interview.createdBy ? resolveOwnerDisplayName(interview.createdBy,workspace.people) : "待确认"]]}/>
      <p>{interview.roundNumber === 1 ? "仅本轮选中的面试官填写评价。人力资源专员评两项，其他面试官评三项。" : "本轮由受邀面试官填写面试结论和理由。"}</p>
      {!workspace.readOnly && canRoleCompleteInterview(workspace.accountRole, interview) && <HoldConfirmButton disabled={mutation.busy}
        label="长按结束面试并推送反馈卡" chargingLabel="按住确认" confirmedLabel="面试已结束" onConfirm={async () => {
          await mutation.mutate("/api/recruitment-os", { action: "complete_interview", id: interview.id, version: interview.version }, "面试已结束");
        }} />}
      {feedbackMode && <InterviewEvaluationDrawer key={feedbackMode} mode={feedbackMode} autoOpen={openFeedback} onActionClose={onFeedbackClose} interviewId={interview.id} roundName={interview.roundName || "第 " + interview.roundNumber + " 轮"}
        candidateName={name} position={position} recipient="招聘负责人"
        busy={mutation.busy ? "submit_feedback" : ""} act={(action, payload, success) =>
          mutation.mutate("/api/recruitment-os", { action, ...payload }, success || "已提交面试评价").catch(() => null)} />}
      {openFeedback && !feedbackMode && <p role="status">{feedbackLinkNotice(interview)}</p>}
    </section>
    {interview.feedbackComplete && !feedback.length && <p>本轮反馈已齐，当前账号没有可查看的反馈记录。</p>}
    {feedback.map(item => <details className="m-card m-rec-disclosure" key={item.id}><summary>
      {item.interviewerUsername.startsWith("feishu:") ? interviewerName(workspace, interview, item.interviewerUsername) : resolveOwnerDisplayName(item.interviewerUsername, workspace.people)} ·
      {item.evaluation?.mode === 'decision' ? INTERVIEW_DECISION_LABELS[item.evaluation.decision] :
        item.evaluation ? ` ${item.evaluation.overallScore} 分 · ${item.evaluation.overallLabel}` : "已提交评价"}</summary>
      <div className="m-rec-stack">
        {item.evaluation ? <InterviewEvaluationDetails evaluation={item.evaluation}/> : item.hrAssessment
          ? HR_ASSESSMENT_FIELDS.map(({key,label}) => <RecruitmentNarrative key={key} title={label} text={item.hrAssessment?.[key]}/>)
          : <><RecruitmentNarrative title="行为证据" text={item.evidence}/><RecruitmentNarrative title="风险与待核验" text={item.risks}/></>}
      </div></details>)}
  </div>;
}
