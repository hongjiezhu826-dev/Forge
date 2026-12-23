"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { m } from "motion/react";
import type { RecruitmentAIAnalysis } from "./recruitmentTypes";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";

const facts = [["name", "姓名"], ["currentTitle", "当前职位"], ["email", "邮箱"], ["phone", "电话"], ["location", "所在地"],
  ["education", "学历"], ["school", "毕业院校"], ["major", "专业"], ["experienceYears", "工作年限"]] as const;

export function ResumeExtractionReport({ item }: { item: RecruitmentAIAnalysis }) {
  const { reducedMotion } = useSiteMotion();
  const fields = facts.flatMap(([key, label]) => {
    const value = item.basicInfo?.[key];
    return typeof value === "string" && value.trim() || typeof value === "number" ? [[label, key === "experienceYears" ? value + " 年" : String(value)]] : [];
  });
  return <section className="ros-onepage ros-extraction-report">
    {!reducedMotion && <span aria-hidden="true" className="ros-extraction-beam" />}
    <h3>{item.sourceResume?.fileName || "简历事实提取"}</h3>
    {item.summary && <ReadableText text={item.summary} />}
    {fields.length > 0 && <dl className="ros-library-facts">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {Boolean(item.skills?.length) && (
      <div className="ros-extraction-skills">
        <span className="ros-extraction-skills__label">专业技能 · </span>
        <span className="ros-extraction-skills__tags">
          {item.skills!.map((skill, index) => (
            <m.span
              key={`${skill}-${index}`}
              className="ros-extraction-skill-tag"
              initial={reducedMotion ? false : { opacity: 0, scale: 0.84, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ ...FORGE_SPRINGS.vivid, delay: Math.min(index, 12) * 0.032 }}
            >
              {skill}
              {index < item.skills!.length - 1 ? <span className="sr-only">、</span> : null}
            </m.span>
          ))}
        </span>
      </div>
    )}
    {Boolean(item.careerTimeline?.length) && <section><h4>工作经历</h4><ol>{item.careerTimeline!.map((job, index) => <li key={index}>
      <b>{[job.period || [job.startDate, job.endDate].filter(Boolean).join(" 至 "), job.organization, job.role].filter(Boolean).join(" · ")}</b>
      {job.scope && <ReadableText text={job.scope} />}{job.evidence && <ReadableText text={job.evidence} />}</li>)}</ol></section>}
    {Boolean(item.resumeEvidence?.length) && <section><h4>简历原文依据</h4><ul>{item.resumeEvidence!.map((value, i) => <li key={i}>{value}</li>)}</ul></section>}
    {Boolean(item.missingEvidence?.length) && <section><h4>待补材料</h4><ul>{item.missingEvidence!.map((value, i) => <li key={i}>{value}</li>)}</ul></section>}
  </section>;
}
