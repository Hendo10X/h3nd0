# h3nd0

A minimal code editor for macOS and Windows. Agents plug in over ACP and their work lands as reviewable diffs.

> Pre-alpha. Not ready for use.

## Stack

Tauri 2 · Rust · SolidJS · CodeMirror 6

## Develop

Requires Node 22+, pnpm, Rust, and on Windows the Visual Studio C++ workload with the Windows SDK.

```sh
pnpm install
pnpm tauri dev
```

```sh
pnpm test                    # frontend tests
cd src-tauri && cargo test   # Rust tests
```

## License

MIT
