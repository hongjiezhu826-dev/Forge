"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { useState } from "react";

import { LogOut } from "lucide-react";
import { Button } from "../components/ui/Button";

export function LogoutButton() {
  const [loading, setLoading] = useState(false);

  return (
    <Button
      actionId="logout"
      icon={<LogOut size={16} />}
      loading={loading}
      onClick={async () => {
        setLoading(true);
        try {
          await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
          });
        } finally {
          window.location.replace("/login");
        }
      }}
      type="button"
      variant="quiet"
    >
      {loading ? "正在退出…" : "退出登录"}
    </Button>
  );
}
