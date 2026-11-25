import { describe, expect, it } from "vitest";
import { PANE_COLORS, paneColor } from "./paneColors";

describe("paneColor", () => {
  it("gives the first pane the app's blue and each new split the next colour", () => {
    expect(paneColor("pane-1")).toBe("var(--primary-accent)");
    expect(paneColor("pane-2")).toBe(PANE_COLORS[1]);
    expect(paneColor("pane-3")).toBe(PANE_COLORS[2]);
  });

  it("cycles after the palette runs out", () => {
    expect(paneColor(`pane-${PANE_COLORS.length + 1}`)).toBe(PANE_COLORS[0]);
  });

  it("is stable for a pane regardless of other panes", () => {
    expect(paneColor("pane-5")).toBe(paneColor("pane-5"));
  });
});
