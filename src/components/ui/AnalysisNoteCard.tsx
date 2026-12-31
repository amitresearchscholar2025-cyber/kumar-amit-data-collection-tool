import React from 'react';
import { BookOpenCheck } from 'lucide-react';
import type { AnalysisNote } from '../../lib/analysisNotes';

export const AnalysisNoteCard: React.FC<{ note: AnalysisNote; className?: string }> = ({ note, className = '' }) => (
  <div
    className={`mt-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900/60 p-3.5 text-xs space-y-2 ${className}`}
  >
    <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
      <BookOpenCheck className="w-4 h-4 text-brand-700 dark:text-brand-400 shrink-0" />
      <span>{note.title}</span>
    </div>
    <dl className="grid grid-cols-1 gap-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
      <div>
        <dt className="inline font-semibold text-brand-800 dark:text-brand-300">Kaun sa data liya (Data Used): </dt>
        <dd className="inline">{note.dataUsed}</dd>
      </div>
      <div>
        <dt className="inline font-semibold text-emerald-800 dark:text-emerald-300">Kyu kiya (Why): </dt>
        <dd className="inline">{note.whyDone}</dd>
      </div>
      <div>
        <dt className="inline font-semibold text-purple-800 dark:text-purple-300">Kaise kiya (How): </dt>
        <dd className="inline">{note.howDone}</dd>
      </div>
    </dl>
  </div>
);
