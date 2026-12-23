"use client";

import { Button } from "../components/ui/Button";
import { PageShell } from "../components/ui/PageShell";

export default function KnowledgeError({reset}: {reset: () => void}) {
  return <PageShell title="知识中心"><div role="alert">
    <p>资料读取失败，请重新加载。</p>
    <Button onClick={reset}>重新加载</Button>
  </div></PageShell>;
}
