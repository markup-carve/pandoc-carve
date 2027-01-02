import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { carveAstToPandoc, carveToPandoc, pandocToCarve, pandocToCarveAst } from '../dist/index.js';
import { findPandoc, pandocAtLeast315 } from './helpers.mjs';

const pandoc = findPandoc();

const NESTED = `---
title: T
nested:
  a: 1
  b: two
list:
  - one
  - two
deep:
  x:
    y: z
flow: [a, b]
author:
  - name: Ada
    affil: X
  - name: Bob
---

Body.
`;

const readMeta = (source) =>
  JSON.parse(execFileSync(pandoc, ['-f', 'markdown', '-t', 'json'], { input: source, encoding: 'utf8' })).meta;

test('metadata: a nested map becomes a MetaMap, not an empty value', () => {
  const { doc, warnings } = carveToPandoc(NESTED);
  assert.deepEqual(warnings, [], 'nothing is "not understood" any more');
  assert.equal(doc.meta.nested.t, 'MetaMap');
  assert.equal(doc.meta.nested.c.a.c[0].c, '1');
  assert.equal(doc.meta.deep.c.x.t, 'MetaMap', 'two levels down');
  assert.equal(doc.meta.deep.c.x.c.y.c[0].c, 'z');
});

test('metadata: a block sequence becomes a MetaList', () => {
  const { doc } = carveToPandoc(NESTED);
  assert.equal(doc.meta.list.t, 'MetaList');
  assert.deepEqual(doc.meta.list.c.map((x) => x.c[0].c), ['one', 'two']);
  assert.equal(doc.meta.flow.t, 'MetaList', 'the flow form still works');
});

test('metadata: a sequence of maps keeps each map whole', () => {
  const { doc } = carveToPandoc(NESTED);
  const [ada, bob] = doc.meta.author.c;
  assert.equal(ada.t, 'MetaMap');
  assert.deepEqual(Object.keys(ada.c).sort(), ['affil', 'name'], 'the aligned second key belongs to the same item');
  assert.equal(ada.c.name.c[0].c, 'Ada');
  assert.deepEqual(Object.keys(bob.c), ['name']);
});

test('metadata: the reading matches pandoc\'s own', { skip: !pandoc && 'pandoc not found' }, () => {
  // The strongest available check: pandoc reads the same frontmatter with a
  // real YAML parser, and the two Metas must agree.
  const { doc } = carveToPandoc(NESTED);
  assert.deepEqual(doc.meta, readMeta(NESTED));
});

test('metadata: a MetaMap comes back as nested YAML', { skip: !pandoc && 'pandoc not found' }, () => {
  const doc = { 'pandoc-api-version': [1, 23, 1], meta: readMeta(NESTED), blocks: [] };
  const { carve, warnings } = pandocToCarve(doc);
  assert.deepEqual(warnings, []);
  assert.ok(carve.includes('nested:\n  a: 1\n  b: two'), carve);
  assert.ok(carve.includes('deep:\n  x:\n    y: z'), carve);
  assert.ok(carve.includes('list: [one, two]'), 'a list of scalars keeps the flow form');
  const ada = pandocAtLeast315(pandoc) ? 'name: Ada\n    affil: X' : 'affil: X\n    name: Ada';
  assert.ok(carve.includes(`author:\n  - ${ada}\n  - name: Bob`), carve);
});

test('metadata: the round trip preserves the whole Meta', { skip: !pandoc && 'pandoc not found' }, () => {
  const meta = readMeta(NESTED);
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  assert.deepEqual(carveToPandoc(carve).doc.meta, meta);
});

test('metadata: the emitted frontmatter is read the same way by pandoc', { skip: !pandoc && 'pandoc not found' }, () => {
  // The emitter is not writing YAML only this repo can read.
  const meta = readMeta(NESTED);
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  const yaml = carve.replace(/^---yaml\n/, '---\n');
  assert.deepEqual(readMeta(yaml), meta);
});

const ABSTRACT = `---
abstract: |
  Para one.

  Para two.
keywords:
  - a
---

Body.
`;

test('metadata: block content is written as the literal scalar pandoc writes', { skip: !pandoc && 'pandoc not found' }, () => {
  const meta = readMeta(ABSTRACT);
  assert.equal(meta.abstract.t, 'MetaBlocks', 'the premise');

  const { carve, warnings } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  assert.deepEqual(warnings, [], 'nothing is lost, so nothing is reported');
  assert.ok(carve.includes('abstract: |\n  Para one.\n\n  Para two.\n'), carve);
  assert.ok(carve.includes('keywords: [a]'), 'the rest of the metadata is unaffected');
});

