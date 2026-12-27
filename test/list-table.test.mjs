import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parse, render, writeWithDiagnostics } from '@markup-carve/carve';
import { listTable } from '@markup-carve/carve/extensions';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';
import { findPandoc, pandocRender } from './helpers.mjs';

// A table with block cells is a `::: list-table` in Carve source and a Table in Pandoc.
const pandoc = findPandoc();
const read = (source, from) => JSON.parse(execFileSync(pandoc, ['-f', from, '-t', 'json'], { input: source, encoding: 'utf8' }));
const div = (body, title = '', attrs = '') => `${attrs ? `{${attrs}}\n` : ''}::: list-table${title ? ` "${title}"` : ''}\n${body}:::\n`;
const spelled = (source) => writeWithDiagnostics(parse(source)).source;
const bare = (nodes) => JSON.stringify(nodes, (key, value) => (['pos', 'segments', 'generatedId', 'number'].includes(key) ? undefined : value));
const carveToCarveAstWithIds = (source) => { const ast = structuredClone(carveToCarveAst(source)); ast.children[0].id = 'n1'; return { ast }; };
const html = (source) => render(source, listTable());
const carrier = (doc) => doc.blocks[0].c[0][2].find(([key]) => key === 'carve-list-table')?.[1];

const SOURCES = {
  'plain cells': div('- - a\n  - b\n- - c\n  - d\n'),
  'block cells': div('- - one\n\n    two\n  - b\n- - ```js\n    x\n    ```\n  - - x\n    - y\n'),
  'every option': div('- - H\n  - I\n- - a\n  - {.k}\n    b\n- - f\n  - g\n', 'Cap /x/', '#t .x header-rows=1 header-cols=1 footer-rows=1 aligns="left,right" valigns="top,bottom" widths="25,75"'),
  'star markers': div('* * a\n  * b\n'),
  'loose lists': div('- - a\n\n  - b\n\n- - c\n\n  - d\n'),
  spans: div('- - a\n  - b\n  - <\n- - ^\n  - c\n  - d\n'),
  'marks without a target': div('- - ^\n  - b\n- - <\n  - d\n'),
  'marks as text': div('- - !`<`\n  - !`^`\n'),
  'a short row': div('- - a\n  - b\n  - c\n- - d\n'),
  'an empty cell': div('- - %%\n  - b\n'),
  'a void column list': div('- - a\n  - b\n', '', 'aligns="left,"'),
  'notes and citations': `${div('* * a[^1]\n  * b ^[in] :cite[k]\n')}\n[^1]: note\n`,
  'a mark below a short row': div('- - a\n- - b\n  - ^\n'),
  'a colspan across the header columns': div('- - a\n  - <\n  - c\n- - d\n  - e\n  - f\n', '', 'header-cols=1'),
  'an attribute named like the carrier': '{carve-list-table=mine}\n|= a |\n| b |\n',
  'a number in an attribute named like the carrier': '{carve-list-table=1}\n|= a |\n| b |\n',
  'a header row in the body': div('- - a\n  - b\n- -{header-row} H\n  - ^\n- - c\n  - d\n'),
  'a leading header row': div('- -{header-row} H\n  - I\n- - a\n  - b\n'),
  'a nested list table': `:::: list-table\n- - ::: list-table\n    - - q\n\n        r\n    :::\n  - b\n::::\n`,
};
for (const [name, source] of Object.entries(SOURCES)) test(`list table: ${name} round trips through a Pandoc Table`, () => {
  const { doc } = carveToPandoc(source);
  assert.equal(doc.blocks[0].t, 'Table');
  assert.equal(pandocToCarve(doc).carve, spelled(source));
  // Without a carrier the tree has the table itself.
  if (carrier(doc)) assert.equal(bare(pandocToCarveAst(doc).ast.children), bare(carveToCarveAst(source).children));
  else assert.equal(pandocToCarveAst(doc).ast.children[0].type, 'table');
});

