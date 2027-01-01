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
  | "defensive_overexplaining"
  | "framing_bias"
  | "inhibitory_false_alarm"
  | "afk_disengagement"
  | "prompt_gaming";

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

export interface CastStructuredReceipt {
  trialId: TrialId;
  tag: string;
  summary: string;
  playerQuote?: string;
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
  voiceCadence?: string;
  stanceLabel?: string;
  structuredReceipts?: CastStructuredReceipt[];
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
  spearmanRho?: number; // -1 to 1 rank correlation between predicted and actual domains
  selfInsightLabel?: string;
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

export type StressSignatureId =
  | "choke_speedup"
  | "freeze_lock"
  | "tilt_cascade"
  | "clutch_sharpen"
  | "steady_baseline";

export interface StressSignature {
  id: StressSignatureId;
  title: string;
  headline: string;
  evidence: string;
  countermeasure: string;
}

export interface CounterfactualBlunder {
  trialId: TrialId;
  trialTitle: string;
  domain: SkillDomain;
  momentLabel: string;
  whatHappened: string;
  estimatedPointCost: number;
}

export interface CognitiveStylePoint {
  speedIndex: number; // 0 (deliberate/slow) -> 100 (rapid)
  precisionIndex: number; // 0 -> 100
  integrityIndex: number; // 0 (opportunistic) -> 100 (prosocial)
  quadrantLabel: string;
  covertFluencyNote?: string;
  breakingPointTier?: number | null;
}

export interface ForensicReport {
  stressSignature: StressSignature;
  blunders: CounterfactualBlunder[];
  cognitiveStyle: CognitiveStylePoint;
}

export interface ChallengerMeta {
  handle: string;
  seed: string;
  coreScores?: Partial<Record<CoreSkillDomain, number>>;
  averageScore?: number;
}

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
  castSnapshot?: CastMember[];
  forensics?: ForensicReport;
  challengerMeta?: ChallengerMeta;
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
  sem?: number;
  ciLow?: number;
  ciHigh?: number;
}

export interface ClearedWeakness {
  id: WeaknessFlagId;
  title: string;
  domain: SkillDomain;
  trialId: TrialId;
  priorOccurrences: number;
  cleanStreak: number;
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
  consistencyPending?: boolean;
  meanCoreScores: Record<CoreSkillDomain, number>;
  coreStats: DomainLongitudinalStat[];
  arenaStats: DomainLongitudinalStat[];
  recurringWeaknesses: RecurringWeakness[];
  clearedWeaknesses?: ClearedWeakness[];
  realLifePredictions: RealLifePrediction[];
  growthSummary: {
    hasComparison: boolean;
    calibrationDelta: number;
    strongestGain: { domain: CoreSkillDomain; label: string; delta: number } | null;
    biggestDip: { domain: CoreSkillDomain; label: string; delta: number } | null;
  };
}
