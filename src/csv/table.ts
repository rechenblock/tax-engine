/** A small reader for comma, semicolon or tab separated text (RFC 4180: quotes, doubled quotes, any line end). */
export interface Table {
  header: string[];
  /** Rows with the 1-based line of the text each begins on. */
  rows: { line: number; cells: string[] }[];
}

/** The mark that separates the cells of the first line; what stands in quotes does not count. */
function delimiterOf(text: string): string {
  const first = (text.split(/\r?\n/, 1)[0] ?? '').replace(/"[^"]*"/g, '');
  const count = (mark: string) => first.split(mark).length;
  return [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

export function parseTable(source: string): Table {
  const text = source.replace(/^\uFEFF/, '');
  const delimiter = delimiterOf(text);
  const records: Table['rows'] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRecord = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== '')) records.push({ line: start, cells });
    [cells, cell] = [[], ''];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += c;
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === '') [quoted, cell] = [true, ''];
    else if (c === delimiter) {
      cells.push(cell.trim());
      cell = '';
    } else if (c === '\n') {
      endRecord();
      start = line;
    } else if (c !== '\r') cell += c;
  }
  endRecord();
  const [header, ...rows] = records;
  return { header: header?.cells ?? [], rows };
}

/** One line of a CSV file; a cell with a separator, a quote or a line end is put in quotes. */
export const formatRow = (cells: readonly string[]): string => cells.map((c) => (/[",\n\r]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',');
