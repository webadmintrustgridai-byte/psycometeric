import { strFromU8, unzipSync } from 'fflate';

const MAX_UNPACKED = 30_000_000;

const decode = (text: string) => text
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
  .replace(/&amp;/g, '&');
/** Joins the parts of a text whose words have different formats. */
const textOf = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decode(m[1])).join('');
const columnIndex = (reference: string) => [...reference.replace(/\d+/g, '')].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The rows of the first sheet of an Excel file, as text. Formulas give their last result. */
export function parseXlsx(bytes: Uint8Array): string[][] {
  let unpacked = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: file => {
        if (!/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(file.name)) return false;
        unpacked += file.originalSize;
        if (unpacked > MAX_UNPACKED) throw new Error('too large');
        return true;
      }
    });
  } catch {
    throw new Error('This Excel file could not be read. Save it again as .xlsx or .csv and try once more.');
  }
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : '');
  const firstId = /<sheet\s[^>]*r:id="([^"]+)"/.exec(read('xl/workbook.xml'))?.[1];
  const link = [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(tag => tag.includes(`Id="${firstId}"`));
  const target = /Target="\/?(?:xl\/)?([^"]+)"/.exec(link || '')?.[1] || 'worksheets/sheet1.xml';
  const sheet = read(`xl/${target}`);
  if (!sheet) throw new Error('This Excel file has no sheet that can be read.');
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]));

  const rows: string[][] = [];
  for (const [, body] of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    for (const [, attributes, content = ''] of (body || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = /\br="([A-Z]+)\d+"/.exec(attributes);
      const index = at ? columnIndex(at[1]) : row.length;
      const type = /\bt="(\w+)"/.exec(attributes)?.[1];
      const value = /<v>([\s\S]*?)<\/v>/.exec(content)?.[1] ?? '';
      while (row.length < index) row.push('');
      row[index] = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? textOf(content) : decode(value);
    }
    if (row.some(cell => cell.trim())) rows.push(row);
  }
  return rows;
}
