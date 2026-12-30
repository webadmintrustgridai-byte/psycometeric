/** Text that a spreadsheet would run as a formula. Phone numbers such as +91 98765 43210 are fine. */
const isFormula = (text: string) => /^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s().-]+$/.test(text);

export function toCsv(rows: unknown[][]): string {
  return rows
    .map(row => row.map(value => {
      let text = value === null || value === undefined ? '' : String(value);
      if (typeof value === 'string' && isFormula(text)) text = `'${text}`;
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(','))
    .join('\r\n');
}

export function downloadCsv(name: string, rows: unknown[][]): void {
  // The first character tells Excel that the file is UTF-8.
  const url = URL.createObjectURL(new Blob(['\uFEFF', toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}_${new Date().toLocaleDateString('en-CA')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads quoted values that contain commas, quotes or line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let isQuoted = false;
  const endValue = () => {
    // Undoes the apostrophe that toCsv puts before a formula.
    row.push(/^'[=+\-@]/.test(value) ? value.slice(1) : value);
    value = '';
  };
  const endRow = () => {
    endValue();
    if (row.some(cell => cell.trim())) rows.push(row);
    row = [];
  };
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (isQuoted) {
      if (char !== '"') value += char;
      else if (source[i + 1] === '"') {
        value += '"';
        i++;
      } else isQuoted = false;
    } else if (char === '"' && value === '') isQuoted = true;
    else if (char === ',') endValue();
    else if (char === '\n') endRow();
    else if (char !== '\r') value += char;
  }
  if (value || row.length > 0) endRow();
  return rows;
}
