import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiService, SYNC_REFUSED_EVENT, SyncProblem } from '../../services/apiService';
import { Candidate } from '../../types';
import { RecruiterDashboard } from '../recruiter/RecruiterDashboard';
import { CandidateDetailModal } from '../recruiter/CandidateDetailModal';
import { QuestionBankManager } from './QuestionBankManager';
import { BatchManagement } from './BatchManagement';
import { AssessmentSets } from './AssessmentSets';
import { LiveMonitor } from './LiveMonitor';
import { EvaluationView } from './EvaluationView';
import { ResultsAnalysis } from './ResultsAnalysis';
import { ProgressDashboard } from './ProgressDashboard';
import { AiQuestions } from './AiQuestions';
import { AiAgents } from './AiAgents';
import { Invitations } from './Invitations';
import {
  Activity, BarChart3, BookOpen, Bot, Boxes, ClipboardCheck, Layers3, LayoutDashboard, Mail, RefreshCw, Sparkles, Stethoscope, Users, X
} from 'lucide-react';

type AdminTab = 'DASHBOARD' | 'LIVE' | 'CANDIDATES' | 'BATCHES' | 'SETS' | 'QUESTIONS' | 'AI_QUESTIONS' | 'INVITATIONS' | 'EVALUATION' | 'RESULTS' | 'AGENTS';

const TABS: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
  { id: 'DASHBOARD', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'LIVE', label: 'Live Tests', icon: <Activity className="w-4 h-4" /> },
  { id: 'CANDIDATES', label: 'Candidate Database', icon: <Users className="w-4 h-4" /> },
  { id: 'BATCHES', label: 'Batch Management', icon: <Boxes className="w-4 h-4" /> },
  { id: 'SETS', label: 'Assessment Sets', icon: <Layers3 className="w-4 h-4" /> },
  { id: 'QUESTIONS', label: 'Question Bank', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'AI_QUESTIONS', label: 'AI Questions', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'INVITATIONS', label: 'Invitations', icon: <Mail className="w-4 h-4" /> },
  { id: 'EVALUATION', label: 'Assessment Evaluation', icon: <ClipboardCheck className="w-4 h-4" /> },
  { id: 'RESULTS', label: 'Results & Analysis', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'AGENTS', label: 'AI Agents', icon: <Bot className="w-4 h-4" /> }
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

      {activeTab === 'DASHBOARD' && <ProgressDashboard />}
      {activeTab === 'LIVE' && <LiveMonitor onChange={refresh} />}
      {activeTab === 'CANDIDATES' && (
        <RecruiterDashboard revision={revision} onChange={refresh} onOpenCandidateDrawer={setSelectedCandidate} />
      )}
      {activeTab === 'BATCHES' && <BatchManagement onChange={refresh} />}
      {activeTab === 'SETS' && <AssessmentSets onChange={refresh} />}
      {activeTab === 'QUESTIONS' && <QuestionBankManager revision={revision} onChange={refresh} />}
      {activeTab === 'AI_QUESTIONS' && <AiQuestions onChange={refresh} />}
      {activeTab === 'INVITATIONS' && <Invitations />}
      {activeTab === 'EVALUATION' && <EvaluationView onChange={refresh} />}
      {activeTab === 'RESULTS' && <ResultsAnalysis revision={revision} />}

      {activeTab === 'AGENTS' && <AiAgents onChange={refresh} />}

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
