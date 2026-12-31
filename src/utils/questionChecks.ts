import { CONSOLIDATED_ASSESSMENTS, QuestionBankItem, QuestionSetCode } from '../types';

export interface PaperCheck {
  assessmentId: string;
  assessmentName: string;
  setCode: QuestionSetCode;
  count: number;
  /** Problems that make results unusable. */
  problems: string[];
  /** Things that make results less reliable. */
  warnings: string[];
}

const OPTIONS = ['A', 'B', 'C', 'D'] as const;
const optionText = (q: QuestionBankItem, key: (typeof OPTIONS)[number]) => String(q[`Option_${key}`] ?? '').trim();
/** The same sentence with other numbers is still the same sentence. */
const shape = (text: string) => text.toLowerCase().replace(/\d+/g, '#').trim();

/** Correct answers that several questions of one paper share. One of them gives away the rest. */
function sharedAnswers(questions: QuestionBankItem[]): Map<string, number> {
  const uses = new Map<string, number>();
  questions.forEach(q => {
    const text = shape(optionText(q, q.Correct_Answer));
    // Short options such as "42 km" may repeat by chance. A whole sentence may not.
    if (text.length >= 25) uses.set(text, (uses.get(text) || 0) + 1);
  });
  return new Map([...uses].filter(([, n]) => n >= 3));
}

/** The questions of one paper that may be copied into a new set: complete, and not placeholder text. */
export function usableQuestions(paper: QuestionBankItem[]): QuestionBankItem[] {
  const shared = sharedAnswers(paper);
  return paper.filter(q => {
    const options = OPTIONS.map(key => optionText(q, key).toLowerCase());
    return q.Question_Text.trim() && options.every(Boolean) && new Set(options).size === 4 && !shared.has(shape(optionText(q, q.Correct_Answer)));
  });
}

/** Checks the questions of one assessment in one set. Drafts and deleted questions do not count. */
export function checkPaper(all: QuestionBankItem[], assessmentId: string, setCode: QuestionSetCode): PaperCheck {
  const info = CONSOLIDATED_ASSESSMENTS.find(a => a.assessmentId === assessmentId);
  const questions = all.filter(q =>
    q.Assessment_ID === assessmentId && (q.Set_Code || 'SET_A') === setCode && q.Question_Status === 'PUBLISHED');
  const check: PaperCheck = {
    assessmentId, setCode, assessmentName: info?.shortName || assessmentId, count: questions.length, problems: [], warnings: []
  };
  if (questions.length === 0) {
    check.problems.push('No questions. Candidates cannot start this assessment.');
    return check;
  }

  const incomplete = questions.filter(q => !q.Question_Text.trim() || OPTIONS.some(key => !optionText(q, key)));
  if (incomplete.length > 0) check.problems.push(`${incomplete.length} questions have an empty question or option.`);
  const repeated = questions.filter(q => new Set(OPTIONS.map(key => optionText(q, key).toLowerCase())).size < 4);
  if (repeated.length > 0) check.problems.push(`${repeated.length} questions show the same option twice.`);

  const copies = [...sharedAnswers(questions).values()].reduce((sum, n) => sum + n, 0);
  if (copies > 0) {
    const message = `${copies} of ${questions.length} questions share a correct answer with other questions, so one answer gives away the rest.`;
    (copies >= questions.length / 2 ? check.problems : check.warnings).push(message);
  }

  const expected = info?.totalQuestions || 30;
  if (questions.length !== expected) check.warnings.push(`Has ${questions.length} questions instead of ${expected}.`);
  const longest = questions.filter(q => {
    const length = optionText(q, q.Correct_Answer).length;
    return OPTIONS.every(key => key === q.Correct_Answer || optionText(q, key).length < length);
  });
  if (longest.length >= questions.length * 0.6) {
    check.warnings.push(`The correct answer is the longest option in ${longest.length} of ${questions.length} questions, which makes it easy to guess.`);
  }
  if (assessmentId === 'ASM_EI_SITUATIONAL') {
    const plain = questions.filter(q => !q.Option_Weights).length;
    if (plain > 0) check.warnings.push(`${plain} questions have no option weights, so they are scored as right or wrong.`);
  }
  return check;
}

export const checkSet = (all: QuestionBankItem[], setCode: QuestionSetCode): PaperCheck[] =>
  CONSOLIDATED_ASSESSMENTS.map(a => checkPaper(all, a.assessmentId, setCode));
