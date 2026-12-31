import React, { useState } from 'react';
import { ApiService, batchWindow, indiaToday, windowText } from '../../services/apiService';
import { AssessmentBatch, BatchCandidate, CONSOLIDATED_ASSESSMENTS, formatSetLabel, QuestionSetCode } from '../../types';
import { currentAttempt, isFinished } from '../../utils/attempts';
import { checkSet } from '../../utils/questionChecks';
import { downloadCsv } from '../../utils/csv';
import { isDeactivated } from '../../utils/progress';
import { AlertTriangle, Copy, Download, Lock, Plus, Unlock, UserMinus, UserPlus, Users } from 'lucide-react';

const input = 'mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal bg-white';
const label = 'block text-xs font-bold text-slate-700';
const button = 'inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800 disabled:text-slate-400';

type BatchForm = Pick<AssessmentBatch, 'Batch_Name' | 'Laboratory_Name' | 'Maximum_Capacity' | 'Set_Code' | 'Assessment_Date' | 'Start_Time' | 'End_Date' | 'End_Time'>;

const emptyForm = (): BatchForm => ({
  Batch_Name: '', Laboratory_Name: '', Maximum_Capacity: 20, Set_Code: 'SET_A', Assessment_Date: indiaToday(), Start_Time: '09:00', End_Date: indiaToday(), End_Time: '12:00'
});

/** The assessments of a set that candidates could not answer meaningfully. */
const problemsOf = (setCode: QuestionSetCode): string[] =>
  checkSet(ApiService.getQuestionBank(), setCode).filter(p => p.problems.length > 0).map(p => `${p.assessmentName}: ${p.problems[0]}`);

