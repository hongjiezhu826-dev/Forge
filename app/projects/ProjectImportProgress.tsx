"use client";
import { useEffect, useState } from 'react';
export function ProjectImportProgress({ stage }: {
    stage: '解析材料' | '识别计划' | '生成草稿完成' | '正在取消';
}) {
    const [startedAt] = useState(Date.now);
    const [elapsed, setElapsed] = useState(0);
    useEffect(() => { const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000); return () => window.clearInterval(timer); }, [startedAt]);
    return <div className="project-plan-import__progress" role="status" aria-live="polite"><strong>{stage}</strong><span>{stage === '生成草稿完成' ? '请核对负责人、日期和待确认事项' : `已用时 ${elapsed} 秒`}</span><ol aria-label="导入步骤"><li aria-current={stage === '解析材料' ? 'step' : undefined}>解析材料</li><li aria-current={stage === '识别计划' ? 'step' : undefined}>识别计划</li><li aria-current={stage === '生成草稿完成' ? 'step' : undefined}>生成草稿</li></ol></div>;
}
