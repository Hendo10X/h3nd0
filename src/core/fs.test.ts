/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import rust from "../../src-tauri/src/fs.rs?raw";
import { FS_ERROR_KINDS } from "./fs";

// The comment "keep in sync" wasn't enough: TS fell seven kinds behind Rust once. This test is.
describe("FsErrorKind", () => {
  it("matches every kind FsError::kind() returns in Rust", () => {
    const body = rust.slice(rust.indexOf("fn kind(&self)"), rust.indexOf("pub fn io("));
    const rustKinds = [...body.matchAll(/=> "([a-zA-Z0-9]+)"/g)].map((m) => m[1]);
    expect([...FS_ERROR_KINDS].sort()).toEqual(rustKinds.sort());
  });
});
