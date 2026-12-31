import { CORE_DOMAINS, type CoreSkillDomain, type TrialId, type WeaknessFlagId } from "./types";

export interface ChallengeParams {
  seed: string | null;
  challengerHandle: string | null;
  challengerScore: number | null;
  format: "standard" | "pro" | null;
  challengerCoreScores?: Partial<Record<CoreSkillDomain, number>>;
  focusWeakness: WeaknessFlagId | null;
}

const VALID_WEAKNESS_FLAGS = new Set<WeaknessFlagId>([
  "redzone_collapse",
  "panic_clicking",
  "perseverative_rigidity",
  "slow_rule_detection",
  "impulsive_guessing",
  "loss_aversion_freeze",
  "reckless_overreach",
  "unfocused_delegation",
  "social_misread",
  "overconfidence_blindspot",
  "impatience_crack",
  "detail_miss",
  "cover_blown",
  "weak_misdirection",
  "post_error_tilt",
  "decision_hesitation",
  "defensive_overexplaining",
  "framing_bias",
  "inhibitory_false_alarm",
  "afk_disengagement",
  "prompt_gaming",
]);

function sanitizeSeed(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length < 4 || trimmed.length > 48) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeHandle(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, "").trim().slice(0, 28);
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeScore(raw: string | null): number | null {
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded < 0 || rounded > 100) return null;
  return rounded;
}

function parseCoreScoreVector(raw: string | null): Partial<Record<CoreSkillDomain, number>> | undefined {
  if (!raw) return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== CORE_DOMAINS.length) return undefined;
  if (parts.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) return undefined;
  const result: Partial<Record<CoreSkillDomain, number>> = {};
  CORE_DOMAINS.forEach((dom, idx) => {
    result[dom] = Math.round(parts[idx]);
  });
  return result;
}

export function parseChallengeParams(
  searchParams: URLSearchParams | Record<string, string | string[] | undefined>
): ChallengeParams {
  const get = (key: string): string | null => {
    if (searchParams instanceof URLSearchParams) {
      return searchParams.get(key);
    }
    const v = searchParams[key];
    if (Array.isArray(v)) return v[0] ?? null;
    return typeof v === "string" ? v : null;
  };

  const seed = sanitizeSeed(get("seed"));
  const challengerHandle = sanitizeHandle(get("from"));
  const challengerScore = sanitizeScore(get("score"));
  const rawFormat = get("format");
  const format = rawFormat === "pro" ? "pro" : rawFormat === "standard" ? "standard" : null;
  const challengerCoreScores = parseCoreScoreVector(get("scores"));

  const rawFocus = get("focus");
  const focusWeakness =
    rawFocus && VALID_WEAKNESS_FLAGS.has(rawFocus as WeaknessFlagId)
      ? (rawFocus as WeaknessFlagId)
      : null;

  return {
    seed,
    challengerHandle,
    challengerScore,
    format,
    challengerCoreScores,
    focusWeakness,
  };
}

export function buildArenaDuelUrl(params: {
  origin: string;
  trialId: TrialId;
  seed: string;
  handle: string;
  score: number;
}): string {
  const url = new URL(`/arena/${params.trialId}`, params.origin);
  url.searchParams.set("seed", params.seed);
  url.searchParams.set("from", params.handle.trim().slice(0, 28) || "Contestant");
  url.searchParams.set("score", String(Math.max(0, Math.min(100, Math.round(params.score)))));
  return url.toString();
}

export function buildGauntletDuelUrl(params: {
  origin: string;
  seed: string;
  format: "standard" | "pro";
  handle: string;
  coreScores: Record<CoreSkillDomain, number>;
}): string {
  const url = new URL("/gauntlet", params.origin);
  url.searchParams.set("seed", params.seed);
  url.searchParams.set("format", params.format);
  url.searchParams.set("from", params.handle.trim().slice(0, 28) || "Contestant");
  const values = CORE_DOMAINS.map((d) => Math.max(0, Math.min(100, Math.round(params.coreScores[d]))));
  const avg = Math.round(values.reduce((s, v) => s + v, 0) / values.length);
  url.searchParams.set("score", String(avg));
  url.searchParams.set("scores", values.join(","));
  return url.toString();
}
