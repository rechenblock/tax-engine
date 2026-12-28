/** Something in a text that cannot be read, with its 1-based line. */
export interface TableProblem {
  line: number;
  message: string;
}

/** A small reader for comma, semicolon or tab separated text (RFC 4180: quotes, doubled quotes, any line end). */
export interface Table {
  /** The column names, in small letters. */
  header: string[];
  /** Rows with the 1-based line of the text each begins on. A row with a problem is not among them. */
  rows: { line: number; cells: string[]; /** Its place among the rows of the text, from 1. */ place: number }[];
  /** What would lose or mix up cells if it were read all the same. */
  problems: TableProblem[];
}

/** The mark that separates the cells of the first line; what stands in quotes does not count. */
function delimiterOf(text: string): string {
  const first = (text.split(/\r?\n/, 1)[0] ?? '').replace(/"[^"]*"/g, '');
  const count = (mark: string) => first.split(mark).length;
  return [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

interface TextRecord {
  line: number;
  cells: string[];
  problem?: TableProblem;
}

function recordsOf(text: string): TextRecord[] {
  const delimiter = delimiterOf(text);
  const records: TextRecord[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  /** The cell was in quotes, which are closed. */
  let closed = false;
  let quoteLine = 1;
  let problem: TableProblem | undefined;
  let line = 1;
  let start = 1;
  const endCell = () => {
    cells.push(cell.trim());
    [cell, closed] = ['', false];
  };
  const endRecord = () => {
    endCell();
    if (problem || cells.some((c) => c !== '')) records.push({ line: start, cells, ...(problem ? { problem } : {}) });
    [cells, problem] = [[], undefined];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += c;
        i++;
      } else [quoted, closed] = [false, true];
    } else if (c === '"' && !closed && cell.trim() === '') [quoted, cell, quoteLine] = [true, '', line];
    else if (c === delimiter) endCell();
    else if (c === '\n') {
      endRecord();
      start = line;
    } else if (c !== '\r') {
      // the quote may have been opened by mistake and closed by one of a later row: the rows between would be lost
      if (closed && c.trim() !== '') problem ??= { line: quoteLine, message: 'text after the closing quote ("): a cell in quotes ends with them, a quote inside is written twice ("")' };
      cell += c;
    }
  }
  if (quoted) problem = { line: quoteLine, message: 'a quote (") is opened here and never closed: nothing after it can be read' };
  endRecord();
  return records;
}

export function parseTable(source: string): Table {
  const [first, ...records] = recordsOf(source.replace(/^\uFEFF/, ''));
  const header = first?.cells.map((name) => name.toLowerCase()) ?? [];
  const twice = [...new Set(header.filter((name, i) => name !== '' && header.indexOf(name) !== i))];
  const problems: TableProblem[] = [
    ...(first?.problem ? [first.problem] : []),
    ...(twice.length > 0 ? [{ line: 1, message: `the column ${twice.map((name) => `"${name}"`).join(', ')} is there twice` }] : []),
  ];
  // the names of the columns decide what every cell is: without them no row can be read
  if (problems.length > 0) return { header, rows: [], problems };
  const rows: Table['rows'] = [];
  records.forEach(({ line, cells, problem }, index) => {
    const beyond = cells.slice(header.length).filter((cell) => cell !== '');
    if (problem) problems.push(problem);
    else if (beyond.length > 0) problems.push({ line, message: `${beyond.map((cell) => `"${cell}"`).join(', ')} stands beyond the last column of the header` });
    else rows.push({ line, cells, place: index + 1 });
  });
  return { header, rows, problems };
}

/** One line of a CSV file; a cell with a separator, a quote or a line end is put in quotes. */
export const formatRow = (cells: readonly string[]): string => cells.map((c) => (/[",\n\r]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',');
