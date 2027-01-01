"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Download, Printer, Upload } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { ArchetypeCard } from "@/components/dossier/ArchetypeCard";
import { BehavioralReceipts } from "@/components/dossier/BehavioralReceipts";
import { DossierDebriefRoom } from "@/components/dossier/DossierDebriefRoom";
import { ForensicReplayTimeline } from "@/components/dossier/ForensicReplayTimeline";
import { LongitudinalProfileCard } from "@/components/dossier/LongitudinalProfileCard";
import { RadarComparisonChart } from "@/components/dossier/RadarComparisonChart";
import { ShowFitMatrix } from "@/components/dossier/ShowFitMatrix";
import { WeaknessPlaybook } from "@/components/dossier/WeaknessPlaybook";
import { studioAudio } from "@/lib/audio";
import { compareToBenchmark } from "@/lib/benchmarks";
import { computeLongitudinalProfile } from "@/lib/longitudinal";
import { exportProfileJson, importProfileJson, loadProfile } from "@/lib/storage";
import {
  ARENA_DOMAINS,
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type ContestantProfile,
  type CoreSkillDomain,
} from "@/lib/types";

type DossierTabId = "profile" | "forensics" | "longitudinal" | "playbook";

const DOSSIER_TABS: Array<{ id: DossierTabId; label: string; shortLabel: string }> = [
  { id: "profile", label: "Profile & Calibration", shortLabel: "Profile" },
  { id: "forensics", label: "Forensic Replay", shortLabel: "Forensics" },
  { id: "longitudinal", label: "Longitudinal Forecast", shortLabel: "Forecast" },
  { id: "playbook", label: "Playbook & Debrief Room", shortLabel: "Playbook" },
];

