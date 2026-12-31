import {
  CORE_DOMAINS,
  type CastMember,
  type CoreSkillDomain,
  type WeaknessSignal,
} from "../types";

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: 400 };

export type CastTurnMode = "deadlock" | "elimination" | "negotiation" | "double-agent";
export type EvaluateMode = "creativity" | "leadership" | "elimination" | "deception";
export type DossierChatSpeaker = "analyst" | "kira" | "devon" | "amara" | "toby";

export interface ValidatedCastTurnBody {
  mode: CastTurnMode;
  scenarioTitle: string;
  scenarioContext: string;
  playerHandle: string;
  playerMessage: string;
  turnNumber: number;
  cast: CastMember[];
  history: Array<{ speaker: string; message: string }>;
  negotiationOfferPct?: number;
  rivalWalkawayPct?: number;
  currentPool?: number;
  scapegoatId?: string;
  interrogatorId?: string;
}

export interface ValidatedEvaluateBody {
  mode: EvaluateMode;
  promptTitle: string;
  promptContext: string;
  constraints?: string[];
  submission: string;
}

export interface ValidatedDebriefBody {
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  calibrationDeltas: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  weaknessSignals: WeaknessSignal[];
  cast: CastMember[];
  highlights: string[];
  playerReceipts?: string[];
  calibrationHonor?: {
    accuracyPercent: number;
    honorTitle: string;
    biasProfile: string;
    verdictNote?: string;
  };
}

export interface ValidatedConfessionalBody {
  trialId: string;
  trialTitle: string;
  playerHandle: string;
  rawScore: number;
  highlights: string[];
  weaknessNotes: string[];
  cast: CastMember[];
}

export interface ValidatedDossierChatBody {
  targetSpeaker: DossierChatSpeaker;
  playerQuestion: string;
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  receipts: string[];
  cast: CastMember[];
  history: Array<{ speaker: string; message: string }>;
}

const CAST_TURN_MODES = new Set<CastTurnMode>([
  "deadlock",
  "elimination",
  "negotiation",
  "double-agent",
]);

const EVALUATE_MODES = new Set<EvaluateMode>([
  "creativity",
  "leadership",
  "elimination",
  "deception",
]);

const DOSSIER_SPEAKERS = new Set<DossierChatSpeaker>([
  "analyst",
  "kira",
  "devon",
  "amara",
  "toby",
]);

const VALID_SPECIALTIES = new Set<CastMember["specialty"]>([
  "systems",
  "logistics",
  "morale",
  "strategy",
]);

