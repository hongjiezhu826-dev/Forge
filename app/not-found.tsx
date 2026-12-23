import { FileQuestion } from "lucide-react";
import { ButtonLink } from "./components/ui/Button";

export default function NotFound() {
  return <main className="route-message">
    <FileQuestion size={28} aria-hidden="true" />
    <h1>找不到这个页面</h1>
    <p>链接可能已失效，或页面已移除。</p>
    <ButtonLink href="/today" variant="primary">返回工作台</ButtonLink>
  </main>;
}
