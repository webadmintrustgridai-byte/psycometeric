import { QuestionBankItem } from '../types';

export type OptionKey = 'A' | 'B' | 'C' | 'D';
export const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D'];

/** Options such as "All of the above" only make sense where the author put them. */
const REFERS_TO_OTHERS = /\b(all|none|both|neither|any) of (the above|these)\b|\bthe above\b|\boptions? \(?[A-D]\)?(?![\w'])|\bboth \(?[A-D]\)? and \(?[A-D]\)?(?![\w'])/i;

/** FNV-1a with a final mix, so that similar IDs give unrelated numbers. */
export function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

/**
 * The order in which one attempt shows the options. It differs between candidates, but stays the
 * same after a refresh or on another computer. The stored answer is always the author's letter.
 */
export function optionOrder(attemptId: string, question: QuestionBankItem): OptionKey[] {
  if (OPTION_KEYS.some(key => REFERS_TO_OTHERS.test(question[`Option_${key}`] || ''))) return OPTION_KEYS;
  const order = [...OPTION_KEYS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = hash(`${attemptId}|${question.Question_ID}|${i}`) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
