import React, { useEffect, useState } from 'react';
import { AgentTasks } from '../../services/agentTasks';
import { ApiService } from '../../services/apiService';
import { AutomationService } from '../../services/automationService';
import { AssessmentAttempt, CONSOLIDATED_ASSESSMENTS, formatSetLabel } from '../../types';
import {
  assessmentName, assessmentOrder, formatDuration, formatMoment, isFinished, LATE_AFTER_SECONDS, percentOf, STATUS_LABELS
} from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { evaluate } from '../../utils/evaluation';
import { Download, FileText, RotateCcw } from 'lucide-react';

const passText = (reached: boolean | null) => (reached === null ? '' : reached ? 'Reached' : 'Below');

const ResultDetails: React.FC<{ result: ReturnType<typeof evaluate>; attempt: AssessmentAttempt }> = ({ result, attempt }) => (
  <span className="block text-xs text-slate-600">
    {result
      ? <>{result.correct === null ? `${result.answered} answered` : `${result.correct} correct, ${result.incorrect} incorrect`}, {result.unanswered} unanswered
          {result.secondsTaken !== null && <><br />Time {formatDuration(result.secondsTaken)}</>}
          {result.reachedPassMark !== null && <><br />{result.reachedPassMark ? 'Pass mark reached' : 'Below the pass mark'}</>}</>
      : `${attempt.Answered_Questions} of ${attempt.Total_Questions} answered`}
  </span>
);