test('metadata: and pandoc reads that value back as the same MetaBlocks', { skip: !pandoc && 'pandoc not found' }, () => {
  const meta = readMeta(ABSTRACT);
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  // Pandoc's own reader on the emitted frontmatter: the bridge's claim is that
  // this is pandoc's spelling, so pandoc is what checks it.
  assert.deepEqual(readMeta(carve.replace(/^---yaml\n/, '---\n')), meta);
});

test('metadata: block content survives the bridge in both directions', { skip: !pandoc && 'pandoc not found' }, () => {
  const meta = readMeta(ABSTRACT);
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  const back = carveToPandoc(carve).doc.meta;
  assert.equal(back.abstract.t, 'MetaBlocks');
  assert.deepEqual(back.abstract, meta.abstract, 'both paragraphs, still two of them');
});

test('metadata: markup inside the scalar is parsed, not carried as text', () => {
  const src = '---yaml\nabstract: |\n  A /stressed/ word.\n---\n\nBody.\n';
  const { doc, warnings } = carveToPandoc(src);
  assert.deepEqual(warnings, []);
  assert.deepEqual(doc.meta.abstract, {
    t: 'MetaBlocks',
    c: [{
      t: 'Para',
      c: [
        { t: 'Str', c: 'A' }, { t: 'Space' },
        { t: 'Emph', c: [{ t: 'Str', c: 'stressed' }] },
        { t: 'Space' }, { t: 'Str', c: 'word.' },
      ],
    }],
  });
});

test('metadata: a block scalar is read by its FORM, not by its key name', () => {
  // Pandoc makes `MetaBlocks` from the literal scalar whatever the key is
  // called, so there is no `abstract` special case on either side.
  const { doc } = carveToPandoc('---yaml\nsummary: |\n  One.\n\n  Two.\nplain: text\n---\n\nB.\n');
  assert.equal(doc.meta.summary.t, 'MetaBlocks');
  assert.equal(doc.meta.summary.c.length, 2, 'two paragraphs');
  assert.equal(doc.meta.plain.t, 'MetaInlines', 'a plain scalar is untouched');
});

test('metadata: a block scalar nested under a key keeps its own indentation', () => {
  const { doc, warnings } = carveToPandoc(
    '---yaml\nrefs:\n  note: |\n    Deep one.\n\n    Deep two.\n  flat: v\n---\n\nB.\n',
  );
  assert.deepEqual(warnings, []);
  const note = doc.meta.refs.c.note;
  assert.equal(note.t, 'MetaBlocks');
  assert.equal(note.c.length, 2);
  assert.equal(doc.meta.refs.c.flat.c[0].c, 'v', 'the sibling key still reads');
});

test('metadata: a line that fits no shape is still reported and skipped', () => {
  const { doc, warnings } = carveToPandoc('---\ngood: ok\n!!weird\n---\n\nBody.\n');
  assert.equal(doc.meta.good.c[0].c, 'ok');
  assert.ok(
    warnings.some((w) => w.includes('line not understood') && w.includes('!!weird')),
    warnings.join(' | '),
  );
});

const BOOLS = `---
t1: true
t2: True
t3: yes
t4: on
t5: y
f1: false
f2: FALSE
f3: no
f4: off
quoted: "true"
nulled: null
tilde: ~
n: 42
flow: [true, no, draft]
---

Body.
`;

test('metadata: YAML 1.2 boolean values are MetaBool; YAML 1.1 aliases are text', () => {
  const { doc } = carveToPandoc(BOOLS);
  for (const key of ['t1', 't2']) {
    assert.deepEqual(doc.meta[key], { t: 'MetaBool', c: true }, key);
  }
  for (const key of ['f1', 'f2']) {
    assert.deepEqual(doc.meta[key], { t: 'MetaBool', c: false }, key);
  }
  for (const [key, value] of Object.entries({ t3: 'yes', t4: 'on', t5: 'y', f3: 'no', f4: 'off' })) {
    assert.deepEqual(doc.meta[key], { t: 'MetaInlines', c: [{ t: 'Str', c: value }] }, key);
  }
});

test('metadata: a quoted scalar is never a boolean, and a number stays text', () => {
  const { doc } = carveToPandoc(BOOLS);
  assert.deepEqual(doc.meta.quoted, { t: 'MetaInlines', c: [{ t: 'Str', c: 'true' }] });
  assert.deepEqual(doc.meta.n, { t: 'MetaInlines', c: [{ t: 'Str', c: '42' }] });
});

