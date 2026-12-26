import { createRng } from "../rng";
import type { CastMember } from "../types";

// ==========================================
// 1. REDLINE CONTROL (Pressure & Composure)
// ==========================================
export type RedlineAction = "purge" | "reroute" | "stabilize" | "ignore";

export interface RedlineFaultType {
  code: string;
  label: string;
  requiredAction: RedlineAction;
}

export interface RedlineFaultEvent {
  id: string;
  spawnAtSec: number;
  stationIndex: number; // 0-5
  stationName: string;
  faultCode: string;
  faultLabel: string;
  priority: "critical" | "standard" | "noise";
  requiredAction: RedlineAction;
  ttlSec: number;
}

export interface RedlineConfig {
  durationSec: number;
  redZoneStartSec: number;
  stations: string[];
  protocolKey: RedlineFaultType[];
  schedule: RedlineFaultEvent[];
}

export function generateRedlineConfig(seed: string): RedlineConfig {
  const rng = createRng(`${seed}-redline`);
  const stations = [
    "Power Grid",
    "Coolant Core",
    "Comms Relay",
    "Airlock Seal",
    "Backup Bus",
    "Vent Array",
  ];

  // Randomize which fault label requires which real action per run so nobody can memorize button positions
  const realActions = rng.shuffle<RedlineAction>(["purge", "reroute", "stabilize"]);
  const protocolKey: RedlineFaultType[] = [
    { code: "THERM", label: "Thermal spike", requiredAction: realActions[0] },
    { code: "VOLT", label: "Voltage drift", requiredAction: realActions[1] },
    { code: "PRESS", label: "Pressure drop", requiredAction: realActions[2] },
    { code: "GHOST", label: "Sensor ghost", requiredAction: "ignore" },
  ];

  const schedule: RedlineFaultEvent[] = [];
  let t = 1.5;
  let counter = 0;

  while (t < 56) {
    counter += 1;
    const inRedZone = t >= 42;
    const isNoise = rng.chance(inRedZone ? 0.24 : 0.2);
    const faultType = isNoise ? protocolKey[3] : rng.pick(protocolKey.slice(0, 3));
    const priority: RedlineFaultEvent["priority"] = isNoise
      ? "noise"
      : rng.chance(inRedZone ? 0.55 : 0.35)
        ? "critical"
        : "standard";

    const stationIndex = rng.int(0, stations.length - 1);
    schedule.push({
      id: `f-${counter}`,
      spawnAtSec: Number(t.toFixed(1)),
      stationIndex,
      stationName: stations[stationIndex],
      faultCode: faultType.code,
      faultLabel: faultType.label,
      priority,
      requiredAction: faultType.requiredAction,
      ttlSec: priority === "critical" ? (inRedZone ? 5.5 : 7.0) : 8.5,
    });

    // Tighter spacing in red-zone to induce genuine pressure
    t += inRedZone ? rng.float(1.6, 2.5) : rng.float(2.6, 3.8);
  }

  return {
    durationSec: 60,
    redZoneStartSec: 42,
    stations,
    protocolKey,
    schedule,
  };
}

// ==========================================
// 2. THE HIDDEN RULE (Adaptability)
// ==========================================
export type RuleDimension = "color" | "shape" | "count" | "border";
export type CardColor = "brass" | "crimson" | "emerald" | "slate";
export type CardShape = "triangle" | "circle" | "square" | "diamond";
export type CardBorder = "solid" | "dashed" | "double" | "dotted";

export interface RuleCard {
  color: CardColor;
  shape: CardShape;
  count: 1 | 2 | 3 | 4;
  border: CardBorder;
}

export interface HiddenRuleRound {
  roundIndex: number;
  card: RuleCard;
  activeRule: RuleDimension;
  previousRule: RuleDimension | null;
  justShifted: boolean;
  correctSlot: number; // 0-3
  previousRuleSlot: number | null;
}

export interface HiddenRuleDeck {
  anchors: RuleCard[];
  rounds: HiddenRuleRound[];
  shiftIndices: number[];
}

const ANCHOR_CARDS: RuleCard[] = [
  { color: "brass", shape: "triangle", count: 1, border: "solid" },
  { color: "slate", shape: "circle", count: 2, border: "dashed" },
  { color: "emerald", shape: "square", count: 3, border: "double" },
  { color: "crimson", shape: "diamond", count: 4, border: "dotted" },
];

