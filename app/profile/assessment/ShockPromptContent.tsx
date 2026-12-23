'use client';
import { useMemo } from 'react';
import { formatShockPrompt } from '../../../lib/assessment/ceiling/formatShockPrompt';

const CIRCLE_MARKS = ['①', '②', '③', '④', '⑤'] as const;

export function ShockPromptContent({ prompt }: { prompt: string }) {
  const formatted = useMemo(() => formatShockPrompt(prompt), [prompt]);

  return (
    <div className="ceiling-shock-body">
      {formatted.contextBlocks.length > 0 && (
        <div className="ceiling-shock-context">
          {formatted.contextBlocks.map((block, idx) => (
            <div className="ceiling-shock-para-group" key={idx}>
              {block.text && <p className="ceiling-shock-para">{block.text}</p>}
              {block.bullets && block.bullets.length > 0 && (
                <ul className="ceiling-shock-bullets">
                  {block.bullets.map((item, bIdx) => (
                    <li key={bIdx}>
                      <span className="ceiling-shock-bullet-mark" aria-hidden="true">
                        {CIRCLE_MARKS[bIdx] ?? '•'}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {formatted.questions.length > 0 && (
        <div className="ceiling-shock-questions">
          <div className="ceiling-shock-q-lead">{formatted.questionLead || '请针对以上变化回答：'}</div>
          <ol className="ceiling-shock-q-list">
            {formatted.questions.map((q, idx) => (
              <li key={idx}>
                <span className="ceiling-shock-q-num" aria-hidden="true">
                  {idx + 1}
                </span>
                <span>{q}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
