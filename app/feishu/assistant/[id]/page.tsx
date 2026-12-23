'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import type { AssistantAnswer, AssistantSourceRef } from '../../../../lib/feishu/assistantContracts';
import { tenantFetch as fetch } from '../../../../lib/client/tenantFetch';
import { BreadcrumbSeparator, PageShell } from '../../../components/ui/PageShell';
import { SectionHeader } from '../../../components/ui/SectionHeader';
import { Button, ButtonLink } from '../../../components/ui/Button';
import { InlineNotice } from '../../../components/ui/InlineNotice';
import './assistant-result.css';
type Result = { id: string; status: string; answer: AssistantAnswer | null; sources: AssistantSourceRef[]; createdAt: string; retryAllowed: boolean };
const states: Record<string, string> = {
  queued: '问答已排队，请稍后刷新。', running: '正在整理资料，请稍后刷新。', canceling: '正在取消本次问答。', canceled: '本次问答已取消。',
  failed: '本次问答未完成，可重新查询。', 'no-evidence': '目前没有可核对的资料。', 'narrow-query': '资料超过本次问答范围，请在飞书指定项目或缩小问题。',
  'sources-changed': '资料已更新或访问权限已变化，请重新查询。',
  expired: '本次问答已超过保留期限，无法再查看内容。请在飞书重新发送问题。',
  'unsupported-statistics':'目前只支持本人待处理待办总数。项目、知识及其他条件统计请到对应页面核对。',
};
export default function AssistantResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [retriedRequest, setRetriedRequest] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const endpoint = `/api/integrations/feishu/assistant?id=${encodeURIComponent(id)}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error([401,403,404,410].includes(response.status) ? '问答结果不存在、已过期或当前账号无权查看。请确认登录账号和飞书绑定。' : '暂时无法读取问答结果，请重新加载。');
      const result = await response.json() as Result;
      if (!controller.signal.aborted) { setResult(result); setError(''); }
    }).catch(e => { if (!controller.signal.aborted) { setResult(null); setError(String(e.message)); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, refresh]);
  const refreshResult = () => { setLoading(true); setError(''); setRefresh(value => value + 1); };
  const retry = async () => {
    if (pending || retriedRequest === id) return;
    setPending(true); setNotice('');
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nonce: crypto.randomUUID() }) });
      if (!response.ok) throw new Error('暂时无法重新查询，请稍后在飞书发送问题。');
      setRetriedRequest(id);
      setNotice('新查询已排队，结果将发送至本人飞书。');
    } catch (e) { setNotice((e as Error).message); } finally { setPending(false); }
  };
  return <PageShell className="assistant-result" density="comfortable" title="飞书问答详情"
    breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">飞书问答详情</span></>}
    actions={<ButtonLink href="/profile" variant="secondary">返回个人设置</ButtonLink>}>
    {error ? <InlineNotice className="assistant-result__error" title="问答结果读取失败" tone="error"><p>{error}</p><Button disabled={loading} onClick={refreshResult}>重新加载结果</Button></InlineNotice> : !result ? <p role="status">正在读取问答结果…</p> : <>
      {result.answer ? <article className="assistant-result__answer editorial-prose"><SectionHeader title="问答结果" description={`资料时间：${new Date(result.createdAt).toLocaleString('zh-CN', { hour12: false })}`} />{result.answer.paragraphs.map((paragraph, index) => <section key={index} className="assistant-result__paragraph">
        <p>{paragraph.text}</p>
        <ul className="assistant-result__sources">{paragraph.sourceIds.map(sourceId => {
          const source = result.sources.find(item => item.id === sourceId);
          return source ? <li key={sourceId}><a href={source.path}>{source.title}</a></li> : null;
        })}</ul>
      </section>)}{result.answer.limitations.map((text, index) => <p key={index}>{text}</p>)}
      </article> : <p role="status">{states[result.status] ?? '请稍后刷新查看状态。'}</p>}
      <div className="assistant-result__actions">
        <Button loading={loading} onClick={refreshResult}>刷新状态</Button>
        {result.retryAllowed && !['narrow-query','unsupported-statistics'].includes(result.status) && <Button variant="primary" loading={pending} disabled={pending || retriedRequest === id} onClick={() => void retry()}>{pending ? '正在提交…' : '重新查询'}</Button>}
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
  </PageShell>;
}
