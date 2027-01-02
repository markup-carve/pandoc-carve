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
/** The attributes the bridge writes a checksum for, one of which stands next to it. */
const CARRIERS: Record<string, string[]> = { 'carve-caption-check': ['carve-caption'], 'carve-title-check': ['carve-title'], 'carve-body-check': ['carve-title', 'carve-group-label'], 'carve-note-check': ['key'] };
/** Takes the checksums out of the attributes. An attribute of the author can have the same name, and stands before the one of the bridge. */
export function takeChecks(keyValues: Attr[2], names: string[]): { rest: Attr[2]; checks: Record<string, string> } {
  const found = names.filter(name => keyValues.some(([key]) => CARRIERS[name]!.includes(key)))
    .map(name => keyValues.filter(([key, value]) => key === name && CHECK_VALUE.test(value)).at(-1))
    .filter(entry => entry !== undefined);
  return { rest: keyValues.filter(entry => !found.includes(entry)), checks: Object.fromEntries(found) };
}
export const CAPTION_CHECKS = ['carve-caption-check'];
export const OPENING_CHECKS = ['carve-title-check', 'carve-body-check'];
export const NOTE_CHECKS = ['carve-note-check'];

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
