import { test } from 'node:test';
import assert from 'node:assert/strict';
import { treesEqual } from '@markup-carve/carve';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';

const str = value => ({ t: 'Str', c: value });
const Space = { t: 'Space' };
const all = (value, type) => value === null || typeof value !== 'object' ? [] : [...(value.t === type ? [value] : []), ...Object.values(value).flatMap(child => all(child, type))];
const xrefLabels = source => all(carveToPandoc(source).doc.blocks, 'Link').filter(link => link.c[0][2].some(([key]) => key === 'carve-xref')).map(link => link.c[1]);
const native = source => preparePandocForWriter(carveToPandoc(source).doc, 'html');

test('a cross-reference shows the plain text of its heading', () => {
  assert.deepEqual(xrefLabels('{#x}\n= [`Run`](cmd)\n\n</#x>\n'), [[str('Run')]]);
  assert.deepEqual(xrefLabels('{#x}\n= A *b* "c" ![d](e.png) <http://f.g> :h: @i #j\n\n</#x>\n'),
    [[str('A'), Space, str('b'), Space, str('“c”'), Space, str('d'), Space, str('http://f.g'), Space, str('@i'), Space, str('#j')]]);
});

test('a cross-reference does not repeat the footnote of its heading', () => {
  const source = '{#x}\n= /test[^n]/\n\n</#x>\n\n[^n]: hello\n';
  assert.deepEqual(xrefLabels(source), [[str('test')]]);
  assert.equal(all(carveToPandoc(source).doc.blocks, 'Note').length, 1);
});

test('a cross-reference reaches a heading or caption inside other blocks', () => {
  const heading = '> {#t}\n> = Nested heading\n\n</#t>\n';
  assert.deepEqual(xrefLabels(heading), [[str('Nested'), Space, str('heading')]]);
  assert.deepEqual(carveToPandoc(heading).warnings, []);
  assert.deepEqual(xrefLabels('> {#f}\n> ![a](b.png)\n> ^ Figure #: cap\n\n</#f>\n'), [[str('Figure'), Space, str('1')]]);
});

test('the first of two equal ids is the target', () => {
  assert.deepEqual(xrefLabels('{#a}\n= First\n\n{#a}\n= Last\n\n</#a>\n'), [[str('First')]]);
});

test('a heading in a note is no target', () => {
  const note = '[^n]: {#a}\n  # Note\n';
  assert.deepEqual(xrefLabels(`${note}\n{#a}\n# Text\n\n[^n] </#a>\n`), [[str('Text')]]);
  assert.deepEqual(carveToPandoc(`${note}\n[^n] </#a>\n`).warnings.filter(message => message.startsWith('xref')), ['xref: unresolved target a']);
});

test('only a table or a captioned panel takes a letter, and a group has no prefix of its own', () => {
  const panel = before => `::: figure\n${before}{#p}\n![a](a.png)\n^ one\n:::\n`;
  assert.deepEqual(xrefLabels(`${panel('![b](b.png)\n\n')}^ Figure #: Both\n\n</#p>\n`), [[str('Figure'), Space, str('1a')]]);
  assert.deepEqual(xrefLabels(`${panel('| b |\n\n')}^ Figure #: Both\n\n</#p>\n`), [[str('Figure'), Space, str('1b')]]);
  assert.deepEqual(xrefLabels(`${panel('')}^ \`Figure\` :x: #: Both\n\n</#p>\n`), [[str('Figure'), Space, str(':x:'), Space, str('1a')]]);
  assert.deepEqual(xrefLabels(`${panel('')}^ #: Both\n\n</#p>\n`), [[str('1a')]]);
});

test('only a numbered caption is a target, and a panel takes the number of its group', () => {
  const figure = [str('Figure'), Space];
  assert.deepEqual(xrefLabels('{#t}\n![a](a.png)\n^ plain\n\n{#t}\n![b](b.png)\n^ Figure #: num\n\n</#t>\n'), [[...figure, str('1')]]);
  assert.deepEqual(xrefLabels('::: figure\n{#p}\n![a](a.png)\n^ Figure #: One\n\n![b](b.png)\n^ two\n:::\n^ Figure #: Both\n\n</#p>\n'), [[...figure, str('1a')]]);
});

const figureTree = () => {
  const tree = carveToCarveAst('::: figure\n{#p}\n![a](a.png)\n^ one\n:::\n^ Figure #: Both\n\n</#p>\n');
  tree.extensions = [{ name: 'org.example.diagram', version: '1', required: false, slots: [] }];
  return tree;
};
const lastLabel = tree => all(carveAstToPandoc(tree).doc.blocks, 'Link').at(-1).c[1];