export default function DossierPage() {
  const [profile, setProfile] = useState<ContestantProfile | null>(null);
  const [selectedRunIdx, setSelectedRunIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<DossierTabId>("profile");
  const [compareTarget, setCompareTarget] = useState<string>("none");
  const [importStatus, setImportStatus] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const revealPlayedRef = useRef(false);

  useEffect(() => {
    setProfile(loadProfile());
  }, []);

  const runs = profile?.gauntletRuns ?? [];
  const activeDossier = runs[selectedRunIdx] ?? null;

  useEffect(() => {
    if (activeDossier && !revealPlayedRef.current) {
      revealPlayedRef.current = true;
      studioAudio.play("dossier_reveal");
    }
  }, [activeDossier]);

  // Auto-select challenger comparison when viewing a duel run, or reset invalid self-compare
  useEffect(() => {
    if (!activeDossier) {
      setCompareTarget("none");
      return;
    }
    if (activeDossier.challengerMeta?.coreScores) {
      setCompareTarget("challenger");
      return;
    }
    if (compareTarget === activeDossier.runId || compareTarget === "challenger") {
      setCompareTarget("none");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDossier?.runId]);

  const compareSelection = useMemo((): {
    scores: Partial<Record<CoreSkillDomain, number>> | null;
    label: string;
  } => {
    if (!activeDossier || compareTarget === "none") {
      return { scores: null, label: "" };
    }
    if (compareTarget === "challenger" && activeDossier.challengerMeta?.coreScores) {
      return {
        scores: activeDossier.challengerMeta.coreScores,
        label: `Challenger: ${activeDossier.challengerMeta.handle}`,
      };
    }
    const targetIdx = runs.findIndex((r) => r.runId === compareTarget);
    if (targetIdx >= 0 && targetIdx !== selectedRunIdx) {
      const target = runs[targetIdx];
      return {
        scores: target.coreScores,
        label: `Run ${runs.length - targetIdx}: ${target.archetype.title}`,
      };
    }
    return { scores: null, label: "" };
  }, [activeDossier, compareTarget, runs, selectedRunIdx]);

  const longitudinal = useMemo(
    () => (profile ? computeLongitudinalProfile(profile) : null),
    [profile]
  );

  function handleExport() {
    if (!profile) return;
    const blob = new Blob([exportProfileJson(profile)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `crucible-profile-${profile.handle.toLowerCase().replace(/\s+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = importProfileJson(String(reader.result ?? ""));
      if (parsed) {
        setProfile(parsed);
        setSelectedRunIdx(0);
        setImportStatus("Profile imported.");
      } else {
        setImportStatus("Invalid profile JSON file.");
      }
    };
    reader.readAsText(file);
    // Reset input value so re-importing the same filename triggers onChange again
    e.target.value = "";
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const currentIndex = DOSSIER_TABS.findIndex((t) => t.id === activeTab);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = DOSSIER_TABS[(currentIndex + 1) % DOSSIER_TABS.length];
      setActiveTab(next.id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev =
        DOSSIER_TABS[(currentIndex - 1 + DOSSIER_TABS.length) % DOSSIER_TABS.length];
      setActiveTab(prev.id);
    }
  }

  const hasActiveCompare = Boolean(
    compareSelection.scores &&
      CORE_DOMAINS.some((domain) => typeof compareSelection.scores?.[domain] === "number")
  );

  const showCompareSelect = Boolean(
    activeDossier && (runs.length > 1 || activeDossier.challengerMeta?.coreScores)
  );

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      <StudioHeader />

      <main
        id="main-content"
        className="mx-auto max-w-6xl space-y-8 px-5 py-10 sm:px-8 sm:py-12"
      >
        {!activeDossier ? (
          <div className="space-y-8">
            <section className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-hairline bg-studio p-8 sm:p-12">
              <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
                Your Performance Dossier is not unlocked yet
              </h1>
              <p className="text-base text-ink-muted">
                Complete a Standard (6-trial) or Pro Season (8-trial) Gauntlet to uncover your
                dominant archetype, self-belief vs reality radar, forensic behavioral receipts, and
                targeted weaknesses playbook.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  href="/gauntlet"
                  className="inline-flex items-center gap-2 rounded-xl bg-brass px-6 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
                >
                  <span>Start Season Gauntlet</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/arena"
                  className="text-sm font-semibold text-ink-muted transition-colors duration-150 hover:text-ink"
                >
                  Or explore Skill Arena drills
                </Link>
              </div>
            </section>
            {longitudinal && longitudinal.totalEvaluations > 0 ? (
              <LongitudinalProfileCard longitudinal={longitudinal} />
            ) : null}
          </div>
        ) : (
          <>
            {/* Utility Bar */}
            <div className="no-print flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
                {runs.length > 1 ? (
                  <div className="flex w-full min-w-0 flex-1 items-center gap-2 sm:w-auto sm:flex-none">
                    <label htmlFor="run-select" className="shrink-0 text-sm text-ink-muted">
                      Season
                    </label>
                    <select
                      id="run-select"
                      value={selectedRunIdx}
                      onChange={(e) => setSelectedRunIdx(Number(e.target.value))}
                      className="min-w-0 max-w-full flex-1 rounded-lg border border-hairline-strong bg-studio px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none sm:flex-none"
                    >
                      {runs.map((run, idx) => (
                        <option key={run.runId} value={idx}>
                          Run {runs.length - idx}: {run.archetype.title} (
                          {new Date(run.createdAt).toLocaleDateString()})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <span className="text-sm text-ink-muted">
                    {activeDossier.seasonFormat === "pro"
                      ? "Pro Season (8 trials) · "
                      : "Standard Season (6 trials) · "}
                    Completed {new Date(activeDossier.createdAt).toLocaleString()}
                  </span>
                )}

                {showCompareSelect ? (
                  <div className="flex w-full min-w-0 flex-1 items-center gap-2 sm:w-auto sm:flex-none">
                    <label htmlFor="compare-select" className="shrink-0 text-sm text-ink-muted">
                      Compare
                    </label>
                    <select
                      id="compare-select"
                      value={compareTarget}
                      onChange={(e) => setCompareTarget(e.target.value)}
                      className="min-w-0 max-w-full flex-1 rounded-lg border border-hairline-strong bg-studio px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none sm:flex-none"
                    >
                      <option value="none">No comparison</option>
                      {activeDossier.challengerMeta?.coreScores ? (
                        <option value="challenger">
                          Challenger: {activeDossier.challengerMeta.handle}
                        </option>
                      ) : null}
                      {runs.map((run, idx) =>
                        idx === selectedRunIdx ? null : (
                          <option key={run.runId} value={run.runId}>
                            Run {runs.length - idx}: {run.archetype.title}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {importStatus ? (
                  <span role="status" aria-live="polite" className="text-sm text-brass">
                    {importStatus}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                >
                  <Download className="h-4 w-4" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                >
                  <Upload className="h-4 w-4" />
                  Import
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                >
                  <Printer className="h-4 w-4" />
                  Print / PDF
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </div>
            </div>

            {/* Cover Sheet (always visible on screen and print) */}
            <ArchetypeCard dossier={activeDossier} />

            {/* 4-Tab Studio Intelligence Console */}
            <div
              role="tablist"
              aria-label="Dossier intelligence sections"
              onKeyDown={handleTabKeyDown}
              className="no-print flex gap-1.5 overflow-x-auto rounded-xl border border-hairline bg-studio p-1.5"
            >
              {DOSSIER_TABS.map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`panel-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass sm:px-4 sm:py-2.5 sm:text-sm ${
                      isSelected
                        ? "bg-brass text-obsidian"
                        : "text-ink-muted hover:bg-panel hover:text-ink"
                    }`}
                  >
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{tab.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Profile & Calibration */}
            <div
              id="panel-profile"
              role="tabpanel"
              aria-labelledby="tab-profile"
              className={
                activeTab === "profile"
                  ? "block space-y-8"
                  : "hidden print-show-all space-y-8"
              }
            >
              <section className="grid gap-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-8 lg:grid-cols-12 lg:items-start">
                <div className="lg:col-span-5">
                  <RadarComparisonChart
                    actual={activeDossier.coreScores}
                    predicted={activeDossier.calibration.ratings}
                    compareScores={compareSelection.scores}
                    compareLabel={compareSelection.label}
                    calibrationDeltas={activeDossier.calibrationDeltas}
                  />
                </div>

                <div className="space-y-4 lg:col-span-7">
                  <div className="space-y-1">
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                      Self-belief, reality, and real-world norms
                    </h2>
                    <p className="text-sm text-ink-muted">
                      Compared against estimated pre-cohort reference bands modeled on WCST, Iowa
                      Gambling Task, dual-task stress, and Ultimatum paradigms.
                    </p>
                  </div>

                  {/* Mobile stacked layout (< sm) */}
                  <div className="divide-y divide-hairline border-y border-hairline sm:hidden">
                    {CORE_DOMAINS.map((domain) => {
                      const actual = activeDossier.coreScores[domain];
                      const predicted = activeDossier.calibration.ratings[domain];
                      const delta = activeDossier.calibrationDeltas[domain];
                      const bench = compareToBenchmark(domain, actual);
                      const compVal = compareSelection.scores?.[domain];

                      return (
                        <div key={domain} className="space-y-2 py-3.5 tabular-nums">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-medium text-ink">{DOMAIN_LABELS[domain]}</span>
                            <span
                              className={`text-xs font-semibold ${
                                bench.percentile >= 85
                                  ? "text-verified"
                                  : bench.percentile < 38
                                    ? "text-redzone-ink"
                                    : "text-brass"
                              }`}
                            >
                              {bench.percentile >= 85
                                ? `Top ${100 - bench.percentile}%`
                                : `${bench.percentile}th pct`}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <div className="rounded-md bg-panel px-2.5 py-1.5">
                              <div className="text-ink-muted">Actual</div>
                              <div className="font-semibold text-ink">{actual}/100</div>
                            </div>
                            <div className="rounded-md bg-panel px-2.5 py-1.5">
                              <div className="text-ink-muted">Est / Gap</div>
                              <div className="font-semibold text-ink">
                                {predicted}{" "}
                                <span
                                  className={
                                    delta >= 6
                                      ? "text-verified"
                                      : delta <= -8
                                        ? "text-redzone-ink"
                                        : "text-ink-muted"
                                  }
                                >
                                  ({delta >= 0 ? `+${delta}` : delta})
                                </span>
                              </div>
                            </div>
                            <div className="rounded-md bg-panel px-2.5 py-1.5">
                              <div className="text-ink-muted">
                                {typeof compVal === "number" ? "Norm / Cmp" : "Norm avg"}
                              </div>
                              <div className="font-semibold text-ink-muted">
                                {bench.normMean}
                                {typeof compVal === "number" ? ` / ${compVal}` : ""}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table (>= sm) */}
                  <div className="hidden divide-y divide-hairline border-y border-hairline sm:block">
                    <div className="grid grid-cols-12 items-center gap-2 py-2.5 text-sm font-medium text-ink-muted">
                      <div className={hasActiveCompare ? "col-span-3" : "col-span-4"}>Pillar</div>
                      <div className="col-span-2 text-right">Est / Gap</div>
                      <div className={hasActiveCompare ? "col-span-1 text-right" : "col-span-2 text-right"}>
                        Actual
                      </div>
                      {hasActiveCompare ? (
                        <div className="col-span-2 text-right text-sky-300" title={compareSelection.label}>
                          Compare
                        </div>
                      ) : null}
                      <div className="col-span-2 text-right">Norm avg</div>
                      <div className="col-span-2 text-right">Standing</div>
                    </div>
                    {CORE_DOMAINS.map((domain) => {
                      const actual = activeDossier.coreScores[domain];
                      const predicted = activeDossier.calibration.ratings[domain];
                      const delta = activeDossier.calibrationDeltas[domain];
                      const bench = compareToBenchmark(domain, actual);
                      const compVal = compareSelection.scores?.[domain];
                      const compDiff =
                        typeof compVal === "number" ? Math.round(actual - compVal) : null;
                      return (
                        <div
                          key={domain}
                          className="grid grid-cols-12 items-center gap-2 py-3 text-sm tabular-nums"
                        >
                          <div
                            className={`${hasActiveCompare ? "col-span-3" : "col-span-4"} font-medium text-ink`}
                          >
                            {DOMAIN_LABELS[domain]}
                          </div>
                          <div className="col-span-2 text-right">
                            <span className="text-ink-muted">{predicted}</span>{" "}
                            <span
                              className={
                                delta >= 6
                                  ? "font-semibold text-verified"
                                  : delta <= -8
                                    ? "font-semibold text-redzone-ink"
                                    : "text-ink-muted"
                              }
                            >
                              ({delta >= 0 ? `+${delta}` : delta})
                            </span>
                          </div>
                          <div
                            className={`${hasActiveCompare ? "col-span-1" : "col-span-2"} text-right font-semibold text-ink`}
                          >
                            {actual}
                          </div>
                          {hasActiveCompare ? (
                            <div className="col-span-2 text-right text-sky-300">
                              {typeof compVal === "number" ? (
                                <>
                                  <span className="font-semibold">{compVal}</span>{" "}
                                  <span className="text-xs opacity-90">
                                    ({compDiff !== null && compDiff >= 0 ? `+${compDiff}` : compDiff})
                                  </span>
                                </>
                              ) : (
                                <span className="text-ink-muted">-</span>
                              )}
                            </div>
                          ) : null}
                          <div className="col-span-2 text-right text-ink-muted">
                            {bench.normMean}
                          </div>
                          <div
                            className={`col-span-2 text-right font-semibold ${
                              bench.percentile >= 85
                                ? "text-verified"
                                : bench.percentile < 38
                                  ? "text-redzone-ink"
                                  : "text-brass"
                            }`}
                          >
                            {bench.percentile >= 85
                              ? `Top ${100 - bench.percentile}%`
                              : `${bench.percentile}th pct`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              <BehavioralReceipts receipts={activeDossier.receipts} />
            </div>

            {/* Tab 2: Forensic Replay */}
            <div
              id="panel-forensics"
              role="tabpanel"
              aria-labelledby="tab-forensics"
              className={
                activeTab === "forensics"
                  ? "block space-y-8"
                  : "hidden print-show-all space-y-8"
              }
            >
              <ForensicReplayTimeline dossier={activeDossier} />
            </div>

            {/* Tab 3: Longitudinal Forecast */}
            <div
              id="panel-longitudinal"
              role="tabpanel"
              aria-labelledby="tab-longitudinal"
              className={
                activeTab === "longitudinal"
                  ? "block space-y-8"
                  : "hidden print-show-all space-y-8"
              }
            >
              {longitudinal ? (
                <LongitudinalProfileCard longitudinal={longitudinal} />
              ) : (
                <section className="rounded-2xl border border-hairline bg-studio p-6 text-sm text-ink-muted">
                  Complete an evaluation to unlock longitudinal behavioral tracking.
                </section>
              )}
            </div>

            {/* Tab 4: Playbook & Debrief Room */}
            <div
              id="panel-playbook"
              role="tabpanel"
              aria-labelledby="tab-playbook"
              className={
                activeTab === "playbook"
                  ? "block space-y-8"
                  : "hidden print-show-all space-y-8"
              }
            >
              <WeaknessPlaybook
                weaknesses={activeDossier.weaknessSignals}
                improvementPlan={activeDossier.improvementPlan}
                aiCoachingNote={activeDossier.aiCoachingNote}
              />

              <ShowFitMatrix
                showFits={activeDossier.showFits}
                castDebrief={activeDossier.castDebrief}
              />

              {/* Bonus Skill Arena Specializations */}
              <section className="space-y-4 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                      Skill Arena specializations
                    </h2>
                    <p className="text-sm text-ink-muted">
                      Extended domains tracked from your standalone Skill Arena drills.
                    </p>
                  </div>
                  <Link
                    href="/arena"
                    className="no-print text-sm font-semibold text-brass underline-offset-4 hover:underline"
                  >
                    Train more skills
                  </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {ARENA_DOMAINS.map((dom) => {
                    const score =
                      activeDossier.arenaScores[dom] ?? profile?.bestArenaScores[dom];
                    const bench =
                      typeof score === "number" ? compareToBenchmark(dom, score) : null;
                    return (
                      <div
                        key={dom}
                        className="rounded-xl border border-hairline bg-panel px-4 py-4"
                      >
                        <div className="text-sm text-ink-muted">{DOMAIN_LABELS[dom]}</div>
                        <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="font-display text-2xl font-bold text-ink">
                            {typeof score === "number" ? `${score}/100` : "Untested"}
                          </span>
                          {bench ? (
                            <span className="text-sm font-medium text-brass">
                              {bench.percentile >= 85
                                ? `Top ${100 - bench.percentile}%`
                                : `${bench.percentile}th pct`}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <DossierDebriefRoom dossier={activeDossier} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
