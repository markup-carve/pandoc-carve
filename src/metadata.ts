/**
 * Carve frontmatter and Pandoc metadata. This reads the YAML subset frontmatter uses: nested maps, lists, scalars and
 * block scalars. A line outside the subset is reported and skipped.
 */
import { MetaBlocks, MetaBool, MetaInlines, MetaList, MetaMap, MetaString, Space, Str, type Block, type Inline, type MetaValue } from './pandoc.js';

type Meta = Record<string, MetaValue>;
type Warn = (message: string) => void;
interface Line { indent: number; text: string }
interface BlockScalar { text: string; strip: boolean }
interface Reader { lines: Line[]; at: number; warn: Warn; parse: (source: string) => Block[]; blockScalars: BlockScalar[] }

// An unquoted key does not open with a quote, so `- "scope: local"` is one scalar.
const KEY_LINE = /^("[^"]*"|'[^']*'|[^:"'][^:]*|[^:"']):(?:\s+(.*))?$/u;
const BLOCK_SCALAR = /^((\s*(?:- +)*)(?:"[^"]*"|'[^']*'|[^\s:"'#][^:]*):[ \t]+)([|>])([+-]?)[ \t]*$/u;
const QUOTED = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/u;
const indentOf = (line: string): number => line.length - line.trimStart().length;
const textInlines = (value: string): Inline[] => value.split(/(\s+)/u).filter(Boolean).map(x => /^\s/u.test(x) ? Space : Str(x));

/** Takes block scalars out before blank lines are dropped: a blank line in one ends a paragraph. */
function liftBlockScalars(source: string, scalars: BlockScalar[]): string[] {
  const lines = source.split(/\r\n?|\n/u);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = BLOCK_SCALAR.exec(lines[i]!);
    // The key of a list item stands behind the dash.
    const keyIndent = open?.[2]!.length ?? 0;
    let end = i + 1;
    while (open && end < lines.length && (!lines[end]!.trim() || indentOf(lines[end]!) > keyIndent)) end++;
    const body = lines.slice(i + 1, end);
    if (!open || !body.some(line => line.trim())) { out.push(lines[i]!); continue; }
    const strip = Math.min(...body.filter(line => line.trim()).map(indentOf));
    const text = body.map(line => line.slice(strip)).join('\n').trimEnd();
    // A folded scalar joins its lines, except around a blank or a more indented one.
    scalars.push({ text: open[3] === '>' ? text.replace(/(?<=^\S.*)\n(?=\S)/gmu, ' ') : text, strip: open[4] === '-' });
    // Frontmatter cannot hold a NUL, so the author cannot write this scalar.
    out.push(`${open[1]}\u0000${scalars.length - 1}`);
    i = end - 1;
  }
  return out;
}

export function frontmatterToMeta(source: string, parse: Reader['parse'], warn: Warn): Meta {
  const blockScalars: BlockScalar[] = [];
  const lines = liftBlockScalars(source, blockScalars).filter(line => line.trim() && !line.trim().startsWith('#')).map(line => ({ indent: indentOf(line), text: line.trim() }));
  const r: Reader = { lines, at: 0, warn, parse, blockScalars };
  const meta: Meta = Object.create(null) as Meta;
  while (r.at < lines.length) {
    const before = r.at;
    Object.assign(meta, readMapping(r, lines[0]!.indent));
    if (r.at === before) { warn(`frontmatter: line not understood, skipped: ${lines[r.at]!.text}`); r.at++; }
  }
  return { ...meta };
}

