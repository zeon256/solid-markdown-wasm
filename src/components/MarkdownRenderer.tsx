import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import {
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Code,
  Copy,
  Maximize,
  Play,
  X,
} from "lucide";
import init, { render_md, render_md_with_diagrams } from "markdown-renderer";
import type { Themes } from "markdown-renderer";
import {
  Show,
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  onSettled,
  untrack,
} from "solid-js";
import type { Component } from "solid-js";
import { createIcon, setIcon } from "../utils/icons.js";
import { resolveUrls, setResolvedHtml } from "../utils/resolveUrls.js";
import type { ResolveUrl } from "../utils/resolveUrls.js";
import {
  DEFAULT_MERMAID_CONFIG,
  getDiagramOptions,
  getSystemTheme,
  useMermaidRenderer,
  watchSystemTheme,
} from "../utils/useMermaidRenderer.js";
import type { MermaidConfigFn } from "../utils/useMermaidRenderer.js";
import {
  buildScrollMap,
  countLines,
  findScrollContainer,
  lineToOffset,
  offsetToLine,
  scrollEventTarget,
} from "../utils/scrollSync.js";
import type { ScrollMap } from "../utils/scrollSync.js";

export type { Themes } from "markdown-renderer";

// Icon size constant
const ICON_SIZE = 16;

// Same as `HEADING_ID_PREFIX` in `markdown-renderer/src/lib.rs`.
const HEADING_ID_PREFIX = "user-content-";

// Cancels the browser's own dialog box, so the preview looks the way its
// `.mermaid-preview-*` classes say and nothing else.
const PREVIEW_DIALOG_STYLE: JSX.CSSProperties = {
  width: "100%",
  height: "100%",
  "max-width": "none",
  "max-height": "none",
  margin: 0,
  padding: 0,
  border: "none",
  overflow: "visible",
  color: "inherit",
  background: "none",
};

// Generate a stable hash from iframe src for consistent keys across renders
const hashSrc = (src: string): string => {
  let hash = 0;

  for (let i = 0; i < src.length; i++) {
    const char = src.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }

  return `iframe_${Math.abs(hash).toString(36)}`;
};

interface IframeDimensions {
  width: string | null;
  height: string | null;
}

interface ExtractedIframe extends IframeDimensions {
  html: string;
  src: string;
}

interface ExtractedHtml {
  html: string;
  iframes: Map<string, ExtractedIframe>;
}

interface CachedIframe extends IframeDimensions {
  iframe: HTMLIFrameElement;
  wrapper: HTMLDivElement;
  src: string;
}

// `decodeURIComponent` throws on an escape that isn't UTF-8, such as `%E4`, and
// on the stray `%` a raw `<a href>` can contain.
const decodeFragment = (fragment: string): string => {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
};

