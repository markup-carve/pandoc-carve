import { AST_VERSION } from '@markup-carve/carve';
/** Carve 0.2 bridge. */
import { parse, renderView, renderWithDocumentTransforms, SMART_PUNCTUATION, treesEqual, validateTree, writeWithDiagnostics } from '@markup-carve/carve';
import type { Node, DocumentNode, Block, Inline, Attrs, TableNode, TableRowNode, TableCellNode, CaptionNode } from '@markup-carve/carve';
import * as P from './pandoc.js';
import { frontmatterToMeta, metaToFrontmatter, plainText } from './metadata.js';
import { citeFromGroup, citeRecords, citeText } from './cite.js';
import { fitColumns, captionHasLines, listTableToTable, needsListTable, tableToListTable } from './list-table.js';
import { hasDeniedScheme } from './url-scheme.js';
import { isDangerousAttrName, renderedAttrValue } from './attribute-sanitize.js';
import { attachMedia, type MediaEntry } from './media.js';
import { CAPTION_CHECKS, NOTE_CHECKS, OPENING_CHECKS, checksum, freeChecks, isShown, markAuthored, noteBlocks, noteEdits, openingChecks, shownChecksum, splitOpening, takeChecks, unmarkAuthored, type NoteEdits } from './saved-form.js';
import type { CommentNode, TableBodyNode } from '@markup-carve/carve';

export { treesEqual };
export type { DocumentNode, Node };
type Result = { doc: P.PandocDoc; warnings: string[] };
type Context = { warnings: string[]; notes: Map<string, Block[]>; activeNotes: Set<string>; links: Map<string, [string, string]>; targets: Map<string, P.Inline[]>; noteCount: number; noteDepth: number; citedNotes: Set<string>; commentCount: number; keepSpaces?: boolean | undefined; carried?: boolean; bundleIds?: ReadonlySet<string>; emittedBundleIds: Set<string> };
type SmartKind = Extract<Inline, { type: 'smart_punctuation' }>['kind'];
function hasNodeIdentity(tree: DocumentNode): boolean {
  const pending: object[] = [tree];
  while (pending.length) {
    const item = pending.pop()!;
    if ('type' in item && typeof item.type === 'string' && 'id' in item && typeof item.id === 'string') return true;
    for (const value of Object.values(item)) {
      if (value !== null && typeof value === 'object') pending.push(value);
    }
  }
  return false;
}
const SMART = new Map(SMART_PUNCTUATION.map((entry) => [entry.kind, entry]));
const smartPunctuation = (kind: SmartKind): Inline => { const { glyph, source } = SMART.get(kind)!; return { type: 'smart_punctuation', kind, glyph, source }; };
const impossible = (node: never): never => { throw new Error(`unhandled node ${JSON.stringify(node)}`); };
const attr = (a?: Attrs): P.Attr => P.attr(a?.id, a?.classes, a?.keyValues);
const languageAttr = (n: Node): P.Attr => P.attr(n.attrs?.id, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ...(n.lang ? [['lang', n.lang] as [string, string]] : []), ...(n.dir ? [['dir', n.dir] as [string, string]] : [])]);
const BIDI_CONTROL_RE = /[\u202a-\u202e\u2066-\u2069]/gu;
const stripBidi = (value: string): string => value.replace(BIDI_CONTROL_RE, '');
const words = (s: string): P.Inline[] => stripBidi(s).split(/( +)/u).filter(Boolean).map(x => /^ +$/u.test(x) ? P.Space : P.Str(x));
/** C2-H-043: a line block keeps its runs of spaces, so each space is its own Space. */
const spacedWords = (s: string): P.Inline[] => stripBidi(s).split(/( )/u).filter(Boolean).map(x => x === ' ' ? P.Space : P.Str(x));
const literalInlines = (s: string): P.Inline[] => stripBidi(s).split(/(\r?\n|[ \t]+)/u).filter(Boolean).flatMap(x => /\r?\n/u.test(x) ? [P.SoftBreak] : /^[ \t]+$/u.test(x) ? [...x].map(() => P.Space) : [P.Str(x)]);
/** A `:cite[...]` as citeFromGroup() builds it, so that the two compare. */
const citePlain = ({ type, name, children, attrs, lang, dir }: Extract<Inline, { type: 'inline_extension' }>): object => ({
  type, name, children: [{ type: 'text', value: captionText(children) }], ...(attrs ? { attrs: { ...(attrs.id ? { id: attrs.id } : {}), ...(attrs.classes?.length ? { classes: attrs.classes } : {}), ...(attrs.keyValues?.length ? { keyValues: attrs.keyValues } : {}) } } : {}), ...(lang ? { lang } : {}), ...(dir ? { dir } : {}),
});
const captionText = (xs: Inline[]): string => xs.map(node => node.type === 'text' ? node.value : 'children' in node ? captionText(node.children as Inline[]) : '').join('');
/** All text of a citation's prefix, locator or suffix. Unlike a heading, it shows its notes and raw content. */
const citationText = (xs: Inline[]): string => xs.map(node => node.type === 'raw_inline' ? node.value : node.type === 'citation_group' ? node.raw : 'children' in node && !(node.type === 'inline_extension' && node.name === 'index') ? citationText(node.children as Inline[]) : headingText([node])).join('');
/** C2-H-143: the plain text of a heading or a caption prefix, which a cross-reference to it shows. A symbol counts in a caption only. */
const headingText = (xs: Inline[], caption = false): string => xs.map(node => {
  switch (node.type) {
    case 'text': case 'code': case 'math': case 'literal_inline': return node.value;
    case 'non_breaking_space': return '\u00a0';
    case 'soft_break': case 'hard_break': return ' ';
    case 'smart_punctuation': return node.glyph ?? SMART.get(node.kind)?.glyph ?? node.source;
    case 'abbreviation': return node.key;
    case 'mention': return `@${node.target}`;
    case 'tag': return `#${node.name}`;
    case 'autolink': return node.text ?? node.href;
    case 'image': return node.alt ?? '';
    case 'caption_number': return String(node.n ?? '');
    case 'ruby': return node.pairs.map(pair => `${headingText(pair.base)}(${headingText(pair.annotation)})`).join('');
    case 'inline_extension': return node.name === 'index' ? '' : headingText(node.children);
    case 'inline_footnote': return '';
    case 'symbol': return caption ? `:${node.name}:` : '';
    default: return 'children' in node && node.type !== 'citation_group' ? headingText(node.children as Inline[], caption) : '';
  }
}).join('');
/** The number of a caption and the label in front of it, which belong to one block. */
function captionMark(caption: CaptionNode | undefined): { number: string; label: string } | undefined {
  for (const block of caption?.children ?? []) {
    const inlines = block.type === 'paragraph' || block.type === 'heading' ? block.children : [];
    const at = inlines.findIndex(node => node.type === 'caption_number');
    const found = inlines[at];
    if (found?.type !== 'caption_number') continue;
    const number = String(found.n ?? '#');
    return { number, label: `${headingText(inlines.slice(0, at), true).trim()} ${number}`.trim() };
  }
  return undefined;
}
/** Whether an extension stands for the captioned code fence in its fallback. */
const isCaptionedFence = (node: Node): boolean => node.type === 'block_extension' && node.fallback.length === 1 && node.fallback[0]?.type === 'code_block' && node.fallback[0].caption !== undefined
  && (node.source ? node.source.form === 'fence' : node.children.length === 0 && node.slots === undefined);
