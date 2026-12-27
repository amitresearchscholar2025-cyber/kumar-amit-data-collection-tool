import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Eye, EyeOff, Search, UserCheck } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import { NoProjectBanner, PageHeader, StatusBadge } from '../ui/Common';

export const RespondentsView: React.FC = () => {
  const { activeProject, setNav, setEditingResponseId } = useApp();
  const [search, setSearch] = useState('');
  const [maskPii, setMaskPii] = useState(false);

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const filtered = responses.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      r.respondentId.toLowerCase().includes(q) ||
      (r.householdId || '').toLowerCase().includes(q) ||
      String(r.answers?.respondent_name || '').toLowerCase().includes(q) ||
      (r.geoPath?.village?.name || '').toLowerCase().includes(q)
    );
  });

  const duplicateIds = new Set<string>();
  const seen = new Map<string, number>();
  responses.forEach((r) => seen.set(r.respondentId, (seen.get(r.respondentId) || 0) + 1));
  seen.forEach((c, id) => { if (c > 1) duplicateIds.add(id); });

  return (
    <div>
      <PageHeader
        title="Respondent Directory"
        subtitle="Manage respondent IDs, linked households, member counts, and privacy anonymization preview."
        badge={`${responses.length} respondents`}
        actions={
          <button type="button" className="ka-btn-secondary" onClick={() => setMaskPii(!maskPii)}>
            {maskPii ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {maskPii ? 'Show Personal Identifiers' : 'Anonymize View'}
          </button>
        }
      />

      <div className="ka-card p-3.5 mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="ka-input pl-9 text-sm" placeholder="Search Respondent ID, Household ID, Name, Village…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {duplicateIds.size > 0 && (
          <span className="ka-badge bg-red-50 text-red-700 ring-red-600/20">
            {duplicateIds.size} Duplicate ID(s)
          </span>
        )}
      </div>

      <div className="ka-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th">Respondent ID</th>
                <th className="ka-th">Household ID</th>
                <th className="ka-th">Name</th>
                <th className="ka-th">Age / Gender</th>
                <th className="ka-th">Village / Block</th>
                <th className="ka-th">Linked Rows</th>
                <th className="ka-th">Status</th>
                <th className="ka-th text-right">Open</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 200).map((r) => {
                const isDup = duplicateIds.has(r.respondentId);
                const linkedCount = Object.values(r.repeatingData || {}).reduce((s, arr) => s + (arr?.length || 0), 0);
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="ka-td font-mono text-xs font-semibold">
                      {maskPii ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId}
                      {isDup && <span className="ml-1.5 text-[10px] px-1 py-0.5 rounded bg-red-100 text-red-700">DUP</span>}
                    </td>
                    <td className="ka-td font-mono text-xs">{r.householdId || '—'}</td>
                    <td className="ka-td text-sm">
                      {maskPii ? <span className="italic text-slate-400">Redacted</span> : String(r.answers?.respondent_name || '—')}
                    </td>
                    <td className="ka-td text-xs">
                      {String(r.answers?.respondent_age ?? r.answers?.age ?? '—')} / {String(r.answers?.gender ?? r.answers?.sex ?? '—')}
                    </td>
                    <td className="ka-td text-xs">
                      {r.geoPath?.village?.name || '—'}, {r.geoPath?.block?.name || '—'}
                    </td>
                    <td className="ka-td text-xs font-mono">{linkedCount}</td>
                    <td className="ka-td"><StatusBadge status={r.status} /></td>
                    <td className="ka-td text-right">
                      <button
                        type="button"
                        className="ka-btn-ghost text-xs text-brand-700"
                        onClick={() => {
                          setEditingResponseId(r.id);
                          setNav('collect');
                        }}
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
