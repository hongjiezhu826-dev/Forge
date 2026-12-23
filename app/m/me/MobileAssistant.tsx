"use client";

import { ArrowUp, ArrowUpRight, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import type { ForgeSkillReceipt } from "../../ai/forgeSkillTypes";
import { MobileButton, MobileIconButton, MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import { useMobileDraft } from "../MobileDrafts";
import type { MobileWorkData } from "../today/workData";

type Recruitment = NonNullable<MobileWorkData["recruitment"]>;
export type AssistantContext = {
  date: string; jobs?: Recruitment["jobs"]; schedule?: Recruitment["schedule"]; mailSource?: string;
  tasks: Pick<MobileWorkData["tasks"][number], "title" | "detail" | "due" | "priority" | "approval">[];
  staff: MobileWorkData["staff"];
};
type Answer = { answer: string; directBasis: string[]; unknowns: string[]; followUps: string[] };
type Turn = { question: string; answer?: Answer; sources?: ForgeSkillReceipt["knowledge"]; error?: string };

function suggestions(context: AssistantContext) {
  const meeting = context.schedule?.[0];
  return [
    context.jobs?.length ? ["哪个开放岗位最缺候选人？", "对比开放天数、在途候选人和两周入库量"] : ["我有哪些事项需要先处理？", "按截止日期和优先级梳理待办"],
    meeting ? [`${meeting.candidate}的第 ${meeting.round} 轮面试怎么准备？`, "结合岗位与本轮面试安排"] : ["本周有哪些即将到期的事项？", "核对截止日期和需要跟进的工作"],
    context.jobs?.length ? ["本周哪些岗位的简历入库量下降？", "对比上周和本周的邮箱入库量"] : ["现有资料里有哪些试用期考核要求？", "查找当前账号可用的制度和背景资料"],
  ];
}

export function MobileAssistant({ context }: { context: AssistantContext | null }) {
  const [input, setInput, clearQuestion] = useMobileDraft("assistant");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [status, setStatus] = useState<"loading" | "ready" | "unconfigured" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!context) return;
    const controller = new AbortController();
    async function check() {
      try {
        const response = await tenantFetch("/api/forge-context-qa", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("qa status unavailable");
        const result = await response.json() as { configured: boolean };
        if (!controller.signal.aborted) setStatus(result.configured ? "ready" : "unconfigured");
      } catch {
        if (!controller.signal.aborted) setStatus("failed");
      }
    }
    void check();
    return () => controller.abort();
  }, [attempt, context]);

  useEffect(() => {
    if (chatOpen && turns.length) latest.current?.scrollIntoView?.({ block: "nearest" });
  }, [turns, chatOpen]);

  async function ask(text: string) {
    const question = text.trim();
    if (question.length < 2 || sendingRef.current || !context || status !== "ready") return;
    sendingRef.current = true;
    setSending(true);
    setChatOpen(true);
    const index = turns.length;
    const history = turns.flatMap(turn => turn.answer ? [{ question: turn.question, answer: turn.answer.answer }] : []);
    setTurns(current => [...current, { question }]);
    try {
      const response = await tenantFetch("/api/forge-context-qa", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, context: { surface: "mobile-assistant", ...context }, history }),
      });
      const payload = await response.json() as { answer?: Answer; skill?: ForgeSkillReceipt; error?: string };
      if (!response.ok || !payload.answer?.answer) throw new Error(payload.error || "暂时无法取得回答，请重试。");
      if (question === input.trim()) clearQuestion();
      setTurns(current => current.map((turn, i) => i === index ? { ...turn, answer: payload.answer, sources: payload.skill?.knowledge } : turn));
    } catch (error) {
      setTurns(current => current.map((turn, i) => i === index ? { ...turn, error: error instanceof Error && !(error instanceof TypeError) ? error.message : "连接中断，请重试。" } : turn));
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  }

  if (!context) return <p className="m-card m-me-note">当前账号没有 AI 问答权限。</p>;
  const available = status === "ready" && !sending;
  return <>
    {chatOpen ? <>
      <header className="m-me-head"><h2 className="m-section-title">FORGE 对话</h2><MobileButton size="sm" onClick={() => setChatOpen(false)}>返回提问卡</MobileButton></header>
      <div aria-label="问答记录" className="m-me-thread">
        {turns.map((turn, index) => <article key={index} ref={index === turns.length - 1 ? latest : undefined}>
          <p className="m-me-user">{turn.question}</p>
          <div className="m-card m-me-answer" aria-live="polite"><strong>FORGE</strong>
            {turn.answer ? <><p>{turn.answer.answer}</p>
              {turn.answer.directBasis.length > 0 && <details><summary>回答依据</summary><ul>{turn.answer.directBasis.map((text, i) => <li key={i}>{text}</li>)}</ul></details>}
              {turn.answer.unknowns.length > 0 && <details><summary>待核实的信息</summary><ul>{turn.answer.unknowns.map((text, i) => <li key={i}>{text}</li>)}</ul></details>}
              {turn.sources && <details><summary>本轮背景来源 · {turn.sources.background.length} 份</summary>
                {turn.sources.background.length ? <ul>{turn.sources.background.map(source => <li key={source.id}>{source.title}</li>)}</ul> : <p>本轮没有可调用的背景资料。</p>}</details>}
              {index === turns.length - 1 && turn.answer.followUps.map((prompt, i) => <MobileButton key={i} onClick={() => void ask(prompt)} disabled={!available} size="sm">{prompt}</MobileButton>)}
            </> : turn.error ? <><p role="alert">{turn.error}</p><MobileButton onClick={() => void ask(turn.question)} disabled={!available} size="sm">重新提问</MobileButton></> : <p role="status">正在结合业务记录和背景资料回答…</p>}
          </div>
        </article>)}
      </div>
    </> : <>
      <section className="m-me-assistant-hero"><span className="m-me-orb"><Sparkles size={24} /></span>
        <h2>想先了解哪条<br /><span>组织与招聘脉搏？</span></h2><p>结合当前业务记录与已授权背景库回答</p>
      </section>
      <div className="m-me-questions">{suggestions(context).map(([title, detail]) => <MobileRowButton key={title} className="m-card m-me-question" disabled={!available} onClick={() => void ask(title)}>
        <span><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight size={17} />
      </MobileRowButton>)}</div>
      {turns.length > 0 && <MobileButton onClick={() => setChatOpen(true)}>继续对话 · {turns.length} 轮</MobileButton>}
    </>}
    {status === "loading" && <p className="m-me-note" role="status">正在连接问答服务…</p>}
    {(status === "unconfigured" || status === "failed") && <div className="m-me-notice"><span role="status">{status === "unconfigured" ? "问答服务尚未配置，请联系管理员。" : "无法连接问答服务。"}</span>
      <MobileButton size="sm" onClick={() => { setStatus("loading"); setAttempt(value => value + 1); }}>重新检查</MobileButton></div>}
    <form className="m-me-composer" onSubmit={event => { event.preventDefault(); void ask(input); }}>
      <input aria-label="输入问题" placeholder="向 FORGE 提问…" value={input} disabled={!available} onChange={event => setInput(event.target.value)} />
      <MobileIconButton aria-label="发送问题" disabled={!available || input.trim().length < 2} type="submit"><ArrowUp size={18} /></MobileIconButton>
    </form>
  </>;
}
