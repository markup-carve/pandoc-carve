/** Tells whether the Pandoc content next to a saved Carve form still is what the bridge wrote. */
import { type Attr, type Block, type Inline, type PandocDoc, type PandocNode } from './pandoc.js';

const isNode = (value: unknown): value is PandocNode => Boolean(value) && typeof value === 'object' && typeof (value as PandocNode).t === 'string';
export function checksum(text: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  return hash >>> 0;
}
const isNoteReference = (node: PandocNode): boolean => node.t === 'Span' && (node.c as [Attr, unknown])[0][1].includes('carve-footnote-ref');
/** The blocks of the note in a footnote reference, unless a filter replaced the note. */
export function noteBlocks(node: PandocNode): Block[] | undefined {
  const content = (node.c as [Attr, Inline[]])[1];
  return content.length === 1 && content[0]!.t === 'Note' ? content[0]!.c as Block[] : undefined;
}
/** A note has a checksum of its own, and citeproc rewrites the content and the numbers of a citation. */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value === null || typeof value !== 'object') return value;
  if (!isNode(value)) return Object.entries(value).filter(([key]) => key !== 'citationNoteNum' && key !== 'citationHash').sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, comparable(item)]);
  if (value.t === 'Cite') return ['Cite', comparable((value.c as unknown[])[0])];
  if (isNoteReference(value) && noteBlocks(value)) return ['Note', comparable((value.c as unknown[])[0])];
  return value.c === undefined ? [value.t] : [value.t, comparable(value.c)];
}
export const shownChecksum = (value: unknown): string => `fnv1a:${checksum(JSON.stringify(comparable(value)))}`;
/** Pandoc JSON from an older bridge has no checksum, so its saved form counts as current. */
export const isShown = (value: unknown, saved: string | undefined): boolean => saved === undefined || saved === shownChecksum(value);

const CHECK_VALUE = /^fnv1a:\d+$/u;
/** Takes the checksums out of the attributes. Only the bridge writes a value of this form. */
export function takeChecks(keyValues: Attr[2], names: string[]): { rest: Attr[2]; checks: Record<string, string> } {
  const isCheck = ([key, value]: [string, string]): boolean => names.includes(key) && CHECK_VALUE.test(value);
  return { rest: keyValues.filter(entry => !isCheck(entry)), checks: Object.fromEntries(keyValues.filter(isCheck)) };
}
export const CAPTION_CHECKS = ['carve-caption-check'];
export const OPENING_CHECKS = ['carve-title-check', 'carve-body-check'];
export const NOTE_CHECKS = ['carve-note-check'];
/** The checksums to write, which are none when the author uses one of the names: a key occurs once. */
export const freeChecks = (keyValues: Attr[2] | undefined, names: string[], checks: Attr[2]): Attr[2] => keyValues?.some(([key]) => names.includes(key)) ? [] : checks;

const ALL_CHECKS = new Set([...CAPTION_CHECKS, ...OPENING_CHECKS, ...NOTE_CHECKS]);
/** An extension can keep anything in these fields, also what looks like a node. */
const FREE_FORM = new Set(['data', 'payload', 'props']);
function replaceAuthored<T>(value: T, from: RegExp, to: string): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const items = value.map(item => replaceAuthored(item, from, to));
    return items.some((item, at) => item !== value[at]) ? items as T : value;
  }
  const isNodeObject = typeof (value as { type?: unknown }).type === 'string';
  const replaceField = (key: string, item: unknown): unknown => {
    if (isNodeObject && key === 'attrs') return replaceValues(item as { keyValues?: unknown }, from, to);
    return isNodeObject && FREE_FORM.has(key) ? item : replaceAuthored(item, from, to);
  };
  const entries = Object.entries(value).map(([key, item]) => [key, replaceField(key, item)] as const);
  return entries.some(([key, item]) => item !== (value as Record<string, unknown>)[key]) ? Object.fromEntries(entries) as T : value;
}
function replaceValues(attrs: { keyValues?: unknown } | null | undefined, from: RegExp, to: string): unknown {
  const keyValues = attrs?.keyValues;
  const isAuthored = (entry: unknown): entry is [string, string] => Array.isArray(entry) && ALL_CHECKS.has(entry[0]) && typeof entry[1] === 'string' && from.test(entry[1]);
  if (!Array.isArray(keyValues) || !keyValues.some(isAuthored)) return attrs;
  return { ...attrs, keyValues: keyValues.map(entry => isAuthored(entry) ? [entry[0], entry[1].replace(from, to)] : entry) };
}
/** An authored value in the form of a checksum gets an `=` in front in Pandoc, and loses it on the way back. */
export const markAuthored = <T>(tree: T): T => replaceAuthored(tree, /^(?==*fnv1a:\d+$)/u, '=');
export const unmarkAuthored = <T>(tree: T): T => replaceAuthored(tree, /^=(?==*fnv1a:\d+$)/u, '');

