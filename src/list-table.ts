/** Tables whose cells hold blocks, as Carve's `::: list-table` (docs/extension-contract.md, section 5). */
import type { Attrs, Block, CaptionNode, Inline, Node, TableBodyNode, TableCellNode, TableNode, TableRowNode } from '@markup-carve/carve';

type Div = Extract<Block, { type: 'div' }>;
type List = Extract<Block, { type: 'list' }>;
type Item = List['children'][number];
type Section = Exclude<TableNode['children'][number], { type: 'comment' }>;
type KeyValues = [string, string][];

const TABLE_KEYS = new Set(['aligns', 'valigns', 'widths', 'header-rows', 'header-cols', 'footer-rows']);
const CELL_KEYS = new Set(['align', 'valign', 'header', 'header-row']);
const ALIGNS = ['left', 'right', 'center'] as const;
const VALIGNS = ['top', 'middle', 'bottom', 'baseline'] as const;
/** The limits of the engine's extension: a larger list stays a list there. */
const fits = (rows: number, columns: number): boolean => rows <= 1e4 && rows * columns <= 1e5;

const isRow = (x: { type: string }): x is TableRowNode => x.type === 'table_row';
const sections = (table: TableNode): Section[] => table.children.filter((x): x is Section => x.type !== 'comment');
const isParagraph = (x: Node | undefined): x is Extract<Node, { type: 'paragraph' | 'cell_paragraph' }> => x?.type === 'paragraph' || x?.type === 'cell_paragraph';
const withAttrs = (id: string | undefined, classes: string[], keyValues: KeyValues): { attrs?: Attrs } =>
  id || classes.length || keyValues.length ? { attrs: { ...(id ? { id } : {}), ...(classes.length ? { classes } : {}), ...(keyValues.length ? { keyValues } : {}) } } : {};
const list = (children: Item[]): List => ({ type: 'list', marker: { kind: 'bullet', char: '-' }, spacing: 'tight', children });
const textItem = (value: string): Item => ({ type: 'list_item', children: [{ type: 'paragraph', children: [{ type: 'text', value }] }] });
const emptyItem = (): Item => ({ type: 'list_item', children: [{ type: 'comment', form: 'line', value: '' }] });

/** A pipe table holds one line of text per cell. */
export function needsListTable(table: TableNode): boolean {
  const rows = sections(table).flatMap(x => x.children.filter(isRow));
  return fits(rows.length, table.columns.length)
    && rows.some(row => row.children.some(cell => cell.span === undefined && (cell.children.length !== 1 || !isParagraph(cell.children[0]) || breaksInside(cell.children[0].children))));
}
/** A pipe cell can end with a hard break, but not go on after one. */
const breaksInside = (line: Inline[]): boolean => line.some((x, at) => x.type === 'hard_break' ? at < line.length - 1 : contains(x, y => y.type === 'hard_break'));

function contains(node: Node, test: (node: Node) => boolean): boolean {
  return test(node) || ('children' in node && Array.isArray(node.children) && (node.children as Node[]).some(x => contains(x, test)));
}
const hasLineBreak = (node: Node): boolean => node.type === 'soft_break' || node.type === 'hard_break' || ('value' in node && typeof node.value === 'string' && node.value.includes('\n'));
/** A caption over several lines becomes one line in a div title. */
export const captionHasLines = (table: TableNode): boolean => table.caption?.children.some(x => contains(x, hasLineBreak)) ?? false;

