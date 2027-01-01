"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeDifficultyAdjustedAccuracy,
  createAdaptiveState,
  stepAdaptiveDifficulty,
} from "@/lib/adaptive";
import { studioAudio } from "@/lib/audio";
import {
  analyzeDecisionHesitation,
  analyzePostErrorTilt,
  buildWeaknessFromHesitation,
  buildWeaknessFromTilt,
} from "@/lib/telemetry";
import { generateAlibiCases, type AlibiField } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

export function AlibiRoomTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const cases = useMemo(() => generateAlibiCases(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [caseIdx, setCaseIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(18);
  const [flaggedKeys, setFlaggedKeys] = useState<Set<AlibiField["key"]>>(new Set());

  const startedAtRef = useRef(0);
  const caseStartedAtRef = useRef(0);
  const caseTimeLimitRef = useRef(18);
  const flaggedKeysRef = useRef<Set<AlibiField["key"]>>(new Set());
  const caseIdxRef = useRef(0);
  caseIdxRef.current = caseIdx;
  const submittingCaseRef = useRef(false);
  const finishedRef = useRef(false);
  const adaptiveRef = useRef(createAdaptiveState(1.0));
  const toggleRevisionsRef = useRef(0);
  const caseRecordsRef = useRef<Array<{ correct: boolean; difficultyTier: number }>>([]);
  const statsRef = useRef({ truePos: 0, falsePos: 0, missed: 0, totalContradictions: 0 });
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const currentCase = cases[caseIdx];

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(
        0,
        caseTimeLimitRef.current - (Date.now() - caseStartedAtRef.current) / 1000
      );
      setRemainingSec(left);
      if (left <= 0) {
        submitCase(new Set(flaggedKeysRef.current));
      }
    }, 150);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, caseIdx]);

  function startTrial() {
    startedAtRef.current = Date.now();
    caseStartedAtRef.current = Date.now();
    adaptiveRef.current = createAdaptiveState(1.0);
    toggleRevisionsRef.current = 0;
    caseRecordsRef.current = [];
    telemetryRef.current = [];
    statsRef.current = { truePos: 0, falsePos: 0, missed: 0, totalContradictions: 0 };
    caseTimeLimitRef.current = cases[0].timeLimitSec;
    flaggedKeysRef.current = new Set();
    submittingCaseRef.current = false;
    finishedRef.current = false;
    setCaseIdx(0);
    setFlaggedKeys(new Set());
    setRemainingSec(cases[0].timeLimitSec);
    setPhase("active");
    studioAudio.play("confirm");
  }

  function toggleField(key: AlibiField["key"]) {
    if (submittingCaseRef.current || finishedRef.current) return;
    setFlaggedKeys((prev) => {
      const copy = new Set(prev);
      if (copy.has(key)) {
        copy.delete(key);
        toggleRevisionsRef.current += 1;
        if (toggleRevisionsRef.current <= 50) {
          telemetryRef.current.push({
            type: "field_toggle",
            ts: Date.now(),
          });
        }
      } else {
        copy.add(key);
      }
      flaggedKeysRef.current = copy;
      return copy;
    });
    studioAudio.play("tick");
  }

  function submitCase(selected: Set<AlibiField["key"]>) {
    if (submittingCaseRef.current || finishedRef.current) return;
    const idx = caseIdxRef.current;
    const activeCase = cases[idx];
    if (!activeCase) return;
    submittingCaseRef.current = true;

    let tp = 0;
    let fp = 0;
    let missed = 0;
    let actualCount = 0;

    for (const field of activeCase.fields) {
      const userFlagged = selected.has(field.key);
      if (field.isContradiction) {
        actualCount += 1;
        if (userFlagged) tp += 1;
        else missed += 1;
      } else if (userFlagged) {
        fp += 1;
      }
    }

    statsRef.current.truePos += tp;
    statsRef.current.falsePos += fp;
    statsRef.current.missed += missed;
    statsRef.current.totalContradictions += actualCount;

    const perfect = activeCase.isCleanAlibi
      ? selected.size === 0
      : missed === 0 && fp === 0;
    const reactionMs = Date.now() - caseStartedAtRef.current;
    const tierSnapshot = adaptiveRef.current.tier;
    studioAudio.play(perfect ? "confirm" : "error");

    telemetryRef.current.push({
      type: "alibi_audit",
      ts: Date.now(),
      reactionMs,
      correct: perfect,
      meta: {
        caseNumber: activeCase.caseNumber,
        isCleanAlibi: activeCase.isCleanAlibi,
        tp,
        fp,
        missed,
        difficultyTier: tierSnapshot,
      },
    });

    caseRecordsRef.current.push({ correct: perfect, difficultyTier: tierSnapshot });
    adaptiveRef.current = stepAdaptiveDifficulty(adaptiveRef.current, {
      correct: perfect,
      reactionMs,
      fastThresholdMs: 9500,
    });

    if (idx + 1 >= cases.length) {
      finalize();
    } else {
      const nextIdx = idx + 1;
      const nextLimit = Math.max(
        12,
        Math.min(20, Math.round(cases[nextIdx].timeLimitSec / Math.pow(adaptiveRef.current.tier, 0.45)))
      );
      caseTimeLimitRef.current = nextLimit;
      caseStartedAtRef.current = Date.now();
      flaggedKeysRef.current = new Set();
      caseIdxRef.current = nextIdx;
      setCaseIdx(nextIdx);
      setFlaggedKeys(new Set());
      setRemainingSec(nextLimit);
      submittingCaseRef.current = false;
    }
  }

  function finalize() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase("done");
    const { truePos, falsePos, missed, totalContradictions } = statsRef.current;
    const recall = totalContradictions > 0 ? Math.round((truePos / totalContradictions) * 100) : 0;
    const precision =
      truePos + falsePos > 0 ? Math.round((truePos / (truePos + falsePos)) * 100) : 0;
    const baseScore = Math.round(recall * 0.62 + precision * 0.38 - falsePos * 3);
    const irt = computeDifficultyAdjustedAccuracy(caseRecordsRef.current, baseScore);
    const blended =
      adaptiveRef.current.peakTier > 1.05
        ? Math.max(baseScore, Math.round(baseScore * 0.65 + irt.difficultyAdjustedScore * 0.35))
        : baseScore;
    const rawScore = Math.max(12, Math.min(98, blended));

    const hesitation = analyzeDecisionHesitation(telemetryRef.current);
    const tilt = analyzePostErrorTilt(telemetryRef.current, ["alibi_audit"]);
    const weaknesses: WeaknessSignal[] = [];
    if (missed >= 2 || falsePos >= 3) {
      weaknesses.push({
        id: "detail_miss",
        domain: "observation",
        title: "Forensic discrepancy blind spots",
        severity: missed >= 4 || falsePos >= 4 ? "high" : "moderate",
        evidence: `Missed ${missed} injected witness contradiction${missed === 1 ? "" : "s"} and logged ${falsePos} false flag${falsePos === 1 ? "" : "s"} across 5 timed audits.`,
        trialId: "alibi-room",
      });
    }
    weaknesses.push(
      ...buildWeaknessFromHesitation(hesitation, "observation", "alibi-room", rawScore),
      ...buildWeaknessFromTilt(tilt, "observation", "alibi-room")
    );

    const result: TrialResult = {
      trialId: "alibi-room",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "observation",
      rawScore,
      subMetrics: {
        recall,
        precision,
        missed,
        falsePos,
        peakDifficultyTier: adaptiveRef.current.peakTier,
      },
      domainContributions: {
        observation: rawScore,
        logic: Math.max(25, Math.min(95, precision)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        `Caught ${truePos} of ${totalContradictions} subtle witness contradictions (${recall}% recall, ${precision}% precision).`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="The Alibi Room"
      subtitle="Compare the official security log against each suspect's statement and flag every contradiction."
      stepLabel={stepLabel ?? "Skill Arena · Observation"}
      timeRemainingSec={phase === "active" ? remainingSec : 18}
      totalTimeSec={caseTimeLimitRef.current}
      inRedZone={phase === "active" && remainingSec <= 5}
      progressLabel={
        phase === "active" ? `Case ${caseIdx + 1} of ${cases.length}` : "5 timed forensic cases"
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Each case lasts 18 seconds. Compare the official security log against the suspect&apos;s
            statement for subtle contradictions (swapped digits, shifted doors, altered timestamps).
            Click every row that disagrees, then lock your audit. Note: some suspects are telling
            the complete truth with 0 contradictions. If every detail matches, submit with nothing
            flagged.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Open Case 1
          </button>
        </div>
      ) : currentCase ? (
        <div className="space-y-6">
          <div className="flex items-baseline justify-between border-b border-hairline pb-3">
            <h2 className="font-display text-xl font-semibold text-ink">
              Subject: {currentCase.suspectName}
            </h2>
            <span className="text-sm text-ink-muted">
              Select all mismatched rows ({flaggedKeys.size} flagged)
            </span>
          </div>

          <div className="rounded-xl border border-hairline bg-obsidian/70 px-4 py-3.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-brass">
              Recorded witness statement
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-ink">
              &ldquo;{currentCase.witnessTranscript}&rdquo;
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="hidden px-4 text-sm font-medium text-ink-muted sm:grid sm:grid-cols-12">
              <div className="col-span-3">Field</div>
              <div className="col-span-4">Official log</div>
              <div className="col-span-5">Witness statement</div>
            </div>

            {currentCase.fields.map((field) => {
              const selected = flaggedKeys.has(field.key);
              return (
                <button
                  key={field.key}
                  type="button"
                  onClick={() => toggleField(field.key)}
                  className={`flex w-full flex-col gap-2 rounded-xl border px-4 py-3.5 text-left text-sm transition-colors duration-150 sm:grid sm:grid-cols-12 sm:items-center sm:gap-2 ${
                    selected
                      ? "border-brass bg-brass-dim text-ink"
                      : "border-hairline bg-panel text-ink hover:border-hairline-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:block">
                    <span className="font-medium text-ink-muted">{field.label}</span>
                    {selected ? (
                      <span className="text-xs font-semibold text-brass sm:hidden">Flagged</span>
                    ) : null}
                  </div>
                  <div className="sm:col-span-4 tabular-nums">
                    <span className="text-xs font-medium text-ink-muted sm:hidden">Official: </span>
                    <span className="font-semibold text-ink">{field.officialValue}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-5 tabular-nums">
                    <div>
                      <span className="text-xs font-medium text-ink-muted sm:hidden">Witness: </span>
                      <span className="font-semibold text-ink">{field.witnessValue}</span>
                    </div>
                    {selected ? (
                      <span className="hidden text-sm font-semibold text-brass sm:inline">
                        Flagged
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => submitCase(new Set(flaggedKeysRef.current))}
            className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Lock audit &amp; continue
          </button>
        </div>
      ) : null}
    </TrialShell>
  );
}
