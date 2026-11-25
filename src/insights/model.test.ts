import { describe, expect, it } from "vitest";
import { OTHER_COLOR, compactNumber, languageShares, percent } from "./model";

describe("languageShares", () => {
  const languages = [
    { name: "TypeScript", files: 10, lines: 600 },
    { name: "Other", files: 3, lines: 100 },
    { name: "Rust", files: 4, lines: 200 },
    { name: "CSS", files: 2, lines: 100 },
  ];

  it("keeps the top languages and folds the rest into Other", () => {
    const shares = languageShares(languages, 2);
    expect(shares.map((s) => s.name)).toEqual(["TypeScript", "Rust", "Other"]);
    expect(shares[2]).toMatchObject({ lines: 200, files: 5, color: OTHER_COLOR });
  });

  it("gives shares that add up to one", () => {
    const total = languageShares(languages).reduce((sum, s) => sum + s.share, 0);
    expect(total).toBeCloseTo(1);
  });

  it("is empty when there are no lines", () => {
    expect(languageShares([])).toEqual([]);
  });
});

describe("formatting", () => {
  it("compacts big numbers", () => {
    expect(compactNumber(999)).toBe("999");
    expect(compactNumber(12_345)).toBe("12.3k");
    expect(compactNumber(150_000)).toBe("150k");
    expect(compactNumber(4_200_000)).toBe("4.2M");
    expect(compactNumber(2_000)).toBe("2k");
  });

  it("shows tiny shares as <1% instead of 0%", () => {
    expect(percent(0.004)).toBe("<1%");
    expect(percent(0.256)).toBe("26%");
  });
});
