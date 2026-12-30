/** Pane sizes, kept in localStorage apart from the workspace. */
export interface Layout {
  /** Px. */
  sidebarWidth: number;
  /** The editor's share, in percent, of the space it splits with the preview. */
  editorShare: number;
}

// The minimum shows the sample files' names in full; the tree cuts them to
// "ga…md" below about 170. The maximum leaves room for both panes at the
// narrowest width that shows them side by side (see COMPACT in App).
export const SIDEBAR = { min: 200, max: 400, step: 16, defaultValue: 240 };

export const EDITOR_SHARE = { min: 25, max: 75, step: 2, defaultValue: 50 };

const STORAGE_KEY = "solid-markdown-wasm:layout";

/** `size` if it is within `range`, else (NaN included) the range's default. */
const sizeWithin = (size: number, range: typeof SIDEBAR) =>
  size >= range.min && size <= range.max ? size : range.defaultValue;

export const loadLayout = (): Layout => {
  let saved: Partial<Layout> | null = null;

  try {
    // SAFETY: nothing is trusted from this assertion; each size is coerced
    // with Number() and range-checked below.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    ) as Partial<Layout> | null;
  } catch {
    // Storage blocked or unreadable: use the defaults.
  }

  return {
    sidebarWidth: sizeWithin(Number(saved?.sidebarWidth), SIDEBAR),
    editorShare: sizeWithin(Number(saved?.editorShare), EDITOR_SHARE),
  };
};

export const saveLayout = (layout: Layout) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage full or blocked: the sizes last until the page closes.
  }
};
