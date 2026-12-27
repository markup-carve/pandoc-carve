# Pandoc format fidelity

Generated from [roundtrip-0.2-data.json](roundtrip-0.2-data.json) by `node scripts/fidelity.mjs`. Measured with **pandoc 3.15**. Each row is a Pandoc construct imported through the bridge. “Core node” means the construct maps to a typed Carve node; “data carrier” means it is kept in bridge data; “reported loss” means the bridge reports that it cannot keep the construct. “Same tree” and “kept” are the measured reverse-trip verdicts. This table is a measured guide, not a normative guarantee for later Pandoc versions.

| Construct | DOCX | ODT | EPUB | JATS |
|---|---|---|---|---|
| emph | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| strong | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| underline | core node (same tree) | core node (kept) | core node (kept) | core node (same tree) |
| strikeout | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| superscript | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| subscript | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| smallcaps | core node (same tree) | reported loss | core node (kept) | core node (same tree) |
| quoted double | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| quoted single | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| code inline | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| code inline attrs | reported loss | reported loss | core node (kept) | core node (kept) |
| math inline | core node (kept) | core node (kept) | core node (kept) | core node (same tree) |
| math display | core node (kept) | reported loss | core node (kept) | core node (same tree) |
| rawinline html | reported loss | reported loss | core node (kept) | reported loss |
| rawinline tex | reported loss | reported loss | reported loss | reported loss |
| linebreak | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| softbreak | reported loss | reported loss | reported loss | core node (same tree) |
| span attrs | reported loss | core node (kept) | core node (kept) | reported loss |
| note | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| cite | reported loss | reported loss | core node (kept) | reported loss |
| link | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| link title | core node (same tree) | reported loss | core node (kept) | reported loss |
| link attrs | reported loss | reported loss | core node (kept) | core node (kept) |
| image | core node (kept) | core node (kept) | core node (kept) | core node (same tree) |
| image title | core node (kept) | reported loss | core node (kept) | core node (same tree) |
| image size | core node (kept) | reported loss | core node (kept) | reported loss |
| header | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| header level | core node (kept) | core node (kept) | core node (kept) | reported loss |
| header attrs | reported loss | reported loss | core node (kept) | reported loss |
| blockquote | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| codeblock | core node (same tree) | core node (same tree) | core node (kept) | core node (same tree) |
| codeblock lang | reported loss | core node (kept) | core node (kept) | core node (same tree) |
| codeblock attrs | reported loss | reported loss | core node (kept) | core node (kept) |
| rawblock html | reported loss | reported loss | core node (kept) | reported loss |
| rawblock tex | reported loss | reported loss | reported loss | reported loss |
| hrule | core node (same tree) | core node (kept) | core node (kept) | reported loss |
| lineblock | core node (kept) | core node (kept) | core node (kept) | reported loss |
| div attrs | reported loss | core node (kept) | core node (kept) | reported loss |
| bulletlist | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| orderedlist | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| ol start | core node (same tree) | reported loss | core node (kept) | reported loss |
| ol style roman | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| ol style alpha | core node (same tree) | core node (same tree) | core node (kept) | core node (kept) |
| ol delim paren | core node (same tree) | core node (same tree) | reported loss | reported loss |
| ol example | reported loss | reported loss | reported loss | reported loss |
| list nested | core node (same tree) | core node (kept) | core node (kept) | core node (kept) |
| list loose | core node (same tree) | reported loss | core node (kept) | reported loss |
| deflist | core node (same tree) | core node (kept) | core node (kept) | core node (same tree) |
| figure | core node (kept) | core node (kept) | core node (kept) | core node (same tree) |
| figure attrs | reported loss | reported loss | core node (kept) | core node (kept) |
| table | core node (kept) | core node (same tree) | core node (kept) | core node (kept) |
| table head | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| table caption | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| table foot | core node (kept) | core node (kept) | core node (kept) | core node (kept) |
| table colspan | core node (kept) | core node (same tree) | core node (kept) | core node (kept) |
| table rowspan | core node (kept) | core node (same tree) | core node (kept) | core node (kept) |
| table align | core node (kept) | reported loss | core node (kept) | core node (kept) |
| table colwidth | core node (kept) | reported loss | core node (kept) | reported loss |
| table attrs | reported loss | reported loss | core node (kept) | reported loss |
| table attrs nocaption | reported loss | reported loss | core node (kept) | reported loss |
| table cell attrs | reported loss | reported loss | core node (kept) | reported loss |
| table cell align | core node (kept) | reported loss | core node (kept) | core node (kept) |
| table row attrs | reported loss | reported loss | core node (kept) | reported loss |
| table block cell | core node (kept) | core node (same tree) | core node (kept) | core node (kept) |
| table rowheadcols | reported loss | core node (kept) | core node (kept) | reported loss |
| table multibody | reported loss | reported loss | core node (kept) | core node (kept) |

Section breaks, per-section page size, orientation, columns, and headers are bridge concerns. Pandoc's DOCX reader does not expose those section facts to this bridge, so they cannot be placed in `carve.style`; root page metadata describes only the first section when available.
