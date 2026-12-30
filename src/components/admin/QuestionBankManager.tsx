/**
 * TRUSTGRID.AI - ONLINE PSYCHOMETRIC ASSESSMENT PLATFORM
 * QuestionBankManager.tsx - Question authoring, checks, CSV import and export
 */

import React, { useEffect, useMemo, useState } from 'react';
import { CONSOLIDATED_ASSESSMENTS, DifficultyLevel, formatSetLabel, QuestionBankItem, QuestionSetCode } from '../../types';
import { ApiService } from '../../services/apiService';
import { downloadCsv, parseCsv } from '../../utils/csv';
import { checkPaper } from '../../utils/questionChecks';
import { AlertTriangle, Download, Edit, Plus, Search, Trash2, Upload } from 'lucide-react';

const KEYS = ['A', 'B', 'C', 'D'] as const;
const LEVELS: DifficultyLevel[] = ['EASY', 'MEDIUM', 'DIFFICULT'];
const PAGE = 25;
const COLUMNS = [
  'Question_ID', 'Assessment_ID', 'Set_Code', 'Section_Name', 'Passage_ID', 'Passage_Text', 'Situation_ID', 'Situation_Text', 'Question_Text',
  'Option_A', 'Option_B', 'Option_C', 'Option_D', 'Correct_Answer', 'Weight_A', 'Weight_B', 'Weight_C', 'Weight_D',
  'Marks', 'Difficulty_Level', 'Explanation', 'Question_Status'
];

