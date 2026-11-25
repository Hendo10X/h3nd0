import { describe, expect, it } from "vitest";
import { isWithin, joinPath } from "./platform";

describe("isWithin", () => {
  it("includes the folder and its descendants", () => {
    expect(isWithin("D:\\p\\src", "D:\\p\\src")).toBe(true);
    expect(isWithin("D:\\p\\src\\a.ts", "D:\\p\\src")).toBe(true);
    expect(isWithin("/p/src/deep/a.ts", "/p/src")).toBe(true);
  });

  it("excludes siblings that share a name prefix", () => {
    expect(isWithin("D:\\p\\src-old\\a.ts", "D:\\p\\src")).toBe(false);
    expect(isWithin("/p/srcx", "/p/src")).toBe(false);
  });
});

describe("joinPath", () => {
  it("uses the root's separator", () => {
    expect(joinPath("D:\\p", "src\\a.ts")).toBe("D:\\p\\src\\a.ts");
    expect(joinPath("/p/", "a.ts")).toBe("/p/a.ts");
  });
});
