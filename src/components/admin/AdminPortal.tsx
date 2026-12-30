import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiService, SYNC_REFUSED_EVENT, SyncProblem } from '../../services/apiService';
import { Candidate, CONSOLIDATED_ASSESSMENTS, formatSetLabel } from '../../types';
import { currentAttempt, isFinished } from '../../utils/attempts';
import { RecruiterDashboard } from '../recruiter/RecruiterDashboard';
import { CandidateDetailModal } from '../recruiter/CandidateDetailModal';
import { QuestionBankManager } from './QuestionBankManager';
import { BatchManagement } from './BatchManagement';
import { AssessmentSets } from './AssessmentSets';
import { LiveMonitor } from './LiveMonitor';
import { EvaluationView } from './EvaluationView';
import { ResultsAnalysis } from './ResultsAnalysis';
import {
  Activity, BarChart3, BookOpen, Boxes, ClipboardCheck, Layers3, LayoutDashboard, RefreshCw, Search, Stethoscope, Users, X
} from 'lucide-react';

type AdminTab = 'DASHBOARD' | 'LIVE' | 'CANDIDATES' | 'BATCHES' | 'SETS' | 'QUESTIONS' | 'EVALUATION' | 'RESULTS';

const TABS: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
  { id: 'DASHBOARD', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'LIVE', label: 'Live Tests', icon: <Activity className="w-4 h-4" /> },
  { id: 'CANDIDATES', label: 'Candidates', icon: <Users className="w-4 h-4" /> },
  { id: 'BATCHES', label: 'Batch Management', icon: <Boxes className="w-4 h-4" /> },
  { id: 'SETS', label: 'Assessment Sets', icon: <Layers3 className="w-4 h-4" /> },
  { id: 'QUESTIONS', label: 'Question Bank', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'EVALUATION', label: 'Assessment Evaluation', icon: <ClipboardCheck className="w-4 h-4" /> },
  { id: 'RESULTS', label: 'Results & Analysis', icon: <BarChart3 className="w-4 h-4" /> }
];

