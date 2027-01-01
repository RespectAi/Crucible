"use client";

import { useState } from "react";

export interface CastPortraitProps {
  castId: string;
  name: string;
  initials?: string;
  size?: "xs" | "sm" | "md" | "lg";
  activeSpeaker?: boolean;
  stance?: string;
  className?: string;
}

const KNOWN_CAST_IDS = new Set(["kira", "devon", "amara", "toby"]);

const SIZE_CLASSES: Record<NonNullable<CastPortraitProps["size"]>, string> = {
  xs: "h-7 w-7 text-[11px]",
  sm: "h-10 w-10 text-xs",
  md: "h-14 w-14 text-sm",
  lg: "h-20 w-20 text-lg",
};

function getStanceBorderClass(stance?: string): string {
  switch (stance) {
    case "Warming":
      return "border-verified/60";
    case "Locked in":
      return "border-brass/75";
    case "Guarded":
      return "border-redzone/60";
    case "Watchful":
      return "border-hairline-strong";
    default:
      return "border-hairline-strong";
  }
}

function resolveInitials(name: string, provided?: string): string {
  const trimmed = provided?.trim();
  if (trimmed) return trimmed.slice(0, 2).toUpperCase();
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function CastPortrait({
  castId,
  name,
  initials,
  size = "sm",
  activeSpeaker = false,
  stance,
  className = "",
}: CastPortraitProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const normalizedId = castId.trim().toLowerCase();
  const imageSrc = KNOWN_CAST_IDS.has(normalizedId) ? `/cast/${normalizedId}.jpg` : null;
  const showImage = imageSrc !== null && failedSrc !== imageSrc;
  const fallbackText = resolveInitials(name, initials);

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-lg border bg-brass-dim ${SIZE_CLASSES[size]} ${getStanceBorderClass(stance)} ${
        activeSpeaker ? "ring-2 ring-brass ring-offset-2 ring-offset-studio" : ""
      } ${className}`}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt={name}
          className="h-full w-full object-cover object-top"
          onError={() => setFailedSrc(imageSrc)}
        />
      ) : (
        <div
          aria-label={name}
          className="flex h-full w-full items-center justify-center font-display font-bold tracking-wide text-brass"
        >
          {fallbackText}
        </div>
      )}
    </div>
  );
}
