import React, { useState } from 'react';
import { ApiService } from '../../services/apiService';
import { CONSOLIDATED_ASSESSMENTS, formatSetLabel } from '../../types';
import { isFinished } from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { filterRows, PaperState, ProgressFilter, progressRows, StateCounts, STATE_LABELS, summarise } from '../../utils/progress';
import { ui } from './ui';
import { AlertTriangle, CheckCircle2, Circle, Clock, Download } from 'lucide-react';

const STATES: { id: PaperState; color: string; icon: React.ReactNode }[] = [
  { id: 'COMPLETED', color: '#1d4ed8', icon: <CheckCircle2 className="w-4 h-4" style={{ color: '#1d4ed8' }} /> },
  { id: 'IN_PROGRESS', color: '#d97706', icon: <Clock className="w-4 h-4" style={{ color: '#b45309' }} /> },
  { id: 'EXPIRED', color: '#be123c', icon: <AlertTriangle className="w-4 h-4" style={{ color: '#be123c' }} /> },
  { id: 'NOT_STARTED', color: '#cbd5e1', icon: <Circle className="w-4 h-4 text-slate-500" /> }
];

const StateBar: React.FC<{ title: string; note?: string; counts: StateCounts; total: number; percent: number }> = ({ title, note, counts, total, percent }) => (
  <div>
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-slate-800 truncate">{title} {note && <span className="text-xs text-slate-600">{note}</span>}</span>
      <span className="font-bold text-slate-900 tabular-nums">{percent}%</span>
    </div>
    <div className="mt-1 flex gap-0.5 h-2.5">
      {total === 0 && <span className="flex-1 rounded bg-slate-100" />}
      {STATES.filter(s => counts[s.id] > 0).map(s => (
        <span key={s.id} tabIndex={0} aria-label={`${title}, ${STATE_LABELS[s.id]}: ${counts[s.id]} of ${total}`} className="group relative first:rounded-l last:rounded-r" style={{ flex: counts[s.id], background: s.color }}>
          <span className="pointer-events-none hidden group-hover:block group-focus:block absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-10 whitespace-nowrap rounded-lg bg-slate-900 text-white text-xs px-2 py-1">{STATE_LABELS[s.id]}: {counts[s.id]} of {total}</span>
        </span>
      ))}
    </div>
  </div>
);