/** C2-B-211: `aligns` and `widths` have no empty entry. An alignment behind a column without one goes on the cells, such a width is dropped. */
export function fitColumns(table: TableNode, warnings: string[]): void {
  const aligned = table.columns.map(x => x.align);
  const hasGap = (values: unknown[]): boolean => values.some((x, at) => x !== undefined && at > 0 && values[at - 1] === undefined);
  const gap = hasGap(aligned);
  if (hasGap(table.columns.map(x => x.width))) {
    for (const column of table.columns) delete column.width;
    const message = 'field-unspellable: Carve source cannot spell the width of only some columns';
    if (!warnings.includes(message)) warnings.push(message);
  }
  const all = sections(table);
  const starts: { cell: TableCellNode; section: Section }[][] = aligned.map(() => []);
  for (const section of all) {
    const covered: number[] = [];
    for (const row of section.children.filter(isRow)) {
      let column = 0;
      const skip = (): void => { while (covered[column]) covered[column++]!--; };
      for (const cell of row.children) {
        if (cell.span) continue;
        skip();
        starts[column]?.push({ cell, section });
        for (let i = 0; i < (cell.colspan ?? 1); i++) covered[column++] = (cell.rowspan ?? 1) - 1;
      }
      while (column < aligned.length) { skip(); column++; }
    }
  }
  const heads = all.filter(x => x.type === 'table_head');
  const oneHeadRow = heads.length === 1 && heads[0]!.children.filter(isRow).length === 1;
  aligned.forEach((align, column) => {
    const cells = starts[column]!;
    if (gap && align) {
      // The header cell of a single head row aligns its column.
      const header = oneHeadRow ? cells.find(x => x.section === heads[0] && x.cell.header && (x.cell.colspan ?? 1) === 1)?.cell : undefined;
      if (header && (header.align ?? align) === align) header.align = align;
      else for (const { cell } of cells) cell.align ??= align;
      delete table.columns[column]!.align;
    }
    // The last aligned header cell of the head sets the column in Carve, over a declared alignment.
    const set = [...cells].reverse().find(x => x.section.type === 'table_head' && x.cell.header && x.cell.align)?.cell.align;
    const message = 'field-unspellable: Carve source cannot align a header cell without its column';
    if (set && set !== (table.columns[column]!.resolvedAlign ?? align) && cells.some(x => !x.cell.align) && !warnings.includes(message)) warnings.push(message);
  });
}

/** The percentage of a column width; the last digit of a repeating fraction may differ. */
function percentage(fraction: number): string | undefined {
  const moved = /^0\.(\d\d)(\d+)$/u.exec(String(fraction));
  const exact = moved ? String(Number(`${moved[1]}.${moved[2]}`)) : '';
  const written = Number(exact) / 100 === fraction ? exact : String(Number((fraction * 100).toPrecision(15)));
  return /^\d+(?:\.\d+)?$/u.test(written) && Number(written) > 0 && Number(written) <= 100 ? written : undefined;
}