/** Every node outside the notes that a cross-reference can reach, in document order. */
function xrefTargets(nodes: Node[]): Node[] {
  const found: Node[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value === null || typeof value !== 'object') return;
    const node = value as Node;
    if (node.type === 'snippet_definition' || node.type === 'footnote' || node.type === 'inline_footnote') return;
    if (node.type === 'heading' || node.type === 'figure_group' || (node.attrs?.id !== undefined && 'caption' in node)) found.push(node);
    for (const [key, child] of Object.entries(node)) if (typeof child === 'object' && key !== 'pos') visit(child);
  };
  visit(nodes);
  return found;
}
const referenceTail = (node: Extract<Inline, { type: 'link' }>): string => node.refForm === 'collapsed' ? '][]' : node.refForm === 'full' ? `][${node.key}]` : ']';
// An unresolved reference renders as its spelling, so the brackets stay when the link around it is kept.
const flattenNestedLinks = (xs: Inline[], links: Context['links']): Inline[] => xs.flatMap(node => node.type === 'link' ? node.href === undefined && node.key !== undefined && !links.has(node.key) ? [{ type: 'text', value: '[' }, ...flattenNestedLinks(node.children, links), { type: 'text', value: referenceTail(node) }] : flattenNestedLinks(node.children, links) : node.type === 'autolink' ? [{ type: 'text', value: node.text ?? node.href }] : [node]);
/** The position of the closing mark of each opening quote that has one, matched per quote kind. */
function quoteEnds(xs: Inline[]): Map<number, number> {
  const ends = new Map<number, number>();
  const open: Record<'single' | 'double', number[]> = { single: [], double: [] };
  xs.forEach((node, i) => {
    if (node.type !== 'smart_punctuation') return;
    if (node.kind === 'left_single_quote') open.single.push(i);
    else if (node.kind === 'left_double_quote') open.double.push(i);
    else if (node.kind === 'right_single_quote' || node.kind === 'right_double_quote') {
      const start = open[node.kind === 'right_single_quote' ? 'single' : 'double'].pop();
      if (start !== undefined) ends.set(start, i);
    }
  });
  return ends;
}
const il = (xs: Inline[], c: Context): P.Inline[] => {
  const ends = quoteEnds(xs);
  const range = (from: number, to: number): P.Inline[] => {
    const out: P.Inline[] = [];
    for (let i = from; i < to; i++) {
      const node = xs[i]!;
      if (node.type === 'comment') { reportAttrs(node, c); out.push(P.RawInline(`carve-comment-${node.form}`, node.value)); continue; }
      const end = ends.get(i);
      if (end !== undefined && end < to) {
        reportAttrs(node, c);
        reportAttrs(xs[end]!, c);
        out.push({ t: 'Quoted', c: [{ t: node.type === 'smart_punctuation' && node.kind === 'left_single_quote' ? 'SingleQuote' : 'DoubleQuote' }, range(i + 1, end)] });
        i = end;
        continue;
      }
      for (const inline of emit(node, c)) out.push(inline);
    }
    return out;
  };
  return range(0, xs.length);
};
const bl = (xs: Block[], c: Context): P.Block[] => xs.flatMap(x => emit(x, c));
// C2-N-075: an expanded include reads as its children; an included file's frontmatter is not part of the host.
const expanded = (xs: Node[], c: Context): Block[] => xs.flatMap(x => {
  if (x.type === 'frontmatter') return [];
  if (x.type !== 'include' || x.children === undefined || x.caption) return [x as Block];
  reportAttrs(x, c);
  return expanded(x.children, c);
});
/** Content that a carrier attribute also holds as a tree, so nothing in it is lost. */
const carried = <T>(c: Context, convert: () => T): T => {
  const outer = c.carried === true;
  c.carried = true;
  const result = convert();
  c.carried = outer;
  return result;
};
const shortCaption = (xs: Inline[] | undefined, c: Context): P.Inline[] | null => xs ? carried(c, () => il(xs, c)) : null;
// Pandoc's own readers give a caption of one paragraph a Plain.
const cap = (x: CaptionNode | undefined, c: Context): P.Block[] => {
  if (!x) return [];
  // The caption carrier keeps the comments; a braced one is no Pandoc block.
  const blocks = carried(c, () => bl(x.children.filter(child => child.type !== 'comment'), c));
  if (blocks.length === 0) return [P.Plain([])];
  return blocks.length === 1 && blocks[0]!.t === 'Para' ? [P.Plain(blocks[0]!.c as P.Inline[])] : blocks;
};
const alignment = (x?: string): P.Alignment => x === 'left' ? 'AlignLeft' : x === 'right' ? 'AlignRight' : x === 'center' ? 'AlignCenter' : 'AlignDefault';
const safeTarget = (value: string, c: Context): string => { if (hasDeniedScheme(value)) { c.warnings.push('destination-denied: URL scheme is not allowed in Pandoc output'); return ''; } return value; };
const titleCarrier = (title?: Inline[]): [string, string][] => title === undefined ? [] : [['carve-title', JSON.stringify(title, (key, value) => key === 'pos' || key === 'segments' ? undefined : value)]];
const captionCarrier = (caption?: CaptionNode): [string, string][] => caption === undefined ? [] : [['carve-caption', JSON.stringify(caption, (key, value) => key === 'pos' || key === 'segments' ? undefined : value)]];
/** Adds the checksum of the caption that a `carve-caption` carrier stands for. */
function withCaptionCheck(node: P.Block, caption: CaptionNode | undefined): P.Block {
  const [attrs, shown] = node.c as [P.Attr, unknown];
  if (caption) attrs[2].push(...freeChecks(attrs[2], CAPTION_CHECKS, [['carve-caption-check', shownChecksum(shown)]]));
  return node;
}
const labelBlock = (groupLabel: string): P.Block => P.Para([P.Strong(words(groupLabel))]);
function titledDiv(n: Extract<Block, { type: 'div' | 'admonition' | 'directive' }>, classes: string[], c: Context): P.Block {
  const { title, groupLabel } = n;
  const shown = title && P.Para([P.Strong(carried(c, () => il(title, c)))]);
  const label = groupLabel === undefined ? undefined : labelBlock(groupLabel);
  const body = bl(n.children, c);
  const carriers: [string, string][] = [...(groupLabel === undefined ? [] : [['carve-group-label', groupLabel] as [string, string]]), ...titleCarrier(title), ...(shown || label ? freeChecks(n.attrs?.keyValues, OPENING_CHECKS, openingChecks(shown, body[0])) : [])];
  return P.Div(P.attr(n.attrs?.id, classes, [...(n.attrs?.keyValues ?? []), ...carriers]), [...(shown ? [shown] : []), ...(label ? [label] : []), ...body]);
}
// One Space per space and a SoftBreak per newline; tabs stay in Str, so commentText reads the value back.
const commentInlines = (s: string): P.Inline[] => s.split(/(\n| )/u).filter(Boolean).map(x => x === ' ' ? P.Space : x === '\n' ? P.SoftBreak : P.Str(x));
// Pandoc's docx reader and writer name the revision time `date`; Carve names it `datetime` (carve#6788).
const hasRevisionKeys = (a?: Attrs): boolean => Boolean(a?.keyValues?.some(([key]) => key === 'author' || key === 'datetime'));
const toPandocRevision = (kvs: [string, string][] = []): [string, string][] => kvs.map(([key, value]) => [key === 'datetime' ? 'date' : key, value]);
const fromPandocRevision = (kvs: [string, string][]): [string, string][] => kvs.map(([key, value]) => [key === 'date' ? 'datetime' : key, value]);
const bareJson = (value: unknown): string => JSON.stringify(value, (key, item) => key === 'pos' || key === 'segments' ? undefined : item);
const inlineAttr = (n: Inline, child: P.Inline): P.Inline => n.attrs ? P.Span(P.attr(n.attrs.id, ['carve-inline-attrs', ...(n.attrs.classes ?? [])], [...(n.attrs.keyValues ?? []), ['carve-inline-type', n.type]]), [child]) : child;
// No class in Carve holds a space, so these two stand only on the bridge's own wrappers.
const blockAttr = (n: Node, block: P.Block): P.Block => n.attrs ? P.Div(P.attr(n.attrs.id, [n.type === 'thematic_break' ? 'carve thematic-break' : 'carve definition-list', ...(n.attrs.classes ?? [])], n.attrs.keyValues), [block]) : block;
/** An empty first part tells the no-break spaces of the author from an indentation. */
const ownIndent = (xs: P.Inline[]): P.Inline[] => xs[0]?.t === 'Str' && String(xs[0].c).startsWith('\u00a0') ? [P.Str(''), ...xs] : xs;
type TableComment = { section?: 'head' | 'foot' | number; at: number; comment: CommentNode };
/** The comments between rows and between sections, each with its position in the children around it. */
function tableComments(x: TableNode, heads: { children: Node[] }[], bodies: { children: Node[] }[], feet: { children: Node[] }[]): [string, string][] {
  const found = (nodes: Node[], section?: TableComment['section']): TableComment[] => nodes.flatMap((node, at) => node.type === 'comment' ? [{ ...(section === undefined ? {} : { section }), at, comment: node }] : []);
  const comments = [...heads.flatMap(n => found(n.children, 'head')), ...bodies.flatMap((n, index) => found(n.children, index)), ...feet.flatMap(n => found(n.children, 'foot')), ...found(x.children)];
  return comments.length ? [['carve-table-comments', bareJson(comments)]] : [];
}
function cell(x: TableCellNode, c: Context, headerSection: boolean): P.PCell { return { attr: P.attr(x.attrs?.id, x.attrs?.classes, [...(x.attrs?.keyValues ?? []), ...(x.span ? [['carve-span', x.span] as [string, string]] : []), ...(x.scope ? [['carve-scope', x.scope] as [string, string]] : []), ...(x.valign ? [['carve-valign', x.valign] as [string, string]] : []), ...(x.headerIds ? [['carve-header-ids', JSON.stringify(x.headerIds)] as [string, string]] : []), ...(x.header !== headerSection ? [['carve-header', x.header ? '1' : '0'] as [string, string]] : [])]), align: alignment(x.align), rowSpan: x.rowspan ?? 1, colSpan: x.colspan ?? 1, blocks: x.children.flatMap(n => n.type === 'cell_paragraph' ? [P.Plain(il(n.children, c))] : emit(n, c)) }; }
function rows(xs: (TableRowNode | { type: 'comment' })[], c: Context, headerSection = false): P.PRow[] { return xs.flatMap(x => {
  if (x.type !== 'table_row') return [];
  const covered = x.children.flatMap((cell, index) => cell.span ? [{ index, cell: JSON.parse(JSON.stringify(cell, (key, value) => key === 'pos' || key === 'segments' ? undefined : value)) }] : []);
  const extras: [string, string][] = covered.length ? [['carve-covered-cells', JSON.stringify(covered)]] : [];
  return [P.row(x.children.filter(y => y.span === undefined).map(y => cell(y, c, headerSection)), P.attr(x.attrs?.id, x.attrs?.classes, [...(x.attrs?.keyValues ?? []), ...extras]))];
}); }
function table(x: TableNode, c: Context, title?: P.Block[]): P.Block {
  const heads = x.children.filter(n => n.type === 'table_head');
  const bodies = x.children.filter(n => n.type === 'table_body');
  const feet = x.children.filter(n => n.type === 'table_foot');
  for (const section of x.children) {
    if (section.type !== 'table_head' && section.type !== 'table_body' && section.type !== 'table_foot') continue;
    const sectionRows = section.children.filter(n => n.type === 'table_row');
    sectionRows.forEach((row, rowIndex) => row.children.forEach((cell, colIndex) => {
      if ((cell.rowspan ?? 1) > sectionRows.length - rowIndex) c.warnings.push(`table_cell: rowspan crosses ${section.type} boundary at row ${rowIndex + 1}, col ${colIndex + 1}`);
    }));
  }
  const columnFacts = x.columns.some(n => n.resolvedAlign !== undefined || n.valign !== undefined || n.resolvedValign !== undefined) ? [['carve-columns', JSON.stringify(x.columns.map(n => ({ align: n.align, width: n.width, valign: n.valign, resolvedValign: n.resolvedValign })))] as [string, string]] : [];
  // Notes and citations count in source order: the caption follows the rows, the title of a list table precedes them.
  const head = heads.flatMap(n => rows(n.children, c, true));
  const body = bodies.map(n => ({ attr: attr(n.attrs), rowHeadColumns: n.rowHeadColumns, headRows: [], bodyRows: rows(n.children.filter(y => y.type === 'table_row'), c) }));
  const foot = feet.flatMap(n => rows(n.children, c));
  const caption = title ?? cap(x.caption, c);
  const out = P.Table(P.attr(x.attrs?.id, x.attrs?.classes, [...(x.attrs?.keyValues ?? []), ...columnFacts, ...tableComments(x, heads, bodies, feet), ...captionCarrier(x.caption)]), caption, x.columns.map(n => alignment(n.resolvedAlign ?? n.align)), head, body, foot, shortCaption(x.caption?.short, c), x.columns.map(n => n.width ?? null), attr(heads[0]?.attrs), attr(feet[0]?.attrs));
  return withCaptionCheck(out, x.caption);
}
/** Pandoc numbers a citation in running text like a note of its own; one inside a note has the number of that note. */
const citeNote = (c: Context): number => c.noteDepth > 0 ? c.noteCount + 1 : ++c.noteCount;
type DivNode = Extract<Block, { type: 'div' }>;
const sameTree = (a: Block, b: Block): boolean => { const [x, y] = [a, b].map((node): DocumentNode => ({ type: 'document', astVersion: AST_VERSION, children: [node] })); return treesEqual(x!, y!); };
/** A filter may copy a table, and a node id must stay unique. */
const withoutIds = (node: Node): string => JSON.stringify(node, function (this: object, key, item) { return key === 'pos' || key === 'segments' || (key === 'id' && 'type' in this) ? undefined : item; });
/** A list table is a Pandoc Table. A div the bridge would spell differently rides along, with a checksum of the table it stands for. */
function divTable(n: DivNode, c: Context): P.Block | undefined {
  const converted = listTableToTable(n);
  if (!converted) return undefined;
  const out = table(converted, c, cap(converted.caption, c)) as P.PandocNode;
  const attrs = (out.c as any[])[0] as P.Attr;
  // The native caption holds the whole title, and a carrier would undo the edit of a filter.
  const own = converted.attrs?.keyValues?.length ?? 0;
  attrs[2] = attrs[2].filter(([key], at) => at < own || (key !== 'carve-caption' && key !== 'carve-caption-check'));
  const back = importTable(out.c as any[], []);
  const same = sameTree(tableToListTable(back, []), n);
  // A table with block cells has no other spelling, so it needs no carrier.
  if (!same || !needsListTable(back)) attrs[2].push(['carve-list-table', same ? '{"canonical":true}' : `{"checksum":${checksum(bareJson(back))},"div":${withoutIds(n)}}`]);
  return out as P.Block;
}
/** The div a `carve-list-table` carrier names; a table that a filter changed is spelled anew. */
function importListTable(c: any[], warnings: string[]): Block {
  const [id, classes, keyValues] = c[0] as P.Attr;
  const at = keyValues.map(([key]) => key).lastIndexOf('carve-list-table');
  let saved: { canonical?: boolean; checksum?: number; div?: DivNode } | null | undefined;
  try { saved = at < 0 ? undefined : JSON.parse(keyValues[at]![1]); } catch { /* an author's own attribute of this name */ }
  if (saved?.canonical !== true && (typeof saved?.checksum !== 'number' || saved.div?.type !== 'div')) return importTable(c, warnings);
  const back = importTable([[id, classes, keyValues.filter((_, index) => index !== at)], ...c.slice(1)], warnings);
  if (saved.div && saved.checksum === checksum(bareJson(back))) return saved.div;
  // The tree keeps what a filter added and the div cannot hold.
  const lost: string[] = [];
  const div = tableToListTable(back, lost);
  return lost.length || captionHasLines(back) ? back : div;
}
function noteOf(blocks: () => P.Block[], c: Context): P.Inline {
  if (c.noteDepth > 0) c.warnings.push('footnote: some Pandoc writers drop a note inside a note');
  const { keepSpaces } = c;
  c.keepSpaces = false;
  c.noteDepth++;
  const note = P.Note(blocks());
  c.noteDepth--;
  c.keepSpaces = keepSpaces;
  return note;
}
const WITHOUT_ATTRS = new Set(['document', 'text', 'soft_break', 'hard_break', 'non_breaking_space', 'smart_punctuation', 'abbreviation', 'mention', 'tag', 'raw_inline', 'citation_group', 'comment', 'raw_block', 'include', 'definition_term', 'definition_description', 'line']);
function reportAttrs(n: Node, c: Context): void { if (n.attrs && !c.carried && WITHOUT_ATTRS.has(n.type)) c.warnings.push(`${n.type}: attributes have no Pandoc slot`); }
/** Every public 0.2 node has an explicit case; a new type is a compiler error. */
function emit(n: Node, c: Context): P.PandocNode[] {
  if ('value' in n && typeof n.value === 'string' && BIDI_CONTROL_RE.test(n.value)) c.warnings.push(`${n.type}: bidi control stripped`);
  BIDI_CONTROL_RE.lastIndex = 0;
  for (const [key, value] of n.attrs?.keyValues ?? []) {
    if (isDangerousAttrName(key)) c.warnings.push(`${n.type}: unsafe attribute name ${key} removed`);
    else if (renderedAttrValue(key, value) !== value) c.warnings.push(`${n.type}: unsafe attribute value ${key} blanked`);
  }
  if (((n.lang !== undefined || n.dir !== undefined) && !['span', 'paragraph', 'line_block'].includes(n.type)) || n.data !== undefined || (n.metadata !== undefined && n.type !== 'document')) c.warnings.push(`${n.type}: language, direction, data, or metadata may not survive Pandoc JSON`);
  if (n.type === 'image') {
    const resourceEmitted = n.resourceId !== undefined && n.src === n.resourceId && c.bundleIds?.has(n.resourceId) === true;
    if (resourceEmitted && n.resourceId !== undefined) c.emittedBundleIds.add(n.resourceId);
    if (n.decorative !== undefined || (n.resourceId !== undefined && !resourceEmitted) || n.targetKind !== undefined) c.warnings.push('image: decorative, resource, or target kind field has no Pandoc slot');
  }
  if (n.type === 'link' && n.targetKind !== undefined) c.warnings.push('link: target kind has no Pandoc slot');
  if (n.type === 'div') { const asTable = divTable(n, c); if (asTable) return [asTable]; }
  if ((n.type === 'div' || n.type === 'admonition' || n.type === 'directive' || n.type === 'code_block') && n.title !== undefined) c.warnings.push(`${n.type}: title uses a bridge-specific Pandoc attribute`);
  if (n.type === 'document' && n.extensions !== undefined) c.warnings.push('document: extensions and resource manifest have no Pandoc slot');
  // C2-A: a caption sits in the slot of its block; Pandoc carries it as a Figure around that block.
  if ((n.type === 'paragraph' || n.type === 'block_quote' || n.type === 'code_block' || n.type === 'include') && n.caption) {
    const { caption, attrs: figureAttrs, ...inner } = n;
    return [withCaptionCheck(P.Figure(P.attr(figureAttrs?.id, figureAttrs?.classes, [...(figureAttrs?.keyValues ?? []), ...captionCarrier(caption)]), cap(caption, c), emit(inner as Node, c), shortCaption(caption.short, c)), caption)];
  }
  reportAttrs(n, c);
  switch (n.type) {
    case 'document': return n.children.flatMap(x => emit(x, c));
    case 'text': return c.keepSpaces ? spacedWords(n.value) : words(n.value);
    case 'soft_break': return [P.SoftBreak];
    case 'hard_break': return [P.LineBreak];
    case 'non_breaking_space': return [P.Str('\u00a0')];
    case 'emphasis': return [inlineAttr(n, P.Emph(il(n.children, c)))];
    case 'strong': return [inlineAttr(n, P.Strong(il(n.children, c)))];
    case 'underline': return [inlineAttr(n, P.Underline(il(n.children, c)))];
    case 'strike': return [inlineAttr(n, P.Strikeout(il(n.children, c)))];
    case 'subscript': return [inlineAttr(n, P.Subscript(il(n.children, c)))];
    case 'superscript': return [inlineAttr(n, P.Superscript(il(n.children, c)))];
    case 'small_caps': return [inlineAttr(n, P.SmallCaps(il(n.children, c)))];
    case 'span': {
      const attrs = languageAttr(n);
      if (!attrs[1].includes('smallcaps')) return [P.Span(attrs, il(n.children, c))];
      const caps = P.SmallCaps(il(n.children, c));
      return [!attrs[0] && attrs[1].length === 1 && !attrs[2].length ? caps : P.Span(attrs, [caps])];
    }
    case 'highlight': return [P.Span(P.attr(n.attrs?.id, ['mark', ...(n.attrs?.classes ?? [])], n.attrs?.keyValues), il(n.children, c))];
    case 'delete': if (hasRevisionKeys(n.attrs)) return [P.Span(P.attr(n.attrs?.id, ['deletion', ...(n.attrs?.classes ?? [])], toPandocRevision(n.attrs?.keyValues)), il(n.children, c))]; return [P.Span(P.attr(n.attrs?.id, ['carve-delete', ...(n.attrs?.classes ?? [])], n.attrs?.keyValues), il(n.children, c))];
    case 'insert': if (hasRevisionKeys(n.attrs)) return [P.Span(P.attr(n.attrs?.id, ['insertion', ...(n.attrs?.classes ?? [])], toPandocRevision(n.attrs?.keyValues)), il(n.children, c))]; return [P.Span(P.attr(n.attrs?.id, ['carve-insert', ...(n.attrs?.classes ?? [])], n.attrs?.keyValues), il(n.children, c))];
    case 'code': return [P.Code(attr(n.attrs), stripBidi(n.value))];
    case 'literal_inline': return [P.Span(P.attr(n.attrs?.id, ['carve-literal', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['value', JSON.stringify(stripBidi(n.value))]]), literalInlines(n.value))];
    case 'math': return [inlineAttr(n, n.display ? P.MathDisplay(stripBidi(n.value)) : P.MathInline(stripBidi(n.value)))];
    case 'raw_inline': return [P.RawInline(n.format, n.value)];
    case 'smart_punctuation': return [P.Span(P.attr('', ['carve-smart'], [['kind', n.kind], ['source', n.source], ...(n.glyph ? [['glyph', n.glyph] as [string, string]] : [])]), words(n.glyph ?? n.source))];
    case 'link': { const target = n.href ?? (n.key ? c.links.get(n.key)?.[0] : undefined); if (target === undefined) c.warnings.push('link: unresolved reference'); if (n.children.some(child => child.type === 'link' || child.type === 'autolink')) c.warnings.push('link: nested link flattened in Pandoc output'); return [P.Link(P.attr(n.attrs?.id, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ...(n.key ? [['carve-key', n.key], ['carve-form', n.refForm ?? 'full']] as [string, string][] : []), ...(n.href === undefined ? [['carve-unresolved', '1'] as [string, string]] : []), ...(n.tooltip === '' ? [['carve-empty-tooltip', '1'] as [string, string]] : [])]), il(flattenNestedLinks(n.children, c.links), c), [safeTarget(target ?? '', c), n.tooltip ?? ''])]; }
    case 'image': { const target = n.src ?? (n.key ? c.links.get(n.key)?.[0] : undefined); if (target === undefined) c.warnings.push('image: unresolved reference'); return [P.Image(P.attr(n.attrs?.id, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ...(n.key ? [['carve-key', n.key], ['carve-form', n.refForm ?? 'full']] as [string, string][] : []), ...(n.longDescription ? [['carve-long-description', JSON.stringify(n.longDescription)] as [string, string]] : []), ...(n.src === undefined ? [['carve-unresolved', '1'] as [string, string]] : []), ...(n.tooltip === '' ? [['carve-empty-tooltip', '1'] as [string, string]] : [])]), words(n.alt ?? ''), [safeTarget(target ?? '', c), n.tooltip ?? ''])]; }
    case 'autolink': return [P.Link(P.attr(n.attrs?.id, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ['carve-autolink', '1']]), words(n.text ?? n.href), [safeTarget(n.href, c), ''])];
    case 'xref': { const label = c.targets.get(n.href?.slice(1) ?? n.key) ?? c.targets.get(n.key); if (!label) c.warnings.push(`xref: unresolved target ${n.key}`); return [P.Link(P.attr(n.attrs?.id, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ['carve-xref', '1'], ['carve-key', n.key], ['carve-namespace', n.namespace], ...(n.href === undefined ? [['carve-unresolved', '1'] as [string, string]] : []), ...(n.display ? [['carve-display-form', n.display] as [string, string]] : [])]), label ?? words(n.key), [n.href ?? `#${n.key}`, ''])]; }
    case 'footnote_ref': { if (c.activeNotes.has(n.key)) { c.warnings.push(`footnote ${n.key}: cyclic reference omitted from Pandoc Note`); return []; } if (!c.notes.has(n.key)) c.warnings.push(`footnote ${n.key}: no definition`); else if (c.citedNotes.has(n.key)) c.warnings.push(`footnote ${n.key}: a second reference becomes a second note`); c.citedNotes.add(n.key); c.activeNotes.add(n.key); const note = noteOf(() => carried(c, () => bl(c.notes.get(n.key) ?? [], c)), c); c.activeNotes.delete(n.key); c.noteCount++; return [P.Span(P.attr(n.attrs?.id, ['carve-footnote-ref', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['key', n.key], ...(c.notes.has(n.key) ? freeChecks(n.attrs?.keyValues, NOTE_CHECKS, [['carve-note-check', shownChecksum(note.c)]]) : [])]), [note])]; }
    case 'inline_footnote': { const note = noteOf(() => [P.Para(il(n.children, c))], c); c.noteCount++; return [inlineAttr(n, note)]; }
    case 'abbreviation': return [P.Span(P.attr('', ['carve-abbreviation'], [['key', n.key], ['expansion', n.expansion ?? '']]), words(n.key))];
    case 'mention': return [P.Span(P.attr('', ['carve-mention'], [['target', n.target], ['kind', n.kind]]), words(n.label ?? `@${n.target}`))];
    case 'tag': return [P.Span(P.attr('', ['carve-tag'], [['name', n.name]]), words(`#${n.name}`))];
    case 'symbol': c.warnings.push('symbol: no Pandoc equivalent'); return [P.Span(P.attr(n.attrs?.id, ['carve-symbol', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['name', n.name]]), words(`:${n.name}:`))];
    case 'ruby_pair': return [...il(n.base, c), ...il(n.annotation, c)];
    case 'ruby': c.warnings.push('ruby: no Pandoc equivalent'); return [P.Span(P.attr(n.attrs?.id, ['carve-ruby', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['carve-pairs', JSON.stringify(n.pairs, (key, value) => key === 'pos' || key === 'segments' ? undefined : value)]]), n.pairs.flatMap(p => words(`${p.base.map(x => x.type === 'text' ? x.value : '').join('')}(${p.annotation.map(x => x.type === 'text' ? x.value : '').join('')})`)))];
    case 'citation_group': { const note = citeNote(c); return [P.Cite(n.children.map(x => {
      const label = x.locator?.label;
      if (label) c.warnings.push(`citation @${x.key}: typed locator (${label}) is flattened into the Pandoc suffix`);
      const shortLabel = label === 'page' ? 'p.' : label === 'pages' ? 'pp.' : label === 'chapter' ? 'chap.' : label;
      const locator = x.locator ? [P.Str(','), P.Space, ...(shortLabel ? words(`${shortLabel} `) : []), ...il(x.locator.children, c)] : [];
      return P.citation(x.key, x.mode === 'suppress-author' ? 'SuppressAuthor' : x.mode === 'author-in-text' ? 'AuthorInText' : 'NormalCitation', il(x.prefix ?? [], c), [...locator, ...il(x.suffix ?? [], c)], note);
    }), words(n.raw))]; }
    case 'inline_extension': {
      const cite = n.name === 'cite' ? citeRecords(n, words) : undefined;
      if (cite) {
        const note = citeNote(c);
        for (const record of cite.records) record.citationNoteNum = note;
        const bare = P.Cite(cite.records, words(cite.source));
        const [back] = importInline(bare, []);
        if (!cite.text.includes('\n') && back?.type === 'citation_group' && JSON.stringify(citeFromGroup(back)) === JSON.stringify(citePlain(n))) return [bare];
        return [P.Span(P.attr(n.attrs?.id, ['carve-extension', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['name', n.name], ['carve-cite', cite.text]]), [P.Cite(cite.records, words(cite.source))])];
      }
      c.warnings.push(`inline_extension: ${n.name} uses fallback`); return [P.Span(P.attr(n.attrs?.id, ['carve-extension', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['name', n.name]]), il(n.fallback ?? n.children, c))];
    }
    // Pandoc's docx writer drops a comment-start without an author.
    case 'critic_comment': { if (!n.attrs?.keyValues?.some(([key]) => key === 'author')) return [inlineAttr(n, P.RawInline('carve-critic-comment', n.value))]; const id = String(c.commentCount++); return [P.Span(P.attr(n.attrs.id, ['comment-start', ...(n.attrs.classes ?? [])], [['comment-id', id], ...toPandocRevision(n.attrs.keyValues)]), commentInlines(n.value)), P.Span(P.attr('', ['comment-end'], [['comment-id', id]]), [])]; }
    case 'comment': return n.form === 'braced' ? [P.RawInline('carve-comment', n.value)] : [P.RawBlock(`carve-comment-${n.form}`, n.value)];
    case 'caption_number': return words(String(n.n ?? '#'));
    case 'paragraph': { const para = P.Para(il(n.children, c)); return n.attrs || n.role || n.lang || n.dir ? [P.Div(P.attr(n.attrs?.id, ['carve-paragraph', ...(n.attrs?.classes ?? [])], [...(languageAttr(n)[2]), ...(n.role === 'image' ? [['carve-block-image', '1'] as [string, string]] : []), ...(n.role === 'math' ? [['carve-block-math', '1'] as [string, string]] : [])]), [para])] : [para]; }
    case 'heading': return [P.Header(n.level, P.attr(n.attrs?.id ?? n.generatedId, n.attrs?.classes, [...(n.attrs?.keyValues ?? []), ...(n.generatedId && !n.attrs?.id ? [['carve-generated-id', '1'] as [string, string]] : [])]), il(n.children, c))];
    case 'thematic_break': if (n.attrs?.classes?.includes('page-break')) return [P.Div(P.attr(n.attrs.id, ['carve-page-break', ...n.attrs.classes.filter(x => x !== 'page-break')], n.attrs.keyValues), [P.HorizontalRule])]; return [blockAttr(n, P.HorizontalRule)];
    case 'block_quote': return n.attrs ? [P.Div(P.attr(n.attrs.id, ['carve-block-quote', ...(n.attrs.classes ?? [])], n.attrs.keyValues), [P.BlockQuote(bl(n.children, c))])] : [P.BlockQuote(bl(n.children, c))];
    case 'code_block': return [P.CodeBlock(P.attr(n.attrs?.id, [...(n.syntax ? [n.syntax] : []), ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ...(!n.syntax && n.attrs?.classes?.length ? [['carve-no-syntax', '1'] as [string, string]] : []), ...(n.groupLabel ? [['carve-group-label', n.groupLabel] as [string, string]] : []), ...titleCarrier(n.title)]), stripBidi(n.value))];
    case 'raw_block': return [P.RawBlock(n.format, n.value)];
    case 'div': return [titledDiv(n, n.attrs?.classes ?? [], c)];
    case 'section': return [P.Div(P.attr(n.attrs?.id, ['carve-section', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ...(n.level ? [['carve-section-level', String(n.level)] as [string, string]] : [])]), bl(n.children, c))];
    case 'admonition': return [titledDiv(n, ['carve-admonition', n.kind, ...(n.attrs?.classes ?? [])], c)];
    case 'directive': return [titledDiv(n, ['carve-directive', n.kind, ...(n.attrs?.classes ?? [])], c)];
    case 'block_extension': c.warnings.push(`block_extension: ${n.name} uses fallback`); return [P.Div(P.attr('', ['carve-extension'], [['name', n.name]]), bl(n.fallback, c))];
    case 'leaf_extension': c.warnings.push(`leaf_extension: ${n.name} uses its label`); return [P.Div(P.attr(n.attrs?.id, ['carve-extension', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ['name', n.name]]), n.children.length ? [P.Para(il(n.children, c))] : [])];
    case 'snippet_definition': return [];
    case 'snippet_use': { const use = [P.Str('{{'), P.Space, P.Str(`$${n.name}`), P.Space, P.Str('}}')]; return n.mode === 'block' ? [P.Para(use)] : use; }
    case 'include': if (n.children !== undefined) return bl(expanded(n.children, c), c); c.warnings.push('include: unresolved'); return [P.Div(P.attr('', ['carve-include'], [['path', n.path], ...(n.section ? [['section', n.section] as [string, string]] : []), ...(n.options ? [['options', JSON.stringify(n.options)] as [string, string]] : []), ...(n.invalid ? [['invalid', JSON.stringify(n.invalid)] as [string, string]] : [])]), [])];
    case 'figure_group': return [withCaptionCheck(P.Figure(P.attr(n.attrs?.id, ['carve-figure-group', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ...captionCarrier(n.caption)]), cap(n.caption, c), bl(n.children, c), shortCaption(n.caption?.short, c)), n.caption)];
    case 'line_block': { c.keepSpaces = true; const block = P.LineBlock(n.children.map(x => {
      reportAttrs(x, c);
      if (x.type === 'comment') return [P.RawInline(`carve-comment-${x.form}`, x.value)];
      const [first, ...rest] = x.children;
      if (first?.type !== 'text') return ownIndent(il(x.children, c));
      const indent = first.value.match(/^ */u)?.[0].length ?? 0;
      if (!indent) return ownIndent(il(x.children, c));
      reportAttrs(first, c);
      const text = stripBidi(first.value.slice(indent));
      const [head, ...tail] = text.includes('  ') ? spacedWords(text) : [P.Str(text)];
      const lead = '\u00a0'.repeat(indent);
      return [...(text.startsWith('\u00a0') ? [P.Str(lead), P.Str(String(head?.c ?? ''))] : [P.Str(lead + String(head?.c ?? ''))]), ...tail, ...il(rest, c)];
    })); c.keepSpaces = false; return n.attrs || n.lang || n.dir ? [P.Div(P.attr(n.attrs?.id, ['carve-line-block', ...(n.attrs?.classes ?? [])], languageAttr(n)[2]), [block])] : [block]; }
    case 'list': {
      const items = n.children.map(item => {
        const content = bl(item.children, c).map(block => n.spacing === 'tight' && block.t === 'Para' ? P.Plain(block.c as P.Inline[]) : block);
        const marker = item.task
          ? P.Span(P.attr(item.attrs?.id, ['carve-task', ...(item.attrs?.classes ?? [])], [...(item.attrs?.keyValues ?? []), ['mark', item.task.mark]]), [])
          : item.attrs ? P.Span(P.attr(item.attrs.id, ['carve-list-item', ...(item.attrs.classes ?? [])], item.attrs.keyValues), []) : null;
        if (marker) {
          const prefix: P.Inline[] = item.task ? [P.Str(item.task.mark === 'x' ? '☒' : '☐'), P.Space, marker] : [marker];
          if (content[0]?.t === 'Para' || content[0]?.t === 'Plain') content[0] = { ...content[0], c: [...prefix, ...content[0].c as P.Inline[]] };
          else content.unshift(P.Plain(prefix));
        }
        return content;
      });
      const list = n.marker.kind === 'bullet' ? P.BulletList(items) : P.OrderedList(n.marker.start ?? 1, n.marker.style === 'a' ? 'LowerAlpha' : n.marker.style === 'A' ? 'UpperAlpha' : n.marker.style === 'i' ? 'LowerRoman' : n.marker.style === 'I' ? 'UpperRoman' : n.attrs?.keyValues?.some(([key, value]) => key === 'carve-example' && value === '1') ? 'Example' : 'Decimal', items, n.attrs?.keyValues?.find(([key]) => key === 'carve-example-delimiter')?.[1] as P.ListNumberDelim ?? (n.marker.delimiter === ')' ? 'OneParen' : 'Period'));
      const alternateBullet = n.marker.kind === 'bullet' && n.marker.char !== '-';
      const carriedAttrs = Boolean(n.attrs?.id || n.attrs?.classes?.length || n.attrs?.keyValues?.some(([key]) => key !== 'carve-example' && key !== 'carve-example-delimiter'));
      return carriedAttrs || alternateBullet ? [P.Div(P.attr(n.attrs?.id, ['carve-list', ...(n.attrs?.classes ?? [])], [...(n.attrs?.keyValues ?? []), ...(alternateBullet ? [['marker-char', n.marker.char ?? '-'] as [string, string]] : [])]), [list])] : [list];
    }
    case 'definition_list': { const entries: [P.Inline[], P.Block[][]][] = []; for (const x of n.children) { reportAttrs(x, c); if (x.type === 'definition_term') entries.push([il(x.children, c), []]); if (x.type === 'definition_description' && entries.length) entries[entries.length - 1]![1].push(bl(x.children, c)); } return [blockAttr(n, P.DefinitionList(entries))]; }
    case 'table': return [table(n, c)];
    case 'frontmatter': return [n.attrs ? P.RawBlock('carve-tree', bareJson(n)) : P.RawBlock(`carve-frontmatter:${n.format}`, n.value)];
    case 'footnote': case 'link_reference_definition': case 'abbreviation_def': case 'citation_definition': c.warnings.push(`${n.type}: carried as raw Pandoc JSON block`); return [P.RawBlock('carve-tree', JSON.stringify(n, (key, value) => key === 'pos' || key === 'segments' ? undefined : value))];
    case 'caption': return bl(n.children, c);
    case 'cell_paragraph': return [P.Plain(il(n.children, c))];
    case 'citation': return words(n.key);
    case 'definition_term': return il(n.children, c);
    case 'definition_description': return bl(n.children, c);
    case 'line': return il(n.children, c);
    case 'list_item': return bl(n.children, c);
    case 'table_head': case 'table_body': case 'table_foot': return n.children.flatMap(x => emit(x, c));
    case 'table_row': return n.children.flatMap(x => emit(x, c));
    case 'table_cell': return n.children.flatMap(x => emit(x, c));
    case 'table_column': return [];
    default: return impossible(n);
  }
}
const holdsSnippetUse = (value: unknown): boolean => Array.isArray(value) ? value.some(holdsSnippetUse)
  : value !== null && typeof value === 'object' && ((value as Node).type === 'snippet_use' || Object.values(value).some(holdsSnippetUse));
