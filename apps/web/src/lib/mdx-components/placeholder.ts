/** The open tag a placeholder's `data-mdx-tag` carries, percent-encoded so no sanitizer reads its `-->` or `</style` as markup. */
export function encodeOpenTag(openTag: string): string {
  return encodeURIComponent(openTag);
}

/** The open tag of a placeholder element; null when it has none or the value does not decode. */
export function componentOpenTag(element: Element): string | null {
  const value = element.getAttribute('data-mdx-tag');
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
