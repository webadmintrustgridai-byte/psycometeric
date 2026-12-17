import React, { useMemo, useState } from 'react';
import { ApiService } from '../../services/apiService';
import { Candidate, CONSOLIDATED_ASSESSMENTS, QuestionSetCode } from '../../types';
import { RecruiterDashboard } from '../recruiter/RecruiterDashboard';
import { CandidateDetailModal } from '../recruiter/CandidateDetailModal';
import { QuestionBankManager } from './QuestionBankManager';
import { BatchManagement } from './BatchManagement';
import {
  LayoutDashboard,
  Users,
  Boxes,
  Layers3,
  BookOpen,
  ClipboardCheck,
  Search,
  RotateCcw
} from 'lucide-react';

type AdminTab = 'DASHBOARD' | 'CANDIDATES' | 'BATCHES' | 'SETS' | 'QUESTIONS' | 'EVALUATION';

export const AdminPortal: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AdminTab>('DASHBOARD');
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const [revision, setRevision] = useState(0);

  const candidates = ApiService.getCandidates();
  const batches = ApiService.getBatches();
  const batchCandidates = ApiService.getBatchCandidates();
  const attempts = ApiService.getAttempts();
  const assessments = ApiService.getAssessmentMaster();
  const sets = ApiService.getAssessmentSets();

  const stats = useMemo(() => {
    const attended = batchCandidates.filter(r => r.Attendance_Status === 'PRESENT').length;
    const absent = batchCandidates.filter(r => r.Attendance_Status === 'ABSENT').length;
    const completeCounts = candidates.map(candidate => {
      const completed = assessments.filter(assessment =>
        attempts.some(a =>
          a.Candidate_ID === candidate.Candidate_ID &&
          a.Assessment_ID === assessment.Assessment_ID &&
          (a.Attempt_Status === 'COMPLETED' || a.Attempt_Status === 'TIME_EXPIRED')
        )
      ).length;
      return completed;
    });

    const assessmentCompleted = (assessmentId: string) =>
      candidates.filter(candidate => attempts.some(a =>
        a.Candidate_ID === candidate.Candidate_ID &&
        a.Assessment_ID === assessmentId &&
        (a.Attempt_Status === 'COMPLETED' || a.Attempt_Status === 'TIME_EXPIRED')
      )).length;

    return {
      totalRegistered: candidates.length,
      assigned: new Set(batchCandidates.map(r => r.Candidate_ID)).size,
      batches: batches.length,
      attended,
      absent,
      assessment1: assessmentCompleted('ASM_COMPREHENSION'),
      assessment2: assessmentCompleted('ASM_APTITUDE'),
      assessment3: assessmentCompleted('ASM_EI_SITUATIONAL'),
      allThree: completeCounts.filter(count => count === 3).length,
      two: completeCounts.filter(count => count === 2).length,
      one: completeCounts.filter(count => count === 1).length,
      notStarted: completeCounts.filter(count => count === 0).length
    };
  }, [candidates, batches, batchCandidates, attempts, assessments, revision]);

  const refresh = () => setRevision(v => v + 1);

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'DASHBOARD', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'CANDIDATES', label: 'Candidates', icon: <Users className="w-4 h-4" /> },
    { id: 'BATCHES', label: 'Batch Management', icon: <Boxes className="w-4 h-4" /> },
    { id: 'SETS', label: 'Assessment Sets', icon: <Layers3 className="w-4 h-4" /> },
    { id: 'QUESTIONS', label: 'Question Bank', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'EVALUATION', label: 'Assessment Evaluation', icon: <ClipboardCheck className="w-4 h-4" /> }
  ];

  return (
    <div className="space-y-6" key={revision}>
      <div className="bg-white border border-slate-200 rounded-2xl p-2 flex items-center gap-1 overflow-x-auto">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap ${
              activeTab === tab.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.icon}{tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'DASHBOARD' && (
        <DashboardView candidates={candidates} batches={batches} batchCandidates={batchCandidates} attempts={attempts} stats={stats} />
      )}

      {activeTab === 'CANDIDATES' && (
        <RecruiterDashboard onOpenCandidateDrawer={(candidate) => setSelectedCandidate(candidate)} />
      )}

      {activeTab === 'BATCHES' && <BatchManagement />}

      {activeTab === 'SETS' && <AssessmentSetsView sets={sets} refresh={refresh} />}

      {activeTab === 'QUESTIONS' && <QuestionBankManager />}

      {activeTab === 'EVALUATION' && (
        <EvaluationView candidates={candidates} attempts={attempts} refresh={refresh} />
      )}

      {selectedCandidate && (
        <CandidateDetailModal
          candidate={selectedCandidate}
          isOpen={Boolean(selectedCandidate)}
          onClose={() => setSelectedCandidate(null)}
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
      const attempt = attempts.find(a =>
        a.Candidate_ID === candidate.Candidate_ID &&
        a.Assessment_ID === id &&
        (a.Attempt_Status === 'COMPLETED' || a.Attempt_Status === 'TIME_EXPIRED')
      );
      return attempt ? 'Completed' : 'Pending';
    });
    const completedCount = statuses.filter(status => status === 'Completed').length;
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
            <p className="text-xs font-bold text-slate-500">{label}</p>
            <p className="text-2xl font-black text-slate-900 mt-2">{value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-black text-slate-900">Candidate completion monitoring</h2>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search candidate" className="pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm" />
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 mb-4">
          <select value={batchFilter} onChange={e => setBatchFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All batches</option>
            {batches.map(batch => <option key={batch.Batch_ID} value={batch.Batch_ID}>{batch.Batch_ID}</option>)}
          </select>
          <select value={setFilter} onChange={e => setSetFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All sets</option>
            {['SET_A', 'SET_B', 'SET_C'].map(set => <option key={set} value={set}>{set.replace('_', ' ')}</option>)}
          </select>
          <select value={labFilter} onChange={e => setLabFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">All laboratories</option>
            {labNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs" />
          <select value={attendanceFilter} onChange={e => setAttendanceFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">Attendance</option>
            <option value="PRESENT">Present</option>
            <option value="ABSENT">Absent</option>
            <option value="NOT_MARKED">Not marked</option>
          </select>
          <select value={completionFilter} onChange={e => setCompletionFilter(e.target.value)} className="border border-slate-200 rounded-xl px-2 py-2 text-xs">
            <option value="">Completion</option>
            <option value="ZERO">0 assessments</option>
            <option value="ONE">1 assessment</option>
            <option value="TWO">2 assessments</option>
            <option value="ALL">All 3 assessments</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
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
              {filtered.map(row => (
                <tr key={row.candidate.Candidate_ID} className="border-t border-slate-100">
                  <td className="p-3"><span className="font-bold">{row.candidate.Full_Name}</span><span className="block text-xs text-slate-500">{row.candidate.Candidate_ID}</span></td>
                  <td className="p-3">{row.batch?.Batch_ID || '-'}</td>
                  <td className="p-3">{row.row?.Assigned_Set?.replace('_', ' ') || '-'}</td>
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

const AssessmentSetsView: React.FC<{ sets: any[]; refresh: () => void }> = ({ sets, refresh }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');

  const createSet = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const normalizedCode = code.trim().startsWith('SET_') ? code.trim().toUpperCase() : `SET_${code.trim().toUpperCase()}`;
      ApiService.createAssessmentSet({
        Set_Code: normalizedCode as QuestionSetCode,
        Set_Name: name,
        Description: 'Assessment package',
        Status: 'ACTIVE'
      });
      setName('');
      setCode('');
      setMessage('Assessment set created.');
      refresh();
    } catch (error: any) {
      setMessage(error.message);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <form onSubmit={createSet} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <h2 className="font-black text-slate-900">Create additional set</h2>
        {message && <p className="text-sm text-blue-800">{message}</p>}
        <input required value={name} onChange={e => setName(e.target.value)} placeholder="Set name" className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
        <input required value={code} onChange={e => setCode(e.target.value)} placeholder="Set code, for example D" className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
        <button className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">Create set</button>
      </form>
      <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5">
        <h2 className="font-black text-slate-900 mb-4">Assessment packages</h2>
        <div className="space-y-3">
          {sets.map(set => (
            <div key={set.Set_ID} className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div><p className="font-bold text-slate-900">{set.Set_Name}</p><p className="text-xs text-slate-500">{set.Set_Code.replace('_', ' ')}</p></div>
              <button onClick={() => { ApiService.updateAssessmentSet(set.Set_ID, { Status: set.Status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }); refresh(); }} className={`px-3 py-2 rounded-lg text-xs font-bold ${set.Status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                {set.Status}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const EvaluationView: React.FC<{ candidates: Candidate[]; attempts: any[]; refresh: () => void }> = ({ candidates, attempts, refresh }) => {
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');

  const resetAttempt = (candidateId: string, assessmentId: string) => {
    ApiService.adminOverrideAssessment(candidateId, assessmentId, 'ADM_001', {
      resetAttempt: true,
      unlockRetake: true,
      reason: 'Authorized administrator reset'
    });
    setMessage('Assessment reset and available for an authorized retake.');
    refresh();
  };

  const filtered = candidates.filter(candidate =>
    !search || candidate.Full_Name.toLowerCase().includes(search.toLowerCase()) || candidate.Candidate_ID.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-black text-slate-900">Assessment evaluation</h2>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search candidate" className="border border-slate-200 rounded-xl px-3 py-2 text-sm" />
      </div>
      {message && <p className="text-sm text-blue-800">{message}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3 text-left">Candidate</th><th className="p-3 text-left">Set</th><th className="p-3 text-left">Assessment</th><th className="p-3 text-left">Start / Submission</th><th className="p-3 text-left">Status</th><th className="p-3 text-left">Response summary</th><th className="p-3 text-left">Action</th></tr></thead>
          <tbody>
            {filtered.map(candidate => {
              const candidateAttempts = attempts.filter(a => a.Candidate_ID === candidate.Candidate_ID);
              if (candidateAttempts.length === 0) {
                return (
                  <tr key={candidate.Candidate_ID} className="border-t border-slate-100">
                    <td className="p-3 font-bold">{candidate.Full_Name}<span className="block text-xs text-slate-500">{candidate.Candidate_ID}</span></td>
                    <td className="p-3">{ApiService.getCandidateAssignedSet(candidate.Candidate_ID)?.replace('_', ' ') || '-'}</td>
                    <td className="p-3">-</td><td className="p-3">-</td><td className="p-3">Not Started</td><td className="p-3">-</td><td className="p-3">-</td>
                  </tr>
                );
              }
              return candidateAttempts.map(attempt => (
                <tr key={attempt.Attempt_ID} className="border-t border-slate-100">
                  <td className="p-3 font-bold">{candidate.Full_Name}<span className="block text-xs text-slate-500">{candidate.Candidate_ID}</span></td>
                  <td className="p-3">{attempt.Set_Code?.replace('_', ' ') || '-'}</td>
                  <td className="p-3">{CONSOLIDATED_ASSESSMENTS.find(a => a.assessmentId === attempt.Assessment_ID)?.name || attempt.Assessment_ID}</td>
                  <td className="p-3 text-xs">{attempt.Start_Timestamp}<br />{attempt.End_Timestamp || '-'}</td>
                  <td className="p-3">{attempt.Attempt_Status}</td>
                  <td className="p-3">{attempt.Answered_Questions}/{attempt.Total_Questions} answered<br />Score: {attempt.Score}/{attempt.Total_Marks}</td>
                  <td className="p-3">
                    <button onClick={() => resetAttempt(candidate.Candidate_ID, attempt.Assessment_ID)} className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold">
                      <RotateCcw className="w-3 h-3" />Reset
                    </button>
                  </td>
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
