import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { render } from '@markup-carve/carve';
import { carveToPandoc, pandocToCarve } from '../dist/index.js';
import { findPandoc } from './helpers.mjs';

// `aligns` cannot leave out a column, so an alignment behind a column without one goes on the cells.
const pandoc = findPandoc();
const read = (source, from) => JSON.parse(execFileSync(pandoc, ['-f', from, '-t', 'json'], { input: source, encoding: 'utf8' }));
const name = { AlignLeft: 'left', AlignRight: 'right', AlignCenter: 'center', AlignDefault: '' };

/** The alignment every cell ends up with, by its text. */
function effective(doc) {
  const [, , columns, head, bodies, foot] = doc.blocks.find((x) => x.t === 'Table').c;
  const out = {};
  for (const rows of [head[1], ...bodies.flatMap((x) => [x[2], x[3]]), foot[1]]) {
    const covered = [];
    for (const [, cells] of rows) {
      let at = 0;
      for (const [, align, rowspan, colspan, blocks] of cells) {
        while (covered[at]) covered[at++]--;
        out[blocks[0]?.c[0]?.c] = name[align.t === 'AlignDefault' ? columns[at][0].t : align.t];
        for (let i = 0; i < colspan; i++) covered[at++] = rowspan - 1;
      }
      for (; at < columns.length; at++) if (covered[at]) covered[at]--;
    }
  }
  return out;
}

const cases = {
  'an unaligned column first': ['markdown', '| a | b | c |\n|---|:-:|--:|\n| d | e | f |\n'],
  'an unaligned column between': ['markdown', '| a | b | c |\n|:--|---|--:|\n| d | e | f |\n'],
  'no header row': ['html', '<table><tr><td>a</td><td align="right">b</td></tr><tr><td>c</td><td align="right">d</td></tr></table>'],
};
for (const [label, [from, source]] of Object.entries(cases)) test(`${label}: every cell keeps its alignment and no text is added`, () => {
  const doc = read(source, from);
  const { carve, warnings } = pandocToCarve(doc);
  assert.doesNotMatch(carve, /aligns/);
  assert.deepEqual(warnings, []);
  assert.deepEqual(effective(carveToPandoc(carve).doc ?? carveToPandoc(carve)), effective(doc));
  assert.doesNotMatch(render(carve), /<p>/);
});

test('a table whose leading columns are all aligned keeps its attribute line', () => {
  assert.match(pandocToCarve(read('| a | b | c |\n|:-:|--:|---|\n| d | e | f |\n', 'markdown')).carve, /^\{aligns=center,right\}\n/);
});

const cell = (text, align = 'AlignDefault', rowspan = 1, colspan = 1) => [['', [], []], { t: align }, rowspan, colspan, [{ t: 'Plain', c: [{ t: 'Str', c: text }] }]];
const row = (...cells) => [['', [], []], cells];
const table = (aligns, head, body) => ({
  'pandoc-api-version': [1, 23, 1], meta: {},
  blocks: [{ t: 'Table', c: [['', [], []], [null, []], aligns.map((t) => [{ t }, { t: 'ColWidthDefault' }]), [['', [], []], head], [[['', [], []], 0, [], body]], [['', [], []], []]] }],
});
test('merged cells, own alignments and several head rows keep their alignment', () => {
  const D = 'AlignDefault', R = 'AlignRight', C = 'AlignCenter';
  for (const doc of [
    table([D, R, C], [row(cell('a'), cell('b'), cell('c'))], [row(cell('d', D, 2), cell('e'), cell('f')), row(cell('g'), cell('h'))]),
    table([D, R, C], [row(cell('a'), cell('b', D, 1, 2))], [row(cell('d'), cell('e'), cell('f'))]),
    table([D, R, C], [row(cell('a'), cell('b'), cell('c'))], [row(cell('d', D, 1, 2), cell('e')), row(cell('f'), cell('g'), cell('h'))]),
    table([D, R], [row(cell('a'), cell('b', C))], [row(cell('c'), cell('d')), row(cell('e'), cell('f', 'AlignLeft'))]),
    table([D, R], [row(cell('a'), cell('b')), row(cell('c'), cell('d'))], [row(cell('e'), cell('f'))]),
  ]) {
    const { carve } = pandocToCarve(doc);
    assert.doesNotMatch(carve, /aligns/);
    const back = carveToPandoc(carve);
    assert.deepEqual(effective(back.doc ?? back), effective(doc), carve);
  }
});

