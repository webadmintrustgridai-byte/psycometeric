import React, { useEffect, useState } from 'react';
import {
  Candidate,
  CandidateAssessmentStatus,
  CandidateDashboard,
  formatSetLabel,
  QuestionSetCode
} from '../../types';
import { ApiService } from '../../services/apiService';
import { PsychometricTestStation } from './PsychometricTestStation';
import { AlertTriangle, CheckCircle2, Circle, Clock3, Lock, Play } from 'lucide-react';

interface UserPortalProps {
  candidate?: Candidate;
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
  const date = new Date(`${batch.date}T${batch.startTime}`);
  const day = Number.isNaN(date.getTime())
    ? batch.date
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `${day}, ${batch.startTime} to ${batch.endTime}`;
};

const Notice: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div role="alert" className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center">
    <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-3" />
    <h1 className="text-lg font-bold text-slate-900">{title}</h1>
    <p className="text-sm text-slate-600 mt-2">{children}</p>
  </div>
);

export const UserPortal: React.FC<UserPortalProps> = ({ candidate, routeSetCode }) => {
  const [openAssessmentId, setOpenAssessmentId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [, refresh] = useState(0);

  // Re-check every 30 seconds so cards unlock when the batch window opens.
  useEffect(() => {
    const timer = setInterval(() => refresh(n => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  if (!candidate) {
    return (
      <Notice title="Candidate profile unavailable">
        Please sign out and sign in again, or contact the assessment coordinator.
      </Notice>
    );
  }

  const dashboard = ApiService.getCandidateDashboard(candidate.Candidate_ID);

  if (routeSetCode && routeSetCode !== dashboard.setCode) {
    return (
      <Notice title="This link is not for your assessment">
        Please use the link your assessment coordinator sent you, or ask them for a new one.
      </Notice>
    );
  }

  if (openAssessmentId) {
    return (
      <PsychometricTestStation
        candidate={candidate}
        assessmentId={openAssessmentId}
        initialSetCode={dashboard.setCode}
        onFinish={() => setOpenAssessmentId(null)}
      />
    );
  }

  const openAssessment = (id: string, durationMinutes: number) => {
    try {
      // Starts a new attempt, or returns the one already in progress.
      ApiService.startAssessmentAttempt(candidate.Candidate_ID, id, durationMinutes, dashboard.setCode);
      setError('');
      setOpenAssessmentId(id);
    } catch (err: any) {
      setError(err.message || 'The assessment could not be opened. Please try again.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h1 className="text-2xl font-black text-slate-900 break-words">{candidate.Full_Name}</h1>
          <dl className="grid grid-cols-2 gap-3 sm:min-w-[300px]">
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
              <dt className="text-xs font-semibold text-slate-600">Batch</dt>
              <dd className="text-sm font-black text-slate-900 mt-0.5 break-words">{dashboard.batch?.name || 'Not assigned'}</dd>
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

      {!dashboard.batch && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          You have not been assigned to a batch yet. Your assessments will unlock once the assessment coordinator assigns you.
        </div>
      )}

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-800">{error}</div>
      )}

      <section className="bg-blue-50 border border-blue-200 rounded-2xl p-5">
        <h2 className="font-bold text-blue-950">Instructions</h2>
        {dashboard.batch && (
          <p className="mt-2 text-sm font-semibold text-blue-950">Your assessment window: {formatSchedule(dashboard.batch)}</p>
        )}
        <ul className="mt-2 text-sm text-blue-900 space-y-1 list-disc pl-5">
          <li>You have three assessments, each with its own time limit.</li>
          <li>The timer starts when you select Start. It keeps running if you refresh or close the page.</li>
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
                disabled={!canOpen}
                onClick={() => openAssessment(assessment.id, assessment.durationMinutes)}
                className={`mt-4 w-full py-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 ${
                  canOpen ? 'bg-blue-700 text-white hover:bg-blue-800' : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                }`}
              >
                {BUTTON_TEXT[assessment.status]}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
};