/** A tree with published heading ids is taken as it is: new ids would miss the links written for them. */
function isResolved(ast: DocumentNode): boolean {
  if (ast.stages?.includes('referenceResolution')) return true;
  const pending: unknown[] = [ast.children];
  while (pending.length) {
    const item = pending.pop();
    if (item === null || typeof item !== 'object') continue;
    if ((item as Node).type === 'heading' && (item as Extract<Block, { type: 'heading' }>).generatedId !== undefined) return true;
    for (const child of Object.values(item)) pending.push(child);
  }
  return false;
}
/**
 * Heading ids, reference targets and span counts are results a supplied tree may leave out; the render view has them.
 * C2-N-091: the copy of a snippet use exists only in that view, which a document transform receives.
 */
function resolvedView(ast: DocumentNode, warnings: string[]): DocumentNode {
  if (!holdsSnippetUse(ast)) return isResolved(ast) ? ast : renderView(ast);
  let view = ast;
  const { diagnostics } = renderWithDocumentTransforms(ast, [{ name: 'pandoc-carve-render-view', transform: tree => (view = tree) }]);
  for (const entry of diagnostics) if (entry.code.startsWith('snippet-')) warnings.push(`${entry.code}: ${entry.message}`);
  return view;
}
type Metadata = NonNullable<DocumentNode['metadata']>;
type MetadataValue = NonNullable<Metadata['fields']>[string];
function metaValue(x: MetadataValue, c: Context): P.MetaValue {
  switch (x.kind) {
    case 'string': case 'number': return P.MetaString(String(x.value));
    case 'boolean': return P.MetaBool(x.value);
    case 'inlines': return P.MetaInlines(il(x.value, c));
    case 'blocks': return P.MetaBlocks(bl(x.value, c));
    case 'list': return P.MetaList(x.value.map(item => metaValue(item, c)));
    case 'map': return P.MetaMap(Object.fromEntries(Object.entries(x.value).map(([key, item]) => [key, metaValue(item, c)])));
  }
}
const TYPED_FIELDS = 'carve-typed-fields';
const TYPED_KEYS = ['title', 'subtitle', 'authors', 'date', 'bibliography', 'abstract', 'keywords'] as const;
const metaKey = (key: string): string => key === 'authors' ? 'author' : key === 'bibliography' ? 'carve-bibliography' : key;
function frontmatterMeta(format: string, value: string, warnings: string[]): P.PandocDoc['meta'] {
  if (format === 'yaml') return frontmatterToMeta(value, source => carveAstToPandoc(parse(source)).doc.blocks, message => warnings.push(message));
  warnings.push(`frontmatter: format "${format}" not supported as Pandoc metadata`);
  return {};
}
export function carveAstToPandoc(input: DocumentNode | string, options: { bundleIds?: ReadonlySet<string> } = {}): Result {
  const tree: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  validateTree(tree);
  return convertValidatedTree(tree, true, options);
}
/** Internal source path: the parser does not create host-supplied node identities. */
export function carveParsedAstToPandoc(tree: DocumentNode): Result {
  validateTree(tree);
  return convertValidatedTree(tree, false);
}
function convertValidatedTree(tree: DocumentNode, checkHostIdentity: boolean, options: { bundleIds?: ReadonlySet<string> } = {}): Result {
  const warnings: string[] = [];
  if (checkHostIdentity && hasNodeIdentity(tree)) warnings.push('node identity: host-supplied AST node ids have no Pandoc representation');
  const ast = markAuthored(resolvedView(tree, warnings));
  const c: Context = { warnings, notes: new Map(), activeNotes: new Set(), links: new Map(), targets: new Map(), noteCount: 0, noteDepth: 0, citedNotes: new Set(), commentCount: 0, emittedBundleIds: new Set(), ...options };
  const flat = (xs: Node[]): Node[] => xs.flatMap(x => x.type === 'include' && x.children !== undefined ? flat(x.children) : [x]);
  const top = flat(ast.children) as typeof ast.children;
  const topNodes = new Set<Node>(top);
  for (const x of top) { if (x.type === 'footnote' && !c.notes.has(x.key)) c.notes.set(x.key, x.children); if (x.type === 'link_reference_definition') c.links.set(x.key, [x.href, x.tooltip ?? '']); }
  // C2-A-039: the first node with an id gets the reference, a heading before a caption.
  const target = (id: string | undefined, label: P.Inline[]): void => { if (id && !c.targets.has(id)) c.targets.set(id, label); };
  const targets = xrefTargets(ast.children);
  // A caption without a number is no target, so it only names an id nothing else has.
  const unnumbered: [string, P.Inline[]][] = [];
  const captioned = (node: Node, numbered: boolean, label: string): void => {
    if (!node.attrs?.id) return;
    if (numbered) target(node.attrs.id, words(label));
    else if (topNodes.has(node)) unnumbered.push([node.attrs.id, words(label)]);
  };
  for (const x of targets) if (x.type === 'heading') target(x.attrs?.id ?? x.generatedId, words(headingText(x.children).trimEnd()));
  for (const x of targets) {
    if ((x.type === 'paragraph' || x.type === 'block_quote' || x.type === 'code_block' || x.type === 'include' || x.type === 'table') && x.caption && x.attrs?.id) {
      const mark = captionMark(x.caption);
      captioned(x, mark !== undefined && mark.number !== '#', mark ? mark.label : x.attrs.id);
    }
    if (x.type === 'figure_group') {
      const mark = captionMark(x.caption);
      captioned(x, mark !== undefined && mark.number !== '#', mark ? mark.label : x.attrs?.id ?? '');
      // Only a table or a captioned block takes a letter, and a group inside counts for itself.
      x.children.filter(panel => panel.type === 'table' || (panel.type !== 'figure_group' && (('caption' in panel && panel.caption) || isCaptionedFence(panel)))).forEach((panel, index) => {
        // The wrapper of an extension is written without its id.
        if (mark && panel.type !== 'block_extension') target(panel.attrs?.id, words(`${mark.label}${String.fromCharCode(97 + index)}`));
      });
    }
  }
  for (const [id, label] of unnumbered) target(id, label);
  const metadata = ast.metadata;
  const frontmatter = ast.children[0]?.type === 'frontmatter' ? ast.children[0] : undefined;
  const taken = new Set(TYPED_KEYS.filter(key => metadata?.[key]).map(metaKey));
  const custom = Object.entries(metadata?.fields ?? {}).filter(([key]) => !taken.has(key) && !key.startsWith('carve-'));
  for (const key of Object.keys(metadata?.fields ?? {})) if (key.startsWith('carve-')) warnings.push(`metadata ${key}: the name is reserved for the bridge`);
  // `fromEntries` keeps a field named `__proto__`, which an assignment drops.
  const meta: P.PandocDoc['meta'] = Object.fromEntries([
    ...Object.entries(frontmatter ? frontmatterMeta(frontmatter.format, frontmatter.value, warnings) : {}),
    ...custom.map(([key, value]): [string, P.MetaValue] => [key, metaValue(value, c)]),
  ]);
  if (metadata?.title) meta.title = { t: 'MetaInlines', c: il(metadata.title, c) };
  if (metadata?.subtitle) meta.subtitle = { t: 'MetaInlines', c: il(metadata.subtitle, c) };
  if (metadata?.authors) meta.author = { t: 'MetaList', c: metadata.authors.map(author => ({ t: 'MetaInlines', c: words(author) })) };
  if (metadata?.date) meta.date = { t: 'MetaString', c: metadata.date };
  if (metadata?.bibliography) meta['carve-bibliography'] = { t: 'MetaString', c: JSON.stringify(metadata.bibliography) };
  if (metadata?.abstract) meta.abstract = P.MetaBlocks(bl(metadata.abstract, c));
  if (metadata?.keywords) meta.keywords = P.MetaList(metadata.keywords.map(keyword => P.MetaInlines(words(keyword))));
  for (const key of ['headers', 'footers'] as const) if (metadata?.[key]?.length) warnings.push(`metadata ${key}: no Pandoc slot`);
  // The frontmatter block comes back as it is, so the import takes only these fields from the metadata.
  if (frontmatter && metadata) meta[TYPED_FIELDS] = { t: 'MetaString', c: [...Object.keys(metadata), ...custom.map(([key]) => `=${key.replace(/[% ]/gu, encodeURIComponent)}`)].join(' ') };
  const blocks = emit(ast, c);
  if (ast.resources?.some(resource => !c.bundleIds?.has(resource.id) || !c.emittedBundleIds.has(resource.id))) warnings.push('document: extensions and resource manifest have no Pandoc slot');
  return { doc: { 'pandoc-api-version': [...P.PANDOC_API_VERSION], meta, blocks }, warnings: c.warnings };
}
export const carveToCarveAst = (source: string): DocumentNode => parse(source);
export const carveToPandoc = (source: string): Result => carveParsedAstToPandoc(parse(source));
export const carveToPandocJson = (source: string): string => JSON.stringify(carveToPandoc(source).doc);