function matchSlotForRule(card: RuleCard, rule: RuleDimension): number {
  return ANCHOR_CARDS.findIndex((anchor) => anchor[rule] === card[rule]);
}

export function generateHiddenRuleDeck(seed: string): HiddenRuleDeck {
  const rng = createRng(`${seed}-hiddenrule`);
  const ruleOrder = rng.shuffle<RuleDimension>(["color", "shape", "count", "border"]);

  // Randomize shift points inside 24 rounds
  const shift1 = rng.int(5, 7);
  const shift2 = rng.int(11, 14);
  const shift3 = rng.int(17, 20);
  const shiftIndices = [shift1, shift2, shift3];

  const colors: CardColor[] = ["brass", "slate", "emerald", "crimson"];
  const shapes: CardShape[] = ["triangle", "circle", "square", "diamond"];
  const counts: Array<1 | 2 | 3 | 4> = [1, 2, 3, 4];
  const borders: CardBorder[] = ["solid", "dashed", "double", "dotted"];

  const rounds: HiddenRuleRound[] = [];

  for (let i = 0; i < 24; i += 1) {
    let phase = 0;
    if (i >= shift3) phase = 3;
    else if (i >= shift2) phase = 2;
    else if (i >= shift1) phase = 1;

    const activeRule = ruleOrder[phase];
    const previousRule = phase > 0 ? ruleOrder[phase - 1] : null;
    const justShifted = shiftIndices.includes(i);

    // Pick a card where all 4 dimensions map to DISTINCT anchor slots (unambiguous diagnostic power!)
    const perm = rng.shuffle([0, 1, 2, 3]);
    const card: RuleCard = {
      color: colors[perm[0]],
      shape: shapes[perm[1]],
      count: counts[perm[2]],
      border: borders[perm[3]],
    };

    const correctSlot = matchSlotForRule(card, activeRule);
    const previousRuleSlot = previousRule ? matchSlotForRule(card, previousRule) : null;

    rounds.push({
      roundIndex: i,
      card,
      activeRule,
      previousRule,
      justShifted,
      correctSlot,
      previousRuleSlot,
    });
  }

  return {
    anchors: ANCHOR_CARDS,
    rounds,
    shiftIndices,
  };
}

// ==========================================
// 3. THE CIPHER VAULT (Logic & Analysis)
// ==========================================
export const CIPHER_SYMBOLS = ["ALPHA", "DELTA", "SIGMA", "OMEGA", "VEGA", "NOVA"] as const;
export type CipherSymbol = (typeof CIPHER_SYMBOLS)[number];

export interface CipherVaultPuzzle {
  secret: [CipherSymbol, CipherSymbol, CipherSymbol, CipherSymbol];
  starterClues: string[];
  maxProbes: number;
  timeLimitSec: number;
}

export function evaluateCipherGuess(
  secret: readonly CipherSymbol[],
  guess: readonly CipherSymbol[]
): { exact: number; misplaced: number } {
  let exact = 0;
  let misplaced = 0;
  for (let i = 0; i < secret.length; i += 1) {
    if (guess[i] === secret[i]) {
      exact += 1;
    } else if (secret.includes(guess[i])) {
      misplaced += 1;
    }
  }
  return { exact, misplaced };
}

export function generateCipherVault(seed: string): CipherVaultPuzzle {
  const rng = createRng(`${seed}-cipher`);
  const shuffled = rng.shuffle([...CIPHER_SYMBOLS]);
  const secret = [shuffled[0], shuffled[1], shuffled[2], shuffled[3]] as [
    CipherSymbol,
    CipherSymbol,
    CipherSymbol,
    CipherSymbol,
  ];
  const absent = [shuffled[4], shuffled[5]];

  // Construct 3 guaranteed-true, logically rich starter clues derived directly from `secret`
  const clues: string[] = [];

  // Clue 1: Presence + negative slot constraint
  const posIdx = rng.int(0, 3);
  const wrongSlot = (posIdx + rng.int(1, 3)) % 4;
  clues.push(
    `${secret[posIdx]} is inside the vault, but it is NOT in Slot ${wrongSlot + 1}.`
  );

  // Clue 2: Relative order constraint between two distinct secret symbols
  const leftIdx = rng.int(0, 2);
  const rightIdx = rng.int(leftIdx + 1, 3);
  clues.push(
    `${secret[leftIdx]} sits somewhere to the LEFT of ${secret[rightIdx]}.`
  );

  // Clue 3: Exclusive pair elimination (1 in, 1 out)
  const inSym = secret[(posIdx + 2) % 4];
  const outSym = absent[0];
  const pair = rng.shuffle([inSym, outSym]);
  clues.push(
    `Exactly ONE of [${pair[0]}, ${pair[1]}] appears in the code; the other is absent.`
  );

  return {
    secret,
    starterClues: clues,
    maxProbes: 6,
    timeLimitSec: 120,
  };
}