const BatchFields: React.FC<{ form: BatchForm; onChange: (form: BatchForm) => void }> = ({ form, onChange }) => {
  const set = (changes: Partial<BatchForm>) => onChange({ ...form, ...changes });
  const problems = problemsOf(form.Set_Code);
  const totalMinutes = Object.values(ApiService.getSetConfig(form.Set_Code)).reduce((sum, paper) => sum + paper.durationMinutes, 0);
  const { opens, closes } = batchWindow(form);
  const windowMinutes = Math.round((closes - opens) / 60_000);
  const chosenSet = ApiService.getAssessmentSets().find(s => s.Set_Code === form.Set_Code);
  const isOutside = (chosenSet?.Available_From && form.Assessment_Date < chosenSet.Available_From) ||
    (chosenSet?.Available_To && (form.End_Date || form.Assessment_Date) > chosenSet.Available_To);
  return (
    <>
      <label className={label}>Batch name
        <input required value={form.Batch_Name} onChange={e => set({ Batch_Name: e.target.value })} className={input} />
      </label>
      <label className={label}>Laboratory
        <input required value={form.Laboratory_Name} onChange={e => set({ Laboratory_Name: e.target.value })} className={input} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>Capacity
          <input type="number" min={1} required value={form.Maximum_Capacity || ''} onChange={e => set({ Maximum_Capacity: Number(e.target.value) })} className={input} />
        </label>
        <label className={label}>Set
          <select value={form.Set_Code} onChange={e => set({ Set_Code: e.target.value as QuestionSetCode })} className={input}>
            {ApiService.getAssessmentSets().filter(s => s.Status === 'ACTIVE' || s.Set_Code === form.Set_Code).map(s => (
              <option key={s.Set_ID} value={s.Set_Code}>{s.Set_Name}</option>
            ))}
          </select>
        </label>
      </div>
      {problems.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
          <p className="font-bold flex gap-1.5"><AlertTriangle className="w-4 h-4 flex-shrink-0" />{formatSetLabel(form.Set_Code)} is not ready for a real assessment</p>
          {problems.map(text => <p key={text}>{text}</p>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>First day
          <input
            type="date" required value={form.Assessment_Date} className={input}
            // A batch of one day stays a batch of one day.
            onChange={e => set({ Assessment_Date: e.target.value, ...((form.End_Date || form.Assessment_Date) === form.Assessment_Date || (form.End_Date || '') < e.target.value ? { End_Date: e.target.value } : {}) })}
          />
        </label>
        <label className={label}>Last day
          <input type="date" required min={form.Assessment_Date} value={form.End_Date || form.Assessment_Date} onChange={e => set({ End_Date: e.target.value })} className={input} />
        </label>
        <label className={label}>Opens on the first day
          <input type="time" required value={form.Start_Time} onChange={e => set({ Start_Time: e.target.value })} className={input} />
        </label>
        <label className={label}>Closes on the last day
          <input type="time" required value={form.End_Time} onChange={e => set({ End_Time: e.target.value })} className={input} />
        </label>
      </div>
      {isOutside && <p className="text-xs text-rose-800 font-bold">{chosenSet!.Set_Name} is available from {chosenSet!.Available_From || 'any date'} until {chosenSet!.Available_To || 'any date'}.</p>}
      {windowMinutes > 0 && windowMinutes < totalMinutes && (
        <p className="text-xs text-amber-900">The three assessments need {totalMinutes} minutes, but this window is {windowMinutes} minutes long. A test that has started may run past the closing time.</p>
      )}
    </>
  );
};

export const BatchManagement: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const batches = ApiService.getBatches();
  const candidates = ApiService.getCandidates();
  const members = ApiService.getBatchCandidates();
  const [batchId, setBatchId] = useState('');
  const [form, setForm] = useState<BatchForm>(emptyForm);
  const [editing, setEditing] = useState<BatchForm | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [pasted, setPasted] = useState<string | null>(null);
  const [movesOthers, setMovesOthers] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  const batch = batches.find(b => b.Batch_ID === batchId) || batches[batches.length - 1];
  const rows = batch ? members.filter(row => row.Batch_ID === batch.Batch_ID) : [];
  const candidateOf = (id: string) => candidates.find(c => c.Candidate_ID === id);
  const assigned = new Set(members.map(row => row.Candidate_ID));
  const batchNameOf = new Map(members.map(row => [row.Candidate_ID, batches.find(b => b.Batch_ID === row.Batch_ID)?.Batch_Name || row.Batch_ID] as const));
  const inThisBatch = new Set(rows.map(row => row.Candidate_ID));
  const free = candidates.filter(c =>
    !(movesOthers ? inThisBatch : assigned).has(c.Candidate_ID) && c.Registration_Status !== 'REJECTED' && !isDeactivated(c));
  const term = search.trim().toLowerCase();
  const matches = free.filter(c =>
    !term || [c.Full_Name, c.Candidate_ID, c.Primary_Email, c.College_Name, c.Department, c.College_ID_Number].some(v => String(v || '').toLowerCase().includes(term)));
  const room = batch ? batch.Maximum_Capacity - rows.length : 0;

  /** Runs a change and shows either the result or why it was not possible. */
  const run = (action: () => string) => {
    try {
      setFeedback({ text: action() });
      onChange();
      return true;
    } catch (error: any) {
      setFeedback({ text: error.message, isError: true });
      return false;
    }
  };

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (problemsOf(form.Set_Code).length > 0 && !confirm(`${formatSetLabel(form.Set_Code)} has problems that make its results unusable. Create the batch anyway?`)) return;
    run(() => {
      const created = ApiService.createBatch({ ...form, Batch_Name: form.Batch_Name.trim(), Laboratory_Name: form.Laboratory_Name.trim(), Status: 'ACTIVE' });
      setBatchId(created.Batch_ID);
      setForm({ ...form, Batch_Name: '' });
      return `${created.Batch_Name} created. Now add its candidates.`;
    });
  };

  const saveChanges = (event: React.FormEvent) => {
    event.preventDefault();
    if (!batch || !editing) return;
    const hasStarted = editing.Set_Code !== batch.Set_Code &&
      ApiService.getAttempts().some(a => a.Attempt_Status !== 'SCHEDULED' && rows.some(row => row.Candidate_ID === a.Candidate_ID));
    if (hasStarted && !confirm('Some candidates of this batch have already taken a test with the current set. Their remaining tests will use the new set. Continue?')) return;
    if (run(() => { ApiService.updateBatch(batch.Batch_ID, editing); return 'Batch updated.'; })) setEditing(null);
  };

  const add = (ids: string[]) => {
    if (!batch) return;
    const movers = ids.filter(id => assigned.has(id) && !inThisBatch.has(id));
    if (movers.length > 0 && !confirm(`${movers.length} of these candidates will leave the batch they are in now. Continue?`)) return;
    run(() => {
      ApiService.assignCandidatesToBatch(batch.Batch_ID, ids, movers.length > 0);
      setChosen([]);
      return `${ids.length} ${ids.length === 1 ? 'candidate' : 'candidates'} added to ${batch.Batch_Name}.`;
    });
  };

  const addPasted = () => {
    const entries = [...new Set((pasted || '').split(/[\s,;]+/).map(v => v.trim().toLowerCase()).filter(Boolean))];
    const found: string[] = [];
    const missing: string[] = [];
    const elsewhere: string[] = [];
    entries.forEach(entry => {
      const match = candidates.find(c => [c.Primary_Email, c.Candidate_ID, c.College_ID_Number].some(v => String(v || '').toLowerCase() === entry));
      if (!match) missing.push(entry);
      else if (assigned.has(match.Candidate_ID)) elsewhere.push(entry);
      else if (!found.includes(match.Candidate_ID)) found.push(match.Candidate_ID);
    });
    if (found.length > 0) add(found);
    const notes = [
      found.length > room ? `${found.length} candidates were found, but there is room for ${room}. Nobody was added.` : found.length > 0 ? `${found.length} added.` : 'Nobody was added.',
      elsewhere.length > 0 ? `Already in a batch: ${elsewhere.join(', ')}.` : '',
      missing.length > 0 ? `Not registered: ${missing.join(', ')}.` : ''
    ];
    setFeedback({ text: notes.filter(Boolean).join(' '), isError: found.length === 0 || found.length > room });
    if (missing.length === 0 && found.length <= room) setPasted(null);
  };

  const remove = (id: string) => {
    const name = candidateOf(id)?.Full_Name || id;
    if (!batch || !confirm(`Remove ${name} from ${batch.Batch_Name}?`)) return;
    run(() => { ApiService.removeCandidateFromBatch(batch.Batch_ID, id); return `${name} removed.`; });
  };

  const mark = (ids: string[], status: BatchCandidate['Attendance_Status']) => {
    if (!batch || ids.length === 0) return;
    ApiService.markAttendance(batch.Batch_ID, ids, status);
    onChange();
  };

  const copyLink = async () => {
    if (!batch) return;
    const url = `${window.location.origin}/assessment/${batch.Set_Code.toLowerCase().replace(/_/g, '-')}`;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ text: `Link copied: ${url}` });
    } catch {
      setFeedback({ text: `Copy this link: ${url}` });
    }
  };

  const exportRoster = () => batch && downloadCsv(`roster_${batch.Batch_Name.replace(/[^\w-]+/g, '_')}`, [
    ['Candidate_ID', 'Name', 'Email', 'Mobile', 'College', 'College_ID', 'Laboratory', 'First_Day', 'Opens', 'Last_Day', 'Closes', 'Set', 'Attendance', 'Signature'],
    ...rows.map(row => {
      const c = candidateOf(row.Candidate_ID);
      return [row.Candidate_ID, c?.Full_Name, c?.Primary_Email, c?.Mobile_Number, c?.College_Name, c?.College_ID_Number,
        batch.Laboratory_Name, batch.Assessment_Date, batch.Start_Time, batch.End_Date || batch.Assessment_Date, batch.End_Time, formatSetLabel(batch.Set_Code), row.Attendance_Status, ''];
    })
  ]);

  const attempts = ApiService.getAttempts();
  const progressOf = (id: string) => {
    if (candidateOf(id) && isDeactivated(candidateOf(id)!)) return 'Deactivated';
    const done = CONSOLIDATED_ASSESSMENTS.filter(a => isFinished(currentAttempt(attempts, id, a.assessmentId))).length;
    return `${done} of 3 completed`;
  };
  const unmarked = rows.filter(row => row.Attendance_Status === 'NOT_MARKED').map(row => row.Candidate_ID);
  const allChosen = matches.length > 0 && matches.every(c => chosen.includes(c.Candidate_ID));

  return (
    <div className="space-y-5">
      {feedback && (
        <div role={feedback.isError ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${feedback.isError ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <form onSubmit={create} className="order-2 xl:order-1 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h2 className="font-black text-slate-900 flex items-center gap-2"><Plus className="w-5 h-5 text-blue-700" />Create batch</h2>
          <BatchFields form={form} onChange={setForm} />
          <button className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">Create batch</button>
        </form>

        <div className="order-1 xl:order-2 xl:col-span-2 space-y-5">
          {!batch && <p className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">No batches yet. Create the first one with the form.</p>}
          {batch && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Batch" value={batch.Batch_ID} onChange={e => { setBatchId(e.target.value); setChosen([]); setEditing(null); }} className="border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold bg-white mr-auto max-w-full">
                  {batches.map(b => <option key={b.Batch_ID} value={b.Batch_ID}>{b.Batch_Name} ({b.Assessment_Date})</option>)}
                </select>
                <button type="button" onClick={copyLink} className={button}><Copy className="w-4 h-4" />Copy link</button>
                <button type="button" onClick={exportRoster} disabled={rows.length === 0} className={button}><Download className="w-4 h-4" />Roster</button>
                <button
                  type="button"
                  className={button}
                  onClick={() => run(() => {
                    const isActive = batch.Status === 'ACTIVE';
                    ApiService.updateBatch(batch.Batch_ID, { Status: isActive ? 'INACTIVE' : 'ACTIVE' });
                    return isActive ? 'Batch closed. Its candidates cannot start a test.' : 'Batch opened.';
                  })}
                >
                  {batch.Status === 'ACTIVE' ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                  {batch.Status === 'ACTIVE' ? 'Close batch' : 'Open batch'}
                </button>
              </div>

              {editing ? (
                <form onSubmit={saveChanges} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <BatchFields form={editing} onChange={setEditing} />
                  <div className="flex gap-2 justify-end">
                    <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-700">Cancel</button>
                    <button className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-900 text-white">Save changes</button>
                  </div>
                </form>
              ) : (
                <dl className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
                  {[
                    ['Status', batch.Status === 'ACTIVE' ? 'Open' : 'Closed'],
                    ['Laboratory', batch.Laboratory_Name || '-'],
                    ['Set', formatSetLabel(batch.Set_Code)],
                    ['Candidates', `${rows.length} of ${batch.Maximum_Capacity}`],
                    ['Window', windowText(batch)]
                  ].map(([name, value]) => (
                    <div key={name}><dt className="text-xs text-slate-600">{name}</dt><dd className="font-bold text-slate-900">{value}</dd></div>
                  ))}
                  <button type="button" onClick={() => setEditing({ ...batch })} className="text-sm font-bold text-blue-800 text-left">Edit batch</button>
                </dl>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <h3 className="font-black text-slate-900 flex items-center gap-2 mr-auto"><Users className="w-4 h-4 text-blue-700" />In this batch</h3>
                <button type="button" disabled={unmarked.length === 0} onClick={() => mark(unmarked, 'PRESENT')} className={button}>Mark the rest present</button>
                <button type="button" disabled={unmarked.length === 0} onClick={() => mark(unmarked, 'ABSENT')} className={button}>Mark the rest absent</button>
              </div>
              <div className="max-h-80 overflow-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm">
                  <tbody>
                    {rows.map(row => (
                      <tr key={row.Candidate_ID} className="border-b border-slate-100 last:border-0">
                        <td className="p-3"><span className="font-bold text-slate-900">{candidateOf(row.Candidate_ID)?.Full_Name || row.Candidate_ID}</span><span className="block text-xs text-slate-600">{candidateOf(row.Candidate_ID)?.Primary_Email || 'No longer registered'}</span></td>
                        <td className="p-3 text-xs text-slate-700">{progressOf(row.Candidate_ID)}</td>
                        <td className="p-3">
                          <select aria-label={`Attendance of ${candidateOf(row.Candidate_ID)?.Full_Name || row.Candidate_ID}`} value={row.Attendance_Status} onChange={e => mark([row.Candidate_ID], e.target.value as BatchCandidate['Attendance_Status'])} className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white">
                            <option value="NOT_MARKED">Not marked</option><option value="PRESENT">Present</option><option value="ABSENT">Absent</option>
                          </select>
                        </td>
                        <td className="p-3 text-right">
                          <button type="button" onClick={() => remove(row.Candidate_ID)} className="inline-flex items-center gap-1 text-xs font-bold text-rose-800"><UserMinus className="w-4 h-4" />Remove</button>
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td className="p-8 text-center text-slate-600">Nobody has been added yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {batch && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-black text-slate-900 flex items-center gap-2 mr-auto"><UserPlus className="w-4 h-4 text-blue-700" />Add candidates ({free.length} {movesOthers ? 'can be added' : 'without a batch'})</h3>
                {pasted === null && <label className="text-sm inline-flex items-center gap-2"><input type="checkbox" checked={movesOthers} onChange={e => { setMovesOthers(e.target.checked); setChosen([]); }} />Also show people in other batches</label>}
                <button type="button" onClick={() => setPasted(pasted === null ? '' : null)} className={button}>{pasted === null ? 'Paste a list' : 'Choose from the list'}</button>
              </div>
              {pasted !== null ? (
                <>
                  <label className={label}>Emails, candidate IDs or college ID numbers
                    <textarea rows={5} value={pasted} onChange={e => setPasted(e.target.value)} placeholder="One per line, or separated by commas" className={input} />
                  </label>
                  <button type="button" disabled={!pasted.trim() || batch.Status !== 'ACTIVE'} onClick={addPasted} className="px-4 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-bold disabled:bg-slate-200 disabled:text-slate-500">Add these candidates</button>
                </>
              ) : (
                <>
                  <input aria-label="Search candidates" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, college or department" className={input} />
                  <div className="max-h-72 overflow-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-600">
                        <tr>
                          <th className="p-3 w-10"><input type="checkbox" aria-label="Choose all shown" checked={allChosen} disabled={matches.length === 0} onChange={() => setChosen(allChosen ? [] : matches.map(c => c.Candidate_ID))} /></th>
                          <th className="p-3">Candidate</th><th className="p-3">College</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matches.map(c => (
                          <tr key={c.Candidate_ID} className="border-t border-slate-100">
                            <td className="p-3"><input type="checkbox" aria-label={`Choose ${c.Full_Name}`} checked={chosen.includes(c.Candidate_ID)} onChange={() => setChosen(ids => (ids.includes(c.Candidate_ID) ? ids.filter(id => id !== c.Candidate_ID) : [...ids, c.Candidate_ID]))} /></td>
                            <td className="p-3"><span className="font-bold text-slate-900">{c.Full_Name}</span><span className="block text-xs text-slate-600">{c.Primary_Email}</span></td>
                            <td className="p-3 text-xs">{c.College_Name}<br />{c.Department}{batchNameOf.has(c.Candidate_ID) && <b className="block">Now in {batchNameOf.get(c.Candidate_ID)}</b>}</td>
                          </tr>
                        ))}
                        {matches.length === 0 && <tr><td colSpan={3} className="p-8 text-center text-slate-600">{free.length === 0 ? 'Every candidate is in a batch.' : 'No candidates match.'}</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => add(chosen)} disabled={chosen.length === 0 || chosen.length > room || batch.Status !== 'ACTIVE'} className="px-4 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-bold disabled:bg-slate-200 disabled:text-slate-500">
                      Add {chosen.length || ''} to {batch.Batch_Name}
                    </button>
                    <span className="text-sm text-slate-600">{batch.Status !== 'ACTIVE' ? 'Open the batch to add candidates.' : `Room for ${room} more`}</span>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
