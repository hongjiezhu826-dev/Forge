"use client";

export type JudgmentCoverage = {
  label: string;
  detail: string;
  state: "covered" | "partial" | "open";
};

export type JudgmentSnapshot = {
  judgment?: string;
  fact?: string;
  challenge?: string;
  gap?: string;
  change?: string;
  nextQuestion?: string;
  questionReason?: string;
};

export function JudgmentConsole({
  label = "FORGE JUDGMENT SUMMARY",
  snapshot,
  confidence,
  coverage = [],
}: {
  label?: string;
  snapshot: JudgmentSnapshot;
  confidence?: number;
  coverage?: JudgmentCoverage[];
}) {
  const safeConfidence =
    typeof confidence === "number"
      ? Math.max(0, Math.min(100, Math.round(confidence)))
      : null;

  return (
    <section className="judgment-console">
      <header>
        <div>
          <i />
          <span>{label}</span>
        </div>
        {safeConfidence !== null && (
          <b>当前置信度 {safeConfidence}%</b>
        )}
      </header>

      <div className="judgment-current">
        <span>当前判断</span>
        <h3>{snapshot.judgment || "等待形成第一轮候选判断"}</h3>
      </div>

      <div className="judgment-signal-grid">
        <article>
          <span>已确认 / 已提供</span>
          <p>{snapshot.fact || "还没有足够信息可以确认为事实。"}</p>
        </article>
        <article className="is-challenge">
          <span>R · 验证主要原因</span>
          <p>{snapshot.challenge || "正在寻找当前判断中最薄弱的解释。"}</p>
        </article>
        <article>
          <span>关键缺口</span>
          <p>{snapshot.gap || "等待识别会改变判断的信息缺口。"}</p>
        </article>
      </div>

      {snapshot.change && (
        <div className="judgment-change">
          <span>这一轮改变了什么</span>
          <p>{snapshot.change}</p>
        </div>
      )}

      {snapshot.nextQuestion && (
        <div className="judgment-next">
          <span>下一问</span>
          <b>{snapshot.nextQuestion}</b>
          <p>
            {snapshot.questionReason ||
              "这个问题用于判断下一步应该继续补证，还是可以开始收敛行动。"}
          </p>
        </div>
      )}

      {coverage.length > 0 && (
        <div className="judgment-coverage">
          <span>FORGE 判断维度</span>
          <div>
            {coverage.map((item) => (
              <article data-state={item.state} key={item.label}>
                <i />
                <b>{item.label}</b>
                <small>{item.detail}</small>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
