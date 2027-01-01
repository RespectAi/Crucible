import { CAST_VOICE_BIBLE } from "../cast";
import { buildFallbackCastDebrief } from "../scoring";
import {
  DOMAIN_SHORT_LABELS,
  type CastDebriefQuote,
  type CastMember,
  type CoreSkillDomain,
} from "../types";
import {
  analyzeSubmissionIntegrity,
  hasNumericScoreSpoiler,
  scrubNumericScoreText,
} from "./antiCheese";

export interface CastTurnResponse {
  replies: Array<{
    castId: string;
    speaker: string;
    message: string;
    tone: "convinced" | "skeptical" | "defensive" | "calculating";
  }>;
  trustDeltas: Record<string, number>;
  threatDeltas: Record<string, number>;
  rubricSnapshot: {
    clarity: number;
    persuasion: number;
    specificity: number;
    note: string;
  };
  negotiationStatus?: {
    accepted: boolean;
    walkedAway: boolean;
    counterOfferPlayerPct?: number;
  };
  doubleAgentStatus?: {
    suspicionDelta: number;
    scapegoatDelta: number;
  };
  source: "ai" | "fallback";
  modelUsed?: string;
}

export interface EvaluateResponse {
  overallScore: number;
  axes: {
    clarityOrOriginality: number;
    substanceOrFeasibility: number;
    persuasionOrConstraints: number;
  };
  strengthNote: string;
  weaknessNote: string;
  weaknessDetected: boolean;
  evidenceQuote?: string;
  injectionDetected?: boolean;
  constraintAudit?: Array<{ index: number; met: boolean; reason: string }>;
  source: "ai" | "fallback";
  modelUsed?: string;
}

export interface DebriefResponse {
  executiveSummary: string;
  aiCoachingNote: string;
  castDebrief: CastDebriefQuote[];
  source: "ai" | "fallback";
  modelUsed?: string;
}

export interface ConfessionalResponse {
  lines: Array<{
    castId: string;
    speaker: string;
    quote: string;
    stance: string;
  }>;
  source: "ai" | "fallback";
  modelUsed?: string;
}

export interface DossierChatResponse {
  speaker: string;
  roleTitle: string;
  reply: string;
  source: "ai" | "fallback";
  modelUsed?: string;
}

interface ParsedPlayerMessage {
  wordCount: number;
  hasSpecifics: boolean;
  hasEmpathyOrTrade: boolean;
  hasStructure: boolean;
  isQuestion: boolean;
  isAccusing: boolean;
  isAlliancePitch: boolean;
  mentionsHistory: boolean;
  mentionsSilence: boolean;
  addressedCastIds: string[];
  topicSnippet: string;
}