export const AdminPortal: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AdminTab>('DASHBOARD');
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [revision, setRevision] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [isOutdated, setIsOutdated] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [dataCheck, setDataCheck] = useState<string[] | null>(null);
  const isOpen = useRef(true);

  /** Shows what this browser now holds. */
  const refresh = useCallback(() => setRevision(v => v + 1), []);

  const sync = useCallback(async () => {
    setIsSyncing(true);
    const result = await ApiService.pullAllFromGas().catch(() => ({ success: false, count: 0, message: '', isOutdated: false }));
    if (!isOpen.current) return;
    setIsSyncing(false);
    if (result.success) setSyncedAt(new Date());
    setIsOutdated(Boolean(result.isOutdated));
    setSyncMessage(result.success ? '' : result.message || 'The Google Sheet could not be reached.');
    refresh();
  }, [refresh]);

  useEffect(() => {
    isOpen.current = true;
    void sync();
    const refused = (event: Event) => {
      const { message } = (event as CustomEvent<SyncProblem>).detail;
      setProblems(list => (list.includes(message) ? list : [...list, message]));
      // The change is not in the sheet, so the screen goes back to what is.
      void sync();
    };
    window.addEventListener(SYNC_REFUSED_EVENT, refused);
    return () => {
      isOpen.current = false;
      window.removeEventListener(SYNC_REFUSED_EVENT, refused);
    };
  }, [sync]);

  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void sync(); }, activeTab === 'LIVE' ? 30_000 : 90_000);
    return () => clearInterval(timer);
  }, [activeTab, sync]);

  const candidates = ApiService.getCandidates();
  const batches = ApiService.getBatches();
  const batchCandidates = ApiService.getBatchCandidates();
  const attempts = ApiService.getAttempts();

  const stats = useMemo(() => {
    const completedCounts = candidates.map(candidate => CONSOLIDATED_ASSESSMENTS.filter(a =>
      isFinished(currentAttempt(attempts, candidate.Candidate_ID, a.assessmentId))).length);
    const completed = (assessmentId: string) =>
      candidates.filter(c => isFinished(currentAttempt(attempts, c.Candidate_ID, assessmentId))).length;
    const countOf = (n: number) => completedCounts.filter(count => count === n).length;
    return {
      totalRegistered: candidates.length,
      assigned: new Set(batchCandidates.map(r => r.Candidate_ID)).size,
      batches: batches.length,
      attended: batchCandidates.filter(r => r.Attendance_Status === 'PRESENT').length,
      absent: batchCandidates.filter(r => r.Attendance_Status === 'ABSENT').length,
      assessment1: completed('ASM_COMPREHENSION'),
      assessment2: completed('ASM_APTITUDE'),
      assessment3: completed('ASM_EI_SITUATIONAL'),
      allThree: countOf(3),
      two: countOf(2),
      one: countOf(1),
      notStarted: countOf(0)
    };
    // The lists are read from storage, so only a new revision can change them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  const checkData = async () => {
    setDataCheck(['Checking…']);
    const result = await ApiService.checkData();
    setDataCheck('issues' in result ? (result.issues.length > 0 ? result.issues : ['No problems found.']) : [result.message]);
  };

  return (
    <div className="space-y-5">
      <nav aria-label="Administration" className="bg-white border border-slate-200 rounded-2xl p-2 flex items-center gap-1 overflow-x-auto md:flex-wrap">
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            aria-current={activeTab === tab.id ? 'page' : undefined}
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap ${
              activeTab === tab.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.icon}{tab.label}
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600">
        <span role="status">
          {isSyncing ? 'Updating from the Google Sheet…' : syncedAt ? `Updated ${syncedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Not updated yet'}
          {!isSyncing && syncMessage && `. ${syncMessage}`}
        </span>
        <button type="button" onClick={() => void sync()} disabled={isSyncing} className="inline-flex items-center gap-1.5 font-bold text-blue-800 disabled:text-slate-400">
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />Update now
        </button>
        <button type="button" onClick={checkData} className="inline-flex items-center gap-1.5 font-bold text-blue-800">
          <Stethoscope className="w-4 h-4" />Check data
        </button>
      </div>

      {isOutdated && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The Google Apps Script is an older version. Batches, sets and question changes stay in this browser, and candidates on other computers cannot see them, until the new AllInOneCode.gs is deployed.
        </p>
      )}
      {problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 flex gap-3">
          <div className="flex-1"><p className="font-bold">The Google Sheet did not accept a change</p>{problems.map(text => <p key={text}>{text}</p>)}</div>
          <button type="button" aria-label="Close" onClick={() => setProblems([])}><X className="w-4 h-4" /></button>
        </div>
      )}
      {dataCheck && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm flex gap-3">
          <div className="flex-1"><p className="font-bold text-slate-900">Data check</p><ul className="max-h-60 overflow-y-auto">{dataCheck.map((text, i) => <li key={i}>{text}</li>)}</ul></div>
          <button type="button" aria-label="Close" onClick={() => setDataCheck(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {activeTab === 'DASHBOARD' && (
        <DashboardView candidates={candidates} batches={batches} batchCandidates={batchCandidates} attempts={attempts} stats={stats} />
      )}
      {activeTab === 'LIVE' && <LiveMonitor onChange={refresh} />}
      {activeTab === 'CANDIDATES' && (
        <RecruiterDashboard revision={revision} isSyncing={isSyncing} onSync={sync} onChange={refresh} onOpenCandidateDrawer={setSelectedCandidate} />
      )}
      {activeTab === 'BATCHES' && <BatchManagement onChange={refresh} />}
      {activeTab === 'SETS' && <AssessmentSets onChange={refresh} />}
      {activeTab === 'QUESTIONS' && <QuestionBankManager revision={revision} onChange={refresh} />}
      {activeTab === 'EVALUATION' && <EvaluationView onChange={refresh} />}
      {activeTab === 'RESULTS' && <ResultsAnalysis revision={revision} />}

      {selectedCandidate && (
        <CandidateDetailModal
          candidate={selectedCandidate}
          isOpen
          onClose={() => setSelectedCandidate(null)}
          onCandidateUpdated={refresh}
        />
      )}
    </div>
  );
};

interface DashboardProps {
  candidates: Candidate[];
  batches: any[];
  batchCandidates: any[];
  attempts: any[];
  stats: Record<string, number>;
}

const DashboardView: React.FC<DashboardProps> = ({ candidates, batches, batchCandidates, attempts, stats }) => {
  const [batchFilter, setBatchFilter] = useState('');
  const [setFilter, setSetFilter] = useState('');
  const [labFilter, setLabFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [attendanceFilter, setAttendanceFilter] = useState('');
  const [completionFilter, setCompletionFilter] = useState('');
  const [search, setSearch] = useState('');

  const rows = candidates.map(candidate => {
    const row = batchCandidates.find(r => r.Candidate_ID === candidate.Candidate_ID);
    const batch = batches.find(b => b.Batch_ID === row?.Batch_ID);
    const statuses = CONSOLIDATED_ASSESSMENTS.map(({ assessmentId: id }) => {
      const attempt = currentAttempt(attempts, candidate.Candidate_ID, id);
      if (!attempt) return 'Pending';
      return isFinished(attempt) ? `${attempt.Score}/${attempt.Total_Marks}` : 'In progress';
    });
    const completedCount = statuses.filter(status => status.includes('/')).length;
    return { candidate, batch, row, statuses, completedCount };
  });

  const filtered = rows.filter(row => {
    const term = search.toLowerCase();
    if (term && !row.candidate.Full_Name.toLowerCase().includes(term) && !row.candidate.Candidate_ID.toLowerCase().includes(term)) return false;
    if (batchFilter && row.batch?.Batch_ID !== batchFilter) return false;
    if (setFilter && row.row?.Assigned_Set !== setFilter) return false;
    if (labFilter && row.batch?.Laboratory_Name !== labFilter) return false;
    if (dateFilter && row.batch?.Assessment_Date !== dateFilter) return false;
    if (attendanceFilter && row.row?.Attendance_Status !== attendanceFilter) return false;
    if (completionFilter === 'ZERO' && row.completedCount !== 0) return false;
    if (completionFilter === 'ONE' && row.completedCount !== 1) return false;
    if (completionFilter === 'TWO' && row.completedCount !== 2) return false;
    if (completionFilter === 'ALL' && row.completedCount !== 3) return false;
    return true;
  });

  const kpis = [
    ['Total Registered Candidates', stats.totalRegistered],
    ['Total Assigned Candidates', stats.assigned],
    ['Total Batches', stats.batches],
    ['Total Candidates Attended', stats.attended],
    ['Total Candidates Absent', stats.absent],
    ['Assessment 1 Completed', stats.assessment1],
    ['Assessment 2 Completed', stats.assessment2],
    ['Assessment 3 Completed', stats.assessment3],
    ['All Three Assessments Completed', stats.allThree],
    ['Two Assessments Completed', stats.two],
    ['One Assessment Completed', stats.one],
    ['Assessments Not Started', stats.notStarted]
  ];

  const labNames = Array.from(new Set(batches.map(b => b.Laboratory_Name).filter(Boolean)));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {kpis.map(([label, value]) => (
          <div key={String(label)} className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-slate-600">{label}</p>
            <p className="text-2xl font-black text-slate-900 mt-2">{value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-black text-slate-900">Candidate completion monitoring</h2>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search candidate" aria-label="Search candidate" className="pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm" />
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 mb-4">
          <select aria-label="Filter by batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All batches</option>
            {batches.map(batch => <option key={batch.Batch_ID} value={batch.Batch_ID}>{batch.Batch_Name}</option>)}
          </select>
          <select aria-label="Filter by set" value={setFilter} onChange={e => setSetFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All sets</option>
            {ApiService.getAssessmentSets().map(set => <option key={set.Set_ID} value={set.Set_Code}>{set.Set_Name}</option>)}
          </select>
          <select aria-label="Filter by lab" value={labFilter} onChange={e => setLabFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All laboratories</option>
            {labNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <input type="date" aria-label="Filter by date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs" />
          <select aria-label="Filter by attendance" value={attendanceFilter} onChange={e => setAttendanceFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">Attendance</option>
            <option value="PRESENT">Present</option>
            <option value="ABSENT">Absent</option>
            <option value="NOT_MARKED">Not marked</option>
          </select>
          <select aria-label="Filter by completed assessments" value={completionFilter} onChange={e => setCompletionFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">Completion</option>
            <option value="ZERO">0 assessments</option>
            <option value="ONE">1 assessment</option>
            <option value="TWO">2 assessments</option>
            <option value="ALL">All 3 assessments</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">Candidate</th>
                <th className="p-3 text-left">Batch</th>
                <th className="p-3 text-left">Set</th>
                <th className="p-3 text-left">Assessment 1</th>
                <th className="p-3 text-left">Assessment 2</th>
                <th className="p-3 text-left">Assessment 3</th>
                <th className="p-3 text-left">Completion</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-slate-600">No candidates match.</td></tr>}
              {filtered.map(row => (
                <tr key={row.candidate.Candidate_ID} className="border-t border-slate-100">
                  <td className="p-3"><span className="font-bold">{row.candidate.Full_Name}</span><span className="block text-xs text-slate-600">{row.candidate.Candidate_ID}</span></td>
                  <td className="p-3">{row.batch?.Batch_Name || '-'}</td>
                  <td className="p-3">{formatSetLabel(row.row?.Assigned_Set) || '-'}</td>
                  {row.statuses.map((status, index) => <td key={`${row.candidate.Candidate_ID}-${index}`} className="p-3">{status}</td>)}
                  <td className="p-3 font-bold">{row.completedCount}/3</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