test('a header alignment that reaches unaligned cells is reported', () => {
  const D = 'AlignDefault', R = 'AlignRight', C = 'AlignCenter';
  const message = 'field-unspellable: Carve source cannot align a header cell without its column';
  const lossy = [
    table([D, R], [row(cell('a', C), cell('b'))], [row(cell('c'), cell('d'))]),
    table([D], [row(cell('a', C))], [row(cell('b'))]),
    table([R], [row(cell('a', C))], [row(cell('b'))]),
    table([D, R], [row(cell('a', C, 1, 2))], [row(cell('c'), cell('d'))]),
    table([D, R], [row(cell('a', C), cell('b')), row(cell('c'), cell('d'))], [row(cell('e'), cell('f'))]),
  ];
  for (const doc of lossy) {
    const { carve, warnings } = pandocToCarve(doc);
    const back = carveToPandoc(carve);
    assert.notDeepEqual(effective(back.doc ?? back), effective(doc), carve);
    assert.deepEqual(warnings, [message], carve);
  }
  for (const doc of [
    table([C], [row(cell('a', C))], [row(cell('b'))]),
    table([D], [row(cell('a', C))], [row(cell('b', R))]),
  ]) assert.deepEqual(pandocToCarve(doc).warnings, []);
  for (const source of [
    '|={~} a |= b |\n| c | d |\n',
    '{aligns=right}\n|={~} a |= b |\n| c | d |\n',
    '{aligns=right,center}\n|= a |={<} b |\n| c |{>} d |\n',
  ]) {
    const there = carveToPandoc(source);
    const back = pandocToCarve(there.doc ?? there);
    assert.deepEqual(back.warnings, [], source);
    assert.equal(back.carve, source);
  }
});

test('no combination of alignments and widths adds text, and a dropped width is reported', () => {
  const aligns = ['AlignDefault', 'AlignLeft', 'AlignRight'];
  const widths = [undefined, 0.25];
  const columns = aligns.flatMap((align) => widths.map((width) => [align, width]));
  for (const a of columns) for (const b of columns) for (const c of columns) for (const head of [[row(cell('a'), cell('b'), cell('c'))], []]) {
    const doc = table([a[0], b[0], c[0]], head, [row(cell('d'), cell('e'), cell('f'))]);
    [a, b, c].forEach(([, width], at) => { if (width) doc.blocks[0].c[2][at][1] = { t: 'ColWidth', c: width }; });
    const { carve, warnings } = pandocToCarve(doc);
    const label = JSON.stringify([a, b, c]) + carve;
    assert.doesNotMatch(carve, /\\\{/, label);
    const back = carveToPandoc(carve);
    const pandocBack = back.doc ?? back;
    assert.equal(pandocBack.blocks.length, 1, label);
    assert.deepEqual(effective(pandocBack), effective(doc), label);
    const gap = (!a[1] && (b[1] || c[1])) || (!b[1] && c[1]);
    assert.deepEqual(warnings, gap ? ['field-unspellable: Carve source cannot spell the width of only some columns'] : [], label);
  }
});

test('a wide table with one unaligned column takes linear time', () => {
  const time = (width) => {
    const cells = (prefix) => Array.from({ length: width }, (_, at) => cell(prefix + at));
    const doc = table(['AlignDefault', ...Array(width - 1).fill('AlignRight')], [row(...cells('h'))], [row(...cells('b'))]);
    const start = process.cpuUsage();
    pandocToCarve(doc);
    return process.cpuUsage(start).user;
  };
  time(500);
  assert.ok(time(8000) < 12 * time(2000));
});
