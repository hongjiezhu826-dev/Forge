import { ArrowRight, BookOpen, ChevronRight } from "lucide-react";
import { ToneCard } from "../../vendor/tone/ui/card";
import type { KnowledgeItem } from "../../db/knowledgeLibrary";
import { ButtonLink } from "../components/ui/Button";
import MotionLink from "../components/ui/MotionLink";

function relatedItems(items: readonly KnowledgeItem[], tasks: string[], projects: string[]) {
  const taskText = tasks.join("\n").toLowerCase();
  const projectText = projects.join("\n").toLowerCase();
  return items.flatMap(item => {
    const match = item.tags.filter(tag => tag && (taskText.includes(tag.toLowerCase()) || projectText.includes(tag.toLowerCase())))
      .sort((a, b) => b.length - a.length)[0];
    if (!match) return [];
    const source = taskText.includes(match.toLowerCase()) ? "待办" : "项目";
    return [{ item, source, match }];
  }).sort((a, b) => b.match.length - a.match.length).slice(0, 3);
}

export function TodayKnowledge({ items, canUpload, tasks, projects }: {
  items: readonly KnowledgeItem[];
  canUpload: boolean;
  tasks: string[];
  projects: string[];
}) {
  const links = relatedItems(items, tasks, projects);
  return <ToneCard className="today-knowledge" role="region" aria-labelledby="today-knowledge-title">
    <header className="today-knowledge-header">
      <div>
        <h2 id="today-knowledge-title">与我当前工作有关的资料</h2>
        <p>{items.length ? `统一资料库 · ${items.length} 份已启用` : "统一资料库 · 暂无已启用资料"}</p>
      </div>
      <div className="today-knowledge-actions">
        {canUpload && !items.some(item => item.visibility === "personal") &&
          <ButtonLink href="/my-knowledge" icon={<BookOpen size={15} />} size="small" variant="secondary">上传个人资料</ButtonLink>}
        <ButtonLink href="/knowledge-hub" size="small" variant="quiet" aria-label="进入统一资料库">
          进入 <ArrowRight size={14} aria-hidden="true" />
        </ButtonLink>
      </div>
    </header>
    {links.length > 0 && <div className="today-materials">
      {links.map(({ item, source, match }) => {
        const url = item.visibility === "personal" ? "/my-knowledge" : "/knowledge";
        return <MotionLink key={item.id} className="today-material tone-focus" scroll={false} href={url + "?focus=" + encodeURIComponent(item.id)}>
          <span><strong>{item.title}</strong><small>{source}含“{match}”</small></span>
          <ChevronRight size={15} aria-hidden="true" />
        </MotionLink>;
      })}
    </div>}
  </ToneCard>;
}
