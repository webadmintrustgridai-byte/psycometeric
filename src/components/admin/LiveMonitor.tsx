import React, { useEffect, useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AssessmentAttempt, formatSetLabel } from '../../types';
import { assessmentName, formatDuration, formatMoment, isFinished, secondsLeft } from '../../utils/attempts';
import { AlertTriangle, Clock3, Plus } from 'lucide-react';

const ADMIN_ID = 'ADM_001';

/** Tests that are running now. The portal refreshes the data, this view counts the seconds. */
export const LiveMonitor: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [, tick] = useState(0);
  const [batchId, setBatchId] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const batches = ApiService.getBatches();
  const members = ApiService.getBatchCandidates();
  const candidates = new Map(ApiService.getCandidates().map(c => [c.Candidate_ID, c] as const));
  const batchOf = new Map(members.map(row => [row.Candidate_ID, row.Batch_ID] as const));
  const inBatch = (candidateId: string) => !batchId || batchOf.get(candidateId) === batchId;
  const attempts = ApiService.getAttempts().filter(a => inBatch(a.Candidate_ID));
  const running = attempts
    .filter(a => a.Attempt_Status === 'IN_PROGRESS')
    .sort((a, b) => secondsLeft(a) - secondsLeft(b));
  const overdue = running.filter(a => secondsLeft(a) < -120);
  const present = members.filter(row => inBatch(row.Candidate_ID) && row.Attendance_Status === 'PRESENT').length;
  const expected = members.filter(row => inBatch(row.Candidate_ID)).length;

  const addTime = (attempt: AssessmentAttempt, minutes: number) => {
    const name = candidates.get(attempt.Candidate_ID)?.Full_Name || attempt.Candidate_ID;
    ApiService.adminOverrideAssessment(attempt.Candidate_ID, attempt.Assessment_ID, ADMIN_ID, {
      durationMinutes: Math.round(attempt.Duration_Seconds / 60) + minutes,
      reason: `${minutes} minutes added during the test`
    });
    setMessage(`${name} has ${minutes} more minutes. Their screen shows it within about two minutes.`);
    onChange();
  };

  const figures = [
    ['Taking a test now', running.length - overdue.length],
    ['Time ended, not submitted', overdue.length],
    ['Submitted', attempts.filter(isFinished).length],
    ['Present', `${present} of ${expected}`]
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-black text-slate-900">Tests in progress</h2>
        <select aria-label="Batch" value={batchId} onChange={e => setBatchId(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white">
          <option value="">All batches</option>
          {batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {figures.map(([label, value]) => (
          <div key={String(label)} className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-slate-600">{label}</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{value}</p>
          </div>
        ))}
      </div>

      {message && <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">{message}</p>}
      {overdue.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          For tests whose time has ended, ask the candidate to open the assessment page again on the same computer. It submits by itself. If that is not possible, reset the attempt under Assessment Evaluation.
        </p>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600 text-left">
            <tr>
              <th className="p-3">Candidate</th><th className="p-3">Assessment</th><th className="p-3">Started</th>
              <th className="p-3">Answered</th><th className="p-3">Time left</th><th className="p-3">Add time</th>
            </tr>
          </thead>
          <tbody>
            {running.map(attempt => {
              const left = secondsLeft(attempt);
              const answered = Math.min(100, (attempt.Answered_Questions / (attempt.Total_Questions || 30)) * 100);
              return (
                <tr key={attempt.Attempt_ID} className="border-t border-slate-100">
                  <td className="p-3">
                    <span className="font-bold text-slate-900">{candidates.get(attempt.Candidate_ID)?.Full_Name || attempt.Candidate_ID}</span>
                    <span className="block text-xs text-slate-600">{attempt.Candidate_ID}</span>
                  </td>
                  <td className="p-3">{assessmentName(attempt.Assessment_ID)}<span className="block text-xs text-slate-600">{formatSetLabel(attempt.Set_Code)}</span></td>
                  <td className="p-3 whitespace-nowrap">{formatMoment(attempt.Start_Timestamp)}</td>
                  <td className="p-3 min-w-[130px]">
                    <span className="tabular-nums">{attempt.Answered_Questions} of {attempt.Total_Questions}</span>
                    <span className="mt-1 block h-1.5 rounded-full bg-slate-200"><span className="block h-1.5 rounded-full bg-blue-700" style={{ width: `${answered}%` }} /></span>
                  </td>
                  <td className="p-3 whitespace-nowrap tabular-nums">
                    {left >= 0
                      ? <span className={left < 300 ? 'font-bold text-amber-800' : 'text-slate-900'}>{formatDuration(left)}</span>
                      : <span className="font-bold text-rose-800">Ended {formatDuration(-left)} ago</span>}
                  </td>
                  <td className="p-3">
                    <div className="flex gap-1.5">
                      {[5, 10].map(minutes => (
                        <button key={minutes} type="button" onClick={() => addTime(attempt, minutes)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50">
                          <Plus className="w-3 h-3" />{minutes} min
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
            {running.length === 0 && (
              <tr><td colSpan={6} className="p-10 text-center text-slate-600"><Clock3 className="w-5 h-5 mx-auto mb-2" />Nobody is taking a test right now.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