/** Every attempt, with the option to allow a new one. */
export const EvaluationView: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [message, setMessage] = useState('');
  const [resetting, setResetting] = useState<AssessmentAttempt | null>(null);
  const [reason, setReason] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => { void AutomationService.load(); }, []);

  const allResults = ApiService.getAllResults();
  const result = (a: AssessmentAttempt) => evaluate(a, allResults, ApiService.getSetConfig(a.Set_Code || 'SET_A')[a.Assessment_ID]);
  const batchReport = async () => {
    setIsBusy(true);
    setMessage(await AgentTasks.createBatchReport(batchId).then(() => 'The batch report was downloaded.', (error: Error) => error.message));
    setIsBusy(false);
  };

  const candidates = new Map(ApiService.getCandidates().map(c => [c.Candidate_ID, c] as const));
  const batches = ApiService.getBatches();
  const batchOf = new Map(ApiService.getBatchCandidates().map(row => [row.Candidate_ID, row.Batch_ID] as const));
  const nameOf = (id: string) => candidates.get(id)?.Full_Name || id;
  const term = search.trim().toLowerCase();
  const needsReview = (a: AssessmentAttempt) => (a.Late_Seconds || 0) > LATE_AFTER_SECONDS || (a.Tab_Switch_Warnings || 0) >= 3;

  const rows = ApiService.getAttempts()
    .filter(a => {
      if (term && !nameOf(a.Candidate_ID).toLowerCase().includes(term) && !a.Candidate_ID.toLowerCase().includes(term)) return false;
      if (assessmentId && a.Assessment_ID !== assessmentId) return false;
      if (batchId && batchOf.get(a.Candidate_ID) !== batchId) return false;
      if (status === 'FINISHED') return isFinished(a);
      if (status === 'REVIEW') return needsReview(a);
      return !status || a.Attempt_Status === status;
    })
    .sort((a, b) => nameOf(a.Candidate_ID).localeCompare(nameOf(b.Candidate_ID)) || assessmentOrder(a.Assessment_ID) - assessmentOrder(b.Assessment_ID));

  const confirmReset = (event: React.FormEvent) => {
    event.preventDefault();
    if (!resetting) return;
    ApiService.adminOverrideAssessment(resetting.Candidate_ID, resetting.Assessment_ID, 'ADM_001', {
      resetAttempt: true,
      unlockRetake: true,
      reason: reason.trim()
    });
    setMessage(`${nameOf(resetting.Candidate_ID)} can take ${assessmentName(resetting.Assessment_ID)} again, within the time window of their batch.`);
    setResetting(null);
    onChange();
  };

  const exportCsv = () => downloadCsv('attempts', [
    ['Candidate_ID', 'Name', 'Email', 'Batch', 'Set', 'Assessment', 'Status', 'Started', 'Submitted', 'Answered', 'Questions', 'Score', 'Total', 'Percent', 'Correct', 'Incorrect', 'Unanswered', 'Minutes_Taken', 'Pass_Mark', 'Left_Test_Tab', 'Late_Seconds'],
    ...rows.map(a => [
      a.Candidate_ID, nameOf(a.Candidate_ID), candidates.get(a.Candidate_ID)?.Primary_Email || '',
      batches.find(b => b.Batch_ID === batchOf.get(a.Candidate_ID))?.Batch_Name || '', formatSetLabel(a.Set_Code),
      assessmentName(a.Assessment_ID), STATUS_LABELS[a.Attempt_Status] || a.Attempt_Status, formatMoment(a.Start_Timestamp), formatMoment(a.End_Timestamp),
      a.Answered_Questions, a.Total_Questions, isFinished(a) ? a.Score : '', a.Total_Marks, isFinished(a) ? percentOf(a) : '',
      ...((r): (string | number | null)[] => (r ? [r.correct, r.incorrect, r.unanswered, r.secondsTaken === null ? '' : Math.round(r.secondsTaken / 6) / 10, passText(r.reachedPassMark)] : ['', '', '', '', '']))(result(a)),
      a.Tab_Switch_Warnings || 0, a.Late_Seconds || 0
    ])
  ]);

  const selectStyle = 'border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white';
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-black text-slate-900">Assessment evaluation</h2>
        <button type="button" onClick={() => void batchReport()} disabled={!batchId || isBusy} title={batchId ? undefined : 'Choose a batch first'} className="ml-auto inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold disabled:text-slate-400">
          <FileText className="w-4 h-4" />Batch report (PDF)
        </button>
        <button type="button" onClick={exportCsv} disabled={rows.length === 0} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold disabled:text-slate-400">
          <Download className="w-4 h-4" />Export CSV
        </button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <input aria-label="Search candidate" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or ID" className={selectStyle} />
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={selectStyle}>
          <option value="">All statuses</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="FINISHED">Submitted</option>
          <option value="REVIEW">Needs a look</option>
          <option value="SCHEDULED">Reset</option>
        </select>
        <select aria-label="Assessment" value={assessmentId} onChange={e => setAssessmentId(e.target.value)} className={selectStyle}>
          <option value="">All assessments</option>
          {CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.shortName}</option>)}
        </select>
        <select aria-label="Batch" value={batchId} onChange={e => setBatchId(e.target.value)} className={selectStyle}>
          <option value="">All batches</option>
          {batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
        </select>
      </div>
      {status === 'REVIEW' && (
        <p className="text-sm text-slate-600">Submitted more than a minute late, or left the test tab three times or more. Neither proves misconduct.</p>
      )}
      {message && <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">{message}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600 text-left">
            <tr>
              <th className="p-3">Candidate</th><th className="p-3">Assessment</th><th className="p-3">Started / submitted</th>
              <th className="p-3">Status</th><th className="p-3">Score</th><th className="p-3">Notes</th><th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(a => (
              <tr key={a.Attempt_ID} className="border-t border-slate-100 align-top">
                <td className="p-3 font-bold text-slate-900">{nameOf(a.Candidate_ID)}<span className="block text-xs font-normal text-slate-600">{a.Candidate_ID}</span></td>
                <td className="p-3">{assessmentName(a.Assessment_ID)}<span className="block text-xs text-slate-600">{formatSetLabel(a.Set_Code)}</span></td>
                <td className="p-3 text-xs whitespace-nowrap">{formatMoment(a.Start_Timestamp)}<br />{formatMoment(a.End_Timestamp)}</td>
                <td className="p-3">{STATUS_LABELS[a.Attempt_Status] || a.Attempt_Status}</td>
                <td className="p-3 whitespace-nowrap">
                  {isFinished(a) ? <><b>{a.Score}/{a.Total_Marks}</b> ({percentOf(a)}%)</> : '-'}
                  <ResultDetails result={result(a)} attempt={a} />
                </td>
                <td className="p-3 text-xs">
                  {(a.Tab_Switch_Warnings || 0) > 0 && <span className="block">Left the test tab {a.Tab_Switch_Warnings} times</span>}
                  {(a.Late_Seconds || 0) > LATE_AFTER_SECONDS && <span className="block text-rose-800 font-bold">{formatDuration(a.Late_Seconds!)} late</span>}
                </td>
                <td className="p-3">
                  {a.Attempt_Status !== 'SCHEDULED' && (
                    <button type="button" onClick={() => { setResetting(a); setReason(''); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold">
                      <RotateCcw className="w-3 h-3" />Reset
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-slate-600">No attempts match.</td></tr>}
          </tbody>
        </table>
      </div>

      {resetting && (
        <div role="dialog" aria-modal="true" aria-labelledby="reset-title" className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={confirmReset} className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 id="reset-title" className="font-black text-slate-900">Reset this attempt?</h3>
            <p className="text-sm text-slate-700">
              {nameOf(resetting.Candidate_ID)}, {assessmentName(resetting.Assessment_ID)}.
              {isFinished(resetting) ? ` The score of ${resetting.Score}/${resetting.Total_Marks} will be removed.` : ' The answers given so far will not count.'} The candidate can then start again.
            </p>
            <label className="block text-sm font-bold text-slate-800">Reason, kept in the records
              <textarea autoFocus required minLength={5} rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: power failure in Lab 2" className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 font-normal" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetting(null)} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-100">Cancel</button>
              <button className="px-4 py-2 rounded-xl text-sm font-bold bg-rose-700 text-white hover:bg-rose-800">Reset attempt</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
