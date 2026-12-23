"use client";

import { m } from "motion/react";
import { hasConciseAiCopy } from "./conciseCopy";
import { ReadableText } from "../components/ui/ReadableText";
import { ContextualQa } from "./ContextualQa";
import type { ForgeSkillReceipt } from "./forgeSkillTypes";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";

export type DecisionBasisNarrative = {
  conclusion?: string;
  confirmedFacts?: string[];
  professionalRules?: string[];
  assumptions?: string[];
  rejectedAlternatives?: Array<{ option: string; reason: string }>;
  unknowns?: string[];
  changeConditions?: string[];
  confidence?: "high" | "medium" | "low";
};

function referenceTitles(
  items: ForgeSkillReceipt["knowledge"]["background"],
) {
  return items.length
    ? items.map((item) => `${item.id} ${item.title}`).join(" · ")
    : "本轮未调用";
}

export function DecisionBasisReceipt({
  receipt,
  compact = false,
  basis,
  qaContext,
}: {
  receipt: ForgeSkillReceipt;
  compact?: boolean;
  basis?: DecisionBasisNarrative;
  qaContext?: unknown;
}) {
  const { reducedMotion } = useSiteMotion();
  const confidenceLabel =
    basis?.confidence === "high"
      ? "较高"
      : basis?.confidence === "medium"
        ? "中等"
        : basis?.confidence === "low"
          ? "较低"
          : "待判断";
  const trace = <div className="decision-basis-trace">
    <span>{receipt.trace.depth}</span>
    <span>{receipt.trace.workMode}</span>
    <span>{receipt.trace.decisionMode === "personal-overlay" ? "证据优先＋个人方法" : "证据优先"}</span>
    <span>路由 {receipt.routeProfile}</span>
    {basis?.confidence && <span>置信度 {confidenceLabel}</span>}
  </div>;

  return (
    <m.section
      className={`decision-basis-receipt${compact ? " is-compact" : ""}`}
      aria-label="本轮 FORGE 判断依据"
      data-concise={hasConciseAiCopy(receipt.surface)}
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.expressive}
    >
      <header>
        <div>
          {!hasConciseAiCopy(receipt.surface) && <span>DECISION BASIS / NOT HIDDEN CHAIN OF THOUGHT</span>}
          <b>本轮判断依据</b>
        </div>
        {!hasConciseAiCopy(receipt.surface) && <code>{receipt.hash.slice(0, 12)}</code>}
      </header>
      {hasConciseAiCopy(receipt.surface) ? <details className="decision-basis-technical">
        <summary>技术详情</summary>
        <code>{receipt.hash}</code>
        {trace}
        <span>判断域：{receipt.trace.domains.join(" · ")}</span>
      </details> : trace}
      {basis?.conclusion && (
        <div className="decision-basis-conclusion">
          <span>当前结论</span>
          <ReadableText text={basis.conclusion} />
        </div>
      )}
      {basis && (
        <div className="decision-basis-narrative">
          <article>
            <b>依据了什么事实</b>
            <BasisList items={basis.confirmedFacts} empty="本轮尚无足够事实，结论只能作为待验证判断。" />
          </article>
          <article>
            <b>采用了什么规则</b>
            <BasisList items={basis.professionalRules} empty="本轮未返回明确的专业规则。" />
          </article>
          <article>
            <b>哪些仍是假设</b>
            <BasisList items={basis.assumptions} empty="本轮未额外引入待验证假设。" />
          </article>
          <article>
            <b>什么会改变结论</b>
            <BasisList items={basis.changeConditions} empty="需要更多现实反馈后再判断。" />
          </article>
          {(basis.rejectedAlternatives?.length ?? 0) > 0 && (
            <article className="decision-basis-alternatives">
              <b>为什么暂不选其他路径</b>
              <ul>
                {basis.rejectedAlternatives?.map((item, index) => (
                  <li key={`${item.option}-${index}`}>
                    <strong>{item.option}</strong>
                    <ReadableText text={item.reason} />
                  </li>
                ))}
              </ul>
            </article>
          )}
          {(basis.unknowns?.length ?? 0) > 0 && (
            <article>
              <b>仍然未知</b>
              <BasisList items={basis.unknowns} />
            </article>
          )}
        </div>
      )}
      <ol>
        {!hasConciseAiCopy(receipt.surface) && <li>
          <b>当前输入</b>
          <p>本轮材料、用户回答和项目事实始终拥有最高优先级。</p>
        </li>}
        <li>
          <b>当前背景</b>
          <p>{referenceTitles(receipt.knowledge.background)}</p>
        </li>
        <li>
          <b>历史参照</b>
          <p>
            案例：{referenceTitles(receipt.knowledge.cases)}
            <br />
            方法：{referenceTitles(receipt.knowledge.methods)}
          </p>
        </li>
      </ol>
      {!hasConciseAiCopy(receipt.surface) && <footer>
        <span>判断域：{receipt.trace.domains.join(" · ")}</span>
        <p>
          历史知识只影响验证方式、方法和工具结构；不能覆盖本轮事实，也不能提高证据等级。
        </p>
      </footer>}
      <ContextualQa
        concise={hasConciseAiCopy(receipt.surface)}
        context={{
          decisionBasis: basis ?? null,
          currentResult: qaContext ?? null,
          sourceReceipt: receipt,
        }}
        route={receipt.routeProfile}
      />
    </m.section>
  );
}

function BasisList({
  items,
  empty = "暂时没有。",
}: {
  items?: string[];
  empty?: string;
}) {
  if (!items?.length) return <p>{empty}</p>;
  return (
    <ul>
      {items.map((item, index) => (
        <li key={`${item}-${index}`}><ReadableText text={item} /></li>
      ))}
    </ul>
  );
}
