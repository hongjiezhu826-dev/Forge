import type { ReactNode } from "react";
import { requireSingleUser } from "../auth/singleUserAuth";
import { LiquidGlassDock } from "../components/ui/mobile/LiquidGlassDock";
import { MobileLivePillProvider } from "../components/ui/mobile/MobileLivePill";
import { MobileDraftProvider } from "./MobileDrafts";
import { MobileViewport } from "./MobileViewport";
import "./mobile-os.css";

export const dynamic = "force-dynamic";

export default async function MobileLayout({ children }: { children: ReactNode }) {
  const session = await requireSingleUser("/m/today");
  const accountKey = JSON.stringify([session.accountGroup?.accountGroupId, session.username]);
  return <div className="m-os-root" data-mobile-os="true">
    <MobileViewport />
    <MobileLivePillProvider>
      <MobileDraftProvider initialAccount={accountKey}>
        <main className="m-os-main">{children}</main>
      </MobileDraftProvider>
      <LiquidGlassDock />
    </MobileLivePillProvider>
  </div>;
}
