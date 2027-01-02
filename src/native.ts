/** Turns the bridge's carrier nodes into the Pandoc nodes other writers know. */
import { pandocToCarve } from './convert.js';
import { Para, Plain, Space, Span, Str, Strikeout, Underline, attr, PANDOC_API_VERSION, type Attr, type Block, type Inline, type PandocDoc, type PandocNode } from './pandoc.js';

const CARRIER_KEYS = new Set(['carve-autolink', 'carve-block-image', 'carve-block-math', 'carve-body-check', 'carve-caption', 'carve-caption-check', 'carve-columns', 'carve-covered-cells', 'carve-display-form', 'carve-empty-tooltip', 'carve-example', 'carve-example-delimiter', 'carve-form', 'carve-generated-id', 'carve-group-label', 'carve-header', 'carve-inline-type', 'carve-list-table', 'carve-key', 'carve-long-description', 'carve-namespace', 'carve-no-syntax', 'carve-note-check', 'carve-pairs', 'carve-section-level', 'carve-span', 'carve-table-comments', 'carve-title', 'carve-title-check', 'carve-unresolved', 'carve-xref']);
/** Each carrier class with the attribute keys the bridge adds next to it. */
const CARRIERS: Record<string, string[]> = {
  'carve-abbreviation': ['key', 'expansion'], 'carve-admonition': [], 'carve-block-quote': [], 'carve definition-list': [], 'carve-delete': [], 'carve-directive': [],
  'carve-extension': ['name', 'carve-cite'], 'carve-figure-group': [], 'carve-footnote-ref': ['key'], 'carve-include': ['path', 'section', 'options', 'invalid'],
  'carve-inline-attrs': [], 'carve-insert': [], 'carve-line-block': [], 'carve-list': ['marker-char'], 'carve-list-item': [], 'carve-literal': ['value'],
  'carve-mention': ['target', 'kind'], 'carve-page-break': [], 'carve-paragraph': [], 'carve-ruby': [], 'carve-section': [], 'carve-smart': ['kind', 'source', 'glyph'],
  'carve-symbol': ['name'], 'carve-tag': ['name'], 'carve-task': ['mark'], 'carve thematic-break': [],
};
// The names LaTeX (babel), Typst and the DocBook styles print before the number of a figure or a table.
const FLOAT_LABELS = {
  figure: /^(?:figure|fig\.|abbildung|abb\.|figura|figuur|figur|rysunek|obrázek|obr\.|kuva|ábra|рисунок|рис\.|图|圖|図|그림)$/iu,
  table: /^(?:table|tab\.|tabelle|tableau|tabla|cuadro|tabella|tabela|tabel|tabell|tabulka|taulukko|táblázat|таблица|табл\.|表|표)$/iu,
  // Typst counts a figure that holds code on its own.
  listing: /^(?:listing|liste|listado|lista|kodeblok|kodlista)$/iu,
};
type Float = keyof typeof FLOAT_LABELS;
interface State { definitions: Map<string, Attr>; base: string; alerts: boolean; numbered: boolean; docx: boolean; floats: Record<Float, number>; figureDepth: number; commentId: number; references: Map<string, [carve: RegExp, printed: string]>; group: { n: number; printed: number } | undefined }

const formatBase = (format: string): string => format.split(/[+-]/u)[0]!;
/** Writers whose output is read back with the carriers in place. */
export const isCarrierFormat = (format: string): boolean => ['json', 'native'].includes(formatBase(format));
const isNode = (value: unknown): value is PandocNode => Boolean(value) && typeof value === 'object' && typeof (value as PandocNode).t === 'string';
const isAttr = (value: unknown): value is Attr => Array.isArray(value) && value.length === 3 && typeof value[0] === 'string' && Array.isArray(value[1]) && value[1].every(x => typeof x === 'string')
  && Array.isArray(value[2]) && value[2].every(x => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && typeof x[1] === 'string');
