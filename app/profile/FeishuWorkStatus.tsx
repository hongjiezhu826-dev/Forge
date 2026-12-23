import type { FeishuIntegrationStatus } from '../../lib/feishu/workStatus';
import { Disclosure } from '../components/ui/Disclosure';
import { Button } from '../components/ui/Button';

const kinds: Record<string, string> = { 'assistant-query': 'FORGE 问答', 'meeting-extract': '纪要行动项', 'recruitment-decision': '招聘审批', 'task-reconcile': '任务中心' };
const states: Record<string, string> = { queued: '等待处理', pending: '等待处理', running: '处理中', processing: '处理中', awaiting_confirmation: '待确认', completed: '已完成', retry: '等待恢复', blocked: '权限已变化', needs_review: '待人工核对', failed: '处理失败', canceled: '已取消' };
const deliveryStates: Record<string, string> = { pending: '结果等待发送', sending: '结果发送中', sent: '结果已送达', failed: '结果发送失败', skipped: '结果停止发送', needs_review: '送达结果待核对' };

const errorCategories: Record<string, string> = { needs_review: '需要核对', access_changed: '权限变化', rate_limited: '接口限流', processing_failed: '处理异常' };
export function FeishuWorkStatus({ data, onRecover, busy = false }: { data: FeishuIntegrationStatus; onRecover?: (id: string) => void; busy?: boolean }) {
  const {backlog} = data;
  const counts = backlog ? [
    {label:'待处理', count:backlog.pending}, {label:'失败', count:backlog.failed},
    {label:'待核对', count:backlog.needsReview}, {label:'投递失败', count:backlog.deliveryFailed},
    {label:'送达待核对', count:backlog.deliveryNeedsReview},
    ...(backlog.errors ?? []).map(item => ({label:errorCategories[item.category] ?? '其他异常', count:item.count})),
  ].filter(item => item.count) : [];
  if (!counts.length && !data.work.length) return null;
  return <section aria-label="飞书联动处理状态">
    {counts.length > 0 && <p>企业联动 · {counts.map(item => `${item.label} ${item.count}`).join(' · ')}</p>}
    {data.work.length > 0 && <Disclosure className="feishu-history" label={`我的联动记录（${data.work.length}）`} defaultExpanded>
      <ul>{data.work.map(item => <li key={item.id}>
        <span>{kinds[item.kind] ?? '联动请求'}</span><span>{['assistant-query', 'meeting-extract'].includes(item.kind) && item.status === 'awaiting_confirmation' ? '处理中' : states[item.status] ?? '状态待核对'}</span>
        <span>{item.deliveryStatus && <><span>{deliveryStates[item.deliveryStatus] ?? '送达状态待核对'}</span> · </>}
          <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString('zh-CN', { hour12: false })}</time>
          {item.path && item.path.startsWith('/') && !item.path.startsWith('//') && <> · <a href={item.path}>查看详情</a></>}
        </span>
        {item.recoveryDeliveryId && onRecover && <small><Button size="small" disabled={busy} onClick={() => onRecover(item.recoveryDeliveryId!)}>恢复结果投递</Button></small>}
      </li>)}</ul>
    </Disclosure>}
  </section>;
}
