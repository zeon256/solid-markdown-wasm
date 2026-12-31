#!/usr/bin/env node
/**
 * Measures the library and compares it with `bench/baseline.json`.
 *
 * Usage:
 *   pnpm bench                  # Everything
 *   pnpm bench size             # Download sizes
 *   pnpm bench latency          # Load, open and typing latency
 *   pnpm bench mermaid          # Mermaid speed and correctness
 *   pnpm bench [suite] --save   # Make the results the new baseline
 *
 * Times only compare on the same machine. To judge a change elsewhere, run with
 * --save before it.
 */

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { measureLatency, measureMermaid, percentile } from "./browser.ts";
import type { Latency, Mermaid } from "./browser.ts";
import { buildPage, buildWasm, measureSizes } from "./build.ts";
import type { Size, Sizes } from "./build.ts";

interface Results {
  size?: Sizes;
  latency?: Latency;
  mermaid?: Mermaid;
}

const SUITES = ["size", "latency", "mermaid"];
const BASELINE = resolve(import.meta.dirname, "baseline.json");

/** Typing should feel instant in documents up to this size. */
const GOAL = { kb: 100, ms: 50 };

const compare = (value: number, before: number | undefined, text: string) => {
  if (before === undefined || before === 0) {
    return text;
  }

  const change = (value / before - 1) * 100;

  return `${text} (${change < 0 ? "" : "+"}${change.toFixed(1)}%)`;
};

const kilobytes = (value: number, before?: number) =>
  compare(value, before, `${(value / 1000).toFixed(1)} kB`);

const milliseconds = (value: number, before?: number) =>
  compare(value, before, `${value.toFixed(1)} ms`);

const printTable = (title: string, rows: Array<Array<string>>) => {
  const widths = (rows[0] ?? []).map((_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );

  console.log(`\n${title}\n`);

  for (const row of rows) {
    const cells = row.map((cell, column) => {
      const width = widths[column] ?? 0;

      return column === 0 ? cell.padEnd(width) : cell.padStart(width);
    });

    console.log(`  ${cells.join("   ")}`);
  }
};

const sizeRow = (name: string, size: Size, before?: Size) => [
  name,
  kilobytes(size.raw, before?.raw),
  kilobytes(size.gzip, before?.gzip),
  kilobytes(size.brotli, before?.brotli),
];

const reportSizes = (sizes: Sizes, before?: Sizes) => {
  printTable("Size", [
    ["", "raw", "gzip", "brotli"],
    sizeRow("WASM", sizes.wasm, before?.wasm),
    sizeRow("Startup JS", sizes.startupJs, before?.startupJs),
    sizeRow("Lazy JS", sizes.lazyJs, before?.lazyJs),
  ]);
};

/** The baseline, unless its times are from another machine. */
const comparable = <T extends { machine: string }>(
  results: T,
  before: T | undefined,
): T | undefined => {
  if (before && before.machine !== results.machine) {
    console.log(
      `\nThe baseline's times are from another machine (${before.machine}), so they are not compared.`,
    );

    return undefined;
  }

  return before;
};

const reportLatency = (latency: Latency, baseline?: Latency) => {
  const before = comparable(latency, baseline);
  const documents = Object.entries(latency.documents);

  printTable("Latency", [
    ["", "open", "typing p50", "typing p95", "of which WASM"],
    ...documents.map(([name, { open, typing, wasm }]) => {
      const old = before?.documents[name];

      return [
        name,
        milliseconds(open, old?.open),
        milliseconds(typing.p50, old?.typing.p50),
        milliseconds(typing.p95, old?.typing.p95),
        milliseconds(wasm, old?.wasm),
      ];
    }),
  ]);

  console.log(`\n  WASM load: ${milliseconds(latency.load, before?.load)}`);

  const missed = documents.filter(
    ([, { kb, typing }]) => kb <= GOAL.kb && typing.p95 > GOAL.ms,
  );

  console.log(
    `  Goal, typing p95 within ${GOAL.ms} ms up to ${GOAL.kb} KB: ${
      missed.length === 0
        ? "met"
        : `missed by ${missed.map(([name]) => name).join(", ")}`
    }`,
  );
};

const reportMermaid = (mermaid: Mermaid, baseline?: Mermaid) => {
  const before = comparable(mermaid, baseline);
  const diagrams = Object.entries(mermaid.diagrams);

  // Only of the diagrams both have, or adding one would look like a change.
  const oldDiagrams = Object.entries(before?.diagrams ?? {}).filter(
    ([name]) => name in mermaid.diagrams,
  );

  const summary = (name: string, p: number) => [
    name,
    ...(["first", "again"] as const).map((time) =>
      milliseconds(
        percentile(
          diagrams.map(([, times]) => times[time]),
          p,
        ),
        oldDiagrams.length === diagrams.length
          ? percentile(
              oldDiagrams.map(([, times]) => times[time]),
              p,
            )
          : undefined,
      ),
    ),
  ];

  printTable("Mermaid", [
    ["", "first", "again"],
    ...diagrams.map(([name, { first, again }]) => {
      const old = before?.diagrams[name];

      return [
        name,
        milliseconds(first, old?.first),
        milliseconds(again, old?.again),
      ];
    }),
    summary("p50", 0.5),
    summary("p90", 0.9),
    summary("slowest", 1),
  ]);

  const problems = Object.entries(mermaid.problems);
  console.log(`\n  Broken diagrams: ${problems.length || "none"}`);

  for (const [name, problem] of problems) {
    console.log(`    ${name}: ${problem}`);
  }

  console.log(
    `  Attacks that ran a script: ${mermaid.attacks.join(", ") || "none"}`,
  );
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { save: { type: "boolean", default: false } },
});

const unknown = positionals.filter((name) => !SUITES.includes(name));

if (unknown.length > 0) {
  throw new Error(
    `Unknown suite: ${unknown.join(", ")}. There are ${SUITES.join(", ")}.`,
  );
}

const suites = new Set(positionals.length > 0 ? positionals : SUITES);

// SAFETY: baseline.json is only written below, from `Results`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const baseline = (
  existsSync(BASELINE) ? JSON.parse(await readFile(BASELINE, "utf8")) : {}
) as Results;

const results: Results = {};

await buildWasm();

if (suites.has("size")) {
  console.log("Measuring sizes...");
  results.size = await measureSizes();
}

if (suites.has("latency") || suites.has("mermaid")) {
  await buildPage();
}

if (suites.has("latency")) {
  results.latency = await measureLatency();
}

if (suites.has("mermaid")) {
  results.mermaid = await measureMermaid();
}

if (results.size) {
  reportSizes(results.size, baseline.size);
}

if (results.latency) {
  reportLatency(results.latency, baseline.latency);
}

if (results.mermaid) {
  reportMermaid(results.mermaid, baseline.mermaid);
}

if (values.save) {
  await writeFile(
    BASELINE,
    `${JSON.stringify({ ...baseline, ...results }, null, 2)}\n`,
  );

  console.log(`\nSaved to ${BASELINE}`);
}
