import type { DiffFile, DiffProgress, DiffResult } from './types';

export function compareFiles(baseline: DiffFile, target: DiffFile, options?: { signal?: AbortSignal; onProgress?: (progress: DiffProgress) => void }): Promise<DiffResult> {
  return new Promise((resolve, reject) => {
    const signal = options?.signal;
    if (signal?.aborted) { reject(new DOMException('比较已取消。', 'AbortError')); return; }
    if (typeof Worker === 'undefined') { reject(new Error('当前环境不支持 Web Worker，无法执行本地比较。')); return; }
    let worker: Worker;
    try { worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'deliverable-diff' }); }
    catch (error) { reject(error); return; }
    let settled = false;
    const finish = (error?: unknown, result?: DiffResult) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null; worker.terminate();
      if (error) reject(error); else resolve(result!);
    };
    const abort = () => finish(new DOMException('比较已取消。', 'AbortError'));
    const timer = setTimeout(() => finish(new Error('本地比较超过 60 秒，请缩小文件后重试。')), 60000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = event => { event.preventDefault(); finish(new Error(event.message || '比较 Worker 启动或执行失败。')); };
    worker.onmessageerror = () => finish(new Error('比较 Worker 返回的数据无法读取。'));
    worker.onmessage = (event: MessageEvent<{ type: string; progress?: DiffProgress; result?: DiffResult; error?: string }>) => {
      if (settled) return;
      if (event.data.type === 'progress') {
        try { options?.onProgress?.(event.data.progress!); } catch (error) { finish(error); }
      } else if (event.data.type === 'done') finish(undefined, event.data.result);
      else if (event.data.type === 'error') finish(new Error(event.data.error || '本地比较失败。'));
    };
    // Preserve caller-owned bytes for retry and uploads; only copies are transferred.
    try {
      const a = { name: baseline.name, buffer: baseline.buffer.slice(0) }, b = { name: target.name, buffer: target.buffer.slice(0) };
      worker.postMessage({ baseline: a, target: b }, [a.buffer, b.buffer]);
    } catch (error) { finish(error); }
  });
}
