import React, { useEffect, useState } from 'react';
import { AgentTasks, GenerateForm } from '../../services/agentTasks';
import { ApiService } from '../../services/apiService';
import { AutomationService, DraftQuestion, QuestionDraft, useAutomation } from '../../services/automationService';
import { CONSOLIDATED_ASSESSMENTS, formatSetLabel, QuestionSetCode } from '../../types';
import { assessmentName, formatMoment } from '../../utils/attempts';
import { reviewQuestion } from '../../utils/questionReview';
import { Badge, Dialog, Feedback, Notice, ui } from './ui';
import { AlertTriangle, CheckCircle2, Edit, RefreshCw, Sparkles, XCircle } from 'lucide-react';

const KEYS = ['A', 'B', 'C', 'D'] as const;
const start: GenerateForm = {
  assessmentId: 'ASM_APTITUDE', setCode: 'SET_A', topic: '', difficulty: 'MEDIUM', count: 5, format: 'MCQ', marks: 1, language: 'English', secondsPerQuestion: 60, instructions: ''
};
const isPsychometric = (q: { Assessment_ID: string }) => q.Assessment_ID === 'ASM_EI_SITUATIONAL';

const DraftEditor: React.FC<{ draft: QuestionDraft; onSave: (question: DraftQuestion) => Promise<void>; onClose: () => void }> = ({ draft, onSave, onClose }) => {
  const [form, setForm] = useState(draft.Question);
  const [isBusy, setIsBusy] = useState(false);
  const set = (changes: Partial<DraftQuestion>) => setForm(current => ({ ...current, ...changes }));
  return (
    <Dialog title="Edit draft" onClose={onClose} wide>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); setIsBusy(true); void onSave(form).finally(() => setIsBusy(false)); }}>
        {form.Passage_Text !== undefined && <label className={ui.label}>Passage<textarea rows={6} value={form.Passage_Text} onChange={e => set({ Passage_Text: e.target.value })} className={ui.input} /></label>}
        <label className={ui.label}>Question<textarea required rows={3} value={form.Question_Text} onChange={e => set({ Question_Text: e.target.value })} className={ui.input} /></label>
        {KEYS.map(key => (
          <div key={key} className="flex items-end gap-2">
            <label className={`${ui.label} flex-1`}>Option {key}<input required value={form[`Option_${key}`]} onChange={e => set({ [`Option_${key}`]: e.target.value })} className={ui.input} /></label>
            {isPsychometric(form) && <label className={`${ui.label} w-20`}>Score<input type="number" min={1} max={5} required value={form.Option_Weights?.[key] ?? ''} onChange={e => set({ Option_Weights: { A: 1, B: 1, C: 1, D: 1, ...form.Option_Weights, [key]: Number(e.target.value) } })} className={ui.input} /></label>}
          </div>
        ))}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <label className={ui.label}>Correct answer<select value={form.Correct_Answer} onChange={e => set({ Correct_Answer: e.target.value as DraftQuestion['Correct_Answer'] })} className={ui.input}><option value="">Choose</option>{KEYS.map(key => <option key={key}>{key}</option>)}</select></label>
          <label className={ui.label}>Difficulty<select value={form.Difficulty_Level} onChange={e => set({ Difficulty_Level: e.target.value as DraftQuestion['Difficulty_Level'] })} className={ui.input}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="DIFFICULT">Difficult</option></select></label>
          <label className={ui.label}>Section<input required value={form.Section_Name} onChange={e => set({ Section_Name: e.target.value })} className={ui.input} /></label>
          <label className={ui.label}>Topic tags<input value={form.Topic_Tags || ''} onChange={e => set({ Topic_Tags: e.target.value })} className={ui.input} /></label>
          <label className={ui.label}>Set<select value={form.Set_Code} onChange={e => set({ Set_Code: e.target.value as QuestionSetCode })} className={ui.input}>{ApiService.getAssessmentSets().map(s => <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>)}</select></label>
        </div>
        <label className={ui.label}>Explanation<textarea required rows={2} value={form.Explanation} onChange={e => set({ Explanation: e.target.value })} className={ui.input} /></label>
        <button disabled={isBusy} className={ui.primary}>Save draft</button>
      </form>
    </Dialog>
  );
};

