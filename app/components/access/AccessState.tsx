import { ButtonLink } from "../ui/Button";
import { AccessStateVisual } from "./AccessStateVisual";
import type { ReactNode } from "react";

export function PermissionState({
  title,
  reason,
  requestHref,
}: {
  title: string;
  reason: string;
  requestHref?: string;
}) {
  return (
    <main aria-label={`${title}权限不足`} className="access-state access-state-permission">
      <div className="access-state-card">
        <AccessStateVisual variant="permission" />
        <span>访问受限</span>
        <h1>权限不足</h1>
        <h2>{title}</h2>
        <p>{reason}</p>
        <div className="access-state-actions">
          <ButtonLink href="/today" variant="primary">返回我的工作台</ButtonLink>
          {requestHref && <ButtonLink className="access-state-request-link" href={requestHref}>申请访问权限</ButtonLink>}
        </div>
      </div>
    </main>
  );
}

export function ReadOnlyState({
  reason,
  children,
}: {
  reason: string;
  children: ReactNode;
}) {
  return (
    <div className="access-read-only">
      <aside aria-label="只读访问范围" className="access-read-only-banner" role="status">
        <strong><i className="access-readonly-dot" aria-hidden="true" />只读模式</strong>
        <span>{reason}</span>
      </aside>
      {children}
    </div>
  );
}

export function TemporarilyClosedState({
  title,
  detail,
  alternativeHref,
}: {
  title: string;
  detail: string;
  alternativeHref?: string;
}) {
  return (
    <main aria-label={`${title}暂时关闭`} className="access-state access-state-closed">
      <div className="access-state-card">
        <AccessStateVisual variant="closed" />
        <span>模块暂未开放</span>
        <h1>暂时关闭</h1>
        <h2>{title}</h2>
        <p>{detail}</p>
        <div className="access-state-actions">
          <ButtonLink href="/today" variant="primary">返回我的工作台</ButtonLink>
          {alternativeHref && <ButtonLink href={alternativeHref}>返回可用模块</ButtonLink>}
        </div>
      </div>
    </main>
  );
}

export function DesktopOnlyState() {
  return (
    <main aria-label="仅支持桌面端" className="access-state desktop-only-state">
      <div className="access-state-card desktop-only-state-card">
        <span>仅限桌面端</span>
        <h1>请使用桌面浏览器</h1>
        <h2>FORGE HR OS 是桌面端业务工作台</h2>
        <p>请在宽度至少 1024px 的桌面浏览器中打开。</p>
      </div>
    </main>
  );
}
