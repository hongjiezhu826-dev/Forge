'use client';
import { useEffect } from 'react';
import { tenantFetch } from '../../lib/client/tenantFetch';
import { tenantStorageKey } from '../../lib/client/tenantStorage';
import { ASSESSMENT_ACTIVITY_EVENT } from '../../lib/client/assessmentActivity';
import { dismissAiRequest, getAiRequests, upsertAiRequest, type AiRequestActivity } from '../../lib/client/aiRequestActivity';

type ActivityItem = {
  id: string;
  version: number;
  status: 'draft' | 'analyzing' | 'completed' | 'failed';
  startedAt: string;
  error: string;
};

type ActivityPayload = {
  activity?: ActivityItem | null;
  ceilingActivity?: ActivityItem | null;
  combinedActivity?: ActivityItem | null;
};

type TrackSpec = {
  key: 'activity' | 'ceilingActivity' | 'combinedActivity';
  prefix: string;
  dismissStorage: string;
  label: string;
  endpoint: string;
  sourcePath: (id: string) => string;
  reportAttr: string;
  reportDataKey: 'assessmentReport' | 'ceilingReport' | 'combinedReport';
  completedMessage: string;
  canceledMessage: string;
};

const TRACKS: readonly TrackSpec[] = [
  {
    key: 'activity',
    prefix: 'assessment:',
    dismissStorage: 'assessment-dismissed',
    label: '个人测评报告',
    endpoint: '/api/personal-assessment',
    sourcePath: id => `/profile/assessment?id=${encodeURIComponent(id)}`,
    reportAttr: '[data-assessment-report]',
    reportDataKey: 'assessmentReport',
    completedMessage: '测评报告已生成。',
    canceledMessage: '分析已取消。',
  },
  {
    key: 'ceilingActivity',
    prefix: 'ceiling:',
    dismissStorage: 'ceiling-assessment-dismissed',
    label: '潜能上限与方向报告',
    endpoint: '/api/ceiling-assessment',
    sourcePath: id => `/talent-assessment?tool=ceiling&id=${encodeURIComponent(id)}`,
    reportAttr: '[data-ceiling-report]',
    reportDataKey: 'ceilingReport',
    completedMessage: '潜能上限与方向报告已生成。',
    canceledMessage: '分析已取消。',
  },
  {
    key: 'combinedActivity',
    prefix: 'combined:',
    dismissStorage: 'combined-assessment-dismissed',
    label: '双测综合诊断报告',
    endpoint: '/api/combined-assessment',
    sourcePath: id => `/talent-assessment?tool=combined&id=${encodeURIComponent(id)}`,
    reportAttr: '[data-combined-report]',
    reportDataKey: 'combinedReport',
    completedMessage: '双测综合诊断报告已生成。',
    canceledMessage: '综合报告生成已取消。',
  },
];

