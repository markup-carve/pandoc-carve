import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { carveAstToPandoc, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';
import { findPandoc, pandocRender } from './helpers.mjs';

// Pandoc's Cite and Carve's :cite[...] extension stand for each other in source.
const pandoc = findPandoc();
const read = (source) => JSON.parse(execFileSync(pandoc, ['-f', 'markdown', '-t', 'json'], { input: source, encoding: 'utf8' }));
const record = (id, extra = {}) => ({ citationId: id, citationPrefix: [], citationSuffix: [], citationMode: { t: 'NormalCitation' }, citationNoteNum: 1, citationHash: 0, ...extra });
const doc = (...records) => ({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'Para', c: [{ t: 'Cite', c: [records, [{ t: 'Str', c: `[${records.map((x) => `@${x.citationId}`).join('; ')}]` }]] }] }] });
const cite = (source) => carveToPandoc(source).doc.blocks[0].c[0];
/** Pandoc joins `p.` and its number with a no-break space; Carve source has a space. */
const plain = (nodes) => nodes.map((x) => (x.t === 'Str' ? x.c : ' ')).join('').replaceAll('\u00a0', ' ');
const records = (blocks) => blocks[0].c.find((x) => x.t === 'Cite').c[0].map((x) => [x.citationId, x.citationMode.t, plain(x.citationPrefix), plain(x.citationSuffix)]);

for (const [markdown, carve] of [
  ['[@doe1990]', ':cite[doe1990]'],
  ['[see @doe, p. 4]', ':cite[doe]{prefix=see locator="p. 4"}'],
  ['[see @a; @b, pp. 4-5]', ':cite[a; b]{prefix=see locator="pp. 4-5"}'],
  ['[@doe and more]', ':cite[doe]{suffix="and more"}'],
  ['@doe', ':cite[doe]{mode=author-in-text}'],
  ['@doe [p. 4]', ':cite[doe]{locator="p. 4" mode=author-in-text}'],
  ['[-@doe]', ':cite[doe]{mode=suppress-author}'],
]) test(`cite: ${markdown} is ${carve} in both directions`, { skip: !pandoc && 'pandoc not found' }, () => {
  const foreign = read(`${markdown}\n`);
  const written = pandocToCarve(foreign);
  // A value whose only spaces are no-break spaces needs no quotes.
  assert.equal(written.carve.trim().replaceAll('\u00a0', ' ').replaceAll('"', ''), carve.replaceAll('"', ''));
  assert.deepEqual(written.warnings, []);
  const back = carveToPandoc(`${carve}\n`);
  assert.deepEqual(records(back.doc.blocks), records(foreign.blocks));
  assert.deepEqual(back.warnings, []);
});

test('cite: the document that Pandoc wrote comes back node for node', () => {
  const input = doc(record('doe1990'));
  assert.deepEqual(carveToPandoc(pandocToCarve(input).carve).doc.blocks, input.blocks);
});

test('cite: a group that the extension cannot hold still reports its loss', () => {
  const str = (c) => ({ t: 'Str', c });
  const page = { citationSuffix: [str(','), { t: 'Space' }, str('p.'), { t: 'Space' }, str('1')] };
  for (const records of [
    [record('a', page), record('b')],
    [record('a'), record('b', { citationPrefix: [str('see')] })],
    [record('a', { citationMode: { t: 'AuthorInText' } }), record('b')],
    [record('a', { citationPrefix: [{ t: 'Emph', c: [str('see')] }] })],
    [record('a', { citationSuffix: [str('x')] })],
    [record('a;b')],
  ]) {
    const { warnings } = pandocToCarve(doc(...records));
    assert.match(warnings.join('\n'), /structure-unspellable: .*citation_group/u, JSON.stringify(records));
  }
});

test('cite: a key with Carve syntax in it stays one key', () => {
  for (const key of ['a--b', 'x_y_z', "o'neil", 'a*b*', 'doi:10.1/x.y', 'a...b', 'a]b']) {
    const { carve, warnings } = pandocToCarve(doc(record(key)));
    assert.deepEqual(warnings, [], key);
    assert.equal(cite(carve).c[0][0].citationId, key, carve);
  }
});

test('cite: what the records cannot hold rides a Span around the Cite', () => {
  for (const source of [':cite[a;b]', ':cite[doe]{#x .y locator="p. 4"}', ':cite[a; b]{mode=author-in-text}', ':cite[doe]{locator="p. 4" suffix=end}', ':cite[doe]{data-x=1}', ':cite[a]{carve-cite=mine name=b}', ':cite[a;\nb]', ':cite[a\n; b]', ':cite[a\nb]']) {
    const { doc: out } = carveToPandoc(`${source}\n`);
    const [span] = out.blocks[0].c;
    assert.equal(span.t, 'Span', source);
    assert.equal(span.c[1][0].t, 'Cite', source);
    assert.equal(pandocToCarve(out).carve.trim(), source);
    assert.equal(pandocToCarveAst(out).ast.children[0].children[0].type, 'inline_extension');
  }
});

