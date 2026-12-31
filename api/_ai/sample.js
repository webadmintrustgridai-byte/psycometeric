/** Stands in for the AI service in tests and demonstrations. It costs nothing and needs no key. */
export function sampleReply({ kind, details, questions }) {
  if (kind === 'check') {
    return { results: questions.map(q => ({ id: q.id, answer: solve(q), issue: '' })) };
  }
  const { assessmentId, count, topic, seed = 1 } = details;
  const make = assessmentId === 'ASM_APTITUDE' ? aptitude : assessmentId === 'ASM_COMPREHENSION' ? language : behaviour;
  return {
    passage: details.format === 'PASSAGE'
      ? 'A town library lends tools as well as books. Members may keep a tool for one week. The library checks every tool when it comes back, because a damaged tool can injure the next person. Since the scheme began, fewer households have bought tools that they use only once a year.'
      : '',
    questions: Array.from({ length: count }, (_, i) => ({ topic, ...make(seed * 100 + i) }))
  };
}

function aptitude(n) {
  const price = 200 + (n % 97) * 20;
  const percent = [5, 10, 15, 20, 25][n % 5];
  const answer = (price * (100 + percent)) / 100;
  return {
    question: `A shop buys an item for Rs ${price} and sells it at a profit of ${percent}%. What is the selling price in Sample ${n}?`,
    ...place(n, `Rs ${answer}`, [`Rs ${answer + price * 0.1}`, `Rs ${price - (price * percent) / 100}`, `Rs ${price + percent}`]),
    explanation: `${percent}% of ${price} is ${(price * percent) / 100}. Added to ${price}, this gives ${answer}.`
  };
}

const VERBS = [['go', 'goes'], ['write', 'writes'], ['teach', 'teaches'], ['carry', 'carries'], ['build', 'builds'], ['study', 'studies'], ['watch', 'watches'], ['drive', 'drives'], ['speak', 'speaks'], ['fix', 'fixes']];
const PEOPLE = ['The manager', 'My sister', 'Our trainer', 'The driver', 'Each member', 'The engineer', 'Her friend'];

function language(n) {
  const [plain, right] = VERBS[n % VERBS.length];
  const who = PEOPLE[n % PEOPLE.length];
  return {
    question: `Choose the correct verb for sentence ${n}: "${who} ___ every morning."`,
    ...place(n, right, [plain, `${plain}ing`, `have ${plain}`]),
    explanation: `"${who}" is singular, so the present tense takes "${right}".`
  };
}

const SCENES = ['a colleague misses a deadline that affects your work', 'a customer complains about a delay', 'you notice an error in a report you already sent', 'two team members disagree about a plan', 'your task changes shortly before it is due'];

function behaviour(n) {
  const best = 'Talk to the people concerned calmly, agree on the next step and follow it up';
  const choice = place(n, best, ['Ask your manager to decide without talking to anyone first', 'Wait and see whether the matter settles by itself', 'Carry on and mention it only if somebody asks']);
  return {
    question: `Practice situation ${n}: ${SCENES[n % SCENES.length]}. What would you most likely do?`,
    ...choice,
    weights: Object.fromEntries(['A', 'B', 'C', 'D'].map(key => [key, choice[key] === best ? 5 : choice[key].startsWith('Ask') ? 3 : choice[key].startsWith('Wait') ? 2 : 1])),
    explanation: 'Speaking directly and following up shows shared responsibility.'
  };
}

/** Puts the right answer at a different letter each time. */
function place(n, right, wrong) {
  const options = [...wrong];
  options.splice(n % 4, 0, right);
  const [A, B, C, D] = options.map(String);
  return { A, B, C, D, answer: 'ABCD'[n % 4] };
}

function solve(q) {
  const numbers = /for Rs (\d+) .*profit of (\d+)%/.exec(q.question);
  const keys = 'ABCD'.split('');
  if (q.question.startsWith('Practice situation')) return keys.find(key => q[key].startsWith('Talk to')) || '';
  if (q.question.startsWith('Choose the correct verb')) return keys.find(key => VERBS.some(([, right]) => right === q[key])) || '';
  if (!numbers) return '';
  const answer = `Rs ${(numbers[1] * (100 + Number(numbers[2]))) / 100}`;
  return keys.find(key => q[key] === answer) || '';
}
