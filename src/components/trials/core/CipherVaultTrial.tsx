"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, GripVertical, Lock, RotateCcw, X } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import {
  analyzeDecisionHesitation,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import {
  analyzeCipherProbe,
  filterByStarterClues,
} from "@/lib/trials/cipherSolver";
import {
  CIPHER_SYMBOLS,
  evaluateCipherGuess,
  generateCipherVault,
  type CipherSymbol,
} from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface ProbeRecord {
  guess: CipherSymbol[];
  exact: number;
  misplaced: number;
  bitsGained: number;
  optimalMaxBits: number;
  contradictedStarterClue: boolean;
  contradictedPriorProbe: boolean;
}

interface DragPayload {
  symbol: CipherSymbol;
  fromSlot: number | null; // null if dragged from palette, 0..3 if dragged from a slot
}

export function CipherVaultTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const puzzle = useMemo(() => generateCipherVault(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(puzzle.timeLimitSec);
  const [currentSlots, setCurrentSlots] = useState<Array<CipherSymbol | null>>([
    null,
    null,
    null,
    null,
  ]);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [hoverSlot, setHoverSlot] = useState<number | null>(null);
  const [probes, setProbes] = useState<ProbeRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("");

  const startedAtRef = useRef<number>(0);
  const slotEditCountRef = useRef<number>(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const remainingCandidatesRef = useRef<string[][]>([]);
  const probesRef = useRef<ProbeRecord[]>([]);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      const left = Math.max(0, puzzle.timeLimitSec - elapsed);
      setRemainingSec(left);
      if (left <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        finalize(false, probesRef.current, 0);
      }
    }, 200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, puzzle.timeLimitSec]);

  function startTrial() {
    startedAtRef.current = Date.now();
    slotEditCountRef.current = 0;
    telemetryRef.current = [];
    remainingCandidatesRef.current = filterByStarterClues(puzzle.clueSpecs);
    probesRef.current = [];
    finishedRef.current = false;
    setRemainingSec(puzzle.timeLimitSec);
    setCurrentSlots([null, null, null, null]);
    setSelectedSlot(null);
    setDragPayload(null);
    setHoverSlot(null);
    setProbes([]);
    setStatusMessage("");
    setPhase("active");
    studioAudio.play("confirm");
  }

  function recordSilentSlotEdit() {
    slotEditCountRef.current += 1;
    if (slotEditCountRef.current <= 60) {
      telemetryRef.current.push({
        type: "slot_edit",
        ts: Date.now(),
      });
    }
  }

  function placeSymbolInSlot(symbol: CipherSymbol, targetSlot: number, fromSlot: number | null) {
    if (phase !== "active") return;
    recordSilentSlotEdit();
    setCurrentSlots((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(symbol);
      const displaced = next[targetSlot];

      if (fromSlot !== null) {
        // Dragged from another slot: swap or move cleanly
        if (fromSlot === targetSlot) return prev;
        next[targetSlot] = symbol;
        next[fromSlot] = displaced;
      } else {
        // Dragged or clicked from palette
        if (existingIdx !== -1 && existingIdx !== targetSlot) {
          next[existingIdx] = displaced;
        }
        next[targetSlot] = symbol;
      }
      return next;
    });
    setSelectedSlot(null);
    studioAudio.play("tick");
  }

  function handlePaletteClick(sym: CipherSymbol) {
    if (phase !== "active") return;

    // If user targeted a specific slot by clicking it first, replace/place directly there
    if (selectedSlot !== null) {
      placeSymbolInSlot(sym, selectedSlot, null);
      return;
    }

    const existingIdx = currentSlots.indexOf(sym);
    if (existingIdx !== -1) {
      clearSlot(existingIdx);
      return;
    }
    const emptyIdx = currentSlots.findIndex((s) => s === null);
    if (emptyIdx === -1) return;
    placeSymbolInSlot(sym, emptyIdx, null);
  }

  function clearSlot(idx: number) {
    recordSilentSlotEdit();
    setCurrentSlots((prev) => {
      const copy = [...prev];
      copy[idx] = null;
      return copy;
    });
    if (selectedSlot === idx) {
      setSelectedSlot(null);
    }
    studioAudio.play("tick");
  }

  function handleSlotClick(idx: number) {
    if (phase !== "active") return;
    if (selectedSlot === null) {
      setSelectedSlot(idx);
      return;
    }
    if (selectedSlot === idx) {
      setSelectedSlot(null);
      return;
    }
    // Tap-to-swap two slots smoothly (great on touchscreens!)
    recordSilentSlotEdit();
    setCurrentSlots((prev) => {
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[selectedSlot];
      next[selectedSlot] = tmp;
      return next;
    });
    setSelectedSlot(null);
    studioAudio.play("tick");
  }

  function handleDragStart(e: React.DragEvent, symbol: CipherSymbol, fromSlot: number | null) {
    const payload: DragPayload = { symbol, fromSlot };
    setDragPayload(payload);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/json", JSON.stringify(payload));
  }

  function handleSlotDrop(e: React.DragEvent, targetSlot: number) {
    e.preventDefault();
    setHoverSlot(null);
    let payload = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData("application/json");
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }
    if (payload) {
      placeSymbolInSlot(payload.symbol, targetSlot, payload.fromSlot);
    }
    setDragPayload(null);
  }

  function handlePaletteDrop(e: React.DragEvent) {
    e.preventDefault();
    setHoverSlot(null);
    let payload = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData("application/json");
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }
    // Dragging a word out of a slot back onto the palette cancels it from the slot
    if (payload && payload.fromSlot !== null) {
      clearSlot(payload.fromSlot);
    }
    setDragPayload(null);
  }

  function submitProbe() {
    if (finishedRef.current || phase !== "active" || currentSlots.some((s) => s === null)) return;
    const guess = currentSlots as CipherSymbol[];
    const { exact, misplaced } = evaluateCipherGuess(puzzle.secret, guess);
    const analysis = analyzeCipherProbe(
      remainingCandidatesRef.current,
      puzzle.clueSpecs,
      guess,
      exact,
      misplaced
    );
    remainingCandidatesRef.current = analysis.remainingAfter;

    const record: ProbeRecord = {
      guess,
      exact,
      misplaced,
      bitsGained: analysis.bitsGained,
      optimalMaxBits: analysis.optimalMaxBits,
      contradictedStarterClue: analysis.contradictedStarterClue,
      contradictedPriorProbe: analysis.contradictedPriorProbe,
    };
    const nextProbes = [...probesRef.current, record];
    probesRef.current = nextProbes;
    setProbes(nextProbes);

    telemetryRef.current.push({
      type: "cipher_probe",
      ts: Date.now(),
      remainingMs: remainingSec * 1000,
      inRedZone: remainingSec <= 25,
      correct: exact === 4,
      meta: {
        attempt: nextProbes.length,
        exact,
        misplaced,
        bitsGained: analysis.bitsGained,
        optimalMaxBits: analysis.optimalMaxBits,
        contradictedStarterClue: analysis.contradictedStarterClue,
        contradictedPriorProbe: analysis.contradictedPriorProbe,
        contradictedPrior: analysis.contradictedStarterClue || analysis.contradictedPriorProbe,
      },
    });

    if (exact === 4) {
      studioAudio.play("vault_unlock");
      finishedRef.current = true;
      finalize(true, nextProbes, remainingSec);
      return;
    }

    studioAudio.play("error");
    if (nextProbes.length >= puzzle.maxProbes) {
      finishedRef.current = true;
      finalize(false, nextProbes, remainingSec);
      return;
    }

    setStatusMessage(
      `${exact} exact slot match, ${misplaced} right symbol in wrong slot. ${puzzle.maxProbes - nextProbes.length} probes left.`
    );
    setSelectedSlot(null);
  }

  function finalize(solved: boolean, allProbes: ProbeRecord[], leftSec: number) {
    setPhase("done");
    const starterViolations = allProbes.filter((p) => p.contradictedStarterClue).length;
    // Never penalize optimal Knuth partition probes that reduce remaining candidates effectively
    const carelessPriorContradictions = allProbes.filter(
      (p) =>
        p.contradictedPriorProbe &&
        p.bitsGained < Math.max(0.75, p.optimalMaxBits * 0.55)
    ).length;
    const contradictions = starterViolations + carelessPriorContradictions;

    const infoProbes = allProbes.filter((p) => p.optimalMaxBits > 0);
    const avgBitEfficiency =
      infoProbes.length > 0
        ? Math.min(
            100,
            Math.round(
              (infoProbes.reduce(
                (sum, p) => sum + Math.min(1.15, p.bitsGained / p.optimalMaxBits),
                0
              ) /
                infoProbes.length) *
                100
            )
          )
        : solved
          ? 100
          : 50;

    const bestExact = allProbes.reduce((m, p) => Math.max(m, p.exact), 0);
    const bestPresent = allProbes.reduce((m, p) => Math.max(m, p.exact + p.misplaced), 0);

    const isAfk = allProbes.length === 0;
    const infoBonus = Math.round(((avgBitEfficiency - 60) / 40) * 8);
    const deductiveEfficiency = isAfk
      ? 12
      : Math.max(
          15,
          Math.min(
            98,
            Math.round(
              (solved
                ? 96 - (allProbes.length - 1) * 7 + infoBonus
                : 30 + bestExact * 8 + bestPresent * 3 + Math.round(avgBitEfficiency * 0.16)) -
                starterViolations * 11 -
                carelessPriorContradictions * 8
            )
          )
        );

    const timeBonus = solved ? Math.min(6, Math.round(leftSec / 20)) : 0;
    const rawScore = isAfk ? 12 : Math.max(12, Math.min(98, deductiveEfficiency + timeBonus));

    const weaknesses: WeaknessSignal[] = [];
    if (isAfk) {
      weaknesses.push({
        id: "afk_disengagement",
        domain: "logic",
        title: "Zero probes submitted before lockout",
        severity: "high",
        evidence: "The 120-second Cipher Vault clock expired with zero deductive probes attempted.",
        trialId: "cipher-vault",
      });
    } else if (contradictions >= 2) {
      weaknesses.push({
        id: "impulsive_guessing",
        domain: "logic",
        title: "Hypothesis leaps ignoring prior constraints",
        severity: contradictions >= 3 ? "high" : "moderate",
        evidence:
          starterViolations > 0
            ? `${starterViolations} probe${starterViolations === 1 ? "" : "s"} violated verified starter clues and ${carelessPriorContradictions} low-yield probe${carelessPriorContradictions === 1 ? "" : "s"} conflicted with prior feedback.`
            : `${contradictions} of your ${allProbes.length} vault probes conflicted with clues already revealed without narrowing the search space.`,
        trialId: "cipher-vault",
      });
    } else if (!solved) {
      weaknesses.push({
        id: "impulsive_guessing",
        domain: "logic",
        title: "Unresolved constraint convergence",
        severity: "moderate",
        evidence: `Vault remained locked after ${allProbes.length} probes (secret was ${puzzle.secret.join(" - ")}).`,
        trialId: "cipher-vault",
      });
    }

    const hesitation = analyzeDecisionHesitation(telemetryRef.current);
    weaknesses.push(
      ...buildWeaknessFromHesitation(hesitation, "logic", "cipher-vault", rawScore)
    );

    const result: TrialResult = {
      trialId: "cipher-vault",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "logic",
      rawScore,
      subMetrics: {
        solved: solved ? 100 : 0,
        probesUsed: allProbes.length,
        contradictions,
        starterViolations,
        avgBitEfficiency,
        deductiveEfficiency,
        slotRevisions: slotEditCountRef.current,
      },
      domainContributions: {
        logic: rawScore,
        pressure: Math.max(25, Math.min(94, solved ? 72 + timeBonus * 2 : 48)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "cipher-vault",
          summary: solved
            ? `Cracked The Cipher Vault in ${allProbes.length} probe${allProbes.length === 1 ? "" : "s"}.`
            : `Failed to unlock The Cipher Vault before probes ran out.`,
          sentiment: solved ? "positive" : "negative",
        },
      ],
      castTrustDeltas: solved ? { toby: 6, kira: 4 } : { toby: -4 },
      castThreatDeltas: solved && allProbes.length <= 3 ? { kira: 7, amara: 5 } : {},
      highlights: [
        solved
          ? `Unlocked the 4-symbol procedural vault in ${allProbes.length} probe${allProbes.length === 1 ? "" : "s"} (${avgBitEfficiency}% information efficiency, ${starterViolations} starter-clue violation${starterViolations === 1 ? "" : "s"}).`
          : `Reached ${bestExact}/4 exact matches before running out of probes (${avgBitEfficiency}% information efficiency, ${starterViolations} starter-clue violation${starterViolations === 1 ? "" : "s"}).`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="The Cipher Vault"
      subtitle="Crack the unique 4-symbol code using forensic starter clues and diagnostic probes."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 3 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? remainingSec : puzzle.timeLimitSec}
      totalTimeSec={puzzle.timeLimitSec}
      inRedZone={phase === "active" && remainingSec <= 25}
      progressLabel={`${probes.length} / ${puzzle.maxProbes} probes used`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Four unique words from six lock this vault. Drag words directly into any slot, drag
            between slots to swap positions, or cancel any slot to replace it. Each probe returns
            how many words are in the exact slot and how many belong in a different slot.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Enter the Cipher Vault
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Clues + Drag-and-Drop Builder */}
          <div className="space-y-6 lg:col-span-7">
            <div className="space-y-2.5 border-b border-hairline pb-5">
              <div className="text-sm font-semibold text-brass">Verified starter clues</div>
              <ul className="space-y-2 text-base text-ink">
                {puzzle.starterClues.map((clue, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-brass" />
                    <span>{clue}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* 4 Interactive Drag-and-Drop Vault Slots */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink-muted">
                  Drag words into slots, drag between slots to swap, or click X to remove
                </span>
                <button
                  type="button"
                  onClick={() => {
                    recordSilentSlotEdit();
                    setCurrentSlots([null, null, null, null]);
                    setSelectedSlot(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition-colors duration-150 hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear all
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {currentSlots.map((sym, idx) => {
                  const isHovered = hoverSlot === idx;
                  const isSelected = selectedSlot === idx;
                  return (
                    <div
                      key={idx}
                      draggable={Boolean(sym)}
                      onDragStart={(e) => {
                        if (sym) handleDragStart(e, sym, idx);
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setHoverSlot(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (hoverSlot !== idx) setHoverSlot(idx);
                      }}
                      onDragLeave={() => {
                        if (hoverSlot === idx) setHoverSlot(null);
                      }}
                      onDrop={(e) => handleSlotDrop(e, idx)}
                      className={`relative h-20 select-none rounded-xl border transition-colors duration-150 ${
                        isHovered
                          ? "border-brass-bright bg-brass/25 text-ink"
                          : isSelected
                            ? "border-brass bg-brass-dim ring-2 ring-brass/60 text-ink"
                            : sym
                              ? "cursor-grab border-brass bg-brass-dim text-ink active:cursor-grabbing"
                              : "border-dashed border-hairline-strong bg-panel text-ink-muted hover:border-brass/60"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSlotClick(idx)}
                        aria-label={`Slot ${idx + 1}: ${sym ?? "empty"}`}
                        className="flex h-full w-full flex-col items-center justify-center rounded-xl px-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brass"
                      >
                        <span className="text-sm font-normal text-ink-muted">Slot {idx + 1}</span>
                        <span className="mt-0.5 flex items-center gap-1 font-display text-base">
                          {sym ? <GripVertical className="h-3.5 w-3.5 text-brass" /> : null}
                          <span>{sym ?? (isHovered ? "Drop here" : "Empty")}</span>
                        </span>
                      </button>

                      {sym ? (
                        <button
                          type="button"
                          aria-label={`Remove ${sym} from Slot ${idx + 1}`}
                          onClick={() => clearSlot(idx)}
                          className="absolute top-1.5 right-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md bg-obsidian/70 text-ink-muted transition-colors duration-150 hover:bg-redzone hover:text-ink"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {selectedSlot !== null ? (
                <p className="mt-2 text-sm text-brass">
                  Slot {selectedSlot + 1} selected: click another slot to swap, or click any word
                  below to place it here.
                </p>
              ) : null}
            </div>

            {/* Draggable Symbol Palette (also acts as a drop-to-remove zone) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }}
              onDrop={handlePaletteDrop}
              className="grid grid-cols-3 gap-2.5"
            >
              {CIPHER_SYMBOLS.map((sym) => {
                const usedIdx = currentSlots.indexOf(sym);
                const used = usedIdx !== -1;
                return (
                  <button
                    key={sym}
                    type="button"
                    draggable
                    onDragStart={(e) => handleDragStart(e, sym, used ? usedIdx : null)}
                    onDragEnd={() => {
                      setDragPayload(null);
                      setHoverSlot(null);
                    }}
                    onClick={() => handlePaletteClick(sym)}
                    className={`flex cursor-grab items-center justify-center gap-1.5 rounded-xl border px-3 py-3 font-display text-sm font-semibold transition-colors duration-150 active:cursor-grabbing ${
                      used
                        ? "border-brass bg-brass text-obsidian"
                        : "border-hairline-strong bg-panel text-ink hover:border-brass"
                    }`}
                  >
                    <GripVertical className="h-3.5 w-3.5 opacity-60" />
                    <span>{sym}</span>
                  </button>
                );
              })}
            </div>

            {statusMessage ? (
              <p role="status" aria-live="polite" className="text-sm font-medium text-brass">
                {statusMessage}
              </p>
            ) : null}

            <button
              type="button"
              onClick={submitProbe}
              disabled={currentSlots.some((s) => s === null)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Lock className="h-4 w-4" />
              Test vault combination
            </button>
          </div>

          {/* Right: Probe History */}
          <div className="border-t border-hairline pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-7 lg:pt-0">
            <div className="mb-3 text-sm font-semibold text-ink">Diagnostic probe log</div>
            {probes.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No probes submitted yet. Your current arrangement stays in the slots after each
                probe so you can tweak or swap individual words quickly.
              </p>
            ) : (
              <div className="space-y-3">
                {probes.map((probe, idx) => {
                  const pins: Array<"exact" | "misplaced" | "miss"> = [
                    ...Array<"exact">(probe.exact).fill("exact"),
                    ...Array<"misplaced">(probe.misplaced).fill("misplaced"),
                    ...Array<"miss">(Math.max(0, 4 - probe.exact - probe.misplaced)).fill("miss"),
                  ];

                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-hairline bg-panel px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-ink-muted tabular-nums">
                          Probe {idx + 1}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                            {pins.map((pin, pIdx) => (
                              <span
                                key={pIdx}
                                className={`h-2.5 w-2.5 rounded-full ${
                                  pin === "exact"
                                    ? "bg-brass"
                                    : pin === "misplaced"
                                      ? "border-2 border-brass bg-transparent"
                                      : "bg-hairline-strong"
                                }`}
                              />
                            ))}
                          </span>
                          <span className="font-semibold text-ink tabular-nums">
                            {probe.exact} exact · {probe.misplaced} misplaced
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-4 gap-1.5 text-center font-display text-sm font-medium text-ink">
                        {probe.guess.map((g, gIdx) => (
                          <span key={gIdx} className="rounded bg-studio py-1">
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </TrialShell>
  );
}
