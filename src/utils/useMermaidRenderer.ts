import type { MermaidConfig } from "mermaid";
import { onSettled } from "solid-js";

const CACHE_KEY = "mermaid-cache-v3";
const MAX_CACHE_SIZE = 50;

// Current version of our styling to invalidate cache when we change these variables
// or update Mermaid. Diagrams cached before v9 may contain scripts.
const STYLE_VERSION = "v10";

export type MermaidConfigFn = (theme: "dark" | "default") => MermaidConfig;

export const DEFAULT_MERMAID_CONFIG: MermaidConfigFn = (theme) => {
  const isDark = theme === "dark";
  const accent = isDark ? "#58a6ff" : "#0969da";
  const accentFg = isDark ? "#0d1117" : "#ffffff";
  const textColor = isDark ? "#c9d1d9" : "#24292f";
  const mutedColor = isDark ? "#8b949e" : "#57606a";
  const bkgColor = isDark ? "#0d1117" : "#ffffff";
  const surfaceColor = isDark ? "#161b22" : "#f6f8fa";
  const borderColor = isDark ? "#30363d" : "#d0d7de";

  return {
    startOnLoad: false,
    theme: "base" as const,
    // Diagrams are as untrusted as the Markdown they come from.
    securityLevel: "strict" as const,
    fontFamily: "arial",
    themeVariables: {
      // Core colors
      primaryColor: surfaceColor,
      primaryTextColor: textColor,
      primaryBorderColor: accent,
      lineColor: mutedColor,
      secondaryColor: surfaceColor,
      tertiaryColor: isDark ? "#222222" : "#eeeeee",

      // Backgrounds and Text
      mainBkg: bkgColor,
      nodeBkg: surfaceColor,
      textColor,
      nodeBorder: accent,
      clusterBkg: surfaceColor,
      clusterBorder: borderColor,
      defaultLinkColor: mutedColor,
      titleColor: textColor,
      edgeLabelBackground: bkgColor,

      fontFamily: "arial",
      fontSize: "14px",

      // Gantt specific variables
      taskBkgColor: accent,
      taskTextColor: accentFg,
      taskBorderColor: accent,
      activeTaskBkgColor: accent,
      activeTaskTextColor: accentFg,
      doneTaskBkgColor: isDark ? "#333333" : "#d1d5db",
      doneTaskTextColor: isDark ? "#888888" : "#4b5563",
      critBkgColor: "#f87171",
      critTextColor: "#ffffff",
      todayLineColor: "#f87171",
      gridColor: borderColor,
      sectionBkgColor: surfaceColor,
      sectionBkgColor2: bkgColor,
    },
    gantt: {
      useMaxWidth: true,
      htmlLabels: false,
    },
  };
};

// Detect if user prefers dark mode
const getSystemTheme = (): "dark" | "default" => {
  if (typeof window !== "undefined") {
    // Check for data-theme attribute first (set by our App)
    const attr = document
      .querySelector("[data-theme]")
      ?.getAttribute("data-theme");

    if (attr === "dark") {
      return "dark";
    }

    if (attr === "light") {
      return "default";
    }

    // Fallback to system preference
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "default";
  }

  return "default";
};

// Simple hash function to generate stable keys from Mermaid source
function simpleHash(str: string): string {
  let hash = 0;

  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }

  return Math.abs(hash).toString(36);
}

// Load cache from localStorage
function loadCache(): Map<string, string> {
  try {
    const cached = localStorage.getItem(CACHE_KEY);

    if (cached) {
      // SAFETY: CACHE_KEY is only written by saveCache() as JSON of
      // Map<string, string> entries; malformed data throws into the catch below.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const entries = JSON.parse(cached) as Array<[string, string]>;

      return new Map(entries);
    }
  } catch (error) {
    console.warn("Failed to load Mermaid cache:", error);
  }

  return new Map();
}

