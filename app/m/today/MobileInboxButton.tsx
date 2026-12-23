"use client";

import { useContext } from "react";
import { MessageSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { MobileUnreadContext } from "../../navigation/GlobalMessageBadge";
import { MobileIconButton } from "../../components/ui/mobile/MobilePrimitives";

export function MobileInboxButton() {
  const router = useRouter();
  const { count, error } = useContext(MobileUnreadContext);
  return <MobileIconButton aria-label={error ? "站内私信，未读统计暂时不可用" : "站内私信"} badgeCount={count}
    onClick={() => router.push("/m/inbox?section=messages")}><MessageSquare size={19}/></MobileIconButton>;
}