const isEmpty = ([id, classes, keyValues]: Attr): boolean => !id && !classes.length && !keyValues.length;
const carrier = (a: Attr): string | undefined => a[1].find(name => Object.hasOwn(CARRIERS, name));
// The bridge adds its keys after the author's own.
const lastKey = (keyValues: Attr[2], name: string): number => keyValues.map(([key]) => key).lastIndexOf(name);
const field = (a: Attr, name: string): string | undefined => a[2][lastKey(a[2], name)]?.[1];
const words = (s: string): Inline[] => s.split(/( )/u).filter(Boolean).map(x => x === ' ' ? Space : Str(x));
const textOf = (xs: Inline[]): string => xs.map(x => x.t === 'Str' ? String(x.c) : x.t === 'Space' || x.t === 'SoftBreak' ? ' ' : Array.isArray(x.c) ? textOf((x.c.find(part => Array.isArray(part) && part.every(isNode)) ?? (x.c.every(isNode) ? x.c : [])) as Inline[]) : '').join('');

function clean(a: Attr): Attr {
  const name = carrier(a);
  const keyValues = a[2].filter(([key]) => !CARRIER_KEYS.has(key));
  for (const key of name ? CARRIERS[name]! : []) {
    const index = lastKey(keyValues, key);
    if (index >= 0) keyValues.splice(index, 1);
  }
  return [a[0], a[1].filter((x, i) => x !== name || i !== a[1].indexOf(name)), keyValues.flatMap(([key, value]) => cellKey(key, value))];
}
function cellKey(key: string, value: string): [string, string][] {
  if (key === 'carve-scope') return [['scope', value]];
  if (key === 'carve-valign') return [['style', `vertical-align: ${value};`]];
  if (key === 'carve-header-ids') return [['headers', (JSON.parse(value) as string[]).join(' ')]];
  return [[key, value]];
}
const span = (a: Attr, xs: Inline[]): Inline[] => isEmpty(a) ? xs : [Span(a, xs)];
const div = (a: Attr, blocks: Block[]): Block[] => isEmpty(a) ? blocks : [{ t: 'Div', c: [a, blocks] }];
const spelledAttr = ([id, classes, keyValues]: Attr): string => {
  const parts = [...(id ? [`#${id}`] : []), ...classes.map(x => `.${x}`), ...keyValues.map(([key, value]) => `${key}=${/^[\w-]+$/u.test(value) ? value : JSON.stringify(value)}`)];
  return parts.length ? `{${parts.join(' ')}}` : '';
};

/** An unresolved reference is written as its spelling, as Carve renders it. */
function spelledReference(a: Attr, content: Inline[], open: string): Inline[] {
  const key = field(a, 'carve-key') ?? '';
  const form = field(a, 'carve-form');
  const tail = form === 'shortcut' ? ']' : form === 'collapsed' ? '][]' : `][${key}]`;
  return [Str(open), ...content, ...words(tail + spelledAttr(clean(a)))];
}

const definitionKey = (key: string, href: string): string => JSON.stringify([key, href]);
type Definition = { type: string; key: string; href: string; lang?: string; attrs?: { id?: string; classes?: string[]; keyValues?: [string, string][] } };
const isString = (value: unknown): boolean => typeof value === 'string';
const isList = (value: unknown, item: (value: unknown) => boolean): boolean => value === undefined || (Array.isArray(value) && value.every(item));
/** The definition in a raw block, whose text a document may also hold as its own. */
function readDefinition(value: string): Definition | undefined {
  try {
    const node = JSON.parse(value) as Definition | null;
    if (node?.type !== 'link_reference_definition' || ![node.lang, node.attrs?.id].every(text => text === undefined || isString(text))) return undefined;
    const pair = (entry: unknown): boolean => Array.isArray(entry) && entry.length === 2 && entry.every(isString);
    return isList(node.attrs?.classes, isString) && isList(node.attrs?.keyValues, pair) ? node : undefined;
  } catch { return undefined; }
}
/**
 * The attributes of each link definition, which the JSON keeps apart from those of the references.
 * An included file has its own definitions, so two of one key and target that differ give none.
 */
function definitionAttrs(blocks: Block[]): Map<string, Attr> {
  const found = new Map<string, Attr>();
  for (const { t, c } of blocks) {
    if (t !== 'RawBlock' || (c as [string, string])[0] !== 'carve-tree') continue;
    const node = readDefinition((c as [string, string])[1]);
    if (!node) continue;
    const key = definitionKey(node.key, node.href);
    const known = found.get(key);
    const attrs = attr(node.attrs?.id, node.attrs?.classes, [...(node.attrs?.keyValues ?? []), ...(node.lang ? [['lang', node.lang] as [string, string]] : [])]);
    found.set(key, known && JSON.stringify(known) !== JSON.stringify(attrs) ? attr() : attrs);
  }
  return found;
}
/** C2-I-082: a reference takes the attributes of its definition; its own id and values win. */
function referenceAttr(a: Attr, href: string, s: State): Attr {
  const own = clean(a);
  const from = s.definitions.get(definitionKey(field(a, 'carve-key') ?? '', href));
  if (!from || field(a, 'carve-xref')) return own;
  const names = new Set(own[2].map(([key]) => key.toLowerCase()));
  return [own[0] || from[0], [...from[1], ...own[1]], [...from[2].filter(([key]) => !names.has(key.toLowerCase())), ...own[2]]];
}