const isItem = (line: Line): boolean => line.text === '-' || line.text.startsWith('- ');
function readMapping(r: Reader, indent: number): Meta {
  const out: [string, MetaValue][] = [];
  for (let line = r.lines[r.at]; line && line.indent === indent && !isItem(line); line = r.lines[r.at]) {
    const match = KEY_LINE.exec(line.text);
    if (!match) break;
    const key = unquote(match[1]!);
    const inline = uncommented(match[2] ?? '');
    r.at++;
    out.push([key, inline ? scalar(r, inline) : readChild(r, indent, key)]);
  }
  return Object.fromEntries(out);
}
function readSequence(r: Reader, indent: number): MetaValue[] {
  const out: MetaValue[] = [];
  for (let line = r.lines[r.at]; line && line.indent === indent && isItem(line); line = r.lines[r.at]) {
    const rest = line.text.slice(1).trim();
    if (rest && KEY_LINE.test(rest)) {
      // The later keys of the item align under the first one, not under the dash.
      const keyIndent = indent + line.text.length - rest.length;
      r.lines[r.at] = { indent: keyIndent, text: rest };
      out.push(MetaMap(readMapping(r, keyIndent)));
      continue;
    }
    r.at++;
    out.push(rest ? scalar(r, uncommented(rest)) : readChild(r, indent, ''));
  }
  return out;
}
function readChild(r: Reader, indent: number, key: string): MetaValue {
  const next = r.lines[r.at];
  // A list may stand at the indentation of its key.
  if (next && isItem(next) && next.indent >= indent && (key || next.indent > indent)) return MetaList(readSequence(r, next.indent));
  if (!next || next.indent <= indent) return MetaInlines([]);
  const map = readMapping(r, next.indent);
  if (Object.keys(map).length) return MetaMap(map);
  r.warn(`frontmatter: value under "${key}" not understood, skipped: ${next.text}`);
  r.at++;
  return MetaInlines([]);
}

