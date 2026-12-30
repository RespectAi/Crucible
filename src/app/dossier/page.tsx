"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Download, Upload } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { PageBackBar } from "@/components/layout/PageBackBar";
import { ArchetypeCard } from "@/components/dossier/ArchetypeCard";
import { BehavioralReceipts } from "@/components/dossier/BehavioralReceipts";
import { LongitudinalProfileCard } from "@/components/dossier/LongitudinalProfileCard";
import { RadarComparisonChart } from "@/components/dossier/RadarComparisonChart";
import { ShowFitMatrix } from "@/components/dossier/ShowFitMatrix";
import { WeaknessPlaybook } from "@/components/dossier/WeaknessPlaybook";
import { compareToBenchmark } from "@/lib/benchmarks";
import { computeLongitudinalProfile } from "@/lib/longitudinal";
import { computeCalibrationHonor } from "@/lib/scoring";
import { exportProfileJson, importProfileJson, loadProfile } from "@/lib/storage";
import {
  ARENA_DOMAINS,
  CORE_DOMAINS,
  DOMAIN_LABELS,
  DOMAIN_SHORT_LABELS,
  type ContestantProfile,
} from "@/lib/types";

export default function DossierPage() {
  const [profile, setProfile] = useState<ContestantProfile | null>(null);
  const [selectedRunIdx, setSelectedRunIdx] = useState(0);
  const [importStatus, setImportStatus] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setProfile(loadProfile());
  }, []);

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
  }

  const runs = profile?.gauntletRuns ?? [];
  const activeDossier = runs[selectedRunIdx] ?? null;
  const longitudinal = profile ? computeLongitudinalProfile(profile) : null;
  const activeHonor = activeDossier
    ? (activeDossier.calibrationHonor ??
      computeCalibrationHonor(activeDossier.coreScores, activeDossier.calibration))
    : null;

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      <StudioHeader />

      <main className="mx-auto max-w-6xl space-y-10 px-5 py-10 sm:px-8 sm:py-14">
        <PageBackBar fallbackHref="/" backLabel="Back" showHomeLink />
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
            {/* Run Switcher & Profile Backup Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {runs.length > 1 ? (
                  <>
                    <label htmlFor="run-select" className="text-sm text-ink-muted">
                      Season history
                    </label>
                    <select
                      id="run-select"
                      value={selectedRunIdx}
                      onChange={(e) => setSelectedRunIdx(Number(e.target.value))}
                      className="rounded-lg border border-hairline-strong bg-studio px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none"
                    >
                      {runs.map((run, idx) => (
                        <option key={run.runId} value={idx}>
                          Run {runs.length - idx}: {run.archetype.title} (
                          {new Date(run.createdAt).toLocaleDateString()})
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <span className="text-sm text-ink-muted">
                    {activeDossier.seasonFormat === "pro" ? "Pro Season (8 trials) · " : "Standard Season (6 trials) · "}
                    Completed {new Date(activeDossier.createdAt).toLocaleString()}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {importStatus ? (
                  <span className="text-sm text-brass">{importStatus}</span>
                ) : null}
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3.5 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass"
                >
                  <Download className="h-4 w-4" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3.5 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass"
                >
                  <Upload className="h-4 w-4" />
                  Import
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

            {/* 1. Archetype & Modifiers */}
            <ArchetypeCard dossier={activeDossier} />

            {/* Hidden Trial 0 Reveal: Self-Awareness Honor Score */}
            {activeHonor ? (
              <section className="rounded-2xl border border-brass/50 bg-studio p-6 sm:p-8">
                <div className="flex flex-col justify-between gap-6 border-b border-hairline pb-6 md:flex-row md:items-center">
                  <div className="max-w-2xl space-y-1.5">
                    <div className="text-sm font-semibold text-brass">
                      Hidden Trial 0 reveal: Self-awareness honor score
                    </div>
                    <h2 className="font-display text-2xl font-bold tracking-tight text-ink">
                      {activeHonor.honorTitle}
                    </h2>
                    <p className="text-sm text-ink-muted">
                      The evaluation began before Trial 1. Your pre-game forecast was secretly
                      scored for truthfulness and accuracy, penalizing both overconfidence and
                      deliberate sandbagging.
                    </p>
                  </div>

                  <div className="shrink-0 text-left md:text-right tabular-nums">
                    <div className="text-sm text-ink-muted">Prediction accuracy</div>
                    <div className="font-display text-5xl font-bold text-brass">
                      {activeHonor.accuracyPercent}%
                    </div>
                  </div>
                </div>

                <p className="mt-5 text-base text-ink">{activeHonor.verdictNote}</p>

                <div className="mt-5 grid gap-4 border-t border-hairline pt-5 sm:grid-cols-3 tabular-nums">
                  <div>
                    <div className="text-sm text-ink-muted">Average forecast gap</div>
                    <div className="font-display text-xl font-semibold text-ink">
                      {activeHonor.meanAbsoluteError} pts
                    </div>
                  </div>
                  <div>
                    <div className="text-sm text-ink-muted">Top-2 strength bet</div>
                    <div className="font-display text-xl font-semibold text-ink">
                      Hit {activeHonor.topTwoHits} of 2
                    </div>
                    <div className="mt-0.5 text-sm text-ink-muted">
                      Bet:{" "}
                      {activeHonor.predictedTopTwo
                        .map((d) => DOMAIN_SHORT_LABELS[d])
                        .join(", ")}{" "}
                      / Actual:{" "}
                      {activeHonor.actualTopTwo.map((d) => DOMAIN_SHORT_LABELS[d]).join(", ")}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm text-ink-muted">Forecast bias</div>
                    <div
                      className={`font-display text-xl font-semibold ${
                        activeHonor.biasProfile === "calibrated"
                          ? "text-verified"
                          : "text-brass"
                      }`}
                    >
                      {activeHonor.meanSignedBias >= 0
                        ? `+${activeHonor.meanSignedBias} underplayed`
                        : `${activeHonor.meanSignedBias} overestimated`}
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            {/* 2. Self-Belief vs Reality Radar & Calibration Breakdown */}
            <section className="grid gap-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-5">
                <RadarComparisonChart
                  actual={activeDossier.coreScores}
                  predicted={activeDossier.calibration.ratings}
                />
              </div>

              <div className="space-y-4 lg:col-span-7">
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                    Self-belief, reality, and real-world norms
                  </h2>
                  <p className="text-sm text-ink-muted">
                    Compared against research-grounded adult averages (WCST, Iowa Gambling Task,
                    dual-task stress, and Ultimatum norms).
                  </p>
                </div>

                <div className="divide-y divide-hairline border-y border-hairline">
                  <div className="grid grid-cols-12 items-center gap-2 py-2.5 text-sm font-medium text-ink-muted">
                    <div className="col-span-4">Pillar</div>
                    <div className="col-span-2 text-right">Est / Gap</div>
                    <div className="col-span-2 text-right">Actual</div>
                    <div className="col-span-2 text-right">Norm avg</div>
                    <div className="col-span-2 text-right">Standing</div>
                  </div>
                  {CORE_DOMAINS.map((domain) => {
                    const actual = activeDossier.coreScores[domain];
                    const predicted = activeDossier.calibration.ratings[domain];
                    const delta = activeDossier.calibrationDeltas[domain];
                    const bench = compareToBenchmark(domain, actual);
                    return (
                      <div
                        key={domain}
                        className="grid grid-cols-12 items-center gap-2 py-3 text-sm tabular-nums"
                      >
                        <div className="col-span-4 font-medium text-ink">
                          {DOMAIN_LABELS[domain]}
                        </div>
                        <div className="col-span-2 text-right">
                          <span className="text-ink-muted">{predicted}</span>{" "}
                          <span
                            className={
                              delta >= 6
                                ? "font-semibold text-verified"
                                : delta <= -8
                                  ? "font-semibold text-redzone"
                                  : "text-ink-muted"
                            }
                          >
                            ({delta >= 0 ? `+${delta}` : delta})
                          </span>
                        </div>
                        <div className="col-span-2 text-right font-semibold text-ink">
                          {actual}
                        </div>
                        <div className="col-span-2 text-right text-ink-muted">
                          {bench.normMean}
                        </div>
                        <div
                          className={`col-span-2 text-right font-semibold ${
                            bench.percentile >= 85
                              ? "text-verified"
                              : bench.percentile < 38
                                ? "text-redzone"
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

            {/* 2b. Longitudinal Mean Behavior & Real-Life Forecast */}
            {longitudinal ? <LongitudinalProfileCard longitudinal={longitudinal} /> : null}

            {/* 3. Forensic Behavioral Receipts */}
            <BehavioralReceipts receipts={activeDossier.receipts} />

            {/* 4. Weaknesses & Areas to Improve Playbook */}
            <WeaknessPlaybook
              weaknesses={activeDossier.weaknessSignals}
              improvementPlan={activeDossier.improvementPlan}
              aiCoachingNote={activeDossier.aiCoachingNote}
            />

            {/* 5. Show Readiness & Castmate Debrief */}
            <ShowFitMatrix
              showFits={activeDossier.showFits}
              castDebrief={activeDossier.castDebrief}
            />

            {/* 6. Bonus Skill Arena Profile */}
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
                  className="text-sm font-semibold text-brass underline-offset-4 hover:underline"
                >
                  Train more skills
                </Link>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ARENA_DOMAINS.map((dom) => {
                  const score =
                    activeDossier.arenaScores[dom] ?? profile?.bestArenaScores[dom];
                  const bench = typeof score === "number" ? compareToBenchmark(dom, score) : null;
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
          </>
        )}
      </main>
    </div>
  );
}
