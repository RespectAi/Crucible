export const CIPHER_SYMBOLS_LIST = [
  "ALPHA",
  "DELTA",
  "SIGMA",
  "OMEGA",
  "VEGA",
  "NOVA",
] as const;

export type CipherClueSpec =
  | { kind: "in_not_at"; symbol: string; forbiddenSlot: number }
  | { kind: "left_of"; leftSymbol: string; rightSymbol: string }
  | { kind: "xor_pair"; a: string; b: string };

export interface CipherProbeRecord {
  guess: string[];
  exact: number;
  misplaced: number;
}

export interface CipherProbeAnalysis {
  remainingAfter: string[][];
  bitsGained: number;
  optimalMaxBits: number;
  contradictedStarterClue: boolean;
  contradictedPriorProbe: boolean;
}

function buildAllCipherCodes(symbols: readonly string[]): string[][] {
  const results: string[][] = [];
  const n = symbols.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (j === i) continue;
      for (let k = 0; k < n; k += 1) {
        if (k === i || k === j) continue;
        for (let m = 0; m < n; m += 1) {
          if (m === i || m === j || m === k) continue;
          results.push([symbols[i], symbols[j], symbols[k], symbols[m]]);
        }
      }
    }
  }
  return results;
}

export const ALL_CIPHER_CODES: string[][] = buildAllCipherCodes(CIPHER_SYMBOLS_LIST);

export function evaluateCipherPair(
  secret: readonly string[],
  guess: readonly string[]
): { exact: number; misplaced: number } {
  let exact = 0;
  let misplaced = 0;
  for (let i = 0; i < secret.length; i += 1) {
    if (guess[i] === secret[i]) {
      exact += 1;
    } else if (secret.includes(guess[i])) {
      misplaced += 1;
    }
  }
  return { exact, misplaced };
}

export function satisfiesClueSpec(
  code: readonly string[],
  spec: CipherClueSpec
): boolean {
  switch (spec.kind) {
    case "in_not_at":
      return code.includes(spec.symbol) && code[spec.forbiddenSlot] !== spec.symbol;
    case "left_of": {
      const leftIdx = code.indexOf(spec.leftSymbol);
      const rightIdx = code.indexOf(spec.rightSymbol);
      return leftIdx !== -1 && rightIdx !== -1 && leftIdx < rightIdx;
    }
    case "xor_pair":
      return code.includes(spec.a) !== code.includes(spec.b);
  }
}

export function filterByStarterClues(specs: CipherClueSpec[]): string[][] {
  if (specs.length === 0) return [...ALL_CIPHER_CODES];
  return ALL_CIPHER_CODES.filter((code) =>
    specs.every((spec) => satisfiesClueSpec(code, spec))
  );
}

export function filterConsistentCodes(
  candidates: string[][],
  probes: CipherProbeRecord[]
): string[][] {
  if (probes.length === 0) return [...candidates];
  return candidates.filter((code) =>
    probes.every((probe) => {
      const res = evaluateCipherPair(code, probe.guess);
      return res.exact === probe.exact && res.misplaced === probe.misplaced;
    })
  );
}

function codesEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function expectedEntropyForProbe(
  probeGuess: readonly string[],
  remaining: string[][]
): number {
  const n = remaining.length;
  if (n <= 1) return 0;

  // Response key: exact * 5 + misplaced (range 0..20)
  const buckets = new Int32Array(25);
  for (let i = 0; i < n; i += 1) {
    const res = evaluateCipherPair(remaining[i], probeGuess);
    buckets[res.exact * 5 + res.misplaced] += 1;
  }

  let entropy = 0;
  for (let k = 0; k < 25; k += 1) {
    const count = buckets[k];
    if (count > 0) {
      const p = count / n;
      entropy -= p * Math.log2(p);
    }
  }
  return entropy;
}

export function analyzeCipherProbe(
  remainingBefore: string[][],
  starterClues: CipherClueSpec[],
  probeGuess: string[],
  exact: number,
  misplaced: number
): CipherProbeAnalysis {
  const contradictedStarterClue = !starterClues.every((spec) =>
    satisfiesClueSpec(probeGuess, spec)
  );
  const inRemainingBefore = remainingBefore.some((code) =>
    codesEqual(code, probeGuess)
  );
  const contradictedPriorProbe =
    !contradictedStarterClue && remainingBefore.length > 0 && !inRemainingBefore;

  const remainingAfter = filterConsistentCodes(remainingBefore, [
    { guess: probeGuess, exact, misplaced },
  ]);

  const bitsGained =
    remainingBefore.length > 0 && remainingAfter.length > 0
      ? Number(Math.log2(remainingBefore.length / remainingAfter.length).toFixed(2))
      : 0;

  let optimalMaxBits = 0;
  if (remainingBefore.length > 1) {
    const maxSample = 60;
    const step =
      remainingBefore.length <= maxSample
        ? 1
        : Math.max(1, Math.floor(remainingBefore.length / maxSample));
    for (let i = 0; i < remainingBefore.length; i += step) {
      const h = expectedEntropyForProbe(remainingBefore[i], remainingBefore);
      if (h > optimalMaxBits) optimalMaxBits = h;
    }
    optimalMaxBits = Number(optimalMaxBits.toFixed(2));
  }

  return {
    remainingAfter,
    bitsGained,
    optimalMaxBits,
    contradictedStarterClue,
    contradictedPriorProbe,
  };
}
