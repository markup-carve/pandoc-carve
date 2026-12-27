/** Citations between Pandoc's records and Carve's `:cite[a; b]{prefix locator suffix mode}`. */
import type { Inline } from '@markup-carve/carve';
import * as P from './pandoc.js';

type Cite = Extract<Inline, { type: 'inline_extension' }>;
type Group = Extract<Inline, { type: 'citation_group' }>;

const LABELS: Record<string, string> = { page: 'p.', pages: 'pp.', chapter: 'chap.' };
/** An attribute holds plain text, so formatted text has no value. */
const plain = (xs: Inline[] = []): string | undefined =>
  xs.every(x => x.type === 'text' || x.type === 'soft_break') ? xs.map(x => x.type === 'text' ? x.value : ' ').join('') : undefined;

/**
 * The extension has one prefix, locator, suffix and mode for all its keys, so a
 * group that sets one of them on a key in the middle has no spelling.
 */
export function citeFromGroup(group: Group): Cite | undefined {
  const items = group.children;
  const [first, last] = [items[0], items[items.length - 1]];
  if (!first || !last) return undefined;
  const { mode } = first;
  const integral = mode === 'author-in-text';
  if (items.some(x => x.mode !== mode || !x.key || x.key.includes(';') || x.key !== x.key.trim())) return undefined;
  if (items.slice(1).some(x => x.prefix?.length) || items.slice(0, -1).some(x => x.locator || x.suffix?.length)) return undefined;
  if (integral && (items.length > 1 || first.prefix?.length)) return undefined;
  const prefix = plain(first.prefix);
  const locator = plain(last.locator?.children);
  const suffix = plain(last.suffix);
  if (prefix === undefined || locator === undefined || suffix === undefined) return undefined;
  const label = last.locator?.label;
  const tail = `${last.locator ? `, ${label ? `${LABELS[label] ?? label} ` : ''}${locator}` : ''}${suffix}`;
  // Pandoc reads `[@a, p. 4]` with the comma, `[@a and more]` with the space and `@a [p. 4]` with neither.
  const parts = integral ? /^()([^\s,].*)$/su.exec(tail) : /^(,?)\s+(\S.*)$/su.exec(tail);
  if (tail && !parts) return undefined;
  const keyValues: [string, string][] = [];
  if (prefix) keyValues.push(['prefix', prefix]);
  if (parts) keyValues.push([integral || parts[1] ? 'locator' : 'suffix', parts[2]!]);
  if (mode) keyValues.push(['mode', mode]);
  return { type: 'inline_extension', name: 'cite', children: [{ type: 'text', value: items.map(x => x.key).join('; ') }], ...(keyValues.length ? { attrs: { keyValues } } : {}) };
}

const textOf = (xs: Inline[] = []): string => xs.map(x => {
  if (x.type === 'soft_break' || x.type === 'hard_break') return ' ';
  if (x.type === 'smart_punctuation') return x.glyph ?? '';
  if ('value' in x && typeof x.value === 'string') return x.value;
  return 'children' in x && Array.isArray(x.children) ? textOf(x.children as Inline[]) : '';
}).join('');

/** The citation as Pandoc Markdown shows it, for source without the extension. */
export function citeText(group: Group): string {
  const parts = group.children.map(x => {
    const label = x.locator?.label;
    const tail = `${x.locator ? `, ${label ? `${LABELS[label] ?? label} ` : ''}${textOf(x.locator.children)}` : ''}${textOf(x.suffix)}`;
    const prefix = textOf(x.prefix);
    return { prefix: prefix && `${prefix.trimEnd()} `, key: `${x.mode === 'suppress-author' ? '-' : ''}@${x.key}`, tail };
  });
  const [only] = parts;
  if (only && parts.length === 1 && group.children[0]!.mode === 'author-in-text') {
    const tail = only.tail.replace(/^,?\s*/u, '');
    return `${only.prefix}${only.key}${tail && ` [${tail}]`}`;
  }
  return `[${parts.map(x => `${x.prefix}${x.key}${x.tail && !/^[\s,.;:)]/u.test(x.tail) ? ' ' : ''}${x.tail}`).join('; ')}]`;
}

/** Pandoc's records for a `:cite[...]`, and the text Pandoc shows without citeproc. */
export function citeRecords(node: Cite, words: (value: string) => P.Inline[]): { records: P.Citation[]; source: string; text: string } | undefined {
  // The carrier is this text, so a child with a field of its own keeps the fallback. No text node holds a line break.
  const bare = node.children.every(x => (x.type === 'text' || x.type === 'soft_break') && Object.keys(x).every(key => ['type', 'value', 'pos', 'segments'].includes(key)));
  const text = bare ? node.children.map(x => x.type === 'text' ? x.value : '\n').join('') : undefined;
  const keys = text?.replaceAll('\n', ' ').split(';').map(key => key.trim()).filter(Boolean) ?? [];
  if (text === undefined || !keys.length) return undefined;
  const { prefix, locator, suffix, mode } = Object.fromEntries(node.attrs?.keyValues ?? []);
  const integral = mode === 'author-in-text' && keys.length === 1;
  const suppressed = mode === 'suppress-author';
  const tail = `${locator ? `${integral ? '' : ', '}${locator}` : ''}${suffix ? ` ${suffix}` : ''}`;
  const records = keys.map((key, at) => P.citation(
    key, integral ? 'AuthorInText' : suppressed ? 'SuppressAuthor' : 'NormalCitation',
    at === 0 && prefix ? words(prefix) : [], at === keys.length - 1 ? words(tail) : [],
  ));
  const cited = keys.map(key => `${suppressed ? '-' : ''}@${key}`).join('; ');
  const source = integral ? `${prefix ? `${prefix} ` : ''}@${keys[0]}${tail ? ` [${tail.trim()}]` : ''}` : `[${prefix ? `${prefix} ` : ''}${cited}${tail}]`;
  return { records, source, text };
}
