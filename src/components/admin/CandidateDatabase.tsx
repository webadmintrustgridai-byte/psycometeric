import React, { useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AutomationService } from '../../services/automationService';
import { Candidate, CONSOLIDATED_ASSESSMENTS, formatSetLabel } from '../../types';
import { formatMoment, isFinished } from '../../utils/attempts';
import { downloadCsv } from '../../utils/csv';
import { ProgressRow, progressRows, STATE_LABELS } from '../../utils/progress';
import { CandidateImport } from './CandidateImport';
import { Badge, Feedback, Notice, ui } from './ui';
import { Calendar, Check, Download, Eye, RotateCcw, Sliders, Trash2, Upload, UserPlus, X } from 'lucide-react';

type SortKey = 'NEWEST' | 'NAME' | 'COLLEGE' | 'LOGIN' | 'PROGRESS';
const SORTS: Record<SortKey, (a: ProgressRow, b: ProgressRow) => number> = {
  NEWEST: (a, b) => String(b.candidate.Registration_Date).localeCompare(String(a.candidate.Registration_Date)),
  NAME: (a, b) => a.candidate.Full_Name.localeCompare(b.candidate.Full_Name),
  COLLEGE: (a, b) => String(a.candidate.College_Name).localeCompare(String(b.candidate.College_Name)),
  LOGIN: (a, b) => String(b.login?.last || '').localeCompare(String(a.login?.last || '')),
  PROGRESS: (a, b) => b.completed - a.completed
};
const PAGE = 50;

interface Props {
  onChange: () => void;
  onRegister: () => void;
  onDeleteAll: () => void;
  onOpen: (candidate: Candidate, tab: 'PSYCHOMETRICS' | 'ADMIN_CONTROLS') => void;
  onSchedule: (candidate: Candidate) => void;
  onRetake: (candidate: Candidate) => void;
  onDecide: (candidate: Candidate, isApproved: boolean) => void;
}