const loneStrong = (block: Block | undefined): Inline[] | undefined => {
  const content = block?.t === 'Para' ? block.c as Inline[] : [];
  return content.length === 1 && content[0]!.t === 'Strong' ? content[0]!.c as Inline[] : undefined;
};
/** The checksums of the title and of a body that opens like one. */
export const openingChecks = (title: Block | undefined, body: Block | undefined): [string, string][] => [
  ...(title ? [['carve-title-check', shownChecksum(title)] as [string, string]] : []),
  ...(loneStrong(body) ? [['carve-body-check', shownChecksum(body)] as [string, string]] : []),
];
type Opening = { title?: 'saved' | Inline[]; label?: 'saved' | Inline[]; body: Block[] };
/** Splits the paragraphs of the title and the group label from the body. A filter may have changed or removed them. */
export function splitOpening(blocks: Block[], hasTitle: boolean, label: Block | undefined, checks: Record<string, string>): Opening {
  const out: Opening = { body: blocks };
  const isBody = (block: Block): boolean => checks['carve-body-check'] !== undefined && isShown(block, checks['carve-body-check']);
  const isLabel = (block: Block): boolean => label !== undefined && shownChecksum(block) === shownChecksum(label);
  // A changed paragraph may read like the next one, which then still follows it.
  const isMoved = (is: (block: Block) => boolean, between: number) => (block: Block): boolean => is(block) && !out.body.slice(1, 2 + between).some(is);
  const take = (isSaved: (block: Block) => boolean, isOther: (block: Block) => boolean): 'saved' | Inline[] | undefined => {
    const [first] = out.body;
    const content = loneStrong(first);
    if (!first || !content) return undefined;
    const saved = isSaved(first);
    if (!saved && isOther(first)) return undefined;
    out.body = out.body.slice(1);
    return saved ? 'saved' : content;
  };
  if (hasTitle) {
    const title = take(block => isShown(block, checks['carve-title-check']), block => isMoved(isLabel, 0)(block) || isMoved(isBody, label ? 1 : 0)(block));
    if (title) out.title = title;
  }
  if (label) {
    const found = take(isLabel, isMoved(isBody, 0));
    if (found) out.label = found;
  }
  return out;
}

/** What Pandoc shows for the footnotes that have a definition in Carve. */
export interface NoteEdits { defined: Set<string>; edited: Map<string, Block[]>; shown: Map<string, Block[]>; conflicts: Set<string> }
export function noteEdits(doc: PandocDoc): NoteEdits {
  const found: NoteEdits = { defined: new Set(), edited: new Map(), shown: new Map(), conflicts: new Set() };
  const texts = new Map<string, string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value === null || typeof value !== 'object') return;
    if (isNode(value) && value.t === 'RawBlock') {
      const [format, source] = value.c as [string, string];
      const node = format === 'carve-tree' ? JSON.parse(source) as { type: string; key?: string } : undefined;
      if (node?.type === 'footnote') found.defined.add(node.key ?? '');
      return;
    }
    if (isNode(value) && isNoteReference(value)) reference(value);
    Object.values(value).forEach(visit);
  };
  const reference = (node: PandocNode): void => {
    const keyValues = (node.c as [Attr, unknown])[0][2];
    const key = Object.fromEntries(keyValues)['key'] ?? '';
    const check = takeChecks(keyValues, NOTE_CHECKS).checks['carve-note-check'];
    const blocks = noteBlocks(node);
    if (!blocks) return;
    const text = shownChecksum(blocks);
    const edited = check !== undefined && check !== text;
    if (texts.has(key) && texts.get(key) !== text && (edited || found.edited.has(key))) found.conflicts.add(key);
    if (!texts.has(key)) { texts.set(key, text); found.shown.set(key, blocks); }
    if (edited && !found.edited.has(key)) found.edited.set(key, blocks);
  };
  visit(doc.meta);
  visit(doc.blocks);
  return found;
}
