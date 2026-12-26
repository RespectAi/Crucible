"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import { generateAlibiCases, type AlibiField } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

export function AlibiRoomTrial({ seed, mode, onComplete }: TrialComponentProps) {
  const cases = useMemo(() => generateAlibiCases(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [caseIdx, setCaseIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(18);
  const [flaggedKeys, setFlaggedKeys] = useState<Set<AlibiField["key"]>>(new Set());

  const startedAtRef = useRef(0);
  const caseStartedAtRef = useRef(0);
  const statsRef = useRef({ truePos: 0, falsePos: 0, missed: 0, totalContradictions: 0 });
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const currentCase = cases[caseIdx];

  useEffect(() => {
    if (phase !== "active" || !currentCase) return;
    const timer = window.setInterval(() => {
      const left = Math.max(
        0,
        currentCase.timeLimitSec - (Date.now() - caseStartedAtRef.current) / 1000
      );
      setRemainingSec(left);
      if (left <= 0) {
        submitCase(new Set(flaggedKeys));
      }
    }, 150);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, caseIdx, flaggedKeys, currentCase]);

  function startTrial() {
    startedAtRef.current = Date.now();
    caseStartedAtRef.current = Date.now();
    telemetryRef.current = [];
    statsRef.current = { truePos: 0, falsePos: 0, missed: 0, totalContradictions: 0 };
    setCaseIdx(0);
    setFlaggedKeys(new Set());
    setRemainingSec(cases[0].timeLimitSec);
    setPhase("active");
    studioAudio.play("confirm");
  }

  function toggleField(key: AlibiField["key"]) {
    setFlaggedKeys((prev) => {
      const copy = new Set(prev);
      if (copy.has(key)) copy.delete(key);
      else copy.add(key);
      return copy;
    });
    studioAudio.play("tick");
  }

  function submitCase(selected: Set<AlibiField["key"]>) {
    if (!currentCase) return;
    let tp = 0;
    let fp = 0;
    let missed = 0;
    let actualCount = 0;

    for (const field of currentCase.fields) {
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

    const perfect = missed === 0 && fp === 0;
    studioAudio.play(perfect ? "confirm" : "error");

    telemetryRef.current.push({
      type: "alibi_audit",
      ts: Date.now(),
      reactionMs: Date.now() - caseStartedAtRef.current,
      correct: perfect,
      meta: { caseNumber: currentCase.caseNumber, tp, fp, missed },
    });

    if (caseIdx + 1 >= cases.length) {
      finalize();
    } else {
      const nextIdx = caseIdx + 1;
      setCaseIdx(nextIdx);
      setFlaggedKeys(new Set());
      caseStartedAtRef.current = Date.now();
      setRemainingSec(cases[nextIdx].timeLimitSec);
    }
  }

  function finalize() {
    setPhase("done");
    const { truePos, falsePos, missed, totalContradictions } = statsRef.current;
    const recall = totalContradictions > 0 ? Math.round((truePos / totalContradictions) * 100) : 0;
    const precision =
      truePos + falsePos > 0 ? Math.round((truePos / (truePos + falsePos)) * 100) : 0;
    const rawScore = Math.max(
      12,
      Math.min(98, Math.round(recall * 0.62 + precision * 0.38 - falsePos * 3))
    );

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

    const result: TrialResult = {
      trialId: "alibi-room",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "observation",
      rawScore,
      subMetrics: { recall, precision, missed, falsePos },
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
      stepLabel="Skill Arena · Observation"
      timeRemainingSec={phase === "active" ? remainingSec : 18}
      inRedZone={phase === "active" && remainingSec <= 5}
      progressLabel={
        phase === "active" ? `Case ${caseIdx + 1} of ${cases.length}` : "5 timed forensic cases"
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Each case lasts 18 seconds. One or two fields in the witness statement subtly contradict
            the official security log (swapped digits, shifted doors, altered timestamps). Click
            every row that disagrees, then submit your audit.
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

          <div className="space-y-2.5">
            <div className="grid grid-cols-12 px-4 text-sm font-medium text-ink-muted">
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
                  className={`grid w-full grid-cols-12 items-center rounded-xl border px-4 py-3.5 text-left text-sm transition-colors duration-150 ${
                    selected
                      ? "border-brass bg-brass-dim text-ink"
                      : "border-hairline bg-panel text-ink hover:border-hairline-strong"
                  }`}
                >
                  <div className="col-span-3 font-medium text-ink-muted">{field.label}</div>
                  <div className="col-span-4 font-semibold text-ink tabular-nums">
                    {field.officialValue}
                  </div>
                  <div className="col-span-5 flex items-center justify-between gap-2 tabular-nums">
                    <span className="font-semibold text-ink">{field.witnessValue}</span>
                    {selected ? (
                      <span className="text-sm font-semibold text-brass">Flagged</span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => submitCase(flaggedKeys)}
            className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Lock audit & continue
          </button>
        </div>
      ) : null}
    </TrialShell>
  );
}
