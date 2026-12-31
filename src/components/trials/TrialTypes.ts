import type { CastMember, TrialResult, WeaknessFlagId } from "@/lib/types";

export interface TrialComponentProps {
  seed: string;
  mode: "gauntlet" | "arena";
  contestantHandle: string;
  cast: CastMember[];
  stepLabel?: string;
  focusWeakness?: WeaknessFlagId | null;
  onComplete: (result: TrialResult) => void;
}
