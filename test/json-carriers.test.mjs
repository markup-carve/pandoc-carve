import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarve, pandocToCarveAst, treesEqual } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';

const str = value => ({ t: 'Str', c: value });
const Space = { t: 'Space' };

for (const [name, source] of [
  ['a thematic break with attributes', '{#x .c}\n***\n\n[back](#x)\n'],
  ['a definition list with attributes', '{#d k=v}\n:: cat\n: animal\n'],
  ['frontmatter with attributes', '{#i}\n---yaml\ntitle: T\n---\n\nText\n'],
  ['comments between table rows', '| A | B |\n%% one\n%% two\n| C | D |\n'],
  ['comments in each table section', '|= A |\n%% head\n| B |\n%% body\n| C |\n%% end\n'],
  ['runs of spaces in a line block', '::: |\n/a  b/ c   d\n*x*  [y  z](u) "p  q" `r`  s\n:::\n'],
  ['indentation in a line block', '::: |\none\n  two  three\n    *four*\n:::\n'],
]) test(`${name} survives a JSON round trip`, () => {
  const original = carveToCarveAst(source);
  const { doc, warnings } = carveToPandoc(source);
  assert.deepEqual(warnings, []);
  const back = pandocToCarveAst(doc);
  assert.deepEqual(back.warnings, []);
  assert.ok(treesEqual(original, back.ast));
  assert.ok(treesEqual(original, carveToCarveAst(pandocToCarve(doc).carve)));
});

test('writers get the attributes of a thematic break and a definition list, and no carrier', () => {
  const native = source => preparePandocForWriter(carveToPandoc(source).doc, 'html').blocks[0];
  assert.deepEqual(native('{#x}\n***\n'), { t: 'Div', c: [['x', [], []], [{ t: 'HorizontalRule' }]] });
  assert.deepEqual(native('{#d}\n:: cat\n: animal\n').c[0], ['d', [], []]);
  assert.equal(native('***\n').t, 'HorizontalRule');
  assert.deepEqual(native('| A |\n%% c\n| B |\n').c[0], ['', [], []]);
});

test('frontmatter with attributes still gives its metadata to Pandoc', () => {
  const { doc } = carveToPandoc('{#i}\n---yaml\ntitle: T\n---\n');
  assert.deepEqual(doc.meta, { title: { t: 'MetaInlines', c: [str('T')] } });
  assert.deepEqual(preparePandocForWriter(doc, 'html').blocks, []);
  assert.equal(pandocToCarve(doc).carve.match(/title: T/gu).length, 1);
});

test('writers get a run of spaces in a line block as no-break spaces', () => {
  const { doc } = carveToPandoc('::: |\n/a  b/ c\n  d  e !`f  g`\n:::\n');
  assert.deepEqual(doc.blocks[0].c[0], [{ t: 'Emph', c: [str('a'), Space, Space, str('b')] }, Space, str('c')]);
  assert.deepEqual(preparePandocForWriter(doc, 'html').blocks[0].c, [
    [{ t: 'Emph', c: [str('a\u00a0\u00a0b')] }, Space, str('c')],
    [str('\u00a0\u00a0d\u00a0\u00a0e'), Space, str('f'), Space, Space, str('g')],
  ]);
});

test('a note in a line block keeps ordinary spacing', () => {
  const { doc } = carveToPandoc('::: |\na[^n]  b\n:::\n\n[^n]: x  y\n');
  const note = doc.blocks[0].c[0][1].c[1][0];
  assert.deepEqual(note.c, [{ t: 'Para', c: [str('x'), Space, str('y')] }]);
  assert.deepEqual(doc.blocks[0].c[0].slice(2), [Space, Space, str('b')]);
});

test('attributes without a Pandoc slot are reported', () => {
  assert.deepEqual(carveToPandoc('{#i}\n```=html\n<b>\n```\n').warnings, ['raw_block: attributes have no Pandoc slot']);
  const line = { type: 'line', attrs: { id: 'i' }, children: [{ type: 'text', value: 'x', attrs: { id: 'j' } }] };
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'line_block', children: [line] }] };
  assert.deepEqual(carveAstToPandoc(ast).warnings, ['line: attributes have no Pandoc slot', 'text: attributes have no Pandoc slot']);
});
