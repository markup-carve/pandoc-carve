import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carveAstToPandoc, carveToCarveAst, carveToPandoc, pandocToCarveAst } from '../dist/index.js';

// The 0.2 tree keeps frontmatter verbatim and has only a closed set of typed
// metadata fields. General Pandoc metadata is in metadata-frontmatter.test.mjs.
test('0.2 YAML frontmatter is preserved verbatim as a frontmatter child', () => {
  const source = '---yaml\ncustom:\n  nested: [a, b]\n---\n\nBody.\n';
  const frontmatter = carveToCarveAst(source).children[0];
  assert.equal(frontmatter.type, 'frontmatter');
  assert.equal(frontmatter.format, 'yaml');
  assert.equal(frontmatter.value, 'custom:\n  nested: [a, b]\n');
  const out = carveToPandoc(source).doc;
  assert.equal(out.blocks[0].t, 'RawBlock');
  assert.equal(pandocToCarveAst(out).ast.children[0].value, frontmatter.value);
});

test('0.2 typed title, authors, and date map to Pandoc metadata', () => {
  const ast = { type: 'document', astVersion: '3.0', metadata: { title: [{ type: 'text', value: 'T' }], authors: ['Ada'], date: '2026' }, children: [] };
  const out = carveToPandoc('---yaml\ntitle: T\n---\n').doc;
  assert.equal(out.blocks[0].t, 'RawBlock');
  const pandoc = carveAstToPandoc(ast).doc;
  assert.equal(pandoc.meta.title.t, 'MetaInlines');
  assert.equal(pandoc.meta.author.t, 'MetaList');
  assert.equal(pandoc.meta.date.c, '2026');
  assert.deepEqual(pandocToCarveAst(pandoc).ast.metadata, ast.metadata);
});