/** The shared dock receives status only; personal answers and reports stay in their own APIs. */
export function AssessmentActivityBridge() {
  useEffect(() => {
    if (!document.documentElement.dataset.forgeAccountUser) return;
    const scope = tenantStorageKey('ai-request');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    const controller = new AbortController();

    const stateByPrefix = new Map<
      string,
      { dismissKey: string; dismissed: string; canceling: boolean; cancelError: string }
    >();
    for (const track of TRACKS) {
      const dismissKey = tenantStorageKey(track.dismissStorage);
      let dismissed = '';
      try {
        dismissed = sessionStorage.getItem(dismissKey) ?? '';
      } catch {
        /* Memory-only dismissal remains available. */
      }
      stateByPrefix.set(track.prefix, { dismissKey, dismissed, canceling: false, cancelError: '' });
    }

    const clearPrefix = (prefix: string) =>
      getAiRequests()
        .filter(a => a.scope === scope && a.id.startsWith(prefix))
        .forEach(a => dismissAiRequest(a.id));

    const clearAll = () => TRACKS.forEach(track => clearPrefix(track.prefix));

    const refresh = async () => {
      if (stopped || inFlight) return;
      if (timer) clearTimeout(timer);
      inFlight = true;
      let delay = 30000;
      try {
        const response = await tenantFetch('/api/personal-assessment?activity=1', { signal: controller.signal });
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            clearAll();
            stopped = true;
          }
          return;
        }
        const payload = (await response.json()) as ActivityPayload;
        if (stopped) return;

        const orderedTracks = [...TRACKS].sort((a, b) => {
          const aRunning = payload[a.key]?.status === 'analyzing' ? 1 : 0;
          const bRunning = payload[b.key]?.status === 'analyzing' ? 1 : 0;
          return aRunning - bRunning;
        });

        for (const track of orderedTracks) {
          const item = payload[track.key] ?? null;
          const st = stateByPrefix.get(track.prefix)!;
          if (!item) {
            clearPrefix(track.prefix);
            continue;
          }
          const id = `${track.prefix}${item.id}:${item.startedAt}`;
          if (
            item.status === 'completed' &&
            document.querySelector<HTMLElement>(track.reportAttr)?.dataset[track.reportDataKey] === item.id
          ) {
            dismissAiRequest(id);
            continue;
          }
          if (item.status === 'analyzing') delay = 2000;
          if (st.dismissed === id && item.status !== 'analyzing') continue;

          for (const old of getAiRequests().filter(
            a => a.scope === scope && a.id.startsWith(track.prefix) && a.id !== id,
          )) {
            dismissAiRequest(old.id);
          }

          const isCanceled = item.status === 'draft' || (item.status === 'failed' && item.error.includes('已取消'));
          const activity: AiRequestActivity = {
            id,
            scope,
            label: track.label,
            sourcePath: track.sourcePath(item.id),
            startedAt: Date.parse(item.startedAt),
            status:
              item.status === 'analyzing'
                ? 'running'
                : item.status === 'completed'
                  ? 'succeeded'
                  : isCanceled
                    ? 'stopped'
                    : 'failed',
            message:
              item.status === 'completed'
                ? track.completedMessage
                : isCanceled
                  ? item.error || track.canceledMessage
                  : item.error,
            statusLabel: isCanceled ? '已取消' : undefined,
            stopping: st.canceling,
            stopLabel: '取消分析',
            errorMessage: item.status === 'analyzing' ? st.cancelError : undefined,
            onDismiss: () => {
              st.dismissed = id;
              try {
                sessionStorage.setItem(st.dismissKey, id);
              } catch {
                /* no answer content is stored */
              }
            },
          };

          if (item.status === 'analyzing') {
            activity.stop = () => {
              if (st.canceling) return;
              st.canceling = true;
              st.cancelError = '';
              upsertAiRequest({ ...activity, stopping: true, errorMessage: undefined });
              void tenantFetch(track.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'cancel', id: item.id, expectedVersion: item.version }),
              })
                .then(async result => {
                  if (!result.ok) {
                    const body = (await result.json()) as { error?: string };
                    throw new Error(body.error || '取消未完成，请回测评页重试。');
                  }
                  window.dispatchEvent(new Event(ASSESSMENT_ACTIVITY_EVENT));
                })
                .catch(() => {
                  st.cancelError = '取消未完成，请返回测评页面重试。';
                  if (!stopped) upsertAiRequest({ ...activity, errorMessage: st.cancelError, stopping: false });
                })
                .finally(() => {
                  st.canceling = false;
                  void refresh();
                });
            };
          }
          upsertAiRequest(activity);
        }
      } catch {
        /* A temporary network error must not invent a completed or failed analysis. */
      } finally {
        inFlight = false;
        if (!stopped) timer = setTimeout(refresh, delay);
      }
    };

    const wake = () => {
      if (document.visibilityState !== 'hidden') void refresh();
    };
    void refresh();
    window.addEventListener(ASSESSMENT_ACTIVITY_EVENT, wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
      window.removeEventListener(ASSESSMENT_ACTIVITY_EVENT, wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, []);
  return null;
}
