import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/*
 * A runner must know how many things it compared, and say so when that number
 * is not what it should be.
 *
 * markup-carve/carve#755 collects the recurring shape: a check that reports
 * success without having verified anything. Two of its variants live in this
 * repository, and both were measured rather than reasoned about:
 *
 *   - test/corpus.test.mjs and test/equivalence.test.mjs generate their cases
 *     from `readdirSync(test/fixtures)`. Emptied, both register zero per-fixture
 *     tests and exit 0.
 *   - test/examples.test.mjs prints `ok examples: export article matches
 *     goldens` on a host with no pandoc, having compared ONE of the seven
 *     committed goldens for that example. That one is worse than a skip,
 *     because a skip is visible in the log and this is not.
 *
 * The wording is carve's, deliberately: this is the same sentence its
 * scripts/spec/participants.mjs writes, and the two repositories should not
 * disagree about what a short run reads like.
 */

/** @returns {string | null} a finding, or null when the count is sufficient */
export function shortfall({ label, actual, atLeast, of, hint }) {
  if (!Number.isInteger(actual) || actual < 0) {
    return `${label}: participant count is ${actual}, which is not a count at all`;
  }
  if (actual >= atLeast) return null;
  const subject = of ? ` ${of}` : '';
  const because = hint ? ` ${hint}` : '';
  return (
    `${label}: compared ${actual}${subject} but expected at least ${atLeast}. ` +
    `A run over fewer than it should have is not a pass - it is a smaller ` +
    `question answered.${because}`
  );
}

/**
 * The environments where a missing pandoc is a broken checkout rather than a
 * developer without it installed.
 *
 * The submodule check in test/spec-corpus.test.mjs already makes this argument
 * for the corpus - "a skipped corpus and a converted one look the same in a CI
 * log" - and pandoc is the same argument with a different subject: without it,
 * 30 of this suite's 186 tests skip and six of every seven export goldens stop
 * being compared, and the run is still green. The install step in ci.yml is the
 * only thing standing between that and a silent 156-test suite.
 */
export function pandocIsRequired() {
  if (process.env.REQUIRE_PANDOC === '0') return false;
  return Boolean(process.env.CI || process.env.REQUIRE_PANDOC);
}

export function pandocAtLeast315(executable) {
  const version = execFileSync(executable, ['--version'], { encoding: 'utf8' }).match(/^pandoc (\d+)\.(\d+)/);
  if (!version) throw new Error('Cannot determine Pandoc version');
  const [, major, minor] = version.map(Number);
  return major > 3 || (major === 3 && minor >= 15);
}

/** Locate a pandoc executable: $PANDOC, PATH, or the local test fallback. */
export function findPandoc() {
  const candidates = [process.env.PANDOC, 'pandoc', '/tmp/pandoc-3.11/bin/pandoc'].filter(Boolean);
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'pipe' });
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

/** Run pandoc -f json -t <target> over a Pandoc doc object; returns stdout. */
export function pandocRender(pandoc, doc, target, extraArgs = []) {
  const result = spawnSync(pandoc, ['-f', 'json', '-t', target, ...extraArgs], {
    input: JSON.stringify(doc),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`pandoc -t ${target} failed: ${result.stderr}`);
  }
  return result.stdout;
}

/*
 * How many documents the spec corpus SHOULD hold, derived rather than written
 * down.
 *
 * spec/tests/corpus is generated from the `::: compare` blocks in
 * spec/resources/examples/{core,extensions}.md and edge-cases/*.md, one document per
 * `carve` fence (a block may hold several), so those pages are
 * the corpus's own declaration of its size. Counting them leaves no literal in
 * a test file to go stale: adding an example upstream moves the expectation on
 * the next submodule bump instead of failing.
 *
 * The scan mirrors the spec's scripts/lib/example-pair-census.mjs: nothing
 * inside a fence is markup, and a block closes on its exact marker line.
 *
 * Shared by test/spec-corpus.test.mjs and test/roundtrip-corpus.test.mjs so the
 * two cannot disagree about how large the population is. Throws rather than
 * returning a number when a source page is missing: a count derived from pages
 * that are not there is the "smaller question answered" this module exists to
 * make loud.
 */
