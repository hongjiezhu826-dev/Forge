"use client";

import { useState } from "react";

import { ReadableText } from "../components/ui/ReadableText";
import { fetchForgeJson } from "./forgeApiClient";
import type { ForgeRouteCode, ForgeSkillReceipt } from "./forgeSkillTypes";

type ContextualAnswer = {
  answer: string;
  directBasis: string[];
  contextFacts: string[];
  caseUse: string[];
  unknowns: string[];
  changeConditions: string[];
  followUps: string[];
};

type QaTurn = {
  question: string;
  answer: ContextualAnswer;
  skill: ForgeSkillReceipt;
};

const prompts = [
  "为什么得出这个判断？",
  "哪些信息仍然不足？",
  "案例库具体提供了什么参考？",
] as const;

function sourceTitles(skill: ForgeSkillReceipt) {
  const personalOrShared = [
    ...skill.knowledge.background,
    ...skill.knowledge.cases,
    ...skill.knowledge.methods,
  ];
  return personalOrShared.length
    ? personalOrShared.map((item) => `${item.id} ${item.title}`).join(" · ")
    : "本轮没有命中可用知识，回答仅依据当前上下文。";
}

export function ContextualQa({
  context,
  route,
  title = "围绕当前结果继续问",
  concise = false,
}: {
  context: unknown;
  route: ForgeRouteCode;
  title?: string;
  concise?: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<QaTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function ask(nextQuestion = question) {
    const trimmed = nextQuestion.trim();
    if (trimmed.length < 2 || loading) return;
    setLoading(true);
    setError("");
    try {
      const { response, data } = await fetchForgeJson<{
        answer?: ContextualAnswer;
        skill?: ForgeSkillReceipt;
        error?: string;
      }>("/api/forge-context-qa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          context,
          route,
          history: turns.map((turn) => ({
            question: turn.question,
            answer: turn.answer,
          })),
        }),
      });
      if (!response.ok || !data.answer || !data.skill) {
        throw new Error(data.error || "FORGE 暂时没有完成这次答疑。");
      }
      setTurns((current) => [
        ...current,
        { question: trimmed, answer: data.answer!, skill: data.skill! },
      ]);
      setQuestion("");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "FORGE 暂时没有完成这次答疑。",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <details className="contextual-qa">
      <summary>
        <span>CONTEXT Q&amp;A</span>
        <b>{title}</b>
        <i aria-hidden="true">＋</i>
      </summary>
      <div className="contextual-qa-body">
        {!concise && <p className="contextual-qa-intro">
          不用重复背景。FORGE 会带着当前输入、当前结果、判断依据，以及本轮命中的公共/个人知识继续回答。
        </p>}
        <div className="contextual-qa-prompts" aria-label="快捷追问">
          {prompts.map((prompt) => (
            <button
              disabled={loading}
              key={prompt}
              onClick={() => void ask(prompt)}
              type="button"
            >
              {prompt}
            </button>
          ))}
        </div>
        {turns.map((turn, index) => (
          <article className="contextual-qa-turn" key={`${turn.question}-${index}`}>
            <header>
              <span>你问</span>
              <b>{turn.question}</b>
            </header>
            <ReadableText text={turn.answer.answer} />
            <div className="contextual-qa-evidence">
              <section>
                <b>直接依据</b>
                <AnswerList items={turn.answer.directBasis} />
              </section>
              <section>
                <b>案例如何使用</b>
                <AnswerList
                  items={turn.answer.caseUse}
                  empty="案例没有替代当前事实，也没有直接提供结论或参数。"
                />
              </section>
              {(turn.answer.unknowns.length > 0 ||
                turn.answer.changeConditions.length > 0) && (
                <section>
                  <b>仍需验证 / 修正条件</b>
                  <AnswerList
                    items={[
                      ...turn.answer.unknowns,
                      ...turn.answer.changeConditions,
                    ]}
                  />
                </section>
              )}
            </div>
            <small>本轮知识：{sourceTitles(turn.skill)}</small>
            {turn.answer.followUps.length > 0 && (
              <div className="contextual-qa-followups">
                {turn.answer.followUps.slice(0, 3).map((item) => (
                  <button
                    disabled={loading}
                    key={item}
                    onClick={() => void ask(item)}
                    type="button"
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </article>
        ))}
        <div className="contextual-qa-composer">
          <textarea
            aria-label="围绕当前结果继续提问"
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                void ask();
              }
            }}
            placeholder="继续问这份结果，例如：为什么不建议直接进入方案设计？"
            rows={3}
            value={question}
          />
          <button
            disabled={loading || question.trim().length < 2}
            onClick={() => void ask()}
            type="button"
          >
            {loading ? "FORGE 正在结合上下文答疑…" : "继续追问 →"}
          </button>
        </div>
        {error && <p className="contextual-qa-error">{error}</p>}
      </div>
    </details>
  );
}

function AnswerList({
  items,
  empty = "当前没有更多依据。",
}: {
  items: string[];
  empty?: string;
}) {
  if (!items.length) return <p>{empty}</p>;
  return (
    <ul>
      {items.map((item, index) => (
        <li key={`${item}-${index}`}><ReadableText text={item} /></li>
      ))}
    </ul>
  );
}
