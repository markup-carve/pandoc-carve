import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveToPandoc, pandocToCarve } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';
import { findPandoc, pandocRender } from './helpers.mjs';

const pandoc = findPandoc();
const write = (source, format) => pandocRender(pandoc, preparePandocForWriter(carveToPandoc(source).doc, format), format, ['--wrap=none']).trimEnd();
const check = (name, cases) => test(name, { skip: !pandoc && 'pandoc not found' }, () => {
  for (const [source, format, expected] of cases) {
    const actual = write(source, format);
    if (expected instanceof RegExp) assert.match(actual, expected, format); else assert.equal(actual, expected, format);
  }
});

check('writers get native nodes instead of bridge carriers', [
  ['# Intro\n', 'html', '<h1 id="Intro">Intro</h1>'],
  ['- [x] done\n- [/] half\n', 'gfm', '- [x] done\n- [ ] half'],
  ['{-10-}{+12+} and {-old-}{.k}\n', 'html', '<p><del>10</del><u>12</u> and <span class="k"><del>old</del></span></p>'],
  ['{-10-}{author=Ann}{+12+}{author=Ann}\n', 'latex', '{\\st{10}}{\\ul{12}}'],
  ['"q" !`lit` @joe <https://a.b>\n', 'markdown', '"q" lit \\@joe <https://a.b>'],
  ['{.c}\n- a\n\n* b\n', 'html', '<div class="c">\n<ul>\n<li>a</li>\n</ul>\n</div>\n<ul>\n<li>b</li>\n</ul>'],
  ['*[HTML]: Hyper\n\nHTML\n', 'html', '<p><abbr title="Hyper">HTML</abbr></p>'],
  ['```js "a.js"\nx\n```\n', 'markdown', /^``` \{\.js title="a\.js"\}/u],
  ['a\n\n%% note\n\nb {% c %}\n', 'markdown', 'a\n\nb'],
]);

test('code text has no final line break for Pandoc writers', () => {
  const text = source => preparePandocForWriter(carveToPandoc(source).doc, 'latex').blocks[0].c[1];
  assert.equal(text('```js\nx\n```\n'), 'x');
  assert.equal(text('```\nx\n\n```\n'), 'x\n');
});

test('JSON keeps the carriers', () => {
  const { doc } = carveToPandoc('# Intro\n\n- [x] done\n');
  assert.equal(preparePandocForWriter(doc, 'json'), doc);
  assert.match(JSON.stringify(doc), /carve-generated-id.*carve-task/u);
});

check('admonitions use the shape each writer knows', [
  ['::: warning\ncareful\n:::\n', 'gfm', '> [!WARNING]\n> careful'],
  ['::: danger "Hot"\nx\n:::\n', 'gfm', '> [!CAUTION]\n> **Hot**\n>\n> x'],
  ['::: danger "Hot"\nx\n:::\n', 'asciidoc', '[CAUTION]\n.Hot\n====\nx\n===='],
  ['::: danger "Hot"\nx\n:::\n', 'rst', '.. danger::\n\n   **Hot**\n\n   x'],
  ['::: success\nx\n:::\n', 'html', '<div class="admonition success">\n<p>x</p>\n</div>'],
]);

test('admonitions from Pandoc readers become Carve admonitions', () => {
  const str = c => ({ t: 'Para', c: [{ t: 'Str', c }] });
  const div = (classes, blocks) => ({ t: 'Div', c: [['', classes, []], blocks] });
  const carve = blocks => pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks }).carve;
  assert.equal(carve([div(['warning'], [div(['title'], [str('Warning')]), str('careful')])]), '::: warning\ncareful\n:::\n');
  assert.equal(carve([div(['caution'], [div(['title'], [str('Hot')]), str('x')])]), '::: danger "Hot"\nx\n:::\n');
  assert.equal(carve([div(['admonition', 'tip'], [str('x')])]), '::: tip\nx\n:::\n');
  assert.equal(carve([div(['warning'], [str('x')])]), '{.warning}\n:::\nx\n:::\n');
});

const sun = '![m](m.png)\n^ The moon\n\n{#sun}\n![s](s.png)\n^ Figure #: The sun\n\nSee </#sun>.\n';
check('a writer that numbers its captions gets no generated number', [
  [sun, 'latex', /\\caption\{The sun\}\\label\{sun\}[^]*\\hyperref\[sun\]\{Figure 2\}/u],
  [sun, 'typst', /caption: \[\s*The sun\s*\][^]*\[Figure 2\]/u],
  [sun, 'html', /<figcaption>Figure 1: The sun<\/figcaption>[^]*>Figure 1<\/a>/u],
  ['|= A |\n| b |\n^ Table #\n', 'latex', /\\caption\{~\}/u],
  ['```js\nx\n```\n^ Listing #: Code\n', 'latex', /\\caption\{Listing 1: Code\}/u],
  ['```js\nx\n```\n^ Listing #: Code\n', 'typst', /caption: \[\s*Code\s*\]/u],
  ['::: figure\n|= A |\n| b |\n^ T\n:::\n^ Figure #: Both\n', 'latex', /Figure 1: Both/u],
  ['![a](x.png)\n^ Figure #*: Hello*\n', 'latex', /\\caption\{\\textbf\{Hello\}\}/u],
  ['{#g}\n::: figure\n{#p}\n![a](a.png)\n^ One\n:::\n^ Figure #: Both\n\n</#p>\n', 'latex', /\\hyperref\[p\]\{Figure 1a\}/u],
]);

check('unresolved references and editorial comments keep their text', [
  ['[*x*][missing] ![i][nope]{.c #i} a[^zz] [y][]\n\n</#no>\n', 'html', '<p>[<strong>x</strong>][missing] ![i][nope]{#i .c} a[^zz] [y][]</p>\n<p>&lt;/#no&gt;</p>'],
  ['Fee 12{# check #} euros.\n', 'html', '<p>Fee 12<span class="critic-comment"> check </span> euros.</p>'],
  ['{{ a.crv @code }}\n', 'gfm', '{{ a.crv @code }}'],
]);

test('an editorial comment without an author is a Word comment in DOCX', () => {
  const { c } = preparePandocForWriter(carveToPandoc('a{#x#}b{#y#}{author=Ann}\n').doc, 'docx').blocks[0];
  const starts = c.filter(x => x.t === 'Span' && x.c[0][1][0] === 'comment-start').map(x => Object.fromEntries(x.c[0][2]));
  assert.deepEqual(starts.map(x => x.author), ['', 'Ann']);
  assert.equal(new Set(starts.map(x => x['comment-id'])).size, 2);
});

test('undefined, repeated and nested notes are reported', () => {
  const warnings = source => carveToPandoc(source).warnings.filter(x => x.startsWith('footnote') && !x.includes('raw Pandoc JSON'));
  assert.deepEqual(warnings('a[^zz]\n'), ['footnote zz: no definition']);
  assert.deepEqual(warnings('# a[^1]\n\nb[^1]\n\n[^1]: n\n'), ['footnote 1: a second reference becomes a second note']);
  assert.deepEqual(warnings('a[^1]\n\n[^1]: see ^[in]\n'), ['footnote: some Pandoc writers drop a note inside a note']);
});

test('a Pandoc autolink becomes a Carve autolink', () => {
  const link = (cls, text, href) => ({ t: 'Link', c: [['', [cls], []], [{ t: 'Str', c: text }], [href, '']] });
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'Para', c: [link('uri', 'https://a.b', 'https://a.b'), { t: 'Space' }, link('email', 'a@b.c', 'mailto:a@b.c')] }] });
  assert.equal(carve, '<https://a.b> <a@b.c>\n');
});