const importAttr = (a: unknown): Attrs | undefined => {
  if (!Array.isArray(a)) return undefined;
  const [id, classes, keyValues] = a as P.Attr;
  return id || classes.length || keyValues.length ? { ...(id ? { id } : {}), ...(classes.length ? { classes } : {}), ...(keyValues.length ? { keyValues } : {}) } : undefined;
};
const refForm = (value: string | undefined): 'full' | 'collapsed' | 'shortcut' => value === 'collapsed' || value === 'shortcut' ? value : 'full';
const readTitle = (value: string | undefined): Inline[] | undefined => { if (value === undefined) return undefined; try { const parsed: unknown = JSON.parse(value); return Array.isArray(parsed) ? parsed as Inline[] : undefined; } catch { return undefined; } };
const readCaption = (value: string | undefined): CaptionNode | undefined => { if (value === undefined) return undefined; try { const parsed: unknown = JSON.parse(value); return parsed && typeof parsed === 'object' && 'type' in parsed && parsed.type === 'caption' ? parsed as CaptionNode : undefined; } catch { return undefined; } };
// The name shape of a leaf or inline extension (C2-I-094).
const EXTENSION_NAME = /^(?=[A-Za-z_])[A-Za-z0-9_-]*[A-Za-z0-9]$/u;
const withAttr = <T extends Node>(node: T, a: unknown): T => { const attrs = importAttr(a); return attrs ? { ...node, attrs } : node; };
// The 0.2 example corpus contains 200 nested superscripts. Each inline adds
// two Pandoc object levels, so allow that valid source while still bounding
// malformed imports before recursive conversion.
const MAX_PANDOC_NODE_DEPTH = 512;
const MAX_PANDOC_LIST_DEPTH = 100;
function checkPandocJsonDepth(source: string): void {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (const char of source) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') {
      if (++depth > MAX_PANDOC_NODE_DEPTH * 2 + 32) throw new Error('Pandoc JSON nesting exceeds the import limit');
    } else if (char === '}' || char === ']') depth--;
  }
}
function checkPandocNodeDepth(doc: P.PandocDoc): void {
  const stack: { value: unknown; depth: number; lists: number }[] = [{ value: doc, depth: 0, lists: 0 }];
  while (stack.length) {
    const { value, depth, lists } = stack.pop()!;
    if (Array.isArray(value)) {
      for (const child of value) stack.push({ value: child, depth, lists });
    } else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const nextDepth = typeof record.t === 'string' ? depth + 1 : depth;
      const nextLists = record.t === 'BulletList' || record.t === 'OrderedList' ? lists + 1 : lists;
      if (nextDepth > MAX_PANDOC_NODE_DEPTH) throw new Error('Pandoc node nesting exceeds the import limit');
      if (nextLists > MAX_PANDOC_LIST_DEPTH) throw new Error('Pandoc list nesting exceeds the import limit');
      for (const child of Object.values(record)) stack.push({ value: child, depth: nextDepth, lists: nextLists });
    }
  }
}
type CommentState = { ends: Set<string>; open: Map<string, Inline>; ended: Set<string> };
const commentStates = new WeakMap<string[], CommentState>();
const newCommentState = (): CommentState => ({ ends: new Set(), open: new Map(), ended: new Set() });
const commentMark = (x: P.PandocNode | undefined, kind: 'comment-start' | 'comment-end'): string | undefined => {
  if (x?.t !== 'Span') return undefined;
  const a = (x.c as [P.Attr, unknown])[0];
  return a[1].includes(kind) ? a[2].find(([key]) => key === 'comment-id')?.[1] ?? '' : undefined;
};
function collectCommentEnds(value: unknown, ends: Set<string>): void {
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (!item || typeof item !== 'object') continue;
    const id = commentMark(item as P.PandocNode, 'comment-end');
    if (id) ends.add(id);
    for (const child of Object.values(item)) stack.push(child);
  }
}
function commentText(xs: P.PandocNode[]): { text: string; flattened: boolean } {
  let text = ''; let flattened = false;
  const walk = (nodes: P.PandocNode[]): void => { for (const x of nodes) {
    if (x.t === 'Str') text += String(x.c);
    else if (x.t === 'Space') text += ' ';
    else if (x.t === 'SoftBreak') text += '\n';
    else if (x.t === 'LineBreak') { text += ' '; flattened = true; }
    else if (x.t === 'Code' || x.t === 'Math') { text += String((x.c as [unknown, string])[1]); flattened = true; }
    else if (x.t === 'Span' || x.t === 'Link' || x.t === 'Quoted' || x.t === 'Cite') { walk((x.c as unknown[]).find(part => Array.isArray(part) && part.every(y => y && typeof y === 'object' && 't' in (y as object))) as P.PandocNode[] ?? []); flattened = true; }
    else if (Array.isArray(x.c) && x.c.every(y => y && typeof y === 'object' && 't' in y)) { walk(x.c as P.PandocNode[]); flattened = true; }
    else flattened = true;
  } };
  walk(xs);
  return { text, flattened };
}
function importComment(node: P.PandocNode, id: string, warnings: string[]): Inline {
  const [a, xs] = node.c as [P.Attr, P.PandocNode[]];
  const { text, flattened } = commentText(xs);
  if (flattened) warnings.push(`import-structure-repaired: comment ${id} formatting is flattened to the text of an editorial comment`);
  return withAttr({ type: 'critic_comment', value: text }, [a[0], a[1].filter(x => x !== 'comment-start'), fromPandocRevision(a[2].filter(([key]) => key !== 'comment-id'))]);
}
// A Carve editorial comment is a point. A Pandoc comment covers the inlines up to its comment-end,
// so a ranged comment is written at the range end and the lost range is reported (carve#6788, C2-M-082).
const inlineList = (xs: P.PandocNode[], warnings: string[]): Inline[] => xs.flatMap((x, i) => {
  let state = commentStates.get(warnings);
  if (!state) { state = newCommentState(); commentStates.set(warnings, state); }
  const start = commentMark(x, 'comment-start');
  if (start !== undefined) {
    const comment = importComment(x, start, warnings);
    if (commentMark(xs[i + 1], 'comment-end') === start) return [comment];
    if (start && state.ends.has(start) && !state.ended.has(start) && !state.open.has(start)) { state.open.set(start, comment); return []; }
    warnings.push(`import-structure-repaired: comment ${start} has no comment-end after it; it is written as a point comment at its start`);
    return [comment];
  }
  const end = commentMark(x, 'comment-end');
  if (end !== undefined) {
    if (commentMark(xs[i - 1], 'comment-start') === end) return [];
    const comment = state.open.get(end);
    if (!comment) { state.ended.add(end); return []; }
    state.open.delete(end);
    warnings.push(`import-structure-repaired: comment ${end} covered a range; it is written as a point comment at the range end and the range is lost`);
    return [comment];
  }
  return importInline(x, warnings);
});
const blockList = (xs: P.PandocNode[], warnings: string[]): Block[] => xs.flatMap(x => importBlock(x, warnings));
function importItem(item: P.PandocNode[], warnings: string[]): Extract<Node, { type: 'list_item' }> {
  const copy = item.map(node => ({ ...node }));
  const first = copy[0];
  let mark: ' ' | 'x' | '_' | '-' | '/' | '!' | '>' | '?' | undefined;
  let attrs: Attrs | undefined;
  if ((first?.t === 'Para' || first?.t === 'Plain') && Array.isArray(first.c)) {
    const inlines = first.c as P.PandocNode[];
    const ballot = inlines[0]?.t === 'Str' && (inlines[0].c === '☒' || inlines[0].c === '☐') && (inlines[1]?.t === 'Space' || inlines.length === 1);
    const markerIndex = ballot ? (inlines[1]?.t === 'Space' ? 2 : 1) : 0;
    const head = inlines[markerIndex];
    if (head?.t === 'Span') {
      const a = (head.c as [P.Attr, unknown])[0];
      if (a[1].includes('carve-task') || a[1].includes('carve-list-item')) {
        const fields = Object.fromEntries(a[2]);
        const candidate = fields['mark'];
        if (a[1].includes('carve-task') && [' ', 'x', '_', '-', '/', '!', '>', '?'].includes(candidate ?? '')) mark = candidate as typeof mark;
        attrs = importAttr([a[0], a[1].filter(name => name !== 'carve-task' && name !== 'carve-list-item'), a[2].filter(([key]) => key !== 'mark')]);
        first.c = inlines.slice(markerIndex + 1);
      }
    }
    if (mark === undefined && ballot) { mark = inlines[0]!.c === '☒' ? 'x' : ' '; first.c = inlines.slice(markerIndex); }
    if (Array.isArray(first.c) && first.c.length === 0) copy.shift();
  }
  return { type: 'list_item', children: blockList(copy, warnings), ...(mark === undefined ? {} : { task: { mark } }), ...(attrs ? { attrs } : {}) };
}

