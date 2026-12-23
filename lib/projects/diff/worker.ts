import { parseDocument } from './parse';
import { compareDocuments, DIFF_VERSION, PARSER_VERSION } from './diff';
import type { DiffFile, DiffProgress } from './types';

const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<{ baseline: DiffFile; target: DiffFile }>) => void) | null; postMessage: (data: unknown) => void };
scope.onmessage = async event => {
  const progress = (stage: string, completed: number) => scope.postMessage({ type: 'progress', progress: { stage, completed, total: 4 } satisfies DiffProgress });
  try {
    const { baseline, target } = event.data;
    progress('hash', 0);
    const hash = async (buffer: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))).map(b => b.toString(16).padStart(2, '0')).join('');
    const [baselineSha256, targetSha256] = await Promise.all([hash(baseline.buffer), hash(target.buffer)]);
    progress('parse-baseline', 1);
    const a = await parseDocument(baseline);
    progress('parse-target', 2);
    const b = await parseDocument(target);
    progress('compare', 3);
    const result = { ...compareDocuments(a, b), baselineSha256, targetSha256, parserVersion: PARSER_VERSION, diffVersion: DIFF_VERSION };
    progress('done', 4); scope.postMessage({ type: 'done', result });
  } catch (error) { scope.postMessage({ type: 'error', error: error instanceof Error ? error.message : '本地比较失败。' }); }
};
