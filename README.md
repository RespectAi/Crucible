# CRUCIBLE

**Find out who you really are when the clock starts.**

CRUCIBLE is an interactive behavioral evaluation and competition training platform inspired by *Beast Games*, *Survivor*, *The Traitors*, and *The Devil's Plan*. Instead of self-report personality quizzes, CRUCIBLE puts contestants through procedurally generated pressure trials and live Gemini AI cast negotiations to uncover their **true dominant strengths**, **hidden weaknesses**, and **gaps between self-belief and real performance**.

## Key Features

- **Pre-Game Self-Belief Calibration**: Lock in your predicted scores and top 2 strengths before the clock starts so the final dossier exposes both **Hidden Superpowers** and **Overconfidence Blind Spots**.
- **Anti-Gaming Architecture**:
  - Seeded procedural generators (`Mulberry32`) produce fresh fault protocols, silent rule-shift points, 4-symbol cipher vaults, and expected-value bribe curves on every run.
  - Hidden multi-signal behavioral telemetry tracks red-zone accuracy decay, panic misclicks, adaptation lag, perseverative rigidity, and expected-value discipline.
- **6 Core Season Gauntlet Trials (`/gauntlet`)**:
  1. **Redline Control** — Pressure & composure under escalating red-zone countdowns
  2. **The Hidden Rule** — Adaptability & cognitive flexibility across silent rule shifts
  3. **The Cipher Vault** — Combinatorial logic & analytical deduction
  4. **The Bribe Floor** — Risk sizing, expected value, and shared-pot vs. solo-bribe dilemmas
  5. **Deadlock Command** — Live Gemini AI war-room leadership & crisis delegation
  6. **The Elimination Table** — Live Gemini AI roundtable interrogation, deception reading & swing-vote persuasion
- **5 Modular Skill Arena Trials (`/arena`)**:
  - **Sequence Echo** (Working memory under interference)
  - **The Alibi Room** (Forensic observation)
  - **The Temptation Clock** (Patience & buyout endurance)
  - **Impossible Constraints** (Applied creativity — Gemini rubric graded)
  - **Zero-Sum Split** (Shrinking-pie negotiation — Gemini AI rival)
- **Performance Dossier (`/dossier`)**:
  - Dominant Competition Archetype, Primary Liability, and downloadable **PNG Share Card**
  - Dual-layer **Self-Belief vs. Live Reality** Radar Chart
  - Forensic Behavioral Receipts, **Weaknesses & Areas to Improve Playbook**, Show Readiness & Elimination Risk Matrix, Castmate Debrief, and JSON profile backup/import

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS v4 (Obsidian & Brass Studio tokens)
- **AI Engine**: Google Gemini API (`@google/genai`) via server-side API routes (`/api/ai/*`) with automatic model failover (`gemini-3.5-flash-lite` -> `gemini-3-flash-preview`) and a stateful deterministic fallback engine when offline
- **Testing**: Vitest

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
   *(If no API key is configured, CRUCIBLE automatically runs on its deterministic fallback engine.)*

3. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. **Run tests & production build:**
   ```bash
   npm test
   npm run build
   ```
