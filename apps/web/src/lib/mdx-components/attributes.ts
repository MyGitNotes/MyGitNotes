/** How far an attribute expression may run before the chip shows it as `{…}`. */
const SHORT_EXPRESSION = 24;

/** The offset just past the `}` closing the brace at `start`, with JavaScript strings, template literals and comments skipped; -1 if none. */
function closingBrace(source: string, start: number): number {
  let depth = 0;
  for (let at = start; at < source.length; at++) {
    const char = source[at];
    if (char === '"' || char === "'" || char === '`') {
      for (at++; at < source.length && source[at] !== char; at++) if (source[at] === '\\') at++;
    } else if (char === '/' && (source[at + 1] === '*' || source[at + 1] === '/')) {
      const end = source[at + 1] === '*' ? source.indexOf('*/', at + 2) : source.indexOf('\n', at + 2);
      if (end === -1) return -1;
      at = source[at + 1] === '*' ? end + 1 : end;
    } else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return at + 1;
  }
  return -1;
}

/**
 * One attribute of a JSX open tag, by its offsets in the attribute source: a `{...spread}` (no name), or a name with its value, which
 * is a string's text, an expression's source between its braces, or none for a bare name.
 */
export type JsxAttribute = { kind: 'spread'; from: number; to: number; } | { kind: 'attribute'; from: number; to: number; name: string; value: { string: string; } | { expression: string; } | null; };

/** The attributes of a JSX open tag's attribute source (what follows `<Name`), in order; an attribute the scanner cannot follow ends the list. */
export function jsxAttributes(attributes: string): JsxAttribute[] {
  const list: JsxAttribute[] = [];
  let at = 0;
  while (at < attributes.length) {
    while (/\s/.test(attributes[at] ?? '')) at++;
    const from = at;
    const char = attributes[at];
    if (char === undefined || char === '/' || char === '>') break;
    if (char === '{') {
      const end = closingBrace(attributes, at);
      if (end === -1) break;
      list.push({ kind: 'spread', from, to: end });
      at = end;
      continue;
    }
    const name = /^[A-Za-z_$][\w$.:-]*/.exec(attributes.slice(at))?.[0];
    if (!name) break;
    at += name.length;
    let next = at;
    while (/\s/.test(attributes[next] ?? '')) next++;
    if (attributes[next] !== '=') {
      list.push({ kind: 'attribute', from, to: at, name, value: null });
      continue;
    }
    at = next + 1;
    while (/\s/.test(attributes[at] ?? '')) at++;
    const quote = attributes[at];
    if (quote === '"' || quote === "'") {
      // A JSX attribute string has no escapes: it ends at the next quote of its kind.
      const end = attributes.indexOf(quote, at + 1);
      if (end === -1) break;
      list.push({ kind: 'attribute', from, to: end + 1, name, value: { string: attributes.slice(at + 1, end) } });
      at = end + 1;
    } else if (quote === '{') {
      const end = closingBrace(attributes, at);
      if (end === -1) break;
      list.push({ kind: 'attribute', from, to: end, name, value: { expression: attributes.slice(at + 1, end - 1) } });
      at = end;
    } else break;
  }
  return list;
}

/**
 * The attributes of a JSX open tag's attribute source (what follows `<Name`), as a component chip shows them: `name="text"` for a
 * string, `name={raw}` for a short expression and `name={…}` for a longer one, a bare `name` for `true`, and `{…}` for a spread. The
 * chip never evaluates them; an attribute the reader cannot follow ends the list.
 */
export function jsxAttributeSummary(attributes: string): string[] {
  return jsxAttributes(attributes).map(attribute => {
    if (attribute.kind === 'spread') return '{…}';
    const { name, value } = attribute;
    if (value === null) return name;
    if ('string' in value) return `${name}="${value.string}"`;
    const raw = value.expression.replace(/\s+/g, ' ').trim();
    return `${name}={${raw.length <= SHORT_EXPRESSION ? raw : '…'}}`;
  });
}
