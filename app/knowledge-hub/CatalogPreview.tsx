"use client";

import { useId, useState } from "react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { ReadableText } from "../components/ui/ReadableText";
import { Button } from "../components/ui/Button";
import { Drawer, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { useSiteMotion } from "../components/ui/Motion";

type CatalogPreviewProps = {
  title: string;
  summary: string;
  metadata: string;
  reuse: string;
  boundary: string;
  source: string;
  tags: string[];
  href: string;
};

export function CatalogPreview({ title, summary, metadata, reuse, boundary, source, tags, href }: CatalogPreviewProps) {
  const [open, setOpen] = useState(false);
  const { reducedMotion } = useSiteMotion();
  const heading = useId();
  const close = () => setOpen(false);
  return <>
    <Button size="small" variant="quiet" aria-haspopup="dialog" aria-expanded={open} onClick={(event) => { event.currentTarget.focus(); setOpen(true); }}>查看资料详情</Button>
    <Drawer size="wide" open={open} onClose={close} labelledBy={heading} className="knowledge-preview">
      <OverlayHeader title={title} description={metadata} headingId={heading} deepLinkHref={href} deepLinkLabel="打开原资料" onClose={close} />
      <OverlayBody>
        <div className="knowledge-preview-paper editorial-prose">
          <ReadableText text={summary} />
          <dl>
            <div><dt>用途</dt><dd><ReadableText text={reuse} /></dd></div>
            <div><dt>适用范围</dt><dd><ReadableText text={boundary} /></dd></div>
            {source && <div><dt>来源</dt><dd>{source}</dd></div>}
            {tags.length > 0 && <div><dt>标签</dt><dd><ul className="knowledge-preview-tags">{tags.map((tag, index) => (
              <m.li
                key={index}
                initial={reducedMotion ? false : { opacity: 0, scale: 0.9, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={reducedMotion ? { duration: 0 } : { ...FORGE_SPRINGS.vivid, delay: Math.min(index * 0.035, 0.28) }}
              >
                {tag}
              </m.li>
            ))}</ul></dd></div>}
          </dl>
        </div>
      </OverlayBody>
    </Drawer>
  </>;
}
