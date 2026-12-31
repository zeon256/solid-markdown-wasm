import { render } from "@solidjs/web";
import { render_md_with_diagrams } from "markdown-renderer";
import { createSignal } from "solid-js";
import type { Component } from "solid-js";

import "../../example/src/styles/base.css";
import "../../example/src/styles/markdown.css";
import "../../example/src/styles/code-blocks.css";
import "../../example/src/styles/mermaid.css";
import {
  DEFAULT_MERMAID_CONFIG,
  MarkdownRenderer,
  useMermaidRenderer,
} from "../../src/index.ts";
import { getDiagramOptions } from "../../src/utils/useMermaidRenderer.ts";
import { buildDocument } from "./documents.ts";

const THEME = "one-dark";

// The first edits run code the browser has not optimized yet.
const WARMUP_EDITS = 5;
const EDITS = 25;
const DIAGRAM_SAMPLES = 7;
/** Slow diagrams get fewer samples: none are started after this time. */
const DIAGRAM_BUDGET_MS = 3000;

const root = document.createElement("div");
document.body.append(root);

/** Resolves once the changes made so far have been painted. */
const painted = () => {
  const { promise, resolve } = Promise.withResolvers<void>();

  // The message arrives after the frame this callback belongs to.
  requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener("message", () => resolve());
    port1.start();
    port2.postMessage(null);
  });

  return promise;
};

const [markdown, setMarkdown] = createSignal("");

/** Set the source and wait until all of it, diagrams included, is painted. */
const show = async (source: string, diagrams: number) => {
  setMarkdown(source);

  do {
    await painted();
  } while (
    root.querySelectorAll("pre[data-mermaid-source] > :is(svg, .mermaid-error)")
      .length < diagrams
  );
};

/** Timings of a preview that shows errors, or nothing, are worthless. */
const assertRendered = () => {
  if (!root.querySelector("h2")) {
    throw new Error("The document was not rendered.");
  }

  const failed = root.querySelector(".math-error, .mermaid-error");

  if (failed) {
    throw new Error(`The document has a broken block: ${failed.outerHTML}`);
  }
};

/** Mount the library's Mermaid renderer and a place to put its diagrams. */
const mountMermaid = () => {
  let renderMermaid!: (code: string) => Promise<string>;

  const Host: Component = () => {
    ({ renderMermaid } = useMermaidRenderer());

    return null;
  };

  const host = document.createElement("div");
  document.body.append(host);
  render(() => <Host />, host);

  const stage = document.createElement("div");
  document.body.append(stage);

  return { renderMermaid, stage };
};

/** Pixels a label may stick out by, as glyphs are not exactly their advance. */
const LABEL_TOLERANCE = 2;

/** The first label that is wider than what it is in, if there is one. */
const findCutOffLabel = (svg: SVGSVGElement): string | null => {
  const image = svg.getBoundingClientRect();

  const shapes = [
    ...svg.querySelectorAll<SVGGeometryElement>(
      "rect, circle, ellipse, polygon, path",
    ),
  ].filter(
    (shape) =>
      !shape.closest("defs, marker, clipPath") &&
      getComputedStyle(shape).fill !== "none",
  );

  for (const label of svg.querySelectorAll("text, foreignObject")) {
    const range = document.createRange();
    range.selectNodeContents(label);

    const text =
      label.localName === "text"
        ? label.getBoundingClientRect()
        : range.getBoundingClientRect();

    if (text.width === 0) {
      continue;
    }

    const center = new DOMPoint(
      text.x + text.width / 2,
      text.y + text.height / 2,
    );

    // Labels are centered in their node, so that is the smallest shape there.
    const node =
      label.localName === "text"
        ? shapes
            .flatMap((shape) =>
              shape.isPointInFill(
                center.matrixTransform(shape.getScreenCTM()?.inverse()),
              )
                ? [shape.getBoundingClientRect()]
                : [],
            )
            .toSorted((a, b) => a.width * a.height - b.width * b.height)[0]
        : label.getBoundingClientRect();

    if (
      [image, node ?? image].some(
        ({ left, right }) =>
          text.left < left - LABEL_TOLERANCE ||
          text.right > right + LABEL_TOLERANCE,
      )
    ) {
      return label.textContent;
    }
  }

  return null;
};