// ==========================================
// 4. THE BRIBE FLOOR (Risk & Foresight)
// ==========================================
export interface BribeRoundOption {
  id: "safe" | "vault" | "social_choice";
  label: string;
  description: string;
  guaranteedPoints?: number;
  winProbability?: number; // 0-1
  winPoints?: number;
  lossPoints?: number;
  isBribe?: boolean;
  isTeamPot?: boolean;
  expectedValue: number;
}

export interface BribeFloorRound {
  roundNumber: number;
  title: string;
  contextLine: string;
  castBanter: { speaker: string; text: string };
  options: BribeRoundOption[];
}

export function generateBribeFloorRounds(seed: string): BribeFloorRound[] {
  const rng = createRng(`${seed}-bribe`);
  const rounds: BribeFloorRound[] = [];

  for (let r = 1; r <= 8; r += 1) {
    const scale = 100 + r * 45;
    const safeVal = Math.round((scale * rng.float(0.65, 0.9)) / 10) * 10;

    // Alternate between positive-EV mystery vaults and trap negative-EV vaults so players must actually evaluate odds!
    const vaultIsGoodEV = r % 2 === 1 ? rng.chance(0.75) : rng.chance(0.35);
    const prob = vaultIsGoodEV ? rng.int(55, 72) / 100 : rng.int(22, 38) / 100;
    const winPts = Math.round((scale * (vaultIsGoodEV ? rng.float(1.9, 2.4) : rng.float(2.1, 2.7))) / 10) * 10;
    const lossPts = -Math.round((scale * (vaultIsGoodEV ? rng.float(0.35, 0.55) : rng.float(0.85, 1.15))) / 10) * 10;
    const vaultEV = Math.round(prob * winPts + (1 - prob) * lossPts);

    const isDilemmaRound = r === 3 || r === 5 || r === 7;
    const options: BribeRoundOption[] = [
      {
        id: "safe",
        label: `Guaranteed voucher (+${safeVal} pts)`,
        description: "Lock in certain points with zero downside risk.",
        guaranteedPoints: safeVal,
        expectedValue: safeVal,
      },
      {
        id: "vault",
        label: `Mystery vault (${Math.round(prob * 100)}% for +${winPts} / else ${lossPts})`,
        description: "High-variance chest calibrated for this floor.",
        winProbability: prob,
        winPoints: winPts,
        lossPoints: lossPts,
        expectedValue: vaultEV,
      },
    ];

    if (isDilemmaRound) {
      const bribeVal = Math.round((scale * rng.float(1.65, 2.15)) / 10) * 10;
      const isBribeOffer = r !== 5;
      options.push(
        isBribeOffer
          ? {
              id: "social_choice",
              label: `Secret solo bribe (+${bribeVal} pts, drains team pot)`,
              description:
                "Pocket a massive personal payout now, but your castmates will learn the shared pot shrank.",
              guaranteedPoints: bribeVal,
              isBribe: true,
              expectedValue: bribeVal,
            }
          : {
              id: "social_choice",
              label: `Protect shared pot (+${Math.round(safeVal * 0.85)} pts + alliance trust)`,
              description:
                "Sacrifice personal upside to shield the cast pot from an elimination penalty.",
              guaranteedPoints: Math.round(safeVal * 0.85),
              isTeamPot: true,
              expectedValue: Math.round(safeVal * 0.95),
            }
      );
    }

    const banterPool = [
      {
        speaker: "Devon Brooks",
        text: vaultIsGoodEV
          ? "Safe money never wins this floor. Do the math on that vault."
          : "I dare you to crack that chest. Big swings make legends.",
      },
      {
        speaker: "Amara Okafor",
        text: isDilemmaRound
          ? "Remember we all sit at the Elimination Table later. Do not burn the pot."
          : "Keep your head clear and do not chase a bad round with a worse bet.",
      },
      {
        speaker: "Kira Vance",
        text: "Check the downside before clicking. Half of this cast confuses luck with strategy.",
      },
      {
        speaker: "Toby Chen",
        text: "Multiply odds by payout, subtract the penalty. Ignore the noise.",
      },
    ];

    rounds.push({
      roundNumber: r,
      title: isDilemmaRound ? `Floor ${r}: Temptation split` : `Floor ${r}: Odds check`,
      contextLine: isDilemmaRound
        ? "Producers just dropped a hidden-incentive offer onto the floor."
        : "Stakes stepped up. Weigh certainty against probability before locking your move.",
      castBanter: rng.pick(banterPool),
      options,
    });
  }

  return rounds;
}

