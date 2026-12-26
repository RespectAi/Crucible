import { createRng } from "./rng";
import type { CastMember, TrialResult } from "./types";

const AGENDA_POOL = [
  "Eliminate the strongest strategic threat before the final vote.",
  "Protect a tight two-person alliance and quietly steer votes away from yourself.",
  "Test who breaks promises under money temptation and expose them at the table.",
  "Keep the group cooperative early, then seize decisive control in late rounds.",
  "Play calm and agreeable while collecting leverage on anyone who panics.",
];

export function createSeasonCast(seed: string): CastMember[] {
  const rng = createRng(`${seed}-cast`);
  const agendas = rng.shuffle(AGENDA_POOL);
  const specialties = rng.shuffle(["systems", "logistics", "morale", "strategy"] as const);
  const initialTargetIdx = rng.int(0, 3);

  const baseCast: Array<Omit<CastMember, "specialty" | "hiddenAgenda" | "targetingPlayer" | "memoryNotes">> = [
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
      roleTitle: "Systems architect",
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
  }));
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function applyCastUpdates(cast: CastMember[], result: TrialResult): CastMember[] {
  const updated = cast.map((member) => {
    const trustDelta = result.castTrustDeltas?.[member.id] ?? 0;
    const threatDelta = result.castThreatDeltas?.[member.id] ?? 0;
    const relevantNotes = result.memoryEvents
      .filter((event) => !event.affectedCastIds || event.affectedCastIds.includes(member.id))
      .map((event) => event.summary);

    return {
      ...member,
      trust: clamp(member.trust + trustDelta),
      threat: clamp(member.threat + threatDelta),
      memoryNotes: [...member.memoryNotes, ...relevantNotes].slice(-6),
    };
  });

  // Dynamically reassign secret saboteur based on lowest (trust - threat * 0.65) so cast reaction feels earned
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
