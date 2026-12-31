import type { TrialDefinition, TrialId } from "../types";

export const TRIAL_REGISTRY: TrialDefinition[] = [
  // 6 Core Season Gauntlet Trials
  {
    id: "redline-control",
    mode: "gauntlet",
    order: 1,
    title: "Redline Control",
    subtitle: "Triage escalating faults without breaking in the final countdown.",
    primaryDomain: "pressure",
    secondaryDomains: ["adaptability"],
    estimatedMinutes: 2,
    usesAI: false,
    paradigm: "Triage cognition & dual-task stress decay",
    briefing:
      "Six studio subsystems are throwing live faults alongside false alarms. Match each genuine fault to its required fix using the randomized protocol key, prioritize Critical alerts first, and dismiss Sensor Ghosts instead of firing real fixes at them. Watch how you hold up when the final 15 seconds turn crimson.",
  },
  {
    id: "hidden-rule",
    mode: "gauntlet",
    order: 2,
    title: "The Hidden Rule",
    subtitle: "Discover the active sorting rule as it silently shifts beneath you.",
    primaryDomain: "adaptability",
    secondaryDomains: ["logic", "pressure"],
    estimatedMinutes: 3,
    usesAI: false,
    paradigm: "Wisconsin Card Sorting & cognitive flexibility",
    briefing:
      "Match each incoming vault card to one of four anchor stations. You are not told whether the active rule is Color, Shape, Count, or Border, and the rule will silently change mid-trial without warning. Adapt quickly without clinging to broken assumptions.",
  },
  {
    id: "cipher-vault",
    mode: "gauntlet",
    order: 3,
    title: "The Cipher Vault",
    subtitle: "Crack a procedurally generated 4-symbol constraint code under time pressure.",
    primaryDomain: "logic",
    secondaryDomains: ["pressure"],
    estimatedMinutes: 3,
    usesAI: false,
    paradigm: "Combinatorial deduction (The Devil's Plan)",
    briefing:
      "Deduce the unique 4-symbol vault sequence using interlocking starter clues and up to 6 live diagnostic probes. Systematic elimination beats rushed guessing.",
  },
  {
    id: "bribe-floor",
    mode: "gauntlet",
    order: 4,
    title: "The Bribe Floor",
    subtitle: "Size expected value, resist traps, and choose between personal cash and team trust.",
    primaryDomain: "risk",
    secondaryDomains: ["social", "pressure"],
    estimatedMinutes: 3,
    usesAI: false,
    paradigm: "Beast Games buyouts & Iowa Gambling risk calibration",
    briefing:
      "Across 8 escalating rounds, choose between guaranteed safe payouts, high-variance mystery vaults, and shared cast pots where secret solo bribes tempt you. Your castmates are watching every move you make.",
  },
  {
    id: "deadlock-command",
    mode: "gauntlet",
    order: 5,
    title: "Deadlock Command",
    subtitle: "Resolve a live AI war-room deadlock and delegate roles before the crisis clock hits zero.",
    primaryDomain: "leadership",
    secondaryDomains: ["social", "pressure"],
    estimatedMinutes: 5,
    usesAI: true,
    paradigm: "Crisis delegation & live AI conflict resolution",
    briefing:
      "A high-stakes studio crisis has stalled your team. Your three castmates disagree and have hidden specialties. Command the room through live chat, address real objections, and assign each castmate to the right crisis station before time expires.",
  },
  {
    id: "elimination-table",
    mode: "gauntlet",
    order: 6,
    title: "The Elimination Table",
    subtitle: "Spot who is secretly targeting you and flip a swing vote before elimination.",
    primaryDomain: "social",
    secondaryDomains: ["leadership", "logic"],
    estimatedMinutes: 5,
    usesAI: true,
    paradigm: "Survivor Tribal Council & The Traitors roundtable",
    briefing:
      "Someone at this table is quietly lining up votes against you based on your moves from earlier trials. Interrogate the cast in live conversation, name the hidden saboteur, and deliver a closing pitch persuasive enough to lock in a majority.",
  },

  // 6 Skill Arena Deep-Dive Trials
  {
    id: "sequence-echo",
    mode: "arena",
    order: 7,
    title: "Sequence Echo",
    subtitle: "Hold spatial patterns in memory across sudden cognitive interference.",
    primaryDomain: "memory",
    secondaryDomains: ["pressure"],
    estimatedMinutes: 3,
    usesAI: false,
    paradigm: "Working memory under interference",
    briefing:
      "Memorize each illuminated grid sequence, solve a rapid mental-math distractor flash, then reproduce the exact sequence from memory across 5 escalating rounds.",
  },
  {
    id: "alibi-room",
    mode: "arena",
    order: 8,
    title: "The Alibi Room",
    subtitle: "Audit rapid dossiers and catch subtle witness contradictions under the clock.",
    primaryDomain: "observation",
    secondaryDomains: ["logic"],
    estimatedMinutes: 3,
    usesAI: false,
    paradigm: "Forensic discrepancy & change-blindness detection",
    briefing:
      "Compare each official security log against a suspect's witness statement across 5 fast cases. Flag every field that contradicts the official record before the case closes.",
  },
  {
    id: "temptation-clock",
    mode: "arena",
    order: 9,
    title: "The Temptation Clock",
    subtitle: "Outlast escalating buyouts and fake urgency noise while staying alert for quiet checks.",
    primaryDomain: "patience",
    secondaryDomains: ["pressure", "risk"],
    estimatedMinutes: 2,
    usesAI: false,
    paradigm: "Beast Games solitary box & impulse endurance",
    briefing:
      "Hold your nerve for 60 seconds while escalating cashout temptations and fake panic alerts try to make you fold early. Ignore the decoys, but catch every quiet Verification Pulse within 3.5 seconds.",
  },
  {
    id: "impossible-constraints",
    mode: "arena",
    order: 10,
    title: "Impossible Constraints",
    subtitle: "Solve a high-stakes survival problem using bizarre, strict physical limitations.",
    primaryDomain: "creativity",
    secondaryDomains: ["adaptability", "logic"],
    estimatedMinutes: 5,
    usesAI: true,
    paradigm: "Divergent problem-solving under constraints",
    briefing:
      "You are handed a fresh real-world crisis and three unconventional constraints. Draft a concrete, inventive execution plan under the clock; Gemini scores originality, real-world feasibility, and how cleverly you exploit every constraint.",
  },
  {
    id: "zero-sum-split",
    mode: "arena",
    order: 11,
    title: "Zero-Sum Split",
    subtitle: "Negotiate a shrinking prize pool against an AI rival with a hidden walk-away floor.",
    primaryDomain: "negotiation",
    secondaryDomains: ["social", "risk"],
    estimatedMinutes: 4,
    usesAI: true,
    paradigm: "Multi-turn shrinking-pie ultimatum bargaining",
    briefing:
      "Split a cash prize pool across 4 live negotiation turns. Every round without a signed deal shrinks the total pool by 10%. Push too hard and your rival walks away with zero for both of you; fold too fast and you leave value on the table.",
  },
  {
    id: "double-agent",
    mode: "arena",
    order: 12,
    title: "The Double Agent",
    subtitle: "Conceal your secret sabotage, read the room's emotion, and deflect suspicion cleanly.",
    primaryDomain: "deception",
    secondaryDomains: ["social", "pressure"],
    estimatedMinutes: 5,
    usesAI: true,
    paradigm: "Covert manipulation & emotional composure (The Traitors)",
    briefing:
      "This time, you are the hidden saboteur. Under live cross-examination, hold a calm cover story, read each castmate's emotional trigger, and subtly steer suspicion onto an innocent target without blowing your cover.",
  },
];

export const CORE_TRIALS = TRIAL_REGISTRY.filter((t) => t.mode === "gauntlet").sort(
  (a, b) => a.order - b.order
);

export const ARENA_BONUS_TRIALS = TRIAL_REGISTRY.filter((t) => t.mode === "arena").sort(
  (a, b) => a.order - b.order
);

export function getTrialDefinition(id: TrialId): TrialDefinition {
  const found = TRIAL_REGISTRY.find((t) => t.id === id);
  if (!found) {
    throw new Error(`Unknown trial id: ${id}`);
  }
  return found;
}

export const PRO_SEASON_TRIALS: TrialDefinition[] = [
  ...CORE_TRIALS,
  getTrialDefinition("impossible-constraints"),
  getTrialDefinition("double-agent"),
];
