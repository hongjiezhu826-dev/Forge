import { interviewerName, isMyInterviewerRef, outstandingFeedbackMode } from './interviewerIdentity';
import { hasOwnerPermissions } from '../auth/roles';
import type { RecruitmentAIAnalysis, RecruitmentApplication, RecruitmentDecision, RecruitmentWorkspace } from './recruitmentTypes';

export type ApplicationNextAction = {
  kind: 'schedule' | 'schedule_next' | 'offline_accept' | 'offline_arrival' | 'application' | 'round' | 'feedback' | 'transcript' | 'decision' | 'offer' | 'arrival' | 'tracking';
  applicationId: string;
  interviewId?: string;
  roundNumber?:number;
  prepareOffer?:boolean;
  offerId?: string;
  offerVersion?: number;
  label: string;
  fact: string;
  at: string;
  mine: boolean;
};

export function applicationPosition(workspace: RecruitmentWorkspace, application?: RecruitmentApplication) {
  if (!application) return undefined;
  const id = application.positionId || workspace.requisitions.find(item => item.id === application.requisitionId)?.positionId;
  return workspace.positions.find(item => item.id === id);
}

export function professionalRecruitmentAccess(workspace: RecruitmentWorkspace) {
  return !workspace.readOnly && (hasOwnerPermissions(workspace.accountRole) || workspace.accountRole === 'recruitment_specialist');
}

export function canScheduleApplication(workspace: RecruitmentWorkspace, application: RecruitmentApplication) {
  return !workspace.readOnly && (application.canScheduleInterview ?? professionalRecruitmentAccess(workspace));
}

export function analysisHasOutput(item: RecruitmentAIAnalysis) {
  return ['completed', 'reviewed', 'rejected', 'applied', 'audited'].includes(item.status);
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}
export function beijingDate(value:string | number | undefined) {
  const time=typeof value==='number' ? value : Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time+8*3_600_000).toISOString().slice(0,10) : '';
}

