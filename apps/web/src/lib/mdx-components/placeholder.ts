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

/** The CSS selector of a component block's placeholder, as `renderNoteIn` writes it. */
export const COMPONENT_PLACEHOLDER_SELECTOR = '.mdx-component[data-mdx-name]';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** A component file the placeholder may name: repository-relative, no empty, `.` or `..` segment, ending in `.tsx` or `.jsx`. */
export function componentFilePath(file: string): boolean {
  return /\.[jt]sx$/.test(file) && !/[\\\0]/.test(file) && file.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

/** What a placeholder asks for, read and checked; every attribute may have been written by hand, as DOMPurify keeps any `data-*`. */
export type ComponentPlaceholder = { name: string; file: string; exported: string; openTag: string; children: string | null; } | { name: string; error: PlaceholderError; };

/** Why a placeholder names nothing a frame may run: its import left the repository, or its attributes are missing or malformed. */
export type PlaceholderError = 'outside-repository' | 'unreadable';

/**
 * The block a placeholder element describes: its local name, file, export, decoded open tag, and its children HTML (null for a
 * self-closing tag). A missing or malformed attribute is an error to show in place, never a throw.
 */
export function readPlaceholder(element: Element): ComponentPlaceholder {
  const name = element.getAttribute('data-mdx-name') ?? '';
  if (element.getAttribute('data-mdx-error') === 'outside-repository') return { name, error: 'outside-repository' };
  const file = element.getAttribute('data-mdx-file') ?? '';
  const exported = element.getAttribute('data-mdx-export') ?? '';
  const openTag = componentOpenTag(element);
  if (!IDENTIFIER.test(name) || !IDENTIFIER.test(exported) || !componentFilePath(file) || openTag === null) return { name, error: 'unreadable' };
  const selfClosing = /\/\s*>$/.test(openTag);
  const children = selfClosing ? null : (element.querySelector(':scope > .mdx-component-children')?.innerHTML ?? '');
  return { name, file, exported, openTag, children };
}
