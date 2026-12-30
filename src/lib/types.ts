export type CoreSkillDomain =
  | "pressure"
  | "adaptability"
  | "logic"
  | "risk"
  | "leadership"
  | "social";

export type ArenaSkillDomain =
  | "memory"
  | "observation"
  | "patience"
  | "creativity"
  | "negotiation"
  | "deception";

export type SkillDomain = CoreSkillDomain | ArenaSkillDomain;

export type CoreTrialId =
  | "redline-control"
  | "hidden-rule"
  | "cipher-vault"
  | "bribe-floor"
  | "deadlock-command"
  | "elimination-table";

export type ArenaTrialId =
  | "sequence-echo"
  | "alibi-room"
  | "temptation-clock"
  | "impossible-constraints"
  | "zero-sum-split"
  | "double-agent";

export type TrialId = CoreTrialId | ArenaTrialId;

export const CORE_DOMAINS: CoreSkillDomain[] = [
  "pressure",
  "adaptability",
  "logic",
  "risk",
  "leadership",
  "social",
];

export const ARENA_DOMAINS: ArenaSkillDomain[] = [
  "memory",
  "observation",
  "patience",
  "creativity",
  "negotiation",
  "deception",
];

export const DOMAIN_LABELS: Record<SkillDomain, string> = {
  pressure: "Pressure & composure",
  adaptability: "Adaptability & agility",
  logic: "Logic & analysis",
  risk: "Risk & foresight",
  leadership: "Leadership & command",
  social: "Social & persuasion",
  memory: "Working memory",
  observation: "Forensic observation",
  patience: "Patience & endurance",
  creativity: "Applied creativity",
  negotiation: "Strategic negotiation",
  deception: "Emotional play & manipulation",
};

export const DOMAIN_SHORT_LABELS: Record<SkillDomain, string> = {
  pressure: "Pressure",
  adaptability: "Adaptability",
  logic: "Logic",
  risk: "Risk",
  leadership: "Leadership",
  social: "Social",
  memory: "Memory",
  observation: "Observation",
  patience: "Patience",
  creativity: "Creativity",
  negotiation: "Negotiation",
  deception: "Manipulation",
};

export interface TelemetryEvent {
  type: string;
  ts: number;
  reactionMs?: number;
  remainingMs?: number;
  inRedZone?: boolean;
  correct?: boolean;
  meta?: Record<string, string | number | boolean>;
}

export type WeaknessFlagId =
  | "redzone_collapse"
  | "panic_clicking"
  | "perseverative_rigidity"
  | "slow_rule_detection"
  | "impulsive_guessing"
  | "loss_aversion_freeze"
  | "reckless_overreach"
  | "unfocused_delegation"
  | "social_misread"
  | "overconfidence_blindspot"
  | "impatience_crack"
  | "detail_miss"
  | "cover_blown"
  | "weak_misdirection"
  | "post_error_tilt"
  | "decision_hesitation"
  | "defensive_overexplaining";

export interface WeaknessSignal {
  id: WeaknessFlagId;
  domain: SkillDomain;
  title: string;
  severity: "moderate" | "high";
  evidence: string;
  trialId: TrialId;
}

export interface CastMemoryEvent {
  trialId: TrialId;
  summary: string;
  sentiment: "positive" | "neutral" | "negative";
  affectedCastIds?: string[];
}

export interface CastMember {
  id: string;
  name: string;
  initials: string;
  roleTitle: string;
  personality: string;
  specialty: "systems" | "logistics" | "morale" | "strategy";
  trust: number; // 0-100
  threat: number; // 0-100
  hiddenAgenda: string;
  targetingPlayer: boolean;
  memoryNotes: string[];
}

export interface TrialResult {
  trialId: TrialId;
  mode: "gauntlet" | "arena";
  seed: string;
  startedAt: number;
  completedAt: number;
  primaryDomain: SkillDomain;
  rawScore: number; // 0-100
  subMetrics: Record<string, number>;
  domainContributions: Partial<Record<SkillDomain, number>>;
  telemetry: TelemetryEvent[];
  weaknessSignals: WeaknessSignal[];
  memoryEvents: CastMemoryEvent[];
  castTrustDeltas?: Record<string, number>;
  castThreatDeltas?: Record<string, number>;
  highlights: string[];
  aiSource: "ai" | "fallback" | "procedural";
  modelUsed?: string;
}

export interface SelfCalibration {
  ratings: Record<CoreSkillDomain, number>; // 10-100
  topTwoPredicted: CoreSkillDomain[];
}

export interface CalibrationHonorScore {
  accuracyPercent: number; // 0-100 overall closeness between prediction & reality
  meanAbsoluteError: number;
  meanSignedBias: number; // positive = underplayed/sandbagged, negative = overestimated
  topTwoHits: number; // 0, 1, or 2
  actualTopTwo: CoreSkillDomain[];
  predictedTopTwo: CoreSkillDomain[];
  biasProfile: "calibrated" | "sandbagger" | "overconfident" | "mixed";
  honorTitle: string;
  verdictNote: string;
}

export interface BehavioralReceipt {
  kind: "strength" | "hidden_superpower" | "weakness" | "blind_spot";
  domain: SkillDomain;
  headline: string;
  detail: string;
  metricLabel: string;
}

