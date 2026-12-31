import { afterEach, describe, expect, it, vi } from "vitest";
import {
  requestCastTurn,
  requestConfessional,
  requestDebrief,
  requestDossierChat,
  requestEvaluation,
} from "../ai/client";
import { createSeasonCast } from "../cast";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("resilient AI client (retry + graceful fallback)", () => {
  it("retries once on 503 and succeeds when attempt 2 returns 200", async () => {
    const cast = createSeasonCast("client-retry");
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            replies: [
              {
                castId: cast[0].id,
                speaker: cast[0].name,
                message: "Check the numbers. That split works.",
                tone: "convinced",
              },
            ],
            trustDeltas: { [cast[0].id]: 4 },
            threatDeltas: {},
            rubricSnapshot: {
              clarity: 80,
              persuasion: 78,
              specificity: 82,
              note: "Strong argument.",
            },
            source: "ai",
            modelUsed: "gemini-2.5-flash",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    globalThis.fetch = fetchMock;

    const result = await requestCastTurn({
      mode: "deadlock",
      scenarioTitle: "Blackout Airlock Protocol",
      scenarioContext: "Studio power failed.",
      playerHandle: "Nova",
      playerMessage: "Kira handle breaker logic while Devon stages batteries.",
      turnNumber: 1,
      cast,
      history: [],
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.degraded).toBe(false);
    expect(result.data.source).toBe("ai");
    expect(result.data.replies).toHaveLength(1);
  });

  it("degrades gracefully to local fallback on persistent network failure across all 5 endpoints, resolving Turn 4 negotiation cleanly", async () => {
    const cast = createSeasonCast("client-fallback");
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    globalThis.fetch = fetchMock;

    // 1. Cast Turn (Turn 4 negotiation below walkaway floor -> walkedAway: true, no dead-end)
    const negWalkaway = await requestCastTurn({
      mode: "negotiation",
      scenarioTitle: "Zero-Sum Split",
      scenarioContext: "Final turn split.",
      playerHandle: "Nova",
      playerMessage: "I want 70% because I carried the team.",
      turnNumber: 4,
      cast: [cast[0]],
      history: [],
      negotiationOfferPct: 70,
      rivalWalkawayPct: 42,
      currentPool: 86500,
    });
    expect(negWalkaway.degraded).toBe(true);
    expect(negWalkaway.degradedReason).toBe("network");
    expect(negWalkaway.data.source).toBe("fallback");
    expect(
      negWalkaway.data.negotiationStatus?.accepted ||
        negWalkaway.data.negotiationStatus?.walkedAway
    ).toBe(true);
    expect(negWalkaway.data.negotiationStatus?.walkedAway).toBe(true);

    // 1b. Turn 4 negotiation meeting walkaway floor -> accepted: true
    const negAccept = await requestCastTurn({
      mode: "negotiation",
      scenarioTitle: "Zero-Sum Split",
      scenarioContext: "Final turn split.",
      playerHandle: "Nova",
      playerMessage:
        "Let us close a fair 52/48 split so we both protect the pool before it shrinks again.",
      turnNumber: 4,
      cast: [cast[0]],
      history: [],
      negotiationOfferPct: 52,
      rivalWalkawayPct: 42,
      currentPool: 86500,
    });
    expect(negAccept.degraded).toBe(true);
    expect(negAccept.data.negotiationStatus?.accepted).toBe(true);

    // 2. Evaluation fallback
    const evalRes = await requestEvaluation({
      mode: "creativity",
      promptTitle: "Midnight Canyon Crossing",
      promptContext: "Move 4 people across a ravine.",
      constraints: ["Zero electronics allowed."],
      submission:
        "Build a mechanical counterweight sled with zero electronics and anchor two teammates on the rim.",
    });
    expect(evalRes.degraded).toBe(true);
    expect(evalRes.data.source).toBe("fallback");
    expect(evalRes.data.overallScore).toBeGreaterThan(30);

    // 3. Debrief fallback
    const coreScores = {
      pressure: 82,
      adaptability: 74,
      logic: 86,
      risk: 68,
      leadership: 72,
      social: 64,
    };
    const debriefRes = await requestDebrief({
      contestantHandle: "Nova",
      archetypeTitle: "The Ice-Cold Tactician",
      coreScores,
      calibrationDeltas: {
        pressure: 4,
        adaptability: -2,
        logic: 8,
        risk: -6,
        leadership: 2,
        social: -10,
      },
      dominantDomain: "logic",
      weakestDomain: "social",
      weaknessSignals: [],
      cast,
      highlights: ["Solved Cipher Vault in 3 probes."],
    });
    expect(debriefRes.degraded).toBe(true);
    expect(debriefRes.data.source).toBe("fallback");
    expect(debriefRes.data.castDebrief.length).toBe(cast.length);

    // 4. Confessional fallback
    const confRes = await requestConfessional({
      trialId: "redline-control",
      trialTitle: "Redline Control",
      playerHandle: "Nova",
      rawScore: 84,
      highlights: ["Held 88% red-zone accuracy."],
      cast,
    });
    expect(confRes.degraded).toBe(true);
    expect(confRes.data.source).toBe("fallback");
    expect(confRes.data.lines.length).toBe(2);

    // 5. Dossier chat fallback
    const chatRes = await requestDossierChat({
      targetSpeaker: "analyst",
      playerQuestion: "Why did social drag my score?",
      contestantHandle: "Nova",
      archetypeTitle: "The Ice-Cold Tactician",
      coreScores,
      dominantDomain: "logic",
      weakestDomain: "social",
      cast,
    });
    expect(chatRes.degraded).toBe(true);
    expect(chatRes.data.source).toBe("fallback");
    expect(chatRes.data.reply.length).toBeGreaterThan(20);
  });
});
