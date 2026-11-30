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
 * The attributes of a JSX open tag's attribute source (what follows `<Name`), as a component chip shows them: `name="text"` for a
 * string, `name={raw}` for a short expression and `name={…}` for a longer one, a bare `name` for `true`, and `{…}` for a spread. The
 * chip never evaluates them; an attribute the reader cannot follow ends the list.
 */
export function jsxAttributeSummary(attributes: string): string[] {
  const parts: string[] = [];
  let at = 0;
  while (at < attributes.length) {
    while (/\s/.test(attributes[at] ?? '')) at++;
    const char = attributes[at];
    if (char === undefined || char === '/' || char === '>') break;
    if (char === '{') {
      const end = closingBrace(attributes, at);
      if (end === -1) break;
      parts.push('{…}');
      at = end;
      continue;
    }
    const name = /^[A-Za-z_$][\w$.:-]*/.exec(attributes.slice(at))?.[0];
    if (!name) break;
    at += name.length;
    let next = at;
    while (/\s/.test(attributes[next] ?? '')) next++;
    if (attributes[next] !== '=') {
      parts.push(name);
      continue;
    }
    at = next + 1;
    while (/\s/.test(attributes[at] ?? '')) at++;
    const quote = attributes[at];
    if (quote === '"' || quote === "'") {
      // A JSX attribute string has no escapes: it ends at the next quote of its kind.
      const end = attributes.indexOf(quote, at + 1);
      if (end === -1) break;
      parts.push(`${name}="${attributes.slice(at + 1, end)}"`);
      at = end + 1;
    } else if (quote === '{') {
      const end = closingBrace(attributes, at);
      if (end === -1) break;
      const raw = attributes.slice(at + 1, end - 1).replace(/\s+/g, ' ').trim();
      parts.push(`${name}={${raw.length <= SHORT_EXPRESSION ? raw : '…'}}`);
      at = end;
    } else break;
  }
  return parts;
}