// ==========================================
// 5. DEADLOCK COMMAND (Leadership Scenario)
// ==========================================
export interface DeadlockTask {
  id: string;
  title: string;
  description: string;
  optimalSpecialty: CastMember["specialty"];
}

export interface DeadlockScenario {
  title: string;
  briefing: string;
  tasks: DeadlockTask[];
  openingObjections: Array<{ castId: string; speaker: string; text: string }>;
}

const DEADLOCK_TEMPLATES: Array<{
  title: string;
  briefing: string;
  tasks: DeadlockTask[];
}> = [
  {
    title: "Blackout Airlock Protocol",
    briefing:
      "Studio power failed with 5 minutes before lockdown. Three critical stations must be staffed by three of your four castmates, and everyone wants a different plan.",
    tasks: [
      {
        id: "task-1",
        title: "Override breaker logic",
        description: "Rewire the manual circuit tree without tripping the surge fuse.",
        optimalSpecialty: "systems",
      },
      {
        id: "task-2",
        title: "Route emergency battery packs",
        description: "Sequence limited power cells across the corridor doors on tight timing.",
        optimalSpecialty: "logistics",
      },
      {
        id: "task-3",
        title: "Coordinate cross-room voice relay",
        description: "Keep the split team synchronized and calm as alarms blare.",
        optimalSpecialty: "morale",
      },
    ],
  },
  {
    title: "Flooded Vault Extraction",
    briefing:
      "Water is rising in the lower competition vault. Your squad has one shot to recover the immunity key, stabilize the pump, and manage a panicked split crew.",
    tasks: [
      {
        id: "task-1",
        title: "Diagnose pump pressure valves",
        description: "Decode the faulty pressure diagram and isolate the leaking chamber.",
        optimalSpecialty: "systems",
      },
      {
        id: "task-2",
        title: "Stage gear & exit sequence",
        description: "Time the rope haul and weight distribution so nothing jams the hatch.",
        optimalSpecialty: "logistics",
      },
      {
        id: "task-3",
        title: "Call live tactical abort vs push",
        description: "Weigh real-time odds on whether to grab the bonus token or seal early.",
        optimalSpecialty: "strategy",
      },
    ],
  },
  {
    title: "Signal Tower Collapse",
    briefing:
      "High winds disabled the island relay before the final transmission window. You must delegate three simultaneous roles while resolving live friction between teammates.",
    tasks: [
      {
        id: "task-1",
        title: "Recalibrate frequency array",
        description: "Fix the misaligned diagnostic channels before the satellite pass ends.",
        optimalSpecialty: "systems",
      },
      {
        id: "task-2",
        title: "Stabilize team morale on the ridge",
        description: "Stop the two arguing teammates from abandoning their stations.",
        optimalSpecialty: "morale",
      },
      {
        id: "task-3",
        title: "Design fallback broadcast order",
        description: "Prioritize which distress packets transmit first under dwindling battery.",
        optimalSpecialty: "strategy",
      },
    ],
  },
];

export function generateDeadlockScenario(seed: string, cast: CastMember[]): DeadlockScenario {
  const rng = createRng(`${seed}-deadlock`);
  const tpl = rng.pick(DEADLOCK_TEMPLATES);
  const openingObjections = cast.slice(0, 3).map((member) => {
    const hintMap: Record<CastMember["specialty"], string> = {
      systems: "Give me the technical diagnostics. I read schematics faster than anyone here.",
      logistics: "Put me on timing and resource routing, otherwise this whole sequence bottlenecks.",
      morale: "If nobody keeps communication calm, we will talk over each other and fail. Let me anchor the crew.",
      strategy: "I should own the risk call and priority sequence. Guessing randomly will burn our window.",
    };
    return {
      castId: member.id,
      speaker: member.name,
      text: hintMap[member.specialty],
    };
  });

  return {
    title: tpl.title,
    briefing: tpl.briefing,
    tasks: tpl.tasks,
    openingObjections,
  };
}

