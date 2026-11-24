# h3nd0

*Pronounced "hendo".* A minimal, open-source code editor for macOS and Windows.
Agents plug in over ACP and their work lands as reviewable diffs. No chat panel,
no marketplace.

> Status: pre-alpha.

## Develop

Requires Node 22+, pnpm, Rust (stable), and on Windows the Visual Studio
"Desktop development with C++" workload (MSVC + Windows SDK).

```sh
pnpm install
pnpm tauri dev  # desktop app with hot reload
pnpm dev        # webview only, in a browser at http://localhost:1420
pnpm build      # type-check + production bundle
pnpm test       # frontend unit tests (Vitest)
cd src-tauri && cargo test
```

## Learning

This project is built as a learning exercise. Every step has a lesson in
[`learn/`](learn/README.md).

## License

MIT