const CORE_DOMAIN_SET = new Set<string>(CORE_DOMAINS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown, maxLen: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function clampFiniteInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isCoreDomain(value: unknown): value is CoreSkillDomain {
  return typeof value === "string" && CORE_DOMAIN_SET.has(value);
}

function sanitizeCastMember(raw: unknown): CastMember | null {
  if (!isRecord(raw)) return null;
  const id = cleanString(raw.id, 32);
  const name = cleanString(raw.name, 64);
  if (!id || !name) return null;

  const specialtyRaw = cleanString(raw.specialty, 20, "strategy");
  const specialty = VALID_SPECIALTIES.has(specialtyRaw as CastMember["specialty"])
    ? (specialtyRaw as CastMember["specialty"])
    : "strategy";

  const memoryNotes = Array.isArray(raw.memoryNotes)
    ? raw.memoryNotes
        .filter((n): n is string => typeof n === "string")
        .map((n) => n.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  return {
    id,
    name,
    initials: cleanString(raw.initials, 4, name.slice(0, 2).toUpperCase()),
    roleTitle: cleanString(raw.roleTitle, 64, "Competitor"),
    personality: cleanString(raw.personality, 240, "Composed and analytical."),
    specialty,
    trust: clampFiniteInt(raw.trust, 0, 100, 50),
    threat: clampFiniteInt(raw.threat, 0, 100, 50),
    hiddenAgenda: cleanString(raw.hiddenAgenda, 240, "Reach the final vote."),
    targetingPlayer: Boolean(raw.targetingPlayer),
    memoryNotes,
    voiceCadence: cleanString(raw.voiceCadence, 240) || undefined,
    stanceLabel: cleanString(raw.stanceLabel, 32) || undefined,
  };
}

function sanitizeCastList(raw: unknown): CastMember[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const list: CastMember[] = [];
  for (const item of raw.slice(0, 4)) {
    const member = sanitizeCastMember(item);
    if (member) list.push(member);
  }
  return list.length > 0 ? list : null;
}

function sanitizeHistory(
  raw: unknown,
  maxEntries = 12,
  maxMsgLen = 600
): Array<{ speaker: string; message: string }> {
  if (!Array.isArray(raw)) return [];
  const entries: Array<{ speaker: string; message: string }> = [];
  for (const item of raw.slice(-maxEntries)) {
    if (!isRecord(item)) continue;
    const speaker = cleanString(item.speaker, 64);
    const message = cleanString(item.message, maxMsgLen);
    if (speaker && message) {
      entries.push({ speaker, message });
    }
  }
  return entries;
}

function sanitizeCoreScores(
  raw: unknown
): Record<CoreSkillDomain, number> | null {
  if (!isRecord(raw)) return null;
  const scores = {} as Record<CoreSkillDomain, number>;
  for (const domain of CORE_DOMAINS) {
    const val = raw[domain];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      return null;
    }
    scores[domain] = Math.max(0, Math.min(100, Math.round(val)));
  }
  return scores;
}

export async function parseJsonBodyWithLimit(
  request: Request,
  maxBytes = 32768
): Promise<ValidationResult<unknown>> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        error: "Request body exceeds maximum allowed size.",
        status: 400,
      };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      error: "Unable to read request body.",
      status: 400,
    };
  }

  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      error: "Request body exceeds maximum allowed size.",
      status: 400,
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      error: "Malformed JSON payload.",
      status: 400,
    };
  }
}

export function validateCastTurnBody(
  raw: unknown
): ValidationResult<ValidatedCastTurnBody> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object.", status: 400 };
  }

  const mode = raw.mode;
  if (typeof mode !== "string" || !CAST_TURN_MODES.has(mode as CastTurnMode)) {
    return { ok: false, error: "Invalid cast turn mode.", status: 400 };
  }

  const playerMessage = cleanString(raw.playerMessage, 1200);
  if (playerMessage.length < 1) {
    return { ok: false, error: "playerMessage must be a non-empty string.", status: 400 };
  }

  const cast = sanitizeCastList(raw.cast);
  if (!cast) {
    return { ok: false, error: "cast must contain 1 to 4 valid cast members.", status: 400 };
  }

  const castIds = new Set(cast.map((c) => c.id));

  let scapegoatId: string | undefined;
  if (raw.scapegoatId !== undefined && raw.scapegoatId !== null && raw.scapegoatId !== "") {
    if (typeof raw.scapegoatId !== "string" || !castIds.has(raw.scapegoatId)) {
      return {
        ok: false,
        error: "scapegoatId must match a cast member in cast.",
        status: 400,
      };
    }
    scapegoatId = raw.scapegoatId;
  }

  let interrogatorId: string | undefined;
  if (
    raw.interrogatorId !== undefined &&
    raw.interrogatorId !== null &&
    raw.interrogatorId !== ""
  ) {
    if (typeof raw.interrogatorId !== "string" || !castIds.has(raw.interrogatorId)) {
      return {
        ok: false,
        error: "interrogatorId must match a cast member in cast.",
        status: 400,
      };
    }
    interrogatorId = raw.interrogatorId;
  }

  const rivalWalkawayPct =
    raw.rivalWalkawayPct !== undefined
      ? clampFiniteInt(raw.rivalWalkawayPct, 25, 65, 42)
      : undefined;

  const negotiationOfferPct =
    raw.negotiationOfferPct !== undefined
      ? clampFiniteInt(raw.negotiationOfferPct, 10, 90, 50)
      : undefined;

  const currentPool =
    raw.currentPool !== undefined
      ? clampFiniteInt(raw.currentPool, 0, 10_000_000, 100_000)
      : undefined;

  return {
    ok: true,
    data: {
      mode: mode as CastTurnMode,
      scenarioTitle: cleanString(raw.scenarioTitle, 120, "Live Trial"),
      scenarioContext: cleanString(raw.scenarioContext, 1500),
      playerHandle: cleanString(raw.playerHandle, 28, "Contestant"),
      playerMessage,
      turnNumber: clampFiniteInt(raw.turnNumber, 1, 10, 1),
      cast,
      history: sanitizeHistory(raw.history, 12, 600),
      negotiationOfferPct,
      rivalWalkawayPct,
      currentPool,
      scapegoatId,
      interrogatorId,
    },
  };
}

