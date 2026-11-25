import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

describe("parseSettings", () => {
  it("falls back to defaults for missing or broken files", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{oops")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("[]")).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values", () => {
    expect(parseSettings(JSON.stringify({ editorFontSize: 15, wordWrap: true, autoSave: "afterDelay", defaultAgent: "gemini" }))).toEqual({
      editorFontSize: 15,
      wordWrap: true,
      autoSave: "afterDelay",
      defaultAgent: "gemini",
    });
  });

  it("rejects out-of-range or wrong-typed values one by one", () => {
    const s = parseSettings(JSON.stringify({ editorFontSize: 99, wordWrap: "yes", autoSave: "always", defaultAgent: "hal" }));
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it("never stores API keys", () => {
    const s = parseSettings(JSON.stringify({ anthropicKey: "sk-ant-secret" })) as unknown as Record<string, unknown>;
    expect(Object.values(s)).not.toContain("sk-ant-secret");
  });
});