/** Writes draft questions with AI. A person checks, edits and approves them before candidates see them. */
export const AiQuestions: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const state = useAutomation();
  const [form, setForm] = useState(start);
  const [view, setView] = useState<QuestionDraft['Status']>('DRAFT');
  const [chosen, setChosen] = useState<string[]>([]);
  const [expert, setExpert] = useState('');
  const [editing, setEditing] = useState<QuestionDraft | null>(null);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  useEffect(() => { void AutomationService.load(); }, []);

  const set = (changes: Partial<GenerateForm>) => setForm(current => ({ ...current, ...changes }));
  const drafts = state.drafts.filter(d => d.Status === view);
  const selected = drafts.filter(d => chosen.includes(d.Draft_ID));
  const needsExpert = selected.some(d => isPsychometric(d.Question));
  const sections = [...new Set(ApiService.getQuestionBank(form.assessmentId).map(q => q.Section_Name))];

  const work = async (label: string, action: () => Promise<Feedback>) => {
    setBusy(label);
    setFeedback(null);
    try {
      setFeedback(await action());
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
    setBusy('');
  };

  const generate = (event: React.FormEvent) => {
    event.preventDefault();
    void work('Writing questions…', async () => {
      const made = await AgentTasks.generateDrafts({ ...form, topic: form.topic.trim() }, done => setBusy(`${done} of ${form.count} written…`));
      setView('DRAFT');
      const withProblems = made.filter(d => d.Check.problems.length > 0).length;
      return { text: `${made.length} drafts are ready to check.${withProblems > 0 ? ` ${withProblems} have a problem that must be solved first.` : ''} Candidates do not see them yet.` };
    });
  };

  const again = (draft: QuestionDraft) => void work('Writing a new question…', async () => {
    const q = draft.Question;
    await AgentTasks.generateDrafts({
      assessmentId: q.Assessment_ID, setCode: q.Set_Code || 'SET_A', topic: q.Section_Name, difficulty: q.Difficulty_Level, count: 1, format: q.Passage_Text ? 'PASSAGE' : 'MCQ',
      marks: q.Marks || 1, language: q.Language || 'English', secondsPerQuestion: q.Estimated_Seconds || 60, instructions: form.instructions
    }, () => {}, draft);
    return { text: 'The draft was replaced with a new question.' };
  });

  const decide = (decision: 'APPROVED' | 'REJECTED') => void work('Saving…', async () => {
    const results = await AutomationService.reviewDrafts(selected.map(d => d.Draft_ID), decision, { expertReviewer: expert.trim() });
    const ok = results.filter(r => r.status === decision).length;
    const refused = results.filter(r => r.status !== decision);
    setChosen(refused.map(r => r.draftId));
    onChange();
    return {
      text: [`${ok} ${decision === 'APPROVED' ? 'approved and added to the question bank' : 'rejected'}.`, ...refused.map(r => `${state.drafts.find(d => d.Draft_ID === r.draftId)?.Question.Question_Text.slice(0, 60)}…: ${r.message}`)].join('\n'),
      isError: refused.length > 0
    };
  });

  const saveEdit = async (draft: QuestionDraft, question: DraftQuestion) => {
    const others = [
      ...ApiService.getQuestionBank().filter(q => q.Question_Status !== 'ARCHIVED').map(q => ({ id: q.Question_ID, text: q.Question_Text })),
      ...state.drafts.filter(d => d.Status === 'DRAFT' && d.Draft_ID !== draft.Draft_ID).map(d => ({ id: `draft ${d.Draft_ID}`, text: d.Question.Question_Text }))
    ];
    await work('Saving…', async () => {
      // The AI check belonged to the earlier text.
      await AutomationService.saveDrafts([{ ...draft, Question: question, Check: reviewQuestion(question, others) }]);
      await AutomationService.load();
      return { text: 'Draft saved.' };
    });
    setEditing(null);
  };

  return (
    <div className="space-y-5">
      {state.problem && <Notice feedback={{ text: state.problem, isError: true }} />}
      {state.isLoaded && !state.ai.isReady && <Notice feedback={{ text: state.ai.problem, isError: true }} />}
      {state.ai.provider === 'mock' && <Notice feedback={{ text: 'Sample mode: the questions come from a fixed sample, not from an AI service.' }} />}
      <Notice feedback={feedback} />
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <form onSubmit={generate} className={`${ui.card} space-y-3`}>
          <h2 className="font-black text-slate-900 flex items-center gap-2"><Sparkles className="w-5 h-5 text-blue-700" />Write questions with AI</h2>
          <label className={ui.label}>Assessment
            <select value={form.assessmentId} onChange={e => set({ assessmentId: e.target.value, format: 'MCQ', topic: '' })} className={ui.input}>
              {CONSOLIDATED_ASSESSMENTS.map(a => <option key={a.assessmentId} value={a.assessmentId}>{a.shortName}</option>)}
            </select>
          </label>
          <label className={ui.label}>Topic
            <input required maxLength={120} list="ai-topics" value={form.topic} onChange={e => set({ topic: e.target.value })} placeholder="For example: percentages" className={ui.input} />
            <datalist id="ai-topics">{sections.map(name => <option key={name} value={name} />)}</datalist>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={ui.label}>Difficulty<select value={form.difficulty} onChange={e => set({ difficulty: e.target.value })} className={ui.input}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="DIFFICULT">Difficult</option></select></label>
            <label className={ui.label}>Number of questions<input type="number" min={1} max={30} required value={form.count || ''} onChange={e => set({ count: Number(e.target.value) })} className={ui.input} /></label>
            <label className={ui.label}>Format
              <select value={form.format} disabled={form.assessmentId === 'ASM_EI_SITUATIONAL'} onChange={e => set({ format: e.target.value })} className={ui.input}>
                {form.assessmentId === 'ASM_EI_SITUATIONAL' ? <option value="MCQ">Situation</option> : <><option value="MCQ">Multiple choice</option>{form.assessmentId === 'ASM_COMPREHENSION' && <option value="PASSAGE">Passage with questions</option>}</>}
              </select>
            </label>
            <label className={ui.label}>Marks per question<input type="number" min={0.5} max={100} step={0.5} required value={form.marks || ''} onChange={e => set({ marks: Number(e.target.value) })} className={ui.input} /></label>
            <label className={ui.label}>Language<input required maxLength={40} value={form.language} onChange={e => set({ language: e.target.value })} className={ui.input} /></label>
            <label className={ui.label}>Seconds per question<input type="number" min={15} max={600} required value={form.secondsPerQuestion || ''} onChange={e => set({ secondsPerQuestion: Number(e.target.value) })} className={ui.input} /></label>
          </div>
          <label className={ui.label}>For this set
            <select value={form.setCode} onChange={e => set({ setCode: e.target.value as QuestionSetCode })} className={ui.input}>{ApiService.getAssessmentSets().map(s => <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>)}</select>
          </label>
          <label className={ui.label}>Extra instructions<textarea rows={3} maxLength={600} value={form.instructions} onChange={e => set({ instructions: e.target.value })} placeholder="Optional. Do not enter names or personal data." className={ui.input} /></label>
          <button disabled={Boolean(busy) || !state.ai.isReady} className={`${ui.primary} w-full`}>{busy || 'Write drafts'}</button>
        </form>

        <section className={`${ui.card} xl:col-span-2 space-y-4`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-black text-slate-900 mr-auto">Drafts</h2>
            {(['DRAFT', 'APPROVED', 'REJECTED'] as const).map(status => (
              <button key={status} type="button" aria-pressed={view === status} onClick={() => { setView(status); setChosen([]); }} className={view === status ? ui.primary : ui.button}>
                {status === 'DRAFT' ? 'To check' : status === 'APPROVED' ? 'Approved' : 'Rejected'} ({state.drafts.filter(d => d.Status === status).length})
              </button>
            ))}
          </div>
          {view === 'DRAFT' && drafts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label className="text-sm inline-flex items-center gap-2 mr-auto"><input type="checkbox" checked={selected.length === drafts.length} onChange={() => setChosen(selected.length === drafts.length ? [] : drafts.map(d => d.Draft_ID))} />{selected.length} chosen</label>
              <button type="button" disabled={selected.length === 0 || Boolean(busy) || !state.ai.isReady} onClick={() => void work('Checking answers…', async () => { const doubts = await AgentTasks.validateDrafts(selected); return { text: doubts > 0 ? `The AI check has doubts about ${doubts}. Look at them before you approve.` : 'The AI check reached the same answers.' }; })} className={ui.button}>Check answers with AI</button>
              <button type="button" disabled={selected.length === 0 || Boolean(busy)} onClick={() => decide('REJECTED')} className={ui.button}>Reject</button>
              <button type="button" disabled={selected.length === 0 || Boolean(busy) || (needsExpert && expert.trim().length < 3)} onClick={() => decide('APPROVED')} className={ui.primary}>Approve</button>
              {needsExpert && (
                <label className={`${ui.label} w-full`}>Name of the qualified professional who validated these psychometric questions and scores
                  <input value={expert} onChange={e => setExpert(e.target.value)} className={ui.input} />
                </label>
              )}
            </div>
          )}
          <ul className="space-y-3">
            {drafts.slice(0, 60).map(draft => {
              const q = draft.Question;
              const { problems, warnings, ai } = draft.Check;
              const doubt = ai && (ai.issue || ai.answer !== q.Correct_Answer);
              return (
                <li key={draft.Draft_ID} className="border border-slate-200 rounded-xl p-4 text-sm flex gap-3">
                  {view === 'DRAFT' && <input type="checkbox" className="mt-1" aria-label="Choose this draft" checked={chosen.includes(draft.Draft_ID)} onChange={() => setChosen(ids => (ids.includes(draft.Draft_ID) ? ids.filter(id => id !== draft.Draft_ID) : [...ids, draft.Draft_ID]))} />}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap gap-1.5"><Badge>{assessmentName(q.Assessment_ID)}</Badge><Badge>{formatSetLabel(q.Set_Code)}</Badge><Badge>{q.Difficulty_Level.toLowerCase()}</Badge><Badge>{q.Topic_Tags}</Badge></div>
                    {q.Passage_Text && <details className="text-slate-700"><summary className="cursor-pointer font-bold">Passage</summary>{q.Passage_Text}</details>}
                    <p className="font-bold text-slate-900 whitespace-pre-line">{q.Question_Text}</p>
                    <ol className="grid sm:grid-cols-2 gap-x-4 gap-y-1">
                      {KEYS.map(key => <li key={key} className={key === q.Correct_Answer ? 'font-bold text-emerald-900' : 'text-slate-700'}>{key}. {q[`Option_${key}`]}{key === q.Correct_Answer && ' (correct)'}{q.Option_Weights && ` [score ${q.Option_Weights[key]}]`}</li>)}
                    </ol>
                    <p className="text-slate-600">{q.Explanation}</p>
                    {problems.map(text => <p key={text} className="flex gap-1.5 text-rose-800"><XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />{text}</p>)}
                    {warnings.map(text => <p key={text} className="flex gap-1.5 text-amber-900"><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />{text}</p>)}
                    {ai && <p className={`flex gap-1.5 ${doubt ? 'text-amber-900' : 'text-emerald-900'}`}>{doubt ? <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />}AI check: {ai.answer === q.Correct_Answer ? 'same answer' : `chose ${ai.answer || 'no answer'}`}{ai.issue && `. ${ai.issue}`}</p>}
                    {view !== 'DRAFT' && <p className="text-xs text-slate-600">{draft.Reviewed_By}, {formatMoment(draft.Reviewed_At)}{draft.Question_ID && `, ${draft.Question_ID}`}{draft.Expert_Reviewer && `, validated by ${draft.Expert_Reviewer}`}</p>}
                  </div>
                  {view === 'DRAFT' && (
                    <div className="flex flex-col gap-1">
                      <button type="button" disabled={Boolean(busy)} onClick={() => setEditing(draft)} title="Edit" aria-label="Edit draft" className="p-1.5 text-slate-700"><Edit className="w-4 h-4" /></button>
                      <button type="button" disabled={Boolean(busy) || !state.ai.isReady} onClick={() => again(draft)} title="Write a different question" aria-label="Write a different question" className="p-1.5 text-slate-700"><RefreshCw className="w-4 h-4" /></button>
                    </div>
                  )}
                </li>
              );
            })}
            {drafts.length === 0 && <li className="p-10 text-center text-sm text-slate-600">{state.isLoaded ? 'Nothing here.' : 'Loading…'}</li>}
          </ul>
        </section>
      </div>
      {editing && <DraftEditor draft={editing} onClose={() => setEditing(null)} onSave={question => saveEdit(editing, question)} />}
    </div>
  );
};
