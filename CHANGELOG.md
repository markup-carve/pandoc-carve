# Changelog

## [Unreleased]

## [0.2.3] - 2026-12-31

Pandoc citations, small caps and tables with several blocks in a cell now survive the way into Carve source.

### Breaking

- `-t carve` writes citations as `:cite[doe]` and tables with block cells as `::: list-table`. An engine shows them properly only with its citation and list-table extensions; pass `--no-extensions` for plain Carve (#352, #353, #355).
- `--fail-on-loss` can now fail where it passed before, because more dropped content is reported: page headers and footers, custom metadata, and attributes without a place in Pandoc (#350, #351).

### Fixes

- Merged cells, row headers, heading ids and captions with several blocks reach Pandoc (#346).
- Cross-references show the plain text of their heading, and links take the attributes of their definition (#347).
- Abstract, keywords and custom metadata survive the round trip, as do attributes of thematic breaks and definition lists, table comments and the spacing of line blocks (#348, #349).
- Paragraphs with tens of thousands of words convert without a stack overflow (#345).
- Table cells with quotes or line breaks keep them when Pandoc JSON becomes Carve, written as a CSV table. This needs `@markup-carve/carve` 0.2.4, now the minimum (#357).
- Tables keep their alignment on the way into Carve when a column without one stands before an aligned one, and an alignment that Carve source cannot hold is reported. Tables with a width for only some columns lose the widths, with a warning (#358, #359).

### Improvements

- `:cite[...]` and `::: list-table` in Carve source become native Pandoc citations and tables, so `--citeproc`, DOCX and LaTeX handle them (#352, #353).
- `pandocToCarve(doc, { extensions: false })` is the JavaScript form of `--no-extensions` (#355).
- Tested with Pandoc 3.15 (#343).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.2.2...0.2.3

## [0.2.2] - 2026-12-15

You can now move a Carve AST and its images together between Pandoc conversions.

### Improvements

- When you import to an AST JSON file, the CLI saves supported images in a sidecar directory beside it. Exports verify each image’s size and SHA-256 digest before embedding it again (#339).
- The bridge is built on Carve 0.2.2 and uses the matching AST schema (#340).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.2.1...0.2.2

## [0.2.1] - 2026-12-12

### Fixes

- File-backed include conversion follows the Carve 0.2.1 parse result, and Pandoc imports produce the published AST 3.0 contract. The bridge now installs and works with the released Carve 0.2.1 engine and specification (#334).
- Source conversion avoids scanning parsed trees for host-supplied node IDs; supplied ASTs still report identity loss (#336).

### Improvements

- The showcase uses an attribute span for the keyboard semantic name example (#333).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.2.0...0.2.1

## [0.2.0] - 2026-12-04

Converts Carve 0.2 documents to and from Pandoc. Hosts in other languages can hand over a Carve AST JSON tree, and conversion can run offline.

### Breaking

- The bridge reads and writes the Carve 0.2 tree with the carve-js 0.2 engine; Carve input is read as Carve 0.2 (#294).
- Requires Node.js 22 or newer (#308).
- The 0.2 tree has no `figure` node: a captioned image or math paragraph, quote, code block or include carries its caption in its own `caption` slot and reaches Pandoc as a `Figure` around the block. A Pandoc `Figure` around one such block comes back as that block; any other `Figure` comes back as a `figure_group` (#294).
- `table_body.headRows` and `table_column.authored` are gone. A body's header rows travel as body rows of header cells, and the body partition is written back with `body-rows`, `body-header-rows` and `body-header-cols` (#294).

### Fixes

- A duplicate footnote definition no longer replaces the first one in Pandoc output (#294).
- Table cell `valign`, column `resolvedValign` and invalid include options survive a round trip through Pandoc (#294).
- A blank Pandoc table cell imports as an empty cell paragraph instead of a cell the 0.2 reader refuses (#294).
- An unresolved reference inside a link keeps its brackets in Pandoc output, and a plain cell in a table head stays a plain cell.
- The CLI restores standalone output, Pandoc option passthrough, includes, PDF output and Pandoc's exit status (#300, #302).

### Improvements

- `-f carve-ast-json` takes a Carve AST JSON document or envelope from any host (PHP, Rust) and validates it against the tree schema; `-t carve-ast-json` writes one from any Pandoc input (#308, #310).
- A thematic break with the `page-break` class becomes a page break in DOCX, ODT and LaTeX/PDF (#308).
- `--offline` with `--resource-root` runs Pandoc sandboxed and embeds local images; the Node API takes a `resolveImage` callback (#308).
- Pandoc track changes and Word comments map to Carve insert, delete and editorial comments with `author` and `datetime`, in both directions (#309).
- A leaf extension line such as `::youtube[ID]` becomes a Pandoc `Div` with the class `carve-extension` and comes back as the same line. Named snippets convert as their value (#313, #315).
- Carve frontmatter maps to Pandoc metadata in both directions (#325).
- Pandoc writers receive native nodes instead of bridge carriers for supported Carve constructs (#324).
- The guide explains which Pandoc nodes Carve source cannot spell (#327).
- The carve-js Git pin advanced to main before the published 0.2 package replaced it (#326, #328).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.1.13...0.2.0

## 0.1.13 - 2026-11-12

Requires the Carve engine 0.1.17. Round trips through Pandoc keep more of a document, and the bridge follows the 0.1.14 spec readings.

### Breaking

- Requires `@markup-carve/carve` 0.1.17 (#283). Braced cell alignment (`|={>} Price |`) reaches Pandoc as column alignment.
- Frontmatter scalars follow Pandoc 3.13's YAML 1.2 reading: `on`, `yes`, `y` and their false counterparts are strings, not booleans. The tested Pandoc versions are 3.13 and 3.12.1 (#288).

### Fixes

- Comments, citations and unknown nodes come back from Pandoc in the engine's runtime form, so a comment inside link text no longer gets an escaped bracket (#282).
- Roundtrip mode keeps authored table `valigns` and `widths` lists, caption numbers and crossrefs to caption labels (#282).
- A `header-rows` or `footer-rows` count the engine does not consume survives the trip instead of being dropped (#283).
- An unresolved footnote reference keeps its attribute as part of the literal text (#283).
- A comment in a list item keeps the blank line before it through the round trip, so it no longer joins the paragraph above (#283).
- An attribute written in several cases (`ID=`, `CLASS=`, `Key=` beside `key=`) reaches Pandoc as one attribute; beside `#id`, the `#id` value is the identifier and the export reports `id-write-order-unknown` (#291).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.1.12...0.1.13

## 0.1.12 - 2026-10-25

Pandoc round trips now preserve more Carve source detail, including mixed table headers and the new task states. Captions imported from Pandoc retain readable content from every contributing block.

### Fixes

- Escaped text and mixed header and data cells in table heads survive round trips when source preservation is enabled (#272).
- Caption content from every Pandoc block is retained on import, with a diagnostic when block structure is flattened (#275).

### Improvements

- Progress `[/]`, blocked `[!]`, and open-alias `[_]` task states survive source-preserving Pandoc round trips (#279).

**Full Changelog**: https://github.com/markup-carve/pandoc-carve/compare/0.1.11...0.1.12

## 0.1.11 - 2026-10-23

### Fixes

- `pandocToCarve` dissolves the section Divs Pandoc's Djot and HTML readers put around each section back into headings, restoring the heading's id and attributes (#264).
- `pandocToCarve` drops the `wrapper="1"` marker Pandoc's Djot reader puts on a Span around an attributed inline, and puts the attributes on that inline (#266).
- An attributed sole image is no longer wrapped in a Div that repeats its attributes (#265).
- `pandocToCarve` imports a symbol Pandoc's Djot reader has no emoji for (`:foo_bar:`, a `.symbol` Span holding the bare name) as the symbol instead of `[foo_bar]{.symbol}` (#271).

### Improvements

- Djot reader insertions, deletions, emoji and task markers now import as their Carve counterparts. Joined classes and other attributes survive (#267).
- Inline attributes now survive export and import on formatting, math, footnote references, highlights, insertions, deletions and symbols (#267).

## 0.1.10 - 2026-10-23

### Fixes

- An empty link destination is a link, as in carve 0.1.13: a reference to a bare `[r]:` definition exports as a `Link` to `""`, and `pandocToCarve` writes a `Link` or `Image` with an empty target as `[text]()` instead of dropping it with `link-empty-destination-dropped` (#263).
- `pandocToCarve` puts the attributes of a single-block Div marked `wrapper="1"`, as Pandoc's Djot reader writes it, back on the block (#260).
- `pandocToCarve` keeps `Emph[Strong]` as `{/*x*/}`, which renders `<em><strong>`; only `Strong[Emph]` becomes `/*x*/` (#263).
- `pandocToCarve` reads a Figure without a caption as a figure group. It used to build a `figure` with no caption, which made the Carve writer throw (#263).
- `pandocToCarve` writes an empty Table as an empty CSV table instead of dropping it (#263).
- A line break inside a CSV or TSV cell reaches Pandoc as a `SoftBreak` instead of a newline inside a `Str` (#263).
- A table whose `body-rows`, `body-header-rows` and `body-header-cols` the engine consumed no longer passes those keys to Pandoc as table attributes (#263).
- Under `roundtrip: true`, a `::: figure` holding one captioned block comes back as a figure group instead of a plain figure (#263).

### Improvements

- `wrapperMarker: true` (CLI `--wrapper-marker`) leads the Div around an attributed paragraph, quote, list or thematic break with Pandoc's `wrapper="1"`, so Pandoc's HTML and Djot writers put the attributes on the block itself. `roundtrip: true` turns it on (#261, #262).

### Changed

- Requires `@markup-carve/carve` 0.1.13 or later (#263).

## 0.1.9 - 2026-10-14

### Fixes

- Every heading carries the id the engine gives it, so `</#id>` and collapsed `[Heading][]` links land on a target in every pandoc output. Ids come from the engine's resolver instead of a local slug rule that disagreed on punctuation, a leading digit, duplicates and image alt text (#253).
- An unresolved cross-reference converts to its literal `</#id>` source, as the engine renders it. Under `roundtrip: true` it stays a cross-reference, so the reverse direction restores it (#253, #257).
- A raw block reaches Pandoc without the final line feed carve 0.1.11 keeps in `raw_block.content`, so a Pandoc `RawBlock` no longer gains one on its way through Carve. `pandocToCarve` gives an imported raw block one final line feed unless the reader already wrote one (#258).
- A div's `[label]` caption is parsed as inline content: code and emphasis render, and a comment inside it no longer leaks into the output (#253).
- An attributed task item (`-{.c} [x] done`) stays a task item; its attributes ride on a Span after the checkbox (#253).
- A footnote referenced inside another footnote follows it as a sibling note instead of vanishing (`nested-note-lifted`), and a self-referencing footnote no longer overflows the stack (`nested-note-cycle-dropped`, without a `note-reference-duplicated` for the dropped reference). `pandocToCarve` writes a note that holds a note as a definition instead of nested `^[...]` (#253, #257).
- Bidi override and isolate controls are stripped from text and code, as the engine strips them (`bidi-control-stripped`) (#253).
- `pandocToCarve` and `pandocToCarveAst` refuse a Pandoc document nested deeper than the engine's render cap or 32 nested lists with `PandocImportLimitError` and a `pandoc-nesting-too-deep` diagnostic, instead of overflowing the stack or hanging in the writer. The CLI writes the diagnostic to its `--diagnostics` report and exits 1 (#255).
- `pandocToCarve` folds a soft break inside a table cell to a space, so pandoc multiline and grid tables stay tables instead of turning into a literal paragraph. A hard break in a cell becomes a space with `table-cell-break-flattened` (#254).
- `pandocToCarve` writes an autolink the engine cannot spell (an internationalized email address) as an ordinary link, and a link with an empty destination as its text with `link-empty-destination-dropped` (#254).
- `pandocToCarve` no longer turns a pandoc Div classed only `note` or `warning` into an admonition; only the bridge's own admonition marker does (#254).
- Every round-trip loss in the spec corpus now reports at least one diagnostic. New codes: `inline-attributes-dropped`, `note-reference-duplicated`, `empty-title-dropped`, `code-block-class-read-as-language`, `line-block-hard-break-dropped`, `table-vertical-alignment-dropped`, `list-item-framing-lost` (#254).
- A crossref to a composite figure's panel converts to the link it renders as, and an empty container label (`[]`) survives `roundtrip: true` (#254).
- A note converted from pandoc keeps its label. Against carve 0.1.11 it came back as `[^]` (#248).
- A table continuation line converts to a space between the joined words (#248).
- Table spans follow the spec's span walk: a `^` or `<` that would cover another cell stays a cell of its own, so no cell is dropped (#248, #250).
- A header row holding a `<` span stays a header row. With several header rows, the last one that marks a column sets its alignment, as in the engine (#248).
- A wholly blank row stays a pipe-table row instead of turning the table into `::: list-table`, and a trailing row of empty row-header cells no longer comes back as a second body (#248, #250).
- A tab inside a heading is part of its name for collapsed references, as the engine reads it (#248).
- `--fail-on-loss` treats the engine's `include-id-rename` as normalized again (#248).
- `pandocToCarve` no longer throws on a code span the Carve writer cannot spell. It writes the line breaks as spaces and reports `field-unspellable` (#248).
- An ordered list with no `delim` converts with pandoc's `Period`, and the reader leaves the default `.` and `-` out of the AST (#248).

### Changed

- Requires `@markup-carve/carve` 0.1.11 or later (#248).

## 0.1.8 - 2026-10-08

### Changed

- Cross-references and collapsed references resolve by exact name, case
  included. `</#plan>` reaches a heading written `{#Plan}` no longer, and
  `[plain one][]` no longer reaches `# Plain One`; an unresolved reference is
  emitted as literal text, as it always was for a name with no target at all.
  A heading's text is matched after whitespace collapsing and NFC
  normalization, with no case fold (PART 9R R1 and R4). Ids that differ only
  by case are two targets, so a document carrying both `{#Fig}` and `{#fig}`
  converts with two distinct figures and two distinct numbers (#227).

### Fixes

- Keep `header-rows` and `footer-rows` as ordinary attributes on a table whose
  body metadata is invalid. Invalid metadata synthesizes no partition, so the
  whole row-group vocabulary stays ordinary (PART 12 section 15), and
  `{header-rows=1 body-rows=x}` no longer loses its first key on the way to
  Carve source (#231).
- Stop publishing a `rowGroups` partition whose only departure from the implicit
  one is a single body's row-head count, which the cells already state
  (carve#2402), and stop stating a body split that exists only to carry
  differing row-head runs through Pandoc's model. Both wrote a `tbody` boundary
  the source never had. A boundary Pandoc genuinely carried, an empty body, and
  a leading row-head run that covers every column are all still stated, and the
  exchange AST keeps every boundary (#231).

### Changed

- The engine pin moves to carve 0.1.10, which writes PART 12 section 15's
  positional `body-rows`, `body-header-rows` and `body-header-cols`. Multiple
  table bodies and a body's intermediate header rows now survive the Carve
  source round trip, so they are no longer reported as lost; a body group's
  attributes remain the one unspellable part of a partition (#231).

### Verification

- Compare a corpus table's body split against the split its source states, over
  both arms: a valid statement has to be produced and an invalid one has to
  survive as passthrough attributes over a single implicit body. The waiver for
  documents the published engine cannot split yet is keyed to the engine pin and
  expires on the next bump (#224).

## 0.1.7 - 2026-10-01

### Changed

- `--fail-on-loss` now rejects ragged-table padding, merged list-table body
  groups, changed list-table row-header counts, and flattened mixed citation
  modes. These cases report degraded fidelity at warning severity instead of
  normalization at info severity. Their diagnostic codes remain unchanged.
  Inputs that previously exited 0 with the loss gate enabled now exit 3;
  converted output is still emitted (#213).

### Fixes

- Import Typst tables wrapped in an alignment Div and captionless Figure as
  tables, preserving the caption and merged attributes. Import blank table rows
  through the list-table source form instead of throwing. This preserves the
  table returned by Pandoc; it cannot recover colspan content already lost by
  Pandoc's LaTeX reader (#216).

### Verification

- Test EPUB 2 and EPUB 3 imports against the OPF spine when ZIP entry order and
  filenames disagree with reading order. These tests confirm existing behavior (#212).
- Run CI with Pandoc 3.11 and 3.10.2 on Node 20 and 22 (#212).

## 0.1.6 - 2026-09-30

### Fixes

- A link inside another link's label reaches Pandoc as its own text rather than
  as a nested anchor, so `[[t](/v)](/u)` converts to one link to `/u`. PART 12
  section 3a publishes the inner node and puts the unwrap at the render seam;
  Pandoc's `Link` is an anchor, so this is that seam. An autolink in a label
  unwraps the same way and keeps its URL text (#207).
- `code_block.content`'s final break is dropped on the way to Pandoc's
  `CodeBlock` and added back on the return leg, which is the encoding Pandoc's
  own readers publish. A payload that is nothing but that break reaches Pandoc
  as an empty one and reports `field-unspellable`, because `CodeBlock` cannot
  hold the difference (#207).
- A bold-italic run survives an export round trip as Carve's combined `/*x*/`
  form. Pandoc has no bold-italic node and its readers disagree on the nesting,
  so `Emph[Strong]` and `Strong[Emph]` both came back as `{/*x*/}` or `*/x/*`.
  A sole inner mark now reverses to the tree carve builds for `/*x*/`, and the
  nesting is kept where something sits beside the inner node or where the
  content cannot hug the markers (#186, #187).
- `ruby` and `block_extension` keep their content instead of reaching the
  unknown-node path and losing all of it while the report claimed it survived.
  Ruby flattens to each base followed by its parenthesized annotation (PART 12
  section 32), and a block extension renders its declared `fallback` (PART 12
  section 33) (#194).
- A `Figure` that is neither a single-host figure nor subfigure-shaped reverses
  to a `figure_group` rather than being unwrapped. The unwrap turned the caption
  into a trailing paragraph and dropped the wrapper, so a `::: figure` holding
  only comments came back as nothing (#187).
- An empty pandoc mark is dropped rather than reversed to an empty Carve mark.
  carve writes that as a brace pair, which reads back as literal text or as the
  braced en dash, and the engine writer refuses such a tree once
  markup-carve/carve-js#1881 ships, which would have made `pandocToCarve` throw
  through this package's caret range (#188).

### Improvements

- Report lost Pandoc example-list counters as `ordered-list-counter-degraded`.
  `--fail-on-loss` now exits 3 for this conversion while keeping resolved
  numbers (#203).
- Sections cross Pandoc as attributed divs while retaining nested blocks,
  inline formatting and their optional level on the AST return path. Writing
  Carve source reports the conversion to a div (#198).
- AST imports preserve block table cells in `table_cell.blocks`, including
  their column metadata and row groups. Source imports still use ListTable
  (#198).
- Preserve literal U+E000 in current AST input and source conversion. Stored
  legacy ASTs can explicitly select the old whitespace interpretation (#198).
- Table heads and feet retain attributes in AST and Pandoc round trips. Source
  conversion reports attributes it cannot spell (markup-carve/carve#2339,
  #199).
- The engine floor is carve-js 0.1.8, whose serialized `footnote_ref` carries
  `label` and whose `code_block.content` keeps the payload's final break
  (#207).
- `figure-unwrapped` and `table-cell-blocks-flattened` left the diagnostic code
  table. Both had become unreachable, so no conversion could emit either (#191,
  #195).
- `footnote_ref` is read from `label` as well as from the `id` that every engine
  up to 0.1.7 serializes, so a document holding a footnote reference validates
  against the current schema instead of being refused (#187).
- The six generated-content kinds cross as a `directive` instead of an
  `admonition`, and a placed `::: toc` round-trips as itself. A published
  renderer throws on the node, so `engineRenderTree` downgrades it at that
  boundary (#187).
- Small caps cross the AST path as `small_caps` with nothing reported, and a
  `Cite` mixing author-in-text with a normal citation keeps the mode on the item
  and none on the group. The source target still flattens both, and still says
  so (#187).
- Every corpus document is validated after coming back through pandoc. The
  reversed tree had never been schema-checked, and a citation item was reaching
  the wire without the `type` the schema requires (#187).

## 0.1.5 - 2026-09-20

### Breaking

- CLI `--diagnostics` output changes from a JSON array to the version 2 report
  envelope, and conversion result types gain required report, fidelity, and
  confidence fields. Every conversion result and CLI diagnostics file now
  exposes that envelope, with shared `preserved`, `normalized`, `degraded`, and
  `dropped` fidelity plus confidence on each diagnostic. Legacy `warnings` and
  `diagnostics` library result fields remain available. Imports through a Pandoc
  reader fail closed with a dropped/fallback finding, because fidelity before
  the Pandoc JSON boundary cannot be measured. Diagnostic `severity` is now the
  shared `info`/`warning`/`error` level; the previous Pandoc-specific category
  is retained as `class`. `--fail-on-loss` rejects both degraded and dropped
  content. Known table normalizations retain the released
  `table-groups-normalized` code; newly distinguished table losses use specific
  codes, while unknown future table diagnostics fail closed (#170).
- A substitution's halves are `old` and `new`, two arrays of inline nodes, in
  place of the `oldText` and `newText` strings, following the schema change in
  markup-carve/carve. Markup inside either half now survives into the Pandoc
  span instead of flattening to plain text. An AST that still spells the halves
  as strings is accepted and migrated on the way in, so only readers of the AST
  this package emits have to change (#183).

### Added

- Contained include conversion. `--include-root` expands `{{ path }}` directives
  under an absolute root, a named input file defaults to its own directory, and
  `--no-includes` keeps the directives literal. The `/node` subpath exports
  `carveToPandocWithIncludes`, which returns expansion warnings and the resolved
  and unresolved dependency identities. String input and stdin stay literal
  unless a root is given, and an unresolved or refused include is reported as
  dropped (#181).

### Changed

- The engine floor moves to `@markup-carve/carve` 0.1.7. A consumer can no
  longer resolve a build that reads an item's fold window wrong or drops a
  definition on a sibling ordered marker, and ten corpus rows that named their
  own pin agree with the published engine again (#174, #181).

## 0.1.4 - 2026-09-09

### Security

- Link, autolink and image destinations whose URL scheme the engine's policy
  (PART 9 section 25) denies are now blanked on the way to pandoc, matching what
  Carve's own writers do. A `javascript:` destination previously reached pandoc
  intact and could be put straight back into an `href`. The refusal emits an
  `unsafe-url-scheme` diagnostic naming the scheme and destination, and is lossy,
  so `--fail-on-loss` stops on it (#164).
- Authored attributes are sanitized before they cross into the Pandoc AST: event
  handlers, `srcdoc` and `formaction` are dropped, and dangerous URL and CSS
  values are blanked. Every removed name or neutralized value is reported as a
  lossy diagnostic (#163, #166).

### Fixed

- An empty ordered list item no longer comes back holding a literal `+`. The
  reverse direction gives a content-less item a comment the reader strips before
  any inline run, and reports the normalization (#162).
- Extended task states (`- _ > ?`, beyond the checked and unchecked defaults) are
  carried through round-trip mode as `carve-task-state` metadata on the item's
  Div instead of collapsing to the same ballot box. Without round-trip mode there
  is nowhere to keep the state, so the conversion reports a `task-state-dropped`
  diagnostic rather than dropping it silently (#161).

## 0.1.3 - 2026-08-27

### Added

- Pandoc table columns and feet cross the bridge: `ColSpec` alignment and widths
  map through `table.columns`, table feet emit as ListTable `footer-rows`, and
  multiple `TableBody` groups stay lossless on the AST path while their
  unavoidable flattening is reported on the source path (#110,
  markup-carve/carve#1344, markup-carve/carve#1391).
- ListTable local header groups: a `header-row` marker maps to a Pandoc body
  header row and back, and local `header` cell metadata travels through Pandoc
  cell attributes (#115, markup-carve/carve#1248).
- `roundtrip: true` preserves comments, typed citation fields, and unknown
  future Carve AST nodes in a strict, versioned private Pandoc envelope while
  retaining native/readable Pandoc fallbacks (#122).
- Library conversion results now include structured diagnostics with stable
  codes, direction, severity, details, and source locations where available;
  the existing `warnings` strings remain unchanged (#122).
- The CLI can write a separate JSON loss report with `--diagnostics` and fail
  CI only for actual loss with `--fail-on-loss` (#122).

### Changed

- The Carve engine moves to published `@markup-carve/carve 0.1.5`, which now
  carries the table-column metadata and ListTable local headers that originally
  required a Git pin. Installation is registry-backed again: no Git clone at
  install time, an integrity hash is recorded, and the release guard needs no
  dependency exemption.
- The spec corpus submodule advances to the exact commit carve-js 0.1.5 pins.
  All 1538 documents convert, validate against the current AST schema, avoid
  unknown-node degradation, and pass the maintained round-trip ledger. The two
  documents #135 reported now round-trip on the fixed engine (#135, #137, #139,
  markup-carve/carve-js#1342, markup-carve/carve-js#1359).

### Fixed

- List-item attributes now survive the Pandoc round trip, including task items,
  nested lists and loose ordered items. The engine's current AST exposes these
  attributes directly; the bridge had silently discarded them.
- An ordinary div whose author chose the class `line-block` remains an ordinary
  div. Only the structural `line_block` node becomes Pandoc `LineBlock`, avoiding
  the hard line breaks that changed the generic div's rendered output.
- The round-trip ledger drops ten cases fixed by the current engine and the
  list-item mapping, including the two nested-definition cases, and the spec
  citation gate recognizes the reused PART 11 §10d clause.

- A pandoc table with a foot comes back as a pipe table again instead of
  detouring through `::: list-table`: the pipe form states its head and foot row
  counts on the table's attribute line, which the engine could not read when the
  detour was written. Block cells are now the only reason a table leaves the
  pipe form (#138, #141).
- A table that states a partition keeps its row headers. `RowHeadColumns` was
  derived only when nothing declared one, so a table with a foot lost every
  `|= North | 11 |` in silence while the same table without a foot kept them
  (#138, #141).
- `header-rows` and `footer-rows` on a Carve table no longer travel to Pandoc as
  literal table attributes as well as the partition, where a stale count
  outranked every row of the table on the way back (#141).
- The pipe path stops reporting a table's foot and its row-head columns as lost,
  because neither is lost now. Two shapes Pandoc genuinely cannot hold are
  reported instead of dropped in silence: a foot row's row header, and body rows
  that disagree on their row-head column count under a stated partition (#141).
- Inline literals survive the round trip: a literal spanning a line break no
  longer puts a newline inside a Pandoc `Str` and no longer gains a hard break,
  and a literal of nothing but spaces is no longer collapsed away. Two documents
  come off the known-loss ledger (#137, #139).
- `<==` and `<=>` reach Pandoc as their glyphs instead of the author's source
  run, so they no longer come back backslash-escaped. The bridge imports the
  engine's glyph table rather than keeping a copy of it
  (markup-carve/carve#355) (#137, #139).
- Attributes on a math span, and a row header outside a row's leading run, are
  now reported as `math-attributes-dropped` and
  `table-row-head-outside-leading-run`. Neither can be carried - Pandoc's `Math`
  has no `Attr` and `RowHeadColumns` counts only a row's first cells - but both
  used to be dropped with no diagnostic at all (#137, #139).
- `package.json` is importable, so the installed version can be read back
  (#127, #126). The subpath was not in `exports`, so reading it threw
  `ERR_PACKAGE_PATH_NOT_EXPORTED` - which reads as the package being absent
  rather than the subpath being closed. Only that one file is opened; every
  other path stays refused.
- Five comment-related corpus cases now survive the Pandoc AST round trip and
  have been removed from the known-loss ledger (#122).

## 0.1.2 - 2026-08-18

### Security

- The Carve engine moves to 0.1.4, a security release. A list-valued URL
  attribute was only probed on its FIRST entry, so
  `srcset="safe.png 1x, javascript:alert(1) 2x"` passed sanitization on the
  second one. Anything rendering untrusted Carve through this bridge should
  take this release.

### Changed

- The engine is an ordinary registry range (`^0.1.4`) instead of a pinned
  carve-js commit. Installing this package no longer clones carve-js over git:
  0.1.0 and 0.1.1 both declared `git+https://github.com/markup-carve/carve-js.git#<sha>`,
  which needs git reachable at install time, carries no integrity hash, and
  leaves every consumer on whatever commit was current when it shipped.

### Fixed

- 0.1.1 was tagged and released on GitHub but never reached npm: the release
  workflow refuses a tag with no matching CHANGELOG section, and the section
  had not been cut from `Unreleased`. npm therefore goes 0.1.0 to 0.1.2, and
  0.1.1's contents are recorded below rather than lost.
- Release readiness is now checked on every pull request, release tags must be
  on the `main` line, and all workflows use Node 24-based action runtimes.

## 0.1.1 - 2026-08-18

Tagged and released on GitHub; not published to npm (see 0.1.2 above).

### Fixed

- **Six silent losses on the way back out of pandoc.** Found by running the
  whole spec corpus through `carve -> pandoc -> carve` and comparing rendered
  HTML, which nothing did: 89 of 1143 documents came back rendering
  differently, with every check green.

  - A node that renders NOTHING where it sits - a link reference definition, an
    abbreviation definition - had its emptiness wrapped in a Div to carry its
    attrs, so `[a]: /u {.c}` came back as a visible `<div class="c"></div>`.
  - A RAGGED table lost cells. The ColSpec list defines a pandoc table's width
    and was sized from the first row, so `| ~x~ |` above `| a | b |` declared
    one column and `b` was dropped. The width is the widest row now; padding
    the short rows is reported.
  - An autolink lost its attributes in both directions
    (`<https://example.com>{.ext}`).
  - ROW HEADERS were lost. A body row opening `|= Mercury |` is pandoc's
    `RowHeadColumns`, and the count was only ever read from an explicit
    `rowGroups`. It is derived now - and row-head columns no longer detour
    through `::: list-table` on the way out, because the pipe table spells them
    directly.
  - A COLLAPSED reference to a heading (`[Some Heading][]`, matched on rendered
    text, case-insensitively) was reported as a missing definition and emitted
    as literal source, so the link was gone.
  - A crossref to a NUMBERED CAPTION died on the way back: the caption's `#`
    placeholder must become a literal number for pandoc, after which the
    caption is no longer numbered and `</#fig-sun>` resolved to nothing. It is
    written as a plain link to the same id, which renders identically and is
    stable. Crossrefs to headings still round-trip as `</#id>`.

  Corpus divergence 89 -> 63. The remainder is pinned as a ledger by the new
  round-trip gate, and may only shrink.

## 0.1.0 - 2026-08-17

### Changed

- **Reading Carve now enables what writing Carve emits.** `listTable` and the
  citations extension default ON, and `carveToPandoc` takes the parse options
  (`citations`, `extensions`) it never had. The bridge was choosing constructs
  on the way out that it could not recognize on the way back, which is
  round-trip loss it inflicted on itself and could not see: a table it wrote as
  `::: list-table` returned as a `Div` of nested lists, and - worse, because it
  changes meaning rather than shape - `[@doe1990]` came back as `[`, a
  `.mention` span, `]`, so every key of an imported bibliography silently
  became a mention. Pass `listTable: false` / `citations: false` (CLI:
  `--no-list-table`, `--no-citations`) for what a processor with neither
  extension enabled would render.

### Added

- **A quotation survives the crossing.** Pandoc's `Quoted` used to be written
  as literal curly glyphs, and a literal `“` in the source is ordinary text to
  the parser, so a quotation came back as `Str "“alpha”"` and any document that
  quoted anything could not round-trip. The note explaining that as policy was
  wrong about its own premise: Carve does have a node here - `"` and `'`
  resolve to `smart_punctuation` carrying the mark's KIND - so the marks are
  written as the `"` an author types and the pair rebuilds pandoc's wrapping
  `Quoted`. It is unambiguous because the writer already escapes a quote
  character that is ordinary text (`it\'s`). An apostrophe, an unclosed mark
  and a quotation crossing an emphasis boundary are deliberately NOT promoted.
  Downstream this is what makes quoting locale-correct: the LaTeX and Typst
  writers now emit their own quote form instead of frozen English glyphs.

- **Block content in metadata round-trips.** `MetaBlocks` (`abstract: |`) was
  skipped with a warning, on the reasoning that writing Carve source into a
  YAML value "makes the frontmatter carry markup that nothing on the reading
  side parses". Something does now: the value is written as a YAML literal
  block scalar - the same spelling pandoc's own markdown writer emits and its
  reader turns back into `MetaBlocks` - and read back through the same parser.
  The scalar keeps every line and every blank line, so paragraph structure
  survives rather than flattening. Read by the FORM, not the key name, so any
  key can carry block content. This completes metadata: all ten shapes the
  conformance probes cover now cross unchanged in both directions.

- **A composite figure crosses as pandoc's subfigure model, both ways.** A bare
  `::: figure` container (PART 9 section 4c) is one figure of ordered panels,
  and pandoc has that natively: the group becomes a `Figure` whose blocks are
  the converted children, with the panels - the direct `figure` and `table`
  children - as nested `Figure`s and `Table`s. Stray content stays in place
  between them. Going the other way, a `Figure` holding nested `Figure`/`Table`
  blocks used to hit the "general figure content unwrapped" path, which dropped
  the grouping and turned the caption into a trailing paragraph; it now imports
  as a `figure_group`. A single-target `Figure` keeps its plain `figure`
  mapping.

  Numbering follows section 4c rather than source order: the group draws one
  number at its OPENING fence, a panel draws none (and neither does anything a
  panel contains, so its `#` prints as written), and a panel id resolves
  `</#id>` as the group's number plus a letter - "Figure 2a". A captioned quote
  among the children is a panel like any other captioned host: "the quote is
  not a special host inside the group either".

  **This replaces the `Div ["admonition","figure"]` a `::: figure` used to
  cross as.** A filter keyed on that Div has to key on the Figure nesting
  instead. An opener carrying a quoted title or a `[label]` is a different
  production and is unaffected - it still crosses as that same Div.

  The engine dependency is a git pin for now: no published
  `@markup-carve/carve` carries the node yet, and `0.1.3` parses `::: figure`
  as a generic container. It returns to a version range at the next engine
  release.

- **Citations cross the bridge in both directions.** A `citation_group` becomes
  a native pandoc `Cite`: one `Citation` per key, carrying the prefix, the mode
  (Carve's cluster-level integral `+` maps to `AuthorInText`, an item's own `-`
  to `SuppressAuthor`), and the locator serialized into `citationSuffix` behind
  citeproc's own `, ` separator - so `pandoc --citeproc` resolves the key and
  prints the page. The Cite's content is the verbatim `[...]` source, which is
  what every non-citeproc writer prints. In reverse, a `Cite` becomes a
  `citation_group` instead of literal text, rebuilding Carve source for a
  foreign Cite whose content is rendered prose.

  Two things are reported rather than lost quietly: a typed locator flattening
  into the suffix, and a suppressed author inside an integral group (pandoc's
  mode is per item, so the narrower one wins). The locator text round-trips
  byte for byte, so re-parsing restores `locatorLabel`/`locatorValue`; the
  bridge deliberately keeps no second copy of the section 4.2 label table.

- **A pandoc `LineBlock` imports as the `line_block` node, not a
  `{.line-block}` div.** The node is what PART 9 section 23 calls this and what
  the engine's own parser produces for `::: |`; the div was a stand-in because
  `0.1.2`'s writer threw on the node. The engine floor is now `^0.1.3`, which
  writes it, so the exchange AST carries the canonical shape and the emitted
  source is `::: |`.

- **Frontmatter crosses at the depth pandoc's `Meta` has.** The reader took one
  flat `key: value` line at a time, so a nested map or a block sequence produced
  one "line not understood" per child line and left the parent key as an EMPTY
  value - present, carrying nothing, with nothing said about the emptying. It
  now reads nested maps, block and flow sequences, and sequences of maps
  (`author: [ - name:, affiliation: ]`), and its result matches what pandoc's
  own YAML parser makes of the same frontmatter. Going the other way, `MetaMap`
  and a `MetaList` of maps used to be dropped with a warning and are now written
  as nested YAML that pandoc reads back identically.

- **A pandoc table with block content in a cell imports as `::: list-table`.**
  Real docx and LaTeX tables hold lists and paragraphs in cells; Carve's
  pipe-table cell holds inlines, so there was no form for them. What happened
  was worse than flattening: a `BulletList` cell emitted nothing at all while
  the warning said "flattened to text", and a two-paragraph cell put a literal
  newline inside the pipe row, so a two-row table re-parsed as a one-row table
  plus a stray paragraph. Such a table is now emitted as a `::: list-table`,
  whose cells are list items and therefore hold full block content, with the
  caption as the quoted title, `header-rows`/`header-cols` for the head and the
  same `^`/`<` span markers. Per-column alignment, a foot and a body group's
  intermediate header rows have no list-table spelling and are reported, as are
  merged body groups and their attributes.

- **`header-cols` on a `::: list-table` now reaches pandoc's `RowHeadColumns`.**
  The key is part of the extension (promoting the first N cells of every row to
  row headers) and pandoc has the matching slot, but the reader ignored it: the
  row-header semantics were lost and the key was left behind as an ordinary
  table attribute.

- **A cell's and a row's attribute block reach pandoc's own `Attr`.** Carve
  spells them glued to the opening pipe (`|{#id .cls k=v} text`) and after the
  closing one (`| a | b |{.cls}`); pandoc's `Cell` and `Row` each have an `Attr`
  slot, so neither is a degradation. Both were dropped in both directions with
  no warning. They now survive the crossing, compose with a `rowGroups`
  partition, and come back on import - including from a table pandoc read out of
  HTML, which is the shape a Word or Docs export takes. Attributes on a
  continuation cell are the one lossy case and are reported: pandoc omits
  covered positions, so there is no node left to hang them on.

- **A table's head, body groups, foot and row-head columns survive in both
  directions.** The bridge used to emit one body, no foot and zero row-head
  columns whatever the table said. It now reads the optional `table.rowGroups`
  counts of PART 12 section 15 (markup-carve/carve#1186) and lays them out as
  pandoc's `TableHead`, a list of `TableBody` - each with its own
  `RowHeadColumns` and intermediate header rows - and `TableFoot`; the reverse
  direction reads those back as counts, and imports a body's intermediate
  header row as header cells. A partition is emitted only when it says
  something the flat rows cannot.

  The counts must account for every row exactly once. That is a cross-field sum
  no JSON Schema can express, so a partition that disagrees with `rows`
  validates upstream: the bridge checks it here, and a table whose counts do
  not add up converts with the implicit head/body split plus a warning naming
  both numbers.

- **The bridge converts the serialized AST the Carve spec defines (PART 12), not
  carve-js's runtime tree.** Every node type and field name the converter reads
  is now spec surface, pinned by `resources/ast-schema.json`, so a document
  parsed by carve-rs, carve-php or carve-go converts exactly like one parsed by
  carve-js. `carveToPandoc` keeps its signature and its output.

- `carveAstToPandoc(ast)` converts an already-serialized Carve AST - an object
  or JSON text - and `carveToCarveAst(source)` produces that exchange format
  from source. On the CLI, `-f carve-json` reads a tree any engine wrote:

  ```bash
  carve doc.crv --to-json | pandoc-carve - -f carve-json -t latex
  ```

- Arms for three AST node types that previously fell through to the unknown-node
  fallback (carve#355):

  - `smart_punctuation` now emits the **resolved glyph** rather than the
    author's source run. Pandoc applies its own smart punctuation when reading
    markdown, not when consuming a JSON AST, so emitting `--` put a literal
    double hyphen into the LaTeX or DOCX. Carve already made the decision.
  - `escaped_text` (carve#350) emits the character the author escaped. It stays
    literal downstream, which is what the escape asked for.
  - `line_block` (carve#359) maps to pandoc's native `LineBlock`, so the line
    structure survives instead of collapsing into a paragraph.

- **Small caps make the return trip.** A `[text]{.smallcaps}` span exports as a
  pandoc `SmallCaps` instead of a bare classed `Span`. That is the exact inverse
  of the degradation the import direction already performed, and it is pandoc's
  own convention: its markdown reader reads the same class the same way, strips
  it, and keeps any remaining attributes on a wrapping `Span`. Until now a
  small-capped phrase reached the LaTeX writer as `{text}` and lost the small
  caps entirely; only the HTML writer happened to preserve it, by writing the
  class back out.

- Initial implementation: `carveToPandoc()` / `carveToPandocJson()` mapping the
  full Carve AST (every node type the exchange schema defines) to Pandoc's JSON AST (api version 1.23.1),
  with explicit degradation warnings for lossy constructs.

- `pandoc-carve` CLI: `pandoc-carve doc.crv -t latex -o out.tex` (shells out to
  a `pandoc` found on PATH; `-t json` emits the Pandoc AST without pandoc).

- Convert options: `listTable` renders `::: list-table` blocks as real Pandoc
  tables (multi-block cells, header-rows, span markers), `citations` reads
  `[@key]` as a citation rather than an `@mention` - both on by default -
  `symbols` resolves `:name:` symbols to text, and `roundtrip` stamps attr
  wrappers for exact re-import. CLI: `--no-list-table`, `--no-citations`,
  `--symbols map.json`, `--roundtrip`.

- Fixed 2D table spans (a block covering both rows and columns) over-counting
  rowSpan on export and being clipped on import - both directions now
  represent the block exactly.

- Graceful degradation: an unconsumed grouping `[label]` on a fenced div (tab and
  code-group panels) now renders as a bold caption instead of being dropped, so
  panels stay distinguishable in LaTeX/Typst/DOCX output - matching the reference
  `carveToHtml` `div-label` behavior.

- Reverse direction: `pandocToCarve()` converts a Pandoc document to Carve
  source (serialized by carve's `renderCarve`), and the CLI imports anything
  pandoc reads: `pandoc-carve report.docx -f docx -o report.crv`. Round-trips
  (carve -> pandoc AST -> carve) are gated on HTML equivalence in the tests.

- Inline literal support (`` !`...` ``, the `literal_inline` node): mapped to
  ordinary prose inlines, or to a `Span` when it carries attributes. It is
  deliberately not mapped to `Code`, which would imply monospace - the exact
  styling the construct exists to avoid. Without this the node hit the
  fall-through and vanished entirely, because `plainText()` reads only
  `value`/`children` and a literal carries `content`; that also silently broke
  crossrefs to any heading containing one, so `plainText()` now folds the
  literal's content in. Runs of spaces inside a literal are preserved rather
  than collapsed to a single `Space`, since the content is verbatim - ordinary
  prose still collapses as before.

### Fixed

- **A `[@key]:` bibliography definition reaches pandoc as a bibliography
  entry.** The forward direction had no arm for `citation_definition` (PART 12
  section 18), so it fell to the generic "unknown node type" fallback and left
  as a paragraph of its text: the entry PRINTED in the body of the document,
  where Carve renders nothing, and the key binding it to its citations was
  dropped. It now becomes `Div ("ref-<key>", ["csl-entry"], ...)` - what
  `pandoc --citeproc` writes for a resolved entry and what pandoc's markdown
  reader reads back - so a filter or template that styles a bibliography finds
  one. The `{author= year=}` metadata rides along as the Div's key-values.

- **A citation crosses back unchanged.** `citationNoteNum` left the bridge as a
  hard-coded 0, the one field standing between a `Cite` and an exact
  `pandoc -> Carve -> pandoc` round trip. Pandoc's markdown reader does not use
  0 for a citation in running text: it counts the notes CLOSED so far and
  stamps that plus one, so a citation before any note carries 1 and one inside
  a note carries that note's own number. The converter reproduces the counter,
  pinned against pandoc's reader rather than against numbers written down here.

- **Row-head columns reach the source layer.** `header-cols=N` on a
  `::: list-table` is exactly pandoc's `RowHeadColumns`, but a table carrying
  them was written as a pipe table, which cannot say it, and the row headers
  were flattened to ordinary cells. Such a table now takes the list-table form
  on the source path - and only when every body group agrees on the count,
  because `header-cols` is one number for the whole table and a table whose
  bodies differ would otherwise come back with row headers ADDED to the rows
  that had none. Inventing a heading is worse than dropping one, so that table
  keeps the pipe form and the loss stays reported. The AST path is unchanged:
  `rowGroups` carries the whole partition there and nothing has to be traded.

- **The pinned engine moved to current carve-js main.** Emitted Carve now
  follows the spec's section 6e table padding: every cell's content is
  separated from its markers by a space, so a header cell reads `|= A |`
  instead of `|=A|`. Anything diffing the reverse direction's output against
  the old unpadded form has to re-baseline.

- **A body cell's alignment marker aligns that cell alone.** Column alignment
  was read off the first row whatever that row was, so a table whose first row
  is a body row exported with that row's markers as the ColSpec - and since a
  pandoc cell carrying `AlignDefault` inherits its ColSpec, every other cell in
  the column came out aligned in every writer. Measured on the engine,
  `|>a| b |` styles `a` alone and leaves the cell below it untouched. The
  column is read only from a head row, and a head cell's marker MOVES to the
  ColSpec instead of being copied there, which is pandoc's own model and makes
  the crossing exact in both directions.

- **The pipe-table writer reports the structure it flattens.** A `rowGroups`
  partition reaches the exchange AST intact, but the source writer spells only
  a leading run of header rows - so a foot, a second body group, a body's own
  intermediate header rows, its row-head columns and its attributes all came
  out as ordinary body rows, silently. PART 12 section 15 asks for that loss to
  be reported ("a canonical Carve writer loses it"), and the list-table path
  already reported its own version of the same facts; the pipe path was the
  half that said nothing. One warning now names everything the partition says
  and the source cannot, and says where the value does survive.

- **Column alignment on a headerless table survives the crossing.** Carve
  spells column alignment on the header cell marker (`|=> Name |`), and the
  alignment was copied onto header cells only - so for a pandoc grid table with
  no header row, which is legal and carries alignment all the same, it went
  nowhere. It is written onto each cell of the column instead, which renders
  the same, and the move from a column-level fact to a per-cell one is
  reported.

- **A frontmatter boolean crosses as a `MetaBool`, not as the text "true"**.
  The reader typed every unquoted scalar as `MetaInlines`, so `draft: false`
  arrived as a non-empty string - and since every pandoc template and filter
  tests metadata for truthiness, a non-empty string is true. The flag did not
  degrade, it inverted. Booleans now resolve with the same spellings pandoc's
  own frontmatter reader accepts (`true`/`yes`/`on`/`y` and their negatives,
  in each case), a quoted `"true"` stays text, a null scalar keeps its key as
  an empty `MetaString`, and flow-list items are typed one by one. A test
  holds the whole reading against pandoc's own.

- **An ordered-list marker Carve cannot spell is reported.** Pandoc's
  example-list style (`(@)`) became an ordinary decimal list in silence. The
  numbers themselves survive - pandoc resolves its document-wide counter into
  the list's `start` before the bridge sees it - but the counter does not, so
  the lists no longer renumber each other, and the marker becomes `1)`. A `(1)`
  marker on any other style was likewise emitted as `1)` with the opening
  parenthesis dropped and nothing said. Both now warn; `1)`, `1.` and the
  alpha/roman styles are unaffected.

- **A dropped comment is reported, not silent**
  (markup-carve/pandoc-carve#75). Pandoc's AST has no comment node, so
  dropping is the conversion - but the bridge's contract is to report what
  it could not carry. Block and inline comments now emit a warning naming
  the dropped content, the same way an unmapped symbol already does.

- **A pandoc `Figure` wrapping a single `Table` keeps the wrapper's
  attributes.** The two collapse into one Carve `table`, and the Figure's Attr
  was going nowhere - but pandoc's readers put the label on the Figure rather
  than on the Table it wraps, so the id a cross-reference resolves against was
  being dropped with the wrapper. They merge now: the outer id wins, classes
  union, key/values merge with the outer taking precedence.

- **A single-host `Figure` imports as a `figure`, whatever the host is.** Only
  an image and a table were read back as one; a `Figure` wrapping a quote, a
  code block or a paragraph hit the "general figure content unwrapped" path,
  which dropped the wrapper and left the caption as a trailing paragraph. That
  is the exact shape the forward direction emits for a captioned quote,
  listing or display-math block, so a document could not survive a round trip
  through pandoc. The host list is `figure.target`'s own list from
  `resources/ast-schema.json`, and it is no longer consulted only for a
  section 4c panel. A host that carries its own attributes crosses inside a
  `Div`, because pandoc's `BlockQuote`, `Para` and `CodeBlock` have no
  attribute slot; that wrapper is unwrapped on the way back and its attributes
  stay on the target, since a `div` is not a legal figure target in the first
  place.

- **Line blocks actually reach `LineBlock` now.** The arm for the `line_block`
  node type has been here since the smart-punctuation change, and no document
  could reach it: the PINNED published engine models `::: |` as a div carrying
  the `line-block` class, and only carve-js main emits the node type. Every line
  block a user could write fell through to the Div branch and reached the writers
  as a classed paragraph. Both spellings are handled now, and a STANZA break is
  an empty line entry rather than two stanzas run together.

- **A `LineBlock` on the way IN is a line block, not a flattened paragraph.** The
  reverse direction warned "LineBlock has no Carve form" - it has one, PART 9
  SS23 - and joined the verse with hard breaks. A test pinned that warning.

- **The resolved no-break space stops leaking.** The engines publish U+E000, a
  PRIVATE-USE codepoint, for a no-break space the parser resolved from an escaped
  space or from a line block's preserved indentation (markup-carve/carve#721).
  It was passed straight through, so every writer downstream - docx, LaTeX, HTML -
  rendered a tofu box where a no-break space belonged, with no warning. It now
  maps to U+00A0.

- **No more warning per substitution.** Each of the three hit the `default:`
  arm, which warns, so a document with ordinary prose punctuation produced a
  warning for every quote, dash and ellipsis in it.

- **A crossref to a numbered figure or table resolves to "Figure 1", not the
  raw id.** The pass-1 crossref target map was built from heading ids only, so
  `</#fig-sun>` to a captioned figure or table always missed and fell back to
  the "unresolved target" warning with the raw id as link text - even though
  the caption's own number already rendered correctly next to it. The target
  map now also carries every numbered figure/table caption's computed
  "Label N" text, keyed by its own `{#id}`, resolved regardless of whether the
  crossref precedes or follows its target in the source.