function link(node: PandocNode, s: State): Inline[] {
  const [a, content, target] = node.c as [Attr, Inline[], [string, string]];
  const label = inlines(content, s);
  if (field(a, 'carve-unresolved') && field(a, 'carve-xref')) return words(`</#${field(a, 'carve-key') ?? ''}>`);
  if (field(a, 'carve-unresolved') && !target[0]) return spelledReference(a, label, '[');
  const number = field(a, 'carve-xref') ? s.references.get(target[0].slice(1)) : undefined;
  if (number) return [{ t: 'Link', c: [clean(a), words(textOf(label).replace(...number)), target] }];
  const cleaned = referenceAttr(a, target[0], s);
  if (field(a, 'carve-autolink')) cleaned[1].push(target[0].startsWith('mailto:') ? 'email' : 'uri');
  return [{ t: 'Link', c: [cleaned, label, target] }];
}
function image(node: PandocNode, s: State): Inline[] {
  const [a, content, target] = node.c as [Attr, Inline[], [string, string]];
  if (field(a, 'carve-unresolved') && !target[0]) return spelledReference(a, content, '![');
  return [{ t: 'Image', c: [referenceAttr(a, target[0], s), inlines(content, s), target] }];
}

function spanNodes(node: PandocNode, s: State): Inline[] {
  const [a, content] = node.c as [Attr, Inline[]];
  const name = carrier(a);
  const cleaned = clean(a);
  const note = content[0];
  if (name === 'carve-footnote-ref' && note?.t === 'Note' && !(note.c as Block[]).length) return words(`[^${field(a, 'key') ?? ''}]${spelledAttr(cleaned)}`);
  const children = inlines(content, s);
  // Only DOCX and Pandoc Markdown have tracked changes; elsewhere a deletion would read as ordinary text.
  const revision = s.docx || /^markdown/u.test(s.base) ? undefined : a[1].find(x => x === 'deletion' || x === 'insertion');
  if (revision) return [Span(cleaned, [revision === 'deletion' ? Strikeout(children) : Underline(children)])];
  if (name === undefined) return [Span(cleaned, children)];
  if (name === 'carve-delete') return span(cleaned, [Strikeout(children)]);
  if (name === 'carve-insert') return span(cleaned, [Underline(children)]);
  const expansion = name === 'carve-abbreviation' ? field(a, 'expansion') : undefined;
  if (expansion) return [Span(attr('', ['abbr'], [['title', expansion]]), children)];
  if ((name === 'carve-task' || name === 'carve-list-item') && isEmpty(cleaned)) return [];
  return span(cleaned, children);
}

function rawInline(node: PandocNode, s: State): Inline[] {
  const [format, value] = node.c as [string, string];
  if (format !== 'carve-critic-comment') return format.startsWith('carve-') ? [] : [node];
  if (!s.docx) return [Span(attr('', ['critic-comment']), words(value))];
  // Pandoc's docx reader drops a comment without an author key, so the key is there and empty.
  const id: [string, string] = ['comment-id', String(s.commentId++)];
  return [Span(attr('', ['comment-start'], [id, ['author', '']]), words(value)), Span(attr('', ['comment-end'], [id]), [])];
}