export function validateEvaluateBody(
  raw: unknown
): ValidationResult<ValidatedEvaluateBody> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object.", status: 400 };
  }

  const mode = raw.mode;
  if (typeof mode !== "string" || !EVALUATE_MODES.has(mode as EvaluateMode)) {
    return { ok: false, error: "Invalid evaluation mode.", status: 400 };
  }

  const submission = cleanString(raw.submission, 3500);
  if (submission.length < 1) {
    return { ok: false, error: "submission must be a non-empty string.", status: 400 };
  }

  let constraints: string[] | undefined;
  if (Array.isArray(raw.constraints)) {
    const cleaned = raw.constraints
      .filter((c): c is string => typeof c === "string")
      .map((c) => c.trim().slice(0, 240))
      .filter(Boolean)
      .slice(0, 6);
    if (cleaned.length > 0) {
      constraints = cleaned;
    }
  }

  return {
    ok: true,
    data: {
      mode: mode as EvaluateMode,
      promptTitle: cleanString(raw.promptTitle, 160, "Trial Assessment"),
      promptContext: cleanString(raw.promptContext, 2000),
      constraints,
      submission,
    },
  };
}

export function validateDebriefBody(
  raw: unknown
): ValidationResult<ValidatedDebriefBody> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object.", status: 400 };
  }

  const coreScores = sanitizeCoreScores(raw.coreScores);
  if (!coreScores) {
    return {
      ok: false,
      error: "coreScores must contain finite numeric scores for all 6 core domains.",
      status: 400,
    };
  }

  const cast = sanitizeCastList(raw.cast);
  if (!cast) {
    return { ok: false, error: "cast must contain 1 to 4 valid cast members.", status: 400 };
  }

  const calibrationDeltas = {} as Record<CoreSkillDomain, number>;
  const rawDeltas = isRecord(raw.calibrationDeltas) ? raw.calibrationDeltas : {};
  for (const domain of CORE_DOMAINS) {
    calibrationDeltas[domain] = clampFiniteInt(rawDeltas[domain], -100, 100, 0);
  }

  const sortedDomains = [...CORE_DOMAINS].sort(
    (a, b) => coreScores[b] - coreScores[a]
  );
  const dominantDomain = isCoreDomain(raw.dominantDomain)
    ? raw.dominantDomain
    : sortedDomains[0];
  const weakestDomain = isCoreDomain(raw.weakestDomain)
    ? raw.weakestDomain
    : sortedDomains[sortedDomains.length - 1];

  const weaknessSignals: WeaknessSignal[] = [];
  if (Array.isArray(raw.weaknessSignals)) {
    for (const item of raw.weaknessSignals.slice(0, 12)) {
      if (!isRecord(item)) continue;
      const title = cleanString(item.title, 120);
      const evidence = cleanString(item.evidence, 280);
      if (!title || !evidence) continue;
      weaknessSignals.push({
        id: cleanString(item.id, 48, "social_misread") as WeaknessSignal["id"],
        domain: isCoreDomain(item.domain) ? item.domain : weakestDomain,
        title,
        severity: item.severity === "high" ? "high" : "moderate",
        evidence,
        trialId: cleanString(item.trialId, 48, "elimination-table") as WeaknessSignal["trialId"],
      });
    }
  }

  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights
        .filter((h): h is string => typeof h === "string")
        .map((h) => h.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  let playerReceipts: string[] | undefined;
  if (Array.isArray(raw.playerReceipts)) {
    const cleaned = raw.playerReceipts
      .map((item) => {
        if (typeof item === "string") return item.trim().slice(0, 240);
        if (isRecord(item)) {
          const headline = cleanString(item.headline, 100);
          const detail = cleanString(item.detail, 140);
          return [headline, detail].filter(Boolean).join(": ").slice(0, 240);
        }
        return "";
      })
      .filter(Boolean)
      .slice(0, 12);
    if (cleaned.length > 0) playerReceipts = cleaned;
  }

  let calibrationHonor: ValidatedDebriefBody["calibrationHonor"];
  if (isRecord(raw.calibrationHonor)) {
    calibrationHonor = {
      accuracyPercent: clampFiniteInt(raw.calibrationHonor.accuracyPercent, 0, 100, 50),
      honorTitle: cleanString(raw.calibrationHonor.honorTitle, 80, "Calibrated"),
      biasProfile: cleanString(raw.calibrationHonor.biasProfile, 32, "mixed"),
      verdictNote: cleanString(raw.calibrationHonor.verdictNote, 240) || undefined,
    };
  }

  return {
    ok: true,
    data: {
      contestantHandle: cleanString(raw.contestantHandle, 28, "Contestant"),
      archetypeTitle: cleanString(raw.archetypeTitle, 80, "Competitor"),
      coreScores,
      calibrationDeltas,
      dominantDomain,
      weakestDomain,
      weaknessSignals,
      cast,
      highlights,
      playerReceipts,
      calibrationHonor,
    },
  };
}

