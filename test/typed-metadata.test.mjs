import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveAstToPandoc, carveToPandoc, pandocToCarveAst } from '../dist/index.js';
import { preparePandocForWriter } from '../dist/node.js';

const text = value => ({ type: 'text', value });
const str = value => ({ t: 'Str', c: value });
const Space = { t: 'Space' };
const inlines = (...c) => ({ t: 'MetaInlines', c });
const string = c => ({ t: 'MetaString', c });
const paragraph = value => ({ type: 'paragraph', children: [text(value)] });
const document = (metadata, children = []) => ({ type: 'document', astVersion: '3.0', metadata, children });
const pandoc = meta => ({ 'pandoc-api-version': [1, 23, 1], meta, blocks: [] });

test('abstract and keywords of a tree become Pandoc metadata', () => {
  const { doc, warnings } = carveAstToPandoc(document({ abstract: [paragraph('Summary')], keywords: ['foo', 'two words'] }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(doc.meta, {
    abstract: { t: 'MetaBlocks', c: [{ t: 'Para', c: [str('Summary')] }] },
    keywords: { t: 'MetaList', c: [inlines(str('foo')), inlines(str('two'), Space, str('words'))] },
  });
});

test('every kind of custom field becomes Pandoc metadata', () => {
  const { doc, warnings } = carveAstToPandoc(document({ title: [text('Typed')], fields: {
    title: { kind: 'string', value: 'Custom' }, lang: { kind: 'string', value: 'de' }, draft: { kind: 'boolean', value: true }, volume: { kind: 'number', value: 1.5 },
    note: { kind: 'inlines', value: [{ type: 'strong', children: [text('b')] }] }, intro: { kind: 'blocks', value: [paragraph('p')] },
    nested: { kind: 'map', value: { items: { kind: 'list', value: [{ kind: 'string', value: 'a' }] } } },
  } }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(doc.meta, {
    title: inlines(str('Typed')), lang: string('de'), draft: { t: 'MetaBool', c: true }, volume: string('1.5'),
    note: inlines({ t: 'Strong', c: [str('b')] }), intro: { t: 'MetaBlocks', c: [{ t: 'Para', c: [str('p')] }] },
    nested: { t: 'MetaMap', c: { items: { t: 'MetaList', c: [string('a')] } } },
  });
  assert.deepEqual(preparePandocForWriter(doc, 'html').meta, doc.meta);
});

test('a custom field gives way to typed fields and to the entries of the bridge', () => {
  const plain = carveAstToPandoc(document({ title: [text('Typed')], fields: {} }));
  const { doc } = carveAstToPandoc(document({ title: [text('Typed')], fields: {
    title: { kind: 'string', value: 'Custom' }, 'carve-bibliography': { kind: 'string', value: 'true' }, 'carve-typed-fields': { kind: 'string', value: 'date' },
  } }));
  assert.deepEqual(doc.meta, plain.doc.meta);
  assert.deepEqual(pandocToCarveAst(doc).ast.metadata, { title: [text('Typed')] });
});

test('a custom field may be named __proto__', () => {
  const fields = JSON.parse('{"__proto__":{"kind":"string","value":"x"}}');
  assert.equal(JSON.stringify(carveAstToPandoc(document({ fields })).doc.meta), '{"__proto__":{"t":"MetaString","c":"x"}}');
});

test('string metadata fills the typed fields', () => {
  const { ast, warnings } = pandocToCarveAst(pandoc({ title: string('Book'), subtitle: string('Part'), author: string('Jane Doe'), date: string('2026') }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(ast.metadata, { title: [text('Book')], subtitle: [text('Part')], authors: ['Jane Doe'], date: '2026' });
  assert.deepEqual(pandocToCarveAst(pandoc({ author: { t: 'MetaList', c: [string('Ann'), inlines(str('Bob'))] } })).ast.metadata, { authors: ['Ann', 'Bob'] });
});

test('formatted author names and dates keep their text', () => {
  const strong = value => ({ t: 'Strong', c: [str(value)] });
  const { ast, warnings } = pandocToCarveAst(pandoc({ author: { t: 'MetaList', c: [inlines(str('Jane'), Space, strong('Doe')), inlines(str('Joe'))] }, date: inlines(strong('May'), Space, str('2026')) }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(ast.metadata, { authors: ['Jane Doe', 'Joe'], date: 'May 2026' });
});

const meta = line => carveToPandoc(`---\n${line}\n---\n`).doc.meta;

test('a hash inside a quoted flow item is text', () => {
  const list = { t: 'MetaList', c: [inlines(str('one'), Space, str('#'), Space, str('tag')), inlines(str('two'))] };
  assert.deepEqual(meta('k: ["one # tag", two]').k, list);
  assert.deepEqual(meta("k: ['one # tag', two] # comment, \"x\"").k, list);
  assert.deepEqual(meta('k:\n  - ["one # tag", two] # comment').k.c, [list]);
});

test('a hash after a space still starts a comment', () => {
  assert.deepEqual(meta("k: it's # one's").k, inlines(str("it's")));
  assert.deepEqual(meta('k: say "a # b"').k, inlines(str('say'), Space, str('"a')));
  assert.deepEqual(meta('k: "a # b" # c').k, inlines(str('a'), Space, str('#'), Space, str('b')));
  assert.deepEqual(meta('k: a#b').k, inlines(str('a#b')));
});
