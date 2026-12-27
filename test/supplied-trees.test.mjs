import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarveAst } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';

const text = value => ({ type: 'text', value });
const paragraph = (value, attrs) => ({ type: 'paragraph', children: [text(value)], ...(attrs ? { attrs } : {}) });
const str = value => ({ t: 'Str', c: value });
const COMPUTED = new Set(['stages', 'generatedId', 'rowspan', 'colspan', 'resolvedAlign']);
/** The tree as an engine writes it when it leaves the computed fields out. */
const authored = source => JSON.parse(JSON.stringify(carveToCarveAst(source), (key, value) => COMPUTED.has(key) ? undefined : value));

test('a supplied tree without span counts keeps its merged cells', () => {
  const source = '| A | < | B |\n| C | D | E |\n| ^ | F | G |\n';
  const { doc, warnings } = carveAstToPandoc(authored(source));
  assert.deepEqual(warnings, []);
  assert.deepEqual(doc.blocks[0].c[4][0][3].map(row => row[1].map(cell => [cell[2], cell[3]])), [[[1, 2], [1, 1]], [[2, 1], [1, 1], [1, 1]], [[1, 1], [1, 1]]]);
  assert.deepEqual(doc.blocks, carveToPandoc(source).doc.blocks);
});

test('headings keep a link destination through a Carve AST round trip', () => {
  const source = '= Foo Bar\n\n[Foo Bar][] </#Foo-Bar>\n';
  const { ast } = pandocToCarveAst(carveToPandoc(source).doc);
  const { doc } = carveAstToPandoc(ast);
  assert.equal(doc.blocks[0].c[1][0], 'Foo-Bar');
  assert.deepEqual(doc.blocks, carveToPandoc(source).doc.blocks);
});

test('a resolved tree keeps the heading ids it was published with', () => {
  const ast = carveToCarveAst('= Foo Bar\n');
  ast.children[0].generatedId = 'foo-bar';
  assert.equal(carveAstToPandoc(ast).doc.blocks[0].c[1][0], 'foo-bar');
  assert.equal(ast.children[0].generatedId, 'foo-bar');
});

test('published heading ids are kept with the links to them, whatever stages the tree lists', () => {
  for (const stages of [['referenceResolution'], undefined]) {
    const ast = JSON.parse(JSON.stringify(carveToCarveAst('= Foo Bar\n\n[Foo Bar][]\n')).replaceAll('"Foo-Bar"', '"foo-bar"').replaceAll('"#Foo-Bar"', '"#foo-bar"'));
    ast.stages = stages;
    if (!stages) delete ast.stages;
    const { blocks } = carveAstToPandoc(ast).doc;
    assert.equal(blocks[0].c[1][0], 'foo-bar');
    assert.equal(blocks[1].c[0].c[2][0], '#foo-bar');
  }
});

const quoteWith = children => ({ type: 'document', astVersion: '3.0', children: [{ type: 'block_quote', children: [paragraph('Quote')], caption: { type: 'caption', children } }] });

test('a caption keeps each of its blocks', () => {
  const { doc, warnings } = carveAstToPandoc(quoteWith([paragraph('First'), { type: 'code_block', value: 'Code' }, paragraph('Last')]));
  assert.deepEqual(warnings, []);
  const expected = [{ t: 'Para', c: [str('First')] }, { t: 'CodeBlock', c: [['', [], []], 'Code'] }, { t: 'Para', c: [str('Last')] }];
  assert.deepEqual(doc.blocks[0].c[1][1], expected);
  for (const format of ['html', 'latex', 'typst']) assert.deepEqual(preparePandocForWriter(doc, format).blocks[0].c[1][1], expected);
});

