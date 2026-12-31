import { AssessmentAttempt, AssessmentResult } from '../types';
import { PaperConfig } from './setConfig';
import { isFinished, percentOf } from './attempts';

export const isPsychometric = (assessmentId: string) => assessmentId === 'ASM_EI_SITUATIONAL';

export interface Evaluation {
  score: number;
  total: number;
  percent: number;
  answered: number;
  unanswered: number;
  /** Null for the psychometric assessment, which has better and worse answers, not right and wrong ones. */
  correct: number | null;
  incorrect: number | null;
  secondsTaken: number | null;
  /** Null when the set has no pass mark. This is a threshold, not a selection decision. */
  reachedPassMark: boolean | null;
}

/** The figures of a submitted attempt, worked out by rules from its stored results. */
export function evaluate(attempt: AssessmentAttempt, results: AssessmentResult[], paper?: PaperConfig): Evaluation | null {
  if (!isFinished(attempt)) return null;
  const sections = results.filter(r => r.Attempt_ID === attempt.Attempt_ID);
  const hasRight = !isPsychometric(attempt.Assessment_ID) && sections.length > 0;
  const correct = hasRight ? sections.reduce((sum, r) => sum + (Number(r.Correct_Answers) || 0), 0) : null;
  const seconds = (new Date(attempt.End_Timestamp || '').getTime() - new Date(attempt.Start_Timestamp).getTime()) / 1000;
  const percent = percentOf(attempt);
  const hasPassMark = !isPsychometric(attempt.Assessment_ID) && typeof paper?.passPercent === 'number';
  return {
    score: attempt.Score, total: attempt.Total_Marks, percent,
    answered: attempt.Answered_Questions,
    unanswered: Math.max(0, attempt.Total_Questions - attempt.Answered_Questions),
    correct, incorrect: correct === null ? null : Math.max(0, attempt.Answered_Questions - correct),
    secondsTaken: Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null,
    reachedPassMark: hasPassMark ? percent >= paper!.passPercent! : null
  };
}

/** Compares each score with the marks of its stored answers. */
export function scoreDifferences(attempts: AssessmentAttempt[], sums: Record<string, { marks: number; answered: number; questions: number }>) {
  const finished = attempts.filter(isFinished);
  const missing = finished.filter(a => !sums[a.Attempt_ID]);
  const different = finished.filter(a => sums[a.Attempt_ID] && Math.abs(sums[a.Attempt_ID].marks - a.Score) > 0.06);
  return { checked: finished.length, missing, different };
}
