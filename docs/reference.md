# pandoc-carve reference for Carve 0.2

Pandoc Carve 0.2 uses the Carve 0.2 engine and is tested with Pandoc 3.12.1 and 3.15. The bridge accepts Carve source, a validated AST 3.0 tree, or Pandoc JSON. It converts in both directions. Its JavaScript API returns warning strings when a value cannot be represented or written exactly.

## Command line

Install the CLI globally with `npm install -g @markup-carve/pandoc-carve`. From a source checkout, build with `npm ci && npm run build`, then use `node dist/cli.js` in place of `pandoc-carve` in the commands below.

```bash
pandoc-carve doc.crv -t json
pandoc-carve doc.crv -t latex -o doc.tex
pandoc-carve doc.crv -t typst -o doc.typ
pandoc-carve doc.crv -t docx -o doc.docx
pandoc-carve doc.crv -t html -o doc.html
pandoc-carve doc.crv -t epub -o doc.epub
pandoc-carve doc.crv -t pdf -o doc.pdf
pandoc-carve report.docx -f docx -o report.crv
pandoc-carve paper.tex -f latex -o paper.crv
pandoc-carve notes.rst -f rst -o notes.crv
pandoc-carve - -f json < report.json
pandoc-carve - -f carve-json -t json < document-tree.json
pandoc-carve - -f carve-ast-json -t docx -o out.docx < document-tree.json
pandoc-carve in.docx -t carve-ast-json -o document-tree.json
```

With Carve input, the default output is Pandoc JSON. With Pandoc input, the default output is Carve source. Use `-` for stdin, `-o` for a file, `-f` to select an input format, and `-t` to select an output format. PDF output requires `-o` so Pandoc can select its PDF writer from the filename. Formats other than JSON require the `pandoc` executable; `--pandoc PATH` names it (default `$PANDOC`, then `pandoc`). `-s` asks Pandoc for a standalone document, and every argument after `--` goes to Pandoc verbatim, in both directions:

```bash
pandoc-carve doc.crv -t html -s -o doc.html
pandoc-carve doc.crv -t latex -s -- --toc --template=paper.tex
```

`--fail-on-loss` exits with code 3 if the bridge reports a warning or an include fails; converted output is still written. A missing Pandoc executable exits with code 2. An unknown option is an error. `--help` prints the option summary.

`-f carve-ast-json` accepts a bare AST 3.0 document or an AST 3.0 interchange envelope and validates it against the vendored tree schema. The older `-f carve-json` spelling remains available. `-t carve-ast-json` goes the other way: it converts any Pandoc input to a bare AST 3.0 document, the same tree `pandocToCarveAst` returns. A thematic break with the `page-break` class becomes a page break in DOCX, ODT, and LaTeX/PDF. The ODT writer adds a hard page break paragraph style to the archive. Other writers receive a plain thematic break. Pandoc JSON retains a `carve-page-break` carrier so the bridge can round trip the class. Pandoc's DOCX reader does not restore the original Carve class after a page break has been written to DOCX.

When importing to an AST JSON file, Pandoc image bytes are saved in `<output>.media/`. The AST manifest records the SHA-256 digest, media type, byte size, and relative file path; each image has matching `src` and `resourceId`. Export from that AST file verifies the manifest and embeds the bytes before Pandoc runs. Copying an AST to another AST filename also copies and renames its sidecar. A bundled AST read from stdin needs `--offline --resource-root DIR` to locate the original bundle when writing an AST file. The Node API's `pandocToCarveAst(doc, { extractedRoot, sidecarName, sourceRoot })` returns `{ ast, warnings, media }`; hosts write the returned media entries beside their tree. `sourceRoot` supplies contained local images in Pandoc JSON. Only supported image types are bundled, with a 64 MiB per-image and 256 MiB total limit. Other media stays unbundled and is reported. The [format fidelity table](fidelity.md) records construct results for the measured Pandoc version.

### Offline conversion

`--offline` enables Pandoc's sandbox and prevents remote image fetching. Use it without a resource root when the document has no images. Images may already be embedded as base64 data URIs; otherwise each image must be supplied by `--resource-root DIR` or, in the Node API, by a `resolveImage` callback. The root must be absolute; URL-encoded image paths are decoded before containment checks, and paths cannot escape the root, including through symlinks. The bridge embeds image bytes as data URIs before Pandoc runs. A missing image fails conversion. `--offline` rejects Pandoc passthrough arguments because they can invoke external filters or override the sandbox. The option also rejects remote input filenames. Sandboxed Pandoc may require a build with embedded data files for some writers.