const ALERTS: Record<string, string> = { note: 'note', tip: 'tip', warning: 'warning', danger: 'caution', info: 'important' };
const capitalized = (x: string): string => x[0]!.toUpperCase() + x.slice(1);
const titleDiv = (xs: Inline[]): Block => ({ t: 'Div', c: [attr('', ['title']), [Para(xs)]] });
/** Pandoc names an admonition by the first class of its Div and takes the title from a leading Div of class title. */
function admonition(a: Attr, blocks: Block[], s: State): Block[] {
  const kind = a[1][a[1].indexOf('carve-admonition') + 1]!;
  const [id, classes, keyValues] = clean(a);
  const rest = classes.filter((x, i) => i !== classes.indexOf(kind));
  const named = /^rst/u.test(s.base) && kind === 'danger' ? kind : ALERTS[kind];
  const native = s.alerts || /^(?:asciidoc|docbook|rst|org)/u.test(s.base) ? named : undefined;
  if (!native) return [{ t: 'Div', c: [[id, [...(/^(?:rst|org)/u.test(s.base) ? [] : ['admonition']), kind, ...rest], keyValues], blocks] }];
  const out: Attr = [id, [native, ...rest], keyValues];
  if (s.alerts) return [{ t: 'Div', c: [out, [titleDiv([Str(capitalized(native))]), ...blocks]] }];
  if (field(a, 'carve-title') === undefined || /^(?:rst|org)/u.test(s.base)) return [{ t: 'Div', c: [out, blocks] }];
  const title = ((blocks[0]!.c as Inline[])[0]!.c as Inline[]);
  return [{ t: 'Div', c: [out, [titleDiv(title), ...blocks.slice(1)]] }];
}

function divNodes(node: PandocNode, s: State): Block[] {
  const [a, content] = node.c as [Attr, Block[]];
  const name = carrier(a);
  if (name === 'carve-page-break' && content.length === 1 && content[0]?.t === 'HorizontalRule') return [pageBreak(s.base)];
  if (name === 'carve-include') {
    const source = pandocToCarve({ 'pandoc-api-version': [...PANDOC_API_VERSION], meta: {}, blocks: [node] }).carve.trimEnd();
    const text = Para(words(source));
    return s.base.startsWith('html') ? [{ t: 'Div', c: [attr('', ['carve-include'], [['path', field(a, 'path') ?? '']]), [text]] }] : [text];
  }
  const blocks = nodes(content, s) as Block[];
  if (name === 'carve-admonition') return admonition(a, blocks, s);
  const cleaned = clean(a);
  return name === undefined ? [{ t: 'Div', c: [cleaned, blocks] }] : div(cleaned, blocks);
}
const pageBreak = (base: string): Block => base === 'docx' ? { t: 'RawBlock', c: ['openxml', '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'] }
  : base === 'odt' ? { t: 'RawBlock', c: ['opendocument', '<text:p text:style-name="CarvePageBreak"/>'] }
    : base === 'latex' || base === 'pdf' ? { t: 'RawBlock', c: ['latex', '\\newpage'] } : { t: 'HorizontalRule' };

/** The generated number of a caption whose label is the one the writer prints. */
function captionNumber(a: Attr, label: RegExp): number | undefined {
  const saved = field(a, 'carve-caption');
  if (!saved) return undefined;
  const first = (JSON.parse(saved) as { children: { children?: { type: string; n?: number }[] }[] }).children[0]?.children ?? [];
  const index = first.findIndex(x => x.type === 'caption_number');
  return label.test(sourceText(first.slice(0, Math.max(index, 0))).trim()) ? first[index]?.n : undefined;
}
const sourceText = (xs: unknown[]): string => xs.map(x => { const node = x as { value?: string; children?: unknown[] }; return node.value ?? sourceText(node.children ?? []); }).join('');
function dropText(xs: Inline[], length: number): Inline[] {
  const out = [...xs];
  while (length > 0 && out.length) {
    const first = out[0]!;
    const size = textOf([first]).length;
    if (size > length) {
      if (first.t === 'Str') out[0] = Str(String(first.c).slice(length));
      else if (Array.isArray(first.c)) out[0] = { ...first, c: first.c.every(isNode) ? dropText(first.c, length) : first.c.map(part => Array.isArray(part) && part.length && part.every(isNode) ? dropText(part, length) : part) };
      break;
    }
    length -= size;
    out.shift();
  }
  return out;
}