test('metadata: a null scalar keeps the key, empty', () => {
  const { doc } = carveToPandoc(BOOLS);
  assert.deepEqual(doc.meta.nulled, { t: 'MetaString', c: '' });
  assert.deepEqual(doc.meta.tilde, { t: 'MetaString', c: '' });
});

test('metadata: flow-list items are typed one by one', () => {
  const { doc } = carveToPandoc(BOOLS);
  assert.deepEqual(doc.meta.flow.c.map((x) => x.t), ['MetaBool', 'MetaInlines', 'MetaInlines']);
  assert.deepEqual(doc.meta.flow.c.slice(0, 2), [
    { t: 'MetaBool', c: true },
    { t: 'MetaInlines', c: [{ t: 'Str', c: 'no' }] },
  ]);
});

test('metadata: the boolean reading matches Pandoc 3.13 and records the 3.12.1 aliases', { skip: !pandoc && 'pandoc not found' }, () => {
  const { doc } = carveToPandoc(BOOLS);
  const reference = readMeta(BOOLS);
  const version = execFileSync(pandoc, ['--version'], { encoding: 'utf8' }).match(/^pandoc (\d+)\.(\d+)/);
  const yaml12 = Number(version[1]) > 3 || (Number(version[1]) === 3 && Number(version[2]) >= 13);
  if (!yaml12) {
    for (const key of ['t3', 't4', 't5', 'f3', 'f4']) {
      assert.equal(reference[key].t, 'MetaBool', `${key} is a YAML 1.1 alias in Pandoc 3.12.1`);
      reference[key] = doc.meta[key];
    }
    assert.equal(reference.flow.c[1].t, 'MetaBool', 'flow no is a YAML 1.1 alias');
    reference.flow.c[1] = doc.meta.flow.c[1];
  }
  assert.deepEqual(doc.meta, reference);
});

test('metadata: a MetaBool survives the whole round trip', { skip: !pandoc && 'pandoc not found' }, () => {
  const meta = readMeta('---\ndraft: false\nready: true\n---\n\nBody.\n');
  assert.equal(meta.draft.t, 'MetaBool', 'the premise');
  const { carve } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  assert.ok(carve.includes('draft: false'), carve);
  assert.deepEqual(carveToPandoc(carve).doc.meta, meta, 'the type comes home, not just the text');
});

test('metadata: a key with nothing under it is an empty value, not a hang', () => {
  const { doc, warnings } = carveToPandoc('---\nempty:\nafter: x\n---\n\nBody.\n');
  assert.deepEqual(doc.meta.empty, { t: 'MetaInlines', c: [] });
  assert.equal(doc.meta.after.c[0].c, 'x', 'the reader kept going');
  assert.deepEqual(warnings, []);
});

test('metadata: a malformed deeper line terminates instead of spinning', () => {
  // The reader advances only when a line is consumed, so an indented line that
  // fits nothing must be reported and stepped over by hand.
  const { doc, warnings } = carveToPandoc('---\nkey:\n  !!weird\nafter: x\n---\n\nBody.\n');
  assert.equal(doc.meta.after.c[0].c, 'x');
  assert.ok(
    warnings.some((w) => w.includes('not understood') && w.includes('!!weird')),
    warnings.join(' | '),
  );
});

test('metadata: a non-yaml frontmatter format is still refused', () => {
  const { doc, warnings } = carveToPandoc('---toml\ntitle = "T"\n---\n\nBody.\n');
  assert.deepEqual(doc.meta, {});
  assert.ok(warnings.some((w) => w.includes('not supported')), warnings.join(' | '));
});

test('metadata: a quoted list scalar holding a colon stays a scalar', { skip: !pandoc && 'pandoc not found' }, () => {
  // `- "scope: local"` looks like a `key: value` line once the quotes are
  // ignored, and pandoc reads it as one string. Reading it as a map produced a
  // key of `"scope`.
  const source = `---
keywords:
  - "scope: local"
  - plain
---

B.
`;
  const { doc } = carveToPandoc(source);
  assert.deepEqual(doc.meta, readMeta(source));
  assert.equal(doc.meta.keywords.c[0].t, 'MetaInlines');
});

