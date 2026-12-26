"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import type { EvaluateResponse } from "@/lib/ai/fallback";
import { generateCreativityBrief } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

export function ImpossibleConstraintsTrial({
  seed,
  mode,
  onComplete,
}: TrialComponentProps) {
  const brief = useMemo(() => generateCreativityBrief(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(brief.timeLimitSec);
  const [solution, setSolution] = useState("");

  const startedAtRef = useRef(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, brief.timeLimitSec - (Date.now() - startedAtRef.current) / 1000);
      setRemainingSec(left);
      if (left <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        submitPlan();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, solution, brief.timeLimitSec]);

  function startTrial() {
    startedAtRef.current = Date.now();
    telemetryRef.current = [];
    finishedRef.current = false;
    setSolution("");
    setRemainingSec(brief.timeLimitSec);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function submitPlan() {
    if (phase === "submitting" || phase === "done") return;
    finishedRef.current = true;
    setPhase("submitting");
    studioAudio.play("confirm");

    const text = solution.trim() || "No plan submitted before timer expired.";
    telemetryRef.current.push({
      type: "creativity_submission",
      ts: Date.now(),
      remainingMs: remainingSec * 1000,
      meta: { wordCount: text.split(/\s+/).length },
    });

    let evalData: EvaluateResponse | null = null;
    try {
      const res = await fetch("/api/ai/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "creativity",
          promptTitle: brief.title,
          promptContext: brief.scenario,
          constraints: brief.constraints,
          submission: text,
        }),
      });
      if (res.ok) {
        evalData = (await res.json()) as EvaluateResponse;
      }
    } catch {
      // Fallback handled below
    }

    const rawScore = evalData?.overallScore ?? 45;
    const weaknesses: WeaknessSignal[] = [];
    if (evalData?.weaknessDetected || rawScore < 62) {
      weaknesses.push({
        id: "detail_miss",
        domain: "creativity",
        title: "Under-leveraged constraints under time pressure",
        severity: rawScore < 48 ? "high" : "moderate",
        evidence:
          evalData?.weaknessNote ??
          "Plan left key physical constraints unused or lacked concrete step-by-step mechanics.",
        trialId: "impossible-constraints",
      });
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
        originality: evalData?.axes.clarityOrOriginality ?? rawScore,
        feasibility: evalData?.axes.substanceOrFeasibility ?? rawScore,
        constraintLeverage: evalData?.axes.persuasionOrConstraints ?? rawScore,
      },
      domainContributions: {
        creativity: rawScore,
        adaptability: Math.max(25, Math.min(95, rawScore)),
        logic: evalData?.axes.substanceOrFeasibility ?? rawScore,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        evalData?.strengthNote ??
          `Submitted a ${text.split(/\s+/).length}-word constrained survival plan evaluated at ${rawScore}/100.`,
      ],
      aiSource: evalData?.source ?? "fallback",
      modelUsed: evalData?.modelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  return (
    <TrialShell
      title="Impossible Constraints"
      subtitle="Engineer a practical, inventive solution that actively exploits every bizarre constraint."
      stepLabel={mode === "gauntlet" ? "Trial 7 of 8" : "Skill Arena · Creativity"}
      timeRemainingSec={phase === "active" ? remainingSec : brief.timeLimitSec}
      inRedZone={phase === "active" && remainingSec <= 45}
      progressLabel="Gemini rubric graded"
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
            Reveal scenario & start clock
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
            <label htmlFor="creative-plan" className="block text-sm font-medium text-ink">
              Your execution plan
            </label>
            <textarea
              id="creative-plan"
              rows={6}
              value={solution}
              onChange={(e) => setSolution(e.target.value)}
              disabled={phase !== "active"}
              placeholder="Walk through exactly how you use the available items and respect every restriction..."
              className="w-full rounded-xl border border-hairline-strong bg-panel p-4 text-base text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={submitPlan}
            disabled={phase !== "active" || solution.trim().length < 8}
            className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-40"
          >
            {phase === "submitting" ? "Scoring with Gemini..." : "Submit execution plan"}
          </button>
        </div>
      )}
    </TrialShell>
  );
}
