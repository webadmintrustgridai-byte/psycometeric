import React, { useEffect, useState } from 'react';
import { ApiService, ItemStatistics } from '../../services/apiService';
import { CONSOLIDATED_ASSESSMENTS, formatSetLabel, QuestionBankItem } from '../../types';
import { currentAttempt, isFinished, percentOf } from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { Download } from 'lucide-react';

const BAR = '#1d4ed8';
const RANGES = ['0–9', '10–19', '20–29', '30–39', '40–49', '50–59', '60–69', '70–79', '80–89', '90–100'];
const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const sum = (counts: Partial<Record<string, number>>) => Object.values(counts).reduce<number>((a, b) => a + (b || 0), 0);

/** Fewer than this and the numbers per question say more about chance than about the question. */
const ENOUGH_ANSWERS = 10;

interface ItemRow {
  question: QuestionBankItem;
  answers: number;
  correct: number;
  /** Correct in the higher scoring half minus correct in the lower scoring half. */
  difference: number;
  note: string;
}

function analyse(question: QuestionBankItem, item: ItemStatistics): ItemRow {
  const share = (half: 'all' | 'top' | 'bottom') => {
    const total = sum(item[half]);
    return total ? (item[half][question.Correct_Answer] || 0) / total : 0;
  };
  const answers = sum(item.all);
  const correct = share('all');
  const difference = share('top') - share('bottom');
  let note = '';
  if (answers < ENOUGH_ANSWERS) note = 'Too few answers to judge';
  else if (difference < 0) note = 'Weaker candidates did better. Check the answer key.';
  else if (correct > 0.9) note = 'Very easy';
  else if (correct < 0.25) note = 'Very hard, or the key is wrong';
  else if (difference < 0.15) note = 'Hardly separates strong from weak';
  return { question, answers, correct, difference, note };
}