const EXAMPLE_PAGES = ['core.md', 'extensions.md'];
// The spec stores each edge-case section in its own file (carve#4132).
const EDGE_CASE_DIR = 'edge-cases';

const leadingRun = (s, ch) => {
  let n = 0;
  while (n < s.length && s[n] === ch) n++;
  return n;
};

/** @returns {number} the corpus pairs one example page declares */
export function declaredPairsIn(text) {
  return declaredInputsIn(text).length;
}

/**
 * The fixture bytes each declared pair writes, after the generator's
 * applyModifiers.
 * @returns {string[]}
 */
export function declaredInputsIn(text) {
  const inputs = [];
  let marker = null;
  let modifiers = [];
  let fence = null;
  let body = null;
  for (const line of text.split('\n')) {
    if (fence !== null) {
      if (line.startsWith(fence) && line.slice(fence.length).trim() === '') {
        fence = null;
        if (body !== null) inputs.push(fixtureInput(body.join('\n'), modifiers));
        body = null;
      } else if (body !== null) {
        body.push(line);
      }
      continue;
    }
    const ticks = leadingRun(line, '`');
    if (ticks >= 3) {
      fence = line.slice(0, ticks);
      if (marker !== null && line.slice(ticks).trim() === 'carve') body = [];
      continue;
    }
    const trimmed = line.trim();
    const colons = leadingRun(trimmed, ':');
    if (colons < 3) continue;
    if (marker === null) {
      if (/^[ \t]+compare(?:[ \t]|$)/.test(trimmed.slice(colons))) {
        marker = trimmed.slice(0, colons);
        modifiers = trimmed.split(/\s+/).slice(2);
      }
    } else if (trimmed === marker) {
      marker = null;
    }
  }
  return inputs;
}

function fixtureInput(carve, modifiers) {
  let out = carve + '\n';
  if (modifiers.includes('no-final-newline')) out = out.replace(/\n$/, '');
  if (modifiers.includes('crlf')) out = out.replace(/\n/g, '\r\n');
  if (modifiers.includes('cr')) out = out.replace(/\n/g, '\r');
  if (modifiers.includes('bom')) out = '\ufeff' + out;
  if (modifiers.includes('nul')) out = out.replace(/\u2400/g, '\u0000');
  return out;
}

/** @returns {number} the number of corpus pairs the spec pages declare */
export function declaredCorpusSize(repo) {
  const examplesDir = join(repo, 'spec', 'resources', 'examples');
  const edgeCaseDir = join(examplesDir, EDGE_CASE_DIR);
  const missing = (path) =>
    new Error(
      path + ' is missing - the submodule is incomplete, or the spec moved the ' +
        'corpus source pages again. Without them there is nothing to check the ' +
        'corpus size against.',
    );
  if (!existsSync(edgeCaseDir)) throw missing(edgeCaseDir);
  const edgeCasePages = readdirSync(edgeCaseDir)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .map((file) => join(EDGE_CASE_DIR, file));
  if (!edgeCasePages.length) throw missing(join(edgeCaseDir, '*.md'));
  // The generator writes one fixture per distinct input (carve#5244).
  const inputs = new Set();
  for (const page of [...EXAMPLE_PAGES, ...edgeCasePages]) {
    const path = join(examplesDir, page);
    if (!existsSync(path)) throw missing(path);
    for (const input of declaredInputsIn(readFileSync(path, 'utf8'))) inputs.add(input);
  }
  return inputs.size;
}

/*
 * The importer contract lives in the pinned spec, read in place so a spec bump
 * cannot leave a stale copy behind (#245).
 */
const specFile = (path) => JSON.parse(readFileSync(new URL(`../spec/${path}`, import.meta.url), 'utf8'));

export const migrationReportSchema = () => specFile('resources/migration-report-schema.json');

/** The importer-fidelity cases the pinned spec assigns to this repository. */
export function ownedImporterFixtures() {
  const manifest = specFile('tests/importer-fidelity/manifest.json');
  if (manifest.schemaVersion !== 2) throw new Error(`importer-fidelity manifest schemaVersion ${manifest.schemaVersion}, expected 2`);
  const owned = manifest.cases.filter((item) => item.repository === 'markup-carve/pandoc-carve');
  if (!owned.length) throw new Error('the pinned spec has no Pandoc-owned importer fixtures');
  return owned;
}
