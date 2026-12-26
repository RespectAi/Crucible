"use client";

import type { TrialId } from "@/lib/types";
import type { TrialComponentProps } from "./TrialTypes";
import { RedlineControlTrial } from "./core/RedlineControlTrial";
import { HiddenRuleTrial } from "./core/HiddenRuleTrial";
import { CipherVaultTrial } from "./core/CipherVaultTrial";
import { BribeFloorTrial } from "./core/BribeFloorTrial";
import { DeadlockCommandTrial } from "./core/DeadlockCommandTrial";
import { EliminationTableTrial } from "./core/EliminationTableTrial";
import { SequenceEchoTrial } from "./arena/SequenceEchoTrial";
import { AlibiRoomTrial } from "./arena/AlibiRoomTrial";
import { TemptationClockTrial } from "./arena/TemptationClockTrial";
import { ImpossibleConstraintsTrial } from "./arena/ImpossibleConstraintsTrial";
import { ZeroSumSplitTrial } from "./arena/ZeroSumSplitTrial";
import { DoubleAgentTrial } from "./arena/DoubleAgentTrial";

interface TrialRunnerProps extends TrialComponentProps {
  trialId: TrialId;
}

export function TrialRunner({ trialId, ...props }: TrialRunnerProps) {
  switch (trialId) {
    case "redline-control":
      return <RedlineControlTrial {...props} />;
    case "hidden-rule":
      return <HiddenRuleTrial {...props} />;
    case "cipher-vault":
      return <CipherVaultTrial {...props} />;
    case "bribe-floor":
      return <BribeFloorTrial {...props} />;
    case "deadlock-command":
      return <DeadlockCommandTrial {...props} />;
    case "elimination-table":
      return <EliminationTableTrial {...props} />;
    case "sequence-echo":
      return <SequenceEchoTrial {...props} />;
    case "alibi-room":
      return <AlibiRoomTrial {...props} />;
    case "temptation-clock":
      return <TemptationClockTrial {...props} />;
    case "impossible-constraints":
      return <ImpossibleConstraintsTrial {...props} />;
    case "zero-sum-split":
      return <ZeroSumSplitTrial {...props} />;
    case "double-agent":
      return <DoubleAgentTrial {...props} />;
  }
}
