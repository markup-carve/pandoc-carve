import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parse, treesEqual, validateTree } from '@markup-carve/carve';
import { carveToPandoc, carveAstToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';
import * as P from '../dist/pandoc.js';

const doc = blocks => ({ 'pandoc-api-version': [...P.PANDOC_API_VERSION], meta: {}, blocks });
const firstInline = source => carveToPandoc(source).doc.blocks[0].c[0];

test('0.2 heading exports as a Pandoc Header', () => {
  const result = carveToPandoc('# Title');
  assert.equal(result.doc.blocks[0].t, 'Header');
  assert.equal(result.doc.blocks[0].c[1][0], 'Title');
});
test('generated heading ID survives a JSON round trip as generated', () => {
  const source = '# Title';
  const initial = parse(source);
  const result = pandocToCarve(carveAstToPandoc(initial).doc);
  assert.ok(treesEqual(initial, parse(result.carve)));
});
test('0.2 braced underline exports as Underline', () => assert.equal(firstInline('{_x_}').t, 'Underline'));
test('0.2 braced strike exports as Strikeout', () => assert.equal(firstInline('{~x~}').t, 'Strikeout'));
test('0.2 braced highlight exports as a marked Span', () => {
  const inline = firstInline('{=x=}');
  assert.equal(inline.t, 'Span'); assert.ok(inline.c[0][1].includes('mark'));
});
test('0.2 three-star break exports as HorizontalRule', () => assert.equal(carveToPandoc('***').doc.blocks[0].t, 'HorizontalRule'));
test('a hyphen run in a paragraph remains inline punctuation', () => assert.equal(carveToPandoc('a --- b').doc.blocks[0].t, 'Para'));
test('smart punctuation survives a JSON round trip', () => {
  const initial = parse('a --- b');
  assert.ok(treesEqual(initial, parse(pandocToCarve(carveAstToPandoc(initial).doc).carve)));
});
test('tilde fences are plain paragraph content in 0.2', () => assert.equal(carveToPandoc('~~~\nx\n~~~').doc.blocks[0].t, 'Para'));
test('the code fence keeps its payload newline in Pandoc JSON', () => {
  const block = carveToPandoc('```js\na\n```').doc.blocks[0];
  assert.equal(block.t, 'CodeBlock'); assert.equal(block.c[1], 'a\n');
});
test('direct links and autolinks export to Pandoc links', () => {
  assert.equal(firstInline('[x](/u)').t, 'Link');
  assert.equal(firstInline('<https://x.org>').t, 'Link');
});
test('a blocked URL scheme is blanked at the Pandoc sink', () => {
  const result = carveToPandoc('[bad](java\u202ascript:alert(1))');
  assert.equal(result.doc.blocks[0].c[0].c[2][0], '');
  assert.match(result.warnings.join('\n'), /destination-denied/);
});
test('Pandoc JSON import builds a valid 0.2 tree', () => {
  const { ast } = pandocToCarveAst(doc([P.Para([P.Str('one'), P.Space, P.Str('two')])]));
  validateTree(ast);
  assert.equal(ast.astVersion, '3.0');
});
test('Pandoc JSON import uses the 0.2 writer', () => {
  assert.match(pandocToCarve(doc([P.Para([P.Str('one')])])).carve, /one/);
});
test('Pandoc figure short caption is preserved in the tree and reported by writer', () => {
  const figure = P.Figure(P.emptyAttr, [P.Str('Long')], [P.Para([P.Str('body')])], [P.Str('Short')]);
  const { ast } = pandocToCarveAst(doc([figure]));
  assert.equal(ast.children[0].caption.short[0].value, 'Short');
  assert.match(pandocToCarve(doc([figure])).warnings.join('\n'), /short|unspellable/i);
});
test('a Pandoc table with a simple cell can be imported', () => {
  const table = P.Table(P.emptyAttr, null, ['AlignLeft'], [], [{ bodyRows: [P.row([P.cell([P.Para([P.Str('x')])])])] }]);
  const { ast } = pandocToCarveAst(doc([table]));
  assert.equal(ast.children[0].children[0].children[0].children[0].children[0].type, 'cell_paragraph');
});
test('a Pandoc table cell with two paragraphs becomes a list table', () => {
  const table = P.Table(P.emptyAttr, null, ['AlignLeft'], [], [{ bodyRows: [P.row([P.cell([P.Para([P.Str('a')]), P.Para([P.Str('b')])])])] }]);
  const { carve, warnings } = pandocToCarve(doc([table]));
  assert.equal(carve, '{aligns=left}\n::: list-table\n- - a\n\n    b\n:::\n');
  assert.deepEqual(warnings, []);
});
test('the parser groups adjacent task and plain items', () => {
  const ast = parse('- [x] done\n- plain');
  assert.equal(ast.children.length, 1);
  assert.equal(ast.children[0].children.length, 2);
});
test('Pandoc single and double quotes use paired Carve punctuation', () => {
  for (const kind of ['SingleQuote', 'DoubleQuote']) {
    const input = doc([P.Para([P.Quoted(kind, [P.Str('inside')])])]);
    const { ast } = pandocToCarveAst(input);
    assert.deepEqual(ast.children[0].children.map(node => node.type), ['smart_punctuation', 'text', 'smart_punctuation']);
    assert.equal(carveAstToPandoc(ast).doc.blocks[0].c[0].t, 'Quoted');
  }
});
test('Pandoc Example list style survives through a list marker attribute', () => {
  const input = doc([P.OrderedList(1, 'Example', [[P.Plain([P.Str('one')])]], 'TwoParens')]);
  const ast = pandocToCarveAst(input).ast;
  assert.deepEqual(ast.children[0].attrs.keyValues, [['carve-example', '1'], ['carve-example-delimiter', 'TwoParens']]);
  assert.equal(carveAstToPandoc(ast).doc.blocks[0].c[0][1].t, 'Example');
  assert.match(pandocToCarve(input).carve, /carve-example=1/);
});
test('typed root metadata maps through Pandoc metadata', () => {
  const ast = { type: 'document', astVersion: '3.0', children: [], metadata: {
    title: [{ type: 'text', value: 'Title' }], subtitle: [{ type: 'text', value: 'Sub' }],
    authors: ['Ann', 'Bob'], date: '2026-11-14', bibliography: { title: [{ type: 'text', value: 'Book' }], authors: ['A'] },
  } };
  const { doc } = carveAstToPandoc(ast);
  assert.equal(doc.meta.title.t, 'MetaInlines');
  assert.equal(doc.meta.author.t, 'MetaList');
  assert.ok(treesEqual(ast, pandocToCarveAst(doc).ast));
});
test('Pandoc metadata without a typed 0.2 slot is reported', () => {
  const input = doc([]);
  input.meta.abstract = { t: 'MetaBlocks', c: [P.Para([P.Str('Abstract')])] };
  const result = pandocToCarveAst(input);
  assert.match(result.warnings.join('\n'), /metadata abstract: no typed 0.2 slot/);
});
test('decoded include options survive the Pandoc JSON carrier', () => {
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'include', path: 'part.crv', section: 'intro', options: { lines: '1-3', cols: ['A', 'B'], shift: 'auto', code: true } }] };
  assert.ok(treesEqual(ast, pandocToCarveAst(carveAstToPandoc(ast).doc).ast));
});
test('image long description survives the Pandoc JSON carrier', () => {
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'paragraph', children: [{ type: 'image', src: 'a.png', alt: 'A', longDescription: [{ type: 'paragraph', children: [{ type: 'text', value: 'Details' }] }] }] }] };
  assert.ok(treesEqual(ast, pandocToCarveAst(carveAstToPandoc(ast).doc).ast));
});
test('table accessibility fields survive the Pandoc JSON carrier', () => {
  const cell = (value, header, extra = {}) => ({ type: 'table_cell', header, children: [{ type: 'cell_paragraph', children: [{ type: 'text', value }] }], ...extra });
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'table', columns: [{ type: 'table_column' }], children: [
    { type: 'table_head', children: [{ type: 'table_row', children: [cell('Head', true, { attrs: { id: 'h' }, scope: 'col' })] }] },
    { type: 'table_body', children: [{ type: 'table_row', children: [cell('Body', false, { headerIds: ['h'] })] }] },
  ] }] };
  assert.ok(treesEqual(ast, pandocToCarveAst(carveAstToPandoc(ast).doc).ast));
});
for (const [name, source] of [
  ['plain list', '- one\n- two'],
  ['heading and direct link', '# H\n\n[x](/u)'],
  ['link reference definition', '[r]: /u\n\n[x][r]'],
  ['frontmatter', '---\ntitle: T\n---\n\nText.'],
  ['star bullet character', '* a\n* b'],
  ['task mark', '- [x] done'],
  ['footnote reference', '[^n]: Note.\n\nSee[^n].'],
  ['cross-reference', '# H\n\nSee </#H>.'],
  ['autolink', '<https://x.org>'],
  ['figure group with captions', '::: figure\n![a](a.png)\n^ (a) First\n\n![b](b.png)\n^ (b) Second\n:::\n^ Figure #: Both'],
]) test(`${name} preserves tree equality through Pandoc JSON`, () => {
  const original = parse(source);
  const exported = carveAstToPandoc(original);
  const imported = pandocToCarve(exported.doc);
  assert.ok(treesEqual(original, parse(imported.carve)), imported.warnings.join('\n'));
});

test('format probes have a lossless direct bridge baseline', () => {
  const dir = new URL('./fixtures/probes-0.2/', import.meta.url);
  const files = readdirSync(dir).filter(name => name.endsWith('.crv'));
  assert.ok(files.length >= 60);
  for (const file of files) {
    const initial = parse(readFileSync(new URL(file, dir), 'utf8'));
    const back = pandocToCarveAst(carveAstToPandoc(initial).doc).ast;
    assert.ok(treesEqual(initial, back), file);
  }
});
