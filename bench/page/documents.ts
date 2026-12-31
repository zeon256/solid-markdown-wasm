// Generated documents, so sizes are exact and every run sees the same text.

/**
 * What a document is made of. Edits land in the kind of block it is named
 * after, so its cache entry is the one that misses: `code` types inside a code
 * block, `math` inside a formula, `diagrams` inside a Mermaid block. `mixed`
 * types in a paragraph.
 */
export type DocumentKind = "mixed" | "prose" | "code" | "math" | "diagrams";

/** A document split where the edits go. */
export interface BenchDocument {
  head: string;
  tail: string;
  /** Number of Mermaid blocks. */
  diagrams: number;
}

/** Marks where a block takes its edits. Never part of the document. */
const CARET = "\0";

const prose = (i: number) => `## Section ${i}

Lorem **ipsum** dolor sit amet ${i}, _consectetur_ [adipiscing](https://example.com/${i}) elit, sed do \`eiusmod\` tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam ${i * 7}, quis nostrud exercitation ullamco${CARET} laboris.

- item one ${i}
- item two
  - nested ${i}

| Name | Value |
| ---- | ----- |
| ${i} | x     |

`;

const code = (i: number) => {
  const lines = Array.from(
    { length: 12 },
    (_, line) =>
      `pub fn f_${i}_${line}(x: u32) -> Result<u32, Error> { let y = x + ${i * line}; Ok(y * 2) } // note ${line}`,
  );

  return `\`\`\`rust\n${lines.join("\n")}${CARET}\n\`\`\`\n\n`;
};

const math = (i: number) => `$$
sum_(k=${i})^n k^2 = (n(n+1)(2n+1))/6 + "term${CARET}" + ${i}
$$

Inline $x_${i}^2 + y^2$ text.

`;

const diagram = (i: number) => `\`\`\`mermaid
flowchart TD
    A[Start ${i}] --> B{Is it working${CARET}}
    B -->|Yes| C[Great]
    B -->|No| D[Debug]
    D --> B
    C --> E[End]
\`\`\`

`;

const withoutCaret = (block: string) => block.replace(CARET, "");

/** The blocks of section `i`; the caret is only kept where edits belong. */
const SECTIONS: Record<DocumentKind, (i: number) => string> = {
  mixed: (i) =>
    prose(i) +
    (i % 3 === 0 ? withoutCaret(code(i)) : "") +
    (i % 4 === 0 ? withoutCaret(math(i)) : ""),
  prose,
  code: (i) => withoutCaret(prose(i)) + code(i),
  math: (i) => withoutCaret(prose(i)) + math(i),
  diagrams: (i) => withoutCaret(prose(i)) + diagram(i),
};

/** Build a document of at least `kb` KiB with its edits halfway through. */
export function buildDocument(kind: DocumentKind, kb: number): BenchDocument {
  const sections: Array<string> = [];
  let length = 0;

  while (length < kb * 1024) {
    const section = SECTIONS[kind](sections.length);
    sections.push(section);
    length += section.length;
  }

  const middle = Math.floor(sections.length / 2);
  const [before = "", after = ""] = (sections[middle] ?? "").split(CARET);

  return {
    head: sections.slice(0, middle).map(withoutCaret).join("") + before,
    tail:
      after +
      sections
        .slice(middle + 1)
        .map(withoutCaret)
        .join(""),
    diagrams: kind === "diagrams" ? sections.length : 0,
  };
}
