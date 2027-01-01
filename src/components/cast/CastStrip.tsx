"use client";

import type { CastMember } from "@/lib/types";
import { CastPortrait } from "./CastPortrait";

export type CastTone = "convinced" | "skeptical" | "defensive" | "calculating";

export interface CastStripProps {
  cast: CastMember[];
  tones?: Record<string, CastTone>;
  activeSpeakerId?: string | null;
  showStance?: boolean;
}

const TONE_TEXT_STYLES: Record<CastTone, string> = {
  convinced: "text-verified",
  skeptical: "text-brass",
  defensive: "text-redzone-ink",
  calculating: "text-ink-muted",
};

function getStanceTextClass(stance?: string): string {
  switch (stance) {
    case "Warming":
      return "text-verified";
    case "Locked in":
      return "text-brass";
    case "Guarded":
      return "text-redzone-ink";
    default:
      return "text-ink-muted";
  }
}

export function CastStrip({
  cast,
  tones,
  activeSpeakerId = null,
  showStance = true,
}: CastStripProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {cast.map((member) => {
        const liveTone = tones?.[member.id];
        const isActive = activeSpeakerId === member.id;
        const stanceText = member.stanceLabel ?? "Watchful";

        return (
          <div
            key={member.id}
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors duration-150 ${
              isActive
                ? "border-brass/70 bg-panel-hover"
                : "border-hairline bg-panel"
            }`}
          >
            <CastPortrait
              castId={member.id}
              name={member.name}
              initials={member.initials}
              size="sm"
              activeSpeaker={isActive}
              stance={stanceText}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-xs font-semibold leading-snug text-ink">
                {member.name}
              </div>
              <div className="text-[11px] leading-snug text-ink-muted">
                {member.roleTitle}
              </div>
              {liveTone ? (
                <div
                  className={`text-[11px] font-semibold capitalize leading-snug ${TONE_TEXT_STYLES[liveTone]}`}
                >
                  {liveTone}
                </div>
              ) : showStance ? (
                <div
                  className={`text-[11px] font-medium leading-snug ${getStanceTextClass(stanceText)}`}
                >
                  {stanceText}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
