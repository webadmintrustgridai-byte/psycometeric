import React, { useCallback, useEffect, useState } from 'react';
import {
  CandidateAssessmentStatus,
  CandidateDashboard,
  formatSetLabel,
  QuestionSetCode
} from '../../types';
import { ApiService, SYNC_REFUSED_EVENT } from '../../services/apiService';
import { PsychometricTestStation } from './PsychometricTestStation';
import { AlertTriangle, CheckCircle2, Circle, Clock3, CloudOff, Lock, Play } from 'lucide-react';

interface UserPortalProps {
  candidateId?: string;
  routeSetCode?: QuestionSetCode;
}

const STATUS_STYLES: Record<CandidateAssessmentStatus, { label: string; badge: string; icon: React.ReactNode }> = {
  NOT_STARTED: { label: 'Not Started', badge: 'bg-slate-100 text-slate-700 border-slate-300', icon: <Circle className="w-4 h-4" /> },
  AVAILABLE: { label: 'Available', badge: 'bg-blue-100 text-blue-800 border-blue-300', icon: <Play className="w-4 h-4" /> },
  IN_PROGRESS: { label: 'In Progress', badge: 'bg-orange-100 text-orange-800 border-orange-300', icon: <Clock3 className="w-4 h-4" /> },
  COMPLETED: { label: 'Completed', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', icon: <CheckCircle2 className="w-4 h-4" /> },
  LOCKED: { label: 'Locked', badge: 'bg-slate-100 text-slate-500 border-slate-200', icon: <Lock className="w-4 h-4" /> }
};

const BUTTON_TEXT: Record<CandidateAssessmentStatus, string> = {
  NOT_STARTED: 'Not open yet',
  AVAILABLE: 'Start assessment',
  IN_PROGRESS: 'Resume assessment',
  COMPLETED: 'Completed',
  LOCKED: 'Locked'
};

const formatSchedule = (batch: NonNullable<CandidateDashboard['batch']>): string => {
  const day = (value: string) => {
    const date = new Date(`${value}T00:00`);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  };
  return batch.endDate === batch.date
    ? `${day(batch.date)}, ${batch.startTime} to ${batch.endTime}`
    : `${day(batch.date)}, ${batch.startTime} to ${day(batch.endDate)}, ${batch.endTime}`;
};

/** For example "2 h 5 min". */
const formatWait = (seconds: number): string => {
  const minutes = Math.ceil(seconds / 60);
  if (minutes >= 48 * 60) return `${Math.floor(minutes / 1440)} days`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
};

const Notice: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div role="alert" className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center">
    <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-3" />
    <h1 className="text-lg font-bold text-slate-900">{title}</h1>
    <p className="text-sm text-slate-600 mt-2">{children}</p>
  </div>
);

