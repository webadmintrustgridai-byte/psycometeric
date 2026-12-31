import React, { useEffect, useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AutomationService } from '../../services/automationService';
import { AssessmentSet, QuestionSetCode } from '../../types';
import { checkSet } from '../../utils/questionChecks';
import { readConfig, selectPaper } from '../../utils/setConfig';
import { SetSettings } from './SetSettings';
import { AlertTriangle, CheckCircle2, Settings2, XCircle } from 'lucide-react';

export const AssessmentSets: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<AssessmentSet | null>(null);
  useEffect(() => { void AutomationService.load(); }, []);
  const sets = ApiService.getAssessmentSets();
  const questions = ApiService.getQuestionBank();

  const createSet = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const typed = code.trim().toUpperCase();
      ApiService.createAssessmentSet({
        Set_Code: (typed.startsWith('SET_') ? typed : `SET_${typed}`) as QuestionSetCode,
        Set_Name: name.trim(),
        Description: 'Assessment package',
        Status: 'ACTIVE'
      });
      setName('');
      setCode('');
      setMessage('Set created. Add its questions in the Question Bank before you give it to a batch.');
      onChange();
    } catch (error: any) {
      setMessage(error.message);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <form onSubmit={createSet} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <h2 className="font-black text-slate-900">Create a set</h2>
        {message && <p role="status" className="text-sm text-blue-900">{message}</p>}
        <label className="block text-xs font-bold text-slate-700">Set name
          <input required value={name} onChange={e => setName(e.target.value)} placeholder="Set D" className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal" />
        </label>
        <label className="block text-xs font-bold text-slate-700">Set code
          <input required pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" value={code} onChange={e => setCode(e.target.value)} placeholder="D" className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal" />
        </label>
        <button className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">Create set</button>
      </form>

      <div className="lg:col-span-2 space-y-4">
        {sets.map(set => {
          const papers = checkSet(questions, set.Set_Code);
          const isActive = set.Status === 'ACTIVE';
          const config = readConfig(set);
          const asked = (id: string) => selectPaper(questions.filter(q => q.Assessment_ID === id && (q.Set_Code || 'SET_A') === set.Set_Code && q.Question_Status === 'PUBLISHED'), config[id]).length;
          return (
            <section key={set.Set_ID} className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-black text-slate-900">{set.Set_Name}</h3>
                  <p className="text-xs text-slate-600">{papers.reduce((total, p) => total + p.count, 0)} questions, {isActive ? 'can be given to new batches' : 'hidden when creating batches'}</p>
                  <p className="text-xs text-slate-600">
                    {set.Available_From || set.Available_To ? `Available ${set.Available_From || 'any date'} to ${set.Available_To || 'any date'}` : 'Available on any date'}{(set.Version || 1) > 1 ? `, version ${set.Version}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => setOpen(set)} className="ml-auto px-3 py-2 rounded-lg text-xs font-bold border border-slate-300 inline-flex items-center gap-1.5"><Settings2 className="w-4 h-4" />Settings</button>
                <button
                  type="button"
                  onClick={() => { ApiService.updateAssessmentSet(set.Set_ID, { Status: isActive ? 'INACTIVE' : 'ACTIVE' }); onChange(); }}
                  className="px-3 py-2 rounded-lg text-xs font-bold border border-slate-300"
                >
                  {isActive ? 'Deactivate' : 'Activate'}
                </button>
              </div>
              <ul className="mt-4 divide-y divide-slate-100">
                {papers.map(paper => (
                  <li key={paper.assessmentId} className="py-3 flex gap-3">
                    {paper.problems.length > 0
                      ? <XCircle className="w-5 h-5 text-rose-700 flex-shrink-0" aria-label="Problem" />
                      : paper.warnings.length > 0
                        ? <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" aria-label="Warning" />
                        : <CheckCircle2 className="w-5 h-5 text-emerald-700 flex-shrink-0" aria-label="No problems found" />}
                    <div className="text-sm">
                      <p className="font-bold text-slate-900">{paper.assessmentName} <span className="font-normal text-slate-600">({paper.count} questions)</span></p>
                      <p className="text-xs text-slate-600">
                        A candidate gets {asked(paper.assessmentId)} questions in {config[paper.assessmentId].durationMinutes} minutes{config[paper.assessmentId].randomize ? ', mixed' : ''}{config[paper.assessmentId].passPercent !== null ? `, pass mark ${config[paper.assessmentId].passPercent}%` : ''}
                      </p>
                      {paper.problems.map(text => <p key={text} className="text-rose-800">{text}</p>)}
                      {paper.warnings.map(text => <p key={text} className="text-slate-700">{text}</p>)}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {open && <SetSettings set={open} onClose={() => setOpen(null)} onChange={onChange} />}
    </div>
  );
};