const findProblem = (
  stage: HTMLElement,
  labels: Array<string>,
): string | null => {
  const svg = stage.querySelector("svg");

  if (!svg) {
    return `not rendered: ${stage.textContent?.trim()}`;
  }

  const cutOff = findCutOffLabel(svg);

  for (const style of stage.querySelectorAll("style")) {
    style.remove();
  }

  // Engines wrap labels differently, so whitespace can't be compared.
  const text = stage.textContent?.replaceAll(/\s/g, "") ?? "";

  // A statement or tag that was not understood can end up in a label.
  if (/-->|<\/\w/.test(text)) {
    return "shows part of its source as a label";
  }

  const missing = labels.filter(
    (label) => !text.includes(label.replaceAll(/\s/g, "")),
  );

  if (missing.length > 0) {
    return `missing ${missing.join(", ")}`;
  }

  return cutOff === null ? null : `cuts off ${cutOff.trim()}`;
};

globalThis.bench = {
  load: () => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const start = performance.now();

    render(
      () => (
        <MarkdownRenderer
          class="markdown-body"
          markdown={markdown()}
          theme={THEME}
          immediateRenderMermaid
          onLoaded={() => resolve(performance.now() - start)}
        />
      ),
      root,
    );

    return promise;
  },

  open: async (kind, kb) => {
    const { head, tail, diagrams } = buildDocument(kind, kb);
    const start = performance.now();
    await show(head + tail, diagrams);
    const time = performance.now() - start;
    assertRendered();

    return time;
  },

  type: async (kind, kb) => {
    const { head, tail, diagrams } = buildDocument(kind, kb);
    const update: Array<number> = [];
    const renderOnly: Array<number> = [];
    let typed = "";

    for (let i = 0; i < WARMUP_EDITS + EDITS; i++) {
      typed += "e";
      const source = head + typed + tail;
      const start = performance.now();
      await show(source, diagrams);

      if (i >= WARMUP_EDITS) {
        update.push(performance.now() - start);
      }
    }

    assertRendered();

    // Keeps typing, as text that was already shown would come from the caches.
    for (let i = 0; i < EDITS; i++) {
      typed += "e";
      const source = head + typed + tail;
      const start = performance.now();
      render_md_with_diagrams(
        source,
        THEME,
        ...getDiagramOptions(DEFAULT_MERMAID_CONFIG),
      );
      renderOnly.push(performance.now() - start);
    }

    return { update, render: renderOnly };
  },

  renderDiagram: async ({ source, labels }) => {
    const { renderMermaid, stage } = mountMermaid();
    const samples: Array<number> = [];
    let first = 0;

    const draw = async (code: string) => {
      const start = performance.now();
      stage.innerHTML = await renderMermaid(code);
      await painted();

      return performance.now() - start;
    };

    try {
      first = await draw(source);
      const deadline = performance.now() + DIAGRAM_BUDGET_MS;

      while (
        samples.length === 0 ||
        (samples.length < DIAGRAM_SAMPLES && performance.now() < deadline)
      ) {
        // The comment makes the source new to the renderer's cache.
        samples.push(await draw(`${source}\n%% ${samples.length}`));
      }

      return { first, samples, problem: findProblem(stage, labels) };
    } catch (error) {
      return { first, samples, problem: `crashed: ${String(error)}` };
    }
  },

  runAttack: async (source) => {
    const { renderMermaid, stage } = mountMermaid();
    const calls: Array<number> = [];

    Object.assign(globalThis, {
      attacked: () => calls.push(performance.now()),
    });

    stage.innerHTML = await renderMermaid(source);

    for (const link of stage.querySelectorAll("a")) {
      link.dispatchEvent(new MouseEvent("click", { cancelable: true }));
    }

    // Event handlers such as `onerror` run once the image failed to load.
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 200);
    await promise;

    return calls.length > 0;
  },
};
