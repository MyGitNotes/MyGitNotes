/**
 * The slug a folder name is published under by the blog's `slugifyStr` (knowledge-base blog/src/utils/slugify.ts), which a site URL's
 * folder segments are: a name with a non-ASCII character goes through lodash's kebabCase (lodash.kebabcase 4.1.1), any other
 * through slugify 1.6.9 in lowercase. Both rules are copied here, not depended on (lodash and slugify are MIT licensed).
 */

/** lodash's deburr table (Latin-1 Supplement and Latin Extended-A), each entry a letter followed by what it becomes. */
const DEBURRED = new Map("ÀA ÁA ÂA ÃA ÄA ÅA àa áa âa ãa äa åa ÇC çc ÐD ðd ÈE ÉE ÊE ËE èe ée êe ëe ÌI ÍI ÎI ÏI ìi íi îi ïi ÑN ñn ÒO ÓO ÔO ÕO ÖO ØO òo óo ôo õo öo øo ÙU ÚU ÛU ÜU ùu úu ûu üu ÝY ýy ÿy ÆAe æae ÞTh þth ßss ĀA ĂA ĄA āa ăa ąa ĆC ĈC ĊC ČC ćc ĉc ċc čc ĎD ĐD ďd đd ĒE ĔE ĖE ĘE ĚE ēe ĕe ėe ęe ěe ĜG ĞG ĠG ĢG ĝg ğg ġg ģg ĤH ĦH ĥh ħh ĨI ĪI ĬI ĮI İI ĩi īi ĭi įi ıi ĴJ ĵj ĶK ķk ĸk ĹL ĻL ĽL ĿL ŁL ĺl ļl ľl ŀl łl ŃN ŅN ŇN ŊN ńn ņn ňn ŋn ŌO ŎO ŐO ōo ŏo őo ŔR ŖR ŘR ŕr ŗr řr ŚS ŜS ŞS ŠS śs ŝs şs šs ŢT ŤT ŦT ţt ťt ŧt ŨU ŪU ŬU ŮU ŰU ŲU ũu ūu ŭu ůu űu ųu ŴW ŵw ŶY ŷy ŸY ŹZ ŻZ ŽZ źz żz žz ĲIJ ĳij ŒOe œoe ŉ'n ſss".split(' ').map(entry => [entry[0], entry.slice(1)]));

const BREAK_RANGE = '\\xac\\xb1\\xd7\\xf7\\x00-\\x2f\\x3a-\\x40\\x5b-\\x60\\x7b-\\xbf\\u2000-\\u206f \\t\\x0b\\f\\xa0\\ufeff\\n\\r\\u2028\\u2029\\u1680\\u180e\\u2000-\\u200a\\u202f\\u205f\\u3000';
const LOWER_RANGE = 'a-z\\xdf-\\xf6\\xf8-\\xff';
const UPPER_RANGE = 'A-Z\\xc0-\\xd6\\xd8-\\xde';
const APOS = "['’]";
const BREAK = `[${BREAK_RANGE}]`;
const LOWER = `[${LOWER_RANGE}]`;
const UPPER = `[${UPPER_RANGE}]`;
const MISC = `[^\\ud800-\\udfff${BREAK_RANGE}\\d+\\u2700-\\u27bf${LOWER_RANGE}${UPPER_RANGE}]`;
const LOWER_MISC = `(?:${LOWER}|${MISC})`;
const UPPER_MISC = `(?:${UPPER}|${MISC})`;
const LOWER_CONTRACTION = `(?:${APOS}(?:d|ll|m|re|s|t|ve))?`;
const UPPER_CONTRACTION = `(?:${APOS}(?:D|LL|M|RE|S|T|VE))?`;
const MODIFIER = '(?:[\\u0300-\\u036f\\ufe20-\\ufe23\\u20d0-\\u20f0]|\\ud83c[\\udffb-\\udfff])?';
const JOIN = `(?:\\u200d(?:[^\\ud800-\\udfff]|(?:\\ud83c[\\udde6-\\uddff]){2}|[\\ud800-\\udbff][\\udc00-\\udfff])[\\ufe0e\\ufe0f]?${MODIFIER})*`;
const EMOJI = `(?:[\\u2700-\\u27bf]|(?:\\ud83c[\\udde6-\\uddff]){2}|[\\ud800-\\udbff][\\udc00-\\udfff])[\\ufe0e\\ufe0f]?${MODIFIER}${JOIN}`;
const UNICODE_WORD = new RegExp([`${UPPER}?${LOWER}+${LOWER_CONTRACTION}(?=${BREAK}|${UPPER}|$)`, `${UPPER_MISC}+${UPPER_CONTRACTION}(?=${BREAK}|${UPPER}${LOWER_MISC}|$)`, `${UPPER}?${LOWER_MISC}+${LOWER_CONTRACTION}`, `${UPPER}+${UPPER_CONTRACTION}`, '\\d+', EMOJI].join('|'), 'g');
const HAS_UNICODE_WORD = /[a-z][A-Z]|[A-Z]{2,}[a-z]|[0-9][a-zA-Z]|[a-zA-Z][0-9]|[^a-zA-Z0-9 ]/;
// eslint-disable-next-line no-control-regex -- lodash's ASCII word pattern starts at U+0000.
const ASCII_WORD = /[^\x00-\x2f\x3a-\x40\x5b-\x60\x7b-\x7f]+/g;

/** lodash's kebabCase: the words of the deburred name without apostrophes, lowercase, joined by `-`. */
function kebabCase(name: string): string {
  const deburred = name.replace(/[\xc0-\xd6\xd8-\xf6\xf8-\xffĀ-ſ]/g, letter => DEBURRED.get(letter) ?? '').replace(/[̀-ͯ︠-︣⃐-⃰]/g, '').replace(new RegExp(APOS, 'g'), '');
  const words = deburred.match(HAS_UNICODE_WORD.test(deburred) ? UNICODE_WORD : ASCII_WORD) ?? [];
  return words.map(word => word.toLowerCase()).join('-');
}

/** slugify's own replacements of ASCII characters. */
const SLUGIFY_ASCII: Record<string, string> = { $: 'dollar', '%': 'percent', '&': 'and', '<': 'less', '>': 'greater', '|': 'or' };

/** slugify with `lower`, for an ASCII name: its replacements, the characters it allows, trimmed, each run of spaces and `-` a `-`. */
function slugify(name: string): string {
  const kept = [...name].map(character => {
    const next = SLUGIFY_ASCII[character] ?? character;
    return (next === '-' ? ' ' : next).replace(/[^\w\s$*_+~.()'"!\-:@]+/g, '');
  }).join('');
  return kept.trim().replace(/\s+/g, '-').toLowerCase();
}

/** The slug the blog publishes a folder name under (its `slugifyStr`). */
export function folderSlug(name: string): string {
  // eslint-disable-next-line no-control-regex -- The blog tests for any character outside ASCII.
  return /[^\x00-\x7F]/.test(name) ? kebabCase(name) : slugify(name);
}