```js
import { carveToPandoc } from '@markup-carve/pandoc-carve';
import { preparePandocForWriter } from '@markup-carve/pandoc-carve/node';

const { doc } = carveToPandoc('![Chart](chart.png)');
const ready = preparePandocForWriter(doc, 'docx', {
  offline: true,
  resolveImage: (source) => source === 'chart.png'
    ? { bytes: chartPngBytes, mimeType: 'image/png' } : undefined,
});
```

The library prepares Pandoc JSON and does not start Pandoc. The host must invoke Pandoc with `--sandbox` when using this option. Pandoc's sandbox does not cover external PDF engines or filters, so an offline PDF service must also constrain its PDF engine outside this package.

### Includes

A named Carve file expands its `{{ path }}` includes through the carve-js include resolver, from the file's folder. No include reads a file outside the containment root, which is the input file's folder unless `--include-root DIR` names another absolute directory. Stdin expands includes only with `--include-root`. `--no-includes` leaves every include as an unresolved `carve-include` div with a warning. An include that cannot be read stays unresolved and is reported on stderr with its `include-*` code and the file relative to the root (`[include-root]/part.crv`). The include options apply to Carve source only.

The string API (`carveToPandoc`) never reads files. `carveToPandocWithIncludes(source, { includeRoot, sourcePath })` from `@markup-carve/pandoc-carve/node` is the CLI path; it returns `doc`, `warnings`, `includeDiagnostics`, `suppressedIncludeDiagnostics` and `dependencies`. An included file's frontmatter is not part of the host document.

## JavaScript API

```js
import {
  carveToCarveAst,
  carveToPandoc,
  carveAstToPandoc,
  pandocToCarveAst,
  pandocToCarve,
} from '@markup-carve/pandoc-carve';

const { doc, warnings: exportWarnings } = carveToPandoc('= Heading\n');
const tree = carveToCarveAst('= Heading\n');
const fromTree = carveAstToPandoc(tree);
const { ast, warnings: importWarnings } = pandocToCarveAst(doc);
const { carve, warnings: sourceWarnings } = pandocToCarve(doc);
```

`carveAstToPandoc` accepts an AST 3.0 document tree object or its JSON text and validates it against the engine's tree contract. `pandocToCarveAst` accepts a Pandoc JSON object or string. The source writer used by `pandocToCarve` may report an additional warning when the AST 3.0 tree contains a shape it cannot spell in Carve source.

A tree that neither lists `referenceResolution` in its `stages` nor holds a `generatedId` is resolved by the engine first, so heading ids, reference targets and merged cell counts may be left out.

### Non-JavaScript hosts

PHP and Rust hosts can pass a Carve AST 3.0 JSON document to the CLI. The CLI validates it against the vendored 3.0 tree schema before conversion. For example, a PHP host can encode a tree and export DOCX:

```php
<?php
$tree = Carve::parse("# Report\n");
$json = Carve::encodeTree($tree);
$process = proc_open('pandoc-carve -f carve-ast-json -t docx -o report.docx', [
    0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w'],
], $pipes);
fwrite($pipes[0], $json);
fclose($pipes[0]);
$stderr = stream_get_contents($pipes[2]);
fclose($pipes[1]);
fclose($pipes[2]);
if (proc_close($process) !== 0) throw new RuntimeException($stderr);
```

### Edits in Pandoc

Pandoc JSON from Carve shows a caption, a footnote, a title or a group label in native nodes and keeps the Carve form next to them. `pandocToCarve` takes the Carve form as long as the native nodes are unchanged. After a filter changed or removed them, it writes what the filter left. An automatic caption number then becomes plain text and is reported.

### Metadata

The leading YAML frontmatter of a Carve document becomes Pandoc metadata, so `title`, `author`, `lang`, `bibliography` and any other key reach Pandoc's templates. The reader covers nested maps, lists, scalars and block scalars; block scalars are Carve markup. A line it does not understand gives a warning. Frontmatter in another format gives a warning and no metadata.

`pandocToCarve` writes Pandoc metadata as YAML frontmatter. Markup in a one-line value becomes plain text.

A supplied tree can also hold typed root metadata. Its title, subtitle, authors, date, abstract, keywords and `fields` become the Pandoc metadata of the same names and win over a frontmatter key. A custom field gives way to a typed field of the same name, and a name that starts with `carve-` is left out and reported, because the bridge keeps its own entries there. The bibliography entry stays in Pandoc JSON only. Page headers and footers have no Pandoc slot and are reported.

