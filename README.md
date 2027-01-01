![solid-markdown-wasm](https://assets.solidjs.com/banner?type=solid-markdown-wasm&background=tiles&project=%20)

<p align="center">
	<a href="https://oxc.rs"><img alt="Linted with oxlint" src="https://img.shields.io/badge/linted_with-oxlint-32f3e9?style=flat"></a>
	<a href="https://github.com/zeon256/solid-markdown-wasm/actions/workflows/node.yml"><img alt="Node.js CI" src="https://github.com/zeon256/solid-markdown-wasm/actions/workflows/build-release.yml/badge.svg"></a>
	<img alt="GitHub License" src="https://img.shields.io/github/license/zeon256/solid-markdown-wasm">
	<img alt="NPM Version" src="https://img.shields.io/npm/v/solid-markdown-wasm">
	<img alt="GitHub Actions SHA Pinned" src="https://img.shields.io/badge/SHA_Pinned-Actions-blue?style=flat&logo=githubactions">
	<img alt="NPM Provenance" src="https://img.shields.io/badge/NPM-Provenance-blue?style=flat&logo=npm">
</p>

# solid-markdown-wasm

> CommonMark markdown renderer for solidjs using wasm

## Features

- Compliant with [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/ "commonmark spec")
- Math rendering support in [Typst](https://github.com/typst/typst "typst github") syntax (without embedded `#` code)
- Syntax highlighting using [syntect](https://github.com/trishume/syntect "syntect github")
- Huge support for languages and themes
- Support for iframes (e.g. YouTube embeds)
- Sanitization of HTML and links for security with ammonia library
- Easy to use

## Users

- Using this project and want your company/project here? Feel free to open a PR!

## Example

Visit [live-preview.inve.rs](https://live-preview.inve.rs "live-preview") to see the deployed SolidJS demo (`./example`). It uses [Monaco](https://microsoft.github.io/monaco-editor/ "monaco-editor") + [StyleX](https://stylexjs.com/ "stylex") + [solidjs](https://www.solidjs.com/ "solidjs").

Run it locally from the repository root:

```bash
pnpm example:dev
```

## Installation

```bash
npm install solid-markdown-wasm solid-js @solidjs/web
```

Requires Solid 2 (`solid-js` and `@solidjs/web` `^2.0.3`). For Solid 1.x, use `solid-markdown-wasm@1`.

## Vite Configuration

This library uses WebAssembly. To ensure the WASM binary is kept separate (not inlined as base64), you need to configure Vite:

### Install the required plugin:

```bash
npm install -D vite-plugin-wasm
# or
pnpm add -D vite-plugin-wasm
```

### Update your `vite.config.ts`:

```typescript
import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  plugins: [
    wasm(), // Add this plugin (must be before solid())
    solid(),
  ],
});
```

> **Note:** The `vite-plugin-wasm` plugin ensures the `.wasm` file is kept as a separate binary asset instead of being inlined as base64, which would significantly increase bundle size.

## Usage

```tsx
import { type Component, createSignal } from "solid-js";
import { MarkdownRenderer } from "solid-markdown-wasm";

const App: Component = () => {
  const [markdown, setMarkdown] = createSignal<string>("# Hello, Markdown!");

  const handleInput = (
    event: InputEvent & { currentTarget: HTMLTextAreaElement },
  ) => {
    setMarkdown(event.currentTarget.value);
  };

  return (
    <div>
      <h1>Markdown Editor</h1>
      <textarea
        rows={10}
        cols={50}
        value={markdown()}
        onInput={handleInput}
        placeholder="Enter your markdown here..."
      />
      <h2>Preview:</h2>
      <MarkdownRenderer
        markdown={markdown()}
        theme="base16-ocean-dark"
        onLoaded={() => {
          console.log("Markdown rendered successfully");
        }}
        fallback={<div>Loading...</div>}
      />
    </div>
  );
};

export default App;
```

## Images and Links

| Prop          | Type                                                                    | Description                                                                                                       |
| ------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `resolveUrl`  | `(url: string, kind: "image" \| "link") => string \| null \| undefined` | Called for each image and link URL. Return a string to replace it, `null` to remove it or `undefined` to keep it. |
| `onLinkClick` | `(href: string, event: MouseEvent) => void`                             | Receives clicks on links. The browser still follows the link unless you call `preventDefault()`.                  |

`resolveUrl` is reactive: when a signal it reads changes, the preview is updated in place. An app that stores its own images can leave one out while it loads:

```tsx
const [blobUrls, setBlobUrls] = createSignal<Record<string, string>>({});
const requested = new Set<string>();

const resolveUrl: ResolveUrl = (url, kind) => {
  // Links and absolute URLs stay as they are
  if (kind === "link" || URL.canParse(url)) return;

  if (!requested.has(url)) {
    requested.add(url);
    // `readImage` is your storage lookup, returning a `Blob`
    readImage(url).then((blob) =>
      setBlobUrls((urls) => ({ ...urls, [url]: URL.createObjectURL(blob) })),
    );
  }

  return blobUrls()[url] ?? null;
};

<MarkdownRenderer markdown={markdown()} resolveUrl={resolveUrl} />;
```

URLs written in Markdown syntax are percent-encoded (`猫.png` becomes `%E7%8C%AB.png`), while those in raw HTML stay as written. What `resolveUrl` returns is trusted and not sanitized, so don't return a decoded URL without checking its scheme: it could be `javascript:`. `<iframe src>`, `<use href>` and `url(...)` in styles are not covered, and can still load relative URLs.

`onLinkClick` receives `href` as it is in the preview: after `resolveUrl`, and not turned into a full URL, so you can resolve relative links against the current document. Clicks with Ctrl, Cmd or Shift held are passed on too, so check the event before handling them yourself. Middle clicks are not: browsers fire `auxclick` for those.

### Links to Headings

Headings get GitHub-style IDs prefixed with `user-content-`, which keeps them from clashing with IDs of your page. Clicking a link such as `[link](#some-heading)` scrolls to its heading without changing the URL of your page. `resolveUrl` has to keep such links as they are.

To open a document at a heading, scroll to it from `onLoaded`, or after setting `markdown`. The HTML isn't in the page yet at that point, so wait for it with Solid's `onFlush`:

```ts
onFlush(() => {
  document.getElementById("user-content-some-heading")?.scrollIntoView();
});
```

## Scroll Sync

Every rendered block carries a `data-sourcepos` attribute, so the preview can follow an editor (and the editor can follow the preview) by source line. Positions are measured from the live DOM, so it stays aligned when Mermaid diagrams are rendered or toggled back to source, code blocks collapse, or iframes and other raw HTML sit between blocks. Paragraphs and code shown as source line up per source line; content with no line structure (rendered diagrams, images, iframes) is interpolated across its height. When content re-renders or changes height, the preview keeps the last synced line at the top.

| Prop              | Type                                 | Description                                                                                                                            |
| ----------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `scrollSyncRef`   | `(sync: MarkdownScrollSync) => void` | Receives `{ scrollToLine(line) }`. It scrolls the preview so a 1-based source line (fractional values are allowed) sits at the top.    |
| `onScrollLine`    | `(line: number) => void`             | Called with the source line at the top of the preview when the user scrolls it. Scrolls made through `scrollToLine` do not trigger it. |
| `scrollContainer` | `HTMLElement`                        | Element that scrolls the preview. Defaults to the nearest scrollable ancestor, or the document.                                        |

Scroll sync is inactive unless `scrollSyncRef` or `onScrollLine` is provided. Your editor-side code must also skip the scroll events it causes when following the preview. Here is a Monaco example (`setScrollTop` with `ScrollType.Immediate` fires its scroll event synchronously):

```tsx
let preview: MarkdownScrollSync | undefined;
let applying = false;

// Monaco onMount
editor.onDidScrollChange((e) => {
  if (!e.scrollTopChanged || applying) return;
  // Top visible line; add a fraction for partially scrolled lines.
  preview?.scrollToLine(editor.getVisibleRanges()[0].startLineNumber);
});

const scrollEditorToLine = (line: number) => {
  applying = true;
  editor.setScrollTop(
    editor.getTopForLineNumber(Math.floor(line)),
    monaco.editor.ScrollType.Immediate,
  );
  applying = false;
};

<MarkdownRenderer
  markdown={markdown()}
  scrollSyncRef={(sync) => (preview = sync)}
  onScrollLine={scrollEditorToLine}
/>;
```

See `example/src/editor.ts` for a version that interpolates within wrapped lines.

## Customising Code Block Headers

The rendered code blocks include a header with a language label and buttons for copying and collapsing code. You can customise these using CSS.

### CSS Classes

| Class                           | Description                                          |
| ------------------------------- | ---------------------------------------------------- |
| `.code-block-wrapper`           | Container wrapping the entire code block             |
| `.code-block-header`            | The header bar containing language label and buttons |
| `.code-block-language`          | The language label text (e.g., "typescript")         |
| `.code-block-buttons`           | Container for the action buttons                     |
| `.code-block-copy`              | The copy button                                      |
| `.code-block-collapse`          | The collapse/expand button                           |
| `.code-block-wrapper.collapsed` | Applied when code block is collapsed                 |
| `.code-block-copy.copied`       | Applied when code has been copied (for 2 seconds)    |

### Example CSS

```css
/* Dark theme header */
.markdown-body .code-block-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.5rem 1rem;
  background-color: #151b23;
  border-bottom: 1px solid #3d444db3;
}

/* Language label */
.markdown-body .code-block-language {
  font-size: 0.75rem;
  font-weight: 500;
  color: #9198a1;
}

/* Button container */
.markdown-body .code-block-buttons {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* Copy and collapse buttons */
.markdown-body .code-block-copy,
.markdown-body .code-block-collapse {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.25rem 0.5rem;
  font-size: 0.75rem;
  color: #9198a1;
  background: transparent;
  border: 1px solid #3d444db3;
  border-radius: 0.25rem;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.markdown-body .code-block-copy:hover,
.markdown-body .code-block-collapse:hover {
  color: #f0f6fc;
  background-color: #656c7633;
  border-color: #3d444d;
}

/* Icon sizing */
.markdown-body .code-block-copy svg,
.markdown-body .code-block-collapse svg {
  width: 1rem;
  height: 1rem;
}

/* Hide code when collapsed */
.markdown-body .code-block-wrapper.collapsed pre {
  display: none;
}

/* Success state after copying */
.markdown-body .code-block-copy.copied {
  color: #5eeed8;
  border-color: #5eeed8;
}
```

### CSS Variables

The default styles use CSS variables that you can override:

| Variable                  | Description             | Default (dark) |
| ------------------------- | ----------------------- | -------------- |
| `--bgColor-muted`         | Header background       | `#151b23`      |
| `--borderColor-muted`     | Border color            | `#3d444db3`    |
| `--fgColor-muted`         | Muted text/icon color   | `#9198a1`      |
| `--fgColor-default`       | Default text/icon color | `#f0f6fc`      |
| `--bgColor-neutral-muted` | Hover background        | `#656c7633`    |
| `--borderColor-default`   | Hover border color      | `#3d444d`      |
| `--fgColor-success`       | Success state color     | `#5eeed8`      |

## Mermaid Diagrams

`solid-markdown-wasm` has built-in support for rendering [Mermaid](https://mermaid.js.org/) diagrams. They are drawn in WebAssembly by [merman](https://github.com/Latias94/merman), which follows the syntax of Mermaid 13 but arranges some diagrams differently. By default, diagrams are shown as code until the user clicks to render them, but this can be configured.

### Props

| Prop                     | Type                                     | Description                                                                                                                                       | Default                  |
| ------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `immediateRenderMermaid` | `boolean`                                | If true, diagrams are drawn together with the Markdown.                                                                                           | `false`                  |
| `mermaidConfig`          | `(theme: "dark" \| "default") => object` | Returns a [Mermaid configuration](https://mermaid.js.org/config/schema-docs/config.html). It is passed on as JSON, so it can't contain functions. | `DEFAULT_MERMAID_CONFIG` |

### Customizing Mermaid Styles

You can customize the appearance of Mermaid diagrams and the full-screen preview modal using the following CSS classes.

| Class                      | Description                                                        |
| -------------------------- | ------------------------------------------------------------------ |
| `.mermaid-render-btn`      | The button shown when `immediateRenderMermaid` is `false`.         |
| `.mermaid-clickable`       | Applied to the container when diagrams are clickable for preview.  |
| `.code-block-maximize`     | The maximize button in the code block header for Mermaid diagrams. |
| `.mermaid-preview-overlay` | The full-screen modal backdrop for the preview.                    |
| `.mermaid-preview-content` | Container for the SVG in the full-screen preview.                  |
| `.mermaid-preview-close`   | The close button in the full-screen preview.                       |

> **Tip:** In addition to the maximize button, users can also click directly on a rendered Mermaid diagram to open the full-screen preview.

> **Note:** The full-screen preview is mounted in `<body>`, so its styles and the CSS variables they use must not be scoped to an element inside your app.

### Example CSS for Mermaid

```css
/* Customise the render button */
.mermaid-render-btn {
  display: block;
  margin: 1rem auto;
  padding: 0.5rem 1rem;
  background: #238636;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

/* Customise the full-screen preview */
.mermaid-preview-overlay {
  background-color: rgba(0, 0, 0, 0.9);
  backdrop-filter: blur(10px);
}

/* Make the diagram interactive */
.mermaid-clickable pre[data-mermaid-processed="true"] {
  cursor: pointer;
  transition: opacity 0.2s;
}

.mermaid-clickable pre[data-mermaid-processed="true"]:hover {
  opacity: 0.9;
}

/* Ensure the SVG scales correctly in preview */
.mermaid-preview-content svg {
  max-width: 100%;
  max-height: 100%;
}
```

## Available Themes and supported Languages

For a list of available themes and languages, please refer to [THEMES_AND_LANGS.md](./THEMES_AND_LANGS.md). Autocomplete is also supported via your IDE as the themes are exported as unions of string literals.

## Internals

Internally, the renderer is implemented using [comrak](https://github.com/kivikakk/comrak "comrak github"), with math rendered to SVG by [Typst](https://github.com/typst/typst "typst github") and diagrams by [merman](https://github.com/Latias94/merman "merman github"), and then compiled down to webassembly using [wasm-pack](https://github.com/rustwasm/wasm-pack "wasm-pack github")
which is [called](./vite.config.ts) by [vite](https://vite.dev/ "vite website").

## Security

`solid-markdown-wasm` prioritizes security through multiple layers of protection:

### Supply Chain Security

- **SHA-pinned GitHub Actions**: All CI/CD actions are pinned to immutable commit SHAs, preventing supply chain attacks from compromised action tags. [Verify with `node verify-actions.ts`]
- **NPM Trusted Publishing**: Uses OIDC instead of long-lived tokens, with cryptographic provenance attestations for every release

### Runtime Security

- **Safe-by-default rendering**: Raw HTML and dangerous links are sanitized using the [ammonia](https://github.com/rust-ammonia/ammonia) library
- **WebAssembly sandbox**: Markdown rendering is isolated in a WASM sandbox with no direct system access
- **No unsafe options**: We don't expose comrak's "unsafe" rendering options

> [!IMPORTANT]
> comrak's "unsafe" option is enabled internally so that raw HTML such as iframes can be rendered. Potentially harmful HTML and links are then removed from the output by [ammonia](https://github.com/rust-ammonia/ammonia)

### Reporting Security Vulnerabilities:

> [!CAUTION]
> To report a security vulnerability, **please do not open a public GitHub issue**. Instead, please use the following method to contact the maintainers privately:

**Email**: Send an email to <me+security@inve.rs>.
Please provide as much detail as possible about the potential vulnerability, including steps to reproduce it. We will acknowledge your report promptly and work to address the issue as quickly as possible.

For more details, see [SECURITY.md](./SECURITY.md).

## Compiling From Source

You will need the following tools to compile from source

- [Rust compiler](https://www.rust-lang.org/ "rust compiler")
- [wasm-pack](https://github.com/rustwasm/wasm-pack "wasm-pack")
- [Node.js](https://nodejs.org/ "Node.js") 26 or later
- [pnpm](https://pnpm.io/ "pnpm")

Then run the following

```bash
# The JS package depends on the WASM package, so build that first
(cd markdown-renderer && wasm-pack build --target web --release --features sanitize)
node process_wasm_pkg.js
pnpm install
pnpm build
```

## Performance Optimizations

In order to not recompute syntax highlighting on every render, all code and math blocks are cached in an LRU cache. This drastically improves performance when rendering large documents with many code blocks.

To measure the effect of a change, see [Benchmarks](./CONTRIBUTING.md#benchmarks).

## Contributing

For contributing to `solid-markdown-wasm`, please refer to the [CONTRIBUTING.md](./CONTRIBUTING.md) file for guidelines on how to contribute to this project.

## Support This Project

If you find `solid-markdown-wasm` useful and would like to support its development, you can consider making a donation on wise. Your contribution helps ensure continued maintenance and improvements.

<img src="./@budisyahiddinb-wisetag.png" width="150">

[Donate on Wise](https://wise.com/pay/me/budisyahiddinb)

Thank you for your support!

## License

`solid-markdown-wasm` is released under the [MIT License](./LICENSE.md).

### Contribution

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in `solid-markdown-wasm` by you, shall be licensed as MIT, without any additional terms or conditions.