/** Everyone who is registered: search, status, batch, sign-ins and progress. */
export const CandidateDatabase: React.FC<Props> = ({ onChange, onRegister, onDeleteAll, onOpen, onSchedule, onRetake, onDecide }) => {
  const [search, setSearch] = useState('');
  const [college, setCollege] = useState('');
  const [batchId, setBatchId] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<SortKey>('NEWEST');
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [isImporting, setIsImporting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const batches = ApiService.getBatches();
  const all = progressRows({
    candidates: ApiService.getCandidates(), batches, members: ApiService.getBatchCandidates(), attempts: ApiService.getAttempts(), logins: ApiService.getLogins()
  });
  const term = search.trim().toLowerCase();
  const colleges = [...new Set(all.map(r => r.candidate.College_Name).filter(Boolean))].sort();
  const matchesStatus = (row: ProgressRow) => {
    switch (status) {
      case 'SHORTLISTED': return row.isShortlisted;
      case 'ACTIVE': return row.isActive;
      case 'INACTIVE': return !row.isActive;
      case 'SIGNED_IN': return Boolean(row.login);
      case 'NOT_SIGNED_IN': return !row.login;
      case 'PENDING_APPROVAL': case 'REJECTED': return row.candidate.Registration_Status === status;
      case 'NOT_STARTED': case 'IN_PROGRESS': case 'COMPLETED': return row.overall === status;
      default: return true;
    }
  };
  const rows = all.filter(row => {
    const c = row.candidate;
    if (term && ![c.Full_Name, c.Candidate_ID, c.Primary_Email, c.Mobile_Number, c.College_Name, c.Department, c.College_ID_Number].some(v => String(v || '').toLowerCase().includes(term))) return false;
    if (college && c.College_Name !== college) return false;
    if (batchId && (batchId === 'NONE' ? row.batch : row.batch?.Batch_ID !== batchId)) return false;
    return matchesStatus(row);
  }).sort(SORTS[sort]);

  // Only people the administrator can see are changed.
  const selected = rows.filter(row => chosen.includes(row.candidate.Candidate_ID));
  const ids = selected.map(row => row.candidate.Candidate_ID);
  const areAllChosen = rows.length > 0 && selected.length === rows.length;
  const people = (n: number) => `${n} ${n === 1 ? 'candidate' : 'candidates'}`;

  const change = async (changes: Parameters<typeof AutomationService.setCandidateStatus>[1], text: string) => {
    if (changes.accountStatus === 'INACTIVE' && !confirm(`Deactivate ${people(ids.length)}? They cannot start an assessment until you activate them. Their records stay.`)) return;
    setIsBusy(true);
    try {
      await AutomationService.setCandidateStatus(ids, changes);
      setFeedback({ text: `${people(ids.length)} ${text}.` });
      setChosen([]);
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
    setIsBusy(false);
    onChange();
  };

  const assign = () => {
    const batch = batches.find(b => b.Batch_ID === target);
    if (!batch) return;
    const movers = selected.filter(row => row.batch && row.batch.Batch_ID !== target);
    const started = movers.filter(row => row.papers.some(p => p.attempt)).length;
    if (movers.length > 0 && !confirm(`${people(movers.length)} will leave the batch they are in now.${started > 0 ? ` ${started} of them have already taken a test. Those results stay.` : ''} Continue?`)) return;
    try {
      ApiService.assignCandidatesToBatch(target, ids, movers.length > 0);
      setFeedback({ text: `${people(ids.length)} assigned to ${batch.Batch_Name}.` });
      setChosen([]);
      onChange();
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
  };

  const exportCsv = () => downloadCsv('candidates', [
    ['Candidate_ID', 'Full_Name', 'Email', 'Mobile', 'Date_of_Birth', 'College', 'Department', 'Degree', 'Registration', 'Shortlisted', 'Account', 'Batch', 'Set', 'First_Sign_In', 'Last_Sign_In',
      ...CONSOLIDATED_ASSESSMENTS.flatMap(a => [`${a.shortName} status`, `${a.shortName} score`])],
    ...rows.map(({ candidate: c, ...row }) => [
      c.Candidate_ID, c.Full_Name, c.Primary_Email, c.Mobile_Number, c.Date_of_Birth, c.College_Name, c.Department, c.Degree, c.Registration_Status,
      row.isShortlisted ? 'Yes' : 'No', row.isActive ? 'Active' : 'Deactivated', row.batch?.Batch_Name, row.batch ? formatSetLabel(row.batch.Set_Code) : '',
      row.login ? formatMoment(row.login.first) : '', row.login ? formatMoment(row.login.last) : '',
      ...row.papers.flatMap(p => [STATE_LABELS[p.state], isFinished(p.attempt) ? p.attempt!.Score : ''])
    ])
  ]);

  const icon = 'p-1.5 rounded-xl text-slate-600 hover:text-blue-900 hover:bg-blue-50';
  return (
    <section className={`${ui.card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="font-black text-slate-900">Candidate database</h2>
          <p className="text-sm text-slate-600">{people(all.length)}, {all.filter(r => r.isShortlisted).length} shortlisted</p>
        </div>
        <button type="button" onClick={onDeleteAll} className={`${ui.button} text-rose-800`}><Trash2 className="w-4 h-4" />Delete all</button>
        <button type="button" onClick={exportCsv} disabled={rows.length === 0} className={ui.button}><Download className="w-4 h-4" />Export CSV</button>
        <button type="button" onClick={onRegister} className={ui.button}><UserPlus className="w-4 h-4" />Register one</button>
        <button type="button" onClick={() => setIsImporting(true)} className={ui.primary}><Upload className="w-4 h-4" />Upload list</button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
        <input aria-label="Search candidates" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, ID" className={ui.select} />
        <select aria-label="College" value={college} onChange={e => setCollege(e.target.value)} className={ui.select}>
          <option value="">All colleges</option>{colleges.map(name => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="Batch" value={batchId} onChange={e => setBatchId(e.target.value)} className={ui.select}>
          <option value="">All batches</option><option value="NONE">Without a batch</option>
          {batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={ui.select}>
          <option value="">All statuses</option>
          <option value="SHORTLISTED">Shortlisted</option>
          <option value="ACTIVE">Active</option><option value="INACTIVE">Deactivated</option>
          <option value="SIGNED_IN">Has signed in</option><option value="NOT_SIGNED_IN">Has not signed in</option>
          <option value="NOT_STARTED">Not started</option><option value="IN_PROGRESS">Partly done</option><option value="COMPLETED">All three completed</option>
          <option value="PENDING_APPROVAL">Waiting for approval</option><option value="REJECTED">Rejected</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as SortKey)} className={ui.select}>
          <option value="NEWEST">Newest first</option><option value="NAME">Name</option><option value="COLLEGE">College</option><option value="LOGIN">Last sign-in</option><option value="PROGRESS">Most completed</option>
        </select>
      </div>
      <Notice feedback={feedback} />

      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <b className="text-sm mr-2">{selected.length} chosen</b>
          <select aria-label="Assign to batch" value={target} onChange={e => setTarget(e.target.value)} className={ui.select}>
            <option value="">Choose a batch</option>
            {batches.filter(b => b.Status === 'ACTIVE').map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name}</option>)}
          </select>
          <button type="button" onClick={assign} disabled={!target || isBusy} className={ui.button}>Assign</button>
          <button type="button" disabled={isBusy} onClick={() => void change({ applicationStatus: 'SHORTLISTED' }, 'shortlisted')} className={ui.button}>Shortlist</button>
          <button type="button" disabled={isBusy} onClick={() => void change({ applicationStatus: 'REGISTERED' }, 'taken off the shortlist')} className={ui.button}>Remove from shortlist</button>
          <button type="button" disabled={isBusy} onClick={() => void change({ accountStatus: 'ACTIVE' }, 'activated')} className={ui.button}>Activate</button>
          <button type="button" disabled={isBusy} onClick={() => void change({ accountStatus: 'INACTIVE' }, 'deactivated')} className={ui.button}>Deactivate</button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={ui.head}>
            <tr>
              <th className="p-3 w-10"><input type="checkbox" aria-label="Choose everyone in this list" checked={areAllChosen} disabled={rows.length === 0} onChange={() => setChosen(areAllChosen ? [] : rows.map(r => r.candidate.Candidate_ID))} /></th>
              <th className="p-3">Candidate</th><th className="p-3">College</th><th className="p-3">Status</th><th className="p-3">Batch</th><th className="p-3">Last sign-in</th><th className="p-3">Assessments</th><th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map(row => {
              const c = row.candidate;
              const id = c.Candidate_ID;
              return (
                <tr key={id} className="border-t border-slate-100 align-top">
                  <td className="p-3"><input type="checkbox" aria-label={`Choose ${c.Full_Name}`} checked={chosen.includes(id)} onChange={() => setChosen(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))} /></td>
                  <td className="p-3"><b className="text-slate-900">{c.Full_Name}</b><span className="block text-xs text-slate-600">{id}<br />{c.Primary_Email}</span></td>
                  <td className="p-3 text-xs">{c.College_Name || '-'}<br />{c.Department}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {!row.isActive && <Badge tone="bad">Deactivated</Badge>}
                      {row.isShortlisted && <Badge tone="good">Shortlisted</Badge>}
                      {c.Registration_Status === 'REJECTED' && <Badge tone="bad">Rejected</Badge>}
                      {row.isActive && !row.isShortlisted && c.Registration_Status !== 'REJECTED' && c.Registration_Status !== 'PENDING_APPROVAL' && <Badge>Registered</Badge>}
                      {c.Registration_Status === 'PENDING_APPROVAL' && (
                        <>
                          <Badge tone="wait">Waiting</Badge>
                          <button type="button" title="Approve registration" aria-label={`Approve ${c.Full_Name}`} onClick={() => onDecide(c, true)} className="p-1 text-emerald-800"><Check className="w-4 h-4" /></button>
                          <button type="button" title="Reject registration" aria-label={`Reject ${c.Full_Name}`} onClick={() => onDecide(c, false)} className="p-1 text-rose-800"><X className="w-4 h-4" /></button>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-xs">{row.batch ? <>{row.batch.Batch_Name}<br />{formatSetLabel(row.batch.Set_Code)}</> : '-'}</td>
                  <td className="p-3 text-xs whitespace-nowrap">{row.login ? formatMoment(row.login.last) : 'Never'}</td>
                  <td className="p-3 text-xs whitespace-nowrap">
                    {row.papers.map((p, i) => <span key={p.id} className="block">A{i + 1}: {isFinished(p.attempt) ? `${p.attempt!.Score}/${p.attempt!.Total_Marks}` : STATE_LABELS[p.state]}</span>)}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <button type="button" title="View profile" aria-label={`View ${c.Full_Name}`} onClick={() => onOpen(c, 'PSYCHOMETRICS')} className={icon}><Eye className="w-4 h-4" /></button>
                    <button type="button" title="Edit details and duration" aria-label={`Edit ${c.Full_Name}`} onClick={() => onOpen(c, 'ADMIN_CONTROLS')} className={icon}><Sliders className="w-4 h-4" /></button>
                    <button type="button" title="Schedule assessment" aria-label={`Schedule ${c.Full_Name}`} onClick={() => onSchedule(c)} className={icon}><Calendar className="w-4 h-4" /></button>
                    <button type="button" title="Allow a retake" aria-label={`Allow a retake for ${c.Full_Name}`} onClick={() => onRetake(c)} className={icon}><RotateCcw className="w-4 h-4" /></button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="p-10 text-center text-slate-600">{all.length === 0 ? 'No candidates yet. Upload a list or register one.' : 'No candidates match.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className={ui.button}>Show more ({rows.length - limit} left)</button>}
      {isImporting && <CandidateImport onClose={() => setIsImporting(false)} onChange={onChange} />}
    </section>
  );
};
