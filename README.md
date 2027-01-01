# CRUCIBLE

**Find out who you really are when the clock starts.**

CRUCIBLE is a behavioral evaluation and competition training platform inspired by *Beast Games*, *Survivor*, *The Traitors*, and *The Devil's Plan*. Instead of self-report personality quizzes, CRUCIBLE locks your pre-game self-predictions ("Hidden Trial 0") before dropping you into procedurally generated pressure trials and live Gemini AI cast confrontations to uncover your **dominant strengths**, **hidden superpowers**, **blind spots**, and **recurring habits**.

## Key Features

- **12-Second Cold Open Stage (`/`)**: Play a live 12-second fault-surge calibration test right on the landing page with zero login, revealing your predicted-vs-actual gap before stepping into a full season.
- **Hidden Trial 0 Self-Awareness Scoring**: Rate your six core pillars and place your Top-2 strength bet before Trial 1. Both overconfidence and deliberate sandbagging are scored honestly using MAE proximity, Spearman rank correlation (`spearmanRho`), and tie-fair Top-2 accuracy.
- **Anti-Gaming & Psychometric Core**:
  - Deterministic `Mulberry32` seeded procedural generators produce fresh protocols, silent rule shifts, 360-permutation cipher vaults, Kahneman-Tversky framing pairs, and cast agendas every run.
  - **1PL Rasch MAP Adaptive Difficulty** silently scales fault density, flash cadence, and audit windows without UI giveaways, while tracking cognitive breaking points.
  - **Stealth Micro-Telemetry** detects red-zone accuracy decay, panic misclicks, Heaton WCST perseverative rigidity, post-error tilt cascades, decision churn, and typing revision fluency.
  - **Hardened AI Firewall**: XML delimiter sandboxing, anti-cheese lexical/prompt-echo/injection guards, sliding-window rate limiting, singleton Gemini failover with circuit breaking, and a deterministic offline showrunner fallback.
- **Standard (6-Trial) & Pro Season (8-Trial) Gauntlet (`/gauntlet`)**:
  1. **Redline Control** (`pressure`) — Escalating fault triage, Sensor Ghosts, TTL drain bars, `Q/W/E/R` urgency targeting
  2. **The Hidden Rule** (`adaptability`) — WCST-style silent rule shifts with 9s pace clock and color-blind safe cues
  3. **The Cipher Vault** (`logic`) — Exact 360-permutation deduction with Shannon bit-gain tracking & visual lock pins
  4. **The Bribe Floor** (`risk`) — 12s timed EV math, framing-bias probes, and secret solo bribes with audit leak risk
  5. **Deadlock Command** (`leadership`) — Live AI war-room crisis delegation with specialty matching & cast tone tracking
  6. **The Elimination Table** (`social`) — Randomized non-spoiler roundtable interrogation & swing-vote persuasion
  7. **Impossible Constraints** (`creativity`, *Pro Season*) — Constrained crisis engineering with evidence-quoted rubric grading
  8. **The Double Agent** (`deception`, *Pro Season*) — Reversed *Traitors*-style covert play reading qualitative room temperature
- **6 Standalone Skill Arena Drills (`/arena`)**: *Sequence Echo* (memory under interference), *The Alibi Room* (forensic witness prose + clean alibis), *The Temptation Clock* (endurance + Go/No-Go inhibitory traps), *Impossible Constraints*, *Zero-Sum Split* (shrinking-pie negotiation), and *The Double Agent*. Includes `?focus=` targeted weakness drills and `?seed=` **Head-to-Head Duel URLs**.
- **Control Room Interstitials & 4 Studio Cast Portraits**: Cohesive A24 editorial portraits (`public/cast/*.jpg`) for **Kira Vance**, **Devon Brooks**, **Amara Okafor**, and **Toby Chen**, featuring **live Diary-Room Confessionals** (strictly score-locked mid-season) and **Cast Room Pulse** cues.
- **4-Tab Performance Dossier Console (`/dossier`)**:
  1. **Profile & Calibration**: Archetype Cover Sheet, Trial 0 Self-Awareness Seal, Interactive 3-layer SVG Radar (Reality / Self-Belief / Pre-Cohort Reference Bands + Run-vs-Run or Challenger Compare overlay)
  2. **Forensic Replay**: Stress Signature, 2×2 Cognitive Style Quadrant Plot, Counterfactual "What Cost You" Blunders, and bespoke SVG Trial-by-Trial Telemetry Replays
  3. **Longitudinal Forecast**: Recency-weighted habit baseline across runs, honest observed ranges (`n < 5`) / Student-t 90% CIs (`n >= 5`), Recurring Habits, **Verified Cleared Habits**, and 4 real-life scenario forecasts
  4. **Playbook & Debrief Room**: Ranked improvement plan linked to Arena drills, Show Fit Matrix, Castmate Debrief, and interactive **Ask the Analyst & Confront the Cast** post-season chat (grounded in persisted `castSnapshot`)
- **Export & Share**: 2x HiDPI **Landscape (16:9)** & **Vertical (4:5)** Radar Share Card PNG generator, Copyable Executive Brief, Seeded Duel Link sharing, JSON profile backup/import with strict schema validation, and archival `@media print` PDF export.
- **Auto-Save & Mid-Season Resume**: Active Gauntlet sessions auto-persist across refreshes (`24h` TTL) with Resume/Abandon controls and Duel URL integrity protection.

## Tech Stack

- **Framework**: Next.js 15.5 (App Router), React 19, TypeScript (strict)
- **Styling**: Tailwind CSS v4 (Obsidian & Brass Studio tokens, WCAG AA `redzone-ink` contrast, `prefers-reduced-motion`)
- **AI Engine**: Google Gemini API (`@google/genai`) via 5 hardened server routes (`/api/ai/{cast-turn,evaluate,debrief,confessional,dossier-chat}`) with automatic model failover (`gemini-3.5-flash-lite` -> `gemini-3-flash-preview`), retry/fallback client, and full offline engine parity
- **Audio**: Synthesized Web Audio API broadcast soundscape (`DynamicsCompressorNode` master bus, lub-dub heartbeat, vault chimes, sub-gavel verdict, autoplay-safe gesture guard)
- **Testing**: Vitest (12 test suites, 53 tests including a **1,000-seed Monte Carlo norm calibration** harness)

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and add your Google AI Studio Gemini API key:
   ```env
   GEMINI_API_KEY=your_api_key_here
   GEMINI_MODEL=gemini-3.5-flash-lite
   GEMINI_FALLBACK_MODEL=gemini-3-flash-preview
   ```
   *(If no API key is configured, CRUCIBLE runs seamlessly on its stateful deterministic fallback engine.)*

3. **Run development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. **Run tests & production build:**
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   ```