export function tableToListTable(table: TableNode, warnings: string[]): Div {
  const lose = (what: string): void => { const message = `field-unspellable: a list table in Carve source cannot spell ${what}`; if (!warnings.includes(message)) warnings.push(message); };
  if (table.children.some(x => x.type === 'comment') || sections(table).some(x => x.children.some(y => y.type === 'comment'))) lose('a comment between its rows');
  const all = sections(table);
  const bodies = all.filter((x): x is TableBodyNode => x.type === 'table_body');
  if (bodies.length > 1 && bodies.some(x => !x.children.some(isRow))) lose('a table_body without rows');
  if (new Set(bodies.map(x => x.rowHeadColumns ?? 0)).size > 1) lose('a rowHeadColumns that differs between two table_body nodes');
  for (const section of all) {
    if (section.attrs) lose(`the attrs of a ${section.type}`);
    if (section.children.some(x => isRow(x) && x.attrs)) lose('the attrs of a table_row');
  }
  const rowsOf = (type: Section['type']): { row: TableRowNode; section: Section }[] => all.filter(x => x.type === type).flatMap(section => section.children.filter(isRow).map(row => ({ row, section })));
  const head = rowsOf('table_head');
  const foot = rowsOf('table_foot');
  const width = table.columns.length;
  const partlyAligned = table.columns.some(x => !x.align);

  type Slot = { cell: TableCellNode; header: boolean } | '^' | '<' | undefined;
  const grid: Slot[][] = [];
  /** The rows that carry `header-row`. After a row without it, such a row opens a new body. */
  const headerRows = new Set<number>();
  let hasData = false;
  for (const section of all) {
    const rows = section.children.filter(isRow);
    const covered = new Map<number, { rows: number; mark: '^' | undefined }>();
    rows.forEach((row, at) => {
      const slots: Slot[] = [];
      const cover = (): void => {
        for (let above = covered.get(slots.length); above; above = covered.get(slots.length)) {
          if (--above.rows === 0) covered.delete(slots.length);
          slots.push(above.mark);
        }
      };
      const rowHeads = section.type === 'table_body' ? section.rowHeadColumns ?? 0 : 0;
      for (const cell of row.children) {
        if (cell.span) continue;
        cover();
        const column = slots.length;
        const colspan = Math.max(1, Math.min(cell.colspan ?? 1, width - column));
        const rowspan = Math.min(cell.rowspan ?? 1, rows.length - at);
        if (rowspan > 1 && colspan > 1) lose('a table_cell that spans both rows and columns');
        slots.push({ cell, header: cell.header || column < rowHeads });
        for (let i = 1; i < colspan; i++) slots.push('<');
        if (rowspan > 1) for (let i = 0; i < colspan; i++) covered.set(column + i, { rows: rowspan - 1, mark: colspan === 1 ? '^' : undefined });
      }
      cover();
      if (section.type === 'table_body') {
        const marked = rowHeads < width && typeof slots[0] === 'object' && slots.every(slot => typeof slot === 'string' || (slot && slot.cell.header));
        const opens = at === 0 && section !== bodies[0];
        if (marked && opens === hasData) { headerRows.add(grid.length); hasData = false; }
        else { if (opens) lose('the boundary between two table_body nodes'); hasData = true; }
      }
      grid.push(slots);
    });
  }
  const isHeader = (slot: Slot): boolean => typeof slot === 'object' && slot.header;
  if (grid.slice(0, head.length).some(slots => slots.some(slot => typeof slot === 'object' && !slot.header))) lose('a table_cell of the head that is no header');
  // A mark takes its cell from above or the left, so it does not end the run of header cells.
  const leading = grid.slice(head.length).filter((_, at) => !headerRows.has(at + head.length)).map(slots => { const end = slots.findIndex(slot => !isHeader(slot) && typeof slot !== 'string'); return end < 0 ? slots.length : end; });
  const headerCols = leading.length ? Math.min(...leading) : 0;

  const valignOf = (cell: TableCellNode, column: number): TableCellNode['valign'] => cell.valign ?? table.columns[column]?.valign;
  const valigns = table.columns.map((_, column) => {
    const found = new Set(grid.flatMap(slots => { const slot = slots[column]; return typeof slot === 'object' ? [valignOf(slot.cell, column)] : []; }));
    const [only] = found;
    return found.size === 1 && only !== 'baseline' ? only : undefined;
  });
  const sharedValigns = width > 0 && valigns.every(Boolean);

  const items = grid.map((slots, at) => ({
    type: 'list_item' as const,
    children: [list((slots.length ? slots : [undefined]).map((slot, column) => {
      if (slot === undefined) return emptyItem();
      if (typeof slot === 'string') return textItem(slot);
      const align = slot.cell.align ?? (partlyAligned ? table.columns[column]?.align : undefined);
      return cellItem(slot.cell, align, sharedValigns ? undefined : valignOf(slot.cell, column), headerRows.has(at) ? column ? undefined : 'header-row' : slot.header && at >= head.length && column >= headerCols ? 'header' : undefined, lose);
    }))],
  }));

  const keyValues = (table.attrs?.keyValues ?? []).filter(([key]) => { if (TABLE_KEYS.has(key)) lose(`the ${key} attribute of a table`); return !TABLE_KEYS.has(key); });
  if (width && !partlyAligned) keyValues.push(['aligns', table.columns.map(x => x.align).join(',')]);
  if (sharedValigns) keyValues.push(['valigns', valigns.join(',')]);
  if (table.columns.some(x => x.width !== undefined)) {
    const widths = table.columns.map(x => x.width === undefined ? undefined : percentage(x.width));
    if (widths.includes(undefined)) lose('the width of only some columns'); else keyValues.push(['widths', widths.join(',')]);
  }
  for (const [key, count] of [['header-rows', head.length], ['header-cols', headerCols], ['footer-rows', foot.length]] as const) if (count) keyValues.push([key, String(count)]);
  const title = captionTitle(table.caption, lose);
  return {
    type: 'div', ...(title ? { title } : {}), children: [list(items)],
    ...withAttrs(table.attrs?.id, ['list-table', ...(table.attrs?.classes ?? [])], keyValues),
    ...(table.lang === undefined ? {} : { lang: table.lang }), ...(table.dir === undefined ? {} : { dir: table.dir }),
  };
}

