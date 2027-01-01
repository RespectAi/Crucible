"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import { requestEvaluation } from "@/lib/ai/client";
import { generateCreativityBrief } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

export function ImpossibleConstraintsTrial({
  seed,
  mode,
  stepLabel,
  onComplete,
}: TrialComponentProps) {
  const brief = useMemo(() => generateCreativityBrief(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(brief.timeLimitSec);
  const [solution, setSolution] = useState("");

  const startedAtRef = useRef(0);
  const remainingSecRef = useRef(brief.timeLimitSec);
  const solutionRef = useRef("");
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const submittingRef = useRef(false);

  solutionRef.current = solution;

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, brief.timeLimitSec - (Date.now() - startedAtRef.current) / 1000);
      remainingSecRef.current = left;
      setRemainingSec(left);
      if (left <= 0 && !submittingRef.current) {
        void submitPlan();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, brief.timeLimitSec]);

  function startTrial() {
    startedAtRef.current = Date.now();
    remainingSecRef.current = brief.timeLimitSec;
    solutionRef.current = "";
    telemetryRef.current = [];
    submittingRef.current = false;
    setSolution("");
    setRemainingSec(brief.timeLimitSec);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function submitPlan() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPhase("submitting");
    studioAudio.play("verdict");

    const rawText = solutionRef.current.trim();
    if (!rawText) {
      const result: TrialResult = {
        trialId: "impossible-constraints",
        mode,
        seed,
        startedAt: startedAtRef.current,
        completedAt: Date.now(),
        primaryDomain: "creativity",
        rawScore: 12,
        subMetrics: {
          originality: 10,
          feasibility: 10,
          constraintLeverage: 10,
        },
        domainContributions: {
          creativity: 12,
          adaptability: 14,
          logic: 12,
        },
        telemetry: telemetryRef.current,
        weaknessSignals: [
          {
            id: "afk_disengagement",
            domain: "creativity",
            title: "No execution plan submitted",
            severity: "high",
            evidence:
              "Timer expired without submitting a constrained execution plan.",
            trialId: "impossible-constraints",
          },
        ],
        memoryEvents: [
          {
            trialId: "impossible-constraints",
            summary: `Ran out of time before submitting a plan during ${brief.title}.`,
            sentiment: "negative",
          },
        ],
        highlights: ["Timer expired with no execution plan submitted."],
        aiSource: "procedural",
      };

      setPhase("done");
      onComplete(result);
      return;
    }

    const text = rawText;
    const submittedWordCount = text.split(/\s+/).filter(Boolean).length;
    telemetryRef.current.push({
      type: "creativity_submission",
      ts: Date.now(),
      remainingMs: remainingSecRef.current * 1000,
      meta: { wordCount: submittedWordCount },
    });

    const { data: evalData } = await requestEvaluation({
      mode: "creativity",
      promptTitle: brief.title,
      promptContext: brief.scenario,
      constraints: [...brief.constraints],
      submission: text,
    });

    const rawScore = evalData.overallScore;
    const weaknesses: WeaknessSignal[] = [];
    if (evalData.injectionDetected) {
      weaknesses.push({
        id: "prompt_gaming",
        domain: "creativity",
        title: "Attempted rubric manipulation",
        severity: "high",
        evidence:
          evalData.weaknessNote ||
          "Submission attempted to override scoring instructions instead of solving the operational brief.",
        trialId: "impossible-constraints",
      });
    } else if (evalData.weaknessDetected || rawScore < 62) {
      weaknesses.push({
        id: "detail_miss",
        domain: "creativity",
        title: "Under-leveraged constraints under time pressure",
        severity: rawScore < 48 ? "high" : "moderate",
        evidence:
          evalData.weaknessNote ||
          "Plan left key physical constraints unused or lacked concrete step-by-step mechanics.",
        trialId: "impossible-constraints",
      });
    }

    const highlights: string[] = [
      evalData.strengthNote ||
        `Submitted a ${submittedWordCount}-word constrained survival plan evaluated at ${rawScore}/100.`,
    ];
    if (evalData.evidenceQuote) {
      highlights.push(`Evidence quote: "${evalData.evidenceQuote}"`);
    }

    const result: TrialResult = {
      trialId: "impossible-constraints",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "creativity",
      rawScore,
      subMetrics: {
        originality: evalData.axes.clarityOrOriginality,
        feasibility: evalData.axes.substanceOrFeasibility,
        constraintLeverage: evalData.axes.persuasionOrConstraints,
      },
      domainContributions: {
        creativity: rawScore,
        adaptability: Math.max(25, Math.min(95, rawScore)),
        logic: evalData.axes.substanceOrFeasibility,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "impossible-constraints",
          summary:
            rawScore >= 72
              ? `Engineered an inventive plan under tight constraints during ${brief.title}, signaling sharp improvisation to the cast.`
              : `Left key constraints under-used during ${brief.title}, raising questions about execution under unusual pressure.`,
          sentiment: rawScore >= 72 ? "positive" : "negative",
        },
      ],
      highlights,
      aiSource: evalData.source,
      modelUsed: evalData.modelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  const wordCount = solution.trim() ? solution.trim().split(/\s+/).length : 0;

  return (
    <TrialShell
      title="Impossible Constraints"
      subtitle="Engineer a practical, inventive solution that actively exploits every bizarre constraint."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 7 of 8" : "Skill Arena · Creativity")}
      timeRemainingSec={phase === "active" ? remainingSec : brief.timeLimitSec}
      totalTimeSec={brief.timeLimitSec}
      inRedZone={phase === "active" && remainingSec <= 45}
      progressLabel="Rubric evaluated"
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            You will receive a procedurally combined crisis scenario and three strict physical
            constraints. Gemini grades your plan honestly across Originality, Real-World Feasibility,
            and Constraint Leverage, calling out both what worked and what would fail in real life.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Reveal scenario &amp; start clock
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-2 border-b border-hairline pb-5">
            <h2 className="font-display text-xl font-semibold text-brass">{brief.title}</h2>
            <p className="text-base text-ink">{brief.scenario}</p>
          </div>

          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-ink">Mandatory constraints</div>
            <ul className="space-y-2 text-sm text-ink-muted">
              {brief.constraints.map((c, idx) => (
                <li key={idx} className="rounded-lg bg-panel px-4 py-2.5 text-ink">
                  {idx + 1}. {c}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="creative-plan" className="block text-sm font-medium text-ink">
                Your execution plan
              </label>
              <span className="text-xs text-ink-muted tabular-nums">
                {wordCount} {wordCount === 1 ? "word" : "words"} · {solution.length}/2500
              </span>
            </div>
            <textarea
              id="creative-plan"
              rows={6}
              maxLength={2500}
              value={solution}
              onChange={(e) => setSolution(e.target.value)}
              disabled={phase !== "active"}
              placeholder="Walk through exactly how you use the available items and respect every restriction..."
              className="w-full rounded-xl border border-hairline-strong bg-panel p-4 text-base text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => void submitPlan()}
            disabled={phase !== "active" || solution.trim().length < 8}
            className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-40"
          >
            {phase === "submitting" ? "Evaluating execution plan..." : "Submit execution plan"}
          </button>
        </div>
      )}
    </TrialShell>
  );
}