/** Pandoc marks `<https://a.b>` and `<a@b.c>` with the class uri or email. A Carve autolink is ASCII. */
const isPandocAutolink = ([[id, classes, keyValues], label, [href, title]]: [P.Attr, P.PandocNode[], [string, string]]): boolean =>
  !id && !keyValues.length && !title && classes.length === 1 && label.length === 1 && label[0]!.t === 'Str' && /^[!-~]+$/u.test(href)
  && ((classes[0] === 'uri' && label[0]!.c === href) || (classes[0] === 'email' && `mailto:${label[0]!.c}` === href));
function importInline(node: P.PandocNode, warnings: string[]): Inline[] {
  const c = node.c as any;
  switch (node.t) {
    case 'Str': return [{ type: 'text', value: String(c) }];
    case 'Space': return [{ type: 'text', value: ' ' }];
    case 'SoftBreak': return [{ type: 'soft_break' }];
    case 'LineBreak': return [{ type: 'hard_break' }];
    case 'Emph': return [{ type: 'emphasis', children: inlineList(c, warnings) }];
    case 'Strong': return [{ type: 'strong', children: inlineList(c, warnings) }];
    case 'Underline': return [{ type: 'underline', children: inlineList(c, warnings) }];
    case 'Strikeout': return [{ type: 'strike', children: inlineList(c, warnings) }];
    case 'Superscript': return [{ type: 'superscript', children: inlineList(c, warnings) }];
    case 'Subscript': return [{ type: 'subscript', children: inlineList(c, warnings) }];
    case 'SmallCaps': return [{ type: 'small_caps', children: inlineList(c, warnings) }];
    case 'Code': { const a = c[0] as P.Attr; return a[1].includes('carve-literal') ? [{ type: 'literal_inline', value: c[1] }] : [withAttr({ type: 'code', value: c[1] }, a)]; }
    case 'Math': return [{ type: 'math', display: c[0].t === 'DisplayMath', value: c[1] }];
    case 'RawInline': return c[0] === 'carve-comment' ? [{ type: 'comment', form: 'braced', value: c[1] }] : c[0].startsWith('carve-comment-') ? [{ type: 'comment', form: c[0].slice('carve-comment-'.length) as 'line', value: c[1] }] : c[0] === 'carve-critic-comment' ? [{ type: 'critic_comment', value: c[1] }] : [{ type: 'raw_inline', format: c[0], value: c[1] }];
    case 'Link': { const a = c[0] as P.Attr; if (isPandocAutolink(c)) return [{ type: 'autolink', href: c[2][0], ...(a[1][0] === 'email' ? { text: String(c[1][0].c) } : {}) }]; const f = Object.fromEntries(a[2]); const clean: P.Attr = [a[0], a[1], a[2].filter(([k]) => !['carve-key','carve-form','carve-unresolved','carve-autolink','carve-xref','carve-namespace','carve-display-form','carve-empty-tooltip'].includes(k))]; if (f['carve-autolink']) { const label = (c[1] as P.PandocNode[]).map(part => part.t === 'Str' ? String(part.c) : part.t === 'Space' ? ' ' : '').join(''); return c[2][0] ? [withAttr({ type: 'autolink', href: c[2][0], ...(label !== c[2][0] ? { text: label } : {}) }, clean)] : [withAttr({ type: 'link', href: '', children: inlineList(c[1], warnings) }, clean)]; } if (f['carve-xref']) return [withAttr({ type: 'xref', key: f['carve-key'] ?? '', namespace: (f['carve-namespace'] ?? 'heading') as 'heading', ...(f['carve-display-form'] ? { display: f['carve-display-form'] as 'full' } : {}), ...(!f['carve-unresolved'] ? { href: c[2][0] } : {}) }, clean)]; return [withAttr({ type: 'link', children: inlineList(c[1], warnings), ...(f['carve-unresolved'] ? {} : { href: c[2][0] }), ...(c[2][1] || f['carve-empty-tooltip'] ? { tooltip: c[2][1] } : {}), ...(f['carve-key'] ? { key: f['carve-key'], namespace: 'link', refForm: refForm(f['carve-form']) } : {}) }, clean)]; }
    case 'Image': { const a = c[0] as P.Attr; const f = Object.fromEntries(a[2]); const clean: P.Attr = [a[0], a[1], a[2].filter(([k]) => !['carve-key','carve-form','carve-unresolved','carve-long-description','carve-empty-tooltip'].includes(k))]; let longDescription: Block[] | undefined; try { if (f['carve-long-description']) longDescription = JSON.parse(f['carve-long-description']); } catch { warnings.push('Image: invalid long description carrier'); } return [withAttr({ type: 'image', ...(f['carve-unresolved'] ? {} : { src: c[2][0] }), alt: plainText(c[1]), ...(longDescription ? { longDescription } : {}), ...(c[2][1] || f['carve-empty-tooltip'] ? { tooltip: c[2][1] } : {}), ...(f['carve-key'] ? { key: f['carve-key'], namespace: 'link', refForm: refForm(f['carve-form']) } : {}) }, clean)]; }
    case 'Span': { const a = c[0] as P.Attr; const fields = Object.fromEntries(a[2]); if (a[1].includes('carve-footnote-ref')) return noteBlocks(node) ? [withAttr({ type: 'footnote_ref', namespace: 'footnote', key: fields['key'] ?? '' }, [a[0], a[1].filter(x => x !== 'carve-footnote-ref'), takeChecks(a[2], NOTE_CHECKS).rest.filter(([key]) => key !== 'key')])] : inlineList(c[1], warnings); if (a[1].includes('carve-extension') && fields['name'] === 'cite' && fields['carve-cite'] !== undefined && c[1].length === 1 && c[1][0].t === 'Cite') {
      // Citeproc replaces the content of a Cite, so the keys come from the carrier.
      const added = a[2].map(([key]) => key);
      return [withAttr({ type: 'inline_extension', name: 'cite', children: fields['carve-cite'].split('\n').flatMap((value, at): Inline[] => [...(at ? [{ type: 'soft_break' as const }] : []), ...(value ? [{ type: 'text' as const, value }] : [])]) }, [a[0], a[1].filter(x => x !== 'carve-extension'), a[2].filter((_, at) => at !== added.lastIndexOf('name') && at !== added.lastIndexOf('carve-cite'))])];
    }
    const children = inlineList(c[1], warnings); if (a[1].includes('smallcaps') && children.length === 1 && children[0]?.type === 'small_caps' && !children[0].attrs) return [withAttr({ type: 'span', children: children[0].children }, a)]; if (a[1].includes('carve-extension')) return [withAttr({ type: 'inline_extension', name: fields['name'] ?? '', children }, [a[0], a[1].filter(x => x !== 'carve-extension'), a[2].filter(([key]) => key !== 'name')])]; if (a[1].includes('carve-literal')) { const clean: P.Attr = [a[0], a[1].filter(x => x !== 'carve-literal'), a[2].filter(([k]) => k !== 'value')]; try { return [withAttr({ type: 'literal_inline', value: JSON.parse(fields['value'] ?? '""') }, clean)]; } catch { warnings.push('Literal: invalid value carrier'); return [withAttr({ type: 'literal_inline', value: '' }, clean)]; } } if (a[1].includes('carve-ruby')) { try { const pairs = JSON.parse(fields['carve-pairs'] ?? '[]') as Extract<Inline, {type: 'ruby'}>['pairs']; return [withAttr({ type: 'ruby', pairs }, [a[0], a[1].filter(x => x !== 'carve-ruby'), a[2].filter(([key]) => key !== 'carve-pairs')])]; } catch { warnings.push('Ruby: invalid pairs carrier'); } } if (a[1].includes('carve-smart')) return [{ type: 'smart_punctuation', kind: (fields['kind'] ?? 'em_dash') as Extract<Inline, {type: 'smart_punctuation'}>['kind'], source: fields['source'] ?? '', glyph: fields['glyph'] ?? captionText(children) }]; if (a[1].includes('deletion')) return [withAttr({ type: 'delete', children }, [a[0], a[1].filter(x => x !== 'deletion'), fromPandocRevision(a[2])])]; if (a[1].includes('insertion')) return [withAttr({ type: 'insert', children }, [a[0], a[1].filter(x => x !== 'insertion'), fromPandocRevision(a[2])])]; if (a[1].includes('carve-delete')) return [withAttr({ type: 'delete', children }, [a[0], a[1].filter(x => x !== 'carve-delete'), a[2]])]; if (a[1].includes('carve-insert')) return [withAttr({ type: 'insert', children }, [a[0], a[1].filter(x => x !== 'carve-insert'), a[2]])]; if (a[1].includes('carve-mention')) return [{ type: 'mention', target: fields['target'] ?? '', kind: fields['kind'] ?? 'user' }]; if (a[1].includes('carve-tag')) return [{ type: 'tag', name: fields['name'] ?? '' }]; if (a[1].includes('carve-symbol')) return [withAttr({ type: 'symbol', name: fields['name'] ?? '' }, [a[0], a[1].filter(x => x !== 'carve-symbol'), a[2].filter(([key]) => key !== 'name')])]; if (a[1].includes('carve-abbreviation')) return [{ type: 'abbreviation', namespace: 'abbr', key: fields['key'] ?? '', ...(fields['expansion'] ? { expansion: fields['expansion'] } : {}) }]; if (a[1].includes('carve-inline-attrs') && children.length === 1 && children[0]?.type === fields['carve-inline-type']) return [withAttr(children[0]!, [a[0], a[1].filter(x => x !== 'carve-inline-attrs'), a[2].filter(([k]) => k !== 'carve-inline-type')]) as Inline]; return a[1].includes('mark') ? [withAttr({ type: 'highlight', children }, [a[0], a[1].filter(x => x !== 'mark'), a[2]])]: [withAttr({ type: 'span', children }, a)]; }
    case 'Note': {
      const blocks = blockList(c, warnings);
      if (blocks.length === 1 && blocks[0]?.type === 'paragraph') return [{ type: 'inline_footnote', children: blocks[0].children }];
      const state = noteStates.get(warnings);
      const key = freeNoteKey(state);
      state?.generated.push({ type: 'footnote', namespace: 'footnote', key, children: blocks });
      return [{ type: 'footnote_ref', namespace: 'footnote', key }];
    }
    case 'Quoted': { const single = c[0].t === 'SingleQuote'; return [smartPunctuation(single ? 'left_single_quote' : 'left_double_quote'), ...inlineList(c[1], warnings), smartPunctuation(single ? 'right_single_quote' : 'right_double_quote')]; }
    case 'Cite': {
      const records = c[0] as P.Citation[];
      const display = (nodes: P.PandocNode[]): string => nodes.map(node => node.t === 'Str' ? String(node.c) : node.t === 'Space' || node.t === 'SoftBreak' ? ' ' : Array.isArray(node.c) ? display(node.c as P.PandocNode[]) : '').join('');
      const source = display(c[1] as P.PandocNode[]);
      const children = records.map(record => {
        const suffixText = display(record.citationSuffix ?? []);
        const plainSuffix = (record.citationSuffix ?? []).every((node: P.PandocNode) => ['Str', 'Space', 'SoftBreak'].includes(node.t));
        const locatorMatch = plainSuffix && /^,\s*(p\.|pp\.|chap\.)\s+(.+)$/u.exec(suffixText);
        const abbreviation = locatorMatch ? locatorMatch[1] : undefined;
        const label = abbreviation === 'p.' ? 'page' : abbreviation === 'pp.' ? 'pages' : abbreviation === 'chap.' ? 'chapter' : undefined;
        const integralPrefix = record.citationMode.t === 'NormalCitation' && display(record.citationPrefix ?? []) === '+' && source.includes(`+@${record.citationId}`);
        return { type: 'citation' as const, key: record.citationId, namespace: 'citation' as const,
          ...(record.citationMode.t === 'NormalCitation' && !integralPrefix ? {} : { mode: record.citationMode.t === 'SuppressAuthor' ? 'suppress-author' as const : 'author-in-text' as const }),
          ...(record.citationPrefix?.length && !integralPrefix ? { prefix: inlineList(record.citationPrefix, warnings) } : {}),
          ...(locatorMatch ? { locator: { ...(label ? { label } : {}), children: [{ type: 'text' as const, value: locatorMatch[2]! }] } } : record.citationSuffix?.length ? { suffix: inlineList(record.citationSuffix, warnings) } : {}),
        };
      });
      const keys = [...source.matchAll(/(?<!\\)@([\w:-]+)/gu)].map(match => match[1]);
      const sourceMatches = source.startsWith('[') && source.endsWith(']') && keys.length === records.length && keys.every((key, index) => key === records[index]?.citationId);
      const raw = sourceMatches ? source : `[${records.map(record => {
        const prefix = display(record.citationPrefix ?? []);
        const marker = record.citationMode.t === 'AuthorInText' ? '+@' : record.citationMode.t === 'SuppressAuthor' ? '-@' : '@';
        const suffix = display(record.citationSuffix ?? []);
        return `${prefix ? `${prefix} ` : ''}${marker}${record.citationId}${suffix}`;
      }).join('; ')}]`;
      return [{ type: 'citation_group', raw, children }];
    }
    default: warnings.push(`${node.t}: unsupported Pandoc inline`); return [{ type: 'text', value: String(node.c ?? '') }];
  }
}

