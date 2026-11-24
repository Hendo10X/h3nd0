import { describe, expect, it } from "vitest";
import { GLYPHS, pixels } from "./PixelWordmark";

describe("pixel glyphs", () => {
  it("are all 5 wide and 7 tall", () => {
    for (const [char, rows] of Object.entries(GLYPHS)) {
      expect(rows, char).toHaveLength(7);
      for (const row of rows) expect(row, char).toMatch(/^[#.]{5}$/);
    }
  });

  it("covers every character of the name", () => {
    for (const char of "h3nd0") expect(GLYPHS, char).toHaveProperty(char);
  });

  it("places each glyph one column after the previous", () => {
    const xs = pixels("hh").map(([x]) => x);
    expect(Math.min(...xs.filter((x) => x >= 6))).toBe(6);
  });
});
