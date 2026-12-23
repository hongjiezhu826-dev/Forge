"use client";

// Tone UI v12, ui/toaster.tsx. The application supplies the timer and live region.
import { AlertTriangle, Check, Info, X, XCircle } from "lucide-react";
import { toneCn } from "../cn";
import { TONE_ICON_STROKE } from "../icons";
import { ToneGlassSurfaceProvider } from "../runtime";
import { ToneButton } from "./button";

const toneMeta = {
  info: { Icon: Info, colorClass: "text-[var(--tone-ink-secondary)]" },
  success: { Icon: Check, colorClass: "text-[var(--tone-ink-secondary)]" },
  warning: { Icon: AlertTriangle, colorClass: "text-[var(--tone-warning)]" },
  destructive: { Icon: XCircle, colorClass: "text-[var(--tone-danger)]" },
};

export function ToneToastCard({ title, tone, concealed, closing, closeLabel, onDismiss }: {
  title: string;
  tone: keyof typeof toneMeta;
  concealed: boolean;
  closing: boolean;
  closeLabel: string;
  onDismiss: () => void;
}) {
  const { Icon, colorClass } = toneMeta[tone];
  return (
    <div
      data-tone-glass-host=""
      data-tone-glass-surface="true"
      className="tone-glass-floating relative overflow-visible rounded-[var(--tone-radius-lg)] border px-3.5 py-2.5 text-[var(--tone-ink)]"
    >
      <ToneGlassSurfaceProvider tier="floating">
        <div className={toneCn(
          "relative z-10 flex items-center justify-between gap-2.5 transition-opacity duration-[var(--tone-dur-micro)]",
          concealed && "pointer-events-none opacity-0"
        )}>
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className={toneCn("flex shrink-0 items-center justify-center", colorClass)}>
              <Icon size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
            </span>
            <p className="m-0 min-w-0 text-[length:var(--tone-text-caption)] leading-snug font-medium [overflow-wrap:anywhere]">
              {title}
            </p>
          </div>
          <ToneButton
            aria-label={closeLabel}
            className="ui-toast__close tone-overlay-close tone-touch-target shrink-0"
            disabled={closing}
            tabIndex={closing ? -1 : undefined}
            variant="ghost"
            size="icon-sm"
            onClick={onDismiss}
          >
            <X aria-hidden="true" size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
          </ToneButton>
        </div>
      </ToneGlassSurfaceProvider>
    </div>
  );
}
