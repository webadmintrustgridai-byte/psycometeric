import { CONSOLIDATED_ASSESSMENTS, QuestionBankItem, QuestionSetCode } from '../types';
import { hash } from './optionOrder';
import { usableQuestions } from './questionChecks';
import { similarity } from './questionReview';

const SHORT: Record<string, string> = { ASM_COMPREHENSION: 'COM', ASM_APTITUDE: 'APT', ASM_EI_SITUATIONAL: 'PSY' };

export interface SetProposal {
  questions: QuestionBankItem[];
  papers: { assessmentId: string; name: string; wanted: number; found: number; difficulty: Record<string, number>; sections: number }[];
}

/**
 * Puts a new set together from approved questions. It spreads sections and difficulty evenly,
 * keeps the questions of one passage together, and leaves out near copies and placeholder text.
 * It writes no questions.
 */
export function proposeSet(bank: QuestionBankItem[], setCode: QuestionSetCode, counts: Record<string, number>, seed = ''): SetProposal {
  const questions: QuestionBankItem[] = [];
  const papers = CONSOLIDATED_ASSESSMENTS.map(({ assessmentId, shortName }) => {
    const wanted = counts[assessmentId] || 0;
    const groups = new Map<string, QuestionBankItem[]>();
    const papersOfSets = new Map<string, QuestionBankItem[]>();
    bank.filter(q => q.Assessment_ID === assessmentId && q.Question_Status === 'PUBLISHED').forEach(q => {
      const code = q.Set_Code || 'SET_A';
      papersOfSets.set(code, [...(papersOfSets.get(code) || []), q]);
    });
    [...papersOfSets.values()].flatMap(usableQuestions).forEach(q => {
      const key = q.Passage_ID || q.Situation_ID || q.Question_ID;
      groups.set(key, [...(groups.get(key) || []), q]);
    });
    const open = [...groups.entries()].sort(([a], [b]) => hash(`${seed}|${setCode}|${a}`) - hash(`${seed}|${setCode}|${b}`)).map(([, list]) => list);
    const chosen: QuestionBankItem[] = [];
    const used = { section: new Map<string, number>(), level: new Map<string, number>() };
    while (chosen.length < wanted && open.length > 0) {
      const cost = (list: QuestionBankItem[]) =>
        (used.section.get(list[0].Section_Name) || 0) * 2 + (used.level.get(list[0].Difficulty_Level) || 0);
      let best = 0;
      open.forEach((list, i) => { if (cost(list) < cost(open[best])) best = i; });
      const [group] = open.splice(best, 1);
      group.forEach(q => {
        const isCopy = chosen.some(c => similarity(c.Question_Text, q.Question_Text) >= 0.97 &&
          c.Question_Text.replace(/\D/g, '') === q.Question_Text.replace(/\D/g, ''));
        if (isCopy || chosen.length >= wanted) return;
        chosen.push(q);
        used.section.set(q.Section_Name, (used.section.get(q.Section_Name) || 0) + 1);
        used.level.set(q.Difficulty_Level, (used.level.get(q.Difficulty_Level) || 0) + 1);
      });
    }
    chosen.forEach((q, i) => questions.push({
      ...q,
      Question_ID: `${setCode}_${SHORT[assessmentId]}_${String(i + 1).padStart(2, '0')}`,
      Set_Code: setCode,
      // Only the first question of a passage may carry its text, so each copy gets it.
      ...(q.Passage_ID && { Passage_Text: q.Passage_Text || bank.find(o => o.Passage_ID === q.Passage_ID && o.Passage_Text)?.Passage_Text }),
      ...(q.Situation_ID && { Situation_Text: q.Situation_Text || bank.find(o => o.Situation_ID === q.Situation_ID && o.Situation_Text)?.Situation_Text }),
      Source: `Copied from ${q.Question_ID}`
    }));
    return {
      assessmentId, name: shortName, wanted, found: chosen.length,
      difficulty: Object.fromEntries(used.level), sections: used.section.size
    };
  });
  return { questions, papers };
}
