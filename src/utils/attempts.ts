import { isFinished, serverNow } from '../services/apiService';
import { AssessmentAttempt, CONSOLIDATED_ASSESSMENTS } from '../types';

export { isFinished };

export const STATUS_LABELS: Record<string, string> = {
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Submitted',
  TIME_EXPIRED: 'Submitted when time ended',
  SCHEDULED: 'Reset'
};

export const assessmentName = (id: string): string =>
  CONSOLIDATED_ASSESSMENTS.find(a => a.assessmentId === id)?.shortName || id;

export const assessmentOrder = (id: string): number =>
  CONSOLIDATED_ASSESSMENTS.find(a => a.assessmentId === id)?.order || 9;

/** The attempt that counts: the newest one that was not reset. Attempts are stored oldest first. */
export const currentAttempt = (attempts: AssessmentAttempt[], candidateId: string, assessmentId: string) =>
  [...attempts].reverse().find(a =>
    a.Candidate_ID === candidateId && a.Assessment_ID === assessmentId && a.Attempt_Status !== 'SCHEDULED');

export const percentOf = (attempt: AssessmentAttempt): number =>
  attempt.Total_Marks > 0 ? Math.round((attempt.Score / attempt.Total_Marks) * 100) : 0;

/** Negative once the time is over. */
export const secondsLeft = (attempt: AssessmentAttempt): number =>
  Math.round((new Date(attempt.End_Timestamp_Deadline).getTime() - serverNow()) / 1000);

export const formatDuration = (seconds: number): string => {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
};

export const formatMoment = (iso?: string): string => {
  const date = new Date(iso || '');
  return Number.isNaN(date.getTime())
    ? '-'
    : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};

/** A submission this much after the deadline deserves a look. Less is normal network delay. */
export const LATE_AFTER_SECONDS = 60;