export function validateConfessionalBody(
  raw: unknown
): ValidationResult<ValidatedConfessionalBody> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object.", status: 400 };
  }

  const trialId = cleanString(raw.trialId, 64);
  if (!trialId) {
    return { ok: false, error: "trialId is required.", status: 400 };
  }

  const cast = sanitizeCastList(raw.cast);
  if (!cast) {
    return { ok: false, error: "cast must contain 1 to 4 valid cast members.", status: 400 };
  }

  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights
        .filter((h): h is string => typeof h === "string")
        .map((h) => h.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const weaknessNotes = Array.isArray(raw.weaknessNotes)
    ? raw.weaknessNotes
        .filter((w): w is string => typeof w === "string")
        .map((w) => w.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  return {
    ok: true,
    data: {
      trialId,
      trialTitle: cleanString(raw.trialTitle, 120, trialId),
      playerHandle: cleanString(raw.playerHandle, 28, "Contestant"),
      rawScore: clampFiniteInt(raw.rawScore, 0, 100, 50),
      highlights,
      weaknessNotes,
      cast,
    },
  };
}

export function validateDossierChatBody(
  raw: unknown
): ValidationResult<ValidatedDossierChatBody> {
  if (!isRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object.", status: 400 };
  }

  const targetSpeaker = raw.targetSpeaker;
  if (
    typeof targetSpeaker !== "string" ||
    !DOSSIER_SPEAKERS.has(targetSpeaker as DossierChatSpeaker)
  ) {
    return {
      ok: false,
      error: "targetSpeaker must be one of analyst, kira, devon, amara, or toby.",
      status: 400,
    };
  }

  const playerQuestion = cleanString(raw.playerQuestion, 800);
  if (playerQuestion.length < 1) {
    return { ok: false, error: "playerQuestion must be a non-empty string.", status: 400 };
  }

  const coreScores = sanitizeCoreScores(raw.coreScores);
  if (!coreScores) {
    return {
      ok: false,
      error: "coreScores must contain finite numeric scores for all 6 core domains.",
      status: 400,
    };
  }

  const sortedDomains = [...CORE_DOMAINS].sort(
    (a, b) => coreScores[b] - coreScores[a]
  );
  const dominantDomain = isCoreDomain(raw.dominantDomain)
    ? raw.dominantDomain
    : sortedDomains[0];
  const weakestDomain = isCoreDomain(raw.weakestDomain)
    ? raw.weakestDomain
    : sortedDomains[sortedDomains.length - 1];

  const receipts = Array.isArray(raw.receipts)
    ? raw.receipts
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const cast = sanitizeCastList(raw.cast) ?? [];

  return {
    ok: true,
    data: {
      targetSpeaker: targetSpeaker as DossierChatSpeaker,
      playerQuestion,
      contestantHandle: cleanString(raw.contestantHandle, 28, "Contestant"),
      archetypeTitle: cleanString(raw.archetypeTitle, 80, "Competitor"),
      coreScores,
      dominantDomain,
      weakestDomain,
      receipts,
      cast,
      history: sanitizeHistory(raw.history, 10, 500),
    },
  };
}