/** Progress of all candidates, worked out from the stored records each time. */
export const ProgressDashboard: React.FC = () => {
  const [filter, setFilter] = useState<ProgressFilter>({});
  const [isTable, setIsTable] = useState(false);
  const [limit, setLimit] = useState(50);
  const set = (changes: Partial<ProgressFilter>) => setFilter(current => ({ ...current, ...changes }));
  const batches = ApiService.getBatches();
  const all = progressRows({
    candidates: ApiService.getCandidates(), batches, members: ApiService.getBatchCandidates(), attempts: ApiService.getAttempts(), logins: ApiService.getLogins()
  });
  const rows = filterRows(all, filter);
  const s = summarise(rows, filter.assessmentId);
  const isFiltered = Object.values(filter).some(Boolean);

  const tiles: [string, number, string?][] = [
    ['Candidates', s.total], ['Shortlisted', s.shortlisted], ['Registered', s.registered, 'approved registrations'], ['In a batch', s.withBatch],
    ['Signed in', s.loggedIn], ['Not signed in', s.notLoggedIn], ['Not started', s.notStarted], ['Partly done', s.inProgress],
    ['One completed', s.one], ['Two completed', s.two], ['All three completed', s.all],
    ['Pending assessments', s.pending, 'not started or in progress'], ['Expired assessments', s.expired, 'time over, not submitted']
  ];
  const exportCsv = () => downloadCsv('progress', [
    ['Candidate_ID', 'Name', 'Email', 'Shortlisted', 'Batch', 'Set', 'Attendance', 'Signed_In', ...CONSOLIDATED_ASSESSMENTS.map(a => a.shortName), 'Completed'],
    ...rows.map(r => [r.candidate.Candidate_ID, r.candidate.Full_Name, r.candidate.Primary_Email, r.isShortlisted ? 'Yes' : 'No', r.batch?.Batch_Name, r.batch ? formatSetLabel(r.batch.Set_Code) : '',
      r.member?.Attendance_Status, r.login ? 'Yes' : 'No', ...r.papers.map(p => STATE_LABELS[p.state]), r.completed])
  ]);
  const chartTable = (list: { id: string; name: string; counts: StateCounts; percent: number }[]) => (
    <table className="w-full text-sm mt-3">
      <thead className={ui.head}><tr><th className="p-2">Name</th>{STATES.map(st => <th key={st.id} className="p-2 text-right">{STATE_LABELS[st.id]}</th>)}<th className="p-2 text-right">Done</th></tr></thead>
      <tbody>{list.map(row => <tr key={row.id} className="border-t border-slate-100"><td className="p-2">{row.name}</td>{STATES.map(st => <td key={st.id} className="p-2 text-right tabular-nums">{row.counts[st.id]}</td>)}<td className="p-2 text-right tabular-nums font-bold">{row.percent}%</td></tr>)}</tbody>
    </table>
  );

  return (
    <div className="space-y-5">
      <div className={`${ui.card} grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2`}>
        <input aria-label="Search candidate" value={filter.search || ''} onChange={e => set({ search: e.target.value })} placeholder="Search candidate" className={ui.select} />
        <select aria-label="Batch" value={filter.batchId || ''} onChange={e => set({ batchId: e.target.value })} className={ui.select}>
          <option value="">All batches</option>{batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
        </select>
        <select aria-label="Set" value={filter.setCode || ''} onChange={e => set({ setCode: e.target.value })} className={ui.select}>
          <option value="">All sets</option>{ApiService.getAssessmentSets().map(x => <option key={x.Set_ID} value={x.Set_Code}>{x.Set_Name}</option>)}
        </select>
        <select aria-label="Assessment" value={filter.assessmentId || ''} onChange={e => set({ assessmentId: e.target.value })} className={ui.select}>
          <option value="">All assessments</option>{CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.shortName}</option>)}
        </select>
        <input type="date" aria-label="Assessment date" title="Batches that are open on this day" value={filter.date || ''} onChange={e => set({ date: e.target.value })} className={ui.select} />
        <select aria-label="Completion" value={filter.completion || ''} onChange={e => set({ completion: e.target.value as ProgressFilter['completion'] })} className={ui.select}>
          <option value="">Any progress</option><option value="0">None completed</option><option value="1">1 completed</option>
          {!filter.assessmentId && <><option value="2">2 completed</option><option value="3">All 3 completed</option></>}
          <option value="IN_PROGRESS">Has one in progress</option><option value="EXPIRED">Has one expired</option>
        </select>
        {isFiltered && <button type="button" onClick={() => setFilter({})} className="text-sm font-bold text-blue-800 text-left">Clear filters</button>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-slate-600">{label}</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{value}</p>
            {note && <p className="text-xs text-slate-600">{note}</p>}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
        {STATES.map(st => <span key={st.id} className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: st.color }} />{STATE_LABELS[st.id]}</span>)}
        <button type="button" onClick={() => setIsTable(!isTable)} className="ml-auto font-bold text-blue-800">{isTable ? 'Show charts' : 'Show as table'}</button>
      </div>
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <figure className={ui.card}>
          <figcaption className="font-black text-slate-900">Completion by assessment</figcaption>
          <p className="text-sm text-slate-600">Share of candidates in a batch who submitted</p>
          {isTable ? chartTable(s.byAssessment) : <div className="mt-4 space-y-4">{s.byAssessment.map(a => <StateBar key={a.id} title={a.name} {...a} />)}</div>}
        </figure>
        <figure className={ui.card}>
          <figcaption className="font-black text-slate-900">Completion by batch</figcaption>
          <p className="text-sm text-slate-600">Share of the batch's assessments that were submitted</p>
          {s.byBatch.length === 0 && <p className="py-8 text-center text-sm text-slate-600">No candidates in a batch.</p>}
          {isTable
            ? chartTable(s.byBatch.map(b => ({ id: b.batch.Batch_ID, name: b.batch.Batch_Name, counts: b.counts, percent: b.percent })))
            : <div className="space-y-4 max-h-96 overflow-y-auto pt-7 pr-3">{s.byBatch.map(b => <StateBar key={b.batch.Batch_ID} title={b.batch.Batch_Name} note={`${b.candidates} ${b.candidates === 1 ? 'candidate' : 'candidates'}, ${formatSetLabel(b.batch.Set_Code)}`} {...b} />)}</div>}
        </figure>
      </div>

      <section className={ui.card}>
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-black text-slate-900">Candidates <span className="font-normal text-slate-600">({rows.length})</span></h2>
          <button type="button" onClick={exportCsv} disabled={rows.length === 0} className={ui.button}><Download className="w-4 h-4" />Export CSV</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={ui.head}><tr><th className="p-3">Candidate</th><th className="p-3">Batch</th><th className="p-3">Signed in</th>{CONSOLIDATED_ASSESSMENTS.map(a => <th key={a.assessmentId} className="p-3">{a.shortName}</th>)}<th className="p-3">Completed</th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map(r => (
                <tr key={r.candidate.Candidate_ID} className="border-t border-slate-100">
                  <td className="p-3"><b>{r.candidate.Full_Name}</b><span className="block text-xs text-slate-600">{r.candidate.Candidate_ID}</span></td>
                  <td className="p-3">{r.batch?.Batch_Name || '-'}<span className="block text-xs text-slate-600">{r.batch && formatSetLabel(r.batch.Set_Code)}</span></td>
                  <td className="p-3">{r.login ? 'Yes' : 'No'}</td>
                  {r.papers.map(p => (
                    <td key={p.id} className="p-3"><span className="inline-flex items-center gap-1.5 whitespace-nowrap">{STATES.find(st => st.id === p.state)!.icon}{STATE_LABELS[p.state]}{isFinished(p.attempt) && <b className="tabular-nums">{p.attempt!.Score}/{p.attempt!.Total_Marks}</b>}</span></td>
                  ))}
                  <td className="p-3 font-bold tabular-nums">{r.completed}/3</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-slate-600">{all.length === 0 ? 'No candidates yet.' : 'No candidates match.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > limit && <button type="button" onClick={() => setLimit(limit + 50)} className={`${ui.button} mt-3`}>Show more ({rows.length - limit} left)</button>}
      </section>
    </div>
  );
};
