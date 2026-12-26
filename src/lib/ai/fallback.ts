import type { CastDebriefQuote, CastMember, CoreSkillDomain } from "../types";
import { buildFallbackCastDebrief } from "../scoring";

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

  // Extract a crisp short phrase from the player's own message to reference naturally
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
  const q = parsePlayerMessage(params.playerMessage, params.cast);
  const priorMessages = new Set(
    (params.history ?? []).map((h) => h.message.trim().toLowerCase())
  );
  const priorSpeakers = new Set((params.history ?? []).map((h) => h.speaker));

  const clarity = Math.min(92, 42 + Math.min(28, q.wordCount * 1.4) + (q.hasStructure ? 15 : 0));
  const specificity = Math.min(94, 38 + (q.hasSpecifics ? 34 : 6) + (q.wordCount >= 12 ? 12 : 0));
  const persuasion = Math.min(92, 40 + (q.hasEmpathyOrTrade ? 30 : 8) + (q.hasSpecifics ? 14 : 0));

  const trustDeltas: Record<string, number> = {};
  const threatDeltas: Record<string, number> = {};

  // =====================================
  // 1. NEGOTIATION MODE (Zero-Sum Split)
  // =====================================
  if (params.mode === "negotiation") {
    const rival = params.cast[0];
    const offerPct = params.negotiationOfferPct ?? 50;
    const rivalGets = 100 - offerPct;
    const floor = params.rivalWalkawayPct ?? 42;
    const accepted = rivalGets >= floor && (rivalGets >= floor + 5 || persuasion >= 68);
    const walkedAway = params.turnNumber >= 4 && rivalGets < floor - 3;
    const counterPlayerPct = Math.max(42, Math.min(58, 100 - (floor + 4)));

    let message: string;
    if (accepted) {
      message = `Fair argument on that split. ${offerPct}% for you and ${rivalGets}% for me keeps both of us ahead of the shrink penalty. Deal closed.`;
    } else if (walkedAway) {
      message = `We hit the final turn and ${rivalGets}% still crosses my walk-away floor. I am not signing a bad deal out of panic, so we both walk with zero.`;
    } else {
      const counterOptions = [
        rivalGets < floor
          ? `${rivalGets}% does not clear my bottom line. If you want my signature before 10% evaporates, bring it closer to ${counterPlayerPct}/${100 - counterPlayerPct}.`
          : `You are close to a deal, but I need a sharper case for taking ${rivalGets}%. Give me ${100 - counterPlayerPct}% and we lock it right now.`,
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
          tone: accepted ? "convinced" : walkedAway ? "defensive" : "calculating",
        },
      ],
      trustDeltas: { [rival.id]: accepted ? 8 : -3 },
      threatDeltas: { [rival.id]: offerPct > 60 ? 7 : 1 },
      rubricSnapshot: {
        clarity: Math.round(clarity),
        persuasion: Math.round(persuasion),
        specificity: Math.round(specificity),
        note: accepted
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
      params.cast.find((m) => m.id === params.scapegoatId) ?? params.cast[0];
    const interrogator =
      params.cast.find((m) => m.id === params.interrogatorId) ??
      params.cast.find((m) => m.id !== scapegoat.id) ??
      params.cast[1] ??
      params.cast[0];

    const lower = params.playerMessage.toLowerCase();
    const mentionedScapegoat =
      lower.includes(scapegoat.name.split(" ")[0].toLowerCase()) ||
      q.addressedCastIds.includes(scapegoat.id);
    const overAggressive = /\b(definitely|100%|obviously|for sure|kick|eliminate|banish|guilty|liar|did it|stole)\b/.test(
      lower
    );
    const emotionalFraming = /\b(understand|worried|nervous|trust|fair|calm|honest|shake|shaken|care|protect|hurt|together|feel|panic|rushed)\b/.test(
      lower
    );
    const defensiveTrigger = /\b(not me|i didn't|i swear|stop accusing|why me|innocent|impossible)\b/.test(
      lower
    );
    const subtlePivot = mentionedScapegoat && !overAggressive && (q.isQuestion || emotionalFraming);

    let suspicionDelta = 0;
    let scapegoatDelta = 0;

    if (subtlePivot) {
      suspicionDelta = -8;
      scapegoatDelta = 18;
    } else if (mentionedScapegoat && overAggressive) {
      suspicionDelta = 10; // Pushing too hard makes Faithfuls suspect YOU!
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

    // Rotate speakers across all 4 castmates so everyone interrogates you
    const speakers: CastMember[] = [];
    for (const cid of q.addressedCastIds) {
      const m = params.cast.find((c) => c.id === cid);
      if (m && speakers.length < 2) speakers.push(m);
    }
    const silentCast = params.cast.filter(
      (m) => !priorSpeakers.has(m.name) && !speakers.some((s) => s.id === m.id)
    );
    for (const m of silentCast) {
      if (speakers.length < 2) speakers.push(m);
    }
    if (!speakers.some((s) => s.id === interrogator.id) && speakers.length < 3) {
      speakers.push(interrogator);
    }
    if (speakers.length < 2 && params.cast[1]) {
      const fallbackPick = params.cast.find((c) => !speakers.some((s) => s.id === c.id));
      if (fallbackPick) speakers.push(fallbackPick);
    }

    const sgFirst = scapegoat.name.split(" ")[0];
    const replies: CastTurnResponse["replies"] = speakers.slice(0, 3).map((member) => {
      if (member.id === scapegoat.id) {
        const sgLines = mentionedScapegoat
          ? overAggressive
            ? [
                `Slow down, you came straight at me with zero proof. Notice how eager they are to pin this on one name before checking their own timeline.`,
                `That sounded rehearsed. Why are you shouting my name louder than anyone else at this table?`,
              ]
            : [
                `Hold on, why are you subtly dragging my name into this? I stayed calm the whole time, maybe we should check who actually moved near the panel.`,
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
        const intLines = defensiveTrigger
          ? [
              `You jumped straight to defending yourself before anyone even formally accused you. Take a breath and give us a clean detail.`,
              `That answer felt a little rushed. Explain why your story skips the exact minute the incident happened.`,
            ]
          : subtlePivot
            ? [
                `Fair question... actually, now that you mention ${sgFirst}, they did look unusually eager to move past that moment.`,
                `I hate to admit it, but your point about "${q.topicSnippet || sgFirst}" makes me want to hear ${sgFirst}'s side again.`,
              ]
            : overAggressive
              ? [
                  `Easy. Pushing ${sgFirst} that hard right out of the gate is exactly what a guilty player trying to force a quick vote would do.`,
                  `You are pressing awfully hard for a fast scapegoat. Convince me you are not just steering heat off yourself.`,
                ]
              : [
                  `I am still watching your composure closely. Who really benefited most if this room stayed distracted tonight?`,
                  `Okay, your timeline sounds plausible on the surface, though I still want to hear why we should trust you over ${sgFirst}.`,
                ];
        return {
          castId: member.id,
          speaker: member.name,
          message: pickUnusedLine(intLines, priorMessages),
          tone: subtlePivot ? "convinced" : defensiveTrigger || overAggressive ? "skeptical" : "calculating",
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
      trustDeltas: { [interrogator.id]: subtlePivot ? 7 : defensiveTrigger ? -7 : 0 },
      threatDeltas: { [scapegoat.id]: scapegoatDelta > 8 ? 8 : 2 },
      rubricSnapshot: {
        clarity: Math.round(clarity),
        persuasion: Math.round(persuasion),
        specificity: Math.round(specificity),
        note: subtlePivot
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
    const strongCall = q.hasSpecifics && q.wordCount >= 10;

    // Pick 2 castmates: prioritize anyone the player named, then rotate through quiet castmates
    const chosen: CastMember[] = [];
    for (const cid of q.addressedCastIds) {
      const m = params.cast.find((c) => c.id === cid);
      if (m && chosen.length < 2) chosen.push(m);
    }
    const quietFirst = [...params.cast].sort(
      (a, b) => Number(priorSpeakers.has(a.name)) - Number(priorSpeakers.has(b.name))
    );
    for (const m of quietFirst) {
      if (chosen.length < 2 && !chosen.some((c) => c.id === m.id)) {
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
      trustDeltas[member.id] = strongCall ? 6 : -3;
      threatDeltas[member.id] = strongCall ? 3 : 0;

      const options = strongCall
        ? [
            namedDirectly
              ? `Copy that, I hear you calling my station directly. Put me on ${specialtyClue[member.specialty]} in the assignment panel and I will execute.`
              : `That order finally cuts through the noise. Just make sure my assignment matches ${specialtyClue[member.specialty]} before you lock.`,
            `Turn ${params.turnNumber} direction makes sense. Lock each owner cleanly on the right so we do not step on each other when alarms spike.`,
            `Agreed, splitting ownership cleanly beats arguing in circles. Confirm my slot on the board and we move on your signal.`,
          ]
        : [
            `Saying "${q.topicSnippet || "figure it out"}" still leaves three stations unassigned. Name who owns ${specialtyClue[member.specialty]} and set a clear sequence.`,
            `We are burning clock on broad advice. Tell me specifically whether you want me handling ${specialtyClue[member.specialty]} or standing down.`,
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
        clarity: Math.round(clarity),
        persuasion: Math.round(persuasion),
        specificity: Math.round(specificity),
        note: strongCall
          ? "Issued actionable direction with clear ownership."
          : "Direction lacked explicit owner-to-task specificity.",
      },
      source: "fallback",
    };
  }

  // =====================================
  // 3. ELIMINATION TABLE (All 4 Castmates!)
  // =====================================
  const saboteur = params.cast.find((c) => c.targetingPlayer) ?? params.cast[0];
  const others = params.cast.filter((c) => c.id !== saboteur.id);

  // Pick 2-3 speakers so ALL 4 castmates get real voices across the 3 turns!
  const speakers: CastMember[] = [];

  // 1) Anyone the player directly named responds first
  for (const cid of q.addressedCastIds) {
    const named = params.cast.find((c) => c.id === cid);
    if (named && !speakers.some((s) => s.id === named.id) && speakers.length < 2) {
      speakers.push(named);
    }
  }

  // 2) Ensure castmates who haven't spoken yet enter the room (fixes the "only 2 talking" issue!)
  const silentCast = params.cast.filter(
    (m) => !priorSpeakers.has(m.name) && !speakers.some((s) => s.id === m.id)
  );
  for (const quietMember of silentCast) {
    if (speakers.length < 2) {
      speakers.push(quietMember);
    }
  }

  // 3) On Turn 3 (or if player directly accused the saboteur), guarantee saboteur + a swing ally react
  if (
    (params.turnNumber >= 3 || q.isAccusing) &&
    !speakers.some((s) => s.id === saboteur.id) &&
    speakers.length < 3
  ) {
    speakers.push(saboteur);
  }
  while (speakers.length < 2) {
    const candidate = others[params.turnNumber % others.length] ?? params.cast[0];
    if (!speakers.some((s) => s.id === candidate.id)) {
      speakers.push(candidate);
    } else {
      speakers.push(others[(params.turnNumber + 1) % others.length]);
    }
  }

  const strongPitch = (q.hasEmpathyOrTrade || q.isAlliancePitch) && q.hasSpecifics;
  const accusedSaboteurDirectly = q.addressedCastIds.includes(saboteur.id) && q.isAccusing;
  const accusedInnocent = others.find(
    (o) => q.addressedCastIds.includes(o.id) && q.isAccusing
  );

  const replies: CastTurnResponse["replies"] = speakers.slice(0, 3).map((member) => {
    const isSab = member.id === saboteur.id;
    const wasNamed = q.addressedCastIds.includes(member.id);
    const otherFirstName =
      others.find((o) => o.id !== member.id)?.name.split(" ")[0] ?? "the rest of us";

    if (isSab) {
      trustDeltas[member.id] = accusedSaboteurDirectly ? -5 : -2;
      threatDeltas[member.id] = accusedSaboteurDirectly ? 8 : 4;

      const sabLines = accusedSaboteurDirectly
        ? [
            `Calling my name out loud does not erase your track record. Notice how quickly you tried to flip the table the second someone asked hard questions.`,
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
                `Bringing up earlier rounds actually proves my point. You played for your own margin first and only talked about the group once your seat got warm.`,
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

    // Innocent / Swing Castmate voices tailored to personality & player's actual words!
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
          ? `Wait, that lines up with the pattern I logged earlier. ${saboteur.name.split(" ")[0]} has been steering the conversation away from their own threat level since round one.`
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
          ? `I respect that you addressed the room directly instead of playing games behind backs. If you honor your word after tonight, my vote can hold with you.`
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
          ? `Your read on ${saboteur.name.split(" ")[0]} matches my notes. Their urgency to rush this vote does not add up unless they see you as their main obstacle.`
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
      clarity: Math.round(clarity),
      persuasion: Math.round(persuasion),
      specificity: Math.round(specificity),
      note:
        strongPitch || accusedSaboteurDirectly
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
  const q = parsePlayerMessage(params.submission, []);
  const lower = params.submission.toLowerCase();
  let constraintHits = 0;

  if (params.constraints) {
    for (const c of params.constraints) {
      const keywords = c
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length >= 5)
        .slice(0, 6);
      if (keywords.some((kw) => lower.includes(kw))) {
        constraintHits += 1;
      }
    }
  }

  const c1 = Math.min(
    92,
    Math.round(34 + Math.min(34, q.wordCount * 0.95) + (q.hasStructure ? 18 : 0))
  );
  const c2 = Math.min(
    92,
    Math.round(36 + (q.hasSpecifics ? 32 : 8) + (q.wordCount >= 22 ? 16 : 0))
  );
  const c3 =
    params.mode === "creativity"
      ? Math.min(95, 32 + constraintHits * 20 + (q.wordCount >= 18 ? 10 : 0))
      : Math.min(92, 36 + (q.hasEmpathyOrTrade ? 32 : 10) + (q.hasSpecifics ? 14 : 0));

  const overallScore = Math.round((c1 + c2 + c3) / 3);
  const weaknessDetected = overallScore < 62 || q.wordCount < 12;

  return {
    overallScore,
    axes: {
      clarityOrOriginality: c1,
      substanceOrFeasibility: c2,
      persuasionOrConstraints: c3,
    },
    strengthNote:
      overallScore >= 70
        ? "Grounded response with concrete mechanisms and clear execution steps."
        : "Showed a workable core direction once pressure kicked in.",
    weaknessNote: weaknessDetected
      ? "Submission stayed too brief or skipped explicit details required to win skeptics or satisfy every constraint."
      : "Could tighten contingency handling if a teammate or material fails mid-execution.",
    weaknessDetected,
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
