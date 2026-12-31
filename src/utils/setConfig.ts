import { AssessmentSet, CONSOLIDATED_ASSESSMENTS, DifficultyLevel, QuestionBankItem } from '../types';
import { hash } from './optionOrder';

export interface PaperConfig {
  /** Empty means every question of the set. */
  questionCount: number | null;
  difficulty: DifficultyLevel | 'ANY';
  durationMinutes: number;
  marksPerQuestion: number;
  /** Section names. Empty means all of them. */
  categories: string[];
  /** For information in the reports only. The psychometric assessment has none. */
  passPercent: number | null;
  randomize: boolean;
}
export type SetConfig = Record<string, PaperConfig>;

export const standardPaper = (assessmentId: string): PaperConfig => ({
  questionCount: null,
  difficulty: 'ANY',
  durationMinutes: CONSOLIDATED_ASSESSMENTS.find(a => a.assessmentId === assessmentId)?.durationMinutes || 30,
  marksPerQuestion: 1,
  categories: [],
  passPercent: null,
  randomize: false
});

/** The settings of all three papers. Sets without settings keep the standard ones. */
export function readConfig(set?: Pick<AssessmentSet, 'Config_JSON'>): SetConfig {
  let stored: Record<string, Partial<PaperConfig>> = {};
  try {
    stored = JSON.parse(set?.Config_JSON || '{}') || {};
  } catch {
    // A damaged cell must not stop an assessment, so the standard settings apply.
  }
  return Object.fromEntries(CONSOLIDATED_ASSESSMENTS.map(a => [a.assessmentId, { ...standardPaper(a.assessmentId), ...stored[a.assessmentId] }]));
}

/** Questions about one passage or situation stay together. */
const groupOf = (q: QuestionBankItem) => q.Passage_ID || q.Situation_ID || q.Question_ID;

/**
 * The questions one attempt shows. The order differs between candidates when the set asks for it,
 * and stays the same for one attempt after a refresh or on another computer.
 */
export function selectPaper(bank: QuestionBankItem[], paper: PaperConfig, attemptId = ''): QuestionBankItem[] {
  let pool = bank.filter(q =>
    (paper.difficulty === 'ANY' || q.Difficulty_Level === paper.difficulty) &&
    (paper.categories.length === 0 || paper.categories.includes(q.Section_Name)));
  if (paper.randomize && attemptId) {
    const place = new Map(pool.map(q => [groupOf(q), hash(`${attemptId}|${groupOf(q)}`)]));
    pool = [...pool].sort((a, b) => place.get(groupOf(a))! - place.get(groupOf(b))! || groupOf(a).localeCompare(groupOf(b)));
  }
  if (paper.questionCount) pool = pool.slice(0, paper.questionCount);
  return pool.map(q => {
    const copy = { ...q };
    // The question that carries the text may not be among the chosen ones.
    if (q.Passage_ID && !q.Passage_Text) copy.Passage_Text = bank.find(o => o.Passage_ID === q.Passage_ID && o.Passage_Text)?.Passage_Text;
    if (q.Situation_ID && !q.Situation_Text) copy.Situation_Text = bank.find(o => o.Situation_ID === q.Situation_ID && o.Situation_Text)?.Situation_Text;
    if (q.Assessment_ID !== 'ASM_EI_SITUATIONAL' && paper.marksPerQuestion !== 1) copy.Marks = paper.marksPerQuestion;
    return copy;
  });
}

/** Why a paper cannot be used as configured. */
export function configProblems(bank: QuestionBankItem[], paper: PaperConfig): string[] {
  const available = selectPaper(bank, { ...paper, questionCount: null }).length;
  const problems: string[] = [];
  if (paper.questionCount && available < paper.questionCount) {
    problems.push(`Only ${available} published questions fit these settings, but ${paper.questionCount} are asked for.`);
  }
  if (!(paper.durationMinutes >= 1)) problems.push('The duration must be at least one minute.');
  if (!(paper.marksPerQuestion > 0)) problems.push('Marks per question must be more than 0.');
  return problems;
}