/** Drops the generated number from the caption of a writer that numbers its floats. */
function floatCaption(a: Attr, caption: unknown, kind: Float, s: State): unknown {
  const [short, blocks] = caption as [Inline[] | null, Block[]];
  const typst = s.base === 'typst';
  const panel = s.figureDepth > 0 && s.group;
  if (panel && a[0]) s.references.set(a[0], typst ? [new RegExp(`${panel.n}[a-z]$`, 'u'), String(s.floats[kind] + 1)] : [new RegExp(`${panel.n}(?=[a-z]$)`, 'u'), String(panel.printed)]);
  // Typst also numbers nested figures and figures without a caption.
  if (!s.numbered || (!typst && (s.figureDepth > 0 || !blocks.length)) || (kind === 'table' && !blocks.length)) return caption;
  const printed = ++s.floats[kind];
  const n = captionNumber(a, FLOAT_LABELS[kind]);
  const outer = blocks[0];
  // A caption paragraph with attributes sits in a Div of the bridge.
  const wrapper = outer?.t === 'Div' && (outer.c as [Attr, Block[]])[0][1].includes('carve-paragraph') ? outer.c as [Attr, Block[]] : undefined;
  const first = wrapper ? wrapper[1][0] : outer;
  if (n === undefined || !first || (first.t !== 'Plain' && first.t !== 'Para')) return caption;
  if (s.figureDepth === 0) s.group = { n, printed };
  if (a[0]) s.references.set(a[0], [new RegExp(`${n}$`, 'u'), String(printed)]);
  const prefix = new RegExp(`^\\s*\\S*?\\s*${n}(?!\\d)\\s*[:.–-]?\\s*`, 'u');
  const text = dropText(first.c as Inline[], prefix.exec(textOf(first.c as Inline[]))?.[0].length ?? 0);
  // Pandoc's LaTeX writer leaves an empty caption out, and its number with it.
  const label: Block = { t: first.t, c: text.length ? text : [Str('\u00a0')] };
  return [short, [wrapper ? { t: 'Div', c: [wrapper[0], [label, ...wrapper[1].slice(1)]] } : label, ...blocks.slice(1)]];
}
function figure(node: PandocNode, s: State): Block[] {
  const [a, caption, content] = node.c as [Attr, [unknown, Block[]], Block[]];
  // Pandoc's LaTeX writer cannot put a longtable in a figure and drops the caption of such a figure.
  if (/^(?:latex|beamer|pdf)/u.test(s.base) && content.some(x => x.t === 'Table')) return [{ t: 'Div', c: [clean(a), nodes([...content, ...caption[1]], s)] }];
  if (s.figureDepth === 0) s.group = undefined;
  const numbered = floatCaption(a, caption, s.base === 'typst' && content[0]?.t === 'CodeBlock' ? 'listing' : 'figure', s);
  s.figureDepth++;
  // Pandoc's own readers give an image figure a Plain, which writers know as a simple figure.
  const blocks = (nodes(content, s) as Block[]).map(x => x.t === 'Para' && (x.c as Inline[]).every(y => y.t === 'Image') ? Plain(x.c as Inline[]) : x);
  s.figureDepth--;
  return [{ t: 'Figure', c: [clean(a), visit(numbered, s), blocks] }];
}
type NativeCell = [Attr, PandocNode, number, number, Block[]];
type NativeRow = [Attr, NativeCell[]];
type NativeBody = [Attr, number, NativeRow[], NativeRow[]];
/** The bridge marks the header cells of a body one by one; Pandoc counts the leading columns that hold only header cells. */
function withRowHeads([a, explicit, head, rows]: NativeBody, width: number): NativeBody {
  const grid: { header: boolean; start: number }[][] = rows.map(() => []);
  let columns = rows.length ? width : 0;
  rows.forEach(([, cells], y) => {
    let x = 0;
    for (const [cell, , rowSpan, colSpan] of cells) {
      while (grid[y]![x]) x++;
      const slot = { header: field(cell, 'carve-header') === '1', start: x };
      const end = Math.min(x + colSpan, width);
      for (const line of grid.slice(y, y + rowSpan)) for (let column = x; column < end; column++) line[column] = slot;
      x = end;
    }
    let lead = 0;
    while (grid[y]![lead]?.header) lead++;
    columns = Math.min(columns, lead);
  });
  // Pandoc cannot split a cell between the row head and the rest of the row.
  for (let split; (split = grid.map(row => row[columns]).find(slot => slot && slot.start < columns));) columns = split.start;
  return [a, Math.max(explicit, columns), head, rows];
}
function table(node: PandocNode, s: State): Block[] {
  const [a, caption, columns, head, bodies, foot] = node.c as [Attr, unknown, unknown[], unknown, NativeBody[], unknown];
  return [{ t: 'Table', c: [clean(a), visit(floatCaption(a, caption, 'table', s), s), ...[columns, head, bodies.map(body => withRowHeads(body, columns.length)), foot].map(x => visit(x, s))] }];
}