// Extract width/height attributes from iframe HTML
const extractIframeDimensions = (iframeHtml: string): IframeDimensions => {
  const widthMatch = iframeHtml.match(/width=["']?(\d+(?:px|%)?)/i);
  const heightMatch = iframeHtml.match(/height=["']?(\d+(?:px|%)?)/i);

  // Default to px if just a number
  const width = widthMatch
    ? /^\d+$/.test(widthMatch[1])
      ? `${widthMatch[1]}px`
      : widthMatch[1]
    : null;

  const height = heightMatch
    ? /^\d+$/.test(heightMatch[1])
      ? `${heightMatch[1]}px`
      : heightMatch[1]
    : null;

  return { width, height };
};

// Extract iframes from HTML and replace with placeholders using stable keys
const extractIframes = (html: string): ExtractedHtml => {
  const iframes = new Map<string, ExtractedIframe>();

  const iframeRegex = /<iframe[^>]*src="([^"]*)"[^>]*>.*?<\/iframe>/gi;
  const srcCounts = new Map<string, number>();

  const newHtml = html.replaceAll(iframeRegex, (match, src: string) => {
    // Use src-based stable key with counter for multiple same-src iframes
    const count = srcCounts.get(src) || 0;
    srcCounts.set(src, count + 1);
    const id = `${hashSrc(src)}_${count}`;

    const { width, height } = extractIframeDimensions(match);
    iframes.set(id, { html: match, src, width, height });

    // Apply dimensions to placeholder via inline style
    const style = [
      width ? `width:${width}` : "",
      height ? `height:${height}` : "",
    ]
      .filter(Boolean)
      .join(";");

    const styleAttr = style ? ` style="${style}"` : "";

    return `<div data-iframe-id="${id}" class="iframe-placeholder"${styleAttr}></div>`;
  });

  return { html: newHtml, iframes };
};

/** Imperative handle for driving the preview from a source position. */
export interface MarkdownScrollSync {
  /**
   * Scroll the preview so the 1-based source `line` (fractional values land
   * proportionally inside a block) sits at the top of the scroll container.
   * The position is kept as content re-renders or changes height (Mermaid
   * diagrams, collapsed code, images) until the user scrolls the preview.
   */
  scrollToLine: (line: number) => void;
}

export interface MarkdownRendererProps {
  markdown: string;
  class?: string;
  theme?: Themes;
  fallback?: JSX.Element;
  onLoaded?: () => void;
  /** Called when a link in the preview is clicked. Call `event.preventDefault()` to handle it yourself. */
  onLinkClick?: (href: string, event: MouseEvent) => void;
  immediateRenderMermaid?: boolean;
  mermaidConfig?: MermaidConfigFn;
  /**
   * Called for each image and link URL after sanitizing, before it reaches the page.
   * undefined keeps the URL, null removes it, a string replaces it.
   */
  resolveUrl?: ResolveUrl;
  /**
   * Receives the scroll sync handle once. Providing this or `onScrollLine`
   * enables scroll sync.
   */
  scrollSyncRef?: (sync: MarkdownScrollSync) => void;
  /**
   * Called with the 1-based (fractional) source line at the top of the
   * preview when the user scrolls it. Not called for scrolls made through
   * `scrollToLine`, so feeding it back into an editor does not loop.
   */
  onScrollLine?: (line: number) => void;
  /**
   * Element that scrolls the preview. Defaults to the nearest scrollable
   * ancestor, or the document.
   */
  scrollContainer?: HTMLElement;
}

export const MarkdownRenderer: Component<MarkdownRendererProps> = (props) => {
  const [loadingWasm, setLoadingWasm] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  const [fullScreenSvg, setFullScreenSvg] = createSignal<string | null>(null);

  // Current props are passed on every call, so no defaults are needed here.
  const { processBlocks, renderMermaid } = useMermaidRenderer();
  const [systemTheme, setSystemTheme] = createSignal(getSystemTheme());
  // Counts the HTML added with resolved URLs, for the URL effect to pick it up.
  const [urlRevision, setUrlRevision] = createSignal(0);

  // Store iframe data: element, wrapper, source, and dimensions
  const iframeCache = new Map<string, CachedIframe>();

  let contentRef: HTMLDivElement | undefined;
  let containerRef: HTMLDivElement | undefined;
  // Fixed overlay container for iframes - never moves in DOM
  let iframeOverlayRef: HTMLDivElement | undefined;
  let previewRef: HTMLDialogElement | undefined;
  let previewContentRef: HTMLDivElement | undefined;

  // ResizeObserver to reposition iframes when layout changes
  let resizeObserver: ResizeObserver | undefined;

  // Reposition all iframes to overlay their placeholders
  const repositionIframes = () => {
    if (!contentRef || !iframeOverlayRef || !containerRef) {
      return;
    }

    const containerRect = containerRef.getBoundingClientRect();

    for (const [id, cached] of iframeCache) {
      const placeholder = contentRef.querySelector(`[data-iframe-id="${id}"]`);

      if (placeholder) {
        const rect = placeholder.getBoundingClientRect();
        cached.wrapper.style.position = "absolute";
        cached.wrapper.style.left = `${rect.left - containerRect.left}px`;
        cached.wrapper.style.top = `${rect.top - containerRect.top}px`;
        cached.wrapper.style.width = `${rect.width}px`;
        cached.wrapper.style.height = `${rect.height}px`;
        cached.wrapper.style.display = "block";
      } else {
        // Placeholder no longer exists, hide the wrapper
        cached.wrapper.style.display = "none";
      }
    }
  };

  // --- Scroll sync -------------------------------------------------------
  // Source line the preview is pinned to; re-applied whenever layout changes.
  // Null until the first sync so plain usage never touches scroll position.
  let anchorLine: number | null = null;
  // Lazily measured line <-> offset map; null means stale.
  let scrollMap: ScrollMap | null = null;
  let scroller: HTMLElement | null = null;
  let lineCount = 1;
  // scrollTop produced by our own scrollTo; its scroll event is not the user's.
  let ignoreScrollTop: number | null = null;

  const scrollSyncEnabled = () =>
    Boolean(props.scrollSyncRef || props.onScrollLine);

  const getScrollMap = (): ScrollMap | null => {
    if (!scrollMap && contentRef && scroller) {
      scrollMap = buildScrollMap(contentRef, scroller, lineCount);
    }

    return scrollMap;
  };

  const applyAnchorLine = () => {
    if (anchorLine === null || !scroller) {
      return;
    }

    const map = getScrollMap();

    if (!map) {
      return;
    }

    const before = scroller.scrollTop;
    const target = lineToOffset(map, anchorLine);

    if (Math.abs(before - target) < 1) {
      return;
    }

    // Instant even if the container sets `scroll-behavior: smooth`; a smooth
    // scroll would emit intermediate events indistinguishable from the user's.
    scroller.scrollTo({ top: target, behavior: "instant" });

    const after = scroller.scrollTop;

    // Only expect an event if the (clamped) position actually moved.
    if (after !== before) {
      ignoreScrollTop = after;
    }
  };

  const handlePreviewScroll = () => {
    if (!scroller) {
      return;
    }

    const top = scroller.scrollTop;

    if (ignoreScrollTop !== null) {
      const expected = ignoreScrollTop;
      ignoreScrollTop = null;

      if (Math.abs(top - expected) < 1) {
        return;
      }
    }

    const map = getScrollMap();

    if (!map) {
      return;
    }

    anchorLine = offsetToLine(map, top);
    props.onScrollLine?.(anchorLine);
  };

  const scrollSync: MarkdownScrollSync = {
    scrollToLine: (line) => {
      anchorLine = line;
      applyAnchorLine();
    },
  };

  createEffect(
    () => props.scrollSyncRef,
    (scrollSyncRef) => {
      // Block body: an effect's return value is treated as its cleanup.
      scrollSyncRef?.(scrollSync);
    },
  );

  // Layout changed: offsets are stale, and the pinned line may have moved.
  const handleLayoutChange = () => {
    scrollMap = null;
    applyAnchorLine();
  };

  // Inject copy buttons into code block headers
  const injectCopyButtons = (immediateRenderMermaid: boolean) => {
    if (!contentRef) {
      return;
    }

    const headers = contentRef.querySelectorAll(".code-block-header");

    for (const header of headers) {
      // Skip if buttons already exist
      if (header.querySelector(".code-block-copy")) {
        continue;
      }

      // Create button container for proper layout
      const buttonContainer = document.createElement("div");
      buttonContainer.className = "code-block-buttons";

      // Add maximize button ONLY for Mermaid diagrams
      const wrapper = header.closest(".code-block-wrapper");

      const isMermaid =
        wrapper?.querySelector(".language-mermaid") ||
        wrapper
          ?.querySelector(".code-lang-data")
          ?.getAttribute("data-lang")
          ?.toLowerCase() === "mermaid";

      if (isMermaid) {
        // Set initial status on wrapper if not already set
        const initialStatus = immediateRenderMermaid
          ? "rendered"
          : "unrendered";

        if (wrapper instanceof HTMLElement && !wrapper.dataset.mermaidStatus) {
          wrapper.dataset.mermaidStatus = initialStatus;
        }

        const maxBtn = document.createElement("button");
        maxBtn.className = "code-block-maximize";
        maxBtn.setAttribute("aria-label", "Show preview");
        setIcon(maxBtn, Maximize, ICON_SIZE);
        buttonContainer.append(maxBtn);

        // Create play/code toggle button
        const playBtn = document.createElement("button");
        playBtn.className = "code-block-play";
        playBtn.setAttribute(
          "aria-label",
          initialStatus === "rendered" ? "Show code" : "Render diagram",
        );

        setIcon(playBtn, initialStatus === "rendered" ? Code : Play, ICON_SIZE);
        buttonContainer.append(playBtn);
      }

      // Create collapse/expand button
      const collapseBtn = document.createElement("button");
      collapseBtn.className = "code-block-collapse";
      collapseBtn.setAttribute("aria-label", "Collapse code");

      setIcon(collapseBtn, ChevronsDownUp, ICON_SIZE);
      buttonContainer.append(collapseBtn);

      // Create copy button
      const copyBtn = document.createElement("button");
      copyBtn.className = "code-block-copy";
      copyBtn.setAttribute("aria-label", "Copy code");
      setIcon(copyBtn, Copy, ICON_SIZE);
      buttonContainer.append(copyBtn);

      header.append(buttonContainer);
    }
  };

  // Everything that shows Markdown or a diagram goes through here. Nothing is
  // tracked: the URL effect does that once the nodes are in place.
  const setHtml = (element: Element, html: string) => {
    untrack(() => {
      const resolveUrl = props.resolveUrl;

      if (resolveUrl) {
        setResolvedHtml(element, html, resolveUrl);
        setUrlRevision((revision) => revision + 1);
      } else {
        element.innerHTML = html;
      }
    });
  };

  // With `resolveUrl`, the diagram on screen no longer has its own URLs, so the
  // preview draws it again from its source.
  const previewDiagram = (svg: Element) => {
    const source = svg.closest("pre")?.dataset.mermaidSource;

    if (props.resolveUrl && source) {
      void renderMermaid(source, props.mermaidConfig).then(setFullScreenSvg);
    } else {
      setFullScreenSvg(svg.outerHTML);
    }
  };

  // Single handler for all code block button clicks
  const handleCodeBlockClick = (e: MouseEvent) => {
    const target = e.target;

    // Must be within our contentRef
    if (!(target instanceof Element) || !contentRef?.contains(target)) {
      return;
    }

    // Handle collapse button
    const collapseBtn = target.closest(".code-block-collapse");

    if (collapseBtn) {
      e.stopPropagation();

      const wrapper = collapseBtn.closest(".code-block-wrapper");

      if (!wrapper) {
        return;
      }

      const isCollapsed = wrapper.classList.toggle("collapsed");

      if (isCollapsed) {
        setIcon(collapseBtn, ChevronsUpDown, ICON_SIZE);
        collapseBtn.setAttribute("aria-label", "Expand code");
      } else {
        setIcon(collapseBtn, ChevronsDownUp, ICON_SIZE);
        collapseBtn.setAttribute("aria-label", "Collapse code");
      }

      return;
    }

    // Handle play button (toggle between code and diagram)
    const playBtn = target.closest(".code-block-play");

    if (playBtn instanceof HTMLButtonElement) {
      e.stopPropagation();
      const wrapper = playBtn.closest(".code-block-wrapper");

      if (!(wrapper instanceof HTMLElement)) {
        return;
      }

      const mermaidPre = wrapper.querySelector("pre");

      const code =
        mermaidPre?.dataset.mermaidSource ||
        mermaidPre?.querySelector("code")?.textContent?.trim() ||
        "";

      if (code && mermaidPre) {
        const currentStatus = wrapper.dataset.mermaidStatus;

        if (currentStatus === "rendered") {
          // Toggle to show code without reparsing source text as HTML.
          const codeEl = document.createElement("code");
          codeEl.className = "language-mermaid";
          codeEl.textContent = code;
          mermaidPre.replaceChildren(codeEl);
          wrapper.dataset.mermaidStatus = "code";
          mermaidPre.dataset.mermaidStatus = "code";

          // Update icon to Play
          setIcon(playBtn, Play, ICON_SIZE);
          playBtn.setAttribute("aria-label", "Render diagram");
          playBtn.dataset.iconSet = "play";
        } else {
          // Render or toggle back to diagram
          playBtn.disabled = true;
          // Show loading state
          const originalContent = mermaidPre.innerHTML;
          mermaidPre.innerHTML =
            '<div class="mermaid-loading">⏳ Rendering diagram...</div>';

          renderMermaid(code, props.mermaidConfig)
            .then((svg) => {
              setHtml(mermaidPre, svg);
              wrapper.dataset.mermaidStatus = "rendered";
              mermaidPre.dataset.mermaidStatus = "rendered";
              mermaidPre.dataset.mermaidProcessed = "true";

              if (!mermaidPre.dataset.mermaidSource) {
                mermaidPre.dataset.mermaidSource = code;
              }

              // Update icon to Code
              setIcon(playBtn, Code, ICON_SIZE);
              playBtn.setAttribute("aria-label", "Show code");
              playBtn.dataset.iconSet = "code";
              playBtn.disabled = false;
            })
            .catch((error_: unknown) => {
              console.error("Manual Mermaid render error:", error_);
              mermaidPre.innerHTML = originalContent;
              playBtn.disabled = false;
            });
        }
      }

      return;
    }

    // Handle maximize button
    const maxBtn = target.closest(".code-block-maximize");

    if (maxBtn) {
      e.stopPropagation();
      const wrapper = maxBtn.closest(".code-block-wrapper");

      if (!wrapper) {
        return;
      }

      // 1. Try to find an existing SVG inside the Mermaid pre container
      // This avoids picking up the Maximize icon SVG
      const mermaidPre =
        wrapper.querySelector("pre[data-mermaid-source]") ||
        wrapper.querySelector("pre.language-mermaid");

      const svg = mermaidPre?.querySelector("svg");

      if (svg) {
        previewDiagram(svg);

        return;
      }

      // 2. If no SVG, it might be a Mermaid block that hasn't been rendered yet
      const code = mermaidPre?.getAttribute("data-mermaid-source");

      if (code) {
        // We have the source! Let's render it specifically for the preview
        const renderAndPreview = async () => {
          try {
            const svgMarkup = await renderMermaid(code, props.mermaidConfig);
            setFullScreenSvg(svgMarkup);
          } catch (error_) {
            console.error("Failed to render Mermaid for preview:", error_);
          }
        };

        void renderAndPreview();
      } else {
        // Final fallback: try to find the code tag
        const codeEl =
          wrapper.querySelector("code.language-mermaid") ||
          wrapper.querySelector("code");

        if (codeEl?.textContent) {
          void renderMermaid(
            codeEl.textContent.trim(),
            props.mermaidConfig,
          ).then(setFullScreenSvg);
        }
      }

      return;
    }

    // Handle clicking directly on the Mermaid diagram
    const mermaidSvg = target.closest('pre[data-mermaid-processed="true"] svg');

    if (mermaidSvg) {
      e.stopPropagation();
      previewDiagram(mermaidSvg);

      return;
    }

    // Handle copy button
    const copyBtn = target.closest(".code-block-copy");

    if (copyBtn) {
      e.stopPropagation();

      const wrapper = copyBtn.closest(".code-block-wrapper");

      if (!wrapper) {
        return;
      }

      const codeEl = wrapper.querySelector("code");
      const preEl = wrapper.querySelector("pre");

      // Get raw code from textContent (strips all HTML formatting)
      // If codeEl is missing (e.g. Mermaid replaced it with SVG), check preEl's dataset
      const rawCode = codeEl?.textContent || preEl?.dataset.mermaidSource || "";

      if (!rawCode) {
        return;
      }

      navigator.clipboard
        .writeText(rawCode)
        .then(() => {
          // Visual feedback - swap icon to checkmark
          setIcon(copyBtn, Check, ICON_SIZE);
          copyBtn.classList.add("copied");

          setTimeout(() => {
            setIcon(copyBtn, Copy, ICON_SIZE);
            copyBtn.classList.remove("copied");
          }, 2000);
        })
        .catch((error_: unknown) => {
          console.error("Failed to copy code:", error_);
        });
    }
  };

  // The browser opens the `<details>` around a fragment's target, but
  // `scrollIntoView` doesn't.
  const openEnclosingDetails = (element: Element) => {
    for (
      let ancestor = element.parentElement;
      ancestor && ancestor !== contentRef;
      ancestor = ancestor.parentElement
    ) {
      if (ancestor instanceof HTMLDetailsElement && !ancestor.open) {
        ancestor.open = true;
        // The coming scroll event would read the map measured while this was
        // closed, as it fires before the ResizeObserver drops that map.
        scrollMap = null;
      }
    }
  };

  // Heading IDs have a prefix that links to them lack, so the browser can't
  // follow such a link by itself.
  const scrollToLinkedHeading = (href: string, e: MouseEvent) => {
    // A handled click is the app's. A modified one is the browser's, which
    // opens or downloads the link.
    if (
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      !href.startsWith("#")
    ) {
      return;
    }

    const id = HEADING_ID_PREFIX + decodeFragment(href.slice(1));
    // Only in this preview: others on the page can have the same headings.
    const heading = contentRef?.querySelector<HTMLElement>(
      `#${CSS.escape(id)}`,
    );

    if (!heading) {
      return;
    }

    // Leaves the app's URL, which hash routers act on, as it is.
    e.preventDefault();
    openEnclosingDetails(heading);
    heading.scrollIntoView();
    // As after following a fragment, Tab continues from here. -1 adds no stop.
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };

  const handleLinkClick = (e: MouseEvent) => {
    const link = e.target instanceof Element ? e.target.closest("a") : null;

    // The component itself may sit inside a link of the app's.
    if (!(link instanceof HTMLAnchorElement) || !contentRef?.contains(link)) {
      return;
    }

    // Not `link.href`, which is resolved against the page's URL.
    const href = link.getAttribute("href");

    if (href !== null) {
      props.onLinkClick?.(href, e);
      scrollToLinkedHeading(href, e);
    }
  };

  // Mount-time setup; the returned cleanup runs when the component unmounts.
  onSettled(() => {
    let disposed = false;

    // Set up click handler for code block buttons
    document.addEventListener("click", handleCodeBlockClick);

    // Set up ResizeObserver for repositioning iframes and re-pinning scroll sync
    resizeObserver = new ResizeObserver(() => {
      repositionIframes();
      handleLayoutChange();
    });

    // Observe window scroll for repositioning
    window.addEventListener("scroll", repositionIframes, true);

    // Initialize wasm module
    const loadWasm = async () => {
      try {
        const initOutput = await init();
        console.debug(initOutput);
        console.debug("Loaded WASM successfully");
      } catch (error_) {
        console.error("Error initializing WASM:", error_);

        if (!disposed) {
          setError(`Failed to initialize WASM: ${String(error_)}`);
        }
      }

      if (disposed) {
        return;
      }

      setLoadingWasm(false);
      props.onLoaded?.();
    };

    void loadWasm();

    const unwatchSystemTheme = watchSystemTheme(() => {
      setSystemTheme(getSystemTheme());
    });

    return () => {
      disposed = true;
      unwatchSystemTheme();
      document.removeEventListener("click", handleCodeBlockClick);
      window.removeEventListener("scroll", repositionIframes, true);
      resizeObserver?.disconnect();
    };
  });

  // Track the preview's scroll container while scroll sync is in use.
  createEffect(
    () =>
      !loadingWasm() && !error() && scrollSyncEnabled()
        ? (props.scrollContainer ?? null)
        : undefined,
    (scrollContainer) => {
      // undefined: scroll sync is off or the preview is not mounted yet.
      if (scrollContainer === undefined || !containerRef) {
        return;
      }

      const target = scrollContainer ?? findScrollContainer(containerRef);
      const eventTarget = scrollEventTarget(target);

      scroller = target;
      scrollMap = null;
      eventTarget.addEventListener("scroll", handlePreviewScroll, {
        passive: true,
      });

      return () => {
        eventTarget.removeEventListener("scroll", handlePreviewScroll);
        scroller = null;
        scrollMap = null;
      };
    },
  );

  // Markdown -> HTML (with iframes swapped for placeholders). Pure, so the
  // content and DOM post-processing effects below share it.
  const rendered = createMemo(() => {
    if (loadingWasm() || error()) {
      return null;
    }

    const markdown = props.markdown;
    const theme = props.theme ?? "one-dark";
    const startTime = performance.now();
    console.log("[MarkdownRenderer] Rendering with theme:", theme);

    const html = props.immediateRenderMermaid
      ? render_md_with_diagrams(
          markdown,
          theme,
          ...getDiagramOptions(
            props.mermaidConfig ?? DEFAULT_MERMAID_CONFIG,
            systemTheme(),
          ),
        )
      : render_md(markdown, theme);

    const result = extractIframes(html);
    console.debug(`Time taken: ${performance.now() - startTime}`);

    return { ...result, lineCount: countLines(markdown) };
  });

  // Unlike effects, memos skip equal values: a render that gives the same HTML
  // must not replace the nodes on screen.
  const contentHtml = createMemo(() => rendered()?.html ?? "");
  // What the content shows, which `contentHtml` is ahead of until it is inserted.
  let shownHtml = "";

  createRenderEffect(contentHtml, (html) => {
    if (contentRef) {
      shownHtml = html;
      setHtml(contentRef, html);
    }
  });

  // Follows `resolveUrl` and the signals it reads, patching the nodes on screen.
  createEffect(
    () => {
      urlRevision();

      const resolveUrl = props.resolveUrl;
      // This runs before render effects, so after a new render the content still
      // has the old nodes, which are left alone.
      const content = contentHtml() === shownHtml ? contentRef : undefined;
      const preview = previewContentRef?.isConnected
        ? previewContentRef
        : undefined;

      return [content, preview].map(
        (root) => root && resolveUrls(root, resolveUrl),
      );
    },
    (updates) => {
      for (const update of updates) {
        update?.();
      }
    },
  );

  // Runs after the render effect above has inserted the new HTML.
  createEffect(
    () => ({
      doc: rendered(),
      immediateRenderMermaid: props.immediateRenderMermaid ?? false,
      mermaidConfig: props.mermaidConfig,
    }),
    ({ doc, immediateRenderMermaid, mermaidConfig }) => {
      if (!doc || !contentRef) {
        return;
      }

      lineCount = doc.lineCount;

      // Track which iframe IDs are still in use
      const usedIds = new Set<string>();

      if (iframeOverlayRef) {
        for (const [id, data] of doc.iframes) {
          usedIds.add(id);
          const cached = iframeCache.get(id);

          if (cached) {
            // Check if src changed
            if (cached.src !== data.src) {
              console.debug("[iframe-cache] Src changed for:", id);
              // Update iframe src without recreating
              cached.iframe.src = data.src;
              cached.src = data.src;
            } else {
              console.debug("[iframe-cache] Reusing existing iframe:", id);
            }
          } else {
            // Create new iframe and wrapper
            console.debug("[iframe-cache] Creating new iframe:", id);
            const wrapper = document.createElement("div");
            wrapper.className = "iframe-overlay-wrapper";
            wrapper.style.position = "absolute";
            wrapper.style.display = "none"; // Hidden until positioned
            wrapper.style.pointerEvents = "auto";

            const temp = document.createElement("div");
            temp.innerHTML = data.html;
            const iframe = temp.firstElementChild;

            if (iframe instanceof HTMLIFrameElement) {
              iframe.style.width = "100%";
              iframe.style.height = "100%";
              iframe.style.border = "none";
              wrapper.append(iframe);
              iframeOverlayRef.append(wrapper);
              iframeCache.set(id, {
                iframe,
                wrapper,
                src: data.src,
                width: data.width,
                height: data.height,
              });
            }
          }
        }
      }

      // Clean up iframes that are no longer in use
      for (const [id, cached] of iframeCache) {
        if (!usedIds.has(id)) {
          console.debug("[iframe-cache] Removing unused iframe:", id);
          cached.wrapper.remove();
          iframeCache.delete(id);
        }
      }

      // Update language labels from hidden spans
      const codeBlocks = contentRef.querySelectorAll(".code-block-wrapper");

      for (const wrapper of codeBlocks) {
        const langDataSpan = wrapper.querySelector(".code-lang-data");
        const langLabel = wrapper.querySelector(".code-block-language");

        if (langDataSpan && langLabel) {
          const lang = langDataSpan.getAttribute("data-lang");

          if (lang) {
            langLabel.textContent = lang;
          }
        }
      }

      // Inject copy buttons into code block headers
      injectCopyButtons(immediateRenderMermaid);

      // Process Mermaid diagrams
      const content = contentRef;
      // Set by this effect's cleanup once a newer render (or unmount) supersedes it.
      let stale = false;

      void processBlocks(
        content,
        immediateRenderMermaid,
        mermaidConfig,
        setHtml,
      ).then(() => {
        if (stale) {
          return;
        }

        // Sync wrapper status with pre status after block processing
        const pres = content.querySelectorAll("pre[data-mermaid-status]");

        for (const pre of pres) {
          const wrapper = pre.closest(".code-block-wrapper");

          if (pre instanceof HTMLElement && wrapper instanceof HTMLElement) {
            const status = pre.dataset.mermaidStatus;
            wrapper.dataset.mermaidStatus = status;

            // Update toggle button icon if it exists
            if (status === "rendered") {
              const toggleBtn = wrapper.querySelector(".code-block-play");

              if (
                toggleBtn instanceof HTMLButtonElement &&
                toggleBtn.dataset.iconSet !== "code"
              ) {
                setIcon(toggleBtn, Code, ICON_SIZE);
                toggleBtn.setAttribute("aria-label", "Show code");
                toggleBtn.dataset.iconSet = "code";
              }
            }
          }
        }
      });

      // Observe content for size changes
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver.observe(contentRef);
      }

      // Position iframes over their placeholders
      repositionIframes();

      // New DOM: re-measure and keep the synced source line in place
      handleLayoutChange();

      console.debug("[iframe-cache] Cache after update:", [
        ...iframeCache.keys(),
      ]);

      return () => {
        stale = true;
      };
    },
  );

  createRenderEffect(
    () => fullScreenSvg(),
    (svg) => {
      if (svg && previewContentRef) {
        setHtml(previewContentRef, svg);
      }
    },
  );

  // Modal, so the browser keeps focus inside, closes it on Escape and gives
  // focus back afterwards.
  createEffect(
    () => fullScreenSvg() !== null,
    (open) => {
      if (open) {
        previewRef?.showModal();
      }
    },
  );

  return (
    <div>
      {error() && <div style={{ color: "red" }}>{error()}</div>}
      <Show when={!loadingWasm() && !error()} fallback={props.fallback}>
        <div
          class={props.class}
          ref={containerRef}
          style={{ position: "relative" }}
        >
          {/* Overlay container for iframes - stays fixed in DOM, never moves */}
          <div
            ref={iframeOverlayRef}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              "pointer-events": "none",
              "z-index": 10,
              overflow: "visible",
            }}
          />
          {/* Main content with placeholders */}

          <div
            ref={(element) => {
              contentRef = element;
              // On the element, so that it runs before a router's listener on
              // `document`. `onClick` may be handled there too.
              element.addEventListener("click", handleLinkClick);
            }}
            class="mermaid-clickable"
            style={{ position: "relative" }}
          />
        </div>
      </Show>

      {/* Full Screen Preview Modal. In <body>, because an ancestor that gets
          hidden would hide the dialog but leave the page blocked by it. */}
      <Show when={fullScreenSvg()}>
        <Portal>
          <dialog
            ref={previewRef}
            aria-label="Diagram preview"
            style={PREVIEW_DIALOG_STYLE}
            onClose={() => setFullScreenSvg(null)}
          >
            {/* A click anywhere, ✕ included, closes the preview. Through the
                dialog, as unmounting it alone would not give focus back.
                Focused on open, or a link in the diagram would be. */}
            <div
              class="mermaid-preview-overlay"
              onClick={() => previewRef?.close()}
              role="presentation"
              tabindex={-1}
              autofocus
            >
              <div ref={previewContentRef} class="mermaid-preview-content" />
              <button
                class="mermaid-preview-close"
                type="button"
                aria-label="Close preview"
              >
                {createIcon(X, 24)}
              </button>
            </div>
          </dialog>
        </Portal>
      </Show>
    </div>
  );
};
