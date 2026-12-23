'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock, LockOpen, Save, Sparkles, Trash2 } from 'lucide-react';
import { tenantFetch } from '../../../lib/client/tenantFetch';
import { ASSESSMENT_ACTIVITY_EVENT, notifyAssessmentActivity } from '../../../lib/client/assessmentActivity';
import {
  parseCeilingAnswers,
  type CeilingAnswers,
  type CeilingRecord,
  type CeilingSummary,
  type CeilingTelemetryMap,
  type CrossDiagnosis,
} from '../../../lib/assessment/ceiling/contracts';
import {
  CEILING_OPEN_QUESTION_MAP,
  CEILING_OPEN_QUESTIONS,
  composeOpenSubAnswers,
  isOpenAnswerReady,
  type CeilingOpenQuestionSpec,
} from '../../../lib/assessment/ceiling/openQuestions';
import { resolveCeilingScenarios } from '../../../lib/assessment/ceiling/scenarios';
import { CEILING_TRAIT_MAP } from '../../../lib/assessment/ceiling/traitsPool';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { InlineNotice } from '../../components/ui/InlineNotice';
import { Pagination } from '../../components/ui/Pagination';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { Checkbox, RadioGroup } from '../../components/ui/SelectionControls';
import { StatusTag } from '../../components/ui/StatusTag';
import { Tab, Tabs } from '../../components/ui/Tabs';
import { CeilingReport } from './CeilingReport';
import { CrossDiagnosisCard } from './CrossDiagnosisCard';
import { ShockPromptContent } from './ShockPromptContent';

const endpoint = '/api/ceiling-assessment';
const steps = ['准备', '场景推演', '特质权衡一', '特质权衡二', '深度开放题', '核对提交'];
const statusLabels: Record<CeilingSummary['status'], string> = {
  draft: '草稿',
  analyzing: '分析中',
  completed: '报告已生成',
  failed: '分析未完成',
};

const AI_CONSENT_DESC =
  'DeepSeek Flash 将根据你的作答生成补充追问与潜能上限报告。本企业所有者可查看和导出已完成的答卷和报告。请勿填写他人真实姓名或机密商业数据。';

type HistoryData = {
  items: CeilingSummary[];
  total: number;
  activeId: string | null;
  crossDiagnosis: CrossDiagnosis | null;
};

const formatDate = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false });

