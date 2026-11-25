import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { Documents } from "./documents";

const file = (text: string) => ({ path: "D:\\p\\a.ts", text, sizeBytes: text.length });

function edited(docs: Documents, text: string) {
  const state = EditorState.create({ doc: docs.get("D:\\p\\a.ts")!.baseline }).update({
    changes: { from: 0, insert: text },
  }).state;
  return state;
}

describe("Documents", () => {
  it("is dirty after an edit and clean again after undoing it to the same text", () => {
    const docs = new Documents();
    const changes: [string, boolean][] = [];
    docs.onDirtyChange = (p, d) => changes.push([p, d]);
    docs.add(file("one"));
    const state = edited(docs, "x");
    docs.track("D:\\p\\a.ts", state);
    expect(docs.isDirty("D:\\p\\a.ts")).toBe(true);
    docs.track("D:\\p\\a.ts", EditorState.create({ doc: "one" }));
    expect(docs.isDirty("D:\\p\\a.ts")).toBe(false);
    expect(changes.map(([, d]) => d)).toEqual([true, false]);
  });

  it("saves with the file's own line endings", () => {
    const docs = new Documents();
    docs.add(file("a\r\nb\r\n"));
    const state = edited(docs, "x");
    expect(docs.textToSave("D:\\p\\a.ts", state)).toBe("xa\r\nb\r\n");
  });

  it("keeps LF files as LF", () => {
    const docs = new Documents();
    docs.add(file("a\nb"));
    expect(docs.textToSave("D:\\p\\a.ts", edited(docs, ""))).toBe("a\nb");
  });

  it("markSaved makes the saved text the new baseline", () => {
    const docs = new Documents();
    docs.add(file("one"));
    const state = edited(docs, "x");
    docs.track("D:\\p\\a.ts", state);
    docs.markSaved("D:\\p\\a.ts", state.doc);
    expect(docs.isDirty("D:\\p\\a.ts")).toBe(false);
    docs.track("D:\\p\\a.ts", state);
    expect(docs.isDirty("D:\\p\\a.ts")).toBe(false);
  });

  it("setBaseline ignores disk text identical to the baseline (our own save echoing back)", () => {
    const docs = new Documents();
    docs.add(file("same\r\n"));
    expect(docs.setBaseline("D:\\p\\a.ts", "same\n")).toBe(false);
    expect(docs.setBaseline("D:\\p\\a.ts", "changed")).toBe(true);
  });
});
