import React, { useMemo, useState } from 'react';
import { ApiService } from '../../services/apiService';
import { AssessmentBatch, BatchCandidate, Candidate, QuestionSetCode } from '../../types';
import { Copy, Plus, Users, CalendarDays, MapPin, Lock, Unlock } from 'lucide-react';

export const BatchManagement: React.FC = () => {
  const [revision, setRevision] = useState(0);
  const candidates = ApiService.getCandidates();
  const batches = ApiService.getBatches();
  const assessmentSets = ApiService.getAssessmentSets();
  const batchCandidates = ApiService.getBatchCandidates();
  const [selectedBatchId, setSelectedBatchId] = useState(batches[0]?.Batch_ID || '');
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [form, setForm] = useState({
    Batch_Name: '',
    Laboratory_Name: '',
    Maximum_Capacity: 20,
    Set_Code: 'SET_A' as QuestionSetCode,
    Assessment_Date: new Date().toISOString().split('T')[0],
    Start_Time: '09:00',
    End_Time: '12:00'
  });

  const refresh = () => setRevision(v => v + 1);
  const selectedBatch = batches.find(b => b.Batch_ID === selectedBatchId);
  const selectedRows = selectedBatch ? batchCandidates.filter(r => r.Batch_ID === selectedBatch.Batch_ID) : [];
  const filteredCandidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return candidates.filter(c =>
      !term ||
      c.Full_Name.toLowerCase().includes(term) ||
      c.Candidate_ID.toLowerCase().includes(term) ||
      (c.Primary_Email || c.Email || '').toLowerCase().includes(term)
    );
  }, [candidates, search]);

  const handleCreateBatch = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const batch = ApiService.createBatch({
        ...form,
        Status: 'ACTIVE'
      });
      setSelectedBatchId(batch.Batch_ID);
      setForm({ ...form, Batch_Name: '', Laboratory_Name: '' });
      setFeedback(`Batch ${batch.Batch_ID} created.`);
      refresh();
    } catch (error: any) {
      setFeedback(error.message);
    }
  };

  const assignSelected = () => {
    if (!selectedBatch) return;
    try {
      ApiService.assignCandidatesToBatch(selectedBatch.Batch_ID, selectedCandidateIds);
      setSelectedCandidateIds([]);
      setFeedback('Candidates assigned successfully.');
      refresh();
    } catch (error: any) {
      setFeedback(error.message);
    }
  };

  const toggleBatchStatus = () => {
    if (!selectedBatch) return;
    ApiService.updateBatch(selectedBatch.Batch_ID, {
      Status: selectedBatch.Status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
    });
    setFeedback(`Batch ${selectedBatch.Status === 'ACTIVE' ? 'deactivated' : 'activated'}.`);
    refresh();
  };

  const reschedule = (field: 'Assessment_Date' | 'Start_Time' | 'End_Time', value: string) => {
    if (!selectedBatch) return;
    ApiService.updateBatch(selectedBatch.Batch_ID, { [field]: value });
    refresh();
  };

  const copySetLink = async (setCode: QuestionSetCode) => {
    const slug = setCode.toLowerCase().replace('_', '-');
    const url = `${window.location.origin}/assessment/${slug}`;
    await navigator.clipboard?.writeText(url);
    setFeedback(`Assessment link copied: ${url}`);
  };

  const toggleCandidate = (candidateId: string) => {
    setSelectedCandidateIds(ids =>
      ids.includes(candidateId) ? ids.filter(id => id !== candidateId) : [...ids, candidateId]
    );
  };

  const assignedIds = new Set(selectedRows.map(r => r.Candidate_ID));

  return (
    <div className="space-y-6" key={revision}>
      {feedback && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-900">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form onSubmit={handleCreateBatch} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-blue-700" />
            <h2 className="font-black text-slate-900">Create batch</h2>
          </div>
          <input required placeholder="Batch name" value={form.Batch_Name} onChange={e => setForm({ ...form, Batch_Name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
          <input required placeholder="Laboratory name" value={form.Laboratory_Name} onChange={e => setForm({ ...form, Laboratory_Name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-slate-600">Capacity
              <input type="number" min={1} value={form.Maximum_Capacity} onChange={e => setForm({ ...form, Maximum_Capacity: Number(e.target.value) })} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-bold text-slate-600">Set
              <select value={form.Set_Code} onChange={e => setForm({ ...form, Set_Code: e.target.value as QuestionSetCode })} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm">
                {assessmentSets.filter(set => set.Status === 'ACTIVE').map(set => (
                  <option key={set.Set_ID} value={set.Set_Code}>{set.Set_Name}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs font-bold text-slate-600">Assessment date
            <input type="date" value={form.Assessment_Date} onChange={e => setForm({ ...form, Assessment_Date: e.target.value })} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-slate-600">Start
              <input type="time" value={form.Start_Time} onChange={e => setForm({ ...form, Start_Time: e.target.value })} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-bold text-slate-600">End
              <input type="time" value={form.End_Time} onChange={e => setForm({ ...form, End_Time: e.target.value })} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
            </label>
          </div>
          <button className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">Create batch</button>
        </form>

        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-black text-slate-900 flex items-center gap-2"><Users className="w-5 h-5 text-blue-700" />Batch assignment</h2>
            <select value={selectedBatchId} onChange={e => setSelectedBatchId(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 text-sm">
              {batches.map(batch => <option key={batch.Batch_ID} value={batch.Batch_ID}>{batch.Batch_ID} - {batch.Batch_Name}</option>)}
            </select>
          </div>

          {selectedBatch && (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-500">Laboratory</p>
                  <p className="text-sm font-bold mt-1"><MapPin className="w-3.5 h-3.5 inline mr-1" />{selectedBatch.Laboratory_Name}</p>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-500">Set</p>
                  <p className="text-sm font-bold mt-1">{selectedBatch.Set_Code.replace('_', ' ')}</p>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-500">Assigned</p>
                  <p className="text-sm font-bold mt-1">{selectedRows.length}/{selectedBatch.Maximum_Capacity}</p>
                </div>
                <button onClick={toggleBatchStatus} className={`rounded-xl border p-3 text-sm font-bold ${selectedBatch.Status === 'ACTIVE' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                  {selectedBatch.Status === 'ACTIVE' ? <Lock className="w-4 h-4 inline mr-1" /> : <Unlock className="w-4 h-4 inline mr-1" />}
                  {selectedBatch.Status}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="text-xs font-bold text-slate-600">Date
                  <input type="date" value={selectedBatch.Assessment_Date} onChange={e => reschedule('Assessment_Date', e.target.value)} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-bold text-slate-600">Start
                  <input type="time" value={selectedBatch.Start_Time} onChange={e => reschedule('Start_Time', e.target.value)} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-bold text-slate-600">End
                  <input type="time" value={selectedBatch.End_Time} onChange={e => reschedule('End_Time', e.target.value)} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
                </label>
              </div>

              <button onClick={() => copySetLink(selectedBatch.Set_Code)} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700">
                <Copy className="w-4 h-4" />Copy set access link
              </button>

              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search candidates..." className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" />
              <div className="max-h-72 overflow-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                    <tr><th className="p-3">Select</th><th className="p-3">Candidate</th><th className="p-3">Assignment</th><th className="p-3">Attendance</th></tr>
                  </thead>
                  <tbody>
                    {filteredCandidates.map(candidate => {
                      const row = selectedRows.find(r => r.Candidate_ID === candidate.Candidate_ID);
                      return (
                        <tr key={candidate.Candidate_ID} className="border-t border-slate-100">
                          <td className="p-3"><input type="checkbox" checked={selectedCandidateIds.includes(candidate.Candidate_ID)} onChange={() => toggleCandidate(candidate.Candidate_ID)} /></td>
                          <td className="p-3"><div className="font-bold">{candidate.Full_Name}</div><div className="text-xs text-slate-500">{candidate.Candidate_ID}</div></td>
                          <td className="p-3">{row ? `${selectedBatch.Set_Code.replace('_', ' ')}` : 'Unassigned'}</td>
                          <td className="p-3">
                            {row ? (
                              <select value={row.Attendance_Status} onChange={e => { ApiService.markCandidateAttendance(selectedBatch.Batch_ID, candidate.Candidate_ID, e.target.value as 'PRESENT' | 'ABSENT'); refresh(); }} className="border border-slate-200 rounded-lg px-2 py-1 text-xs">
                                <option value="NOT_MARKED">Not marked</option>
                                <option value="PRESENT">Present</option>
                                <option value="ABSENT">Absent</option>
                              </select>
                            ) : '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button onClick={assignSelected} disabled={selectedCandidateIds.length === 0} className="px-4 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-bold disabled:bg-slate-200 disabled:text-slate-400">
                Assign selected candidates
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
