import type { Themes } from "solid-markdown-wasm";

export type { Themes };

/** All available code highlighting themes from the Rust markdown-renderer. */
export const CODE_THEMES: ReadonlyArray<Themes> = [
  "1337",
  "OneHalfDark",
  "OneHalfLight",
  "Tomorrow",
  "agola-dark",
  "ascetic-white",
  "axar",
  "ayu-dark",
  "ayu-light",
  "ayu-mirage",
  "base16-atelierdune-light",
  "base16-ocean-dark",
  "base16-ocean-light",
  "bbedit",
  "boron",
  "charcoal",
  "cheerfully-light",
  "classic-modified",
  "demain",
  "dimmed-fluid",
  "dracula",
  "gray-matter-dark",
  "green",
  "gruvbox-dark",
  "gruvbox-light",
  "idle",
  "inspired-github",
  "ir-white",
  "kronuz",
  "material-dark",
  "material-light",
  "monokai",
  "nord",
  "nyx-bold",
  "one-dark",
  "railsbase16-green-screen-dark",
  "solarized-dark",
  "solarized-light",
  "subway-madrid",
  "subway-moscow",
  "two-dark",
  "visual-studio-dark",
  "zenburn",
];

/** Narrow an untrusted `<select>` value to a known code theme. */
export function parseCodeTheme(value: string): Themes | undefined {
  return CODE_THEMES.find((theme) => theme === value);
}

/** Media query for detecting dark mode preference. */
export const DARK_MODE_MEDIA_QUERY = "(prefers-color-scheme: dark)";

/** Default code theme based on dark mode preference. */
export function getDefaultCodeTheme(isDark: boolean): Themes {
  return isDark ? "ayu-dark" : "ayu-light";
}

/** Whether the user prefers dark mode. */
export function getPrefersDark(): boolean {
  return window.matchMedia(DARK_MODE_MEDIA_QUERY).matches;
}
