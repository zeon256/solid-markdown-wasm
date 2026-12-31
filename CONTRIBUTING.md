# Contributing to `solid-markdown-wasm`

We welcome contributions to `solid-markdown-wasm`! If you have ideas for improvements, bug fixes, or new features, please feel free to contribute.

Here's a general guideline for contributing:

1.  **Fork the repository** on GitHub.
2.  **Create a new branch** from the `main` branch for your changes.
3.  **Make your changes** and ensure they follow the project's coding style and conventions.
4.  **Write tests** for any new functionality or bug fixes. Ensure all tests pass.
5.  **Commit your changes** with clear and concise commit messages.
6.  **Push your branch** to your forked repository.
7.  **Create a pull request** to the `main` branch of the original `solid-markdown-wasm` repository.

Please provide a clear description of your changes in the pull request. We will review your contribution as soon as possible.

## Benchmarks

`pnpm bench` measures download size, latency and Mermaid rendering, and compares the results with `bench/baseline.json`. It needs the tools for [compiling from source](./README.md#compiling-from-source) and Google Chrome; set `CHROME_PATH` to use another Chromium.

```bash
pnpm bench              # Everything
pnpm bench size         # WASM and JavaScript size
pnpm bench latency      # WASM load time, and opening and typing into documents of 10 to 250 KB
pnpm bench mermaid      # Mermaid speed, missing or cut-off content and script injection
pnpm bench --save       # Make the results the new baseline
```

- The WASM is built from the current sources, which takes a few minutes after a change to the Rust code.
- Times are only compared with a baseline from the same CPU and Chrome version. On another machine, run `pnpm bench --save` before your change and `pnpm bench` after it.
- The first Mermaid diagram is timed on a page that has not loaded Mermaid yet, over a 50 Mbit/s connection.
- Close other programs while it runs, and repeat a run before trusting a difference of a few percent.
- The goal is for typing to feel instant: 95% of edits painted within 50 ms in documents up to 100 KB.

## Large changes

For significant changes or new features, it's recommended to open an issue first to discuss your ideas with the maintainers. This can help ensure that your work aligns with the project's goals and avoids potential conflicts.

We appreciate your contributions!