export function applicationNextActions(workspace: RecruitmentWorkspace): Map<string, ApplicationNextAction> {
  const actor = workspace.username.toLowerCase();
  const names = new Map(workspace.people.map(p => [p.username.toLowerCase(), p.displayName || p.username]));
  const roundsByApp = groupBy(workspace.interviews.filter(i => i.status !== 'cancelled'), i => i.applicationId);
  const feedbackByRound = groupBy(workspace.feedback, f => f.interviewId);
  const decisionsByApp = groupBy(workspace.decisions, d => d.applicationId);
  const transcripts = new Set(workspace.documents.filter(d => d.ownerType === 'interview' && d.extractedText.trim()).map(d => d.ownerId));
  const analyzed = new Set(workspace.analyses.filter(a => a.analysisType === 'interview_transcript' && a.ownerType === 'interview' && analysisHasOutput(a)).map(a => a.ownerId));
  const activeAnalyses = new Set(workspace.analyses.filter(a => a.analysisType === 'interview_transcript' && ['queued','running','canceling'].includes(a.status)).map(a => a.ownerId));
  const positions = new Map(workspace.positions.map(p => [p.id, p.status]));
  const requisitions = new Map(workspace.requisitions.map(r => [r.id, r.positionId]));
  const archived = new Set(workspace.candidateArchives.filter(a => a.status === 'active').map(a => a.applicationId));
  const today=beijingDate(workspace.generatedAt);

  function next(app: RecruitmentApplication): ApplicationNextAction | undefined {
    if (archived.has(app.id)) return;
    const base = {applicationId:app.id, at:app.stageEnteredAt, mine:false};
    const canDecide = !workspace.readOnly && (app.canDecide ?? professionalRecruitmentAccess(workspace));
    const delivery = app.offer;
    const offline = app.legacyOfferDispatch && (!delivery || ['revoked','rejected'].includes(delivery.status)) ? app.legacyOfferDispatch : undefined;
    if (app.stage==='offer' && offline) {
      return canScheduleApplication(workspace,app) || canDecide
        ? {...base,kind:'offline_accept',label:'记录线下接受',fact:'通知书已线下发出，待候选人答复',at:offline.sentAt}
        : {...base,kind:'offer',label:'查看通知书',fact:'通知书已线下发出，待候选人答复',at:offline.sentAt};
    }
    if (app.stage === 'accepted' && canDecide && (!delivery || delivery.status === 'accepted' || offline)) {
      return {...base, kind:'arrival', label:'确认实际到岗', fact:'已接受录用，等待核对实际到岗日', mine:true};
    }
    const rounds = (roundsByApp.get(app.id) ?? []).sort((a,b) => b.roundNumber - a.roundNumber || b.scheduledAt.localeCompare(a.scheduledAt));
    const latest = rounds[0];
    const factTimes=[app.stageEnteredAt,app.latestFeedbackAt || '',...rounds.flatMap(r=>[r.createdAt,r.updatedAt,r.completedAt || '',...(feedbackByRound.get(r.id) ?? []).map(f=>f.submittedAt)])]
      .map(s=>Date.parse(s)).filter(Number.isFinite);
    const latestDecision = decisionsByApp.get(app.id)?.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
    const newestBusinessTime=Math.max(0,...factTimes,Date.parse(latestDecision?.createdAt || '') || 0);
    const newerWork=(['screening','interview','interview_passed'].includes(app.stage)) && newestBusinessTime>Date.parse(delivery?.updatedAt || '');
    if (delivery && !(newerWork && ['revoked','rejected'].includes(delivery.status))) {
      const info = {...base,kind:'offer' as const,offerId:delivery.id,offerVersion:delivery.version,at:delivery.updatedAt};
      const issuer = names.get(delivery.issuerUsername.toLowerCase()) || delivery.issuerUsername || '制单人';
      if (delivery.needsRevision) return {...info,label:'核对通知书版本',fact:'原版本已变化或回复期限已过',mine:canScheduleApplication(workspace,app) && actor===delivery.issuerUsername.toLowerCase()};
      switch (delivery.status) {
        case 'draft': return {...info,label:delivery.canSubmit ? '继续制单' : '查看通知书',fact:`通知书草稿 · 制单人 ${issuer}`,mine:delivery.canSubmit};
        case 'pending_owner': return {...info,label:delivery.canApprove ? '审批本版本' : '查看审批进度',fact:'等待站点负责人审批',mine:delivery.canApprove};
        case 'approved': return {...info,label:delivery.canSend ? '发送通知书' : '查看通知书',fact:`本版本已批准，待${issuer}发送`,mine:delivery.canSend};
        case 'sending': return {...info,label:'查看发送记录',fact:'本版本正在发送'};
        case 'sent': return {...info,label:'查看回执',fact:'通知书已发送，等待候选人回复'};
        case 'uncertain': return {...info,label:'核对本次送达',fact:'本次邮件发送结果待核实',mine:delivery.canRevoke};
        case 'accepted': return {...info,label:'查看接受记录',fact:'候选人已接受录用'};
        case 'declined': return {...info,label:'查看拒签记录',fact:'候选人已拒绝本版本',mine:actor===delivery.issuerUsername.toLowerCase()};
        case 'revoked': return {...info,label:'查看撤销记录',fact:'本版本已撤销'};
        case 'rejected': return {...info,label:'查看退回意见',fact:'本版本已退回',mine:actor===delivery.issuerUsername.toLowerCase()};
      }
    }
    if ((app.stage === 'offer' || app.stage === 'accepted') && app.canViewOffer !== false) {
      return {...base, kind:'offer', label:'查看通知书', fact:app.stage === 'accepted' ? '已录用，待实际到岗' : '已进入录用通知阶段'};
    }
    if (app.stage === 'interview_passed') {
      const canPrepare = canScheduleApplication(workspace,app);
      return {...base,kind:canPrepare ? 'offer' : 'tracking',label:canPrepare ? '准备录用通知书' : '',fact:'面试通过，等待录用安排',prepareOffer:canPrepare,mine:canPrepare};
    }
    if (app.stage !== 'screening' && app.stage !== 'interview') return;
    const canSchedule = canScheduleApplication(workspace, app);
    const hold=latestDecision?.outcome==='hold' && Number.isFinite(Date.parse(latestDecision.createdAt))
      && (!factTimes.length || Date.parse(latestDecision.createdAt)>=Math.max(...factTimes)) && !app.nextInterview ? latestDecision : undefined;
    function holdAction(hold:RecruitmentDecision):ApplicationNextAction {
      const fact=['暂缓推进',hold.rationale,hold.followUpOn && '下次跟进 '+hold.followUpOn].filter(Boolean).join(' · ');
      const due=Boolean(today && hold.followUpOn && hold.followUpOn<=today);
      if(due && canDecide)return {...base,kind:'decision',label:'跟进暂缓决定',fact,at:hold.createdAt,interviewId:latest?.id,mine:true};
      if(due && canSchedule && app.ownerUsername.toLowerCase()===actor)return {...base,kind:'application',label:'跟进暂缓申请',fact,at:hold.createdAt,mine:true};
      return latest ? {...base,kind:'round',interviewId:latest.id,label:'查看本轮记录',fact,at:hold.createdAt} : {...base,kind:'tracking',label:'',fact,at:hold.createdAt};
    }
    const prepareOffer = (at:string):ApplicationNextAction => ({...base,kind:'offer',label:canSchedule ? '准备录用通知书':'查看录用通知书',fact:'已记录拟录用意见',at,mine:canSchedule,prepareOffer:canSchedule});
    if (!latest) {
      if (hold) return holdAction(hold);
      if (app.stage==='interview' && latestDecision?.outcome==='recommend_hire' && (!app.stageEnteredAt || Date.parse(latestDecision.createdAt)>=Date.parse(app.stageEnteredAt))) return prepareOffer(latestDecision.createdAt);
      const status = app.interviewPositionStatus ?? positions.get(app.positionId || requisitions.get(app.requisitionId) || '');
      if (status && status !== 'active') {
        const fact = status === 'unlinked' ? '待关联已启用岗位' : status === 'archived' ? '岗位已归档' : '岗位已暂停，启用后可排期';
        return {...base, kind:'tracking', label:'', fact};
      }
      return canSchedule ? {...base, kind:'schedule', label:'安排首轮面试', fact:'尚无面试安排', mine:true}
        : {...base, kind:'tracking', label:'', fact:`等${names.get(app.ownerUsername.toLowerCase()) || app.ownerUsername || '招聘经办人'}安排首轮面试`};
    }

    // My outstanding feedback can belong to a different round than the latest scheduled appointment.
    const pending = rounds.find(i => outstandingFeedbackMode(i));
    if (pending) return {...base, kind:'feedback', label:'填写本轮反馈', fact:`${pending.roundName}已结束，等我反馈`, interviewId:pending.id, at:pending.completedAt || pending.updatedAt, mine:true};
    if (hold) return holdAction(hold);

    const current = {...base, interviewId:latest.id, at:latest.completedAt || latest.scheduledAt};
    const feedback = feedbackByRound.get(latest.id) ?? [];
    const newestFact = [app.stageEnteredAt,app.latestFeedbackAt || '',latest.completedAt || latest.updatedAt,...feedback.map(f=>f.submittedAt)]
      .filter(value=>Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0] || '';
    if (latest.status==='completed' && !app.nextInterview && latestDecision?.outcome==='recommend_hire'
      && (!newestFact || Date.parse(latestDecision.createdAt)>=Date.parse(newestFact))) return prepareOffer(latestDecision.createdAt);
    if (latest.status === 'scheduled') {
      const assigned = latest.interviewers.some(name => isMyInterviewerRef(workspace,name));
      const interviewers = latest.interviewers.map(n => interviewerName(workspace,latest,n)).join('、');
      return {...current, kind:'round', label:'查看面试安排', fact:`${latest.roundName}已安排${interviewers ? ' · ' + interviewers : ''}`, mine:canSchedule || (assigned && workspace.accountRole !== 'visitor')};
    }
    if (app.nextInterview?.previousInterviewId===latest.id && canSchedule) {
      const at=app.nextInterview.completedAt;
      return canDecide && !app.nextInterview.hrRecommendedAdvance ? {...current,kind:'decision',label:'决定下一步',fact:`${latest.roundName}反馈已齐`,at,mine:true}
        : {...current,kind:'schedule_next',label:'安排下一轮面试',fact:`${latest.roundName}反馈已齐`,roundNumber:app.nextInterview.roundNumber,at,mine:true};
    }
    if (transcripts.has(latest.id) && !analyzed.has(latest.id) && !feedback.length) {
      return {...current, kind:'transcript', label:'查看本轮逐字稿', fact:activeAnalyses.has(latest.id) ? '逐字稿正在分析' : '逐字稿待分析', mine:canSchedule && latest.canManage !== false && !activeAnalyses.has(latest.id)};
    }
    if (!latest.feedbackComplete) {
      return {...current, kind:'round', label:'查看本轮记录', fact:`${latest.roundName}已结束，反馈待补齐`};
    }
    const decision = latestDecision;
    if (decision?.createdAt && Date.parse(decision.createdAt) >= Date.parse(newestFact)) {
      if (decision.outcome === 'recommend_hire') return prepareOffer(decision.createdAt);
      return {...current, kind:'round', label:'查看本轮记录', fact:decision.outcome === 'hold' ? `暂缓推进${decision.rationale ? ' · ' + decision.rationale : ''}` : '已记录本轮决定', at:decision.createdAt};
    }
    return canDecide ? {...current, kind:'decision', label:'决定下一步', fact:`${latest.roundName}反馈已齐`, at:newestFact, mine:true}
      : {...current, kind:'round', label:'查看本轮记录', fact:`${latest.roundName}反馈已齐，等招聘负责人决定下一步`};
  }
  const actions = new Map<string, ApplicationNextAction>();
  for (const app of workspace.applications) {
    const action = next(app);
    if (action) actions.set(app.id, action);
  }
  return actions;
}
