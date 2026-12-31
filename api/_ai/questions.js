/** Writes and checks draft questions. Nothing here saves or publishes: a person decides that. */
import { AiError, aiSettings, askForJson } from './provider.js';

/** One request stays within the function's time limit and gives short, complete answers. */
export const MAX_QUESTIONS = 10;

const KINDS = {
  ASM_APTITUDE: 'numerical aptitude, logical reasoning or problem solving',
  ASM_COMPREHENSION: 'English grammar, vocabulary, verbal ability or reading comprehension',
  ASM_EI_SITUATIONAL: 'workplace behaviour and situational judgement'
};
const DIFFICULTIES = ['EASY', 'MEDIUM', 'DIFFICULT'];
const text = (value, limit) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
const whole = (value, low, high, fallback) => (Number.isFinite(Number(value)) ? Math.min(high, Math.max(low, Math.round(Number(value)))) : fallback);
const string = { type: 'STRING' };

export function readRequest(payload) {
  const assessmentId = String(payload.assessmentId || '');
  if (!KINDS[assessmentId]) throw new AiError('Choose an assessment.');
  const topic = text(payload.topic, 120);
  if (!topic) throw new AiError('Enter a topic.');
  const isPsychometric = assessmentId === 'ASM_EI_SITUATIONAL';
  return {
    assessmentId,
    topic,
    difficulty: DIFFICULTIES.includes(payload.difficulty) ? payload.difficulty : 'MEDIUM',
    count: whole(payload.count, 1, MAX_QUESTIONS, 5),
    format: isPsychometric ? 'SITUATIONAL' : assessmentId === 'ASM_COMPREHENSION' && payload.format === 'PASSAGE' ? 'PASSAGE' : 'MCQ',
    language: text(payload.language, 40) || 'English',
    seconds: whole(payload.secondsPerQuestion, 15, 600, 60),
    instructions: text(payload.instructions, 600),
    avoid: (Array.isArray(payload.avoid) ? payload.avoid : []).slice(0, 25).map(item => text(item, 90)),
    seed: whole(payload.seed, 1, 1e6, 1)
  };
}

export async function generateQuestions(payload) {
  const details = readRequest(payload);
  const isPsychometric = details.format === 'SITUATIONAL';
  const properties = {
    question: string, A: string, B: string, C: string, D: string,
    answer: { type: 'STRING', enum: ['A', 'B', 'C', 'D'] }, explanation: string, topic: string,
    ...(isPsychometric && {
      weights: { type: 'OBJECT', properties: Object.fromEntries('ABCD'.split('').map(k => [k, { type: 'INTEGER' }])), required: ['A', 'B', 'C', 'D'] }
    })
  };
  const schema = {
    type: 'OBJECT',
    properties: {
      ...(details.format === 'PASSAGE' && { passage: string }),
      questions: { type: 'ARRAY', items: { type: 'OBJECT', properties, required: Object.keys(properties) } }
    },
    required: [...(details.format === 'PASSAGE' ? ['passage'] : []), 'questions']
  };
  const system = [
    'You write assessment questions for graduate recruitment in India. A person reviews every question.',
    'Each question has four different options of similar length and style, and exactly one best answer.',
    'Never use "all of the above", "none of the above" or a reference to an option letter.',
    'Avoid names, brands, religion, caste, gender stereotypes, politics, health and trick wording.',
    'Work out the answer before you write it down. The explanation is one or two sentences.',
    isPsychometric && 'Do not diagnose or label a person. "weights" scores each option from 1 (least effective) to 5 (most effective); "answer" is the option with the highest score.'
  ].filter(Boolean).join('\n');
  const prompt = [
    `Write ${details.count} questions on ${KINDS[details.assessmentId]}.`,
    `Topic: ${details.topic}. Difficulty: ${details.difficulty.toLowerCase()}. Language: ${details.language}.`,
    `A candidate has about ${details.seconds} seconds per question.`,
    details.format === 'PASSAGE' && 'Write one passage of 200 to 300 words in "passage". All questions are about it.',
    '"topic" is a tag of one to three words.',
    details.instructions && `Extra wishes: ${details.instructions}`,
    details.avoid.length > 0 && `Do not repeat these:\n- ${details.avoid.join('\n- ')}`
  ].filter(Boolean).join('\n');

  const reply = await askForJson({
    system, prompt, schema, maxTokens: 1500 + details.count * 700, request: { kind: 'generate', details }
  });
  const rows = Array.isArray(reply.data?.questions) ? reply.data.questions.slice(0, details.count) : [];
  const passage = details.format === 'PASSAGE' ? String(reply.data.passage || '').trim().slice(0, 6000) : '';
  return {
    questions: rows.map(row => ({
      Question_Text: String(row.question ?? '').trim().slice(0, 2000),
      ...Object.fromEntries('ABCD'.split('').map(key => [`Option_${key}`, text(row[key], 500)])),
      Correct_Answer: /^[ABCD]$/.test(row.answer) ? row.answer : '',
      Explanation: text(row.explanation, 1000),
      Topic_Tags: text(row.topic || details.topic, 80),
      Assessment_ID: details.assessmentId,
      Section_Name: details.topic,
      Difficulty_Level: details.difficulty,
      Language: details.language,
      Estimated_Seconds: details.seconds,
      ...(passage && { Passage_Text: passage }),
      ...(isPsychometric && { Option_Weights: Object.fromEntries('ABCD'.split('').map(key => [key, whole(row.weights?.[key], 1, 5, 1)])) })
    })),
    provider: reply.provider, model: reply.model, usage: reply.usage
  };
}

/** Lets the model answer the questions without seeing the key, and reports where it disagrees. */
export async function checkAnswers(payload) {
  const questions = (Array.isArray(payload.questions) ? payload.questions : []).slice(0, MAX_QUESTIONS);
  if (questions.length === 0) throw new AiError('Choose the questions to check.');
  const asked = questions.map(q => ({
    id: text(q.id, 60), question: String(q.Question_Text ?? '').slice(0, 2000),
    ...Object.fromEntries('ABCD'.split('').map(key => [key, text(q[`Option_${key}`], 500)])),
    ...(q.Passage_Text && { passage: String(q.Passage_Text).slice(0, 6000) })
  }));
  const reply = await askForJson({
    system: 'You check assessment questions. Solve each one yourself. "answer" is the single best option. "issue" is empty, or one short sentence if the question is wrong, unclear, biased or has more than one right answer.',
    prompt: JSON.stringify(asked),
    schema: {
      type: 'OBJECT',
      properties: { results: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: string, answer: { type: 'STRING', enum: ['A', 'B', 'C', 'D'] }, issue: string }, required: ['id', 'answer', 'issue'] } } },
      required: ['results']
    },
    maxTokens: 1000 + asked.length * 400,
    request: { kind: 'check', questions: asked }
  });
  const byId = new Map((Array.isArray(reply.data?.results) ? reply.data.results : []).map(row => [String(row.id), row]));
  return {
    results: asked.map(({ id }) => ({ id, answer: text(byId.get(id)?.answer, 1), issue: text(byId.get(id)?.issue, 300) })),
    provider: reply.provider, model: reply.model, usage: reply.usage
  };
}

/** Turns the outcome into the reply format of the other actions. */
export async function answerWith(work) {
  try {
    return { success: true, data: await work() };
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    const { usage, provider, model } = error;
    return { success: false, error: 'AI_ERROR', message: error.message, data: { usage, provider, model } };
  }
}

export const describeAi = () => {
  const { provider, model, isReady, problem } = aiSettings();
  return { provider, model, isReady, problem, maxQuestions: MAX_QUESTIONS };
};