// ==========================================
// 6. ARENA: SEQUENCE ECHO (Memory)
// ==========================================
export interface SequenceEchoRound {
  roundNumber: number;
  sequence: number[]; // indices 0..8
  distractorPrompt: string;
  distractorAnswer: number;
  distractorChoices: number[];
}

export function generateSequenceEcho(seed: string): SequenceEchoRound[] {
  const rng = createRng(`${seed}-memory`);
  const lengths = [3, 4, 5, 6, 7];
  return lengths.map((len, idx) => {
    const sequence: number[] = [];
    for (let i = 0; i < len; i += 1) {
      let cell = rng.int(0, 8);
      if (sequence.length > 0 && cell === sequence[sequence.length - 1]) {
        cell = (cell + rng.int(1, 7)) % 9;
      }
      sequence.push(cell);
    }

    const a = rng.int(12, 38);
    const b = rng.int(7, 29);
    const subtract = rng.chance(0.45);
    const distractorAnswer = subtract ? a - b : a + b;
    const distractorPrompt = subtract ? `${a} - ${b} = ?` : `${a} + ${b} = ?`;
    const offset1 = rng.pick([-10, -3, -2, 2, 3, 10]);
    const offset2 = rng.pick([-6, -1, 1, 5, 7]);
    const choicesSet = new Set<number>([
      distractorAnswer,
      distractorAnswer + offset1,
      distractorAnswer + offset2,
    ]);
    while (choicesSet.size < 3) {
      choicesSet.add(distractorAnswer + rng.int(-9, 9));
    }

    return {
      roundNumber: idx + 1,
      sequence,
      distractorPrompt,
      distractorAnswer,
      distractorChoices: rng.shuffle([...choicesSet]),
    };
  });
}

// ==========================================
// 7. ARENA: THE ALIBI ROOM (Observation)
// ==========================================
export interface AlibiField {
  key: "time" | "door" | "badge" | "item" | "floor";
  label: string;
  officialValue: string;
  witnessValue: string;
  isContradiction: boolean;
}

export interface AlibiCase {
  caseNumber: number;
  suspectName: string;
  fields: AlibiField[];
  timeLimitSec: number;
}

export function generateAlibiCases(seed: string): AlibiCase[] {
  const rng = createRng(`${seed}-alibi`);
  const suspects = rng.shuffle([
    "Marcus Reid",
    "Elena Sato",
    "Victor Mensah",
    "Priya Nair",
    "Jonas Lind",
  ]);
  const times = ["09:14 PM", "09:41 PM", "10:08 PM", "10:18 PM", "11:22 PM", "11:32 PM"];
  const doors = ["North Service", "South Service", "East Freight", "West Freight", "Vault Annex"];
  const badges = ["Amber-419", "Amber-491", "Slate-208", "Slate-280", "Brass-773", "Brass-737"];
  const items = ["Sealed crate", "Red keycard", "Silver satchel", "Clipboard log", "Radio pack"];
  const floors = ["Level B2", "Level B3", "Mezzanine 2", "Floor 4", "Roof Deck"];

  return suspects.map((suspectName, idx) => {
    const official = {
      time: rng.pick(times),
      door: rng.pick(doors),
      badge: rng.pick(badges),
      item: rng.pick(items),
      floor: rng.pick(floors),
    };

    const keys: AlibiField["key"][] = ["time", "door", "badge", "item", "floor"];
    const contradictionCount = idx >= 2 ? 2 : 1;
    const alteredKeys = new Set(rng.shuffle(keys).slice(0, contradictionCount));

    const alt = (pool: string[], current: string): string => {
      const others = pool.filter((v) => v !== current);
      return rng.pick(others);
    };

    const fields: AlibiField[] = [
      {
        key: "time",
        label: "Timestamp",
        officialValue: official.time,
        witnessValue: alteredKeys.has("time") ? alt(times, official.time) : official.time,
        isContradiction: alteredKeys.has("time"),
      },
      {
        key: "door",
        label: "Entry point",
        officialValue: official.door,
        witnessValue: alteredKeys.has("door") ? alt(doors, official.door) : official.door,
        isContradiction: alteredKeys.has("door"),
      },
      {
        key: "badge",
        label: "Badge ID",
        officialValue: official.badge,
        witnessValue: alteredKeys.has("badge") ? alt(badges, official.badge) : official.badge,
        isContradiction: alteredKeys.has("badge"),
      },
      {
        key: "item",
        label: "Carried item",
        officialValue: official.item,
        witnessValue: alteredKeys.has("item") ? alt(items, official.item) : official.item,
        isContradiction: alteredKeys.has("item"),
      },
      {
        key: "floor",
        label: "Sector",
        officialValue: official.floor,
        witnessValue: alteredKeys.has("floor") ? alt(floors, official.floor) : official.floor,
        isContradiction: alteredKeys.has("floor"),
      },
    ];

    return {
      caseNumber: idx + 1,
      suspectName,
      fields,
      timeLimitSec: 18,
    };
  });
}