/** The comments in the attribute of a table, which an author may also have written. */
function readTableComments(value: string | undefined): TableComment[] | undefined {
  if (value === undefined) return undefined;
  try {
    const found: unknown = JSON.parse(value);
    const isIndex = (x: unknown): boolean => Number.isInteger(x) && (x as number) >= 0;
    const valid = (x: Partial<TableComment> | null): boolean => isIndex(x?.at) && (x?.section === undefined || x.section === 'head' || x.section === 'foot' || isIndex(x.section))
      && x?.comment?.type === 'comment';
    if (!Array.isArray(found) || !found.every(valid)) return undefined;
    validateTree({ type: 'document', astVersion: AST_VERSION, children: found.map(x => x.comment) });
    // A node id has no place in Pandoc, and a filter may copy the table.
    return found.map(({ comment: { id, ...comment }, ...place }) => ({ ...place, comment }));
  } catch { return undefined; }
}
/** Pandoc indents a verse line with no-break spaces; Carve indents it with spaces. */
const indentSpaces = ([first, ...rest]: P.PandocNode[]): P.PandocNode[] => first === undefined ? [] : [first.t === 'Str' ? P.Str(String(first.c).replace(/^\u00a0+/u, run => ' '.repeat(run.length))) : first, ...rest];
/** Puts each comment back at its position among the nodes around it. */
function withComments<T>(nodes: T[], comments: TableComment[]): (T | CommentNode)[] {
  if (!comments.length) return nodes;
  const out: (T | CommentNode)[] = [];
  let next = 0;
  for (const { at, comment } of comments) {
    while (out.length < at && next < nodes.length) out.push(nodes[next++]!);
    out.push(comment);
  }
  return out.concat(nodes.slice(next));
}
function importTable(c: any[], warnings: string[]): TableNode {
  const row = (r: any[], header: boolean): TableRowNode => {
    const rowAttr = r[0] as P.Attr;
    const cells: TableCellNode[] = r[1].map((cell: any[]) => {
    const content = blockList(cell[4], warnings);
    const children: TableCellNode['children'] = content.length === 1 && content[0]?.type === 'paragraph' ? [{ type: 'cell_paragraph', children: content[0].children }] : content.length ? content : [{ type: 'cell_paragraph', children: [] }];
    const cellFields = Object.fromEntries((cell[0] as P.Attr)[2]);
    const span = cellFields['carve-span'];
    let headerIds: string[] | undefined;
    try { if (cellFields['carve-header-ids']) headerIds = JSON.parse(cellFields['carve-header-ids']); }
    catch { warnings.push('Table: invalid header IDs carrier'); }
    const scope = cellFields['carve-scope'];
    return withAttr({ type: 'table_cell', header: cellFields['carve-header'] === undefined ? header : cellFields['carve-header'] === '1', ...(span === 'rowspan' || span === 'colspan' ? { span } : {}), ...(scope === 'row' || scope === 'col' || scope === 'rowgroup' || scope === 'colgroup' ? { scope } : {}), ...(['top', 'middle', 'bottom', 'baseline'].includes(cellFields['carve-valign'] ?? '') ? { valign: cellFields['carve-valign'] as TableCellNode['valign'] } : {}), ...(headerIds ? { headerIds } : {}), ...(cell[1].t === 'AlignDefault' ? {} : { align: cell[1].t === 'AlignLeft' ? 'left' as const : cell[1].t === 'AlignRight' ? 'right' as const : 'center' as const }), ...(cell[2] > 1 ? { rowspan: cell[2] } : {}), ...(cell[3] > 1 ? { colspan: cell[3] } : {}), children }, [(cell[0] as P.Attr)[0], (cell[0] as P.Attr)[1], (cell[0] as P.Attr)[2].filter(([k]) => !['carve-span', 'carve-scope', 'carve-valign', 'carve-header-ids', 'carve-header'].includes(k))]);
    });
    const saved = rowAttr[2].find(([key]) => key === 'carve-covered-cells')?.[1];
    if (saved) {
      try {
        const covered = JSON.parse(saved) as { index: number; cell: TableCellNode }[];
        for (const item of covered) cells.splice(item.index, 0, item.cell);
      } catch { warnings.push('Table: invalid covered cell carrier'); }
    }
    return withAttr({ type: 'table_row', children: cells }, [rowAttr[0], rowAttr[1], rowAttr[2].filter(([key]) => key !== 'carve-covered-cells')]);
  };
  // The bridge adds its attribute behind the ones of the author.
  const tableKeys = (c[0] as P.Attr)[2];
  const savedComments = tableKeys.map(([key]) => key).lastIndexOf('carve-table-comments');
  const comments = readTableComments(tableKeys[savedComments]?.[1]);
  const commentsIn = (section: TableComment['section']): TableComment[] => (comments ?? []).filter(x => x.section === section);
  let children: TableNode['children'] = [];
  if (c[3][1].length || commentsIn('head').length || importAttr(c[3][0])) children.push(withAttr({ type: 'table_head', children: c[3][1].map((r: any[]) => row(r, true)) }, c[3][0]));
  // C2-A-088: a body has no head-row count; Pandoc's intermediate head rows stay rows of header cells.
  // C2-B-230: body-header-cols gives every body a count once one body has row-head columns.
  const explicitRowHeads = c[4].some((b: any[]) => b[1] > 0);
  for (const b of c[4]) children.push(withAttr({ type: 'table_body', ...(b[1] || explicitRowHeads ? { rowHeadColumns: b[1] } : {}), children: [...b[2].map((r: any[]) => row(r, true)), ...b[3].map((r: any[]) => row(r, false))] }, b[0] as P.Attr));
  if (c[5][1].length || commentsIn('foot').length || importAttr(c[5][0])) children.push(withAttr({ type: 'table_foot', children: c[5][1].map((r: any[]) => row(r, false)) }, c[5][0]));
  if (comments) {
    let body = 0;
    for (const node of children as TableBodyNode[]) node.children = withComments(node.children, commentsIn((node as Node).type === 'table_head' ? 'head' : (node as Node).type === 'table_foot' ? 'foot' : body++));
    children = withComments(children, comments.filter(x => x.section === undefined || (typeof x.section === 'number' && x.section >= body)));
  }
  let columns: TableNode['columns'] = c[2].map((x: any[]) => ({ type: 'table_column', ...(x[0].t === 'AlignDefault' ? {} : { align: x[0].t === 'AlignLeft' ? 'left' as const : x[0].t === 'AlignRight' ? 'right' as const : 'center' as const }), ...(x[1].t === 'ColWidth' ? { width: x[1].c } : {}) }));
  const columnFacts = (c[0] as P.Attr)[2].find(([k]) => k === 'carve-columns')?.[1];
  if (columnFacts) { try { const saved = JSON.parse(columnFacts) as Omit<TableNode['columns'][number], 'type'>[]; if (Array.isArray(saved) && saved.length === columns.length) columns = saved.map((x, at) => { const resolvedAlign = columns[at]!.align; return { type: 'table_column', ...x, ...(resolvedAlign ? { resolvedAlign } : {}) }; }); } catch { warnings.push('Table: invalid carve-columns carrier'); } }
  const caption = importCaption(c as unknown as Captioned, 'Table', warnings);
  // Source control keys describe rows; a stale Pandoc Attr must not override them.
  const partitionKeys = new Set(['header-rows', 'footer-rows']);
  return withAttr({ type: 'table', columns, children, ...(caption ? { caption } : {}) }, [(c[0] as P.Attr)[0], (c[0] as P.Attr)[1], takeChecks(tableKeys, CAPTION_CHECKS).rest.filter((entry, index) => entry[0] !== 'carve-columns' && !(comments && entry === tableKeys[savedComments]) && entry[0] !== 'carve-caption' && !partitionKeys.has(entry[0]))]);
}