async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await tenantFetch(path, {
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal,
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(result.error || '操作暂未完成，请重试。');
  return result as T;
}

export function CeilingAssessment({
  initialId,
  onBackToHub,
}: {
  initialId?: string | null;
  onBackToHub?: () => void;
}) {
  const [history, setHistory] = useState<HistoryData>({ items: [], total: 0, activeId: null, crossDiagnosis: null });
  const [current, setCurrent] = useState<CeilingRecord | null>(null);
  const [crossDiagnosis, setCrossDiagnosis] = useState<CrossDiagnosis | null>(null);
  const [answers, setAnswers] = useState<CeilingAnswers | null>(null);
  const [step, setStep] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lockingScenarioId, setLockingScenarioId] = useState<string | null>(null);
  const [unlockingScenarioId, setUnlockingScenarioId] = useState<string | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<{ scenarioId: string; title: string; hasStep2: boolean } | null>(null);
  const [unlockError, setUnlockError] = useState('');
  const [askingOpenId, setAskingOpenId] = useState<CeilingOpenQuestionSpec['id'] | null>(null);
  const [checkingFollowUps, setCheckingFollowUps] = useState(false);
  const [autoFollowUpNotice, setAutoFollowUpNotice] = useState('');
  const [pendingFollowUp, setPendingFollowUp] = useState<CeilingOpenQuestionSpec['id'] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [consent, setConsent] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CeilingSummary | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [cancelTarget, setCancelTarget] = useState<CeilingRecord | null>(null);
  const [cancelError, setCancelError] = useState('');
  const [dirty, setDirty] = useState(false);

  const currentRef = useRef(current);
  const answersRef = useRef(answers);
  const savedRef = useRef('');
  const telemetryRef = useRef<CeilingTelemetryMap>({});
  const activeFieldRef = useRef<{ key: string; lastTickMs: number } | null>(null);
  const isComposingRef = useRef(false);
  const deferredSaveRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<Promise<CeilingRecord> | null>(null);
  const openConsentRef = useRef('');
  const headingRef = useRef<HTMLDivElement>(null);
  const openCardRefs = useRef<Partial<Record<CeilingOpenQuestionSpec['id'], HTMLElement | null>>>({});

  const touchFieldActivity = useCallback((key: string, pastedChars = 0) => {
    const now = Date.now();
    const map = telemetryRef.current;
    const prev = map[key] ?? { activeSeconds: 0, pastedChars: 0, pasteCount: 0, firstInputAt: new Date(now).toISOString() };
    const active = activeFieldRef.current;
    let addSeconds = 0;
    if (active && active.key === key) {
      const elapsedSec = Math.floor((now - active.lastTickMs) / 1000);
      // 超过 15 秒无操作视为暂停离开，最多记 15 秒活跃间隔
      if (elapsedSec > 0) addSeconds = Math.min(elapsedSec, 15);
      active.lastTickMs = now;
    } else {
      activeFieldRef.current = { key, lastTickMs: now };
    }
    map[key] = {
      activeSeconds: prev.activeSeconds + addSeconds,
      pastedChars: prev.pastedChars + pastedChars,
      pasteCount: prev.pasteCount + (pastedChars > 0 ? 1 : 0),
      firstInputAt: prev.firstInputAt ?? new Date(now).toISOString(),
    };
  }, []);

  const flushFieldFocus = useCallback((key: string) => {
    if (activeFieldRef.current?.key === key) {
      touchFieldActivity(key, 0);
      activeFieldRef.current = null;
    }
  }, [touchFieldActivity]);

  useEffect(() => {
    currentRef.current = current;
    answersRef.current = answers;
  }, [current, answers]);

  const receive = useCallback((item: CeilingRecord, cross?: CrossDiagnosis | null) => {
    currentRef.current = item;
    answersRef.current = item.answers;
    telemetryRef.current = item.answers.telemetry ? structuredClone(item.answers.telemetry) : {};
    activeFieldRef.current = null;
    const snap = JSON.stringify(item.answers);
    savedRef.current = snap;
    setDirty(false);
    setCurrent(item);
    setAnswers(item.answers);
    if (cross !== undefined) setCrossDiagnosis(cross);
    setConsent(false);
  }, []);

  const resume = useCallback(
    (item: CeilingRecord, cross?: CrossDiagnosis | null) => {
      receive(item, cross);
      openConsentRef.current = '';
      if (item.status === 'failed') {
        setStep(5);
        return;
      }
      if (item.status !== 'draft') {
        setStep(0);
        return;
      }
      const a = item.answers;
      const anyScenarioTouched = a.scenarioIds.some(
        id => (a.scenarios[id]?.step1Answer?.length ?? 0) > 0 || Boolean(a.scenarios[id]?.step1LockedAt),
      );
      const anyTrait = Object.keys(a.traitChoices).length > 0;
      const anyOpen = CEILING_OPEN_QUESTIONS.some(
        q =>
          (a.openAnswers[q.id]?.answer?.length ?? 0) > 0 ||
          Object.values(a.openAnswers[q.id]?.subAnswers ?? {}).some(v => v.length > 0),
      );
      if (!anyScenarioTouched && !anyTrait && !anyOpen) {
        setStep(0);
        return;
      }
      const allScenariosDone = a.scenarioIds.every(
        id => Boolean(a.scenarios[id]?.step1LockedAt) && (a.scenarios[id]?.step2Answer?.trim().length ?? 0) >= 30,
      );
      if (!allScenariosDone) {
        setStep(1);
        return;
      }
      const firstHalfDone = a.traitIds.slice(0, 15).every(id => Boolean(a.traitChoices[id]));
      if (!firstHalfDone) {
        setStep(2);
        return;
      }
      const secondHalfDone = a.traitIds.slice(15).every(id => Boolean(a.traitChoices[id]));
      if (!secondHalfDone) {
        setStep(3);
        return;
      }
      const openDone = CEILING_OPEN_QUESTIONS.every(q => isOpenAnswerReady(q, a.openAnswers[q.id]));
      setStep(openDone ? 5 : 4);
    },
    [receive],
  );

  const readHistory = useCallback(async (pageNumber: number) => {
    const value = await request<HistoryData>(`${endpoint}?offset=${(pageNumber - 1) * 20}`);
    setHistory(value);
    setCrossDiagnosis(value.crossDiagnosis);
    return value;
  }, []);

  const openRecord = useCallback(
    async (id: string) => {
      const result = await request<{ item: CeilingRecord; crossDiagnosis: CrossDiagnosis | null }>(
        `${endpoint}?id=${encodeURIComponent(id)}`,
      );
      resume(result.item, result.crossDiagnosis);
    },
    [resume],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await readHistory(1);
      const target = initialId || list.activeId;
      if (target) await openRecord(target);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '潜能上限测评暂时无法加载。');
    } finally {
      setLoading(false);
    }
  }, [initialId, openRecord, readHistory]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const persist = useCallback(async (): Promise<CeilingRecord> => {
    if (pendingSaveRef.current) await pendingSaveRef.current;
    const item = currentRef.current;
    const ans = answersRef.current;
    if (!item || !ans) throw new Error('请先开始测评。');
    if (activeFieldRef.current) touchFieldActivity(activeFieldRef.current.key, 0);
    const hasTelemetry = Object.keys(telemetryRef.current).length > 0;
    const payloadAnswers: CeilingAnswers = hasTelemetry ? { ...ans, telemetry: telemetryRef.current } : ans;
    const snapshot = JSON.stringify(ans);
    if (savedRef.current === snapshot || !['draft', 'failed'].includes(item.status)) {
      setDirty(false);
      return item;
    }
    setSaving(true);
    const work = request<{ item: CeilingRecord }>(endpoint, {
      action: 'save',
      id: item.id,
      expectedVersion: item.version,
      answers: JSON.parse(JSON.stringify(payloadAnswers)),
    }).then(({ item: updated }) => {
      if (currentRef.current?.id === updated.id) {
        currentRef.current = updated;
        savedRef.current = snapshot;
        setCurrent(updated);
        // 不使用服务端 trim 后的 updated.answers 覆写本地编辑态，避免光标乱跳、吃回车或吞字
        const stillDirty = Boolean(answersRef.current) && JSON.stringify(answersRef.current) !== snapshot;
        setDirty(stillDirty);
        if (!stillDirty) setNotice('作答已保存');
      }
      return updated;
    });
    pendingSaveRef.current = work;
    try {
      return await work;
    } finally {
      if (pendingSaveRef.current === work) pendingSaveRef.current = null;
      setSaving(false);
    }
  }, [touchFieldActivity]);

  const currentId = current?.id;
  const currentStatus = current?.status;
  const currentVersion = current?.version;
  const scheduleAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (isComposingRef.current) {
        deferredSaveRef.current = true;
        return;
      }
      void persist().catch(caught =>
        setError(caught instanceof Error ? caught.message : '自动保存未完成，请手动重试保存。'),
      );
    }, 1500);
  }, [persist]);

  useEffect(() => {
    if (!currentId || !currentStatus || !['draft', 'failed'].includes(currentStatus) || !dirty) return;
    scheduleAutoSave();
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [answers, currentId, currentStatus, currentVersion, dirty, scheduleAutoSave]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (currentRef.current && answersRef.current && savedRef.current !== JSON.stringify(answersRef.current)) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const activeId = current?.id;
  const activeStatus = current?.status;
  useEffect(() => {
    if (!activeId || activeStatus !== 'analyzing') return;
    let stopped = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const value = await request<{ item: CeilingRecord; crossDiagnosis: CrossDiagnosis | null }>(
          `${endpoint}?id=${encodeURIComponent(activeId)}`,
          undefined,
          controller.signal,
        );
        if (!stopped) {
          receive(value.item, value.crossDiagnosis);
          if (value.item.status !== 'analyzing') {
            notifyAssessmentActivity();
            return;
          }
        }
      } catch (caught) {
        if (!stopped) setError(caught instanceof Error ? caught.message : '状态暂时无法刷新，分析可能仍在继续。');
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1800);
    const wake = () => {
      clearTimeout(timer);
      void poll();
    };
    window.addEventListener(ASSESSMENT_ACTIVITY_EVENT, wake);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener(ASSESSMENT_ACTIVITY_EVENT, wake);
    };
  }, [activeId, activeStatus, receive]);

  const act = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作暂未完成。');
    } finally {
      setBusy(false);
    }
  };

  const begin = () =>
    act(async () => {
      const { item } = await request<{ item: CeilingRecord }>(endpoint, { action: 'create' });
      receive(item);
      setStep(0);
      setHistory(h => ({ ...h, activeId: item.id }));
    });

  const goHistory = () =>
    act(async () => {
      if (currentRef.current && ['draft', 'failed'].includes(currentRef.current.status)) {
        await persist();
      }
      setCurrent(null);
      currentRef.current = null;
      setAnswers(null);
      answersRef.current = null;
      await readHistory(1);
      setPage(1);
    });

  const goStep = (index: number) => {
    if (index === step) return;
    setStep(index);
    headingRef.current?.focus();
  };

  const updateScenarioField = (scenarioId: string, field: 'step1Answer' | 'step2Answer', value: string) => {
    touchFieldActivity(`scenario:${scenarioId}:${field === 'step1Answer' ? 'step1' : 'step2'}`);
    setAnswers(prev => {
      if (!prev) return prev;
      const existing = prev.scenarios[scenarioId] ?? { scenarioId, step1Answer: '', step2Answer: '' };
      return {
        ...prev,
        scenarios: {
          ...prev.scenarios,
          [scenarioId]: { ...existing, [field]: value },
        },
      };
    });
    setDirty(true);
    if (error) setError('');
  };

  const lockScenario = (scenarioId: string) =>
    act(async () => {
      const currentAns = answersRef.current;
      if (!currentAns) return;
      const step1Text = currentAns.scenarios[scenarioId]?.step1Answer?.trim() ?? '';
      if (step1Text.length < 30) {
        throw new Error('请先写出至少 30 字的初步分析，再锁定初判并触发前提反转。');
      }
      setLockingScenarioId(scenarioId);
      try {
        const savedItem = await persist();
        const { item } = await request<{ item: CeilingRecord }>(endpoint, {
          action: 'lock_scenario',
          id: savedItem.id,
          expectedVersion: savedItem.version,
          scenarioId,
          step1Answer: step1Text,
        });
        receive(item);
        setNotice('初判已锁定，前提反转题已触发。');
      } finally {
        setLockingScenarioId(null);
      }
    });

  const confirmUnlockScenario = async () => {
    if (!unlockTarget || busy) return;
    const { scenarioId } = unlockTarget;
    setBusy(true);
    setUnlockError('');
    setError('');
    setNotice('');
    setUnlockingScenarioId(scenarioId);
    try {
      const savedItem = await persist();
      const { item } = await request<{ item: CeilingRecord }>(endpoint, {
        action: 'unlock_scenario',
        id: savedItem.id,
        expectedVersion: savedItem.version,
        scenarioId,
      });
      receive(item);
      setUnlockTarget(null);
      setNotice('已解锁第一步初判，修改后请重新锁定以触发新的前提反转题。');
    } catch (caught) {
      setUnlockError(caught instanceof Error ? caught.message : '解锁暂未完成，请重试。');
    } finally {
      setUnlockingScenarioId(null);
      setBusy(false);
    }
  };

  const updateTraitChoice = (traitId: string, value: string) => {
    setAnswers(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        traitChoices: { ...prev.traitChoices, [traitId]: value },
      };
    });
    setDirty(true);
    if (error) setError('');
  };

  const updateOpenField = (
    questionId: CeilingOpenQuestionSpec['id'],
    field: 'answer' | 'followUpAnswer',
    value: string,
  ) => {
    touchFieldActivity(field === 'answer' ? `open:${questionId}` : `open:${questionId}:followup`);
    setAnswers(prev => {
      if (!prev) return prev;
      const existing = prev.openAnswers[questionId] ?? { answer: '' };
      const resetChecked = field === 'answer' && !existing.followUpPrompt;
      return {
        ...prev,
        openAnswers: {
          ...prev.openAnswers,
          [questionId]: {
            ...existing,
            [field]: value,
            ...(resetChecked ? { followUpChecked: undefined } : {}),
          },
        },
      };
    });
    setDirty(true);
    if (error) setError('');
  };

  const updateOpenSubField = (
    questionId: CeilingOpenQuestionSpec['id'],
    partKey: string,
    value: string,
  ) => {
    const spec = CEILING_OPEN_QUESTION_MAP.get(questionId);
    if (!spec?.parts) return;
    touchFieldActivity(`open:${questionId}:${partKey}`);
    setAnswers(prev => {
      if (!prev) return prev;
      const existing = prev.openAnswers[questionId] ?? { answer: '' };
      const nextSub: Record<string, string> = {};
      for (const part of spec.parts!) {
        nextSub[part.key] = part.key === partKey ? value : (existing.subAnswers?.[part.key] ?? '');
      }
      const resetChecked = !existing.followUpPrompt;
      return {
        ...prev,
        openAnswers: {
          ...prev.openAnswers,
          [questionId]: {
            ...existing,
            subAnswers: nextSub,
            answer: composeOpenSubAnswers(spec, nextSub),
            ...(resetChecked ? { followUpChecked: undefined } : {}),
          },
        },
      };
    });
    setDirty(true);
    if (error) setError('');
  };

  const checkOpenFollowUpsAndProceed = (advanceWhenClear: boolean) =>
    act(async () => {
      setCheckingFollowUps(true);
      setAutoFollowUpNotice('');
      try {
        const savedItem = await persist();
        const { item, triggeredIds } = await request<{
          item: CeilingRecord;
          triggeredIds: CeilingOpenQuestionSpec['id'][];
        }>(endpoint, {
          action: 'check_open_followups',
          id: savedItem.id,
          expectedVersion: savedItem.version,
        });
        receive(item);
        if (triggeredIds.length > 0) {
          setAutoFollowUpNotice(
            `系统针对 ${triggeredIds.length} 道开放题尚未展开的关键细节，自动生成了 1 句补充追问（下方已标出）。补充后能更准确呈现你的真实上限；如确认无需补充，再次点击右下角按钮即可进入提交页。`,
          );
          if (step !== 4) setStep(4);
          const firstId = triggeredIds[0];
          requestAnimationFrame(() => {
            openCardRefs.current[firstId]?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          });
        } else {
          setNotice('3 道开放题关键要素均已齐备。');
          if (advanceWhenClear) goStep(5);
        }
      } finally {
        setCheckingFollowUps(false);
      }
    });

  const sendFollowUp = (questionId: CeilingOpenQuestionSpec['id']) =>
    act(async () => {
      const currentAns = answersRef.current;
      const spec = CEILING_OPEN_QUESTION_MAP.get(questionId);
      if (!currentAns || !spec) return;
      const openState = currentAns.openAnswers[questionId];
      if (!isOpenAnswerReady(spec, openState)) {
        throw new Error(
          spec.parts && openState?.subAnswers
            ? '请先完成本题两个部分的基本回答，再请求 AI 补充追问。'
            : '请先写至少 30 字主回答，再请求 AI 补充追问。',
        );
      }
      const ansText = openState?.answer?.trim() ?? '';
      setAskingOpenId(questionId);
      try {
        const savedItem = await persist();
        const { item } = await request<{ item: CeilingRecord }>(endpoint, {
          action: 'followup',
          id: savedItem.id,
          expectedVersion: savedItem.version,
          questionId,
          answer: ansText,
          consent: true,
        });
        openConsentRef.current = item.id;
        receive(item);
        setNotice('补充追问已生成（选答，也可直接提交）。');
      } finally {
        setAskingOpenId(null);
      }
    });

  const requestFollowUp = (questionId: CeilingOpenQuestionSpec['id']) => {
    if (!current) return;
    if (openConsentRef.current !== current.id) {
      setPendingFollowUp(questionId);
      return;
    }
    void sendFollowUp(questionId);
  };

  const analyze = () =>
    act(async () => {
      if (!answersRef.current) return;
      parseCeilingAnswers(answersRef.current, true);
      const savedItem = await persist();
      const { item } = await request<{ item: CeilingRecord }>(endpoint, {
        action: 'analyze',
        id: savedItem.id,
        expectedVersion: savedItem.version,
        consent,
      });
      receive(item);
      notifyAssessmentActivity();
    });

  const cancel = async () => {
    if (!cancelTarget || busy) return;
    setBusy(true);
    setCancelError('');
    try {
      const latest = currentRef.current?.id === cancelTarget.id ? currentRef.current : cancelTarget;
      const { item } = await request<{ item: CeilingRecord }>(endpoint, {
        action: 'cancel',
        id: latest.id,
        expectedVersion: latest.version,
      });
      receive(item);
      setStep(5);
      setNotice('分析已取消，作答已保留。');
      setCancelTarget(null);
      notifyAssessmentActivity();
    } catch (caught) {
      setCancelError(caught instanceof Error ? caught.message : '取消分析未完成。');
    } finally {
      setBusy(false);
    }
  };

  const removeRecord = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await request(endpoint, {
        action: 'delete',
        id: deleteTarget.id,
        expectedVersion: deleteTarget.version,
      });
      if (current?.id === deleteTarget.id) {
        setCurrent(null);
        currentRef.current = null;
        setAnswers(null);
        answersRef.current = null;
      }
      setDeleteTarget(null);
      await readHistory(1);
      setPage(1);
      notifyAssessmentActivity();
    } catch (caught) {
      setDeleteError(caught instanceof Error ? caught.message : '删除失败。');
    } finally {
      setBusy(false);
    }
  };

  const scenarioIds = answers?.scenarioIds;
  const drawnScenarios = useMemo(() => (scenarioIds ? resolveCeilingScenarios(scenarioIds) : []), [scenarioIds]);
  const lockedCount = answers ? answers.scenarioIds.filter(id => Boolean(answers.scenarios[id]?.step1LockedAt)).length : 0;
  const completedScenarioCount = answers
    ? answers.scenarioIds.filter(
        id => Boolean(answers.scenarios[id]?.step1LockedAt) && (answers.scenarios[id]?.step2Answer?.trim().length ?? 0) >= 30,
      ).length
    : 0;
  const traitAnsweredCount = answers ? answers.traitIds.filter(id => Boolean(answers.traitChoices[id])).length : 0;
  const openCompletedCount = answers
    ? CEILING_OPEN_QUESTIONS.filter(q => isOpenAnswerReady(q, answers.openAnswers[q.id])).length
    : 0;
  const uncheckedReadyOpenCount = answers
    ? CEILING_OPEN_QUESTIONS.filter(q => {
        const st = answers.openAnswers[q.id];
        return isOpenAnswerReady(q, st) && !st?.followUpPrompt && !st?.followUpChecked;
      }).length
    : 0;
  const hasAnyOpenFollowUp = answers
    ? CEILING_OPEN_QUESTIONS.some(q => Boolean(answers.openAnswers[q.id]?.followUpPrompt))
    : false;

  // 仅在「核对提交」页运行严格完整度校验，避免输入热路径每次按键都抛出和捕获异常
  const incomplete = useMemo(() => {
    if (!answers || step !== 5) return '';
    try {
      parseCeilingAnswers(answers, true);
      return '';
    } catch (caught) {
      return caught instanceof Error ? caught.message : '请完成所有必填项。';
    }
  }, [answers, step]);

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };
  const handleCompositionEnd = () => {
    isComposingRef.current = false;
    if (deferredSaveRef.current) {
      deferredSaveRef.current = false;
      if (currentRef.current && ['draft', 'failed'].includes(currentRef.current.status)) {
        scheduleAutoSave();
      }
    }
  };

  const firstGapStep = (): number => {
    if (!answers) return 1;
    if (completedScenarioCount < 3) return 1;
    if (answers.traitIds.slice(0, 15).some(id => !answers.traitChoices[id])) return 2;
    if (answers.traitIds.slice(15).some(id => !answers.traitChoices[id])) return 3;
    return 4;
  };

  const stepComplete = (index: number): boolean => {
    if (!answers) return false;
    if (index === 0) return lockedCount > 0 || traitAnsweredCount > 0 || openCompletedCount > 0;
    if (index === 1) return completedScenarioCount === 3;
    if (index === 2) return answers.traitIds.slice(0, 15).every(id => Boolean(answers.traitChoices[id]));
    if (index === 3) return answers.traitIds.slice(15).every(id => Boolean(answers.traitChoices[id]));
    if (index === 4) return openCompletedCount === CEILING_OPEN_QUESTIONS.length;
    return false;
  };

  const renderTraitSlice = (start: number, end: number) => {
    if (!answers) return null;
    const slice = answers.traitIds.slice(start, end);
    return (
      <>
        <p className="ceiling-module-banner">
          本模块共 30 道等价值权衡题（每项选择均有价值和代价，绝不计入潜能上限分），请凭最自然的直觉选择更接近你的做法。
        </p>
        {slice.map((id, idx) => {
          const q = CEILING_TRAIT_MAP.get(id);
          if (!q) return null;
          const number = start + idx + 1;
          return (
            <fieldset className="assessment-question" key={id} data-number={number}>
              <legend>
                <span className="ceiling-block-pill">{q.blockLabel}</span>
                {number}. {q.text}
              </legend>
              <div className="assessment-options" data-kind="tradeoff">
                <RadioGroup
                  name={`ceiling-trait-${q.id}`}
                  aria-label={q.text}
                  variant="cards"
                  value={answers.traitChoices[q.id] ?? ''}
                  options={q.options.map(opt => ({ value: opt.value, label: opt.label }))}
                  onValueChange={val => updateTraitChoice(q.id, val)}
                />
              </div>
            </fieldset>
          );
        })}
      </>
    );
  };

  return (
    <div className="assessment-workspace ceiling-workspace">
      {onBackToHub && !current && (
        <div className="ceiling-hub-bar">
          <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={onBackToHub}>
            返回测评中心
          </Button>
          <span className="ceiling-muted">工具二 · 潜能上限与方向测评（硬核深度版）</span>
        </div>
      )}

      {loading ? (
        <p role="status">正在读取潜能上限测评…</p>
      ) : (
        <>
          {error && (
            <InlineNotice tone="error" title="操作未完成">
              {error}
              {!current && <Button onClick={() => void load()}>重新加载</Button>}
              {current && dirty && ['draft', 'failed'].includes(current.status) && (
                <Button disabled={busy || saving} onClick={() => void act(async () => { await persist(); })}>
                  重试保存
                </Button>
              )}
            </InlineNotice>
          )}

          {!current || !answers ? (
            <>
              {crossDiagnosis && <CrossDiagnosisCard diagnosis={crossDiagnosis} />}
              <section className="assessment-records">
                <header>
                  <div>
                    <h2>潜能上限与方向测评记录</h2>
                    <p className="ceiling-muted">
                      不问现岗、不依赖过往履历：通过 3 套零前置陌生微场景反转推演、30 道特质能量权衡与 3 道深度开放题，测出你的潜能上限与跨赛道方向。
                    </p>
                  </div>
                  {!history.activeId ? (
                    <Button disabled={busy} variant="primary" onClick={begin}>
                      开始测评
                    </Button>
                  ) : (
                    !history.items.some(i => i.id === history.activeId) && (
                      <Button disabled={busy} variant="primary" onClick={() => void act(() => openRecord(history.activeId!))}>
                        继续测评
                      </Button>
                    )
                  )}
                </header>
                {!history.items.length ? (
                  <p>暂无潜能上限测评记录。点击右上角「开始测评」即可开启（全程约 25–30 分钟，支持随时自动保存断点续答）。</p>
                ) : (
                  <div className="assessment-history">
                    {history.items.map(item => (
                      <article key={item.id}>
                        <div>
                          <div className="ceiling-history-title">
                            <strong>{statusLabels[item.status]}</strong>
                            {item.tierLabel && <StatusTag status="info">{item.tierLabel}</StatusTag>}
                            {typeof item.averageScore === 'number' && (
                              <span className="ceiling-muted">上限均分 {item.averageScore.toFixed(2)} / 5</span>
                            )}
                          </div>
                          <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                        </div>
                        <div className="assessment-actions">
                          <Button
                            size="small"
                            variant={item.id === history.activeId ? 'primary' : 'secondary'}
                            disabled={busy}
                            onClick={() => void act(() => openRecord(item.id))}
                          >
                            {item.status === 'completed' ? '查看报告' : item.status === 'analyzing' ? '查看进度' : '继续测评'}
                          </Button>
                          <Button
                            variant="quiet"
                            size="small"
                            disabled={busy || item.status === 'analyzing'}
                            icon={<Trash2 size={16} />}
                            onClick={() => {
                              setDeleteTarget(item);
                              setDeleteError('');
                            }}
                          >
                            删除
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {history.total > 20 && (
                  <Pagination
                    label="潜能上限测评分页"
                    summary={<>共 {history.total} 份</>}
                    total={history.total}
                    page={page}
                    pageCount={Math.ceil(history.total / 20)}
                    disabled={busy}
                    onPageChange={next =>
                      void act(async () => {
                        if (next === page) return;
                        await readHistory(next);
                        setPage(next);
                      })
                    }
                  />
                )}
              </section>
            </>
          ) : (
            <>
              <div className="assessment-toolbar">
                <Button variant="quiet" disabled={busy || saving} icon={<ArrowLeft size={16} />} onClick={goHistory}>
                  测评记录
                </Button>
                {onBackToHub && (
                  <Button variant="quiet" disabled={busy || saving} onClick={onBackToHub}>
                    返回测评中心
                  </Button>
                )}
                <span role="status">
                  {saving ? '正在保存…' : dirty ? '有未保存的作答' : notice || `最近保存：${formatDate(current.updatedAt)}`}
                </span>
                {['draft', 'failed'].includes(current.status) && (
                  <Button
                    variant="primary"
                    disabled={busy || saving}
                    icon={<Save size={16} />}
                    onClick={() => void act(async () => { await persist(); })}
                  >
                    保存作答
                  </Button>
                )}
              </div>

              {current.status === 'completed' ? (
                <CeilingReport item={current} crossDiagnosis={crossDiagnosis} />
              ) : current.status === 'analyzing' ? (
                <section className="assessment-running">
                  <SectionHeader
                    title="正在生成你的潜能上限与方向报告"
                    description="系统正在综合分析三套陌生场景初判→反转重构增量、开放实证及去履历赛道匹配，请稍候，无需刷新页面。"
                  />
                  <Button
                    disabled={busy}
                    variant="danger"
                    onClick={() => {
                      setCancelError('');
                      setCancelTarget(current);
                    }}
                  >
                    取消分析
                  </Button>
                </section>
              ) : (
                <>
                  {current.error && <InlineNotice tone="warning">{current.error}</InlineNotice>}
                  <Tabs
                    className="assessment-steps"
                    label="潜能上限测评步骤"
                    value={String(step)}
                    onValueChange={val => goStep(Number(val))}
                  >
                    {steps.map((label, index) => {
                      const done = index !== step && stepComplete(index);
                      return (
                        <Tab
                          key={label}
                          value={String(index)}
                          aria-label={`第${index + 1}步 ${label}${done ? ' 已完成' : ''}`}
                        >
                          <span className="assessment-step-number" aria-hidden="true">
                            {done ? <Check size={14} /> : index + 1}
                          </span>
                          {label}
                        </Tab>
                      );
                    })}
                  </Tabs>

                  <div tabIndex={-1} ref={headingRef} className="assessment-step-heading">
                    <div className="assessment-step-copy">
                      <h2>{steps[step]}</h2>
                      <p>
                        微场景 {completedScenarioCount}/3 · 特质权衡 {traitAnsweredCount}/30 · 开放题 {openCompletedCount}/3
                      </p>
                    </div>
                  </div>

                  <fieldset
                    className="assessment-form"
                    disabled={busy}
                    onCompositionStart={handleCompositionStart}
                    onCompositionEnd={handleCompositionEnd}
                  >
                    {step === 0 && (
                      <div className="assessment-method-intro">
                        <h3>为什么要做「潜能上限与方向测评」？</h3>
                        <p>
                          这份测评<strong>不采集你的当前岗位、部门或过往履历</strong>。哪怕目前岗位高度事务化、缺少发挥空间，你依然可以在全新的陌生微场景里展现真实的思考上限与适配方向。
                        </p>
                        <div className="assessment-theory-grid">
                          <div>
                            <strong>模块 A · 陌生微场景两步动态反转（约 12 分钟）</strong>
                            <p>3 套零行业门槛的真实微场景（系统拆解 / 多方博弈 / 规则突变）。锁定初判后会立刻触发前提反转，重点看你如何推翻旧假设并重新搭方案。</p>
                          </div>
                          <div>
                            <strong>模块 B · 30 题特质与能量权衡（约 6 分钟）</strong>
                            <p>去岗位化的等价值选择。<strong>完全不计入潜能上限分</strong>，只用于计算你偏好的工作对象、适配组织阶段及每种特质的价值与代价。</p>
                          </div>
                          <div>
                            <strong>模块 C · 3 道未被定价信号开放题（约 8 分钟）</strong>
                            <p>聚焦无外压时的深挖记录、被现实打脸后的认知升级、以及匮乏资源破局与真实充耗电反差；若主答遗漏关键细节，系统会自动触发 1 轮温和追问。</p>
                          </div>
                          <div>
                            <strong>与「潜能发挥度测评」自动交叉诊断</strong>
                            <p>若你也完成了工具一，系统将自动比对「潜能上限 × 潜能发挥度」，识别高潜被岗位压制、充分兑现或环境摩擦信号。</p>
                          </div>
                        </div>
                      </div>
                    )}

                    {step === 1 && (
                      <div className="ceiling-scenario-list">
                        <p className="ceiling-module-banner">
                          以下 3 套场景无需任何专业背景，请像处理身边真实难题一样写清你的判断逻辑、关键数字与第一步动作（每步 150–300 字讲清因果与取舍即可，不看文采和字数）。锁定初判后将立即给出前提反转冲击。
                        </p>
                        {drawnScenarios.map((spec, idx) => {
                          const st = answers.scenarios[spec.id] ?? { scenarioId: spec.id, step1Answer: '', step2Answer: '' };
                          const locked = Boolean(st.step1LockedAt);
                          const isLocking = lockingScenarioId === spec.id;
                          return (
                            <section className="ceiling-scenario-card" key={spec.id} data-scenario-id={spec.id}>
                              <header className="ceiling-scenario-head">
                                <StatusTag status="info">
                                  场景 {idx + 1} / 3 · {spec.categoryLabel}
                                </StatusTag>
                                <h3>{spec.title}</h3>
                                {locked && (
                                  <StatusTag status="success">
                                    <Lock size={12} aria-hidden="true" /> 初判已锁定
                                  </StatusTag>
                                )}
                              </header>
                              <p className="ceiling-scenario-bg">{spec.background}</p>
                              <ol className="ceiling-scenario-prompts">
                                {spec.step1Questions.map((q, qIdx) => (
                                  <li key={qIdx}>{q}</li>
                                ))}
                              </ol>

                              {!locked ? (
                                <div className="ceiling-step1-editor">
                                  <Field
                                    label="第一步：你的初步拆解与行动方案"
                                    helper={`已写 ${st.step1Answer.trim().length} 字（至少 30 字即可锁定初判并触发反转题；锁定后如需调整也可随时解锁修改）`}
                                  >
                                    <textarea
                                      rows={5}
                                      maxLength={3000}
                                      placeholder="写出你认为最关键的 1–2 个症结、你会先核对什么信息，以及第一步准备怎么做…"
                                      value={st.step1Answer}
                                      onFocus={() => touchFieldActivity(`scenario:${spec.id}:step1`)}
                                      onBlur={() => flushFieldFocus(`scenario:${spec.id}:step1`)}
                                      onPaste={e => {
                                        const text = e.clipboardData?.getData('text') ?? '';
                                        if (text.length > 0) touchFieldActivity(`scenario:${spec.id}:step1`, text.length);
                                      }}
                                      onChange={e => updateScenarioField(spec.id, 'step1Answer', e.target.value)}
                                    />
                                  </Field>
                                  <div className="ceiling-scenario-actions">
                                    <Button
                                      variant="primary"
                                      loading={isLocking}
                                      disabled={busy || st.step1Answer.trim().length < 30}
                                      icon={<Lock size={16} />}
                                      onClick={() => void lockScenario(spec.id)}
                                    >
                                      {isLocking ? '正在生成前提反转题…' : '锁定初判并触发前提反转'}
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <div className="ceiling-step2-flow">
                                  <div className="ceiling-locked-snapshot">
                                    <div className="ceiling-locked-head">
                                      <div className="ceiling-locked-label">已锁定的第一步初判：</div>
                                      <Button
                                        size="small"
                                        variant="secondary"
                                        icon={<LockOpen size={14} />}
                                        loading={unlockingScenarioId === spec.id}
                                        disabled={busy}
                                        onClick={() => {
                                          setUnlockError('');
                                          setUnlockTarget({
                                            scenarioId: spec.id,
                                            title: spec.title,
                                            hasStep2: st.step2Answer.trim().length > 0,
                                          });
                                        }}
                                      >
                                        解锁修改初判
                                      </Button>
                                    </div>
                                    <p>{st.step1Answer}</p>
                                  </div>
                                  <div className="ceiling-shock-box" role="region" aria-label="前提反转冲击">
                                    <div className="ceiling-shock-head">
                                      <strong>第二步 · 前提反转冲击</strong>
                                      <StatusTag status="warning">
                                        {st.step2Source === 'ai' ? 'AI 针对初判动态生成' : '标准反事实冲击'}
                                      </StatusTag>
                                    </div>
                                    <ShockPromptContent prompt={st.step2Prompt || spec.fallbackStep2Prompt} />
                                  </div>
                                  <Field
                                    label="第二步：面对上述变化，你会如何调整方案？"
                                    helper={`已写 ${st.step2Answer.trim().length} 字（至少 30 字；请结合新事实直接写出你接下来的真实打法与理由）`}
                                  >
                                    <textarea
                                      rows={5}
                                      maxLength={3000}
                                      placeholder="面对这些新变化，你会怎么调整原有安排？为什么这样取舍…"
                                      value={st.step2Answer}
                                      onFocus={() => touchFieldActivity(`scenario:${spec.id}:step2`)}
                                      onBlur={() => flushFieldFocus(`scenario:${spec.id}:step2`)}
                                      onPaste={e => {
                                        const text = e.clipboardData?.getData('text') ?? '';
                                        if (text.length > 0) touchFieldActivity(`scenario:${spec.id}:step2`, text.length);
                                      }}
                                      onChange={e => updateScenarioField(spec.id, 'step2Answer', e.target.value)}
                                    />
                                  </Field>
                                </div>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    )}

                    {step === 2 && renderTraitSlice(0, 15)}
                    {step === 3 && renderTraitSlice(15, 30)}

                    {step === 4 && (
                      <div className="ceiling-open-list">
                        <p className="ceiling-module-banner">
                          以下 3 道开放题不限职场或业余生活场景。每题 150–300 字讲清真实经过与关键事实即可（不看文采和篇幅）。点右下角继续时，系统会自动核对是否有遗漏的关键细节，仅对有缺口的题目自动弹出 1 句针对性追问。
                        </p>
                        {autoFollowUpNotice && (
                          <InlineNotice tone="info" title="已自动生成针对性补充追问">
                            {autoFollowUpNotice}
                          </InlineNotice>
                        )}
                        {CEILING_OPEN_QUESTIONS.map((q, idx) => {
                          const st = answers.openAnswers[q.id] ?? { answer: '' };
                          const isAsking = askingOpenId === q.id;
                          const ready = isOpenAnswerReady(q, st);
                          const useSplitParts = Boolean(
                            q.parts && (st.subAnswers !== undefined || st.answer.trim().length === 0),
                          );
                          return (
                            <section
                              className="ceiling-open-card"
                              key={q.id}
                              data-open-id={q.id}
                              ref={el => {
                                openCardRefs.current[q.id] = el;
                              }}
                            >
                              <header className="ceiling-open-head">
                                <StatusTag status="neutral">开放题 {idx + 1} / 3</StatusTag>
                                <h3>{q.title}</h3>
                                {st.followUpPrompt ? (
                                  <StatusTag status="warning">
                                    {st.followUpSource === 'fallback' ? '已触发标准补充追问' : '已触发 AI 补充追问'}
                                  </StatusTag>
                                ) : st.followUpChecked ? (
                                  <StatusTag status="success">关键要素已齐备</StatusTag>
                                ) : null}
                              </header>
                              {useSplitParts && q.parts ? (
                                <div className="ceiling-open-parts">
                                  {q.parts.map(part => {
                                    const partValue = st.subAnswers?.[part.key] ?? '';
                                    const partKey = `open:${q.id}:${part.key}`;
                                    return (
                                      <div className="ceiling-open-part" key={part.key}>
                                        <p className="ceiling-open-prompt">{part.prompt}</p>
                                        <Field
                                          label={part.label}
                                          helper={`当前 ${partValue.trim().length} 字（至少 ${part.minLength} 字，建议 100–250 字讲清事实与差异）`}
                                        >
                                          <textarea
                                            rows={4}
                                            maxLength={part.maxLength}
                                            placeholder={part.placeholder}
                                            value={partValue}
                                            onFocus={() => touchFieldActivity(partKey)}
                                            onBlur={() => flushFieldFocus(partKey)}
                                            onPaste={e => {
                                              const text = e.clipboardData?.getData('text') ?? '';
                                              if (text.length > 0) touchFieldActivity(partKey, text.length);
                                            }}
                                            onChange={e => updateOpenSubField(q.id, part.key, e.target.value)}
                                          />
                                        </Field>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <>
                                  <p className="ceiling-open-prompt">{q.prompt}</p>
                                  <Field
                                    label="你的真实经历与回答"
                                    helper={`${q.subtitle}（当前 ${st.answer.trim().length} 字，至少 30 字）`}
                                  >
                                    <textarea
                                      rows={5}
                                      maxLength={4000}
                                      placeholder={q.placeholder}
                                      value={st.answer}
                                      onFocus={() => touchFieldActivity(`open:${q.id}`)}
                                      onBlur={() => flushFieldFocus(`open:${q.id}`)}
                                      onPaste={e => {
                                        const text = e.clipboardData?.getData('text') ?? '';
                                        if (text.length > 0) touchFieldActivity(`open:${q.id}`, text.length);
                                      }}
                                      onChange={e => updateOpenField(q.id, 'answer', e.target.value)}
                                    />
                                  </Field>
                                </>
                              )}

                              {!st.followUpPrompt ? (
                                <div className="ceiling-followup-trigger">
                                  <Button
                                    size="small"
                                    variant={st.followUpChecked ? 'quiet' : 'secondary'}
                                    icon={<Sparkles size={15} />}
                                    loading={isAsking}
                                    disabled={busy || !ready}
                                    onClick={() => requestFollowUp(q.id)}
                                  >
                                    {isAsking
                                      ? '正在生成补充追问…'
                                      : st.followUpChecked
                                        ? '仍想获取 1 句 AI 补充追问（可选）'
                                        : '手动获取 AI 补充追问（点继续时也会自动核验）'}
                                  </Button>
                                </div>
                              ) : (
                                <div className="ceiling-open-followup">
                                  <p className="ceiling-followup-q">
                                    <strong>
                                      {st.followUpSource === 'fallback'
                                        ? '补充追问（建议补全）：'
                                        : 'AI 针对缺口补充追问（建议补全）：'}
                                    </strong>
                                    {st.followUpPrompt}
                                  </p>
                                  <Field
                                    label="补充说明（推荐填写，亦可留空直接提交）"
                                    helper="只需针对上述追问补几句具体事实或做法即可；若确认无需补充，可直接进入下一步。"
                                  >
                                    <textarea
                                      rows={3}
                                      maxLength={2500}
                                      value={st.followUpAnswer ?? ''}
                                      onFocus={() => touchFieldActivity(`open:${q.id}:followup`)}
                                      onBlur={() => flushFieldFocus(`open:${q.id}:followup`)}
                                      onPaste={e => {
                                        const text = e.clipboardData?.getData('text') ?? '';
                                        if (text.length > 0) touchFieldActivity(`open:${q.id}:followup`, text.length);
                                      }}
                                      onChange={e => updateOpenField(q.id, 'followUpAnswer', e.target.value)}
                                    />
                                  </Field>
                                </div>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    )}

                    {step === 5 && (
                      <div className="ceiling-review-submit">
                        <ul className="ceiling-check-summary">
                          <li>
                            陌生微场景推演：已锁定初判 {lockedCount}/3，已完成反转重构 {completedScenarioCount}/3
                          </li>
                          <li>特质与能量权衡：已答 {traitAnsweredCount}/30</li>
                          <li>深度开放题：已完成 {openCompletedCount}/3</li>
                        </ul>
                        {incomplete && (
                          <InlineNotice tone="warning">
                            {incomplete}
                            <Button onClick={() => goStep(firstGapStep())}>去补答</Button>
                          </InlineNotice>
                        )}
                        {!incomplete && uncheckedReadyOpenCount > 0 && (
                          <InlineNotice tone="info" title="建议先做一次开放题关键细节自动核验">
                            还有 {uncheckedReadyOpenCount} 道开放题尚未自动核验关键细节。先核验一次可避免因漏答细节影响评估准确度，耗时仅需几秒。
                            <Button
                              size="small"
                              variant="secondary"
                              loading={checkingFollowUps}
                              disabled={busy}
                              onClick={() => void checkOpenFollowUpsAndProceed(false)}
                            >
                              立即核验开放题细节
                            </Button>
                          </InlineNotice>
                        )}
                        <Checkbox
                          className="assessment-consent"
                          checked={consent}
                          onCheckedChange={setConsent}
                          label="我已核对作答，同意将本次完整问答发送给 DeepSeek Flash 模型生成潜能上限与方向报告；知晓本企业所有者可查看和导出已完成记录。"
                        />
                      </div>
                    )}
                  </fieldset>

                  <div className="assessment-actions assessment-step-actions">
                    <Button variant="quiet" disabled={busy || step === 0} onClick={() => goStep(step - 1)}>
                      上一步
                    </Button>
                    {step < 5 ? (
                      step === 4 && openCompletedCount === CEILING_OPEN_QUESTIONS.length && uncheckedReadyOpenCount > 0 ? (
                        <Button
                          disabled={busy}
                          loading={checkingFollowUps}
                          variant="primary"
                          icon={<Sparkles size={16} />}
                          onClick={() => void checkOpenFollowUpsAndProceed(true)}
                        >
                          {checkingFollowUps ? '正在核验关键细节…' : '核验关键细节并继续'}
                        </Button>
                      ) : (
                        <Button
                          disabled={busy}
                          variant="primary"
                          onClick={() =>
                            void act(async () => {
                              await persist();
                              goStep(step + 1);
                            })
                          }
                        >
                          {step === 4 && hasAnyOpenFollowUp ? '继续到核对提交' : '保存并继续'}
                        </Button>
                      )
                    ) : (
                      <Button
                        disabled={busy || Boolean(incomplete) || !consent}
                        loading={busy}
                        variant="primary"
                        onClick={analyze}
                      >
                        生成潜能上限与方向报告
                      </Button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(unlockTarget)}
        busy={busy}
        tone={unlockTarget?.hasStep2 ? 'danger' : 'info'}
        title={unlockTarget ? `解锁「${unlockTarget.title}」的第一步初判？` : '解锁第一步初判？'}
        description={
          unlockTarget?.hasStep2
            ? '解锁后可重新编辑第一步初判（原内容会完整保留），但本场景已生成的前提反转题及你已填写的第二步回答将被清空；修改完成后请重新锁定以生成新的前提反转题。'
            : '解锁后可重新编辑第一步初判（原内容会完整保留），本场景已生成的前提反转题将被重置；修改完成后请重新锁定以触发新的前提反转题。'
        }
        error={unlockError}
        confirmLabel="确认解锁修改"
        onCancel={() => {
          setUnlockError('');
          setUnlockTarget(null);
        }}
        onConfirm={() => void confirmUnlockScenario()}
      />

      <ConfirmDialog
        open={Boolean(pendingFollowUp)}
        busy={busy}
        tone="info"
        title="发送当前回答生成 1 道补充追问？"
        description={AI_CONSENT_DESC}
        confirmLabel="同意并生成追问"
        onCancel={() => setPendingFollowUp(null)}
        onConfirm={() => {
          const target = pendingFollowUp;
          setPendingFollowUp(null);
          if (target) void sendFollowUp(target);
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        busy={busy}
        tone="danger"
        title="取消本次报告生成？"
        description="取消后你可以继续修改作答并重新提交生成，不会丢失任何已填写内容。"
        error={cancelError}
        confirmLabel="确认取消"
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => void cancel()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        busy={busy}
        tone="danger"
        title="删除这份测评记录？"
        description="删除后该次作答和报告将无法恢复。"
        error={deleteError}
        confirmLabel="确认删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void removeRecord()}
      />
    </div>
  );
}
