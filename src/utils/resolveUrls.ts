// Rewrites the URLs of images and links in rendered HTML. It only works on parsed
// nodes: writing them back out as HTML source could undo the sanitizing (mutation
// XSS).

export type ResolveUrl = (
  url: string,
  kind: "image" | "link",
) => string | null | undefined;

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

// The URL each element was parsed with, which a rewritten one no longer tells.
const originalUrls = new WeakMap<Element, string>();

const urlAttribute = (element: Element) =>
  element.localName === "img" ? "src" : "href";

// SVG elements may use `xlink:href`, which `href` takes precedence over.
const readUrl = (element: Element) =>
  element.getAttribute(urlAttribute(element)) ??
  element.getAttributeNS(XLINK_NAMESPACE, "href");

const writeUrl = (element: Element, url: string | null) => {
  // Left in place, it would take over from a removed `href`.
  element.removeAttributeNS(XLINK_NAMESPACE, "href");

  if (url === null) {
    element.removeAttribute(urlAttribute(element));
  } else {
    element.setAttribute(urlAttribute(element), url);
  }
};

/**
 * Call `resolveUrl` for the images and links under `root`, and return a function
 * that writes the results. Without `resolveUrl`, the original URLs come back.
 */
export const resolveUrls = (
  root: ParentNode,
  resolveUrl: ResolveUrl | undefined,
) => {
  const results: Array<[Element, string | null]> = [];

  for (const element of root.querySelectorAll("img, image, a")) {
    const original = originalUrls.get(element) ?? readUrl(element);

    if (original === null) {
      continue;
    }

    originalUrls.set(element, original);

    const url = resolveUrl?.(
      original,
      element.localName === "a" ? "link" : "image",
    );

    results.push([element, url === undefined ? original : url]);
  }

  return () => {
    for (const [element, url] of results) {
      // Setting `img.src` to the URL it already has loads the image again.
      if (readUrl(element) !== url) {
        writeUrl(element, url);
      }
    }
  };
};

/** Like setting `innerHTML`, but resolves URLs before they can be requested. */
export const setResolvedHtml = (
  element: Element,
  html: string,
  resolveUrl: ResolveUrl,
) => {
  // Nothing loads inside a template.
  const template = document.createElement("template");
  template.innerHTML = html;
  resolveUrls(template.content, resolveUrl)();
  element.replaceChildren(template.content);
};