function captionTitle(caption: CaptionNode | undefined, lose: (what: string) => void): Inline[] | undefined {
  if (!caption) return undefined;
  if (caption.short) lose('the short caption of a table');
  if (caption.attrs) lose('the attrs of a caption');
  if (caption.children.length !== 1 || caption.children[0]?.type !== 'paragraph') lose('a caption of several blocks');
  const lines = caption.children.flatMap(linesOf).map(x => x.map(y => oneLine(y, lose)));
  return lines.flatMap((x, at): Inline[] => [...(at ? [{ type: 'text' as const, value: ' ' }] : []), ...x]);
}

/** The text of a block, one entry per paragraph or line. */
function linesOf(node: Node): Inline[][] {
  if (isParagraph(node) || node.type === 'heading') return node.children.length ? [node.children] : [];
  if ('children' in node && Array.isArray(node.children)) return (node.children as Node[]).flatMap(linesOf);
  return node.type === 'code_block' ? node.value.split('\n').filter(Boolean).map((value): Inline[] => [{ type: 'text', value }]) : [];
}

/** A div title is one line of source. */
function oneLine(node: Inline, lose: (what: string) => void): Inline {
  if (node.type === 'hard_break') lose('a hard break in a caption');
  if (node.type === 'soft_break' || node.type === 'hard_break') return { type: 'text', value: ' ' };
  if (hasLineBreak(node)) { lose(`a line break in the ${node.type} of a caption`); return { ...node, value: (node as { value: string }).value.replace(/\s*\n\s*/gu, ' ') } as Inline; }
  return 'children' in node && Array.isArray(node.children) ? { ...node, children: (node.children as Inline[]).map(x => oneLine(x, lose)) } as Inline : node;
}

function cellItem(cell: TableCellNode, align: TableCellNode['align'], valign: TableCellNode['valign'], header: 'header' | 'header-row' | undefined, lose: (what: string) => void): Item {
  if (cell.scope) lose('the scope of a table_cell');
  if (cell.headerIds) lose('the headers of a table_cell');
  const own = (cell.attrs?.keyValues ?? []).filter(([key]) => { if (CELL_KEYS.has(key)) lose(`the ${key} attribute of a table_cell`); return !CELL_KEYS.has(key); });
  const keyValues: KeyValues = [...own, ...(header ? [[header, '']] as KeyValues : []), ...(align ? [['align', align]] as KeyValues : []), ...(valign ? [['valign', valign]] as KeyValues : [])];
  let children = cell.children.flatMap((x): Block[] => x.type !== 'cell_paragraph' ? [x] : x.children.length ? [{ type: 'paragraph', children: x.children }] : []);
  const only = children.length === 1 && children[0]?.type === 'paragraph' && children[0].children.length === 1 ? children[0].children[0] : undefined;
  if (only?.type === 'text' && (only.value === '<' || only.value === '^')) children = [{ type: 'paragraph', children: [{ type: 'literal_inline', value: only.value }] }];
  return { type: 'list_item', children: children.length ? children : emptyItem().children, ...withAttrs(cell.attrs?.id, cell.attrs?.classes ?? [], keyValues) };
}

