# Development

## Setup and maintenance

Build from an existing source checkout with `npm ci && npm run build`. Run `npm test` for the full suite, including real Pandoc import and export checks for the example documents.

The test suite converts the whole shared spec corpus, which arrives as a
submodule:

```sh
git clone --recurse-submodules https://github.com/markup-carve/pandoc-carve
# or, in an existing clone:
git submodule update --init
npm ci && npm test
```

Without the submodule the corpus tests FAIL rather than skip - a skipped corpus
reads like a converted one, which is how a stack overflow reachable from a
two-word document stayed live on the published package.

## Carve engine

The engine is the `@markup-carve/carve` registry dependency in `package.json`. `vendor/carve` holds its tree schema, node slots, and render examples. `vendor/carve/SOURCE.json` names the release tag used to generate them. To update the engine, change the dependency in `package.json`, run `npm install`, check out the matching carve-js release tag, then run:

```bash
node scripts/vendor-carve.mjs /path/to/carve-js
```

The 0.1 implementation and dependency are absent from this package.
