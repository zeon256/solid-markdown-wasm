// What the benchmark page offers to the Node side. All times are milliseconds.

import type { Diagram } from "./diagrams.ts";
import type { DocumentKind } from "./documents.ts";

export interface TypingSamples {
  /** From changing the source to the preview having been painted. */
  update: Array<number>;
  /** `render_md` alone, for the same kind of edit. */
  render: Array<number>;
}

/** Times run until the diagram has been painted. */
export interface DiagramResult {
  /** The first render, which loads the engine. */
  first: number;
  /** Renders after that. */
  samples: Array<number>;
  /** Why the diagram is wrong, or null if it is fine. */
  problem: string | null;
}

export interface BenchPage {
  /** Mount the renderer and wait for its WASM to be ready. */
  load: () => Promise<number>;
  /** Show a document for the first time. */
  open: (kind: DocumentKind, kb: number) => Promise<number>;
  /** Type into the middle of a document, one character per sample. */
  type: (kind: DocumentKind, kb: number) => Promise<TypingSamples>;
  renderDiagram: (diagram: Diagram) => Promise<DiagramResult>;
  /** Whether a diagram gets a script to run by calling `attacked()`. */
  runAttack: (source: string) => Promise<boolean>;
}

declare global {
  // Globals can only be declared with `var`.
  var bench: BenchPage;
}
