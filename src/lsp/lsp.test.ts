import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { toDiagnostics, toOffset, toPosition } from "./extension";
import { JsonRpcClient, ResponseError } from "../core/jsonrpc";
import { pathToUri, uriToPath } from "./uri";

describe("uri", () => {
  it("encodes Windows paths with an upper-case drive", () => {
    expect(pathToUri("D:\\work\\my app\\a.ts")).toBe("file:///D:/work/my%20app/a.ts");
  });

  it("decodes lower-case, percent-encoded drives back to canonical paths", () => {
    expect(uriToPath("file:///d%3A/work/my%20app/a.ts")).toBe("D:\\work\\my app\\a.ts");
  });

  it("round-trips Unix paths", () => {
    expect(uriToPath(pathToUri("/home/me/a b/#1.ts"))).toBe("/home/me/a b/#1.ts");
  });
});

function harness() {
  const sent: Record<string, unknown>[] = [];
  const client = new JsonRpcClient((m) => sent.push({ ...m }));
  return { client, sent };
}

describe("JsonRpcClient", () => {
  it("matches responses to requests by id", async () => {
    const { client, sent } = harness();
    const a = client.request("a", {});
    const b = client.request("b", {});
    client.handle({ jsonrpc: "2.0", id: sent[1]!.id as number, result: "B" });
    client.handle({ jsonrpc: "2.0", id: sent[0]!.id as number, result: "A" });
    expect(await a).toBe("A");
    expect(await b).toBe("B");
  });

  it("rejects on an error response", async () => {
    const { client, sent } = harness();
    const pending = client.request("x", {});
    client.handle({ jsonrpc: "2.0", id: sent[0]!.id as number, error: { code: -32600, message: "bad" } });
    await expect(pending).rejects.toBeInstanceOf(ResponseError);
  });

  it("waits for async handlers before replying", async () => {
    const { client, sent } = harness();
    let answer!: (value: string) => void;
    client.onRequest("session/request_permission", () => new Promise((resolve) => (answer = resolve)));
    client.handle({ jsonrpc: "2.0", id: 7, method: "session/request_permission", params: {} });
    await Promise.resolve();
    expect(sent).toHaveLength(0);
    answer("allow");
    await new Promise((r) => setTimeout(r, 0));
    expect(sent[0]).toEqual({ jsonrpc: "2.0", id: 7, result: "allow" });
  });

  it("turns a failing handler into an error reply", async () => {
    const { client, sent } = harness();
    client.onRequest("fs/read_text_file", () => {
      throw new Error("nope");
    });
    client.handle({ jsonrpc: "2.0", id: 3, method: "fs/read_text_file", params: {} });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent[0]).toMatchObject({ id: 3, error: { message: "nope" } });
  });

  it("answers unknown server requests with MethodNotFound", () => {
    const { client, sent } = harness();
    client.handle({ jsonrpc: "2.0", id: "q", method: "custom/thing" });
    expect((sent[0]!.error as { code: number }).code).toBe(-32601);
  });

  it("delivers notifications to listeners", () => {
    const { client } = harness();
    const got: unknown[] = [];
    client.on("textDocument/publishDiagnostics", (p) => got.push(p));
    client.handle({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: "u" } });
    expect(got).toEqual([{ uri: "u" }]);
  });

  it("fails pending requests when closed", async () => {
    const { client } = harness();
    const pending = client.request("slow", {});
    client.close();
    await expect(pending).rejects.toThrow("Server stopped");
    await expect(client.request("after", {})).rejects.toThrow("Server stopped");
  });
});

describe("positions", () => {
  const doc = Text.of(["const é😀 = 1;", "", "x"]);

  it("converts offsets to zero-based line and UTF-16 character", () => {
    expect(toPosition(doc, doc.line(1).from + 9)).toEqual({ line: 0, character: 9 });
    expect(toPosition(doc, doc.line(3).from)).toEqual({ line: 2, character: 0 });
  });

  it("round-trips through offsets", () => {
    const pos = { line: 0, character: 6 };
    expect(toPosition(doc, toOffset(doc, pos))).toEqual(pos);
  });

  it("clamps positions past the end of a line or the document", () => {
    expect(toOffset(doc, { line: 1, character: 50 })).toBe(doc.line(2).to);
    expect(toOffset(doc, { line: 99, character: 0 })).toBe(doc.length);
  });

  it("maps LSP severities onto CodeMirror's", () => {
    const [d] = toDiagnostics(doc, [{ range: { start: { line: 2, character: 0 }, end: { line: 2, character: 1 } }, severity: 2, message: "m" }]);
    expect(d).toMatchObject({ from: doc.line(3).from, to: doc.line(3).from + 1, severity: "warning", message: "m" });
  });
});
