import type { ChallengeParams } from "./challenge";
import type { CastMember, SelfCalibration, TrialResult } from "./types";

const ACTIVE_SESSION_KEY = "crucible_active_season_v1";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ActiveGauntletSession {
  version: 1;
  sessionId: string;
  savedAt: number;
  expiresAt: number;
  stage: "cast" | "trial" | "interstitial";
  handle: string;
  seasonSeed: string;
  seasonFormat: "standard" | "pro";
  calibration: SelfCalibration;
  cast: CastMember[];
  trialIndex: number;
  results: TrialResult[];
  challengeInfo?: ChallengeParams | null;
}

function isValidSession(raw: unknown): raw is ActiveGauntletSession {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as Partial<ActiveGauntletSession>;
  if (s.version !== 1) return false;
  if (typeof s.sessionId !== "string" || !s.sessionId) return false;
  if (typeof s.seasonSeed !== "string" || !s.seasonSeed) return false;
  if (s.seasonFormat !== "standard" && s.seasonFormat !== "pro") return false;
  if (s.stage !== "cast" && s.stage !== "trial" && s.stage !== "interstitial") return false;
  if (typeof s.savedAt !== "number" || typeof s.expiresAt !== "number") return false;
  const maxTrials = s.seasonFormat === "pro" ? 8 : 6;
  if (
    typeof s.trialIndex !== "number" ||
    !Number.isInteger(s.trialIndex) ||
    s.trialIndex < 0 ||
    s.trialIndex >= maxTrials
  ) {
    return false;
  }
  if (s.stage === "interstitial" && s.trialIndex >= maxTrials - 1) {
    return false;
  }
  if (!Array.isArray(s.cast) || s.cast.length === 0) return false;
  if (!Array.isArray(s.results)) return false;
  if (!s.calibration || typeof s.calibration.ratings !== "object") return false;
  return true;
}

export function saveActiveSeason(
  session: Omit<ActiveGauntletSession, "version" | "savedAt" | "expiresAt"> & {
    savedAt?: number;
    expiresAt?: number;
  }
): ActiveGauntletSession | null {
  if (typeof window === "undefined") return null;
  const now = session.savedAt ?? Date.now();
  const payload: ActiveGauntletSession = {
    version: 1,
    sessionId: session.sessionId,
    savedAt: now,
    expiresAt: session.expiresAt ?? now + SESSION_TTL_MS,
    stage: session.stage,
    handle: session.handle,
    seasonSeed: session.seasonSeed,
    seasonFormat: session.seasonFormat,
    calibration: session.calibration,
    cast: session.cast,
    trialIndex: session.trialIndex,
    results: session.results,
    ...(session.challengeInfo !== undefined ? { challengeInfo: session.challengeInfo } : {}),
  };
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadActiveSeason(now = Date.now()): ActiveGauntletSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSession(parsed)) {
      window.localStorage.removeItem(ACTIVE_SESSION_KEY);
      return null;
    }
    if (now > parsed.expiresAt) {
      window.localStorage.removeItem(ACTIVE_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    try {
      window.localStorage.removeItem(ACTIVE_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
}

export function clearActiveSeason(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}
