import React from 'react';
import { X } from 'lucide-react';

/** The shared look of the administrator screens. */
export const ui = {
  card: 'bg-white border border-slate-200 rounded-2xl p-5',
  input: 'mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal bg-white',
  select: 'border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white',
  label: 'block text-xs font-bold text-slate-700',
  button: 'inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800 disabled:text-slate-400',
  primary: 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold disabled:bg-slate-200 disabled:text-slate-500',
  head: 'bg-slate-50 text-xs text-slate-600 text-left'
};

export interface Feedback { text: string; isError?: boolean }

export const Notice: React.FC<{ feedback: Feedback | null }> = ({ feedback }) => feedback && (
  <div role={feedback.isError ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm whitespace-pre-line ${feedback.isError ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
    {feedback.text}
  </div>
);

const TONES = {
  good: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  wait: 'bg-amber-50 text-amber-900 border-amber-200',
  bad: 'bg-rose-50 text-rose-900 border-rose-200',
  plain: 'bg-slate-50 text-slate-700 border-slate-200'
};
export const Badge: React.FC<{ tone?: keyof typeof TONES; children: React.ReactNode }> = ({ tone = 'plain', children }) => (
  <span className={`inline-block px-2 py-0.5 rounded-lg border text-xs font-bold whitespace-nowrap ${TONES[tone]}`}>{children}</span>
);

export const Dialog: React.FC<{ title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }> = ({ title, onClose, wide, children }) => (
  <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    <div className={`bg-white rounded-2xl w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} max-h-[92vh] overflow-y-auto p-6 space-y-4`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-black text-slate-900">{title}</h3>
        <button type="button" aria-label="Close" autoFocus onClick={onClose} className="p-1 text-slate-600"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </div>
  </div>
);