test('cite: other writers do not see the carrier', { skip: !pandoc && 'pandoc not found' }, () => {
  const out = pandocRender(pandoc, preparePandocForWriter(carveToPandoc(':cite[a;b]\n').doc, 'html'), 'html');
  assert.match(out, /data-cites="a b"/u);
  assert.doesNotMatch(out, /carve/u);
  const own = pandocRender(pandoc, preparePandocForWriter(carveToPandoc('[see]{carve-cite=mine} :cite[a]{carve-cite=mine}\n').doc, 'html'), 'html');
  assert.equal(own.match(/data-carve-cite="mine"/gu)?.length, 2);
});

test('cite: a line break in a key is a space', () => {
  assert.equal(cite(':cite[a\nb]\n').c[1][0].c[0][0].citationId, 'a b');
});

test('cite: a key with a field of its own is not taken for plain text', () => {
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'paragraph', children: [{ type: 'inline_extension', name: 'cite', children: [{ type: 'text', value: 'a', attrs: { classes: ['tag'] } }] }] }] };
  const { doc: out, warnings } = carveAstToPandoc(ast);
  assert.doesNotMatch(JSON.stringify(out), /"Cite"/u);
  assert.ok(warnings.length);
});

test('cite: the keys survive citeproc', { skip: !pandoc && 'pandoc not found' }, () => {
  const source = '---yaml\nreferences:\n- id: a\n  title: T\n  author: [{family: Smith}]\n  issued: 2020\n---\n\n:cite[a]{locator="p. 4"} and :cite[a]{#t locator="p. 4"}.\n';
  const { doc: out } = carveToPandoc(source);
  const cited = JSON.parse(execFileSync(pandoc, ['-f', 'json', '-t', 'json', '--citeproc'], { input: JSON.stringify(out), encoding: 'utf8' }));
  assert.match(JSON.stringify(cited.blocks[0]), /Smith/u);
  assert.match(pandocToCarve(cited).carve, /:cite\[a\]\{locator="p. 4"\} and :cite\[a\]\{#t locator="p. 4"\}/u);
});

test('cite: a formatted locator is not cut to its text', { skip: !pandoc && 'pandoc not found' }, () => {
  const { ast } = pandocToCarveAst(read('[@a, p. 4, see [note](link)]\n'));
  assert.ok(JSON.stringify(ast).includes('"href":"link"'));
  assert.match(pandocToCarve(read('[@a, p. 4, see [note](link)]\n')).warnings.join('\n'), /structure-unspellable/u);
});

test('cite: a citation directly after a word stays a citation', { skip: !pandoc && 'pandoc not found' }, () => {
  for (const before of ['foo', '\u6f22', '4']) {
    const { carve, warnings } = pandocToCarve(read(`${before}[@a]\n`));
    assert.equal(carve, `${before}[:cite[a]]{}\n`);
    assert.deepEqual(warnings, []);
    assert.equal(JSON.stringify(carveToPandoc(carve).doc).match(/"citationId":"a"/gu)?.length, 1);
  }
});

test('cite: citations and notes share one count, as in Pandoc', { skip: !pandoc && 'pandoc not found' }, () => {
  const foreign = read('[@x; @y] then [@z] and @w n^[see [@n1] and [@n2]] after [@q]\n\n# H [@h]\n\nx^[plain] [@last]\n\n| [@t] | b |\n|---|---|\n| c | d |\n\n: Cap [@u]\n');
  const numbers = (value) => [...JSON.stringify(value).matchAll(/"citationNoteNum":(\d+)/gu)].map((x) => Number(x[1]));
  assert.deepEqual(numbers(foreign.blocks), [1, 1, 2, 3, 4, 4, 5, 6, 8, 10, 9]);
  assert.deepEqual(numbers(carveToPandoc(pandocToCarve(foreign).carve).doc.blocks), numbers(foreign.blocks));
});

test('cite: content that names no key keeps the extension fallback', () => {
  for (const source of [':cite[]', ':cite[;]', ':cite[*a*]']) {
    const { doc: out, warnings } = carveToPandoc(`${source}\n`);
    assert.ok(!JSON.stringify(out).includes('"Cite"'), source);
    assert.deepEqual(warnings, ['inline_extension: cite uses fallback']);
  }
});

test('cite: a Carve citation reaches the citation commands of LaTeX', { skip: !pandoc && 'pandoc not found' }, () => {
  const { doc: out } = carveToPandoc('See :cite[a; b]{locator="p. 4"} and :cite[doe]{#x .y}.\n');
  const latex = pandocRender(pandoc, out, 'latex', ['--biblatex']);
  assert.match(latex, /\\autocites\{a\}\[4\]\{b\}|\\autocites\{a\}\[p\.~4\]\{b\}|\\autocites\{a\}\[p\. 4\]\{b\}/u);
  assert.match(latex, /\\autocite\{doe\}/u);
});
