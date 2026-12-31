import {
  AssessmentAttempt, AssessmentBatch, BatchCandidate, Candidate, CandidateLogin, CONSOLIDATED_ASSESSMENTS
} from '../types';
import { currentAttempt, isFinished } from './attempts';
import { batchWindow, serverNow } from '../services/apiService';

export type PaperState = 'COMPLETED' | 'IN_PROGRESS' | 'NOT_STARTED' | 'EXPIRED';
export type OverallState = 'COMPLETED' | 'IN_PROGRESS' | 'NOT_STARTED';
export const STATE_LABELS: Record<PaperState, string> = {
  COMPLETED: 'Completed', IN_PROGRESS: 'In progress', NOT_STARTED: 'Not started', EXPIRED: 'Expired'
};

export interface ProgressFilter {
  batchId?: string;
  setCode?: string;
  assessmentId?: string;
  /** A day on which the window of the batch is open. */
  date?: string;
  completion?: '' | '0' | '1' | '2' | '3' | 'IN_PROGRESS' | 'EXPIRED';
  search?: string;
}

export interface ProgressRow {
  candidate: Candidate;
  batch?: AssessmentBatch;
  member?: BatchCandidate;
  login?: CandidateLogin;
  isActive: boolean;
  isShortlisted: boolean;
  papers: { id: string; state: PaperState; attempt?: AssessmentAttempt }[];
  /** Finished assessments, out of all three. */
  completed: number;
  overall: OverallState;
}

export interface ProgressData {
  candidates: Candidate[];
  batches: AssessmentBatch[];
  members: BatchCandidate[];
  attempts: AssessmentAttempt[];
  logins: Record<string, CandidateLogin>;
}

export const isDeactivated = (c: Pick<Candidate, 'Account_Status'>) => String(c.Account_Status || '').toUpperCase() === 'INACTIVE';
export const isShortlisted = (c: Pick<Candidate, 'Application_Status'>) => String(c.Application_Status || '').toUpperCase() === 'SHORTLISTED';

/** A few minutes for a slow submission before a test counts as expired. */
const GRACE_MS = 2 * 60_000;

/** One row per candidate, only from stored records. */
export function progressRows(data: ProgressData, now = serverNow()): ProgressRow[] {
  const batchById = new Map(data.batches.map(b => [b.Batch_ID, b]));
  const memberOf = new Map(data.members.map(m => [m.Candidate_ID, m]));
  const attemptsOf = new Map<string, AssessmentAttempt[]>();
  data.attempts.forEach(a => attemptsOf.set(a.Candidate_ID, [...(attemptsOf.get(a.Candidate_ID) || []), a]));
  return data.candidates.map(candidate => {
    const id = candidate.Candidate_ID;
    const member = memberOf.get(id);
    const batch = member && batchById.get(member.Batch_ID);
    const isOver = Boolean(batch) && now > batchWindow(batch!).closes;
    const papers = CONSOLIDATED_ASSESSMENTS.map(({ assessmentId }) => {
      const attempt = currentAttempt(attemptsOf.get(id) || [], id, assessmentId);
      const isLate = attempt?.Attempt_Status === 'IN_PROGRESS' && now > new Date(attempt.End_Timestamp_Deadline).getTime() + GRACE_MS;
      const state: PaperState = isFinished(attempt) ? 'COMPLETED'
        : attempt ? (isLate ? 'EXPIRED' : 'IN_PROGRESS')
        : isOver ? 'EXPIRED' : 'NOT_STARTED';
      return { id: assessmentId, state, attempt };
    });
    const completed = papers.filter(p => p.state === 'COMPLETED').length;
    return {
      candidate, batch, member, login: data.logins[id], papers, completed,
      isActive: !isDeactivated(candidate), isShortlisted: isShortlisted(candidate),
      overall: completed === papers.length ? 'COMPLETED' : papers.some(p => p.attempt) ? 'IN_PROGRESS' : 'NOT_STARTED'
    };
  });
}

export function filterRows(rows: ProgressRow[], filter: ProgressFilter): ProgressRow[] {
  const term = (filter.search || '').trim().toLowerCase();
  return rows.filter(row => {
    if (filter.batchId && row.batch?.Batch_ID !== filter.batchId) return false;
    if (filter.setCode && row.batch?.Set_Code !== filter.setCode) return false;
    if (filter.date && !(row.batch && row.batch.Assessment_Date <= filter.date && filter.date <= (row.batch.End_Date || row.batch.Assessment_Date))) return false;
    if (term && ![row.candidate.Full_Name, row.candidate.Candidate_ID, row.candidate.Primary_Email].some(v => String(v || '').toLowerCase().includes(term))) return false;
    const papers = row.papers.filter(p => !filter.assessmentId || p.id === filter.assessmentId);
    if (filter.completion === 'IN_PROGRESS' || filter.completion === 'EXPIRED') return papers.some(p => p.state === filter.completion);
    // With one assessment chosen, "none" and "one" are the only possible counts.
    return !filter.completion || papers.filter(p => p.state === 'COMPLETED').length === Number(filter.completion);
  });
}

export type StateCounts = Record<PaperState, number>;
const countStates = (rows: ProgressRow[], assessmentId?: string): StateCounts => {
  const counts: StateCounts = { COMPLETED: 0, IN_PROGRESS: 0, NOT_STARTED: 0, EXPIRED: 0 };
  rows.forEach(row => row.papers.forEach(p => { if (!assessmentId || p.id === assessmentId) counts[p.state]++; }));
  return counts;
};
const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export function summarise(rows: ProgressRow[], assessmentId?: string) {
  const count = (test: (row: ProgressRow) => boolean) => rows.filter(test).length;
  // Assessments of people without a batch are not due yet, so percentages leave them out.
  const placed = rows.filter(row => row.batch);
  const states = countStates(rows, assessmentId);
  const batches = [...new Map(placed.map(row => [row.batch!.Batch_ID, row.batch!])).values()];
  return {
    total: rows.length,
    shortlisted: count(r => r.isShortlisted),
    registered: count(r => r.candidate.Registration_Status === 'APPROVED'),
    withBatch: placed.length,
    loggedIn: count(r => Boolean(r.login)),
    notLoggedIn: count(r => !r.login),
    notStarted: count(r => r.overall === 'NOT_STARTED'),
    inProgress: count(r => r.overall === 'IN_PROGRESS'),
    one: count(r => r.completed === 1),
    two: count(r => r.completed === 2),
    all: count(r => r.completed === 3),
    pending: states.NOT_STARTED + states.IN_PROGRESS,
    expired: states.EXPIRED,
    byAssessment: CONSOLIDATED_ASSESSMENTS.filter(a => !assessmentId || a.assessmentId === assessmentId).map(a => {
      const counts = countStates(placed, a.assessmentId);
      return { id: a.assessmentId, name: a.shortName, counts, total: placed.length, percent: share(counts.COMPLETED, placed.length) };
    }),
    byBatch: batches.map(batch => {
      const members = placed.filter(row => row.batch!.Batch_ID === batch.Batch_ID);
      const counts = countStates(members, assessmentId);
      const due = members.length * (assessmentId ? 1 : 3);
      return { batch, candidates: members.length, counts, total: due, percent: share(counts.COMPLETED, due) };
    }).sort((a, b) => a.batch.Assessment_Date.localeCompare(b.batch.Assessment_Date) || a.batch.Batch_Name.localeCompare(b.batch.Batch_Name))
  };
}