export const ResultsAnalysis: React.FC<{ revision: number }> = ({ revision }) => {
  const [assessmentId, setAssessmentId] = useState(CONSOLIDATED_ASSESSMENTS[0].assessmentId);
  const [setCode, setSetCode] = useState('');
  const [batchId, setBatchId] = useState('');
  const [items, setItems] = useState<Record<string, ItemStatistics> | null>();
  const [onlyNotes, setOnlyNotes] = useState(false);

  useEffect(() => {
    let isOpen = true;
    void ApiService.fetchItemStatistics().then(result => { if (isOpen) setItems(result); });
    return () => { isOpen = false; };
  }, [revision]);

  const batches = ApiService.getBatches();
  const sets = ApiService.getAssessmentSets();
  const batchOf = new Map(ApiService.getBatchCandidates().map(row => [row.Candidate_ID, row.Batch_ID] as const));
  const allAttempts = ApiService.getAttempts();
  const candidates = ApiService.getCandidates();
  const inBatch = candidates.filter(c => !batchId || batchOf.get(c.Candidate_ID) === batchId);
  const attempts = inBatch
    .map(c => currentAttempt(allAttempts, c.Candidate_ID, assessmentId))
    .filter((a): a is NonNullable<typeof a> => Boolean(a) && isFinished(a) && (!setCode || a!.Set_Code === setCode));
  const percents = attempts.map(percentOf);
  const bins = RANGES.map((_, i) => percents.filter(p => Math.min(9, Math.floor(p / 10)) === i).length);
  const highestBin = Math.max(1, ...bins);

  const attemptIds = new Set(attempts.map(a => a.Attempt_ID));
  const sections = new Map<string, number[]>();
  candidates.flatMap(c => ApiService.getAssessmentResults(c.Candidate_ID)).forEach(r => {
    if (attemptIds.has(r.Attempt_ID)) sections.set(r.Section_Name, [...(sections.get(r.Section_Name) || []), r.Percentage]);
  });
  const sectionRows = [...sections].map(([name, values]) => ({ name, value: Math.round(average(values)), count: values.length })).sort((a, b) => b.value - a.value);

  const itemRows = ApiService.getQuestionBank()
    .filter(q => q.Assessment_ID === assessmentId && (!setCode || (q.Set_Code || 'SET_A') === setCode) && items?.[q.Question_ID])
    .map(q => analyse(q, items![q.Question_ID]));
  const shownItems = itemRows.filter(row => !onlyNotes || row.note);

  const exportResults = () => downloadCsv('results', [
    ['Candidate_ID', 'Name', 'Email', 'College', 'Department', 'Batch', 'Set',
      ...CONSOLIDATED_ASSESSMENTS.flatMap(a => [`${a.shortName} score`, `${a.shortName} total`, `${a.shortName} percent`]), 'Completed'],
    ...inBatch.map(c => {
      const done = CONSOLIDATED_ASSESSMENTS.map(a => currentAttempt(allAttempts, c.Candidate_ID, a.assessmentId)).map(a => (isFinished(a) ? a : undefined));
      return [c.Candidate_ID, c.Full_Name, c.Primary_Email, c.College_Name, c.Department,
        batches.find(b => b.Batch_ID === batchOf.get(c.Candidate_ID))?.Batch_Name || '', formatSetLabel(ApiService.getCandidateAssignedSet(c.Candidate_ID)),
        ...done.flatMap((a): (string | number)[] => (a ? [a.Score, a.Total_Marks, percentOf(a)] : ["", "", ""])), done.filter(Boolean).length];
    })
  ]);
  const exportItems = () => downloadCsv('question_analysis', [
    ['Question_ID', 'Set', 'Question', 'Answers', 'Correct_Percent', 'Difference_Percent', 'Note'],
    ...shownItems.map(r => [r.question.Question_ID, formatSetLabel(r.question.Set_Code), r.question.Question_Text, r.answers, Math.round(r.correct * 100), Math.round(r.difference * 100), r.note])
  ]);

  const selectStyle = 'border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white';
  const card = 'bg-white border border-slate-200 rounded-2xl p-5';
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Assessment" value={assessmentId} onChange={e => setAssessmentId(e.target.value)} className={selectStyle}>
          {CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.shortName}</option>)}
        </select>
        <select aria-label="Set" value={setCode} onChange={e => setSetCode(e.target.value)} className={selectStyle}>
          <option value="">All sets</option>
          {sets.map(s => <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>)}
        </select>
        <select aria-label="Batch" value={batchId} onChange={e => setBatchId(e.target.value)} className={selectStyle}>
          <option value="">All batches</option>
          {batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
        </select>
        <button type="button" onClick={exportResults} className="ml-auto inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold">
          <Download className="w-4 h-4" />Export all results
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Submitted', String(attempts.length)],
          ['Average', attempts.length ? `${Math.round(average(percents))}%` : '-'],
          ['Median', attempts.length ? `${Math.round(median(percents))}%` : '-'],
          ['Range', attempts.length ? `${Math.min(...percents)}% to ${Math.max(...percents)}%` : '-']
        ].map(([label, value]) => (
          <div key={label} className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-slate-600">{label}</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <figure className={card}>
          <figcaption className="font-black text-slate-900">How scores are spread</figcaption>
          <p className="text-sm text-slate-600">Candidates per score range, in percent</p>
          {attempts.length === 0 ? <p className="py-14 text-center text-sm text-slate-600">No submitted tests yet.</p> : (
            <div className="mt-4 flex gap-0.5 border-b border-slate-300 h-44">
              {bins.map((count, i) => (
                <div key={RANGES[i]} title={`${RANGES[i]}%: ${count} candidates`} className="flex-1 flex flex-col justify-end items-center hover:bg-slate-50">
                  {count > 0 && <span className="text-xs text-slate-700 tabular-nums">{count}</span>}
                  <span className="w-full max-w-[44px] rounded-t" style={{ height: `${(count / highestBin) * 85}%`, background: BAR }} />
                </div>
              ))}
            </div>
          )}
          {attempts.length > 0 && <div className="flex gap-0.5 mt-1">{RANGES.map(r => <span key={r} className="flex-1 text-center text-[10px] text-slate-600">{r}</span>)}</div>}
        </figure>

        <figure className={card}>
          <figcaption className="font-black text-slate-900">Average by section</figcaption>
          <p className="text-sm text-slate-600">Percent of the marks available</p>
          <div className="mt-4 space-y-3">
            {sectionRows.map(row => (
              <div key={row.name} title={`${row.name}: ${row.value}% on average, ${row.count} tests`}>
                <div className="flex justify-between gap-3 text-sm"><span className="text-slate-800">{row.name}</span><span className="tabular-nums font-bold text-slate-900">{row.value}%</span></div>
                <div className="mt-1 h-2 bg-slate-100 rounded-r"><div className="h-2 rounded-r" style={{ width: `${row.value}%`, background: BAR }} /></div>
              </div>
            ))}
            {sectionRows.length === 0 && <p className="py-10 text-center text-sm text-slate-600">No section results yet.</p>}
          </div>
        </figure>
      </div>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-black text-slate-900">Question analysis</h3>
            <p className="text-sm text-slate-600">
              From all batches. Difference compares the higher and lower scoring halves: a good question is answered correctly more often by the higher half.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm inline-flex items-center gap-2"><input type="checkbox" checked={onlyNotes} onChange={e => setOnlyNotes(e.target.checked)} />Only with a note</label>
            <button type="button" onClick={exportItems} disabled={shownItems.length === 0} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold disabled:text-slate-400"><Download className="w-4 h-4" />Export</button>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600 text-left">
              <tr><th className="p-3">Question</th><th className="p-3 text-right">Answers</th><th className="p-3 text-right">Correct</th><th className="p-3 text-right">Difference</th><th className="p-3">Note</th></tr>
            </thead>
            <tbody>
              {shownItems.map(row => (
                <tr key={row.question.Question_ID} className="border-t border-slate-100 align-top">
                  <td className="p-3 max-w-xl"><span className="text-xs font-bold text-slate-600">{row.question.Question_ID}</span><span className="block line-clamp-2">{row.question.Question_Text}</span></td>
                  <td className="p-3 text-right tabular-nums">{row.answers}</td>
                  <td className="p-3 text-right tabular-nums">{Math.round(row.correct * 100)}%</td>
                  <td className="p-3 text-right tabular-nums">{row.answers < ENOUGH_ANSWERS ? '-' : `${row.difference > 0 ? '+' : ''}${Math.round(row.difference * 100)}%`}</td>
                  <td className="p-3">{row.note}</td>
                </tr>
              ))}
              {shownItems.length === 0 && (
                <tr><td colSpan={5} className="p-10 text-center text-slate-600">
                  {items === undefined ? 'Loading…' : items === null ? 'The question analysis could not be loaded from the Google Sheet.' : 'No questions to show yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