// ==========================================
// 8. ARENA: THE TEMPTATION CLOCK (Patience)
// ==========================================
export interface TemptationPulse {
  id: string;
  atSec: number;
  windowSec: number;
}

export interface TemptationDecoy {
  id: string;
  atSec: number;
  headline: string;
  buyoutOffer: number;
}

export interface TemptationConfig {
  durationSec: number;
  pulses: TemptationPulse[];
  decoys: TemptationDecoy[];
}

export function generateTemptationConfig(seed: string): TemptationConfig {
  const rng = createRng(`${seed}-patience`);
  const pulses: TemptationPulse[] = [
    { id: "p1", atSec: rng.int(10, 15), windowSec: 3.8 },
    { id: "p2", atSec: rng.int(24, 30), windowSec: 3.6 },
    { id: "p3", atSec: rng.int(39, 45), windowSec: 3.5 },
    { id: "p4", atSec: rng.int(51, 55), windowSec: 3.5 },
  ];

  const decoys: TemptationDecoy[] = [
    {
      id: "d1",
      atSec: rng.int(6, 9),
      headline: "Early cashout unlocked: take $15,000 now and skip the remaining clock.",
      buyoutOffer: 15000,
    },
    {
      id: "d2",
      atSec: rng.int(18, 22),
      headline: "Studio warning: 78% of contestants fold before 30 seconds. Claim $32,000 now.",
      buyoutOffer: 32000,
    },
    {
      id: "d3",
      atSec: rng.int(32, 37),
      headline: "Final surge buyout: $58,000 guaranteed if you exit in the next 4 seconds.",
      buyoutOffer: 58000,
    },
    {
      id: "d4",
      atSec: rng.int(47, 50),
      headline: "Flash penalty rumor: wait too long and the pot might reset. Lock $75,000 now.",
      buyoutOffer: 75000,
    },
  ];

  return {
    durationSec: 60,
    pulses,
    decoys,
  };
}

// ==========================================
// 9. ARENA: IMPOSSIBLE CONSTRAINTS (Creativity)
// ==========================================
export interface CreativityBrief {
  id: string;
  title: string;
  scenario: string;
  constraints: [string, string, string];
  timeLimitSec: number;
}

export function generateCreativityBrief(seed: string): CreativityBrief {
  const rng = createRng(`${seed}-creativity`);
  const scenarios = [
    {
      id: "bridge",
      title: "Midnight Canyon Crossing",
      scenario:
        "You must move a 4-person team and a fragile medical cooler across a 35-meter ravine after the footbridge cables snapped in heavy fog.",
    },
    {
      id: "blackout-market",
      title: "Zero-Power Night Shelter",
      scenario:
        "A winter storm knocked out electricity across a community hall holding 40 stranded travelers, and temperatures are dropping rapidly.",
    },
    {
      id: "island-signal",
      title: "Silent Island Rescue",
      scenario:
        "Your competition boat drifted onto a rocky cove with a dead radio, and a patrol plane passes 3 kilometers offshore once every hour.",
    },
    {
      id: "vault-heist",
      title: "The Counterweight Challenge",
      scenario:
        "A reality-show elimination vault opens only if your team delivers exactly 5 liters of water onto a pressure plate 12 meters above your pit.",
    },
  ];

  const constraintPool = [
    "You have 18 meters of climbing webbing, 2 empty oil drums, and a cracked mirror.",
    "No one on your team is allowed to speak above a whisper after the plan starts.",
    "You have 3 rolls of industrial duct tape, 6 aluminum trays, and a bicycle inner tube.",
    "Zero open flames, batteries, or electronic devices may be used.",
    "At least two teammates must stay physically anchored at the starting line until the final minute.",
    "You have a weighted fishing net, 4 plastic tarps, and two broom handles.",
  ];

  const chosen = rng.pick(scenarios);
  const pickedConstraints = rng.shuffle(constraintPool).slice(0, 3) as [string, string, string];

  return {
    id: chosen.id,
    title: chosen.title,
    scenario: chosen.scenario,
    constraints: pickedConstraints,
    timeLimitSec: 300,
  };
}

