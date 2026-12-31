// Builds what is measured, into `bench/dist`. The WASM is always built from the
// current sources: `pnpm build` and `node_modules` keep using an old
// `markdown-renderer/pkg` for as long as it exists.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import solid from "@solidjs/vite-plugin";
import { build, loadConfigFromFile } from "vite";

const ROOT = resolve(import.meta.dirname, "..");
const CRATE = resolve(ROOT, "markdown-renderer");
const DIST = resolve(import.meta.dirname, "dist");
const PKG = resolve(DIST, "pkg");
const WASM = resolve(PKG, "markdown_renderer_bg.wasm");
const GLUE = resolve(PKG, "markdown_renderer.js");
/** Hash of what `PKG` was built from. */
const PKG_SOURCE = resolve(DIST, "pkg-source.txt");
const WASM_TARGET = "wasm32-unknown-unknown";

export const PAGE_DIST = resolve(DIST, "page");

/** Bytes. */
export interface Size {
  raw: number;
  gzip: number;
  brotli: number;
}

export interface Sizes {
  wasm: Size;
  /** JavaScript every user loads. */
  startupJs: Size;
  /** JavaScript loaded on demand. */
  lazyJs: Size;
}

const compressGzip = promisify(gzip);
const compressBrotli = promisify(brotliCompress);

const measure = async (files: Array<Buffer | string>): Promise<Size> => {
  const total: Size = { raw: 0, gzip: 0, brotli: 0 };

  await Promise.all(
    files.map(async (file) => {
      const [gzipped, brotlied] = await Promise.all([
        compressGzip(file, { level: 9 }),
        compressBrotli(file),
      ]);

      total.raw += Buffer.byteLength(file);
      total.gzip += gzipped.length;
      total.brotli += brotlied.length;
    }),
  );

  return total;
};

const run = (command: string, args: Array<string>) => {
  const { status, error } = spawnSync(command, args, {
    cwd: CRATE,
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_TARGET_DIR: resolve(CRATE, "target"),
      // wasm-opt's threads mostly wait for each other: two are the fastest.
      BINARYEN_CORES: "2",
    },
  });

  if (error) {
    throw error;
  }

  if (status !== 0) {
    throw new Error(`${command} exited with ${status}`);
  }
};

/** Build the WASM package the way it is released. */
export async function buildWasm() {
  const features = ["--features", "sanitize"];

  run("cargo", [
    "build",
    "--lib",
    "--release",
    "--target",
    WASM_TARGET,
    ...features,
  ]);

  // wasm-pack optimizes for minutes even if cargo had nothing to do.
  // Cargo.toml has the options it does that with.
  const source = createHash("sha256")
    .update(
      await readFile(
        resolve(CRATE, `target/${WASM_TARGET}/release/markdown_renderer.wasm`),
      ),
    )
    .update(await readFile(resolve(CRATE, "Cargo.toml")))
    .digest("hex");

  if (
    existsSync(WASM) &&
    existsSync(PKG_SOURCE) &&
    (await readFile(PKG_SOURCE, "utf8")) === source
  ) {
    return;
  }

  run("wasm-pack", [
    "build",
    "--target",
    "web",
    "--release",
    "--out-dir",
    PKG,
    ...features,
  ]);

  await writeFile(PKG_SOURCE, source);
}

/**
 * Build the page the browser benchmarks run in, with a brotli copy of each file
 * the throttled ones download.
 */
export async function buildPage() {
  await build({
    configFile: false,
    logLevel: "warn",
    root: resolve(import.meta.dirname, "page"),
    plugins: [solid()],
    resolve: { alias: { "markdown-renderer": GLUE } },
    build: {
      outDir: PAGE_DIST,
      emptyOutDir: true,
      chunkSizeWarningLimit: Infinity,
    },
  });

  const files = await readdir(PAGE_DIST, { recursive: true });

  await Promise.all(
    files
      // The Markdown WASM is only loaded without throttling.
      .filter(
        (file) =>
          /\.(?:js|css|wasm)$/.test(file) &&
          !file.includes("markdown_renderer_bg"),
      )
      .map(async (file) => {
        const path = resolve(PAGE_DIST, file);
        await writeFile(
          `${path}.br`,
          await compressBrotli(await readFile(path)),
        );
      }),
  );
}

/** Bundle the library as it is published and return its chunks' code. */
async function bundleLibrary() {
  const loaded = await loadConfigFromFile(
    { command: "build", mode: "production" },
    resolve(ROOT, "vite.config.ts"),
    ROOT,
    "error",
  );

  if (!loaded) {
    throw new Error("vite.config.ts could not be loaded.");
  }

  const result = await build({
    configFile: false,
    logLevel: "warn",
    root: ROOT,
    // The other plugins write type declarations and copy files to `dist`.
    plugins: [solid()],
    build: { ...loaded.config.build, write: false },
  });

  const chunks = new Map(
    [result]
      .flat()
      .flatMap((bundle) => ("output" in bundle ? bundle.output : []))
      .flatMap((file) =>
        file.type === "chunk" ? [[file.fileName, file] as const] : [],
      ),
  );

  // Static imports load together with the file that has them.
  const startup = new Set<string>();

  const queue = [...chunks.values()].flatMap((chunk) =>
    chunk.isEntry ? [chunk.fileName] : [],
  );

  for (const fileName of queue) {
    const chunk = chunks.get(fileName);

    if (chunk && !startup.has(fileName)) {
      startup.add(fileName);
      queue.push(...chunk.imports);
    }
  }

  const all = [...chunks.values()];

  return {
    startup: all.filter((chunk) => startup.has(chunk.fileName)),
    lazy: all.filter((chunk) => !startup.has(chunk.fileName)),
  };
}

export async function measureSizes(): Promise<Sizes> {
  const { startup, lazy } = await bundleLibrary();
  const wasm = await readFile(WASM);
  const glue = await readFile(GLUE);

  return {
    wasm: await measure([wasm]),
    startupJs: await measure([...startup.map((chunk) => chunk.code), glue]),
    lazyJs: await measure(lazy.map((chunk) => chunk.code)),
  };
}
