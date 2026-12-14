import { readFileSync, writeFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('../docs/roundtrip-0.2-data.json', import.meta.url), 'utf8'));
const formats = ['docx', 'odt', 'epub', 'jats'];
const status = (probe, format) => {
  const bridge = data.reverse.direct[probe]?.verdict;
  const measured = data.reverse.formats[format]?.[probe]?.verdict;
  if (bridge === 'dropped' || measured === 'lost') return 'reported loss';
  if (bridge === 'data') return 'data carrier';
  return measured === 'same-tree' ? 'core node (same tree)' : 'core node (kept)';
};
const rows = data.reverse.probes.map(probe => `| ${probe.replaceAll('_', ' ')} | ${formats.map(format => status(probe, format)).join(' | ')} |`);
const text = `# Pandoc format fidelity\n\nGenerated from [roundtrip-0.2-data.json](roundtrip-0.2-data.json) by \`node scripts/fidelity.mjs\`. Measured with **${data.version}**. Each row is a Pandoc construct imported through the bridge. “Core node” means the construct maps to a typed Carve node; “data carrier” means it is kept in bridge data; “reported loss” means the bridge reports that it cannot keep the construct. “Same tree” and “kept” are the measured reverse-trip verdicts. This table is a measured guide, not a normative guarantee for later Pandoc versions.\n\n| Construct | DOCX | ODT | EPUB | JATS |\n|---|---|---|---|---|\n${rows.join('\n')}\n\nSection breaks, per-section page size, orientation, columns, and headers are bridge concerns. Pandoc's DOCX reader does not expose those section facts to this bridge, so they cannot be placed in \`carve.style\`; root page metadata describes only the first section when available.\n`;
writeFileSync(new URL('../docs/fidelity.md', import.meta.url), text);
