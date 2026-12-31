import React, { useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AutomationService, ImportResult } from '../../services/automationService';
import { ImportRow, reviewImport, TEMPLATE_ROWS } from '../../utils/candidateImport';
import { downloadCsv, parseCsv } from '../../utils/csv';
import { parseXlsx } from '../../utils/xlsx';
import { Badge, Dialog, Feedback, Notice, ui } from './ui';
import { Download, Upload } from 'lucide-react';

const LABELS = { NEW: 'New', EXISTING: 'Registered', PROBLEM: 'Problem' };
const TONES = { NEW: 'good', EXISTING: 'plain', PROBLEM: 'bad' } as const;

/** Reads a candidate list, shows what will happen to every row, and adds the rows without problems. */
export const CandidateImport: React.FC<{ onClose: () => void; onChange: () => void }> = ({ onClose, onChange }) => {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [shortlist, setShortlist] = useState(true);
  const [done, setDone] = useState<number | null>(null);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const count = (status: ImportRow['status']) => rows.filter(row => row.status === status).length;
  // Without the shortlist mark there is nothing to change for people who are registered already.
  const usable = rows.filter(row => row.status === 'NEW' || (row.status === 'EXISTING' && shortlist));
  const isBusy = done !== null && !results;

  const open = async (file?: File) => {
    if (!file) return;
    setRows([]);
    setResults(null);
    setDone(null);
    setFileName(file.name);
    try {
      if (file.size > 5_000_000) throw new Error('This file is larger than 5 MB.');
      const isExcel = /\.xlsx$/i.test(file.name);
      if (!isExcel && !/\.csv$/i.test(file.name)) throw new Error('Choose a .csv or .xlsx file. Save an older .xls file as .xlsx first.');
      const cells = isExcel ? parseXlsx(new Uint8Array(await file.arrayBuffer())) : parseCsv(await file.text());
      if (cells.length > 1001) throw new Error('Upload at most 1,000 candidates at a time.');
      setRows(reviewImport(cells, ApiService.getCandidates()));
      setFeedback(null);
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
  };

  const start = async () => {
    setDone(0);
    const list = await AutomationService.importCandidates(usable.map(row => row.person), shortlist, setDone);
    setResults(list);
    const total = (status: ImportResult['status']) => list.filter(r => r.status === status).length;
    const noAccount = list.filter(r => r.status !== 'REFUSED' && (r.account === 'failed' || r.account === 'unknown')).length;
    setFeedback({
      text: [`${total('CREATED')} added. ${total('EXISTING')} were registered already and keep their ID.`,
        total('REFUSED') > 0 && `${total('REFUSED')} could not be added. The reasons are in the list.`,
        noAccount > 0 && `${noAccount} sign-in accounts could not be confirmed. Download the result to see them.`].filter(Boolean).join(' '),
      isError: total('REFUSED') > 0 || noAccount > 0
    });
    onChange();
  };

  const exportResults = () => downloadCsv('import_result', [
    ['Row', 'Name', 'Email', 'Result', 'Candidate_ID', 'Sign_in_account', 'Notes'],
    ...rows.map(row => {
      const result = results?.find(r => r.email === row.person.Primary_Email);
      const isUsed = usable.includes(row);
      return [row.line, row.person.Full_Name, row.person.Primary_Email, isUsed ? result?.status : 'NOT_ADDED', (isUsed && result?.Candidate_ID) || row.candidateId || '',
        (isUsed && result?.account) || '', [...row.notes, isUsed ? result?.message : ''].filter(Boolean).join(' ')];
    })
  ]);

  return (
    <Dialog title="Upload candidates" onClose={() => { if (!isBusy) onClose(); }} wide>
      <p className="text-sm text-slate-700">Choose a CSV or Excel file. Nothing is saved until you have seen the list. Nobody receives an email.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${ui.primary} cursor-pointer`}>
          <Upload className="w-4 h-4" />Choose file
          <input type="file" accept=".csv,.xlsx" className="sr-only" disabled={isBusy} onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button type="button" onClick={() => downloadCsv('candidate_template', TEMPLATE_ROWS)} className={ui.button}><Download className="w-4 h-4" />Download template</button>
        <span className="text-sm text-slate-600">{fileName}</span>
      </div>
      <Notice feedback={feedback} />
      {rows.length > 0 && (
        <>
          <p className="text-sm text-slate-800"><b>{rows.length} rows:</b> {count('NEW')} new, {count('EXISTING')} registered already, {count('PROBLEM')} with a problem</p>
          <div className="max-h-80 overflow-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm">
              <thead className={`sticky top-0 ${ui.head}`}><tr><th className="p-3">Row</th><th className="p-3">Candidate</th><th className="p-3">Result</th><th className="p-3">Notes</th></tr></thead>
              <tbody>
                {rows.map(row => {
                  const result = usable.includes(row) ? results?.find(r => r.email === row.person.Primary_Email) : undefined;
                  return (
                    <tr key={row.line} className="border-t border-slate-100 align-top">
                      <td className="p-3 tabular-nums">{row.line}</td>
                      <td className="p-3"><b>{row.person.Full_Name || '-'}</b><span className="block text-xs text-slate-600">{row.person.Primary_Email || '-'}</span></td>
                      <td className="p-3">
                        {result
                          ? <Badge tone={result.status === 'REFUSED' ? 'bad' : 'good'}>{result.status === 'CREATED' ? 'Added' : result.status === 'EXISTING' ? 'Kept' : 'Not added'}</Badge>
                          : <Badge tone={TONES[row.status]}>{LABELS[row.status]}</Badge>}
                      </td>
                      <td className="p-3 text-xs">{[...row.notes, result?.message].filter(Boolean).join(' ') || result?.Candidate_ID || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!results && (
              <>
                <label className="text-sm inline-flex items-center gap-2 mr-auto"><input type="checkbox" checked={shortlist} disabled={isBusy} onChange={e => setShortlist(e.target.checked)} />Mark everyone in this file as shortlisted</label>
                <button type="button" onClick={() => void start()} disabled={usable.length === 0 || isBusy} className={ui.primary}>
                  {isBusy ? `${done} of ${usable.length} done…` : `Save ${usable.length} ${usable.length === 1 ? 'candidate' : 'candidates'}`}
                </button>
              </>
            )}
            {results && <button type="button" onClick={exportResults} className={ui.button}><Download className="w-4 h-4" />Download result</button>}
          </div>
        </>
      )}
    </Dialog>
  );
};