`pandocToCarveAst` and `-t carve-ast-json` fill title, subtitle, authors, date and bibliography, and report every other field. Markup in an author name or a date becomes plain text.

## Mapping and limits

| Carve 0.2 | Pandoc JSON |
| --- | --- |
| `heading`, `paragraph`, `block_quote`, `line_block` | `Header`, `Para`, `BlockQuote`, `LineBlock` |
| `emphasis`, `strong`, `underline`, `strike`, `highlight` | `Emph`, `Strong`, `Underline`, `Strikeout`, marked `Span` |
| `delete` followed by `insert` | Two classed `Span` nodes |
| `link`, `image`, `xref`, `autolink` | `Link` or `Image` with bridge attributes where needed. A cross-reference shows the plain text of its heading; formatted Pandoc alternative text comes back as plain text |
| `list`, `definition_list`, `table` | `BulletList` or `OrderedList`, `DefinitionList`, `Table` |
| captioned `paragraph` (image or math), `block_quote`, `code_block`, `include`; `figure_group`, `caption` | `Figure` around the block and its caption, with a carrier for 0.2 details. A Pandoc `Figure` around one such block comes back as that block with its caption; any other `Figure` becomes a `figure_group` |
| `table_body` | `TableBody`. A body's header rows are body rows of header cells; Pandoc's intermediate head rows come back the same way |
| `footnote_ref`, `inline_footnote` | `Note`, with a carrier for reference identity |
| `frontmatter`, `include`, source definitions | Raw or classed carriers in Pandoc JSON |
| attributes of a `thematic_break` or `definition_list`; comments between table rows | A classed `Div` around the block; an attribute of the `Table`. Nodes whose attributes have no place, such as `raw_block`, give a warning |

The bridge rejects Pandoc JSON nested beyond its import limit before recursive conversion. It also bounds list depth. The 0.2 example corpus includes 200 nested superscripts and passes these guards.

### Citations and small caps