// The kinds the engine's GFM importer gives the alerts Carve has no name for.
const ADMONITIONS: Record<string, string> = { danger: 'danger', example: 'example', info: 'info', note: 'note', quote: 'quote', success: 'success', tip: 'tip', warning: 'warning', caution: 'danger', important: 'info' };
/** Pandoc's readers give an admonition as a Div of its kind with a leading Div of class title. */
function importAdmonition([id, classes, keyValues]: P.Attr, blocks: P.PandocNode[], warnings: string[]): Block | undefined {
  const marked = classes[0] === 'admonition' && classes.length > 1;
  const name = classes[marked ? 1 : 0] ?? '';
  const first = blocks[0];
  const [titleAttr, titleBlocks] = first?.t === 'Div' ? first.c as [P.Attr, P.PandocNode[]] : [P.emptyAttr, []];
  const title = titleAttr[1].length === 1 && titleAttr[1][0] === 'title' && titleBlocks.length === 1 && ['Para', 'Plain'].includes(titleBlocks[0]!.t) ? inlineList(titleBlocks[0]!.c as P.Inline[], warnings) : undefined;
  if (!Object.hasOwn(ADMONITIONS, name) || (!title && !marked)) return undefined;
  const custom = title && captionText(title).toLowerCase() !== name ? title : undefined;
  return withAttr({ type: 'admonition', kind: ADMONITIONS[name] as 'note', children: blockList(title ? blocks.slice(1) : blocks, warnings), ...(custom ? { title: custom } : {}) }, [id, classes.slice(marked ? 2 : 1), keyValues]);
}

type NoteState = { edits: NoteEdits; generated: DocumentNode['children']; restored: Set<string>; serial: number };
const noteStates = new WeakMap<string[], NoteState>();
/** A generated key must not meet a definition of the author. */
function freeNoteKey(state: NoteState | undefined): string {
  if (!state) return 'fn1';
  const { defined, shown } = state.edits;
  let key: string;
  do key = `fn${++state.serial}`; while (defined.has(key) || shown.has(key));
  return key;
}
function editedNote({ edited, conflicts }: NoteEdits, key: string, warnings: string[]): P.Block[] | undefined {
  if (conflicts.has(key)) warnings.push(`footnote ${key}: Pandoc holds different texts for its references; the first changed one is kept`);
  return edited.get(key);
}
/** A footnote definition whose note a filter changed takes the new text. */
function importTree(node: Node, warnings: string[]): Node {
  const state = noteStates.get(warnings);
  if (node.type !== 'footnote' || !state || state.restored.has(node.key)) return node;
  state.restored.add(node.key);
  const edited = editedNote(state.edits, node.key, warnings);
  return edited ? { ...node, children: blockList(edited, warnings) } : node;
}
type Captioned = [P.Attr, [P.PandocNode[] | null, P.PandocNode[]], ...unknown[]];
/** The caption a carrier holds, unless a filter changed the one Pandoc shows. */
function importCaption([attrs, [short, blocks]]: Captioned, name: string, warnings: string[]): CaptionNode | undefined {
  const fields = Object.fromEntries(attrs[2]);
  const saved = readCaption(fields['carve-caption']);
  if (saved && isShown([short, blocks], takeChecks(attrs[2], CAPTION_CHECKS).checks['carve-caption-check'])) return saved;
  if (saved && /"type":"(?:caption_number|comment)"/u.test(JSON.stringify(saved))) warnings.push(`${name}: the caption was changed in Pandoc, so its automatic number and its comments are lost`);
  else if (!saved && fields['carve-caption']) warnings.push(`${name}: invalid carve-caption carrier`);
  return blocks.length || short?.length ? { type: 'caption', children: blockList(blocks, warnings), ...(short ? { short: inlineList(short, warnings) } : {}) } : undefined;
}
function importBlock(node: P.PandocNode, warnings: string[]): Block[] {
  const c = node.c as any;
  switch (node.t) {
    case 'Para': case 'Plain': return [{ type: 'paragraph', children: inlineList(c, warnings) }];
    case 'Header': { const a = c[1] as P.Attr; const generated = a[2].some(([key]) => key === 'carve-generated-id'); const cleaned: P.Attr = [generated ? '' : a[0], a[1], a[2].filter(([key]) => key !== 'carve-generated-id')]; return [withAttr({ type: 'heading', level: c[0], children: inlineList(c[2], warnings) }, cleaned)]; }
    case 'HorizontalRule': return [{ type: 'thematic_break' }];
    case 'BlockQuote': return [{ type: 'block_quote', children: blockList(c, warnings) }];
    case 'CodeBlock': { const a = c[0] as P.Attr; const noSyntax = a[2].some(([key]) => key === 'carve-no-syntax'); const groupLabel = a[2].find(([key]) => key === 'carve-group-label')?.[1]; const title = readTitle(a[2].find(([key]) => key === 'carve-title')?.[1]); return [withAttr({ type: 'code_block', value: c[1], ...(!noSyntax && a[1][0] ? { syntax: a[1][0] } : {}), ...(groupLabel ? { groupLabel } : {}), ...(title ? { title } : {}) }, [a[0], noSyntax ? a[1] : a[1].slice(1), a[2].filter(([key]) => key !== 'carve-group-label' && key !== 'carve-title' && key !== 'carve-no-syntax')])]; }
    case 'RawBlock': return c[0] === 'carve-tree' ? [importTree(JSON.parse(c[1]) as Node, warnings) as Block] : c[0].startsWith('carve-frontmatter:') ? [{ type: 'frontmatter', format: c[0].slice('carve-frontmatter:'.length), value: c[1] } as unknown as Block] : c[0].startsWith('carve-comment-') ? [{ type: 'comment', form: c[0].slice('carve-comment-'.length), value: c[1] }] : [{ type: 'raw_block', format: c[0], value: c[1] }];
    case 'Div': { const a = c[0] as P.Attr; if (c[1].length === 1 && ((a[1][0] === 'carve thematic-break' && c[1][0].t === 'HorizontalRule') || (a[1][0] === 'carve definition-list' && c[1][0].t === 'DefinitionList'))) return [withAttr(importBlock(c[1][0], warnings)[0]!, [a[0], a[1].slice(1), a[2]]) as Block]; const admonition = importAdmonition(a, c[1], warnings); if (admonition) return [admonition]; if (a[1].includes('carve-page-break') && c[1].length === 1 && c[1][0].t === 'HorizontalRule') return [withAttr({ type: 'thematic_break' }, [a[0], ['page-break', ...a[1].filter((x: string) => x !== 'carve-page-break')], a[2]])]; const kvs = Object.fromEntries(a[2]); const title = readTitle(kvs['carve-title']); if (a[1].includes('carve-include')) { let options: Extract<Block, {type: 'include'}>['options']; try { if (kvs['options']) options = JSON.parse(kvs['options']); } catch { warnings.push('Include: invalid options carrier'); } let invalid: string[] | undefined; try { if (kvs['invalid']) invalid = JSON.parse(kvs['invalid']); } catch { warnings.push('Include: invalid carrier'); } return [{ type: 'include', path: kvs['path'] ?? '', ...(kvs['section'] ? { section: kvs['section'] } : {}), ...(options ? { options } : {}), ...(invalid ? { invalid } : {}) }]; } if (a[1].includes('carve-extension') && EXTENSION_NAME.test(kvs['name'] ?? '') && (c[1].length === 0 || (c[1].length === 1 && c[1][0].t === 'Para'))) return [withAttr({ type: 'leaf_extension', name: kvs['name']!, children: c[1].length ? inlineList(c[1][0].c, warnings) : [] }, [a[0], a[1].filter((_, i) => i !== a[1].indexOf('carve-extension')), a[2].filter((_, i) => i !== a[2].map(([key]) => key).lastIndexOf('name'))])]; if (a[1].includes('carve-line-block') && c[1].length === 1 && c[1][0].t === 'LineBlock') { const line = importBlock(c[1][0], warnings)[0]; return [withAttr(line!, [a[0], a[1].filter(x => x !== 'carve-line-block'), a[2]]) as Block]; } if (a[1].includes('carve-block-quote') && c[1].length === 1 && c[1][0].t === 'BlockQuote') { const quote = importBlock(c[1][0], warnings)[0]; return [withAttr(quote!, [a[0], a[1].filter(x => x !== 'carve-block-quote'), a[2]]) as Block]; } if (a[1].includes('carve-figure-group')) { const caption = readCaption(kvs['carve-caption']); return [withAttr({ type: 'figure_group', children: blockList(c[1], warnings), ...(caption ? { caption } : {}) }, [a[0], a[1].filter(x => x !== 'carve-figure-group'), a[2].filter(([key]) => key !== 'carve-caption')])]; } if (a[1].includes('carve-list') && c[1].length === 1) { const list = importBlock(c[1][0], warnings)[0]; if (list?.type === 'list') { const restored = list.marker.kind === 'bullet' && kvs['marker-char'] === '*' ? { ...list, marker: { kind: 'bullet' as const, char: '*' as const } } : list; return [withAttr(restored, [a[0], a[1].filter(x => x !== 'carve-list'), a[2].filter(([key]) => key !== 'marker-char')])]; } } if (a[1].includes('carve-paragraph') && c[1].length === 1 && c[1][0].t === 'Para') { const cleaned: P.Attr = [a[0], a[1].filter(x => x !== 'carve-paragraph'), a[2].filter(([key]) => !['carve-block-image','carve-block-math'].includes(key))]; return [withAttr({ type: 'paragraph', children: inlineList(c[1][0].c, warnings), ...(kvs['carve-block-image'] ? { role: 'image' as const } : {}), ...(kvs['carve-block-math'] ? { role: 'math' as const } : {}) }, cleaned)]; } const opened = takeChecks(a[2], OPENING_CHECKS); const cleaned: P.Attr = [a[0], a[1].filter(x => !['carve-section', 'carve-admonition', 'carve-directive'].includes(x)), opened.rest.filter(([key]) => !['carve-group-label', 'carve-section-level', 'carve-title'].includes(key))]; const label = kvs['carve-group-label']; const opening = splitOpening(c[1], title !== undefined, label === undefined ? undefined : labelBlock(label), opened.checks); const shownTitle = opening.title === 'saved' ? title : opening.title && inlineList(opening.title, warnings); const shownLabel = opening.label === 'saved' ? label : opening.label && plainText(opening.label); const named = { ...(shownLabel !== undefined ? { groupLabel: shownLabel } : {}), ...(shownTitle ? { title: shownTitle } : {}) }; const children = blockList(opening.body, warnings); if (a[1].includes('carve-section')) return [withAttr({ type: 'section', children, ...(kvs['carve-section-level'] ? { level: Number(kvs['carve-section-level']) } : {}) }, cleaned)]; if (a[1].includes('carve-admonition')) return [withAttr({ type: 'admonition', kind: a[1][a[1].indexOf('carve-admonition') + 1] as 'note', children, ...named }, [cleaned[0], cleaned[1].filter(x => x !== a[1][a[1].indexOf('carve-admonition') + 1]), cleaned[2]])]; if (a[1].includes('carve-directive')) return [withAttr({ type: 'directive', kind: a[1][a[1].indexOf('carve-directive') + 1] as 'toc', children, ...named }, [cleaned[0], cleaned[1].filter(x => x !== a[1][a[1].indexOf('carve-directive') + 1]), cleaned[2]])]; return [withAttr({ type: 'div', children, ...named }, cleaned)]; }
    case 'BulletList': return [{ type: 'list', marker: { kind: 'bullet', char: '-' }, spacing: c.every((item: P.PandocNode[]) => item.every(b => b.t !== 'Para')) ? 'tight' : 'loose', children: c.map((item: P.PandocNode[]) => importItem(item, warnings)) }];
    case 'OrderedList': { const example = c[0][1].t === 'Example'; const style = ({ LowerAlpha: 'a', UpperAlpha: 'A', LowerRoman: 'i', UpperRoman: 'I' } as Record<string, 'a'|'A'|'i'|'I'>)[c[0][1].t] ?? '1'; return [{ type: 'list', ...(example ? { attrs: { keyValues: [['carve-example', '1'], ['carve-example-delimiter', c[0][2].t]] as [string, string][] } } : {}), marker: { kind: 'ordered', style, delimiter: c[0][2].t === 'OneParen' ? ')' : '.', ...(c[0][0] === 1 ? {} : { start: c[0][0] }) }, spacing: c[1].every((item: P.PandocNode[]) => item.every(b => b.t !== 'Para')) ? 'tight' : 'loose', children: c[1].map((item: P.PandocNode[]) => importItem(item, warnings)) }]; }
    case 'LineBlock': return [{ type: 'line_block', children: c.map((line: P.PandocNode[]) => line.length === 1 && line[0]!.t === 'RawInline' && /^carve-comment-(block|line|braced)$/u.test((line[0]!.c as [string, string])[0]) ? { type: 'comment' as const, form: (line[0]!.c as [string, string])[0].slice('carve-comment-'.length) as 'block' | 'line' | 'braced', value: (line[0]!.c as [string, string])[1] } : { type: 'line' as const, children: inlineList(indentSpaces(line), warnings) }) }];
    case 'DefinitionList': return [{ type: 'definition_list', children: c.flatMap((entry: [P.PandocNode[], P.PandocNode[][]]) => [{ type: 'definition_term', children: inlineList(entry[0], warnings) }, ...entry[1].map(xs => ({ type: 'definition_description', children: blockList(xs, warnings) }))]) }];
    case 'Figure': {
      const a = c[0] as P.Attr;
      const caption = importCaption(c as Captioned, 'Figure', warnings);
      const children = blockList(c[2], warnings);
      for (const child of children) if (child.type === 'paragraph' && child.children.length === 1 && child.children[0]?.type === 'image') child.role = 'image';
      const attrs: P.Attr = [a[0], a[1].filter(name => name !== 'carve-figure-group'), takeChecks(a[2], CAPTION_CHECKS).rest.filter(([key]) => key !== 'carve-caption')];
      const only = children.length === 1 ? children[0] : undefined;
      if (!a[1].includes('carve-figure-group') && only && ((only.type === 'paragraph' && only.role !== undefined) || only.type === 'block_quote' || only.type === 'code_block' || only.type === 'include') && !only.caption) {
        // Export splits one node's attributes between the Figure and the block's own carrier (lang, dir); merge them back unless they clash.
        const inner = only.attrs ?? {};
        const clash = (attrs[0] && inner.id) || attrs[2].some(([key]) => inner.keyValues?.some(([other]) => other === key));
        if (!clash) {
          const merged: P.Attr = [attrs[0] || inner.id || '', [...attrs[1], ...(inner.classes ?? [])], [...attrs[2], ...(inner.keyValues ?? [])]];
          const { attrs: _drop, ...bare } = only;
          return [withAttr({ ...bare, ...(caption ? { caption } : {}) } as Block, merged)];
        }
      }
      return [withAttr({ type: 'figure_group', children, ...(caption ? { caption } : {}) }, attrs)];
    }
    case 'Table': return [importListTable(c, warnings)];
    default: warnings.push(`${node.t}: unsupported Pandoc block`); return [];
  }
}

