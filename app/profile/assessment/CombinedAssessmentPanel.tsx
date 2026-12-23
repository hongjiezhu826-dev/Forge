'use client';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Sparkles, Trash2 } from 'lucide-react';
import { tenantFetch } from '../../../lib/client/tenantFetch';
import { ASSESSMENT_ACTIVITY_EVENT, notifyAssessmentActivity } from '../../../lib/client/assessmentActivity';
import type {
  CombinedAssessmentRecord,
  CombinedAssessmentSummary,
  CombinedEligibility,
} from '../../../lib/assessment/combined/contracts';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/Button';
import { InlineNotice } from '../../components/ui/InlineNotice';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { Checkbox } from '../../components/ui/SelectionControls';
import { StatusTag } from '../../components/ui/StatusTag';
import { CombinedReportView } from './CombinedReportView';
import { CrossDiagnosisCard } from './CrossDiagnosisCard';

const endpoint = '/api/combined-assessment';
const statusLabels: Record<CombinedAssessmentSummary['status'], string> = {
  analyzing: '综合报告生成中',
  completed: '综合报告已生成',
  failed: '生成未完成',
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

type ListPayload = {
  items: CombinedAssessmentSummary[];
  total: number;
  activeId: string | null;
  eligibility: CombinedEligibility;
};

export function CombinedAssessmentPanel({
  initialId,
  onBackToHub,
  onOpenFulfillment,
  onOpenCeiling,
}: {
  initialId?: string | null;
  onBackToHub?: () => void;
  onOpenFulfillment?: (id?: string) => void;
  onOpenCeiling?: (id?: string) => void;
}) {
  const [list, setList] = useState<ListPayload | null>(null);
  const [current, setCurrent] = useState<CombinedAssessmentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<CombinedAssessmentSummary | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const loadList = useCallback(async () => {
    const data = await request<ListPayload>(`${endpoint}?offset=0`);
    setList(data);
    return data;
  }, []);

  const openRecord = useCallback(async (id: string) => {
    const { item } = await request<{ item: CombinedAssessmentRecord }>(`${endpoint}?id=${encodeURIComponent(id)}`);
    setCurrent(item);
  }, []);

  const init = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await loadList();
      const target = initialId || data.activeId || data.items.find(i => i.status === 'completed')?.id || null;
      if (target) await openRecord(target);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '双测综合报告暂时无法加载。');
    } finally {
      setLoading(false);
    }
  }, [initialId, loadList, openRecord]);

  useEffect(() => {
    const timer = setTimeout(() => void init(), 0);
    return () => clearTimeout(timer);
  }, [init]);

  const activeId = current?.id;
  const activeStatus = current?.status;
  useEffect(() => {
    if (!activeId || activeStatus !== 'analyzing') return;
    let stopped = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { item } = await request<{ item: CombinedAssessmentRecord }>(
          `${endpoint}?id=${encodeURIComponent(activeId)}`,
          undefined,
          controller.signal,
        );
        if (!stopped) {
          setCurrent(item);
          if (item.status !== 'analyzing') {
            void loadList();
            notifyAssessmentActivity();
            return;
          }
        }
      } catch (caught) {
        if (!stopped) setError(caught instanceof Error ? caught.message : '状态暂时无法刷新。');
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
  }, [activeId, activeStatus, loadList]);

  const generate = async () => {
    if (busy || !consent) return;
    setBusy(true);
    setError('');
    try {
      const { item } = await request<{ item: CombinedAssessmentRecord }>(endpoint, {
        action: 'generate',
        consent: true,
      });
      setCurrent(item);
      setConsent(false);
      await loadList();
      notifyAssessmentActivity();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '发起综合报告生成失败。');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!current || busy) return;
    setBusy(true);
    setError('');
    try {
      const { item } = await request<{ item: CombinedAssessmentRecord }>(endpoint, {
        action: 'cancel',
        id: current.id,
        expectedVersion: current.version,
      });
      setCurrent(item);
      await loadList();
      notifyAssessmentActivity();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '取消失败。');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await request(endpoint, {
        action: 'delete',
        id: deleteTarget.id,
        expectedVersion: deleteTarget.version,
      });
      if (current?.id === deleteTarget.id) setCurrent(null);
      setDeleteTarget(null);
      await loadList();
      notifyAssessmentActivity();
    } catch (caught) {
      setDeleteError(caught instanceof Error ? caught.message : '删除失败。');
    } finally {
      setBusy(false);
    }
  };

  const eligibility = list?.eligibility;

  return (
    <div className="assessment-workspace combined-workspace">
      {onBackToHub && (
        <div className="ceiling-hub-bar">
          <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={onBackToHub}>
            返回人才测评主页
          </Button>
          <span className="ceiling-muted">双测综合诊断报告（保留两套独立报告不变）</span>
        </div>
      )}

      {loading ? (
        <p role="status">正在读取双测综合报告…</p>
      ) : (
        <>
          {error && (
            <InlineNotice tone="error" title="操作未完成">
              {error}
              <Button onClick={() => void init()}>重试</Button>
            </InlineNotice>
          )}

          {current?.status === 'analyzing' ? (
            <section className="assessment-running">
              <SectionHeader
                title="正在结合两份独立报告撰写双测综合诊断报告"
                description="AI 正在交叉对照你的潜能发挥度八维实证与潜能上限四维推演，拆解现岗压制与真实短板，并生成三维发展路径。两份独立报告将完整保留。"
              />
              <Button disabled={busy} variant="danger" onClick={() => void cancel()}>
                取消生成
              </Button>
            </section>
          ) : current?.status === 'completed' && current.report ? (
            <>
              <div className="assessment-toolbar">
                <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={() => setCurrent(null)}>
                  全部综合报告记录
                </Button>
                <span>最近生成：{formatDate(current.updatedAt)}</span>
                {eligibility?.eligible && !eligibility.latestCombinedMatchesCurrentPair && (
                  <Button variant="primary" icon={<Sparkles size={15} />} onClick={() => setCurrent(null)}>
                    有新完成的独立报告，去重新合参
                  </Button>
                )}
              </div>
              <CombinedReportView
                reportId={current.id}
                report={current.report}
                completedAt={current.updatedAt}
                onOpenFulfillment={onOpenFulfillment}
                onOpenCeiling={onOpenCeiling}
              />
            </>
          ) : (
            <>
              {eligibility?.crossDiagnosis && <CrossDiagnosisCard diagnosis={eligibility.crossDiagnosis} />}

              <section className="assessment-records combined-generator-card">
                <SectionHeader
                  title="生成双测综合诊断报告"
                  description="当你完成「潜能发挥度测评」与「潜能上限与方向测评」两套测评后，可一键联合两套独立报告再生成一份综合诊断报告；原有两份独立报告会继续完整保留。"
                />

                {!eligibility?.eligible ? (
                  <div className="combined-missing-box">
                    <InlineNotice tone="info" title="尚需先完成两套独立测评">
                      当前状态：工具一「潜能发挥度测评」
                      <strong>{eligibility?.latestFulfillmentId ? '已完成' : '未完成'}</strong>；工具二「潜能上限与方向测评」
                      <strong>{eligibility?.latestCeilingId ? '已完成' : '未完成'}</strong>。两套都生成独立报告后，即可在此联合出具综合报告。
                    </InlineNotice>
                    <div className="assessment-actions">
                      {!eligibility?.latestFulfillmentId && onOpenFulfillment && (
                        <Button variant="primary" onClick={() => onOpenFulfillment()}>
                          先去做工具一 · 潜能发挥度测评
                        </Button>
                      )}
                      {!eligibility?.latestCeilingId && onOpenCeiling && (
                        <Button variant="primary" onClick={() => onOpenCeiling()}>
                          先去做工具二 · 潜能上限与方向测评
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="combined-ready-box">
                    <p className="ceiling-muted">
                      将自动关联你最近一次已完成的工具一报告（{eligibility.latestFulfillmentAt?.slice(0, 10)}）与工具二报告（
                      {eligibility.latestCeilingAt?.slice(0, 10)}）。
                    </p>
                    <Checkbox
                      className="assessment-consent"
                      checked={consent}
                      onCheckedChange={setConsent}
                      label="我同意将两份已完成独立测评的结构化结果与关键作答摘要发送给 DeepSeek Flash 模型，合并生成双测综合诊断报告（原独立报告不受影响，本企业所有者可查看和导出）。"
                    />
                    <div className="assessment-actions">
                      <Button
                        variant="primary"
                        icon={<Sparkles size={16} />}
                        disabled={busy || !consent}
                        loading={busy}
                        onClick={() => void generate()}
                      >
                        {list?.items.some(i => i.status === 'completed') ? '基于最新双测重新生成综合报告' : '生成双测综合诊断报告'}
                      </Button>
                    </div>
                  </div>
                )}
              </section>

              {current?.status === 'failed' && current.error && (
                <InlineNotice tone="warning" title="上次生成未完成">
                  {current.error}
                </InlineNotice>
              )}

              <section className="assessment-records">
                <header>
                  <h2>我的双测综合报告记录</h2>
                </header>
                {!list?.items.length ? (
                  <p>暂无已生成的双测综合报告。</p>
                ) : (
                  <div className="assessment-history">
                    {list.items.map(item => (
                      <article key={item.id}>
                        <div>
                          <div className="ceiling-history-title">
                            <strong>{statusLabels[item.status]}</strong>
                            {item.quadrantTitle && (
                              <StatusTag status={item.isMisfitAlert ? 'danger' : 'info'}>{item.quadrantTitle}</StatusTag>
                            )}
                          </div>
                          <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                        </div>
                        <div className="assessment-actions">
                          <Button
                            size="small"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void openRecord(item.id)}
                          >
                            {item.status === 'completed' ? '查看综合报告' : item.status === 'analyzing' ? '查看进度' : '查看详情'}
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
              </section>
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        busy={busy}
        tone="danger"
        title="删除这份双测综合报告？"
        description="仅删除这份综合报告，你的两份独立测评报告均会完整保留。"
        error={deleteError}
        confirmLabel="确认删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