test('a caption of one paragraph stays a Plain, and its attributes survive', () => {
  assert.deepEqual(carveAstToPandoc(quoteWith([paragraph('Only')])).doc.blocks[0].c[1][1], [{ t: 'Plain', c: [str('Only')] }]);
  const { doc } = carveAstToPandoc(quoteWith([paragraph('Only', { id: 'x' })]));
  assert.deepEqual(preparePandocForWriter(doc, 'latex').blocks[0].c[1][1], [{ t: 'Div', c: [['x', [], []], [{ t: 'Para', c: [str('Only')] }]] }]);
});

test('a comment in a caption stays in its carrier', () => {
  const ast = quoteWith([paragraph('Only'), { type: 'comment', form: 'braced', value: 'c' }]);
  const { doc } = carveAstToPandoc(ast);
  assert.deepEqual(doc.blocks[0].c[1][1], [{ t: 'Plain', c: [str('Only')] }]);
  assert.deepEqual(pandocToCarveAst(doc).ast.children[0].caption.children, ast.children[0].caption.children);
});

test('a numbered caption paragraph with attributes takes the number of the writer', () => {
  const ast = carveToCarveAst('![a](a.png)\n^ First\n\n{#sun}\n![b](b.png)\n^ Figure #: The sun\n\n</#sun>\n');
  ast.children[1].caption.children[0].attrs = { classes: ['c'] };
  const { blocks } = preparePandocForWriter(carveAstToPandoc(ast).doc, 'latex');
  const div = blocks[1].c[1][1][0];
  assert.deepEqual(div, { t: 'Div', c: [['', ['c'], []], [{ t: 'Para', c: [str('The'), { t: 'Space' }, str('sun')] }]] });
  const edited = carveAstToPandoc(ast).doc;
  edited.blocks[1].c[1][1][0].c[1].push({ t: 'Para', c: [str('More')] });
  assert.deepEqual(preparePandocForWriter(edited, 'latex').blocks[1].c[1][1][0].c[1][1], { t: 'Para', c: [str('More')] });
  assert.ok(JSON.stringify(blocks[2]).includes('{"t":"Str","c":"2"}'), JSON.stringify(blocks[2]));
});

test('a table caption keeps each of its blocks', () => {
  const ast = carveToCarveAst('| a |\n^ Short\n');
  ast.children[0].caption.children = [paragraph('One'), paragraph('Two')];
  assert.deepEqual(carveAstToPandoc(ast).doc.blocks[0].c[1][1], [{ t: 'Para', c: [str('One')] }, { t: 'Para', c: [str('Two')] }]);
});

const headColumns = (source, format = 'html') => preparePandocForWriter(carveToPandoc(source).doc, format).blocks[0].c[4].map(body => body[1]);

test('leading header cells become the row head of a table body', () => {
  assert.deepEqual(headColumns('|= City |= Value |\n|= Paris | 1 |\n|= Berlin | 2 |\n'), [1]);
  assert.deepEqual(headColumns('|= A |= B |= C |\n|= a |= b | 1 |\n|= ^ |= c | 2 |\n'), [2]);
  assert.deepEqual(headColumns('|= A |= B |\n|= a | 1 |\n| b | 2 |\n'), [0]);
  assert.deepEqual(headColumns('| a | 1 |\n'), [0]);
  // The count stays out of Pandoc JSON, where each cell carries its own header field.
  assert.deepEqual(headColumns('|= A |= B |\n|= a | 1 |\n', 'json'), [0]);
});

test('an explicit row head count is kept', () => {
  assert.deepEqual(headColumns('{body-rows=1,1 body-header-rows=0,0 body-header-cols=1,0}\n| a | 1 |\n| b | 2 |\n'), [1, 0]);
});

test('a row head never splits a merged cell', () => {
  assert.deepEqual(headColumns('|= A |= B |= C |\n|= a | < | 1 |\n|= b |= c | 2 |\n'), [2]);
  assert.deepEqual(headColumns('|= A |= B |= C |\n|= a | < | 1 |\n|= b | c | 2 |\n'), [0]);
});