const newId = () => `QUE_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

const emptyQuestion = (assessmentId: string, setCode: QuestionSetCode): QuestionBankItem => ({
  Question_ID: newId(), Assessment_ID: assessmentId, Set_Code: setCode, Section_Name: '', Question_Text: '',
  Option_A: '', Option_B: '', Option_C: '', Option_D: '', Correct_Answer: 'A', Marks: 1, Difficulty_Level: 'MEDIUM',
  Explanation: '', Question_Status: 'DRAFT'
});

/** Reads the questions of a CSV file. A row with a mistake is reported and left out. */
function readQuestions(text: string): { questions: QuestionBankItem[]; errors: string[] } {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map(name => name.trim());
  const required = ['Assessment_ID', 'Section_Name', 'Question_Text', 'Option_A', 'Option_B', 'Option_C', 'Option_D', 'Correct_Answer'];
  const missing = required.filter(name => !names.includes(name));
  if (missing.length > 0) return { questions: [], errors: [`The first row must name the columns. Missing: ${missing.join(', ')}.`] };

  const sets = ApiService.getAssessmentSets().map(s => s.Set_Code as string);
  const stored = new Map(ApiService.getStoredQuestions().map(q => [q.Question_ID, q]));
  const errors: string[] = [];
  const questions: QuestionBankItem[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const get = (name: string) => (row[names.indexOf(name)] || '').trim();
    const id = get('Question_ID') || newId();
    const known = stored.get(id);
    // A file without a column must not empty that column in the question bank.
    const optional = (name: string, before?: string) => (names.includes(name) ? get(name) || undefined : before);
    const setCode = (names.includes('Set_Code') ? get('Set_Code').toUpperCase() : known?.Set_Code) || 'SET_A';
    const answer = get('Correct_Answer').toUpperCase();
    const level = get('Difficulty_Level').toUpperCase() || known?.Difficulty_Level || 'MEDIUM';
    const status = get('Question_Status').toUpperCase() || known?.Question_Status || 'PUBLISHED';
    const marks = Number(get('Marks') || known?.Marks || 1);
    const weights = KEYS.map(key => get(`Weight_${key}`));
    const hasWeights = weights.some(Boolean);
    const problems = [
      ...required.filter(name => !get(name)).map(name => `${name} is empty`),
      !CONSOLIDATED_ASSESSMENTS.some(a => a.assessmentId === get('Assessment_ID')) && `unknown assessment "${get('Assessment_ID')}"`,
      !sets.includes(setCode) && `unknown set "${setCode}"`,
      !(KEYS as readonly string[]).includes(answer) && 'Correct_Answer must be A, B, C or D',
      !(LEVELS as string[]).includes(level) && `unknown difficulty "${level}"`,
      !['PUBLISHED', 'DRAFT', 'ARCHIVED'].includes(status) && `unknown status "${status}"`,
      !(marks > 0) && 'Marks must be a number above 0',
      hasWeights && weights.some(w => !(Number(w) >= 1 && Number(w) <= 5)) && 'give all four option weights as numbers from 1 to 5, or none',
      seen.has(id) && `the ID ${id} is used twice`
    ].filter(Boolean);
    if (problems.length > 0) {
      errors.push(`Row ${index + 2}: ${problems.join('; ')}.`);
      return;
    }
    seen.add(id);
    questions.push({
      Question_ID: id,
      Assessment_ID: get('Assessment_ID'),
      Set_Code: setCode as QuestionSetCode,
      Section_Name: get('Section_Name'),
      Passage_ID: optional('Passage_ID', known?.Passage_ID),
      Passage_Text: optional('Passage_Text', known?.Passage_Text),
      Situation_ID: optional('Situation_ID', known?.Situation_ID),
      Situation_Text: optional('Situation_Text', known?.Situation_Text),
      Question_Text: get('Question_Text'),
      Option_A: get('Option_A'), Option_B: get('Option_B'), Option_C: get('Option_C'), Option_D: get('Option_D'),
      Correct_Answer: answer as QuestionBankItem['Correct_Answer'],
      Option_Weights: hasWeights
        ? { A: Number(weights[0]), B: Number(weights[1]), C: Number(weights[2]), D: Number(weights[3]) }
        : names.includes('Weight_A') ? undefined : known?.Option_Weights,
      Marks: marks,
      Difficulty_Level: level as DifficultyLevel,
      Explanation: names.includes('Explanation') ? get('Explanation') : known?.Explanation || '',
      Question_Status: status as QuestionBankItem['Question_Status']
    });
  });
  return { questions, errors };
}

const field = 'mt-1 w-full px-3 py-2 text-sm font-normal rounded-xl border border-slate-300 bg-white';
const label = 'block text-xs font-bold text-slate-700';

const QuestionEditor: React.FC<{
  start: QuestionBankItem;
  isNew: boolean;
  onSave: (question: QuestionBankItem) => void;
  onClose: () => void;
}> = ({ start, isNew, onSave, onClose }) => {
  const [form, setForm] = useState(start);
  const [error, setError] = useState('');
  const set = (changes: Partial<QuestionBankItem>) => setForm(current => ({ ...current, ...changes }));
  const isReading = form.Assessment_ID === 'ASM_COMPREHENSION';
  const isPsychometric = form.Assessment_ID === 'ASM_EI_SITUATIONAL';
  const sections = [...new Set(ApiService.getQuestionBank(form.Assessment_ID).map(q => q.Section_Name))];

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const options = KEYS.map(key => form[`Option_${key}`].trim());
    if (new Set(options.map(o => o.toLowerCase())).size < 4) return setError('All four options must be different.');
    if (form.Option_Weights && form.Option_Weights[form.Correct_Answer] < Math.max(...KEYS.map(key => form.Option_Weights![key]))) {
      return setError('The best answer must have the highest weight.');
    }
    try {
      onSave({
        ...form,
        Section_Name: form.Section_Name.trim(),
        Question_Text: form.Question_Text.trim(),
        Option_A: options[0], Option_B: options[1], Option_C: options[2], Option_D: options[3],
        Explanation: form.Explanation.trim(),
        Passage_ID: isReading ? form.Passage_ID?.trim() || undefined : undefined,
        Passage_Text: isReading ? form.Passage_Text?.trim() || undefined : undefined,
        Situation_ID: isPsychometric ? form.Situation_ID?.trim() || undefined : undefined,
        Situation_Text: isPsychometric ? form.Situation_Text?.trim() || undefined : undefined,
        Option_Weights: isPsychometric ? form.Option_Weights : undefined
      });
    } catch (problem: any) {
      setError(problem.message);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="editor-title" className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <form onSubmit={save} className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4">
        <h3 id="editor-title" className="font-black text-slate-900">{isNew ? 'New question' : `Edit ${form.Question_ID}`}</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={label}>Assessment
            <select value={form.Assessment_ID} onChange={e => set({ Assessment_ID: e.target.value })} className={field}>
              {CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.name}</option>)}
            </select>
          </label>
          <label className={label}>Set
            <select value={form.Set_Code || 'SET_A'} onChange={e => set({ Set_Code: e.target.value as QuestionSetCode })} className={field}>
              {ApiService.getAssessmentSets().map(s => <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>)}
            </select>
          </label>
          <label className={label}>Section
            <input required list="question-sections" value={form.Section_Name} onChange={e => set({ Section_Name: e.target.value })} className={field} />
            <datalist id="question-sections">{sections.map(name => <option key={name} value={name} />)}</datalist>
          </label>
          <label className={label}>Difficulty
            <select value={form.Difficulty_Level} onChange={e => set({ Difficulty_Level: e.target.value as DifficultyLevel })} className={field}>
              <option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="DIFFICULT">Difficult</option>
            </select>
          </label>
        </div>

        {isReading && (
          <>
            <label className={label}>Passage ID, the same for every question about this passage
              <input required value={form.Passage_ID || ''} onChange={e => set({ Passage_ID: e.target.value })} placeholder="P1" className={field} />
            </label>
            <label className={label}>Passage
              <textarea required rows={5} value={form.Passage_Text || ''} onChange={e => set({ Passage_Text: e.target.value })} className={field} />
            </label>
          </>
        )}
        {isPsychometric && (
          <label className={label}>Situation (optional)
            <textarea rows={3} value={form.Situation_Text || ''} onChange={e => set({ Situation_Text: e.target.value })} className={field} />
          </label>
        )}

        <label className={label}>Question
          <textarea required rows={3} value={form.Question_Text} onChange={e => set({ Question_Text: e.target.value })} className={field} />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-xs font-bold text-slate-700">Options. Choose the {isPsychometric ? 'best' : 'correct'} one. Candidates see them in a different order.</legend>
          {KEYS.map(key => (
            <div key={key} className="flex items-center gap-3">
              <input type="radio" name="correct" aria-label={`Option ${key} is correct`} checked={form.Correct_Answer === key} onChange={() => set({ Correct_Answer: key })} />
              <input required aria-label={`Option ${key}`} value={form[`Option_${key}`]} onChange={e => set({ [`Option_${key}`]: e.target.value } as Partial<QuestionBankItem>)} placeholder={`Option ${key}`} className={field.replace('mt-1 ', '')} />
              {isPsychometric && form.Option_Weights && (
                <input type="number" step={1} min={1} max={5} required aria-label={`Weight of option ${key}`} value={form.Option_Weights[key]} onChange={e => set({ Option_Weights: { ...form.Option_Weights!, [key]: Number(e.target.value) } })} className="w-20 px-2 py-2 text-sm rounded-xl border border-slate-300" />
              )}
            </div>
          ))}
          {isPsychometric && (
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(form.Option_Weights)} onChange={e => set({ Option_Weights: e.target.checked ? { A: 1, B: 1, C: 1, D: 1, [form.Correct_Answer]: 5 } as QuestionBankItem['Option_Weights'] : undefined })} />
              Weigh every option from 1 to 5. 4 or 5 gives the full mark, 3 gives 0.75, 2 gives 0.5 and 1 gives 0.25.
            </label>
          )}
        </fieldset>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className={label}>Marks{isPsychometric && ' (always 1 in this assessment)'}
            <input type="number" min={0.5} step={0.5} required disabled={isPsychometric} value={form.Marks || ''} onChange={e => set({ Marks: Number(e.target.value) })} className={field} />
          </label>
          <label className={label}>Status
            <select value={form.Question_Status} onChange={e => set({ Question_Status: e.target.value as QuestionBankItem['Question_Status'] })} className={field}>
              <option value="DRAFT">Draft, not shown to candidates</option><option value="PUBLISHED">Published</option>
            </select>
          </label>
        </div>
        <label className={label}>Explanation for administrators
          <textarea rows={2} value={form.Explanation} onChange={e => set({ Explanation: e.target.value })} className={field} />
        </label>

        {error && <p role="alert" className="text-sm font-bold text-rose-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-100">Cancel</button>
          <button className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-900 text-white">Save question</button>
        </div>
      </form>
    </div>
  );
};

export const QuestionBankManager: React.FC<{ revision: number; onChange: () => void }> = ({ revision, onChange }) => {
  const [assessmentId, setAssessmentId] = useState('');
  const [setCode, setSetCode] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<{ question: QuestionBankItem; isNew: boolean } | null>(null);
  const [message, setMessage] = useState<{ text: string; errors: string[] } | null>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const questions = useMemo(() => ApiService.getQuestionBank(), [revision]);
  useEffect(() => setLimit(PAGE), [assessmentId, setCode, difficulty, status, search]);

  const term = search.trim().toLowerCase();
  const shown = questions.filter(q =>
    (!assessmentId || q.Assessment_ID === assessmentId) &&
    (!setCode || (q.Set_Code || 'SET_A') === setCode) &&
    (!difficulty || q.Difficulty_Level === difficulty) &&
    (!status || q.Question_Status === status) &&
    (!term || [q.Question_Text, q.Section_Name, q.Question_ID].some(text => text.toLowerCase().includes(term))));
  const check = assessmentId && setCode ? checkPaper(questions, assessmentId, setCode as QuestionSetCode) : null;

  const save = (question: QuestionBankItem) => {
    if (editing?.isNew) ApiService.createQuestion(question);
    else ApiService.updateQuestion(question.Question_ID, question);
    setEditing(null);
    setMessage({ text: `${question.Question_ID} saved.`, errors: [] });
    onChange();
  };

  const remove = (id: string) => {
    if (!confirm(`Delete question ${id}? Results of candidates who already answered it stay.`)) return;
    ApiService.deleteQuestion(id);
    onChange();
  };

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Allows choosing the same file again after correcting it.
    event.target.value = '';
    if (!file) return;
    const { questions: read, errors } = readQuestions(await file.text());
    const known = new Set(ApiService.getStoredQuestions().map(q => q.Question_ID));
    const replaced = read.filter(q => known.has(q.Question_ID)).length;
    if (read.length > 0 && !confirm(`Import ${read.length} questions? ${replaced} of them replace a question with the same ID.${errors.length > 0 ? ` ${errors.length} rows have mistakes and are left out.` : ''}`)) return;
    const result = read.length > 0 ? ApiService.bulkImportQuestions(read) : { imported: 0, errors: [] };
    setMessage({ text: `${result.imported} questions imported.`, errors: [...errors, ...result.errors] });
    onChange();
  };

  const exportCsv = () => downloadCsv('question_bank', [
    COLUMNS,
    ...shown.map(q => COLUMNS.map(name => {
      if (name.startsWith('Weight_')) return q.Option_Weights?.[name.slice(-1) as 'A'] ?? '';
      return (q as unknown as Record<string, unknown>)[name] ?? (name === 'Set_Code' ? 'SET_A' : '');
    }))
  ]);

  const selectStyle = 'px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white';
  const actionStyle = 'px-3 py-2 border border-slate-300 bg-white text-sm font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer';
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-black text-slate-900 mr-auto">Question bank ({questions.length})</h2>
        <label className={actionStyle}>
          <Upload className="w-4 h-4" />Import CSV
          <input type="file" accept=".csv,text/csv" onChange={importFile} className="sr-only" />
        </label>
        <button type="button" onClick={exportCsv} className={actionStyle}><Download className="w-4 h-4" />Export CSV</button>
        <button
          type="button"
          onClick={() => setEditing({ question: emptyQuestion(assessmentId || 'ASM_APTITUDE', (setCode || 'SET_A') as QuestionSetCode), isNew: true })}
          className="px-3 py-2 bg-slate-900 text-white text-sm font-bold rounded-xl inline-flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />New question
        </button>
      </div>

      {message && (
        <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <p className="font-bold">{message.text}{message.errors.length > 0 && ` ${message.errors.length} rows were left out:`}</p>
          <ul className="max-h-48 overflow-y-auto">{message.errors.map(text => <li key={text}>{text}</li>)}</ul>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input aria-label="Search questions" placeholder="Search text, section or ID" value={search} onChange={e => setSearch(e.target.value)} className={`${selectStyle} w-full pl-9`} />
        </div>
        <select aria-label="Assessment" value={assessmentId} onChange={e => setAssessmentId(e.target.value)} className={selectStyle}>
          <option value="">All assessments</option>
          {CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.shortName}</option>)}
        </select>
        <select aria-label="Set" value={setCode} onChange={e => setSetCode(e.target.value)} className={selectStyle}>
          <option value="">All sets</option>
          {ApiService.getAssessmentSets().map(s => <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>)}
        </select>
        <select aria-label="Difficulty" value={difficulty} onChange={e => setDifficulty(e.target.value)} className={selectStyle}>
          <option value="">All difficulties</option>
          <option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="DIFFICULT">Difficult</option>
        </select>
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={selectStyle}>
          <option value="">Published and drafts</option>
          <option value="PUBLISHED">Published</option><option value="DRAFT">Drafts</option>
        </select>
      </div>

      {check && (check.problems.length > 0 || check.warnings.length > 0) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <div>{[...check.problems, ...check.warnings].map(text => <p key={text}>{text}</p>)}</div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
        <p className="px-5 py-3 text-sm text-slate-600">{shown.length} questions. The administrator order of the options is shown; candidates see their own order.</p>
        {shown.slice(0, limit).map(q => (
          <article key={q.Question_ID} className="p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs text-slate-600">
                <b className="text-slate-900">{q.Question_ID}</b>, {formatSetLabel(q.Set_Code)}, {q.Section_Name}, {q.Difficulty_Level.toLowerCase()}, {q.Marks} {q.Marks === 1 ? 'mark' : 'marks'}
                {q.Question_Status === 'DRAFT' && <span className="ml-2 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">Draft</span>}
              </p>
              <div className="flex gap-1 flex-shrink-0">
                <button type="button" aria-label={`Edit ${q.Question_ID}`} onClick={() => setEditing({ question: q, isNew: false })} className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"><Edit className="w-4 h-4" /></button>
                <button type="button" aria-label={`Delete ${q.Question_ID}`} onClick={() => remove(q.Question_ID)} className="p-2 rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-800"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
            <p className="text-sm font-bold text-slate-900">{q.Question_Text}</p>
            <ul className="grid sm:grid-cols-2 gap-2 text-sm">
              {KEYS.map(key => (
                <li key={key} className={`px-3 py-2 rounded-xl border ${q.Correct_Answer === key ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-bold' : 'border-slate-200 text-slate-700'}`}>
                  {key}. {q[`Option_${key}`]}{q.Option_Weights && <span className="font-normal text-xs"> (weight {q.Option_Weights[key]})</span>}
                </li>
              ))}
            </ul>
            {q.Explanation && <p className="text-xs text-slate-600"><b>Explanation:</b> {q.Explanation}</p>}
          </article>
        ))}
        {shown.length === 0 && <p className="p-10 text-center text-sm text-slate-600">No questions match.</p>}
        {shown.length > limit && (
          <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full py-3 text-sm font-bold text-blue-800">Show more ({shown.length - limit} left)</button>
        )}
      </div>

      {editing && <QuestionEditor start={editing.question} isNew={editing.isNew} onSave={save} onClose={() => setEditing(null)} />}
    </div>
  );
};
