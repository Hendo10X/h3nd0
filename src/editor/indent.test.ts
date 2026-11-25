import { describe, expect, it } from "vitest";
import { detectIndent, formatIndent } from "./indent";

describe("detectIndent", () => {
  it("reads 2-space nesting as 2, not as its deepest level", () => {
    const text = "a {\n  b {\n    c;\n      d;\n  }\n}\n";
    expect(detectIndent(text)).toEqual({ kind: "spaces", size: 2 });
  });

  it("recognises 4-space files", () => {
    expect(detectIndent("def f():\n    return 1\n\nclass A:\n    pass\n")).toEqual({ kind: "spaces", size: 4 });
  });

  it("recognises tabs", () => {
    expect(detectIndent("func f() {\n\treturn\n\tx := 1\n}\n")).toEqual({ kind: "tabs" });
  });

  it("falls back when nothing is indented", () => {
    expect(detectIndent("one\ntwo\n")).toEqual({ kind: "spaces", size: 2 });
  });

  it("formats like other editors", () => {
    expect(formatIndent({ kind: "tabs" })).toBe("Tabs");
    expect(formatIndent({ kind: "spaces", size: 4 })).toBe("Spaces: 4");
  });
});
