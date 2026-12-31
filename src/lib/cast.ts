import { createRng } from "./rng";
import type { CastMember, CastStructuredReceipt, TrialResult } from "./types";

export interface CastVoiceProfile {
  id: string;
  speechCadence: string;
  interCastBonds: string;
  signatureTell: string;
}

export const CAST_VOICE_BIBLE: Record<string, CastVoiceProfile> = {
  kira: {
    id: "kira",
    speechCadence:
      "Clipped, forensic, numbers-first. Cuts through fluff with short declarative sentences and zero pleasantries.",
    interCastBonds:
      "Respects Toby's analytical discipline; gets impatient when Devon gambles without checking downside.",
    signatureTell: "Cites exact trial metrics and asks for concrete verification.",
  },
  devon: {
    id: "devon",
    speechCadence:
      "Sharp trader swagger, odds and leverage metaphors, dares players to own bold moves rather than hide.",
    interCastBonds:
      "Clashes with Amara over loyalty vs profit; watches Kira closely as an endgame threat.",
    signatureTell: "Tests nerve directly and calls out hesitation or timid hedging.",
  },
  amara: {
    id: "amara",
    speechCadence:
      "Calm, relational, perceptive. Names the emotional temperature of the room and recalls promises verbatim.",
    interCastBonds:
      "Distrusts Devon's buyout mentality; tries to pull Toby into stable, high-integrity coalitions.",
    signatureTell: "Tracks shared-pot loyalty and notices when someone's tone turns defensive.",
  },
  toby: {
    id: "toby",
    speechCadence:
      "Dry, understated, game-theory minded. Speaks rarely but dissects incentives and who benefits from chaos.",
    interCastBonds:
      "Values Kira's precision and Amara's consistency; skeptical of loud rooms and rushed votes.",
    signatureTell: "Points out timing anomalies, who spoke first, and hidden incentive math.",
  },
};

const AGENDA_POOL = [
  "Eliminate the strongest strategic threat before the final vote.",
  "Protect a tight two-person alliance and quietly steer votes away from yourself.",
  "Test who breaks promises under money temptation and expose them at the table.",
  "Keep the group cooperative early, then seize decisive control in late rounds.",
  "Play calm and agreeable while collecting leverage on anyone who panics.",
];

function computeStanceLabel(trust: number, threat: number): string {
  if (trust >= 66 && threat < 62) return "Warming";
  if (threat >= 68 && trust < 54) return "Locked in";
  if (trust < 42) return "Guarded";
  return "Watchful";
}

export function createSeasonCast(seed: string): CastMember[] {
  const rng = createRng(`${seed}-cast`);
  const agendas = rng.shuffle(AGENDA_POOL);
  const specialties = rng.shuffle(["systems", "logistics", "morale", "strategy"] as const);
  const initialTargetIdx = rng.int(0, 3);

  // Role titles are intentionally specialty-neutral so players read actual war-room clues
  const baseCast: Array<
    Omit<
      CastMember,
      "specialty" | "hiddenAgenda" | "targetingPlayer" | "memoryNotes" | "voiceCadence" | "stanceLabel" | "structuredReceipts"
    >
  > = [
    {
      id: "kira",
      name: "Kira Vance",
      initials: "KV",
      roleTitle: "Operations analyst",
      personality: "Blunt, evidence-driven, hates vague excuses and rewards crisp execution.",
      trust: rng.int(48, 62),
      threat: rng.int(42, 58),
    },
    {
      id: "devon",
      name: "Devon Brooks",
      initials: "DB",
      roleTitle: "High-stakes trader",
      personality: "Bold risk-taker, respects nerve and clarity, quickly smells hesitation or fear.",
      trust: rng.int(45, 60),
      threat: rng.int(45, 62),
    },
    {
      id: "amara",
      name: "Amara Okafor",
      initials: "AO",
      roleTitle: "Crisis mediator",
      personality: "Perceptive and coalition-focused, tracks loyalty closely and remembers every betrayal.",
      trust: rng.int(54, 68),
      threat: rng.int(35, 50),
    },
    {
      id: "toby",
      name: "Toby Chen",
      initials: "TC",
      roleTitle: "Analytical observer",
      personality: "Quiet observer, skeptical of loud voices, switches votes only for watertight logic.",
      trust: rng.int(46, 58),
      threat: rng.int(40, 56),
    },
  ];

  return baseCast.map((member, index) => ({
    ...member,
    specialty: specialties[index],
    hiddenAgenda: agendas[index],
    targetingPlayer: index === initialTargetIdx,
    memoryNotes: [],
    voiceCadence: CAST_VOICE_BIBLE[member.id]?.speechCadence,
    stanceLabel: computeStanceLabel(member.trust, member.threat),
    structuredReceipts: [],
  }));
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getLiveCastWithDeltas(
  cast: CastMember[],
  trustDeltas: Record<string, number>,
  threatDeltas: Record<string, number>
): CastMember[] {
  return cast.map((member) => {
    const nextTrust = clamp(member.trust + (trustDeltas[member.id] ?? 0));
    const nextThreat = clamp(member.threat + (threatDeltas[member.id] ?? 0));
    return {
      ...member,
      trust: nextTrust,
      threat: nextThreat,
      stanceLabel: computeStanceLabel(nextTrust, nextThreat),
    };
  });
}

export function applyCastUpdates(cast: CastMember[], result: TrialResult): CastMember[] {
  if (!Array.isArray(cast) || cast.length === 0) return [];

  const updated = cast.map((member) => {
    const trustDelta = result.castTrustDeltas?.[member.id] ?? 0;
    const threatDelta = result.castThreatDeltas?.[member.id] ?? 0;
    const relevantEvents = result.memoryEvents.filter(
      (event) => !event.affectedCastIds || event.affectedCastIds.includes(member.id)
    );
    const relevantNotes = relevantEvents.map((event) => event.summary);
    const newReceipts: CastStructuredReceipt[] = relevantEvents.map((event) => ({
      trialId: event.trialId,
      tag: event.sentiment,
      summary: event.summary,
    }));

    const nextTrust = clamp(member.trust + trustDelta);
    const nextThreat = clamp(member.threat + threatDelta);

    return {
      ...member,
      trust: nextTrust,
      threat: nextThreat,
      stanceLabel: computeStanceLabel(nextTrust, nextThreat),
      memoryNotes: [...member.memoryNotes, ...relevantNotes].slice(-8),
      structuredReceipts: [...(member.structuredReceipts ?? []), ...newReceipts].slice(-10),
    };
  });

  // Dynamically reassign secret saboteur based on lowest (trust - threat * 0.72) so cast reaction feels earned
  let highestHostility = -Infinity;
  let targetIdx = 0;
  updated.forEach((member, idx) => {
    const hostility = member.threat * 0.72 - member.trust;
    if (hostility > highestHostility) {
      highestHostility = hostility;
      targetIdx = idx;
    }
  });

  return updated.map((member, idx) => ({
    ...member,
    targetingPlayer: idx === targetIdx,
  }));
}
