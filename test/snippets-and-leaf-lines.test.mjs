import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';

const LEAF = '::youtube[dQw4w9WgXcQ]{title=Demo width=640}\n';

test('a leaf extension line becomes a carve-extension Div around its label', () => {
  const { doc } = carveToPandoc(LEAF);
  assert.deepEqual(doc.blocks, [{ t: 'Div', c: [
    ['', ['carve-extension'], [['title', 'Demo'], ['width', '640'], ['name', 'youtube']]],
    [{ t: 'Para', c: [{ t: 'Str', c: 'dQw4w9WgXcQ' }] }],
  ] }]);
});

for (const source of [LEAF, '::note-box[A *rich* label]{#id .wide}\n', '::empty[]\n', '::youtube[a]{.carve-extension name=foo}\n']) {
  test(`a leaf extension line survives Pandoc JSON: ${source.trim()}`, () => {
    assert.equal(pandocToCarve(carveToPandoc(source).doc).carve, source);
  });
}

test('a carve-extension Div that cannot be a leaf line stays a div', () => {
  const para = { t: 'Para', c: [{ t: 'Str', c: 'a' }] };
  const read = (name, blocks) => pandocToCarveAst({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [
    { t: 'Div', c: [['', ['carve-extension'], [['name', name]]], blocks] },
  ] }).ast.children[0].type;
  assert.equal(read('ok', [para]), 'leaf_extension');
  assert.equal(read('ok', [para, para]), 'div');
  assert.equal(read('bad-', [para]), 'div');
});

test('snippet uses convert as their copies and the definition produces nothing', () => {
  const { doc } = carveToPandoc('{$p}: Carve\n\nUse {{ $p }} here.\n\n{{ $p }}\n');
  assert.deepEqual(doc.blocks, [
    { t: 'Para', c: [{ t: 'Str', c: 'Use' }, { t: 'Space' }, { t: 'Str', c: 'Carve' }, { t: 'Space' }, { t: 'Str', c: 'here.' }] },
    { t: 'Para', c: [{ t: 'Str', c: 'Carve' }] },
  ]);
});

test('an unresolved snippet use converts as its spelling', () => {
  const expected = [{ t: 'Para', c: [{ t: 'Str', c: '{{' }, { t: 'Space' }, { t: 'Str', c: '$no' }, { t: 'Space' }, { t: 'Str', c: '}}' }] }];
  assert.deepEqual(carveToPandoc('{{ $no }}\n').doc.blocks, expected);
  assert.deepEqual(carveAstToPandoc(JSON.stringify(carveToCarveAst('{{ $no }}\n'))).doc.blocks, expected);
});

test('a cyclic snippet use is reported as a loss', () => {
  const { warnings } = carveToPandoc('{$x}: {{ $x }}\n\n{{ $x }}\n');
  assert.ok(warnings.some((warning) => warning.startsWith('snippet-cycle')), warnings.join(' | '));
});