A Pandoc `Cite` is written as the [`carve.cite` extension](https://github.com/markup-carve/carve/blob/main/docs/extension-contract.md#4-citations), and `:cite[...]` in Carve source becomes a native `Cite`, so `--citeproc`, `--natbib` and `--biblatex` work on it:

| Pandoc Markdown | Carve source |
| --- | --- |
| `[see @a; @b, p. 4]` | `:cite[a; b]{prefix=see locator="p. 4"}` |
| `[@a and more]` | `:cite[a]{suffix="and more"}` |
| `@a [p. 4]` | `:cite[a]{locator="p. 4" mode=author-in-text}` |
| `[-@a]` | `:cite[a]{mode=suppress-author}` |

Without citeproc, Pandoc prints the citation as `[@a]`. `carve.cite` has no rule for `suppress-author` and shows such a citation like any other.

`SmallCaps` is written as `[text]{.smallcaps}` and read back from that class, as in Pandoc Markdown.

### Tables with block cells

A pipe table holds one line of text per cell. A Pandoc table with a list, a code block, several paragraphs or a line break in a cell is written as the [`carve.listTable` extension](https://github.com/markup-carve/carve/blob/main/docs/extension-contract.md#5-listtable), where each outer item is a row and each inner item a cell:

```
{aligns=left,right header-rows=1}
::: list-table "Plans"
- - Plan
  - Notes
- - Basic
  - One user.

    Email support.
:::
```

`^` and `<` stand for a cell that joins the one above or to the left. A row that starts with `-{header-row}` is a header row inside the body, and it opens a new body when it follows a data row. In the other direction, a `list-table` div that the extension would turn into a table becomes a Pandoc `Table`, and `-t carve-ast-json` gives a table with block cells as a `table` node. An engine without the extension shows the nested list.

### Without extensions

`--no-extensions` writes Pandoc citations and tables in core Carve, for engines that do not turn on `carve.cite` and `carve.listTable`. In JavaScript, pass `pandocToCarve(doc, { extensions: false })`:

- a citation becomes its text, such as `[@doe, p. 4]`
- a table with block cells becomes a pipe table with the text of each cell on one line

Each such place in the body gives a warning, so with `--fail-on-loss` the command exits with code 3. The option only applies to `-t carve`. Pandoc JSON that the bridge made from Carve source can still bring back the extensions of that source.

### Losses in Carve source

Carve 0.2 source has no spelling for these Pandoc nodes. `-t carve-ast-json` keeps them; `-t carve` writes their text and reports `structure-unspellable`:

- a citation group that sets a prefix, locator, suffix or mode for only some of its keys, or formats one of them, such as `[@a, p. 1; @b, p. 2]`
- in a table with block cells: attributes of rows and sections, the border between two bodies, a short caption, and a cell that spans both rows and columns (its columns stay)

### Carriers and other writers

Pandoc `Quoted` maps to paired Carve smart quote nodes. A Pandoc ordered list with the `Example` style uses `carve-example=1` and `carve-example-delimiter=...` attributes on the Carve list. These attributes preserve the style through Carve source and Pandoc JSON. The Carve renderer does not implement Pandoc's document-wide Example counter.

Pandoc JSON from the bridge holds classes and attributes that start with `carve-`, so that `pandocToCarve` can restore the Carve tree. The CLI keeps them for `-t json` and `-t native`. For every other writer, `preparePandocForWriter(doc, format)` from `@markup-carve/pandoc-carve/node` replaces them with native Pandoc nodes. A host that starts Pandoc itself calls this function first:

| Carve 0.2 | Other Pandoc writers |
| --- | --- |
| task states | Pandoc's two task boxes; every state but `x` is unchecked |
| runs of spaces in a line block | no-break spaces |
| `delete`, `insert` | `Strikeout`, `Underline`; tracked changes with an author stay tracked in DOCX and Pandoc Markdown |
| `admonition` | a GFM alert, or the admonition of AsciiDoc, DocBook, reStructuredText and Org; a `Div` elsewhere |
| generated caption number | left to writers that number captions (LaTeX, Beamer, Typst, ConTeXt, AsciiDoc, DocBook, and any format with `+native_numbering`). Their count includes captions without a Carve number, and cross-references give the number they print |
| header cells in the leading columns of a table body | the row head of the `TableBody` (`<th>` in HTML), as wide as every row of the body allows |
| editorial comment without an author | visible text; a Word comment in DOCX |
| attributes of a link definition | added to each link and image that uses it; the attributes of the reference win |
| unresolved link, image, cross-reference, note or include | its Carve spelling |

A caption label that the writer would not print itself, such as `Listing #` in LaTeX, stays in the caption text.

Pandoc's Typst writer drops the prefix of a citation, such as `e.g.,` in Pandoc Markdown's `[e.g., @key]` ([jgm/pandoc#12140](https://github.com/jgm/pandoc/issues/12140)).

Some Pandoc writers, HTML among them, drop a note inside a note, and a note with two references is written twice. Both give a warning.

On import, a `Div` with an admonition class and a leading `title` `Div` (Pandoc's form of a GFM alert) becomes an admonition. `important` becomes `info` and `caution` becomes `danger`, as in the engine's GFM importer.

Some Pandoc writers remove bridge attributes or change structure. The [round trip matrix](roundtrip-0.2.md) measures 99 source probes across 17 formats and records the first difference for each cell. The [test port tracker](test-port-0.2.md) records every original test file's 0.2 disposition.

### Track changes and comments

Pandoc's docx reader with `--track-changes=all`, and its docx writer, use `Span` nodes of class `insertion`, `deletion`, `comment-start` and `comment-end`, with the keys `author` and `date`. The bridge maps them to Carve's revision keys `author` and `datetime` (carve#6788):

| Carve 0.2 | Pandoc JSON |
| --- | --- |
| `{+12+}{author=Ann datetime=2026-11-20T10:00Z}` | `Span` of class `insertion` with `author` and `date` |
| `{-10-}{author=Ann datetime=2026-11-20T10:00Z}` | `Span` of class `deletion` with `author` and `date` |
| `{# check #}{author=Bob datetime=2026-11-21T09:30Z}` | a `comment-start` `Span` holding the comment text, then an empty `comment-end` `Span` with the same `comment-id` |

An insert or delete with neither `author` nor `datetime`, and an editorial comment without `author`, keep their bridge carriers: Pandoc's docx writer drops a comment that names no author. A revision with only `datetime` becomes a native span, and Pandoc's docx writer adds `author=unknown` to it. A Carve comment is a point, while a Word comment covers a range: the bridge writes a ranged comment where its `comment-end` stands and reports the lost range with `import-structure-repaired`. A comment body with formatting or several paragraphs becomes its plain text, also reported.

The pinned carve-js does not read an attribute block on an editorial comment yet, so Carve source output reports `field-unspellable` for those attributes; the AST JSON output keeps them.

```bash
node dist/cli.js review.docx -f docx -o review.crv -- --track-changes=all
```