// Save cache to localStorage
function saveCache(cache: Map<string, string>): void {
  try {
    const entries = [...cache.entries()];
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch (error) {
    console.warn("Failed to save Mermaid cache:", error);
  }
}

// LRU eviction: convert Map to array, remove first entry, convert back
function evictOldest(cache: Map<string, string>): Map<string, string> {
  const entries = [...cache.entries()];
  entries.shift(); // Remove oldest entry

  return new Map(entries);
}

export function useMermaidRenderer(
  immediateRender = false,
  configFn: MermaidConfigFn = DEFAULT_MERMAID_CONFIG,
) {
  let mermaidCache = loadCache();

  // Save cache periodically
  onSettled(() => {
    const interval = setInterval(() => {
      saveCache(mermaidCache);
    }, 5000); // Save every 5 seconds if changed

    return () => clearInterval(interval);
  });

  const expandedHashes = new Set<string>();

  // Render a single Mermaid diagram
  const renderMermaid = async (
    code: string,
    currentConfigFn: MermaidConfigFn = configFn,
  ): Promise<string> => {
    const theme = getSystemTheme();

    // Include config source in hash to invalidate cache when styling changes
    const configHash = simpleHash(currentConfigFn.toString());
    const hash = simpleHash(`${code}_${theme}_${STYLE_VERSION}_${configHash}`);

    // Check cache first
    const cached = mermaidCache.get(hash);

    if (cached) {
      return cached;
    }

    try {
      // Large, so only pages that render a diagram load it
      const { default: mermaid } = await import("mermaid");

      // Always re-init to ensure theme is correct before rendering
      mermaid.initialize(currentConfigFn(theme));

      // Create a unique ID for this render
      const id = `mermaid-${hash}`;
      const { svg } = await mermaid.render(id, code);

      // Update cache
      mermaidCache.set(hash, svg);

      // LRU eviction if cache is too large
      if (mermaidCache.size > MAX_CACHE_SIZE) {
        mermaidCache = evictOldest(mermaidCache);
      }

      // Save to localStorage
      saveCache(mermaidCache);

      return svg;
    } catch (error) {
      console.error("Mermaid render error:", error);

      // The message can quote the diagram's source, so it has to be escaped.
      const message = document.createElement("div");

      message.textContent =
        error instanceof Error ? error.message : "Unknown error";

      const errorSvg = `
        <div class="mermaid-error" style="color: red; padding: 1rem; border: 1px solid red;">
          <strong>Mermaid Error:</strong><br/>
          ${message.innerHTML}
        </div>
      `;

      return errorSvg;
    }
  };

  // Process all Mermaid code blocks in the document
  const processBlocks = async (
    rootElement?: HTMLElement,
    currentImmediateRender = immediateRender,
    currentConfigFn = configFn,
  ) => {
    // Find all Mermaid code blocks within the root elements
    const root = rootElement || document;
    const blocks = root.querySelectorAll("pre code.language-mermaid");

    for (const block of blocks) {
      const code = block.textContent?.trim() || "";

      if (!code) {
        continue;
      }

      const container = block.parentElement;

      if (!container) {
        continue;
      }

      // Skip if already processed UNLESS the code/theme/config changed
      const theme = getSystemTheme();
      const configHash = simpleHash(currentConfigFn.toString());

      const hash = simpleHash(
        `${code}_${theme}_${STYLE_VERSION}_${configHash}`,
      );

      if (
        container.dataset.mermaidProcessed === "true" &&
        container.dataset.mermaidHash === hash
      ) {
        continue;
      }

      container.dataset.mermaidProcessed = "true";
      container.dataset.mermaidSource = code;
      container.dataset.mermaidHash = hash;

      // If immediate render mode or if this specific hash was previously expanded by the user
      const shouldRender = currentImmediateRender || expandedHashes.has(hash);

      if (!shouldRender) {
        container.dataset.mermaidStatus = "unrendered";
      } else {
        container.dataset.mermaidStatus = "rendered";
        // Render immediately
        container.innerHTML =
          '<div class="mermaid-loading">⏳ Rendering diagram...</div>';
        const svg = await renderMermaid(code, currentConfigFn);
        container.innerHTML = svg;
      }
    }
  };

  return { processBlocks, renderMermaid };
}