function readPandoc(input: P.PandocDoc | string): P.PandocDoc {
  if (typeof input === 'string') checkPandocJsonDepth(input);
  const doc = typeof input === 'string' ? JSON.parse(input) as P.PandocDoc : input;
  checkPandocNodeDepth(doc);
  return doc;
}
function hasFrontmatter(doc: P.PandocDoc): boolean {
  if (doc.blocks[0]?.t !== 'RawBlock') return false;
  const [format, value] = doc.blocks[0].c as [string, string];
  return format.startsWith('carve-frontmatter:') || (format === 'carve-tree' && (JSON.parse(value) as Node).type === 'frontmatter');
}
const pickMeta = (doc: P.PandocDoc, keep: (key: string) => boolean): P.PandocDoc['meta'] => Object.fromEntries(Object.entries(doc.meta ?? {}).filter(([key]) => keep(key)));
export function pandocToCarveAst(input: P.PandocDoc | string, media?: { extractedRoot: string; sidecarName: string; sourceRoot?: string; offline?: boolean }): { ast: DocumentNode; warnings: string[]; media: MediaEntry[] } {
  const source = readPandoc(input);
  const typed = String(source.meta?.[TYPED_FIELDS]?.c ?? '').split(' ').map(key => key.startsWith('=') ? key.slice(1).replace(/%2[05]/gu, decodeURIComponent) : metaKey(key));
  const doc = hasFrontmatter(source) ? { ...source, meta: pickMeta(source, key => typed.includes(key)) } : source;
  const warnings: string[] = [];
  const comments = newCommentState();
  commentStates.set(warnings, comments);
  const notes: NoteState = { edits: noteEdits(doc), generated: [], restored: new Set(), serial: 0 };
  noteStates.set(warnings, notes);
  collectCommentEnds([doc.meta, doc.blocks], comments.ends);
  const metadata: Metadata = {};
  const metaText = (name: string, value: P.MetaValue): string | undefined => {
    if (value.t === 'MetaString') return String(value.c);
    if (value.t === 'MetaInlines') return plainText(value.c as P.Inline[]);
    warnings.push(`metadata ${name}: ${value.t} has no typed 0.2 form`);
    return undefined;
  };
  for (const name of ['title', 'subtitle'] as const) {
    const value = doc.meta?.[name];
    const text = value && value.t !== 'MetaInlines' ? metaText(name, value) : undefined;
    if (value?.t === 'MetaInlines') metadata[name] = inlineList(value.c as P.Inline[], warnings);
    else if (text) metadata[name] = [{ type: 'text', value: text }];
  }
  const author = doc.meta?.author;
  const authors = author && (author.t === 'MetaList' ? (author.c as P.MetaValue[]).map(item => metaText('author', item)).filter(Boolean) : [metaText('author', author)]);
  if (authors && !authors.includes(undefined)) metadata.authors = authors as string[];
  const date = doc.meta?.date && metaText('date', doc.meta.date);
  if (date !== undefined) metadata.date = date;
  const bibliography = doc.meta?.['carve-bibliography'];
  if (bibliography?.t === 'MetaString') { try { metadata.bibliography = JSON.parse(String(bibliography.c)); } catch { warnings.push('Metadata: invalid bibliography carrier'); } }
  for (const key of Object.keys(doc.meta ?? {})) if (!['title', 'subtitle', 'author', 'date', 'carve-bibliography'].includes(key)) warnings.push(`metadata ${key}: no typed 0.2 slot`);
  const children = blockList(doc.blocks, warnings);
  // A filter may also have dropped the raw block of a definition.
  for (const [key, blocks] of notes.edits.shown) if (blocks.length && !notes.edits.defined.has(key)) notes.generated.push({ type: 'footnote', namespace: 'footnote', key, children: blockList(editedNote(notes.edits, key, warnings) ?? blocks, warnings) });
  const ast: DocumentNode = unmarkAuthored({ type: 'document', astVersion: AST_VERSION, children: [...children, ...notes.generated], ...(Object.keys(metadata).length ? { metadata } : {}) });
  const attached = media ? attachMedia(ast, media.extractedRoot, media.sidecarName, media.sourceRoot, media.offline) : { media: [], warnings: [] };
  warnings.push(...attached.warnings);
  validateTree(ast);
  return { ast, warnings, media: attached.media };
}
/** The tree has typed nodes that Carve source writes as a span or an extension. */
function spellInlines(value: unknown, warnings: string[], extensions: boolean): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    spellInlines(child, warnings, extensions);
    const node = child as Inline | TableNode | undefined;
    const holder = value as Record<string, unknown>;
    if (node?.type === 'table') { if (extensions && needsListTable(node)) holder[key] = tableToListTable(node, warnings); else fitColumns(node, warnings); }
    else if (node?.type === 'small_caps') holder[key] = { type: 'span', children: node.children, attrs: { ...node.attrs, classes: ['smallcaps', ...(node.attrs?.classes ?? [])] } };
    else if (node?.type === 'citation_group') {
      const cite = extensions ? citeFromGroup(node) : undefined;
      const before = Array.isArray(value) ? value[Number(key) - 1] as Inline | undefined : undefined;
      // `foo:cite[a]` is text in Carve: an extension cannot follow a letter, a digit, a mention or a tag.
      const glued = before?.type === 'mention' || before?.type === 'tag' || (before?.type === 'text' && /[\p{L}\p{N}]$/u.test(before.value));
      if (cite) holder[key] = glued ? { type: 'span', children: [cite] } : cite;
      else {
        // A text node, so that the writer escapes what would be markup.
        holder[key] = { type: 'text', value: citeText(node, citationText) };
        warnings.push('structure-unspellable: Carve source cannot spell a citation_group node here');
      }
    }
  }
}
export interface PandocToCarveOptions {
  /** `false` writes no `:cite[...]` and no `list-table` for Pandoc citations and tables, and reports what core Carve cannot hold. Default: `true`. */
  extensions?: boolean;
}
export function pandocToCarve(input: P.PandocDoc | string, options: PandocToCarveOptions = {}): { carve: string; warnings: string[] } {
  const doc = readPandoc(input);
  const metaWarnings: string[] = [];
  const frontmatter = hasFrontmatter(doc) ? '' : metaToFrontmatter(pickMeta(doc, key => !key.startsWith('carve-')), blocks => {
    const written = pandocToCarve({ ...doc, meta: {}, blocks }, options);
    metaWarnings.push(...written.warnings);
    return written.carve;
  }, message => metaWarnings.push(message));
  const { ast, warnings } = pandocToCarveAst(hasFrontmatter(doc) ? doc : { ...doc, meta: pickMeta(doc, key => key.startsWith('carve-')) });
  warnings.push(...metaWarnings);
  const spelled = structuredClone(ast);
  if (frontmatter) spelled.children.unshift({ type: 'frontmatter', format: 'yaml', value: frontmatter });
  const addEmptyItemComments = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(addEmptyItemComments); return; }
    const node = value as Record<string, unknown>;
    if (node.type === 'list_item' && Array.isArray(node.children) && node.children.length === 0) {
      node.children.push({ type: 'comment', form: 'line', value: '' });
      warnings.push('empty-list-item-spelled: an empty item uses a nonrendering comment in Carve source');
    }
    for (const child of Object.values(node)) addEmptyItemComments(child);
  };
  addEmptyItemComments(spelled);
  spellInlines(spelled, warnings, options.extensions ?? true);
  const output = writeWithDiagnostics(spelled);
  warnings.push(...output.diagnostics.map(d => `${d.code}: ${d.message}`));
  // The engine can elide an all-empty table without emitting a loss diagnostic.
  if (output.source === '') for (const node of ast.children) if (node.type === 'table') {
    warnings.push('structure-unspellable: an empty table node has no spelling in Carve source here');
    for (const group of node.children) if (group.attrs) warnings.push(`field-unspellable: the field attrs of a ${group.type} node has no spelling in Carve source here`);
  }
  return { carve: output.source, warnings };
}