const valueOf = (attrs: Attrs | undefined, key: string): string | undefined => attrs?.keyValues?.find(([name]) => name === key)?.[1];
const without = (attrs: Attrs | undefined, keys: Set<string>, className?: string): { attrs?: Attrs } =>
  withAttrs(attrs?.id, (attrs?.classes ?? []).filter(x => x !== className), (attrs?.keyValues ?? []).filter(([key]) => !keys.has(key)));
const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined => values.find(x => x === value?.trim().toLowerCase());

/** The table that the list-table extension makes of a div, or undefined where it leaves the list alone. */
export function listTableToTable(div: Div): TableNode | undefined {
  const outer = div.children[0];
  if (div.attrs?.classes?.[0] !== 'list-table' || div.groupLabel !== undefined || div.children.length !== 1 || outer?.type !== 'list' || !outer.children.length) return undefined;
  const items: Item[][] = [];
  for (const row of outer.children) {
    const inner = row.children[0];
    if (row.task || row.children.length !== 1 || inner?.type !== 'list' || !inner.children.length || inner.children.some(x => x.task)) return undefined;
    items.push(inner.children);
  }
  const width = items.reduce((most, x) => Math.max(most, x.length), 0);
  if (!fits(items.length, width)) return undefined;
  const count = (key: string): number => { const value = valueOf(div.attrs, key); return value !== undefined && /^[0-9]+$/u.test(value) ? Math.min(Number(value), 1e4) : 0; };
  const head = Math.min(count('header-rows'), items.length);
  const foot = Math.min(count('footer-rows'), items.length - head);
  const headerCols = Math.min(count('header-cols'), width);
  const isHeaderRow = (row: number): boolean => valueOf(items[row]?.[0]?.attrs, 'header-row') !== undefined;
  // A header row after a data row opens a new body.
  const opensBody = (row: number): boolean => row > head && isHeaderRow(row) && !isHeaderRow(row - 1);
  const groups: number[] = [];
  for (let row = 0; row < items.length; row++) groups.push((groups[row - 1] ?? 0) + (row === head || row === items.length - foot || (row < items.length - foot && opensBody(row)) ? 1 : 0));

  let above: (TableCellNode | undefined)[] = [];
  const starts: TableCellNode[][] = Array.from({ length: width }, () => []);
  const rows = items.map((cells, at): TableRowNode => {
    const current: (TableCellNode | undefined)[] = [];
    const children: TableCellNode[] = [];
    for (let column = 0; column < width; column++) {
      const item = cells[column];
      const mark = item && markOf(item);
      const left = column && !(cells[column - 1] && markOf(cells[column - 1]!) === '^' && current[column - 1] === above[column - 1]) ? current[column - 1] : undefined;
      const up = at && groups[at] === groups[at - 1] ? above[column] : undefined;
      if (mark === '<' && left) { left.colspan = (left.colspan ?? 1) + 1; current[column] = left; continue; }
      if (mark === '^' && up && (up.colspan ?? 1) === 1) { up.rowspan = (up.rowspan ?? 1) + 1; current[column] = up; continue; }
      const cell = tableCell(item, at < head || (item !== undefined && (isHeaderRow(at) || column < headerCols)));
      // A cell that only fills up a short row is no target for a mark.
      current[column] = item && cell;
      children.push(cell);
      starts[column]!.push(cell);
    }
    above = current;
    return { type: 'table_row', children };
  });

  const entries = <T>(key: string, read: (entry: string) => T | undefined): T[] | undefined => {
    const values = valueOf(div.attrs, key)?.split(',').map(x => read(x.trim()));
    return values && !values.includes(undefined) ? values as T[] : undefined;
  };
  const aligns = entries('aligns', x => ALIGNS.find(y => y === x));
  // Pandoc has no vertical alignment for a column.
  entries('valigns', x => VALIGNS.find(y => y === x && y !== 'baseline'))?.forEach((valign, at) => { for (const cell of starts[at] ?? []) cell.valign ??= valign; });
  const widths = entries('widths', x => /^\d+(?:\.\d+)?$/u.test(x) && Number(x) > 0 && Number(x) <= 100 ? Number(x) / 100 : undefined);
  const columns = starts.map((cells, at): TableNode['columns'][number] => {
    // Pandoc's writers know the alignment of a column better than that of each cell.
    const shared = aligns || !cells.length || cells.some(x => x.align !== cells[0]!.align) ? undefined : cells[0]!.align;
    if (shared) for (const cell of cells) delete cell.align;
    const align = aligns?.[at] ?? shared;
    return { type: 'table_column', ...(align ? { align } : {}), ...(widths?.[at] ? { width: widths[at] } : {}) };
  });
  const body = rows.slice(head, rows.length - foot);
  // Pandoc cuts a cell that crosses the border of the row heads; each cell is marked as a header as well.
  let rowHeadColumns = headerCols;
  const inBody = new Set(body.flatMap(row => row.children));
  const crosses = (border: number): boolean => starts.some((cells, at) => at < border && cells.some(x => inBody.has(x) && at + (x.colspan ?? 1) > border));
  while (rowHeadColumns && crosses(rowHeadColumns)) rowHeadColumns--;
  const bodies: TableRowNode[][] = [];
  body.forEach((row, at) => { if (!at || groups[head + at] !== groups[head + at - 1]) bodies.push([]); bodies.at(-1)!.push(row); });
  return {
    type: 'table', columns, children: [
      ...(head ? [{ type: 'table_head' as const, children: rows.slice(0, head) }] : []),
      ...bodies.map(children => ({ type: 'table_body' as const, ...(rowHeadColumns ? { rowHeadColumns } : {}), children })),
      ...(foot ? [{ type: 'table_foot' as const, children: rows.slice(rows.length - foot) }] : []),
    ],
    ...(div.title?.length ? { caption: { type: 'caption' as const, children: [{ type: 'paragraph' as const, children: div.title }] } } : {}),
    ...without(div.attrs, TABLE_KEYS, 'list-table'),
    ...(div.lang === undefined ? {} : { lang: div.lang }), ...(div.dir === undefined ? {} : { dir: div.dir }),
  };
}

