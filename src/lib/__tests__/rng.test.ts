import { describe, expect, it } from "vitest";
import { createRng, hashSeed } from "../rng";

describe("seeded RNG and anti-memorization properties", () => {
  it("produces identical sequences for the same seed", () => {
    const a = createRng("season-alpha-001");
    const b = createRng("season-alpha-001");
    const seqA = Array.from({ length: 12 }, () => a.int(1, 1000));
    const seqB = Array.from({ length: 12 }, () => b.int(1, 1000));
    expect(seqA).toEqual(seqB);
  });

  it("produces distinct sequences across different seeds", () => {
    const a = createRng("season-run-1");
    const b = createRng("season-run-2");
    const seqA = Array.from({ length: 12 }, () => a.int(1, 1000));
    const seqB = Array.from({ length: 12 }, () => b.int(1, 1000));
    expect(seqA).not.toEqual(seqB);
    expect(hashSeed("season-run-1")).not.toBe(hashSeed("season-run-2"));
  });
});
