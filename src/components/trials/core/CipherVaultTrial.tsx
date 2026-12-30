"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, GripVertical, Lock, RotateCcw, X } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import {
  analyzeDecisionHesitation,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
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
  contradictedPrior: boolean;
}

interface DragPayload {
  symbol: CipherSymbol;
  fromSlot: number | null; // null if dragged from palette, 0..3 if dragged from a slot
}

export function CipherVaultTrial({ seed, mode, onComplete }: TrialComponentProps) {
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
  const finishedRef = useRef(false);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      const left = Math.max(0, puzzle.timeLimitSec - elapsed);
      setRemainingSec(left);
      if (left <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        finalize(false, probes, 0);
      }
    }, 200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, probes, puzzle.timeLimitSec]);

  function startTrial() {
    startedAtRef.current = Date.now();
    slotEditCountRef.current = 0;
    telemetryRef.current = [];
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

  function checkContradiction(guess: CipherSymbol[], prior: ProbeRecord[]): boolean {
    for (const prev of prior) {
      if (prev.guess.every((g, i) => g === guess[i])) return true;
      const sim = evaluateCipherGuess(guess, prev.guess);
      if (sim.exact !== prev.exact || sim.misplaced !== prev.misplaced) {
        return true;
      }
    }
    return false;
  }

  function submitProbe() {
    if (phase !== "active" || currentSlots.some((s) => s === null)) return;
    const guess = currentSlots as CipherSymbol[];
    const { exact, misplaced } = evaluateCipherGuess(puzzle.secret, guess);
    const contradictedPrior = checkContradiction(guess, probes);
    const record: ProbeRecord = { guess, exact, misplaced, contradictedPrior };
    const nextProbes = [...probes, record];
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
        contradictedPrior,
      },
    });

    if (exact === 4) {
      studioAudio.play("confirm");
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
    const contradictions = allProbes.filter((p) => p.contradictedPrior).length;
    const bestExact = allProbes.reduce((m, p) => Math.max(m, p.exact), 0);
    const bestPresent = allProbes.reduce((m, p) => Math.max(m, p.exact + p.misplaced), 0);

    const deductiveEfficiency = Math.max(
      15,
      Math.min(
        98,
        Math.round(
          (solved ? 96 - (allProbes.length - 1) * 8 : 34 + bestExact * 9 + bestPresent * 4) -
            contradictions * 11
        )
      )
    );

    const timeBonus = solved ? Math.min(8, Math.round(leftSec / 18)) : 0;
    const rawScore = Math.max(12, Math.min(98, deductiveEfficiency + timeBonus));

    const weaknesses: WeaknessSignal[] = [];
    if (contradictions >= 2) {
      weaknesses.push({
        id: "impulsive_guessing",
        domain: "logic",
        title: "Hypothesis leaps ignoring prior constraints",
        severity: contradictions >= 3 ? "high" : "moderate",
        evidence: `${contradictions} of your ${allProbes.length} vault probes contradicted exact clues already revealed by earlier attempts.`,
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
          ? `Unlocked the 4-symbol procedural vault in ${allProbes.length} probe${allProbes.length === 1 ? "" : "s"} with ${contradictions} constraint contradiction${contradictions === 1 ? "" : "s"}.`
          : `Reached ${bestExact}/4 exact matches before running out of probes; ${contradictions} attempt${contradictions === 1 ? "" : "s"} conflicted with earlier clue rows.`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="The Cipher Vault"
      subtitle="Crack the unique 4-symbol code using forensic starter clues and diagnostic probes."
      stepLabel={mode === "gauntlet" ? "Trial 3 of 6" : "Arena drill"}
      timeRemainingSec={phase === "active" ? remainingSec : puzzle.timeLimitSec}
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
                      onClick={() => handleSlotClick(idx)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSlotClick(idx);
                        }
                      }}
                      className={`relative flex h-20 select-none flex-col items-center justify-center rounded-xl border px-2 text-sm font-semibold transition-colors duration-150 ${
                        isHovered
                          ? "border-brass-bright bg-brass/25 text-ink"
                          : isSelected
                            ? "border-brass bg-brass-dim ring-2 ring-brass/60 text-ink"
                            : sym
                              ? "cursor-grab border-brass bg-brass-dim text-ink active:cursor-grabbing"
                              : "cursor-pointer border-dashed border-hairline-strong bg-panel text-ink-muted hover:border-brass/60"
                      }`}
                    >
                      {sym ? (
                        <button
                          type="button"
                          aria-label={`Remove ${sym} from Slot ${idx + 1}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            clearSlot(idx);
                          }}
                          className="absolute top-1.5 right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md bg-obsidian/70 text-ink-muted transition-colors duration-150 hover:bg-redzone hover:text-ink"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}

                      <span className="text-sm font-normal text-ink-muted">Slot {idx + 1}</span>
                      <span className="mt-0.5 flex items-center gap-1 font-display text-base">
                        {sym ? <GripVertical className="h-3.5 w-3.5 text-brass" /> : null}
                        <span>{sym ?? (isHovered ? "Drop here" : "Empty")}</span>
                      </span>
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
              <p className="text-sm font-medium text-brass">{statusMessage}</p>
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
                {probes.map((probe, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-hairline bg-panel px-4 py-3"
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-ink-muted tabular-nums">
                        Probe {idx + 1}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {probe.exact} exact · {probe.misplaced} misplaced
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5 text-center font-display text-sm font-medium text-ink">
                      {probe.guess.map((g, gIdx) => (
                        <span key={gIdx} className="rounded bg-studio py-1">
                          {g}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </TrialShell>
  );
}
