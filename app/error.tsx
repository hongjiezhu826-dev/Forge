"use client";

import { AlertCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { isStaleAssetError, triggerStaleAssetReload } from "./client/staleAssetRecovery";
import { Button, ButtonLink } from "./components/ui/Button";
import { RELEASE_ID } from "./release/releaseIdentity";

type RouteErrorProps = {
  error?: Error & { digest?: string };
  reset: () => void;
};

export default function RouteError({ error, reset }: RouteErrorProps) {
  const initialStale = isStaleAssetError(error);
  const [versionMismatch, setVersionMismatch] = useState(initialStale);
  const [reloading, setReloading] = useState(false);
  const [softResetAttempted, setSoftResetAttempted] = useState(false);

  useEffect(() => {
    let active = true;

    if (initialStale) {
      void Promise.resolve().then(() => {
        if (active && triggerStaleAssetReload()) {
          setReloading(true);
        }
      });
      return () => {
        active = false;
      };
    }

    // 即便生产环境隐藏了动态分片报错细节，也主动核对服务端版本以识别发版错配
    void fetch("/api/release", {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" },
    })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as { release?: unknown };
        if (active && typeof payload.release === "string" && payload.release !== RELEASE_ID) {
          setVersionMismatch(true);
          if (triggerStaleAssetReload()) {
            setReloading(true);
          }
        }
      })
      .catch(() => {
        // 离线或接口暂不可用时保留手动重试入口
      });

    return () => {
      active = false;
    };
  }, [initialStale]);

  const needsHardReload = versionMismatch || softResetAttempted;

  const handleReload = () => {
    if (needsHardReload) {
      setReloading(true);
      window.location.reload();
      return;
    }
    setSoftResetAttempted(true);
    reset();
  };

  return <main className="route-message">
    <AlertCircle size={28} aria-hidden="true" />
    <h1>{reloading ? "正在同步最新版本" : "页面未能加载"}</h1>
    <p role="alert">
      {reloading
        ? "系统刚刚更新，正在为你重新拉取最新页面…"
        : versionMismatch
          ? "系统刚刚更新，请点击「重新加载」刷新到最新版本。"
          : "请重新加载页面，或返回工作台。"}
    </p>
    <div>
      <ButtonLink
        href="/today"
        variant="secondary"
        onClick={(event) => {
          if (needsHardReload) {
            event.preventDefault();
            window.location.assign("/today");
          }
        }}
      >
        返回工作台
      </ButtonLink>
      <Button variant="primary" loading={reloading} onClick={handleReload}>重新加载</Button>
    </div>
  </main>;
}
