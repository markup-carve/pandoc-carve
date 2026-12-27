import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SMART_PUNCTUATION } from '@markup-carve/carve';
import { carveAstToPandoc, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';

const smart = kind => { const { glyph, source } = SMART_PUNCTUATION.find(entry => entry.kind === kind); return { type: 'smart_punctuation', kind, glyph, source }; };
const text = value => ({ type: 'text', value });
const paragraph = children => ({ type: 'document', astVersion: '3.0', children: [{ type: 'paragraph', children }] });
const shape = nodes => nodes.map(node => node.t === 'Quoted' ? [node.c[0].t, shape(node.c[1])] : node.t === 'Str' ? node.c : node.t === 'Span' ? node.c[0][2][0][1] : node.t);

test('a paragraph of 70,000 words converts to Pandoc', () => {
  const { doc, warnings } = carveToPandoc('word '.repeat(70_000));
  assert.deepEqual(warnings, []);
  assert.equal(doc.blocks[0].c.filter(node => node.t === 'Str').length, 70_000);
});

test('a Pandoc paragraph of 70,000 words converts to Carve', () => {
  const words = Array.from({ length: 140_000 }, (_, i) => i % 2 ? { t: 'Space' } : { t: 'Str', c: 'word' }).slice(0, -1);
  const doc = { 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'Para', c: words }] };
  assert.equal(pandocToCarveAst(doc).ast.children[0].children.length, words.length);
  assert.equal(pandocToCarve(doc).carve.trim().split(' ').length, 70_000);
});

test('unmatched, nested and crossing quotes keep their pairs', () => {
  const convert = children => shape(carveAstToPandoc(paragraph(children)).doc.blocks[0].c);
  const [ls, rs, ld, rd] = ['left_single_quote', 'right_single_quote', 'left_double_quote', 'right_double_quote'];
  assert.deepEqual(convert([smart(ls), text('a'), smart(ls), text('b'), smart(rs)]), [ls, 'a', ['SingleQuote', ['b']]]);
  assert.deepEqual(convert([smart(ld), text('a'), smart(ls), text('b'), smart(rs), smart(rd)]), [['DoubleQuote', ['a', ['SingleQuote', ['b']]]]]);
  assert.deepEqual(convert([smart(ld), smart(ls), text('a'), smart(rd), text('b'), smart(rs)]), [['DoubleQuote', [ls, 'a']], 'b', rs]);
  assert.deepEqual(convert([smart(rd), smart(ld), text('a')]), [rd, ld, 'a']);
});

test('unmatched opening quotes take linear time', () => {
  const time = lines => {
    const ast = paragraph(Array.from({ length: lines }, () => [smart('left_single_quote'), text('Twas a day.')]).flat());
    const start = performance.now();
    carveAstToPandoc(ast);
    return performance.now() - start;
  };
  time(5_000);
  const small = Math.min(time(10_000), time(10_000), time(10_000));
  assert.ok(time(80_000) < Math.max(small, 20) * 30);
});