test('list table: what the extension leaves alone stays a Div', () => {
  for (const source of [div('- a\n- b\n'), div('text\n'), div('- - a\n\n  text\n'), div('- - [x] a\n')]) {
    const { doc } = carveToPandoc(source);
    assert.equal(doc.blocks[0].t, 'Div', source);
    assert.equal(pandocToCarve(doc).carve, spelled(source));
  }
});

test('list table: a table with block cells comes back without a trace of the bridge', { skip: !pandoc && 'pandoc not found' }, () => {
  const { blocks } = read('+---+-----+\n| a | one |\n|   |     |\n|   | two |\n+---+-----+\n', 'markdown');
  const plain = (value) => JSON.stringify(value).replaceAll('"Plain"', '"Para"');
  assert.equal(plain(carveToPandoc(pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks }).carve).doc.blocks).replace(/0\.\d+/gu, 'W'), plain(blocks).replace(/0\.\d+/gu, 'W'));
});

test('list table: rows, spans, header cells and columns reach the Pandoc Table', () => {
  const { doc, warnings } = carveToPandoc(div('- - H\n  - I\n  - J\n- - a\n  - b\n  - <\n- - ^\n  - c\n  - d\n', 'Cap', 'header-rows=1 aligns="left,right,center" widths="20,30,50"'));
  const [, caption, columns, head, bodies] = doc.blocks[0].c;
  assert.equal(JSON.stringify(caption).includes('"Cap"'), true);
  assert.deepEqual(columns.map(([align, width]) => [align.t, width.c]), [['AlignLeft', 0.2], ['AlignRight', 0.3], ['AlignCenter', 0.5]]);
  assert.equal(head[1].length, 1);
  assert.deepEqual(bodies[0][3].map((row) => row[1].map((cell) => [cell[2], cell[3]])), [[[2, 1], [1, 2]], [[1, 1], [1, 1]]]);
  assert.deepEqual(warnings, []);
});

test('list table: a table that a filter changed is not restored from the carrier', () => {
  const { doc } = carveToPandoc(SOURCES['star markers']);
  assert.match(carrier(doc), /checksum/u);
  const changed = JSON.parse(JSON.stringify(doc).replace('{"t":"Str","c":"a"}', '{"t":"Str","c":"new"}'));
  assert.equal(pandocToCarve(changed).carve, div('- - new\n  - b\n'));
});

test('list table: an edited caption or column wins over the carrier', () => {
  const { doc } = carveToPandoc(div('* * a\n  * b\n', 'Old', 'valigns="top,bottom" aligns="left,left"'));
  const changed = JSON.parse(JSON.stringify(doc).replace('{"t":"Str","c":"Old"}', '{"t":"Str","c":"New"}').replace('{"t":"AlignLeft"}', '{"t":"AlignRight"}'));
  const { carve } = pandocToCarve(changed);
  assert.match(carve, /list-table "New"/u);
  assert.match(carve, /aligns=right,left/u);
  assert.match(carve, /valigns=top,bottom/u);
});

test('list table: a row id or a short caption from a filter stays in the tree', () => {
  const { doc } = carveToPandoc(div('- - a\n  - b\n', 'Long'));
  const table = doc.blocks[0].c;
  table[1][0] = [{ t: 'Str', c: 'Short' }];
  table[4][0][3][0][0][0] = 'r1';
  const [node] = pandocToCarveAst(doc).ast.children;
  assert.equal(node.type, 'table');
  assert.equal(node.children[0].children[0].attrs.id, 'r1');
  assert.ok(node.caption.short);
});

test('list table: a line break in a cell needs a list table', () => {
  const { doc } = carveToPandoc(div('- - a\\\n    b\n', 'Long'));
  doc.blocks[0].c[1][0] = [{ t: 'Str', c: 'Short' }];
  const { carve } = pandocToCarve(doc);
  assert.match(carve, /list-table/u);
  assert.match(JSON.stringify(carveToPandoc(carve).doc.blocks[0].c[4]), /LineBreak/u);
});