test('metadata: an empty map keeps its shape through the round trip', () => {
  // `key:` with nothing under it reads back as an EMPTY VALUE, not an empty
  // map, so an empty map needs the flow spelling to survive.
  const meta = { cfg: { t: 'MetaMap', c: {} }, k: { t: 'MetaInlines', c: [{ t: 'Str', c: 'v' }] } };
  const { carve, warnings } = pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });
  assert.deepEqual(warnings, [], 'an empty map is not a value with no YAML form');
  assert.ok(carve.includes('cfg: {}'), carve);
  assert.deepEqual(carveToPandoc(carve).doc.meta, meta);
});

test('metadata: a quoted key is still a key', () => {
  const { doc, warnings } = carveToPandoc('---\n"a b": v\n---\n\nB.\n');
  assert.deepEqual(warnings, []);
  assert.equal(doc.meta['a b'].c[0].c, 'v');
});

test('metadata: folded and stripped block scalars, comments and escapes read as YAML', () => {
  const { doc } = carveToPandoc('---\nabstract: >\n  One\n  two.\nitems: |\n  - a\nnote: |-\n  Short.\ntitle: "T" # draft\nq: "a \\"b\\" #1"\nlist: ["a, b", c]\nkeys:\n- x\nauthor: Ada\nmatrix: [[a, b], [c]]\n---\n');
  assert.deepEqual(doc.meta.abstract.c[0].c.map(x => x.t), ['Str', 'Space', 'Str']);
  assert.equal(doc.meta.author.t, 'MetaInlines');
  assert.equal(doc.meta.items.c[0].t, 'BulletList');
  assert.deepEqual(doc.meta.matrix.c.map(x => x.c.length), [2, 1]);
  assert.deepEqual(doc.meta.note, { t: 'MetaInlines', c: [{ t: 'Str', c: 'Short.' }] });
  assert.deepEqual(doc.meta.title.c, [{ t: 'Str', c: 'T' }]);
  assert.equal(doc.meta.q.c.map(x => x.c ?? ' ').join(''), 'a "b" #1');
  assert.equal(doc.meta.list.c.length, 2);
  assert.equal(doc.meta.keys.t, 'MetaList');
});

test('metadata: typed fields next to frontmatter both come back', () => {
  const ast = { type: 'document', astVersion: '3.0', children: [{ type: 'frontmatter', format: 'yaml', value: 'title: A\n' }], metadata: { subtitle: [{ type: 'text', value: 'S' }] } };
  const back = pandocToCarveAst(carveAstToPandoc(ast).doc).ast;
  assert.deepEqual([back.children, back.metadata], [ast.children, ast.metadata]);
});

test('metadata: a block scalar in a list item ends at the next key of the item', () => {
  const { doc } = carveToPandoc('---\nauthors:\n  - bio: |\n      Wrote books.\n    name: Ana\n  - - bio: |\n        Nested.\n      name: Bo\n---\n');
  assert.deepEqual(Object.keys(doc.meta.authors.c[0].c), ['bio', 'name']);
  assert.deepEqual(doc.meta.authors.c[0].c.bio.c, [{ t: 'Para', c: [{ t: 'Str', c: 'Wrote' }, { t: 'Space' }, { t: 'Str', c: 'books.' }] }]);
});

test('metadata: an apostrophe inside a flow item opens no quote', () => {
  const { doc } = carveToPandoc('---\nauthor: [O\'Neil, D\'Angelo, \'a, b\', "c, d"]\n---\n');
  assert.deepEqual(doc.meta.author.c.map((x) => x.c.map((y) => y.c ?? ' ').join('')), ["O'Neil", "D'Angelo", 'a, b', 'c, d']);
});

test('metadata: text that YAML reads as a number is quoted', () => {
  const write = (c) => pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: { x: { t: 'MetaString', c } }, blocks: [] }).carve;
  for (const value of ['00123', '42', '1.50', '1e3', '0x1F', '0o17', '1_000']) assert.match(write(value), new RegExp(`x: "${value}"`, 'u'));
  for (const value of ['2024-01-15', '1.2.3', '4th', 'e3']) assert.match(write(value), new RegExp(`x: ${value}\n`, 'u'));
});

test('metadata: inlines keep a number without quotes unless YAML would change it', () => {
  const write = (c) => pandocToCarve({ 'pandoc-api-version': [1, 23, 1], meta: { x: { t: 'MetaInlines', c: [{ t: 'Str', c }] } }, blocks: [] }).carve;
  assert.match(write('2024'), /x: 2024\n/u);
  assert.match(write('00123'), /x: "00123"/u);
});