test('an extension takes a letter where it stands for a captioned fence', () => {
  const caption = { type: 'caption', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'one' }] }] };
  const extension = children => ({ type: 'block_extension', name: 'org.example.diagram', version: '1', children, fallback: [{ type: 'code_block', value: 'x', caption }] });
  for (const [children, letter] of [[[], 'b'], [caption.children, 'a']]) {
    const tree = figureTree();
    tree.children[0].children.unshift(extension(children));
    assert.deepEqual(lastLabel(tree), [str('Figure'), Space, str(`1${letter}`)]);
  }
});

test('the prefix of a caption number ends at its own block', () => {
  const tree = figureTree();
  tree.children[0].caption.children.unshift({ type: 'paragraph', children: [{ type: 'code', value: 'Intro' }] });
  assert.deepEqual(lastLabel(tree), [str('Figure'), Space, str('1a')]);
});

test('writers get the attributes of a link definition', () => {
  const [link] = all(native('[go][r]{.local}\n\n[r]: docs {.shared lang=fr}\n').blocks, 'Link');
  assert.deepEqual(link.c[0], ['', ['shared', 'local'], [['lang', 'fr']]]);
  const [image] = all(native('![cat][r]\n\n[r]: cat.png {width=60%}\n').blocks, 'Image');
  assert.deepEqual(image.c[0], ['', [], [['width', '60%']]]);
});

test('the reference wins over its definition', () => {
  const [link] = all(native('[go][r]{#own LANG=de}\n\n[r]: docs {#shared lang=fr title=t}\n').blocks, 'Link');
  assert.deepEqual(link.c[0], ['own', [], [['title', 't'], ['LANG', 'de']]]);
});

test('two definitions that differ in their attributes only give none', () => {
  const [link] = all(native('[go][r]{.own}\n\n[r]: docs {.host}\n\n[r]: docs {.child}\n').blocks, 'Link');
  assert.deepEqual(link.c[0], ['', ['own'], []]);
});

test('a cross-reference takes nothing from a link definition of its name', () => {
  const [link] = all(native('{#t}\n= H\n\n</#t>\n\n[t]: #t {.ordinary}\n').blocks, 'Link');
  assert.deepEqual(link.c[0], ['', [], []]);
});

test('a raw block of the carrier format may hold anything', () => {
  for (const value of ['hello', 'null', '[]', '{"type":"link_reference_definition","key":"r","href":"docs","attrs":{"keyValues":1}}']) assert.deepEqual(native(`\`\`\`=carve-tree\n${value}\n\`\`\`\n\nText\n`).blocks, [{ t: 'Para', c: [str('Text')] }]);
});

test('an unsafe attribute of a definition stays out of writers', () => {
  const [link] = all(native('[go][r]\n\n[r]: docs {onclick=x .c}\n').blocks, 'Link');
  assert.deepEqual(link.c[0], ['', ['c'], []]);
});

test('definition attributes stay apart in Pandoc JSON', () => {
  const source = '[go][r]{.local}\n\n[r]: docs {.shared lang=fr}\n';
  assert.deepEqual(all(carveToPandoc(source).doc.blocks, 'Link')[0].c[0][1], ['local']);
  assert.ok(treesEqual(carveToCarveAst(source), pandocToCarveAst(carveToPandoc(source).doc).ast));
});

test('shortcut references stay shortcut references', () => {
  for (const source of ['![a]\n\n[a]: pic.png\n', 'See [a].\n\n[a]: pic.png\n']) {
    const { doc } = carveToPandoc(source);
    assert.ok(treesEqual(carveToCarveAst(source), pandocToCarveAst(doc).ast));
    assert.equal(pandocToCarve(doc).carve, source);
  }
});

test('an unresolved shortcut reference is written with one pair of brackets', () => {
  const link = { t: 'Link', c: [['', [], [['carve-key', 'foo'], ['carve-form', 'shortcut'], ['carve-unresolved', '1']]], [str('foo')], ['', '']] };
  const { blocks } = preparePandocForWriter({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'Para', c: [link] }] }, 'html');
  assert.equal(blocks[0].c.map(node => node.c).join(''), '[foo]');
});

test('formatted alternative text is imported as plain text', () => {
  const image = { t: 'Image', c: [['', [], []], [str('a'), Space, { t: 'Strong', c: [str('red')] }, { t: 'SoftBreak' }, { t: 'Code', c: [['', [], []], 'map'] }], ['local.png', '']] };
  assert.equal(pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'Para', c: [str('Text'), Space, image, str('.')] }] }).carve, 'Text ![a red map](local.png).\n');
});