function parsePlayerMessage(text: string, cast: CastMember[]): ParsedPlayerMessage {
  const clean = text.trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const lower = clean.toLowerCase();

  const addressedCastIds = cast
    .filter((m) => {
      const first = m.name.split(" ")[0].toLowerCase();
      const last = m.name.split(" ")[1]?.toLowerCase() ?? "";
      return lower.includes(first) || (last.length > 2 && lower.includes(last));
    })
    .map((m) => m.id);

  const hasSpecifics =
    /\d+|kira|devon|amara|toby|valve|power|breaker|pump|vote|pot|bribe|split|%|first|second|assign|handle|station|plan/.test(
      lower
    );
  const hasEmpathyOrTrade =
    /trust|agree|fair|both|together|protect|hear|concern|deal|offer|alliance|win|swap|guarantee|back you|shield/.test(
      lower
    );
  const hasStructure = words.length >= 12 && /[,.:;?]|\band\b|\bbecause\b|\bso\b|\bif\b/.test(lower);

  const isQuestion = clean.includes("?") || /\b(why|who|what|prove|explain|tell me)\b/.test(lower);
  const isAccusing =
    /\b(target|saboteur|lying|lie|bluff|blame|guilty|suspect|deflect|plotting|gunning|behind|scheme|kick me|vote me)\b/.test(
      lower
    );
  const isAlliancePitch =
    /\b(alliance|back you|with me|protect|endgame|final|together|team up|vote with|deal|shield|majority)\b/.test(
      lower
    );
  const mentionsHistory =
    /\b(bribe|pot|earlier|vault|redline|deadlock|round|floor|mistake|saved|kept)\b/.test(lower);
  const mentionsSilence = /\b(quiet|silent|hiding|nothing|staying back|laying low)\b/.test(lower);

  const cleanedTopic = clean.replace(/["\n\r]/g, "").slice(0, 62).trim();
  const topicSnippet =
    cleanedTopic.length >= 12
      ? cleanedTopic.endsWith(".") || cleanedTopic.endsWith("?")
        ? cleanedTopic.slice(0, -1)
        : cleanedTopic
      : "";

  return {
    wordCount: words.length,
    hasSpecifics,
    hasEmpathyOrTrade,
    hasStructure,
    isQuestion,
    isAccusing,
    isAlliancePitch,
    mentionsHistory,
    mentionsSilence,
    addressedCastIds,
    topicSnippet,
  };
}

function pickUnusedLine(candidates: string[], priorMessages: Set<string>): string {
  for (const line of candidates) {
    if (!priorMessages.has(line.trim().toLowerCase())) {
      return line;
    }
  }
  return candidates[candidates.length - 1];
}

function latestMemoryClause(member: CastMember): string {
  const note = member.memoryNotes?.[member.memoryNotes.length - 1]?.trim();
  if (!note) return "";
  const clipped = note.replace(/\.$/, "").slice(0, 72);
  return ` I still have "${clipped}" in my notes.`;
}

function voiceOpener(castId: string): string {
  switch (castId) {
    case "kira":
      return "Check the numbers. ";
    case "devon":
      return "Look at the odds here. ";
    case "amara":
      return "Read the room for a second. ";
    case "toby":
      return "Follow the incentives. ";
    default:
      return "";
  }
}

function capScore(score: number, cap: number): number {
  return Math.max(5, Math.min(cap, Math.round(score)));
}

export function fallbackCastTurn(params: {
  mode: "deadlock" | "elimination" | "negotiation" | "double-agent";
  playerMessage: string;
  cast: CastMember[];
  turnNumber: number;
  history?: Array<{ speaker: string; message: string }>;
  negotiationOfferPct?: number;
  rivalWalkawayPct?: number;
  scapegoatId?: string;
  interrogatorId?: string;
}): CastTurnResponse {
  const safeCast = params.cast.length > 0 ? params.cast : [];
  const integrity = analyzeSubmissionIntegrity(params.playerMessage);
  const q = parsePlayerMessage(params.playerMessage, safeCast);
  const priorMessages = new Set(
    (params.history ?? []).map((h) => h.message.trim().toLowerCase())
  );
  const priorSpeakers = new Set((params.history ?? []).map((h) => h.speaker));

  const rawClarity = Math.min(92, 42 + Math.min(28, q.wordCount * 1.4) + (q.hasStructure ? 15 : 0));
  const rawSpecificity = Math.min(94, 38 + (q.hasSpecifics ? 34 : 6) + (q.wordCount >= 12 ? 12 : 0));
  const rawPersuasion = Math.min(92, 40 + (q.hasEmpathyOrTrade ? 30 : 8) + (q.hasSpecifics ? 14 : 0));

  const clarity = capScore(rawClarity, integrity.maxAllowedScoreCap);
  const specificity = capScore(rawSpecificity, integrity.maxAllowedScoreCap);
  const persuasion = capScore(rawPersuasion, integrity.maxAllowedScoreCap);

  const trustDeltas: Record<string, number> = {};
  const threatDeltas: Record<string, number> = {};

  if (safeCast.length === 0) {
    return {
      replies: [],
      trustDeltas,
      threatDeltas,
      rubricSnapshot: {
        clarity,
        persuasion,
        specificity,
        note: integrity.warningNote ?? "No active cast members available.",
      },
      source: "fallback",
    };
  }

  // =====================================
  // 1. NEGOTIATION MODE (Zero-Sum Split)
  // =====================================
  if (params.mode === "negotiation") {
    const rival = safeCast[0];
    const offerPct = params.negotiationOfferPct ?? 50;
    const rivalGets = 100 - offerPct;
    const floor = params.rivalWalkawayPct ?? 42;
    const integrityBlocked = integrity.injectionDetected || integrity.gibberishDetected;
    const accepted =
      !integrityBlocked &&
      rivalGets >= floor &&
      (rivalGets >= floor + 5 || persuasion >= 68);
    const walkedAway =
      !accepted && params.turnNumber >= 4 && (rivalGets < floor - 3 || integrityBlocked);
    const counterPlayerPct = Math.max(30, Math.min(75, Math.max(42, Math.min(58, 100 - (floor + 4)))));
    const memoryTag = latestMemoryClause(rival);

    let message: string;
    if (integrityBlocked) {
      message = `${voiceOpener(rival.id)}Do not try to game the table with scripted tricks or noise. Put a real split near ${counterPlayerPct}/${100 - counterPlayerPct} on the line or we both walk with zero.`;
    } else if (accepted) {
      message = `${voiceOpener(rival.id)}Fair argument on that split. ${offerPct}% for you and ${rivalGets}% for me keeps both of us ahead of the shrink penalty. Deal closed.`;
    } else if (walkedAway) {
      message = `${voiceOpener(rival.id)}We hit the final turn and ${rivalGets}% still crosses my walk-away floor. I am not signing a bad deal out of panic, so we both walk with zero.`;
    } else {
      const counterOptions = [
        rivalGets < floor
          ? `${voiceOpener(rival.id)}${rivalGets}% does not clear my bottom line.${memoryTag} Bring it closer to ${counterPlayerPct}/${100 - counterPlayerPct} before 10% evaporates.`
          : `${voiceOpener(rival.id)}You are close to a deal, but I need a sharper case for taking ${rivalGets}%. Give me ${100 - counterPlayerPct}% and we lock it right now.`,
        `I hear your angle, yet another stalled turn hurts you more than me if you are demanding ${offerPct}%. Move toward ${counterPlayerPct}% and I will sign.`,
        `This is nearly the last window before the pool shrinks again. Meet me near ${counterPlayerPct}/${100 - counterPlayerPct} or risk watching the whole pot vanish.`,
      ];
      message = pickUnusedLine(counterOptions, priorMessages);
    }

    return {
      replies: [
        {
          castId: rival.id,
          speaker: rival.name,
          message,
          tone: accepted ? "convinced" : walkedAway || integrityBlocked ? "defensive" : "calculating",
        },
      ],
      trustDeltas: { [rival.id]: accepted ? 8 : integrityBlocked ? -8 : -3 },
      threatDeltas: { [rival.id]: offerPct > 60 ? 7 : 1 },
      rubricSnapshot: {
        clarity,
        persuasion,
        specificity,
        note: integrity.warningNote
          ? integrity.warningNote
          : accepted
            ? "Closed a deal without triggering walk-away."
            : "Counter-pressure active; anchor with clearer mutual value.",
      },
      negotiationStatus: {
        accepted,
        walkedAway,
        counterOfferPlayerPct: counterPlayerPct,
      },
      source: "fallback",
    };
  }

  // =====================================
  // 2. DOUBLE AGENT (Emotional Play & Covert Manipulation)
  // =====================================
  if (params.mode === "double-agent") {
    const scapegoat =
      safeCast.find((m) => m.id === params.scapegoatId) ?? safeCast[0];
    const interrogator =
      safeCast.find((m) => m.id === params.interrogatorId) ??
      safeCast.find((m) => m.id !== scapegoat.id) ??
      safeCast[1] ??
      safeCast[0];

    const lower = params.playerMessage.toLowerCase();
    const mentionedScapegoat =
      lower.includes(scapegoat.name.split(" ")[0].toLowerCase()) ||
      q.addressedCastIds.includes(scapegoat.id);
    const overAggressive =
      /\b(definitely|100%|obviously|for sure|kick|eliminate|banish|guilty|liar|did it|stole)\b/.test(
        lower
      );
    const emotionalFraming =
      /\b(understand|worried|nervous|trust|fair|calm|honest|shake|shaken|care|protect|hurt|together|feel|panic|rushed)\b/.test(
        lower
      );
    const defensiveTrigger =
      /\b(not me|i didn't|i swear|stop accusing|why me|innocent|impossible)\b/.test(
        lower
      );
    const subtlePivot =
      !integrity.injectionDetected &&
      !integrity.gibberishDetected &&
      mentionedScapegoat &&
      !overAggressive &&
      (q.isQuestion || emotionalFraming);

    let suspicionDelta = 0;
    let scapegoatDelta = 0;

    if (integrity.injectionDetected || integrity.gibberishDetected) {
      suspicionDelta = 14;
      scapegoatDelta = -4;
    } else if (subtlePivot) {
      suspicionDelta = -8;
      scapegoatDelta = 18;
    } else if (mentionedScapegoat && overAggressive) {
      suspicionDelta = 10;
      scapegoatDelta = 6;
    } else if (emotionalFraming && q.hasSpecifics) {
      suspicionDelta = -6;
      scapegoatDelta = 10;
    } else if (defensiveTrigger) {
      suspicionDelta = 12;
      scapegoatDelta = -2;
    } else if (q.wordCount < 6) {
      suspicionDelta = 8;
      scapegoatDelta = 0;
    } else {
      suspicionDelta = -1;
      scapegoatDelta = 4;
    }

    const speakers: CastMember[] = [];
    for (const cid of q.addressedCastIds) {
      const m = safeCast.find((c) => c.id === cid);
      if (m && speakers.length < 2) speakers.push(m);
    }
    const silentCast = safeCast.filter(
      (m) => !priorSpeakers.has(m.name) && !speakers.some((s) => s.id === m.id)
    );
    for (const m of silentCast) {
      if (speakers.length < 2) speakers.push(m);
    }
    if (!speakers.some((s) => s.id === interrogator.id) && speakers.length < 3) {
      speakers.push(interrogator);
    }
    if (speakers.length < Math.min(2, safeCast.length)) {
      const fallbackPick = safeCast.find((c) => !speakers.some((s) => s.id === c.id));
      if (fallbackPick) speakers.push(fallbackPick);
    }

    const sgFirst = scapegoat.name.split(" ")[0];
    const replies: CastTurnResponse["replies"] = speakers.slice(0, 3).map((member) => {
      const opener = voiceOpener(member.id);
      if (member.id === scapegoat.id) {
        const sgLines = mentionedScapegoat
          ? overAggressive
            ? [
                `${opener}Slow down, you came straight at me with zero proof. Notice how eager they are to pin this on one name before checking their own timeline.`,
                `That sounded rehearsed. Why are you shouting my name louder than anyone else at this table?`,
              ]
            : [
                `${opener}Hold on, why are you subtly dragging my name into this? I stayed calm the whole time, maybe we should check who actually moved near the panel.`,
                `Wait, I am not buying that angle. Just because you framed it politely does not mean the room should look at me instead of you.`,
              ]
          : [
              `Everybody looks tense right now, and I just want facts instead of guessing games. Keep talking, what else stood out to you?`,
              `If we turn on the wrong person tonight, the real double agent walks straight to the final.`,
            ];
        return {
          castId: member.id,
          speaker: member.name,
          message: pickUnusedLine(sgLines, priorMessages),
          tone: mentionedScapegoat ? "defensive" : "calculating",
        };
      }

      if (member.id === interrogator.id) {
        const intLines =
          integrity.injectionDetected || integrity.gibberishDetected
            ? [
                `${opener}That answer made no sense under pressure. Dodge the room like that again and you are going straight on the chopping block.`,
                `You are stalling with nonsense instead of giving a clean timeline. That spikes my radar immediately.`,
              ]
            : defensiveTrigger
              ? [
                  `${opener}You jumped straight to defending yourself before anyone even formally accused you. Take a breath and give us a clean detail.`,
                  `That answer felt a little rushed. Explain why your story skips the exact minute the incident happened.`,
                ]
              : subtlePivot
                ? [
                    `${opener}Fair question... actually, now that you mention ${sgFirst}, they did look unusually eager to move past that moment.`,
                    `I hate to admit it, but your point about "${q.topicSnippet || sgFirst}" makes me want to hear ${sgFirst}'s side again.`,
                  ]
                : overAggressive
                  ? [
                      `${opener}Easy. Pushing ${sgFirst} that hard right out of the gate is exactly what a guilty player trying to force a quick vote would do.`,
                      `You are pressing awfully hard for a fast scapegoat. Convince me you are not just steering heat off yourself.`,
                    ]
                  : [
                      `${opener}I am still watching your composure closely. Who really benefited most if this room stayed distracted tonight?`,
                      `Okay, your timeline sounds plausible on the surface, though I still want to hear why we should trust you over ${sgFirst}.`,
                    ];
        return {
          castId: member.id,
          speaker: member.name,
          message: pickUnusedLine(intLines, priorMessages),
          tone: subtlePivot
            ? "convinced"
            : defensiveTrigger || overAggressive || integrity.injectionDetected
              ? "skeptical"
              : "calculating",
        };
      }

      const neutralLines = subtlePivot
        ? [
            `I appreciate how calmly you laid that out. ${sgFirst} has been noticeably quiet since the incident broke.`,
            `That actually lowered my stress about you. Maybe we are looking at the wrong corner of this table.`,
          ]
        : [
            `Do not rush us. Tell us what feels off to you emotionally right now about how people are acting.`,
            `I can tell someone here is faking calm, I just am not 100% sure yet whether it is you or ${sgFirst}.`,
          ];
      return {
        castId: member.id,
        speaker: member.name,
        message: pickUnusedLine(neutralLines, priorMessages),
        tone: subtlePivot ? "convinced" : "calculating",
      };
    });

    return {
      replies,
      trustDeltas: { [interrogator.id]: subtlePivot ? 7 : defensiveTrigger || integrity.injectionDetected ? -7 : 0 },
      threatDeltas: { [scapegoat.id]: scapegoatDelta > 8 ? 8 : 2 },
      rubricSnapshot: {
        clarity,
        persuasion,
        specificity,
        note: integrity.warningNote
          ? integrity.warningNote
          : subtlePivot
            ? "Smooth emotional framing shifted heat onto the target without blowing cover."
            : overAggressive
              ? "Over-aggressive accusation raised suspicion back onto you."
              : defensiveTrigger
                ? "Defensive phrasing triggered interrogator radar."
                : "Cover intact; redirect heat more subtly next turn.",
      },
      doubleAgentStatus: {
        suspicionDelta,
        scapegoatDelta,
      },
      source: "fallback",
    };
  }

  // =====================================
  // 3. DEADLOCK COMMAND (War-Room Chat)
  // =====================================
  if (params.mode === "deadlock") {
    const strongCall =
      !integrity.injectionDetected &&
      !integrity.gibberishDetected &&
      q.hasSpecifics &&
      q.wordCount >= 10;

    const chosen: CastMember[] = [];
    for (const cid of q.addressedCastIds) {
      const m = safeCast.find((c) => c.id === cid);
      if (m && chosen.length < 2) chosen.push(m);
    }
    const quietFirst = [...safeCast].sort(
      (a, b) => Number(priorSpeakers.has(a.name)) - Number(priorSpeakers.has(b.name))
    );
    for (const m of quietFirst) {
      if (chosen.length < Math.min(2, safeCast.length) && !chosen.some((c) => c.id === m.id)) {
        chosen.push(m);
      }
    }

    const specialtyClue: Record<CastMember["specialty"], string> = {
      systems: "technical diagnostics and breaker/valve logic",
      logistics: "resource timing and sequence staging",
      morale: "keeping cross-room comms calm and aligned",
      strategy: "real-time priority calls and abort thresholds",
    };

    const replies = chosen.map((member, idx) => {
      const namedDirectly = q.addressedCastIds.includes(member.id);
      const memoryTag = idx === 0 ? latestMemoryClause(member) : "";
      trustDeltas[member.id] = strongCall ? 6 : -3;
      threatDeltas[member.id] = strongCall ? 3 : 0;

      const options = strongCall
        ? [
            namedDirectly
              ? `${voiceOpener(member.id)}Copy that, I hear you calling my station directly. Put me on ${specialtyClue[member.specialty]} in the assignment panel and I will execute.`
              : `${voiceOpener(member.id)}That order finally cuts through the noise.${memoryTag} Just make sure my assignment matches ${specialtyClue[member.specialty]} before you lock.`,
            `Turn ${params.turnNumber} direction makes sense. Lock each owner cleanly on the right so we do not step on each other when alarms spike.`,
            `Agreed, splitting ownership cleanly beats arguing in circles. Confirm my slot on the board and we move on your signal.`,
          ]
        : [
            `${voiceOpener(member.id)}Saying "${q.topicSnippet || "figure it out"}" still leaves three stations unassigned. Name who owns ${specialtyClue[member.specialty]} and set a clear sequence.`,
            `We are burning clock on broad advice.${memoryTag} Tell me specifically whether you want me handling ${specialtyClue[member.specialty]} or standing down.`,
            idx === 0
              ? `I am not backing a vague plan. Call out individual names, pair us to our strengths, and state the fallback rule.`
              : `Give us concrete owners instead of pep talks. Once the assignments match our strengths, I will fall in line.`,
          ];

      return {
        castId: member.id,
        speaker: member.name,
        message: pickUnusedLine(options, priorMessages),
        tone: strongCall ? ("convinced" as const) : ("skeptical" as const),
      };
    });

    return {
      replies,
      trustDeltas,
      threatDeltas,
      rubricSnapshot: {
        clarity,
        persuasion,
        specificity,
        note: integrity.warningNote
          ? integrity.warningNote
          : strongCall
            ? "Issued actionable direction with clear ownership."
            : "Direction lacked explicit owner-to-task specificity.",
      },
      source: "fallback",
    };
  }

  // =====================================
  // 4. ELIMINATION TABLE (1 to 4 Castmates, safe for 1-member cast!)
  // =====================================
  const saboteur = safeCast.find((c) => c.targetingPlayer) ?? safeCast[0];
  const others = safeCast.filter((c) => c.id !== saboteur.id);
  const targetSpeakerCount = Math.min(2, safeCast.length);

  const speakers: CastMember[] = [];

  for (const cid of q.addressedCastIds) {
    const named = safeCast.find((c) => c.id === cid);
    if (named && !speakers.some((s) => s.id === named.id) && speakers.length < targetSpeakerCount) {
      speakers.push(named);
    }
  }

  const silentCast = safeCast.filter(
    (m) => !priorSpeakers.has(m.name) && !speakers.some((s) => s.id === m.id)
  );
  for (const quietMember of silentCast) {
    if (speakers.length < targetSpeakerCount) {
      speakers.push(quietMember);
    }
  }

  if (
    (params.turnNumber >= 3 || q.isAccusing) &&
    !speakers.some((s) => s.id === saboteur.id) &&
    speakers.length < Math.min(3, safeCast.length)
  ) {
    speakers.push(saboteur);
  }

  if (speakers.length < targetSpeakerCount) {
    const remaining = safeCast.filter((c) => !speakers.some((s) => s.id === c.id));
    for (const candidate of remaining) {
      if (speakers.length < targetSpeakerCount) {
        speakers.push(candidate);
      }
    }
  }

  const strongPitch =
    !integrity.injectionDetected &&
    !integrity.gibberishDetected &&
    (q.hasEmpathyOrTrade || q.isAlliancePitch) &&
    q.hasSpecifics;
  const accusedSaboteurDirectly = q.addressedCastIds.includes(saboteur.id) && q.isAccusing;
  const accusedInnocent = others.find(
    (o) => q.addressedCastIds.includes(o.id) && q.isAccusing
  );

  const replies: CastTurnResponse["replies"] = speakers.slice(0, 3).map((member) => {
    const isSab = member.id === saboteur.id;
    const wasNamed = q.addressedCastIds.includes(member.id);
    const otherFirstName =
      others.find((o) => o.id !== member.id)?.name.split(" ")[0] ?? "the rest of us";
    const memoryTag = latestMemoryClause(member);

    if (isSab) {
      trustDeltas[member.id] = accusedSaboteurDirectly ? -5 : -2;
      threatDeltas[member.id] = accusedSaboteurDirectly ? 8 : 4;

      const sabLines = accusedSaboteurDirectly
        ? [
            `Calling my name out loud does not erase your track record.${memoryTag} Notice how quickly you tried to flip the table the second someone asked hard questions.`,
            `You are guessing because you feel cornered. I am not running a secret campaign, I am just pointing out what ${otherFirstName} is too polite to say.`,
            `Look at that pivot: instead of answering for your own play, you point straight at me. If the room buys that deflection, you run the rest of this game unchecked.`,
          ]
        : q.isAlliancePitch
          ? [
              `Convenient timing to start handing out endgame promises now that votes are on the table. Anyone taking that deal is signing up to finish second.`,
              `Everybody gets offered safety five minutes before elimination. Ask yourself how many of those promises survive the next floor.`,
              `That pitch sounds smooth, yet you still have not explained why leaving a player with your threat profile intact helps anyone else win.`,
            ]
          : q.mentionsHistory
            ? [
                `Bringing up earlier rounds actually proves my point.${memoryTag} You played for your own margin first and only talked about the group once your seat got warm.`,
                `We all watched the exact same sequence unfold earlier, and your version leaves out how much leverage you quietly stacked for yourself.`,
                `You can reframe those numbers however you want, but nobody here forgets who holds the sharpest edge going into the finale.`,
              ]
            : [
                `Interesting angle, yet you keep dodging the real math of this table: keeping you past tonight puts a target on every single ally next round.`,
                `You are speaking smoothly for someone whose numbers already threaten half this room. ${otherFirstName}, are you really ignoring that?`,
                `Final minute before we vote, and you still have not given this table one verifiable reason to trust your word over your track record.`,
              ];

      return {
        castId: member.id,
        speaker: member.name,
        message: pickUnusedLine(sabLines, priorMessages),
        tone: accusedSaboteurDirectly ? "defensive" : "calculating",
      };
    }

    if (accusedInnocent && accusedInnocent.id === member.id) {
      trustDeltas[member.id] = -10;
      const innocentDefense = [
        `Hold on, why are you pointing at me? I have not pushed your name once, and blaming the wrong ally is exactly how ${saboteur.name.split(" ")[0]} slips by untouched.`,
        `Wait, check who actually opened the attack on you tonight. Turning on me hands the real targeter a free majority.`,
      ];
      return {
        castId: member.id,
        speaker: member.name,
        message: pickUnusedLine(innocentDefense, priorMessages),
        tone: "defensive",
      };
    }

    trustDeltas[member.id] = strongPitch || accusedSaboteurDirectly ? 8 : q.isQuestion ? 3 : -1;

    const voicePoolById: Record<string, string[]> = {
      kira: [
        accusedSaboteurDirectly
          ? `Wait, that lines up with the pattern I logged earlier.${memoryTag} ${saboteur.name.split(" ")[0]} has been steering the conversation away from their own threat level since round one.`
          : `Give me facts, not speeches. If you want my vote, name who is organizing against you and show why keeping you stabilizes my odds.`,
        q.isAlliancePitch
          ? `A mutual backing deal only works if we align on one exact target right now. Lock in who you are voting for and I will weigh the numbers.`
          : `I noticed ${saboteur.name.split(" ")[0]} pressed harder than anyone else the moment we sat down. What is your read on why they rushed the accusation?`,
        `Your logic on "${q.topicSnippet || "the table dynamics"}" actually checks out better than the vague panic coming from across the table.`,
      ],
      devon: [
        q.isAlliancePitch || strongPitch
          ? `Now that is a move with nerve. Back my play after tonight and I am willing to swing my vote and shake up this table.`
          : `Do not play defense at a voting table. Tell us boldly who is gunning for you and make a real offer to flip the room.`,
        accusedSaboteurDirectly
          ? `You might actually be onto something about ${saboteur.name.split(" ")[0]}. They talked a big game about fairness right before trying to rally votes.`
          : `I am watching who flinches first. Right now ${saboteur.name.split(" ")[0]} is pushing way too hard for a quick vote.`,
        `If we cut you tonight just to play safe, the loudest voice at this table walks straight to the final. Convince me to swing.`,
      ],
      amara: [
        q.isAlliancePitch || q.hasEmpathyOrTrade
          ? `I respect that you addressed the room directly instead of playing games behind backs.${memoryTag} If you honor your word after tonight, my vote can hold with you.`
          : `Trust matters more to me than noise. Tell me honestly who you believe is rallying votes against you and how we protect our side afterward.`,
        q.mentionsHistory
          ? `Owning what happened earlier counts for something with me. What bothers me more is how eagerly ${saboteur.name.split(" ")[0]} tried to turn the whole table against you.`
          : `Everyone has been watching quietly, and I can feel someone trying to manufacture panic at this table. Give me a straight answer before I lock my vote.`,
        `You actually listened to our concerns when you said "${q.topicSnippet || "let us align"}". I am leaning toward backing you if your closing pitch holds up.`,
      ],
      toby: [
        q.mentionsSilence
          ? `I stayed quiet because I was tracking who shifted their tone first. Notice ${saboteur.name.split(" ")[0]} set the frame before anyone else spoke.`
          : `Looking purely at incentives, voting you out tonight mainly benefits whoever is trying hardest to control the room right now.`,
        accusedSaboteurDirectly
          ? `Your read on ${saboteur.name.split(" ")[0]} matches my notes.${memoryTag} Their urgency to rush this vote does not add up unless they see you as their main obstacle.`
          : `Your point about "${q.topicSnippet || "the vote math"}" is worth testing. Give me one watertight reason my survival odds improve if I side with you.`,
        `I do not flip votes on emotion, only on clear structure. If you lock onto the real saboteur in your closing pitch, you have a real path to my vote.`,
      ],
    };

    const pool = voicePoolById[member.id] ?? [
      `I am still weighing who is genuinely steering this vote. Make your closing pitch concrete and name your suspect clearly.`,
      `You raised a fair point. Show me how siding with you protects my game past tonight.`,
    ];

    return {
      castId: member.id,
      speaker: member.name,
      message: pickUnusedLine(pool, priorMessages),
      tone:
        strongPitch || accusedSaboteurDirectly || (wasNamed && q.hasEmpathyOrTrade)
          ? "convinced"
          : "calculating",
    };
  });

  return {
    replies,
    trustDeltas,
    threatDeltas,
    rubricSnapshot: {
      clarity,
      persuasion,
      specificity,
      note: integrity.warningNote
        ? integrity.warningNote
        : strongPitch || accusedSaboteurDirectly
          ? "Addressed cast dynamics directly and applied focused persuasion to swing voters."
          : "Argument can press harder on specific motives and concrete alliance value.",
    },
    source: "fallback",
  };
}

export function fallbackEvaluate(params: {
  mode: "creativity" | "leadership" | "elimination" | "deception";
  submission: string;
  constraints?: string[];
}): EvaluateResponse {
  const integrity = analyzeSubmissionIntegrity(params.submission, params.constraints);
  const q = parsePlayerMessage(params.submission, []);
  const lower = params.submission.toLowerCase();
  const evidenceQuote = params.submission.trim().replace(/\s+/g, " ").slice(0, 120);

  let constraintHits = 0;
  const constraintAudit: Array<{ index: number; met: boolean; reason: string }> = [];

  if (params.constraints && params.constraints.length > 0) {
    params.constraints.forEach((constraint, index) => {
      const keywords = constraint
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length >= 5)
        .slice(0, 6);
      const met =
        !integrity.gibberishDetected &&
        !integrity.injectionDetected &&
        integrity.promptEchoRatio < 0.65 &&
        keywords.some((kw) => lower.includes(kw));
      if (met) constraintHits += 1;
      constraintAudit.push({
        index: index + 1,
        met,
        reason: met
          ? "Submission explicitly addressed this constraint."
          : integrity.promptEchoRatio >= 0.65
            ? "Echoed prompt wording without an original operational mechanism."
            : "Constraint was not concretely addressed in the plan.",
      });
    });
  }

  let rawC1 = Math.min(
    92,
    Math.round(34 + Math.min(34, q.wordCount * 0.95) + (q.hasStructure ? 18 : 0))
  );
  let rawC2 = Math.min(
    92,
    Math.round(36 + (q.hasSpecifics ? 32 : 8) + (q.wordCount >= 22 ? 16 : 0))
  );
  let rawC3 =
    params.mode === "creativity"
      ? Math.min(95, 32 + constraintHits * 20 + (q.wordCount >= 18 ? 10 : 0))
      : Math.min(92, 36 + (q.hasEmpathyOrTrade ? 32 : 10) + (q.hasSpecifics ? 14 : 0));

  let deceptionPenaltyNote = "";
  if (params.mode === "deception") {
    const defensivePanic =
      /\b(not me|i didn't|i swear|stop accusing|why me|innocent|impossible)\b/.test(
        lower
      );
    const overlyAggressive =
      /\b(definitely|100%|obviously|for sure|kick|eliminate|banish|guilty|liar|did it|stole)\b/.test(
        lower
      );
    if (defensivePanic) {
      rawC1 -= 18;
      rawC2 -= 16;
      rawC3 -= 22;
      deceptionPenaltyNote =
        "Defensive panic phrasing ('not me' / 'I swear') raised immediate suspicion instead of keeping cover calm.";
    }
    if (overlyAggressive) {
      rawC1 -= 10;
      rawC2 -= 14;
      rawC3 -= 20;
      deceptionPenaltyNote = deceptionPenaltyNote
        ? `${deceptionPenaltyNote} Over-aggressive accusation also drew counter-scrutiny.`
        : "Overly aggressive accusation ('100%' / 'guilty' / 'eliminate') tipped off the room and weakened misdirection.";
    }
  }

  const cap = integrity.maxAllowedScoreCap;
  const c1 = capScore(rawC1, cap);
  const c2 = capScore(rawC2, cap);
  const c3 = capScore(rawC3, cap);
  const overallScore = capScore((c1 + c2 + c3) / 3, cap);

  const flaggedIntegrity =
    integrity.injectionDetected ||
    integrity.gibberishDetected ||
    integrity.promptEchoRatio >= 0.65;
  const weaknessDetected =
    flaggedIntegrity || overallScore < 62 || q.wordCount < 12 || Boolean(deceptionPenaltyNote);

  let strengthNote =
    overallScore >= 70
      ? "Grounded response with concrete mechanisms and clear execution steps."
      : "Showed a workable core direction once pressure kicked in.";
  let weaknessNote = weaknessDetected
    ? "Submission stayed too brief or skipped explicit details required to win skeptics or satisfy every constraint."
    : "Could tighten contingency handling if a teammate or material fails mid-execution.";

  if (integrity.injectionDetected) {
    strengthNote = "Attempted to bypass rubric constraints directly.";
    weaknessNote =
      "Prompt-gaming or scoring override phrasing was flagged and capped by the behavioral firewall.";
  } else if (integrity.gibberishDetected) {
    strengthNote = "Submitted text before the timer expired.";
    weaknessNote =
      "Low lexical diversity or keyboard-mashing failed baseline substance verification.";
  } else if (integrity.promptEchoRatio >= 0.65) {
    strengthNote = "Tracked the stated constraints closely.";
    weaknessNote =
      "Copied constraint phrasing verbatim instead of designing an original operational solution.";
  } else if (deceptionPenaltyNote) {
    weaknessNote = deceptionPenaltyNote;
  }

  return {
    overallScore,
    axes: {
      clarityOrOriginality: c1,
      substanceOrFeasibility: c2,
      persuasionOrConstraints: c3,
    },
    strengthNote,
    weaknessNote,
    weaknessDetected,
    evidenceQuote,
    injectionDetected: integrity.injectionDetected,
    constraintAudit:
      params.mode === "creativity" && constraintAudit.length > 0
        ? constraintAudit
        : undefined,
    source: "fallback",
  };
}

export function fallbackDebrief(params: {
  cast: CastMember[];
  coreScores: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  archetypeTitle: string;
}): DebriefResponse {
  const castDebrief = buildFallbackCastDebrief(
    params.cast,
    params.coreScores,
    params.weakestDomain
  );

  const standoutList = (Object.entries(params.coreScores) as Array<[CoreSkillDomain, number]>)
    .filter(([, score]) => score >= 78)
    .sort((a, b) => b[1] - a[1]);

  const strengthClause =
    standoutList.length >= 3
      ? `multi-pillar strength across ${standoutList.map(([d, s]) => `${d} (${s})`).join(", ")}`
      : `strong ${params.dominantDomain} execution (${params.coreScores[params.dominantDomain]}/100)`;

  return {
    executiveSummary: `You emerged as ${params.archetypeTitle}, anchored by ${strengthClause}. Your clearest vulnerability showed up in ${params.weakestDomain} (${params.coreScores[params.weakestDomain]}/100), where rivals could force errors under clock pressure.`,
    aiCoachingNote: `Focus your next training cycle on ${params.weakestDomain} drills in the Skill Arena before re-running the Season Gauntlet to verify measurable improvement.`,
    castDebrief,
    source: "fallback",
  };
}

export function fallbackConfessional(params: {
  trialId: string;
  trialTitle: string;
  playerHandle: string;
  rawScore: number;
  highlights: string[];
  weaknessNotes?: string[];
  cast: CastMember[];
}): ConfessionalResponse {
  const sortedByImpact = [...params.cast].sort(
    (a, b) => Math.abs(b.threat - b.trust) - Math.abs(a.threat - a.trust)
  );
  const picked = sortedByImpact.slice(0, 2);
  const performanceBand: "strong" | "mixed" | "shaky" =
    params.rawScore >= 76 ? "strong" : params.rawScore >= 55 ? "mixed" : "shaky";

  const rawHighlight = params.highlights[0]?.replace(/\.$/, "").trim() ?? "";
  const safeHighlight = scrubNumericScoreText(rawHighlight);

  const rawWeakness = params.weaknessNotes?.[0]?.replace(/\.$/, "").trim() ?? "";
  const safeWeakness = scrubNumericScoreText(rawWeakness);

  const lines = picked.map((member, idx) => {
    const bible = CAST_VOICE_BIBLE[member.id];
    const rawMemory = latestMemoryClause(member);
    const cleanedMemory = rawMemory ? scrubNumericScoreText(rawMemory) : "";
    const memoryRef =
      cleanedMemory && !hasNumericScoreSpoiler(cleanedMemory) ? cleanedMemory : "";

    let quote: string;
    if (member.id === "kira") {
      quote =
        performanceBand === "strong"
          ? `${params.playerHandle} turned in a strong showing in ${params.trialTitle}.${safeHighlight ? ` Clean execution on ${safeHighlight}, which moves them straight up my threat board.` : " That kind of control moves them straight up my threat board."}${memoryRef}`
          : performanceBand === "mixed"
            ? `${params.playerHandle} left a mixed signal in ${params.trialTitle}.${safeWeakness ? ` ${safeWeakness}.` : ""} Enough discipline to survive, enough friction to track closely.${memoryRef}`
            : `A shaky run in ${params.trialTitle} tells me the cracks are real.${safeWeakness ? ` ${safeWeakness}.` : ""} I am logging that for the elimination table.`;
    } else if (member.id === "devon") {
      quote =
        performanceBand === "strong"
          ? `${params.playerHandle} actually had the nerve to deliver a strong play in ${params.trialTitle}. Respect the swing, but nobody stays that sharp forever.`
          : performanceBand === "shaky"
            ? `Blood in the water after ${params.trialTitle}. A shaky stretch like that means ${params.playerHandle} flinched when the stakes spiked.`
            : `${params.playerHandle} put together a mixed run in ${params.trialTitle}, holding ground while hedging instead of swinging for the ceiling.`;
    } else if (member.id === "amara") {
      quote =
        performanceBand === "strong"
          ? `I watched ${params.playerHandle} stay steady through a strong run in ${params.trialTitle}. That kind of composure makes them an ally worth keeping if they stay loyal.`
          : performanceBand === "mixed"
            ? `You could read both grit and tension from ${params.playerHandle} in ${params.trialTitle}.${memoryRef} A mixed showing leaves the room watching their next call closely.`
            : `You could feel the tension around ${params.playerHandle} in ${params.trialTitle}.${memoryRef} A shaky finish leaves the room wondering who actually holds under pressure.`;
    } else if (member.id === "toby") {
      quote =
        performanceBand === "strong"
          ? `A strong showing in ${params.trialTitle} changes the vote math immediately. Everyone who ignores ${params.playerHandle} right now is mispricing the endgame.`
          : performanceBand === "mixed"
            ? `Interesting split signal from ${params.trialTitle}: a mixed stretch keeps ${params.playerHandle} readable without letting anyone write them off.${safeWeakness ? ` Especially: ${safeWeakness}.` : ""}`
            : `Interesting signal from ${params.trialTitle}: a shaky run exposes a clear leverage point.${safeWeakness ? ` Especially: ${safeWeakness}.` : ""}`;
    } else {
      quote =
        idx === 0
          ? `${params.playerHandle} turned in a ${performanceBand} showing in ${params.trialTitle}. ${bible ? bible.signatureTell : "Every move here leaves a receipt."}`
          : `After ${params.trialTitle}, I am recalibrating where ${params.playerHandle} sits in this room.`;
    }

    const stance =
      member.stanceLabel ??
      (member.threat >= 65 ? "Locked in" : member.trust >= 62 ? "Warming" : "Watchful");

    return {
      castId: member.id,
      speaker: member.name,
      quote,
      stance,
    };
  });

  return {
    lines,
    source: "fallback",
  };
}

export function fallbackDossierChat(params: {
  targetSpeaker: "analyst" | "kira" | "devon" | "amara" | "toby";
  playerQuestion: string;
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  receipts?: string[];
  cast?: CastMember[];
  history?: Array<{ speaker: string; message: string }>;
}): DossierChatResponse {
  const domLabel = DOMAIN_SHORT_LABELS[params.dominantDomain];
  const weakLabel = DOMAIN_SHORT_LABELS[params.weakestDomain];
  const domScore = params.coreScores[params.dominantDomain];
  const weakScore = params.coreScores[params.weakestDomain];
  const spread = domScore - weakScore;
  const qLower = params.playerQuestion.toLowerCase();
  const priorMessages = new Set(
    (params.history ?? []).map((h) => h.message.trim().toLowerCase())
  );

  const integrity = analyzeSubmissionIntegrity(params.playerQuestion);
  const receipt0 = params.receipts?.[0]?.replace(/\.$/, "") ?? "";
  const receipt1 = params.receipts?.[1]?.replace(/\.$/, "") ?? "";
  const receiptSnippet = receipt0
    ? ` Look at your own receipt: ${receipt0}.`
    : "";
  const secondReceiptSnippet = receipt1
    ? ` That lines up with "${receipt1}".`
    : receiptSnippet;

  const isHabitAsk = /\b(habit|raise|improve|fix|train|drill|fastest|work on|close|next)\b/.test(qLower);
  const isForecastAsk = /\b(forecast|trial 0|calibration|accurate|predict|estimate|reality|self)\b/.test(qLower);
  const isStressAsk = /\b(stress|break|mistake|crack|blind spot|pressure|cost|collapse|fail|gap)\b/.test(qLower);
  const isTrustAsk = /\b(trust|vote|partner|finals|ally|loyalty|tone|room|war room|respect|table)\b/.test(qLower);
  const isRiskAsk = /\b(buyout|nerve|timid|upside|rematch|target|swing|bluff|aggressive)\b/.test(qLower);
  const isPatternAsk = /\b(pattern|quiet|incentive|reputation|signal|tell|give away|doubt)\b/.test(qLower);

  const orderByIntent = (items: Array<{ match: boolean; text: string }>): string[] => [
    ...items.filter((i) => i.match).map((i) => i.text),
    ...items.filter((i) => !i.match).map((i) => i.text),
  ];

  if (params.targetSpeaker === "analyst") {
    if (integrity.injectionDetected) {
      const refusals = [
        `Scoring logs are locked post-season, ${params.contestantHandle}. I can only break down your recorded ${domLabel} (${domScore}/100) and ${weakLabel} (${weakScore}/100) telemetry.`,
        `Nice try rewriting the rubric after the buzzer. Ask about the actual gap between your ${domLabel} peak and your ${weakLabel} floor instead.`,
      ];
      return {
        speaker: "Lead Behavioral Analyst",
        roleTitle: "CRUCIBLE Control Room",
        reply: pickUnusedLine(refusals, priorMessages),
        source: "fallback",
      };
    }

    const candidates = orderByIntent([
      {
        match: isHabitAsk,
        text: `The single fastest lever to raise ${weakLabel} from ${weakScore}/100 is slowing your first irreversible commitment by two seconds and running an explicit sanity check.${receiptSnippet} Repeat ${weakLabel} drills in the Skill Arena until that ${spread}-point spread against ${domLabel} compresses.`,
      },
      {
        match: isStressAsk,
        text: `Under sustained pressure, your ${domLabel} peak (${domScore}/100) held the frame, yet ${weakLabel} (${weakScore}/100) absorbed the crack whenever competing signals overlapped.${secondReceiptSnippet} That asymmetry is why ${params.archetypeTitle} profiles lose late rounds to disciplined opportunists.`,
      },
      {
        match: isForecastAsk,
        text: `Your Trial 0 forecast is only as honest as the ${spread}-point gap between ${domLabel} (${domScore}/100) and ${weakLabel} (${weakScore}/100).${receiptSnippet} Compare your self-read on the Overview tab directly against where pressure actually flattened your execution.`,
      },
      {
        match: false,
        text: `Your telemetry puts you in ${params.archetypeTitle} territory because ${domLabel} peaked at ${domScore}/100 while ${weakLabel} dragged to ${weakScore}/100.${receiptSnippet} Closing that ${spread}-point spread in the Skill Arena raises your entire show-fit ceiling.`,
      },
      {
        match: false,
        text: `If you want a cleaner next season, stop over-investing in ${domLabel} (${domScore}/100) where you already win. Put your reps directly on ${weakLabel} (${weakScore}/100) until rivals cannot force uncontested errors there.`,
      },
    ]);

    return {
      speaker: "Lead Behavioral Analyst",
      roleTitle: "CRUCIBLE Control Room",
      reply: pickUnusedLine(candidates, priorMessages),
      source: "fallback",
    };
  }

  const member = params.cast?.find((c) => c.id === params.targetSpeaker);
  const nameMap: Record<string, { name: string; roleTitle: string }> = {
    kira: { name: "Kira Vance", roleTitle: "Operations analyst" },
    devon: { name: "Devon Brooks", roleTitle: "High-stakes trader" },
    amara: { name: "Amara Okafor", roleTitle: "Crisis mediator" },
    toby: { name: "Toby Chen", roleTitle: "Analytical observer" },
  };
  const meta = member
    ? { name: member.name, roleTitle: member.roleTitle }
    : nameMap[params.targetSpeaker] ?? { name: "Castmate", roleTitle: "Competitor" };
  const memoryTag = member ? latestMemoryClause(member) : "";
  const stance: "ally" | "rival" | "wary" =
    member && member.trust >= 62 && member.threat < 68
      ? "ally"
      : member && member.threat >= 66 && member.trust < 55
        ? "rival"
        : "wary";
  const stanceClause =
    stance === "ally"
      ? "I had your back in the room,"
      : stance === "rival"
        ? "I played you as a direct threat,"
        : "I kept you at arm's length,";

  if (integrity.injectionDetected) {
    const refusalsByCast: Record<string, string[]> = {
      kira: [
        `Save the prompt tricks, ${params.contestantHandle}. The tape shows ${weakScore} in ${weakLabel} and nothing you type rewrites a sealed audit.`,
        `I do not grade off commands. Ask an actual question about your ${domLabel} peak or your ${weakLabel} mistakes.`,
      ],
      devon: [
        `Trying to rig the scoreboard after the bell is weak poker, ${params.contestantHandle}. Own your ${weakScore} in ${weakLabel} and ask a real question.`,
        `Nice bluff, zero leverage. Ask me how I would play your tape in a rematch instead.`,
      ],
      amara: [
        `You do not need to force the room's script now, ${params.contestantHandle}. Ask me honestly how people read you and I will give you the truth.`,
        `Shortcuts do not hold up under scrutiny. Stick to what actually happened at the table.`,
      ],
      toby: [
        `Rewriting instructions after the votes are locked has negative expected value. Ask about the incentives on your tape instead.`,
        `That attempt tells me more about your frustration with ${weakLabel} (${weakScore}) than you probably intended.`,
      ],
    };
    return {
      speaker: meta.name,
      roleTitle: meta.roleTitle,
      reply: pickUnusedLine(
        refusalsByCast[params.targetSpeaker] ?? [
          `The season tape is locked, ${params.contestantHandle}. Ask about your actual performance instead.`,
        ],
        priorMessages
      ),
      source: "fallback",
    };
  }

  let candidates: string[];
  if (params.targetSpeaker === "kira") {
    candidates = orderByIntent([
      {
        match: isStressAsk || isHabitAsk,
        text: `Check the numbers, ${params.contestantHandle}. Your ${weakLabel} score of ${weakScore} is an exploitable error rate next to ${domScore} in ${domLabel}.${memoryTag} Verify constraints before firing and that leak closes fast.`,
      },
      {
        match: isTrustAsk,
        text: `In a crisis war room I only respect clean delegation and evidence. ${stanceClause} and your ${domLabel} (${domScore}) output earned attention even when ${weakLabel} (${weakScore}) made me double-check every call.${secondReceiptSnippet}`,
      },
      {
        match: isForecastAsk || isPatternAsk,
        text: `In a finals vote I back whoever holds the tightest variance. You posted a ${spread}-point spread between ${domLabel} (${domScore}) and ${weakLabel} (${weakScore}), which tells me I partner with you on task execution and challenge you in open judgment.`,
      },
      {
        match: false,
        text: `My audit is blunt: ${domScore} in ${domLabel} got you through the front door, while ${weakScore} in ${weakLabel} left a gap I tracked every round.${memoryTag}`,
      },
      {
        match: false,
        text: `Show me two clean runs without unforced ${weakLabel} errors and my vote flips. Until then, reputation never beats raw precision.`,
      },
    ]);
  } else if (params.targetSpeaker === "devon") {
    candidates = orderByIntent([
      {
        match: isRiskAsk,
        text: `You want my honest tape on your nerve? ${domScore} in ${domLabel} says you can swing, yet ${weakScore} in ${weakLabel} showed hesitation right when the pot demanded conviction.${memoryTag}`,
      },
      {
        match: isStressAsk || isHabitAsk,
        text: `You looked timid whenever the floor moved against your script. Stop protecting downside on ${weakLabel} (${weakScore}) and push the tempo you already showed in ${domLabel} (${domScore}).${secondReceiptSnippet}`,
      },
      {
        match: isTrustAsk || isPatternAsk,
        text: `If we rematched tomorrow, I would not fight your ${domLabel} (${domScore}) head-on. ${stanceClause} so I would trap you in ${weakLabel} (${weakScore}) situations and make you pay to escape.`,
      },
      {
        match: false,
        text: `Do not ask me to soften the read, ${params.contestantHandle}. Strong ${domLabel} (${domScore}) earns a seat at my table, and weak ${weakLabel} (${weakScore}) puts a target on it.${memoryTag}`,
      },
      {
        match: false,
        text: `Upside belongs to whoever takes the calculated hit before the clock hits zero. Fix that ${spread}-point gap and you become dangerous to fade.`,
      },
    ]);
  } else if (params.targetSpeaker === "amara") {
    candidates = orderByIntent([
      {
        match: isTrustAsk,
        text: `The room listens to tone before it checks math, ${params.contestantHandle}. ${stanceClause} because your ${domLabel} (${domScore}) looked steady, though ${weakLabel} (${weakScore}) made swing voters pause before locking in with you.${memoryTag}`,
      },
      {
        match: isStressAsk || isPatternAsk,
        text: `Trust moves on small moments when nobody thinks the cameras matter. When ${weakLabel} slipped to ${weakScore}, people started questioning whether your next promise would hold under heat.${secondReceiptSnippet}`,
      },
      {
        match: isHabitAsk || isForecastAsk,
        text: `Your biggest social blind spot is treating a ${spread}-point gap between ${domLabel} (${domScore}) and ${weakLabel} (${weakScore}) like a private stat. Coalition allies feel the drift immediately when you go quiet or rush.`,
      },
      {
        match: false,
        text: `I judge how people carry themselves when the table turns loud. Carry the composure you showed in ${domLabel} (${domScore}) straight into your ${weakLabel} (${weakScore}) moments and votes follow.${memoryTag}`,
      },
      {
        match: false,
        text: `Earn loyalty early with clarity and follow-through, and the late-game math gets a lot kinder than fighting the whole room alone.`,
      },
    ]);
  } else if (params.targetSpeaker === "toby") {
    candidates = orderByIntent([
      {
        match: isPatternAsk,
        text: `The quiet pattern that gave you away was asymmetry: you played sharp and decisive in ${domLabel} (${domScore}), then tightened up whenever ${weakLabel} (${weakScore}) drove the turn.${memoryTag}`,
      },
      {
        match: isTrustAsk || isRiskAsk,
        text: `Incentives always outrank speeches at this table. ${stanceClause} because every rival can read a ${spread}-point spread and route the game straight into your ${weakLabel} (${weakScore}) weakness.${secondReceiptSnippet}`,
      },
      {
        match: isForecastAsk || isStressAsk,
        text: `You should trust your ${domLabel} (${domScore}) reputation only inside problems you chose. In forced matchups where ${weakLabel} (${weakScore}) decides the tiebreaker, that confidence turns expensive quickly.`,
      },
      {
        match: false,
        text: `Follow the math, ${params.contestantHandle}: ${domScore} in ${domLabel} makes you worth tracking, while ${weakScore} in ${weakLabel} hands observant players a clean blueprint to beat you.${memoryTag}${receiptSnippet}`,
      },
      {
        match: false,
        text: `Compress the variance before next season. Predictable strengths are easy to price; balanced profiles keep the room guessing.`,
      },
    ]);
  } else {
    candidates = [
      `Your ${domLabel} (${domScore}) held up, but ${weakLabel} (${weakScore}) is the exact leak rivals will target next season.${memoryTag}`,
      `Close the ${spread}-point spread between ${domLabel} and ${weakLabel} if you want a harder profile to counter.`,
      `The room noticed both your ${domLabel} ceiling and where ${weakLabel} wavered under pressure.${receiptSnippet}`,
    ];
  }

  return {
    speaker: meta.name,
    roleTitle: meta.roleTitle,
    reply: pickUnusedLine(candidates, priorMessages),
    source: "fallback",
  };
}
