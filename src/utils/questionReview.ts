import { QuestionBankItem } from '../types';

export interface QuestionReview {
  /** Must be solved before approval. The server checks these again. */
  problems: string[];
  /** Worth a look. */
  warnings: string[];
}

const KEYS = ['A', 'B', 'C', 'D'] as const;
/** The same words count as the same question, whatever the punctuation and spaces. */
export const questionShape = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const wordsOf = (text: string) => new Set(questionShape(text).replace(/\d+/g, '#').split(' ').filter(Boolean));

/** The share of words two questions have in common. Numbers count as equal. */
export function similarity(a: string, b: string): number {
  const first = wordsOf(a);
  const second = wordsOf(b);
  if (first.size === 0 || second.size === 0) return 0;
  const common = [...first].filter(word => second.has(word)).length;
  return common / (first.size + second.size - common);
}

type Draft = Partial<QuestionBankItem> & { Assessment_ID: string };

export function reviewQuestion(question: Draft, others: { id: string; text: string }[]): QuestionReview {
  const problems: string[] = [];
  const warnings: string[] = [];
  const stem = String(question.Question_Text || '').trim();
  const options = KEYS.map(key => String(question[`Option_${key}`] || '').trim());
  const answer = question.Correct_Answer;
  if (!stem) problems.push('The question is empty.');
  if (options.some(text => !text)) problems.push('An option is empty.');
  else if (new Set(options.map(text => text.toLowerCase())).size < 4) problems.push('Two options are the same.');
  if (!answer || !KEYS.includes(answer)) problems.push('There is no correct answer.');
  if (!String(question.Explanation || '').trim()) problems.push('There is no explanation.');
  if (!String(question.Topic_Tags || '').trim()) warnings.push('There is no topic tag.');

  if (question.Assessment_ID === 'ASM_EI_SITUATIONAL') {
    const weights = question.Option_Weights;
    if (!weights || KEYS.some(key => !(weights[key] >= 1 && weights[key] <= 5))) problems.push('Each option needs a score from 1 to 5.');
    else {
      const best = Math.max(...KEYS.map(key => weights[key]));
      if (answer && weights[answer] !== best) problems.push('The best answer does not have the highest score.');
      if (KEYS.every(key => weights[key] === best)) warnings.push('All options have the same score.');
    }
  }
  if (options.some(text => /\b(all|none|both|neither|any) of (the above|these)\b|\boption [A-D]\b/i.test(text))) {
    warnings.push('An option refers to other options, so their order cannot be mixed.');
  }
  if (answer && KEYS.includes(answer)) {
    const own = options[KEYS.indexOf(answer)].length;
    const longest = Math.max(...options.filter((_, i) => KEYS[i] !== answer).map(text => text.length));
    if (own > 20 && own > longest * 1.4) warnings.push('The correct answer is much longer than the others, which makes it easy to guess.');
  }

  const shape = questionShape(stem);
  if (shape) {
    const same = others.find(o => questionShape(o.text) === shape);
    if (same) problems.push(`The same question exists already (${same.id}).`);
    else {
      const near = others.map(o => ({ id: o.id, value: similarity(stem, o.text) })).sort((a, b) => b.value - a.value)[0];
      if (near && near.value >= 0.8) warnings.push(near.value === 1 ? `The same wording as ${near.id}, with other numbers.` : `Very similar to ${near.id} (${Math.round(near.value * 100)}% the same words).`);
    }
  }
  return { problems, warnings };
}