function markOf(item: Item): '^' | '<' | undefined {
  const only = !item.attrs && item.children.length === 1 && item.children[0]?.type === 'paragraph' && item.children[0].children.length === 1 ? item.children[0].children[0] : undefined;
  return only?.type === 'text' && (only.value === '^' || only.value === '<') ? only.value : undefined;
}

function tableCell(item: Item | undefined, header: boolean): TableCellNode {
  const blocks = item?.children ?? [];
  const only = blocks.length === 1 ? blocks[0] : undefined;
  const empty = !only ? !blocks.length : only.type === 'comment' && only.value === '';
  const children: TableCellNode['children'] = empty ? [{ type: 'cell_paragraph', children: [] }]
    : only?.type === 'paragraph' && !only.attrs && !only.caption && !only.role && only.lang === undefined && only.dir === undefined ? [{ type: 'cell_paragraph', children: only.children }] : blocks;
  const align = oneOf(ALIGNS, valueOf(item?.attrs, 'align'));
  const valign = oneOf(VALIGNS, valueOf(item?.attrs, 'valign'));
  return {
    type: 'table_cell', header: header || valueOf(item?.attrs, 'header') !== undefined, children,
    ...(align ? { align } : {}), ...(valign ? { valign } : {}), ...without(item?.attrs, CELL_KEYS),
  };
}
