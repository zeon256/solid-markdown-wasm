// Runs the benchmark page in Chrome.

import { createReadStream, existsSync } from "node:fs";
import { cpus } from "node:os";
import { extname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { launch } from "puppeteer-core";
import type { Browser } from "puppeteer-core";
import { preview } from "vite";
import type { Plugin } from "vite";
import { PAGE_DIST } from "./build.ts";
import type { DiagramResult } from "./page/api.ts";
import { ATTACKS, DIAGRAMS } from "./page/diagrams.ts";
import type { DocumentKind } from "./page/documents.ts";

const LOADS = 3;
const DIAGRAM_LIMIT_MS = 20_000;

/** What a Mermaid engine is downloaded over: 50 Mbit/s, in bytes per second. */
const NETWORK = { download: 50e6 / 8, upload: 10e6 / 8, latency: 20 };

const DOCUMENTS: Array<{ kind: DocumentKind; kb: number }> = [
  // How latency grows with the document.
  { kind: "mixed", kb: 10 },
  { kind: "mixed", kb: 50 },
  { kind: "mixed", kb: 100 },
  { kind: "mixed", kb: 250 },
  // Where it comes from.
  { kind: "prose", kb: 100 },
  { kind: "code", kb: 100 },
  { kind: "math", kb: 100 },
  { kind: "diagrams", kb: 10 },
];

/** Milliseconds. */
export interface DocumentLatency {
  kb: number;
  /** Showing the document for the first time. */
  open: number;
  /** From an edit to its result being painted. */
  typing: { p50: number; p95: number };
  /** The part of `typing` spent in WASM (p50). */
  wasm: number;
}

export interface Latency {
  /** Times are only comparable if this is the same. */
  machine: string;
  /** Loading, compiling and starting the WASM. */
  load: number;
  documents: Record<string, DocumentLatency>;
}

/** Milliseconds until a diagram is painted. */
export interface DiagramTimes {
  /** On a page that has not shown a diagram yet, so it includes downloads. */
  first: number;
  /** Once everything it needs is loaded (p50). */
  again: number;
}

export interface Mermaid {
  machine: string;
  diagrams: Record<string, DiagramTimes>;
  /** What is wrong, by diagram. */
  problems: Record<string, string>;
  /** The attacks that got a script to run. */
  attacks: Array<string>;
}

export const percentile = (samples: Array<number>, p: number): number => {
  const sorted = samples.toSorted((a, b) => a - b);
  const value = sorted[Math.ceil(sorted.length * p) - 1];

  if (value === undefined) {
    throw new Error("There are no samples.");
  }

  return Math.round(value * 10) / 10;
};

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
};

/** Vite's preview server doesn't compress, which would inflate downloads. */
const serveCompressed: Plugin = {
  name: "serve-compressed",
  configurePreviewServer: ({ middlewares }) => {
    middlewares.use((request, response, next) => {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      const file = join(PAGE_DIST, `${pathname}.br`);
      const type = CONTENT_TYPES[extname(pathname)];

      if (type === undefined || !existsSync(file)) {
        next();

        return;
      }

      response.setHeader("Content-Type", type);
      response.setHeader("Content-Encoding", "br");
      createReadStream(file).pipe(response);
    });
  },
};

/** Open the page in a new profile, so that no run finds another's caches. */
async function openPage(browser: Browser, url: string) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction("globalThis.bench !== undefined");

  return page;
}

async function withBrowser<T>(
  measure: (browser: Browser, url: string) => Promise<T>,
): Promise<T> {
  const server = await preview({
    configFile: false,
    root: import.meta.dirname,
    plugins: [serveCompressed],
    build: { outDir: PAGE_DIST },
    preview: { host: "127.0.0.1" },
  });

  try {
    const [url] = server.resolvedUrls?.local ?? [];

    if (url === undefined) {
      throw new Error("The benchmark page is not being served.");
    }

    const { CHROME_PATH } = process.env;

    const browser = await launch({
      ...(CHROME_PATH
        ? { executablePath: CHROME_PATH }
        : { channel: "chrome" as const }),
      defaultViewport: { width: 900, height: 1000 },
      // Paint right away rather than on the display's next refresh, which would
      // add up to 16 ms of noise.
      args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"],
    });

    try {
      return await measure(browser, url);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

const describeMachine = async (browser: Browser) =>
  `${cpus()[0]?.model ?? "unknown CPU"}, ${await browser.version()}`;

export const measureLatency = () =>
  withBrowser<Latency>(async (browser, url) => {
    const loads: Array<number> = [];
    const documents: Latency["documents"] = {};

    for (const { kind, kb } of DOCUMENTS) {
      const name = `${kind} ${kb} KB`;
      const opens: Array<number> = [];
      console.log(`Typing into ${name}...`);

      for (let i = 1; i <= LOADS; i++) {
        const page = await openPage(browser, url);
        loads.push(await page.evaluate(() => globalThis.bench.load()));

        opens.push(
          await page.evaluate(
            (...args) => globalThis.bench.open(...args),
            kind,
            kb,
          ),
        );

        if (i === LOADS) {
          const { update, render } = await page.evaluate(
            (...args) => globalThis.bench.type(...args),
            kind,
            kb,
          );

          documents[name] = {
            kb,
            open: percentile(opens, 0.5),
            typing: {
              p50: percentile(update, 0.5),
              p95: percentile(update, 0.95),
            },
            wasm: percentile(render, 0.5),
          };
        }

        await page.browserContext().close();
      }
    }

    return {
      machine: await describeMachine(browser),
      load: percentile(loads, 0.5),
      documents,
    };
  });

export const measureMermaid = () =>
  withBrowser<Mermaid>(async (browser, url) => {
    const results: Mermaid = {
      machine: await describeMachine(browser),
      diagrams: {},
      problems: {},
      attacks: [],
    };

    // Everything gets a page of its own, as an engine may crash or hang.
    for (const diagram of DIAGRAMS) {
      console.log(`Rendering ${diagram.name}...`);
      const page = await openPage(browser, url);
      // Whoever sees a diagram is already looking at rendered Markdown.
      await page.evaluate(() => globalThis.bench.load());
      await page.emulateNetworkConditions(NETWORK);

      const { first, samples, problem } = await Promise.race<DiagramResult>([
        page.evaluate(
          (...args) => globalThis.bench.renderDiagram(...args),
          diagram,
        ),
        setTimeout(
          DIAGRAM_LIMIT_MS,
          {
            first: 0,
            samples: [],
            problem: `took over ${DIAGRAM_LIMIT_MS} ms`,
          },
          { ref: false },
        ),
      ]);

      if (samples.length > 0) {
        results.diagrams[diagram.name] = {
          first: percentile([first], 1),
          again: percentile(samples, 0.5),
        };
      }

      if (problem !== null) {
        results.problems[diagram.name] = problem;
      }

      await page.browserContext().close();
    }

    for (const { name, source } of ATTACKS) {
      const page = await openPage(browser, url);

      const attacked = await page.evaluate(
        (...args) => globalThis.bench.runAttack(...args),
        source,
      );

      if (attacked) {
        results.attacks.push(name);
      }

      await page.browserContext().close();
    }

    return results;
  });
