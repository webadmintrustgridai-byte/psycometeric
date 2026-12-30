import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = async name => {
  const outfile = join(tmpdir(), `psychometric-${name}-${process.pid}.mjs`);
  buildSync({ entryPoints: [`src/utils/${name}.ts`], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' });
  return import(pathToFileURL(outfile).href);
};
const { parseCsv, toCsv } = await load('csv');
const { optionOrder } = await load('optionOrder');
const { checkPaper } = await load('questionChecks');

const question = (n, extra = {}) => ({
  Question_ID: `Q${n}`, Assessment_ID: 'ASM_APTITUDE', Set_Code: 'SET_A', Section_Name: 'S', Question_Text: `Question ${n}`,
  Option_A: `${n}1`, Option_B: `${n}2`, Option_C: `${n}3`, Option_D: `${n}4`, Correct_Answer: 'A', Marks: 1,
  Difficulty_Level: 'EASY', Explanation: '', Question_Status: 'PUBLISHED', ...extra
});

test('CSV keeps commas, quotes, line breaks, # and formulas', () => {
  const rows = [['a', 'b'], ['x, "y"\nz', '# 5'], ['=SUM(A1)', '-3x'], ['+91 98765 43210', '-5']];
  assert.deepEqual(parseCsv(`\uFEFF${toCsv(rows)}`), rows);
  assert.match(toCsv([['=SUM(A1)']]), /^'=/);
  assert.equal(toCsv([['+91 98765 43210']]), '+91 98765 43210');
  assert.deepEqual(parseCsv('a,b\n1,\n\n'), [['a', 'b'], ['1', '']]);
});

test('options are in a stable order that puts the answer in every position equally often', () => {
  const places = [0, 0, 0, 0];
  for (let attempt = 0; attempt < 200; attempt++) {
    for (let n = 0; n < 30; n++) {
      const order = optionOrder(`ATT_${attempt}`, question(n));
      assert.deepEqual([...order].sort(), ['A', 'B', 'C', 'D']);
      assert.deepEqual(order, optionOrder(`ATT_${attempt}`, question(n)));
      places[order.indexOf('A')]++;
    }
  }
  places.forEach(count => assert.ok(Math.abs(count - 1500) < 150, `answer positions: ${places}`));
});

test('options that point at other options stay where they are', () => {
  for (const text of ['All of the above', 'Both A and B', 'None of these', 'Option B only']) {
    assert.deepEqual(optionOrder('ATT_7', question(1, { Option_D: text })), ['A', 'B', 'C', 'D']);
  }
});

test('placeholder and incomplete papers are found, a normal paper is not', () => {
  const good = Array.from({ length: 30 }, (_, n) => question(n + 10, { Correct_Answer: 'ABCD'[n % 4] }));
  const check = checkPaper(good, 'ASM_APTITUDE', 'SET_A');
  assert.deepEqual([check.problems, check.warnings], [[], []]);
  const copied = good.map((q, n) => ({ ...q, Correct_Answer: 'A', Option_A: `Optimal analytical solution deriving ${n} units` }));
  assert.match(checkPaper(copied, 'ASM_APTITUDE', 'SET_A').problems[0], /30 of 30/);
  assert.match(checkPaper(good, 'ASM_APTITUDE', 'SET_B').problems[0], /No questions/);
  assert.match(checkPaper([question(1, { Option_B: '' })], 'ASM_APTITUDE', 'SET_A').problems[0], /empty/);
});