export interface ImprovementArea {
  domain: SkillDomain;
  label: string;
  currentScore: number;
  targetScore: number;
  diagnosis: string;
  realLifeHabit: string;
  recommendedTrialId: TrialId;
  recommendedTrialTitle: string;
}

export type ArchetypeId =
  | "ice_tactician"
  | "crisis_commander"
  | "silver_operator"
  | "chaos_adapter"
  | "calculated_shark"
  | "unshakable_anchor"
  | "field_polymath"
  | "bold_wildcard";

export interface ArchetypeSummary {
  id: ArchetypeId;
  title: string;
  tagline: string;
  description: string;
  signatureEdge: string;
  coreTrap: string;
}

export interface ShowFitEntry {
  showName: string;
  roleTitle: string;
  fitScore: number;
  edgeSummary: string;
  eliminationRisk: string;
}

export interface CastDebriefQuote {
  castId: string;
  name: string;
  roleTitle: string;
  quote: string;
  verdict: "ally" | "rival" | "wary";
}

export interface CrossModifiers {
  integrityVsRuthlessness: number; // 0 (ruthless) -> 100 (high integrity)
  speedVsPrecision: number; // 0 (fast/impulsive) -> 100 (deliberate/precise)
  stressResilience: number; // 0-100
}

export interface StandoutStrength {
  domain: CoreSkillDomain;
  score: number;
  label: string;
  isCoDominant: boolean;
}

export type ProfileShape =
  | "polymath"
  | "multi_threat"
  | "dual_threat"
  | "specialist"
  | "developing";

export interface StrengthDossier {
  runId: string;
  createdAt: number;
  contestantHandle: string;
  seed: string;
  seasonFormat?: "standard" | "pro";
  archetype: ArchetypeSummary;
  dominantStrength: {
    domain: CoreSkillDomain;
    score: number;
    label: string;
  };
  standoutStrengths?: StandoutStrength[];
  profileShape?: ProfileShape;
  primaryLiability: {
    domain: CoreSkillDomain;
    score: number;
    label: string;
  };
  coreScores: Record<CoreSkillDomain, number>;
  arenaScores: Partial<Record<ArenaSkillDomain, number>>;
  calibration: SelfCalibration;
  calibrationDeltas: Record<CoreSkillDomain, number>; // actual - predicted
  calibrationHonor?: CalibrationHonorScore;
  crossModifiers: CrossModifiers;
  receipts: BehavioralReceipt[];
  weaknessSignals: WeaknessSignal[];
  improvementPlan: ImprovementArea[];
  showFits: ShowFitEntry[];
  castDebrief: CastDebriefQuote[];
  executiveSummary: string;
  aiCoachingNote?: string;
  trialResults: TrialResult[];
}

export interface ContestantProfile {
  handle: string;
  createdAt: number;
  soundEnabled: boolean;
  gauntletRuns: StrengthDossier[];
  arenaHistory: TrialResult[];
  bestCoreScores: Partial<Record<CoreSkillDomain, number>>;
  bestArenaScores: Partial<Record<ArenaSkillDomain, number>>;
}

export interface TrialDefinition {
  id: TrialId;
  mode: "gauntlet" | "arena";
  order: number;
  title: string;
  subtitle: string;
  primaryDomain: SkillDomain;
  secondaryDomains: SkillDomain[];
  estimatedMinutes: number;
  usesAI: boolean;
  paradigm: string;
  briefing: string;
}

export type ConfidenceTier = "uncalibrated" | "snapshot" | "emerging" | "verified";

export interface DomainLongitudinalStat {
  domain: SkillDomain;
  label: string;
  weightedMean: number;
  latestScore: number;
  firstScore: number;
  bestScore: number;
  trendDelta: number;
  stdDev: number;
  sampleCount: number;
  stabilityLabel: "Single run" | "Rock-solid" | "Consistent" | "Variable";
}

export interface RealLifePrediction {
  scenario: string;
  likelihoodLabel: string;
  prediction: string;
  confidence: "Preliminary" | "Emerging" | "High confidence";
  backingMetric: string;
  primaryDomain: SkillDomain;
}

export interface RecurringWeakness {
  id: WeaknessFlagId;
  title: string;
  domain: SkillDomain;
  occurrences: number;
  totalRelevantRuns: number;
  latestEvidence: string;
}

export interface LongitudinalProfile {
  totalGauntletRuns: number;
  totalArenaDrills: number;
  totalEvaluations: number;
  confidenceTier: ConfidenceTier;
  confidenceTitle: string;
  confidenceNote: string;
  consistencyIndex: number;
  meanCoreScores: Record<CoreSkillDomain, number>;
  coreStats: DomainLongitudinalStat[];
  arenaStats: DomainLongitudinalStat[];
  recurringWeaknesses: RecurringWeakness[];
  realLifePredictions: RealLifePrediction[];
  growthSummary: {
    hasComparison: boolean;
    calibrationDelta: number;
    strongestGain: { domain: CoreSkillDomain; label: string; delta: number } | null;
    biggestDip: { domain: CoreSkillDomain; label: string; delta: number } | null;
  };
}
