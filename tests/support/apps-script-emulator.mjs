// Runs AllInOneCode.gs against sheets in memory. Like Google Sheets, a cell turns the text
// "09:00" into a time, "2026-12-29" into a date, "42" into a number and "=..." into a formula,
// and a leading apostrophe keeps text as text.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export class Formula {
  constructor(text) { this.text = text; }
}

function toCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return value;
  if (value.startsWith("'")) return value.slice(1);
  if (/^[=+]/.test(value) && value.length > 1) return new Formula(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00+05:30`);
  const time = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (time) return Object.assign(new Date(Date.UTC(1899, 11, 30, time[1], time[2])), { shown: `${value}:00` });
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

export function loadScript({ properties = {}, now } = {}) {
  const sheets = new Map();
  const emails = [];
  const cache = new Map();

  const makeSheet = name => {
    const rows = [];
    const width = () => Math.max(0, ...rows.map(row => row.length));
    const range = (top, left, height = 1, columns = 1) => {
      const self = {
        getValues: () => Array.from({ length: height }, (_, r) =>
          Array.from({ length: columns }, (_, c) => rows[top - 1 + r]?.[left - 1 + c] ?? '')),
        getDisplayValues: () => self.getValues().map(row => row.map(v => v?.shown ?? String(v))),
        setValues(matrix) {
          if (matrix.length !== height || matrix.some(row => row.length !== columns)) {
            throw new Error(`The data does not match the range in ${name}: ${matrix.length}x${matrix[0]?.length} into ${height}x${columns}`);
          }
          matrix.forEach((line, r) => {
            while (rows.length < top + r) rows.push([]);
            line.forEach((value, c) => {
              const row = rows[top - 1 + r];
              while (row.length < left - 1 + c) row.push('');
              row[left - 1 + c] = toCell(value);
            });
          });
          return self;
        },
        setValue: value => range(top, left).setValues([[value]])
      };
      for (const style of ['setFontWeight', 'setBackground', 'setFontColor', 'setBackgrounds', 'setFontColors']) self[style] = () => self;
      return self;
    };
    return {
      rows,
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: width,
      getMaxColumns: () => Math.max(26, width()),
      insertColumnAfter() {},
      getDataRange: () => range(1, 1, Math.max(rows.length, 1), Math.max(width(), 1)),
      getRange: range,
      appendRow: row => { rows.push(row.map(toCell)); },
      deleteRow: index => { rows.splice(index - 1, 1); },
      deleteRows: (index, count) => { rows.splice(index - 1, count); },
      clear: () => { rows.length = 0; },
      clearContents: () => { rows.length = 0; },
      setFrozenRows() {}
    };
  };

  const spreadsheet = {
    getId: () => 'emulated', getUrl: () => 'https://sheet.test',
    getSheetByName: name => sheets.get(name) ?? null,
    insertSheet: name => { const sheet = makeSheet(name); sheets.set(name, sheet); return sheet; },
    setActiveSheet() {}, moveActiveSheet() {}
  };
  const context = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] ?? null, setProperty: (key, value) => { properties[key] = value; } }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key) ?? null, put: (key, value) => cache.set(key, value) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: text => { const output = { getContent: () => text, setMimeType: () => output }; return output; }
    },
    MailApp: { sendEmail: mail => emails.push(mail) },
    Logger: { log() {} },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) => [...crypto.createHmac('sha256', key).update(value).digest()].map(b => (b > 127 ? b - 256 : b)),
      formatDate: (date, zone, pattern) => {
        const india = new Date(date.getTime() + 5.5 * 3600_000).toISOString();
        return pattern === 'yyyy-MM-dd' ? india.slice(0, 10) : india;
      }
    }
  });
  vm.runInContext(readFileSync('PSYCHOMETRIC_APPS_SCRIPT/AllInOneCode.gs', 'utf8'), context);
  // Dates made outside the sandbox must pass the script's "instanceof Date" checks.
  context.Date = Date;
  context.setupMasterDatabase();

  const secret = properties.CENTRAL_SYNC_SECRET;
  let count = 0;
  const sign = (action, id = `request-${++count}`) => {
    if (!secret) return {};
    const centralTs = String(Date.now());
    const centralSignature = crypto.createHmac('sha256', secret).update(`${centralTs}.${id}.${action}`).digest('hex');
    return { centralTs, centralRequestId: id, centralSignature };
  };
  return {
    context, emails, sheet: name => sheets.get(name),
    rows: name => {
      const [headers, ...rows] = sheets.get(name).rows;
      return rows.map(row => Object.fromEntries(headers.map((header, i) => [header, row[i] ?? ''])));
    },
    post: (body, id) => JSON.parse(context.doPost({ parameter: {}, postData: { contents: JSON.stringify({ ...body, ...sign(body.action, id) }) } }).getContent()),
    get: params => JSON.parse(context.doGet({ parameter: { ...params, ...sign(params.action) } }).getContent()),
    raw: body => JSON.parse(context.doPost({ parameter: {}, postData: { contents: JSON.stringify(body) } }).getContent())
  };
}
