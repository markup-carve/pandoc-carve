import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { carveToPandoc, pandocToCarve } from '../dist/index.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const str = (c) => ({ t: 'Str', c });
const cite = { t: 'Cite', c: [[{ citationId: 'doe', citationPrefix: [], citationSuffix: [str(','), { t: 'Space' }, str('p.'), { t: 'Space' }, str('4')], citationMode: { t: 'NormalCitation' }, citationNoteNum: 1, citationHash: 0 }], [str('[@doe, p. 4]')]] };
const cell = (...texts) => [['', [], []], { t: 'AlignDefault' }, 1, 1, texts.map((x) => ({ t: 'Para', c: [str(x)] }))];
const table = { t: 'Table', c: [['', [], []], [null, []], [[{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }], [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }]], [['', [], []], []], [[['', [], []], 0, [], [[['', [], []], [cell('a', 'b'), cell('c')]]]]], [['', [], []], []]] };
const doc = (blocks, meta = {}) => ({ 'pandoc-api-version': [1, 23, 1], meta, blocks });
const run = (args, input) => spawnSync(process.execPath, [cli, '-', '-f', 'json', ...args], { input: JSON.stringify(input), encoding: 'utf8' });

test('no extensions: a citation is its text and reports a loss', () => {
  const blocks = [{ t: 'Para', c: [str('see'), { t: 'Space' }, cite] }];
  assert.match(pandocToCarve(doc(blocks)).carve, /:cite\[doe\]/u);
  const { carve, warnings } = pandocToCarve(doc(blocks), { extensions: false });
  assert.doesNotMatch(carve, /:cite/u);
  assert.match(carve, /@doe, p\. 4/u);
  assert.ok(warnings.length);
});

test('no extensions: a table with block cells is a pipe table and reports a loss', () => {
  assert.match(pandocToCarve(doc([table])).carve, /::: list-table/u);
  const { carve, warnings } = pandocToCarve(doc([table]), { extensions: false });
  assert.equal(carve, '| a b | c |\n');
  assert.ok(warnings.length);
});

test('no extensions: markup in a citation stays text', () => {
  const citation = (key, suffix, mode = 'NormalCitation') => ({ t: 'Cite', c: [[{ citationId: key, citationPrefix: [], citationSuffix: suffix, citationMode: { t: mode }, citationNoteNum: 1, citationHash: 0 }], [str(key)]] });
  const text = (node) => (node.t === 'Str' ? node.c : node.t === 'Space' || node.t === 'SoftBreak' ? ' ' : Array.isArray(node.c) ? node.c.map((x) => (x?.t ? text(x) : '')).join('') : '');
  for (const [node, shown] of [
    [citation('doe', [str(','), { t: 'Space' }, str('see'), { t: 'Space' }, str(':cite[abc]')]), '[@doe, see :cite[abc]]'],
    [citation('doe', [str('4')], 'AuthorInText'), '@doe [4]'],
    [citation('doe', [{ t: 'Space' }, str('a|b')]), '[@doe a|b]'],
  ]) {
    const { carve } = pandocToCarve(doc([{ t: 'Para', c: [node] }]), { extensions: false });
    const [block] = carveToPandoc(carve).doc.blocks;
    assert.equal(text(block), shown);
    assert.doesNotMatch(JSON.stringify(block), /"(?:Cite|Span|Link)"/u);
  }
  const row = structuredClone(table);
  row.c[4][0][3][0][1][0][4] = [{ t: 'Plain', c: [citation('doe', [{ t: 'Space' }, str('a|b')])] }];
  assert.equal(carveToPandoc(pandocToCarve(doc([row]), { extensions: false }).carve).doc.blocks[0].c[2].length, 2);
});

test('a citation written as text keeps links, images, modes and one line', () => {
  const record = (key, suffix = [], mode = 'NormalCitation') => ({ citationId: key, citationPrefix: [], citationSuffix: suffix, citationMode: { t: mode }, citationNoteNum: 1, citationHash: 0 });
  const write = (...records) => pandocToCarve(doc([{ t: 'Para', c: [{ t: 'Cite', c: [records, [str('x')]] }] }]), { extensions: false }).carve;
  const url = 'https://example.com';
  assert.match(write(record('doe', [str(','), { t: 'Space' }, { t: 'Link', c: [['', ['uri'], []], [str(url)], [url, '']] }])), /example\.com/u);
  assert.match(write(record('doe', [{ t: 'Space' }, { t: 'Image', c: [['', [], []], [str('alpha')], ['i.png', '']] }])), /alpha/u);
  assert.match(write(record('doe', [], 'AuthorInText'), record('smith', [], 'SuppressAuthor')), /\+\\?@doe; -\\?@smith/u);
  assert.match(write(record('doe', [str(','), { t: 'Space' }, str('see\u00a0this')])), /see(?:\u00a0|\\ )this/u);
  assert.match(write(record('doe', [{ t: 'Space' }, { t: 'Emph', c: [{ t: 'Note', c: [{ t: 'Para', c: [str('Appendix')] }] }] }, { t: 'RawInline', c: ['html', 'raw'] }])), /Appendixraw/u);
  const indexed = carveToPandoc(':index[widget]widget\n').doc.blocks[0].c;
  assert.match(write(record('doe', [{ t: 'Space' }, ...indexed])), /doe widget\]/u);
  const math = write(record('doe', [{ t: 'Space' }, { t: 'Math', c: [{ t: 'InlineMath' }, 'x\n\n:cite[abc]'] }]));
  const { blocks } = carveToPandoc(math).doc;
  assert.equal(blocks.length, 1);
  assert.doesNotMatch(JSON.stringify(blocks), /"Cite"/u);
});

test('no extensions: small caps are core Carve', () => {
  const { carve, warnings } = pandocToCarve(doc([{ t: 'Para', c: [{ t: 'SmallCaps', c: [str('x')] }] }]), { extensions: false });
  assert.equal(carve, '[x]{.smallcaps}\n');
  assert.deepEqual(warnings, []);
});

test('no extensions: metadata follows the option', () => {
  const { carve } = pandocToCarve(doc([], { abstract: { t: 'MetaBlocks', c: [table, { t: 'Para', c: [cite] }] } }), { extensions: false });
  assert.doesNotMatch(carve, /list-table|:cite/u);
});

test('cli: --no-extensions writes core Carve and works with --fail-on-loss', () => {
  const result = run(['-t', 'carve', '--no-extensions', '--fail-on-loss'], doc([table]));
  assert.equal(result.stdout, '| a b | c |\n');
  assert.equal(result.status, 3);
  assert.equal(run(['-t', 'carve', '--fail-on-loss'], doc([table])).status, 0);
});

test('cli: --no-extensions needs -t carve', () => {
  const result = run(['-t', 'html', '--no-extensions'], doc([table]));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--no-extensions only applies to -t carve/u);
});