/** Cuts a comment off. A quoted scalar opens at the start of the value or, in a flow collection, of an item. */
function uncommented(value: string): string {
  if (!value.includes('#')) return value.trim();
  const flow = /^[[{]/u.test(value);
  let opens = true;
  let afterQuote = false;
  for (let i = 0; i < value.length;) {
    const quoted = opens ? QUOTED.exec(value.slice(i))?.[0] : undefined;
    if (quoted) { i += quoted.length; opens = false; afterQuote = true; continue; }
    const char = value[i]!;
    if (char === '#' && (i === 0 || afterQuote || /\s/u.test(value[i - 1]!))) return value.slice(0, i).trim();
    if (!/\s/u.test(char)) opens = flow && '[{,:'.includes(char);
    afterQuote = false;
    i++;
  }
  return value.trim();
}
/** The items of a flow list, where a comma in quotes or brackets separates nothing. */
function flowItems(list: string): string[] {
  const items = [''];
  let depth = 0;
  // An apostrophe inside an unquoted item is text.
  let opens = true;
  for (let i = 0; i < list.length;) {
    const part = (opens ? QUOTED.exec(list.slice(i))?.[0] : undefined) ?? list[i]!;
    if (part.trim()) opens = '[{,:'.includes(part);
    if (part === '[' || part === '{') depth++;
    if (part === ']' || part === '}') depth--;
    if (part === ',' && depth === 0) items.push(''); else items[items.length - 1] += part;
    i += part.length;
  }
  return items.map(x => x.trim()).filter(Boolean);
}
function unquote(value: string): string {
  if (/^'.*'$/su.test(value) && value.length > 1) return value.slice(1, -1).replaceAll("''", "'");
  if (!/^".*"$/su.test(value) || value.length < 2) return value;
  try { return String(JSON.parse(value)); } catch { return value.slice(1, -1); }
}
/** YAML 1.2 booleans, as in Pandoc: `yes` and `on` are text. */
function scalar(r: Reader, raw: string): MetaValue {
  if (raw.startsWith('\u0000')) return blockScalar(r, r.blockScalars[Number(raw.slice(1))]!);
  if (/^\{\s*\}$/u.test(raw)) return MetaMap({});
  if (raw.startsWith('[') && raw.endsWith(']')) return MetaList(flowItems(raw.slice(1, -1)).map(x => scalar(r, x)));
  if (/^(?:true|True|TRUE)$/u.test(raw)) return MetaBool(true);
  if (/^(?:false|False|FALSE)$/u.test(raw)) return MetaBool(false);
  if (/^(?:~|null|Null|NULL)$/u.test(raw)) return MetaString('');
  return MetaInlines(textInlines(unquote(raw)));
}
/** Pandoc reads a scalar that ends with a line break as blocks. */
function blockScalar(r: Reader, { text, strip }: BlockScalar): MetaValue {
  const blocks = r.parse(`${text}\n`);
  return strip && blocks.length === 1 && blocks[0]!.t === 'Para' ? MetaInlines(blocks[0]!.c as Inline[]) : MetaBlocks(blocks);
}

export function metaToFrontmatter(meta: Meta, write: (blocks: Block[]) => string, warn: Warn): string {
  const lines = mappingLines(meta, '', write, warn);
  return lines.length ? `${lines.join('\n')}\n` : '';
}
// The numbers of YAML 1.2, and the other bases and digit separators of YAML 1.1.
const NUMBER = /^[-+]?(?:\d[\d_]*(?:\.[\d_]*)?(?:e[-+]?\d+)?|0x[\da-f_]+|0o[0-7_]+|0b[01_]+)$/iu;
/** Pandoc holds a YAML number as inlines too, so a number that YAML writes the same way may stand there without quotes. */
const isNumber = (value: string, typed: boolean): boolean => NUMBER.test(value) && (typed || String(Number(value)) !== value);
const isPlain = (value: string, typed: boolean): boolean => /^[\p{L}\p{N}][\p{L}\p{N} ._/()&+-]*$/u.test(value) && !/^(?:true|false|null)$/iu.test(value) && !isNumber(value, typed) && !value.endsWith(' ');
const yamlScalar = (value: string, typed = false): string => isPlain(value, typed) ? value : JSON.stringify(value);
const yamlKey = (key: string): string => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/u.test(key) && !isNumber(key, false) ? key : JSON.stringify(key);
export const plainText = (xs: Inline[]): string => xs.map(x => {
  if (x.t === 'Str') return String(x.c);
  if (x.t === 'Space' || x.t === 'SoftBreak' || x.t === 'LineBreak') return ' ';
  if (x.t === 'Code' || x.t === 'Math') return String((x.c as unknown[])[1]);
  if (x.t === 'Quoted') { const [kind, content] = x.c as [Inline, Inline[]]; return kind.t === 'SingleQuote' ? `‘${plainText(content)}’` : `“${plainText(content)}”`; }
  if (x.t === 'Note' || x.t === 'RawInline' || !Array.isArray(x.c)) return '';
  return plainText((['Span', 'Link', 'Image', 'Cite'].includes(x.t) ? x.c[1] : x.c) as Inline[]);
}).join('');

/** The one-line form of a value, if it has one. */
function inlineValue(value: MetaValue): string | undefined {
  if (value.t === 'MetaString') return yamlScalar(String(value.c), true);
  if (value.t === 'MetaBool') return String(value.c);
  if (value.t === 'MetaInlines') return (value.c as Inline[]).length ? yamlScalar(plainText(value.c as Inline[])) : '';
  if (value.t === 'MetaMap') return Object.keys(value.c as Meta).length ? undefined : '{}';
  if (value.t !== 'MetaList') return undefined;
  const items = (value.c as MetaValue[]).map(inlineValue);
  return items.includes(undefined) ? undefined : `[${items.join(', ')}]`;
}
function mappingLines(meta: Meta, pad: string, write: (blocks: Block[]) => string, warn: Warn): string[] {
  return Object.entries(meta).flatMap(([key, value]) => {
    const inline = inlineValue(value);
    if (inline !== undefined) return [`${pad}${yamlKey(key)}:${inline && ' '}${inline}`];
    const block = value.t === 'MetaBlocks';
    const nested = childLines(value, `${pad}  `, write, warn);
    if (!nested.length) { warn(`metadata ${key}: ${value.t} has no frontmatter form`); return []; }
    return [`${pad}${yamlKey(key)}:${block ? ' |' : ''}`, ...nested];
  });
}
function childLines(value: MetaValue, pad: string, write: (blocks: Block[]) => string, warn: Warn): string[] {
  if (value.t === 'MetaMap') return mappingLines(value.c as Meta, pad, write, warn);
  if (value.t === 'MetaBlocks') return write(value.c as Block[]).trimEnd().split('\n').filter((line, i, all) => line || all.length > 1).map(line => line && pad + line);
  if (value.t !== 'MetaList') return [];
  return (value.c as MetaValue[]).flatMap(item => {
    const inline = inlineValue(item);
    if (inline !== undefined) return [`${pad}- ${inline}`];
    const [first, ...rest] = item.t === 'MetaBlocks' ? [] : childLines(item, `${pad}  `, write, warn);
    if (first === undefined) { warn(`metadata: a ${item.t} list item has no frontmatter form`); return []; }
    return [`${pad}- ${first.trimStart()}`, ...rest];
  });
}
