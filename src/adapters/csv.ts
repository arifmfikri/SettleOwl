export interface CsvParsedRow {
  readonly line: number;
  readonly ok: true;
  readonly record: Record<string, string>;
}

export interface CsvErrorRow {
  readonly line: number;
  readonly ok: false;
  readonly error: string;
}

export type CsvRowResult = CsvParsedRow | CsvErrorRow;

function parseCsvLogicalRows(input: string): Array<{ line: number; cells?: string[]; error?: string }> {
  const rows: Array<{ line: number; cells?: string[]; error?: string }> = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;
  let fieldStarted = false;
  let justClosedQuote = false;

  const pushRow = () => {
    if (row.length === 0 && field === '' && !fieldStarted) return;
    row.push(field);
    rows.push({ line: rowStartLine, cells: row });
    row = [];
    field = '';
    fieldStarted = false;
    justClosedQuote = false;
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
      continue;
    }

    if (justClosedQuote && ch !== ',' && ch !== '\n' && ch !== '\r') {
      rows.push({ line: rowStartLine, error: 'Unexpected character after closing quote' });
      while (i < input.length && input[i] !== '\n') i += 1;
      row = [];
      field = '';
      fieldStarted = false;
      justClosedQuote = false;
      line += 1;
      rowStartLine = line;
      continue;
    }

    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      justClosedQuote = false;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      pushRow();
      line += 1;
      rowStartLine = line;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }

  if (inQuotes) {
    rows.push({ line: rowStartLine, error: 'Unclosed quoted CSV field' });
  } else {
    pushRow();
  }
  return rows;
}

export function parseCsvWithHeaders(input: string, requiredHeaders: readonly string[]): CsvRowResult[] {
  const clean = input.startsWith('\uFEFF') ? input.slice(1) : input;
  const logical = parseCsvLogicalRows(clean);
  if (logical.length === 0) return [];
  const head = logical[0];
  if (head.error || !head.cells) {
    return [{ line: head.line, ok: false, error: head.error ?? 'Invalid CSV header' }];
  }
  const headers = head.cells;
  if (headers.length !== requiredHeaders.length || requiredHeaders.some((h, idx) => headers[idx] !== h)) {
    return [{ line: head.line, ok: false, error: 'Unexpected CSV headers' }];
  }

  const out: CsvRowResult[] = [];
  for (let idx = 1; idx < logical.length; idx += 1) {
    const item = logical[idx];
    if (item.error || !item.cells) {
      out.push({ line: item.line, ok: false, error: item.error ?? 'Malformed CSV row' });
      continue;
    }
    if (item.cells.length !== headers.length) {
      out.push({ line: item.line, ok: false, error: 'CSV column count mismatch' });
      continue;
    }
    const record: Record<string, string> = Object.create(null);
    for (let c = 0; c < headers.length; c += 1) {
      record[headers[c]] = item.cells[c];
    }
    out.push({ line: item.line, ok: true, record });
  }
  return out;
}