test('list table: line breaks inside a caption stay in the tree and leave the title one line', () => {
  const { doc } = carveToPandoc(div('- - a\n\n    b\n', 'x'));
  const str = (c) => ({ t: 'Str', c });
  doc.blocks[0].c[1][1] = [{ t: 'Para', c: [str('keep'), { t: 'Space' }, { t: 'Emph', c: [str('p'), { t: 'SoftBreak' }, str('q')] }, { t: 'Space' }, { t: 'Math', c: [{ t: 'InlineMath' }, 'x+\ny'] }] }];
  assert.match(JSON.stringify(pandocToCarveAst(doc).ast), /soft_break/u);
  const { carve, warnings } = pandocToCarve(doc);
  assert.match(carve, /list-table "keep \/p q\/ [^\n]*x\+ y/u);
  assert.ok(warnings.some((warning) => warning.includes('a line break in the math of a caption')));
});

test('list table: every block of a caption keeps its text', () => {
  const { doc } = carveToPandoc(div('- - a\n\n    b\n', 'x'));
  const str = (c) => ({ t: 'Str', c });
  doc.blocks[0].c[1][1] = [{ t: 'BlockQuote', c: [{ t: 'Para', c: [str('quoted')] }] }, { t: 'Para', c: [str('one'), { t: 'LineBreak' }, { t: 'Emph', c: [str('two'), { t: 'LineBreak' }, str('three')] }] }];
  const { carve, warnings } = pandocToCarve(doc);
  assert.match(carve, /list-table "quoted one \/two three\/"/u);
  assert.ok(warnings.some((warning) => warning.includes('a caption of several blocks')));
  assert.ok(warnings.some((warning) => warning.includes('a hard break in a caption')));
});

test('list table: a header row after data starts a new body', () => {
  const { doc } = carveToPandoc(SOURCES['a header row in the body']);
  assert.deepEqual(doc.blocks[0].c[4].map((body) => body[3].map((row) => row[1].map((cell) => cell[2]))), [[[1, 1]], [[1, 1], [1, 1]]]);
});

test('list table: Pandoc bodies with header rows of their own come back', () => {
  const { doc } = carveToPandoc(div('- - a\n\n    b\n- - c\n'));
  const table = doc.blocks[0].c;
  const [body] = table[4];
  const row = (text) => [['', [], []], [[['', [], []], { t: 'AlignDefault' }, 1, 1, [{ t: 'Plain', c: [{ t: 'Str', c: text }] }]]]];
  table[4].push([body[0], 0, [row('H')], [row('d')]]);
  const { carve, warnings } = pandocToCarve(doc);
  assert.match(carve, /^- -\{header-row\} H\n- - d$/mu);
  assert.deepEqual(warnings, []);
  assert.equal(carveToPandoc(carve).doc.blocks[0].c[4].length, 2);
});

test('list table: bodies the div cannot hold keep the table and report a loss', () => {
  const row = (text) => [['', [], []], [text, text].map((c) => [['', [], []], { t: 'AlignDefault' }, 1, 1, [{ t: 'Plain', c: [{ t: 'Str', c }] }]])];
  for (const [added, loss] of [
    [[['', [], []], 1, [row('H')], [row('d')]], 'rowHeadColumns that differs'],
    [[['', [], []], 0, [], []], 'table_body without rows'],
  ]) {
    const { doc } = carveToPandoc(div('* * a\n\n    b\n  * c\n* * d\n  * e\n'));
    assert.ok(carrier(doc));
    doc.blocks[0].c[4].push(added);
    const [node] = pandocToCarveAst(doc).ast.children;
    assert.equal(node.type, 'table');
    assert.equal(node.children.filter((x) => x.type === 'table_body').length, 2);
    assert.ok(pandocToCarve(doc).warnings.some((warning) => warning.includes(loss)));
  }
});

test('list table: a wide heading leaves the header columns of the body', () => {
  const { doc } = carveToPandoc(div('- - h\n  - <\n- - a\n  - b\n', '', 'header-rows=1 header-cols=1'));
  assert.equal(doc.blocks[0].c[4][0][1], 1);
});

test('list table: a mark below a short row stays a character', () => {
  const rows = carveToPandoc(SOURCES['a mark below a short row']).doc.blocks[0].c[4][0][3];
  assert.deepEqual(rows.map((row) => row[1].map((cell) => cell[2])), [[1, 1], [1, 1]]);
  assert.match(JSON.stringify(rows[1]), /"\^"/u);
});

test('list table: a colspan across the header columns stays whole', () => {
  const [body] = carveToPandoc(SOURCES['a colspan across the header columns']).doc.blocks[0].c[4];
  assert.equal(body[1], 0);
  assert.deepEqual(body[3].map((row) => row[1].map((cell) => cell[3])), [[2, 1], [1, 1, 1]]);
});

test('list table: more rows than the extension takes stay a list', () => {
  const rows = (count) => div('- - a\n'.repeat(count));
  assert.equal(carveToPandoc(rows(10001)).doc.blocks[0].t, 'Div');
  assert.equal(carveToPandoc(rows(50)).doc.blocks[0].t, 'Table');
});

test('list table: a citation in the title counts before the cells', () => {
  const { doc } = carveToPandoc(div('- - :cite[body]\n', ':cite[title]'));
  const numbers = [...JSON.stringify(doc).matchAll(/"citationId":"(\w+)".*?"citationNoteNum":(\d)/gu)].map((x) => [x[1], x[2]]);
  assert.deepEqual(numbers, [['title', '1'], ['body', '2']]);
});

test('list table: a filter may copy a table whose nodes have ids', () => {
  const { ast } = carveToCarveAstWithIds(SOURCES['star markers']);
  const { doc } = carveAstToPandoc(ast);
  assert.match(carrier(doc), /checksum/u);
  assert.equal(pandocToCarveAst({ ...doc, blocks: [...doc.blocks, ...doc.blocks] }).ast.children.length, 2);
});

test('list table: the engine draws the table that Pandoc had', { skip: !pandoc && 'pandoc not found' }, () => {
  const table = '<table><caption>Cap</caption><thead><tr><th>A</th><th>B</th><th>C</th></tr></thead><tbody><tr><td rowspan="2">s</td><td colspan="2"><ul><li>x</li><li>y</li></ul></td></tr><tr><td>&lt;</td><td></td></tr></tbody><tfoot><tr><td>f</td><td>g</td><td>h</td></tr></tfoot></table>';
  const { carve, warnings } = pandocToCarve(read(table, 'html'));
  assert.deepEqual(warnings, []);
  const drawn = html(carve).replace(/<colgroup>[^]*?<\/colgroup>/u, '').replace(/ scope="col"/gu, '').replace(/\s*\n\s*/gu, '');
  assert.equal(drawn, table);
});

test('list table: a partly aligned table keeps its alignment on the cells', { skip: !pandoc && 'pandoc not found' }, () => {
  const { carve, warnings } = pandocToCarve(read('+---+----:+\n| a | - x |\n+---+-----+\n', 'markdown'));
  assert.deepEqual(warnings, []);
  assert.match(html(carve), /<td style="text-align: right;"><ul>/u);
  assert.deepEqual(carveToPandoc(carve).doc.blocks[0].c[2].map(([align]) => align.t), ['AlignDefault', 'AlignRight']);
});

test('list table: a cell that spans rows and columns reports its loss', { skip: !pandoc && 'pandoc not found' }, () => {
  const { carve, warnings } = pandocToCarve(read('<table><tr><td rowspan="2" colspan="2"><p>a</p><p>b</p></td><td>c</td></tr><tr><td>d</td></tr></table>', 'html'));
  assert.match(warnings.join('\n'), /spans both rows and columns/u);
  assert.match(html(carve), /<td><\/td><td><\/td><td>d<\/td>/u);
});

test('list table: other writers get a table without the carrier', { skip: !pandoc && 'pandoc not found' }, () => {
  const { doc } = carveToPandoc(div('* * a\n  * b\n', '', 'valigns="top,bottom"'));
  const prepared = preparePandocForWriter(doc, 'html');
  const out = pandocRender(pandoc, prepared, 'html');
  assert.match(out, /<table>/u);
  assert.doesNotMatch(out, /carve/u);
  assert.match(out, /vertical-align: top;[^]*vertical-align: bottom;/u);
});