export const UserPortal: React.FC<UserPortalProps> = ({ candidateId, routeSetCode }) => {
  const [openAttemptId, setOpenAttemptId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [, refresh] = useState(0);

  /** Brings the batch, extra time and resets from the server. */
  const sync = useCallback(async () => {
    const result = await ApiService.pullAllFromGas().catch(() => ({ success: false }));
    setIsLoading(false);
    setIsOffline(!result.success && !navigator.onLine);
    refresh(n => n + 1);
  }, []);

  useEffect(() => {
    void sync();
    // Cards unlock when the batch window opens.
    const clock = setInterval(() => {
      if (ApiService.getWaitingCount() > 0) void ApiService.flushSyncQueue();
      refresh(n => n + 1);
    }, 15_000);
    // Not all candidates of a laboratory at the same moment.
    const download = setInterval(() => { if (!document.hidden) void sync(); }, 110_000 + Math.random() * 20_000);
    const onFocus = () => void sync();
    const onRefused = () => refresh(n => n + 1);
    window.addEventListener('online', onFocus);
    window.addEventListener('focus', onFocus);
    window.addEventListener(SYNC_REFUSED_EVENT, onRefused);
    return () => {
      clearInterval(clock);
      clearInterval(download);
      window.removeEventListener('online', onFocus);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(SYNC_REFUSED_EVENT, onRefused);
    };
  }, [sync]);

  const closeTest = useCallback((message?: string) => {
    setOpenAttemptId(null);
    setError(message || '');
    void sync();
  }, [sync]);

  const candidate = candidateId ? ApiService.getCandidateById(candidateId) : undefined;
  if (!candidate) {
    if (isLoading && candidateId) return <p role="status" className="py-20 text-center text-sm font-bold text-slate-700">Loading your assessments…</p>;
    return (
      <Notice title="Candidate profile unavailable">
        Please sign out and sign in again, or contact the assessment coordinator.
      </Notice>
    );
  }

  const dashboard = ApiService.getCandidateDashboard(candidate.Candidate_ID);

  // Until the first download, this browser may hold an old set.
  if (routeSetCode && routeSetCode !== dashboard.setCode && !openAttemptId) {
    if (isLoading) return <p role="status" className="py-20 text-center text-sm font-bold text-slate-700">Loading your assessments…</p>;
    return (
      <Notice title="This link is not for your assessment">
        Please use the link your assessment coordinator sent you, or ask them for a new one.
      </Notice>
    );
  }

  if (openAttemptId) {
    return (
      <PsychometricTestStation
        key={openAttemptId}
        candidate={candidate}
        attempt={ApiService.getAttempts().find(a => a.Attempt_ID === openAttemptId)}
        onSync={sync}
        onClose={closeTest}
      />
    );
  }

  const openAssessment = async (id: string, durationMinutes: number) => {
    setError('');
    setOpeningId(id);
    try {
      // Starts a new attempt, or returns the one already in progress.
      const attempt = await ApiService.openAssessment(candidate.Candidate_ID, id, durationMinutes, dashboard.setCode);
      setOpenAttemptId(attempt.Attempt_ID);
    } catch (err: any) {
      setError(err.message || 'The assessment could not be opened. Please try again.');
    } finally {
      setOpeningId('');
    }
  };
  const batch = dashboard.batch;
  const isOver = Boolean(batch && batch.closesInSeconds <= 0);
  const waitingCount = ApiService.getWaitingCount();

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h1 className="text-2xl font-black text-slate-900 break-words">{candidate.Full_Name}</h1>
          <dl className="grid grid-cols-2 gap-3 sm:min-w-[300px]">
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
              <dt className="text-xs font-semibold text-slate-600">Batch</dt>
              <dd className="text-sm font-black text-slate-900 mt-0.5 break-words">{batch?.name || (isLoading ? 'Loading…' : 'Not assigned')}
                {batch?.laboratory && <span className="block text-xs font-semibold text-slate-600">{batch.laboratory}</span>}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
              <dt className="text-xs font-semibold text-slate-600">Assessment set</dt>
              <dd className="text-sm font-black text-slate-900 mt-0.5">{formatSetLabel(dashboard.setCode) || 'Not assigned'}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <div
            role="progressbar"
            aria-label="Assessments completed"
            aria-valuemin={0}
            aria-valuemax={dashboard.assessments.length}
            aria-valuenow={dashboard.completedCount}
            className="flex gap-1.5 flex-1"
          >
            {dashboard.assessments.map((a, i) => (
              <span key={a.id} className={`h-2 flex-1 rounded-full ${i < dashboard.completedCount ? 'bg-emerald-600' : 'bg-slate-200'}`} />
            ))}
          </div>
          <p className="text-sm font-bold text-slate-900 whitespace-nowrap">
            {dashboard.completedCount}/{dashboard.assessments.length} completed
          </p>
        </div>
      </section>

      {waitingCount > 0 && (
        <div role="status" className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900 flex gap-2">
          <CloudOff className="w-5 h-5 flex-shrink-0" />
          Some of your answers are saved on this computer, but not sent yet. Keep this page open and do not sign out. They are sent as soon as the connection is back.
        </div>
      )}
      {isOffline && waitingCount === 0 && (
        <div role="status" className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          There is no connection at the moment, so this page may not be up to date.
        </div>
      )}

      {dashboard.isClosed && (
        <div role="alert" className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          Your access to the assessments is closed at the moment. Please contact your assessment coordinator.
        </div>
      )}
      {!batch && !isLoading && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          You have not been assigned to a batch yet. Your assessments will unlock once the assessment coordinator assigns you.
        </div>
      )}

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-800">{error}</div>
      )}

      <section className="bg-blue-50 border border-blue-200 rounded-2xl p-5">
        <h2 className="font-bold text-blue-950">Instructions</h2>
        {batch && (
          <p className="mt-2 text-sm font-semibold text-blue-950">Your assessment window: {formatSchedule(batch)}
            {batch.opensInSeconds > 0 ? ` (opens in ${formatWait(batch.opensInSeconds)})` : isOver ? ' (over)' : ` (closes in ${formatWait(batch.closesInSeconds)})`}
          </p>
        )}
        <ul className="mt-2 text-sm text-blue-900 space-y-1 list-disc pl-5">
          <li>You have three assessments, each with its own time limit.</li>
          <li>Start each assessment within your window. The timer starts when you select Start and keeps running if you refresh or close the page.</li>
          <li>Your answers are saved as you select them. An assessment is submitted automatically when its time ends.</li>
          <li>You have one attempt at each assessment and cannot change your answers after submitting.</li>
          <li>Copying, pasting and right-clicking are disabled. Leaving the assessment tab is recorded.</li>
        </ul>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {dashboard.assessments.map(assessment => {
          const style = STATUS_STYLES[assessment.status];
          const canOpen = assessment.status === 'AVAILABLE' || assessment.status === 'IN_PROGRESS';
          return (
            <article key={assessment.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-600">Assessment {assessment.order}</p>
                <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-full border ${style.badge}`}>
                  {style.icon}
                  {style.label}
                </span>
              </div>
              <h2 className="text-base font-black text-slate-900 mt-3 leading-snug">{assessment.title}</h2>
              <p className="text-sm text-slate-600 mt-2 flex-1">{assessment.description}</p>
              <p className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-sm">
                <span className="text-slate-600">Duration</span>
                <span className="font-bold text-slate-900">{assessment.durationMinutes} minutes</span>
              </p>
              <button
                type="button"
                disabled={!canOpen || Boolean(openingId)}
                onClick={() => void openAssessment(assessment.id, assessment.durationMinutes)}
                className={`mt-4 w-full py-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 ${
                  canOpen ? 'bg-blue-700 text-white hover:bg-blue-800' : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                }`}
              >
                {openingId === assessment.id ? 'Opening…' : assessment.status === 'LOCKED' && isOver ? 'The window is over' : BUTTON_TEXT[assessment.status]}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
};
