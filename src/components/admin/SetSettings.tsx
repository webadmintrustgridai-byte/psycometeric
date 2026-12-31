import React, { useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AutomationService, useAutomation } from '../../services/automationService';
import { AssessmentSet, CONSOLIDATED_ASSESSMENTS, DifficultyLevel } from '../../types';
import { formatMoment } from '../../utils/attempts';
import { configProblems, PaperConfig, readConfig } from '../../utils/setConfig';
import { Dialog, Feedback, Notice, ui } from './ui';

/** The settings of the three papers of one set, and its kept versions. */
export const SetSettings: React.FC<{ set: AssessmentSet; onClose: () => void; onChange: () => void }> = ({ set, onClose, onChange }) => {
  const [name, setName] = useState(set.Set_Name);
  const [from, setFrom] = useState(set.Available_From || '');
  const [to, setTo] = useState(set.Available_To || '');
  const [config, setConfig] = useState(() => readConfig(set));
  const [note, setNote] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const { versions } = useAutomation();
  const own = versions.filter(v => v.Set_Code === set.Set_Code);
  const bank = ApiService.getQuestionBank('ALL', set.Set_Code).filter(q => q.Question_Status === 'PUBLISHED');
  const change = (id: string, changes: Partial<PaperConfig>) => setConfig(all => ({ ...all, [id]: { ...all[id], ...changes } }));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const problems = CONSOLIDATED_ASSESSMENTS.flatMap(a =>
      configProblems(bank.filter(q => q.Assessment_ID === a.assessmentId), config[a.assessmentId])
        .map(text => `${a.shortName}: ${text}`));
    if (from && to && to < from) problems.push('The last day must not be before the first day.');
    if (problems.length > 0) return setFeedback({ text: problems.join('\n'), isError: true });
    ApiService.updateAssessmentSet(set.Set_ID, { Set_Name: name.trim(), Available_From: from, Available_To: to, Config_JSON: JSON.stringify(config) });
    setFeedback({ text: 'Settings saved. They apply to every assessment that has not started yet.' });
    onChange();
  };

  const keepVersion = async () => {
    setIsBusy(true);
    try {
      const version = await AutomationService.saveVersion(set.Set_Code, note.trim());
      setNote('');
      setFeedback({ text: `Version ${version} kept with its questions, answer key and settings.` });
      onChange();
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
    }
    setIsBusy(false);
  };

  /** What changed in the questions since a version was kept. */
  const compare = (questions: { id: string; key: string }[]) => {
    const before = new Map(questions.map(q => [q.id, q.key]));
    const added = bank.filter(q => !before.has(q.Question_ID)).length;
    const removed = questions.filter(q => !bank.some(b => b.Question_ID === q.id)).length;
    const keys = bank.filter(q => before.has(q.Question_ID) && before.get(q.Question_ID) !== q.Correct_Answer).length;
    return added + removed + keys === 0 ? 'Same questions as now' : `Since then: ${added} added, ${removed} removed, ${keys} answer keys changed`;
  };

  return (
    <Dialog title={`Settings of ${set.Set_Name}`} onClose={onClose} wide>
      <Notice feedback={feedback} />
      <form onSubmit={save} className="space-y-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className={ui.label}>Set name<input required value={name} onChange={e => setName(e.target.value)} className={ui.input} /></label>
          <label className={ui.label}>Available from<input type="date" value={from} onChange={e => setFrom(e.target.value)} className={ui.input} /></label>
          <label className={ui.label}>Available until<input type="date" value={to} onChange={e => setTo(e.target.value)} className={ui.input} /></label>
        </div>
        {CONSOLIDATED_ASSESSMENTS.map(a => {
          const paper = config[a.assessmentId];
          const questions = bank.filter(q => q.Assessment_ID === a.assessmentId);
          const sections = [...new Set(questions.map(q => q.Section_Name))].sort();
          const isPsychometric = a.assessmentId === 'ASM_EI_SITUATIONAL';
          return (
            <fieldset key={a.assessmentId} className="border border-slate-200 rounded-xl p-4 space-y-3">
              <legend className="px-1 text-sm font-black text-slate-900">{a.shortName} <span className="font-normal text-slate-600">({questions.length} questions in the bank)</span></legend>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <label className={ui.label}>Questions<input type="number" min={1} max={200} placeholder="All" value={paper.questionCount ?? ''} onChange={e => change(a.assessmentId, { questionCount: Number(e.target.value) || null })} className={ui.input} /></label>
                <label className={ui.label}>Minutes<input type="number" min={1} max={300} required value={paper.durationMinutes || ''} onChange={e => change(a.assessmentId, { durationMinutes: Number(e.target.value) })} className={ui.input} /></label>
                <label className={ui.label}>Difficulty
                  <select value={paper.difficulty} onChange={e => change(a.assessmentId, { difficulty: e.target.value as DifficultyLevel | 'ANY' })} className={ui.input}>
                    <option value="ANY">All</option><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="DIFFICULT">Difficult</option>
                  </select>
                </label>
                {isPsychometric
                  ? <p className="col-span-2 text-xs text-slate-600 self-end pb-2">One mark per question from the option scores. There is no pass mark.</p>
                  : <>
                      <label className={ui.label}>Marks per question<input type="number" min={0.5} max={100} step={0.5} required value={paper.marksPerQuestion || ''} onChange={e => change(a.assessmentId, { marksPerQuestion: Number(e.target.value) })} className={ui.input} /></label>
                      <label className={ui.label}>Pass mark in %<input type="number" min={0} max={100} placeholder="None" value={paper.passPercent ?? ''} onChange={e => change(a.assessmentId, { passPercent: e.target.value === '' ? null : Number(e.target.value) })} className={ui.input} /></label>
                    </>}
              </div>
              {sections.length > 1 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span className="text-xs font-bold text-slate-700">Categories</span>
                  {sections.map(section => (
                    <label key={section} className="text-xs inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={paper.categories.length === 0 || paper.categories.includes(section)}
                        onChange={e => {
                          const now = paper.categories.length === 0 ? sections : paper.categories;
                          const next = e.target.checked ? [...now, section] : now.filter(s => s !== section);
                          if (next.length > 0) change(a.assessmentId, { categories: next.length === sections.length ? [] : next });
                        }}
                      />{section}
                    </label>
                  ))}
                </div>
              )}
              <label className="text-sm inline-flex items-center gap-2"><input type="checkbox" checked={paper.randomize} onChange={e => change(a.assessmentId, { randomize: e.target.checked })} />Mix the questions for each candidate</label>
            </fieldset>
          );
        })}
        <p className="text-xs text-slate-600">With fewer questions than the bank holds and mixing on, candidates receive different questions.</p>
        <button className={ui.primary}>Save settings</button>
      </form>

      <section className="border-t border-slate-200 pt-4 space-y-3">
        <h4 className="font-black text-slate-900">Versions</h4>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Note for this version" value={note} onChange={e => setNote(e.target.value)} placeholder="Note, for example: used for campus drive" className={`${ui.select} flex-1`} />
          <button type="button" disabled={isBusy} onClick={() => void keepVersion()} className={ui.button}>Keep the current version</button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {own.map(v => <li key={v.Version_ID} className="py-2"><b>Version {v.Version}</b>, {formatMoment(v.Saved_At)}, {v.Questions.length} questions. {v.Note}<span className="block text-xs text-slate-600">{compare(v.Questions)}</span></li>)}
          {own.length === 0 && <li className="py-2 text-slate-600">No version kept yet.</li>}
        </ul>
      </section>
    </Dialog>
  );
};
