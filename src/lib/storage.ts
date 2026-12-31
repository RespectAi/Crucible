import type {
  ArenaSkillDomain,
  ContestantProfile,
  CoreSkillDomain,
  StrengthDossier,
  TrialResult,
} from "./types";
import { ARENA_DOMAINS, CORE_DOMAINS } from "./types";

const STORAGE_KEY = "crucible_profile_v1";

export function createDefaultProfile(handle = "Contestant"): ContestantProfile {
  return {
    handle,
    createdAt: Date.now(),
    soundEnabled: true,
    gauntletRuns: [],
    arenaHistory: [],
    bestCoreScores: {},
    bestArenaScores: {},
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

export function loadProfile(): ContestantProfile {
  if (typeof window === "undefined") {
    return createDefaultProfile();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<ContestantProfile>;
    return {
      ...createDefaultProfile(parsed.handle || "Contestant"),
      ...parsed,
      gauntletRuns: Array.isArray(parsed.gauntletRuns) ? parsed.gauntletRuns : [],
      arenaHistory: Array.isArray(parsed.arenaHistory) ? parsed.arenaHistory : [],
      bestCoreScores: isPlainObject(parsed.bestCoreScores)
        ? (parsed.bestCoreScores as Partial<Record<CoreSkillDomain, number>>)
        : {},
      bestArenaScores: isPlainObject(parsed.bestArenaScores)
        ? (parsed.bestArenaScores as Partial<Record<ArenaSkillDomain, number>>)
        : {},
    };
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile: ContestantProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function updateContestantHandle(handle: string): ContestantProfile {
  const profile = loadProfile();
  const clean = handle.trim().slice(0, 28) || "Contestant";
  const next: ContestantProfile = { ...profile, handle: clean };
  saveProfile(next);
  return next;
}

export function setSoundPreference(enabled: boolean): ContestantProfile {
  const profile = loadProfile();
  const next: ContestantProfile = { ...profile, soundEnabled: enabled };
  saveProfile(next);
  return next;
}

function compactOlderDossier(run: StrengthDossier, index: number): StrengthDossier {
  if (index < 5) return run;
  return {
    ...run,
    trialResults: (run.trialResults ?? []).map((tr) => ({
      ...tr,
      telemetry: [],
    })),
  };
}

function compactOlderArenaResult(result: TrialResult, index: number): TrialResult {
  if (index < 10) return result;
  return {
    ...result,
    telemetry: [],
  };
}

export function recordGauntletRun(dossier: StrengthDossier): ContestantProfile {
  const profile = loadProfile();
  const bestCoreScores = { ...profile.bestCoreScores };
  const bestArenaScores = { ...profile.bestArenaScores };
  for (const domain of CORE_DOMAINS) {
    const prev = bestCoreScores[domain] ?? 0;
    bestCoreScores[domain] = Math.max(prev, dossier.coreScores[domain]);
  }
  for (const domain of ARENA_DOMAINS) {
    const score = dossier.arenaScores[domain];
    if (typeof score === "number") {
      bestArenaScores[domain] = Math.max(bestArenaScores[domain] ?? 0, score);
    }
  }

  const nextRuns = [dossier, ...profile.gauntletRuns]
    .slice(0, 25)
    .map((run, idx) => compactOlderDossier(run, idx));

  const next: ContestantProfile = {
    ...profile,
    handle: dossier.contestantHandle || profile.handle,
    gauntletRuns: nextRuns,
    bestCoreScores,
    bestArenaScores,
  };
  saveProfile(next);
  return next;
}

export function recordArenaResult(result: TrialResult): ContestantProfile {
  const profile = loadProfile();
  const bestArenaScores = { ...profile.bestArenaScores };
  const bestCoreScores = { ...profile.bestCoreScores };

  if ((ARENA_DOMAINS as string[]).includes(result.primaryDomain)) {
    const dom = result.primaryDomain as ArenaSkillDomain;
    bestArenaScores[dom] = Math.max(bestArenaScores[dom] ?? 0, result.rawScore);
  } else if ((CORE_DOMAINS as string[]).includes(result.primaryDomain)) {
    const dom = result.primaryDomain as CoreSkillDomain;
    bestCoreScores[dom] = Math.max(bestCoreScores[dom] ?? 0, result.rawScore);
  }

  // Also refresh latest dossier's arenaScores if one exists
  const gauntletRuns = profile.gauntletRuns.map((run, idx) => {
    if (idx !== 0) return run;
    if ((ARENA_DOMAINS as string[]).includes(result.primaryDomain)) {
      const dom = result.primaryDomain as ArenaSkillDomain;
      return {
        ...run,
        arenaScores: {
          ...run.arenaScores,
          [dom]: Math.max(run.arenaScores[dom] ?? 0, result.rawScore),
        },
      };
    }
    return run;
  });

  const nextArena = [result, ...profile.arenaHistory]
    .slice(0, 80)
    .map((entry, idx) => compactOlderArenaResult(entry, idx));

  const next: ContestantProfile = {
    ...profile,
    arenaHistory: nextArena,
    bestArenaScores,
    bestCoreScores,
    gauntletRuns,
  };
  saveProfile(next);
  return next;
}

export function exportProfileJson(profile: ContestantProfile): string {
  return JSON.stringify(profile, null, 2);
}

function isValidDossier(raw: unknown): raw is StrengthDossier {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as Partial<StrengthDossier>;
  if (typeof d.runId !== "string" || !d.runId) return false;
  if (typeof d.createdAt !== "number" || !Number.isFinite(d.createdAt)) return false;
  if (!d.archetype || typeof d.archetype.title !== "string") return false;
  if (!d.coreScores || typeof d.coreScores !== "object") return false;
  for (const dom of CORE_DOMAINS) {
    const val = (d.coreScores as Record<string, unknown>)[dom];
    if (typeof val !== "number" || !Number.isFinite(val)) return false;
  }
  if (!d.calibration || !d.calibration.ratings || typeof d.calibration.ratings !== "object") {
    return false;
  }
  for (const dom of CORE_DOMAINS) {
    const val = (d.calibration.ratings as Record<string, unknown>)[dom];
    if (typeof val !== "number" || !Number.isFinite(val)) return false;
  }
  if (d.trialResults !== undefined && !Array.isArray(d.trialResults)) return false;
  return true;
}

function isValidArenaResult(raw: unknown): raw is TrialResult {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Partial<TrialResult>;
  if (typeof r.trialId !== "string" || !r.trialId) return false;
  if (typeof r.primaryDomain !== "string" || !r.primaryDomain) return false;
  if (typeof r.rawScore !== "number" || !Number.isFinite(r.rawScore)) return false;
  return true;
}

export function importProfileJson(raw: string): ContestantProfile | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ContestantProfile>;
    if (!parsed || typeof parsed.handle !== "string" || !parsed.handle.trim()) return null;

    if (parsed.gauntletRuns !== undefined && !Array.isArray(parsed.gauntletRuns)) return null;
    if (parsed.arenaHistory !== undefined && !Array.isArray(parsed.arenaHistory)) return null;

    const rawRuns = Array.isArray(parsed.gauntletRuns) ? parsed.gauntletRuns : [];
    const rawArena = Array.isArray(parsed.arenaHistory) ? parsed.arenaHistory : [];

    // Reject if any run or arena entry is structurally malformed
    if (rawRuns.some((r) => !isValidDossier(r))) return null;
    if (rawArena.some((a) => !isValidArenaResult(a))) return null;

    const merged: ContestantProfile = {
      ...createDefaultProfile(parsed.handle.trim().slice(0, 28)),
      ...parsed,
      handle: parsed.handle.trim().slice(0, 28),
      gauntletRuns: rawRuns.slice(0, 25),
      arenaHistory: rawArena.slice(0, 80),
      bestCoreScores: isPlainObject(parsed.bestCoreScores)
        ? (parsed.bestCoreScores as Partial<Record<CoreSkillDomain, number>>)
        : {},
      bestArenaScores: isPlainObject(parsed.bestArenaScores)
        ? (parsed.bestArenaScores as Partial<Record<ArenaSkillDomain, number>>)
        : {},
    };
    saveProfile(merged);
    return merged;
  } catch {
    return null;
  }
}
