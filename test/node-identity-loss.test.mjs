import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parse } from '@markup-carve/carve';
import { carveAstToPandoc, carveToPandoc } from '../dist/index.js';

const document = (id, child) => ({ type: 'document', astVersion: '3.0', ...(id ? { id } : {}), children: [child] });
const paragraph = (id, attrs) => ({ type: 'paragraph', ...(id ? { id } : {}), ...(attrs ? { attrs } : {}), children: [{ type: 'text', value: 'Hello' }] });

test('AST node identity loss is reported, including nested identities', () => {
  const tree = document(undefined, paragraph('paragraph-1'));
  assert.match(carveAstToPandoc(tree).warnings.join('\n'), /host-supplied AST node ids/u);
  assert.match(carveAstToPandoc(document('document-1', paragraph(undefined))).warnings.join('\n'), /host-supplied AST node ids/u);
  const table = parse('| A |\n');
  table.children[0].children[0].children[0].children[0].id = 'cell-1';
  assert.match(carveAstToPandoc(table).warnings.join('\n'), /host-supplied AST node ids/u);
  assert.deepEqual(carveAstToPandoc(document(undefined, paragraph(undefined, { id: 'authored-id' }))).warnings, []);
});

test('source conversion preserves the result of converting the parsed tree', () => {
  const source = '{#intro}\n= Introduction\n\n- Text with /emphasis/ and [a link](/path).\n';
  assert.deepEqual(carveToPandoc(source), carveAstToPandoc(parse(source)));
});

test('CLI fail-on-loss rejects an AST with node identities', () => {
  const run = spawnSync(process.execPath, [new URL('../dist/cli.js', import.meta.url).pathname, '-', '-f', 'carve-ast-json', '-t', 'json', '--fail-on-loss'], {
    input: JSON.stringify(document(undefined, paragraph('paragraph-1'))), encoding: 'utf8',
  });
  assert.equal(run.status, 3);
  assert.match(run.stderr, /host-supplied AST node ids/u);
});
