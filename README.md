# pandoc-carve

[![CI](https://img.shields.io/github/actions/workflow/status/markup-carve/pandoc-carve/ci.yml?branch=main&label=CI)](https://github.com/markup-carve/pandoc-carve/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@markup-carve/pandoc-carve)](https://www.npmjs.com/package/@markup-carve/pandoc-carve)
[![License](https://img.shields.io/github/license/markup-carve/pandoc-carve)](LICENSE)

pandoc-carve converts [Carve](https://markup-carve.github.io/carve/) documents to Pandoc JSON and back. It is for authors and tools that need Pandoc's import and export formats.

## Install

```bash
npm install @markup-carve/pandoc-carve
```

Requires Node.js 22 or later. Install Pandoc 3.12.1 or later on `PATH` to convert formats other than JSON; the project tests with Pandoc 3.12.1 and 3.14.

## Usage

```js
import { carveToPandoc, pandocToCarve } from '@markup-carve/pandoc-carve';

const { doc, warnings: exportWarnings } = carveToPandoc('# Title');
const { carve, warnings: importWarnings } = pandocToCarve(doc);
```

The package also provides the `pandoc-carve` command for file conversion. See the command line reference for formats, includes, offline images, and options.

## Documentation

- [Carve documentation](https://markup-carve.github.io/carve/)
- [Command line, API, and conversion reference](docs/reference.md)
- [Format round trips](docs/roundtrip-0.2.md)
- [Development guide](docs/development.md)