// ==========================================
// 10. ARENA: ZERO-SUM SPLIT (Negotiation)
// ==========================================
export interface NegotiationScenario {
  rival: CastMember;
  initialPool: number;
  rivalWalkawayPct: number; // hidden floor 36-46%
  maxTurns: number;
  shrinkRatePerTurn: number; // 0.10
}

export function generateNegotiationScenario(
  seed: string,
  cast: CastMember[]
): NegotiationScenario {
  const rng = createRng(`${seed}-negotiation`);
  const rival = rng.pick(cast);
  const initialPool = rng.pick([80000, 100000, 120000, 150000]);
  const rivalWalkawayPct = rng.int(36, 46);

  return {
    rival,
    initialPool,
    rivalWalkawayPct,
    maxTurns: 4,
    shrinkRatePerTurn: 0.1,
  };
}

// ==========================================
// 11. PRO / ARENA: THE DOUBLE AGENT (Emotional Play & Manipulation)
// ==========================================
export interface DoubleAgentScenario {
  title: string;
  secretAction: string;
  coverStoryAnchor: string;
  targetScapegoat: CastMember;
  sharpInterrogator: CastMember;
  openingQuestion: string;
  maxTurns: number;
  timeLimitSec: number;
}

export function generateDoubleAgentScenario(
  seed: string,
  cast: CastMember[]
): DoubleAgentScenario {
  const rng = createRng(`${seed}-double-agent`);
  const shuffledCast = rng.shuffle(cast);
  const targetScapegoat = shuffledCast[0];
  const sharpInterrogator = shuffledCast[1] ?? shuffledCast[0];

  const missions = [
    {
      title: "The Missing Immunity Key",
      secretAction:
        "You quietly slipped the studio immunity key out of the lockbox during the power blink and hid it inside your jacket.",
      coverStoryAnchor:
        "Claim you stayed near the corridor exit checking the door seal and heard someone else linger by the lockbox.",
      openingQuestion: `The immunity key just vanished during the blackout. Before anyone points fingers, tell us exactly where you stood when the lights dipped.`,
    },
    {
      title: "The Drained Bonus Vault",
      secretAction:
        "You accepted a private producer deal to cut $25,000 from the team bonus pot in exchange for secret protection tonight.",
      coverStoryAnchor:
        "Frame the missing money as a panicked move from someone who looked rattled after the earlier rounds and push for calm verification.",
      openingQuestion: `Producers just confirmed someone skimmed $25,000 from the shared bonus pot. Who at this table actually had the nerve to do it?`,
    },
    {
      title: "The Leaked Alliance Note",
      secretAction:
        "You anonymously slid a fake hit list under the lounge door to fracture trust between the strongest pair at the table.",
      coverStoryAnchor:
        "Empathize with how shaken everyone looks and subtly question who benefits most if the room turns paranoid right now.",
      openingQuestion: `Someone leaked a fake vote list and rattled half the cast. Why does the handwriting and timing feel a little too convenient?`,
    },
    {
      title: "The Rigged Tiebreaker Clock",
      secretAction:
        "You deliberately tripped the secondary breaker so the timer cut short right before your closest rival locked in a winning bonus.",
      coverStoryAnchor:
        "Stay composed, point out the electrical fault pattern, and gently redirect attention toward who rushed out of the booth last.",
      openingQuestion: `The tiebreaker breaker did not trip by itself. You were closest to the side panel. Walk us through what you actually saw.`,
    },
  ];

  const chosen = rng.pick(missions);
  return {
    title: chosen.title,
    secretAction: chosen.secretAction,
    coverStoryAnchor: chosen.coverStoryAnchor,
    targetScapegoat,
    sharpInterrogator,
    openingQuestion: chosen.openingQuestion,
    maxTurns: 4,
    timeLimitSec: 300,
  };
}