/** Pandoc's code text has no final line break. */
function codeBlock(node: PandocNode): Block[] {
  const [a, value] = node.c as [Attr, string];
  const title = field(a, 'carve-title');
  const [id, classes, keyValues] = clean(a);
  return [{ t: 'CodeBlock', c: [[id, classes, title === undefined ? keyValues : [...keyValues, ['title', sourceText(JSON.parse(title) as unknown[])]]], value.replace(/\n$/u, '')] }];
}
const isComment = (x: PandocNode): boolean => x.t === 'RawInline' && (x.c as [string, string])[0].startsWith('carve-comment');
/** Writers collapse a run of spaces, so a line block shows it as no-break spaces. A note and literal text keep theirs. */
function showSpaces(xs: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (let i = 0; i < xs.length; i++) {
    const node = xs[i]!;
    let end = i;
    while (xs[end]?.t === 'Space') end++;
    if (end - i > 1) { out.push(Str('\u00a0'.repeat(end - i))); i = end - 1; continue; }
    const literal = node.t === 'Span' && (node.c as [Attr, Inline[]])[0][1].includes('carve-literal');
    const parts = node.t === 'Note' || literal || !Array.isArray(node.c) ? undefined : node.c;
    out.push(parts ? { ...node, c: parts.every(isNode) ? showSpaces(parts) : parts.map(part => Array.isArray(part) && part.every(isNode) ? showSpaces(part) : part) } : node);
  }
  return out;
}
const lineBlock = (node: PandocNode, s: State): Block[] => [{ t: 'LineBlock', c: (node.c as Inline[][]).filter(line => !line.length || !line.every(isComment)).map(line => inlines(showSpaces(line), s)) }];

const HANDLERS: Record<string, (node: PandocNode, s: State) => PandocNode[]> = {
  CodeBlock: codeBlock, Div: divNodes, Figure: figure, Image: image, LineBlock: lineBlock, Link: link, RawInline: rawInline, Span: spanNodes, Table: table,
  RawBlock: node => (node.c as [string, string])[0].startsWith('carve-') ? [] : [node],
};
const nodes = (xs: PandocNode[], s: State): PandocNode[] => {
  const out: PandocNode[] = [];
  for (const node of xs.flatMap(x => HANDLERS[x.t]?.(x, s) ?? [{ ...x, ...(x.c === undefined ? {} : { c: visit(x.c, s) }) }])) {
    const last = out.at(-1);
    if (node.t === 'Str' && last?.t === 'Str') out[out.length - 1] = Str(`${last.c}${node.c}`);
    else out.push(node);
  }
  return out;
};
const inlines = (xs: Inline[], s: State): Inline[] => nodes(xs, s);
function visit(value: unknown, s: State): unknown {
  if (isAttr(value)) return clean(value);
  if (Array.isArray(value)) return value.length && value.every(isNode) ? nodes(value, s) : value.map(x => visit(x, s));
  if (isNode(value)) return value.c === undefined ? value : { ...value, c: visit(value.c, s) };
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item, s)])) : value;
}

export function nativeNodes(doc: PandocDoc, format: string): PandocDoc {
  const base = formatBase(format);
  const ids = [...JSON.stringify(doc).matchAll(/"comment-id","(\d+)"/gu)].map(match => Number(match[1]));
  const s: State = {
    base, definitions: definitionAttrs(doc.blocks), docx: base === 'docx', figureDepth: 0, floats: { figure: 0, table: 0, listing: 0 }, references: new Map(), group: undefined, commentId: ids.reduce((x, y) => Math.max(x, y), -1) + 1,
    alerts: base === 'gfm' ? !format.includes('-alerts') : format.includes('+alerts'),
    numbered: /^(?:latex|pdf|beamer|typst|context|asciidoc|docbook)/u.test(base) || format.includes('+native_numbering'),
  };
  // A cross-reference can stand before its float, so the first pass collects the numbers.
  if (s.numbered) { nodes(doc.blocks, s); s.floats = { figure: 0, table: 0, listing: 0 }; }
  const meta = Object.fromEntries(Object.entries(doc.meta).filter(([key]) => !key.startsWith('carve-')));
  return { ...doc, meta: visit(meta, s) as PandocDoc['meta'], blocks: nodes(doc.blocks, s) };
}
