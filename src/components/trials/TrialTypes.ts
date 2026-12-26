import type { CastMember, TrialResult } from "@/lib/types";

export interface TrialComponentProps {
  seed: string;
  mode: "gauntlet" | "arena";
  contestantHandle: string;
  cast: CastMember[];
  onComplete: (result: TrialResult) => void;
}
