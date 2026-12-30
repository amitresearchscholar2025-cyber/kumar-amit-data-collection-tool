import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckSquare, Eye, EyeOff, Search, Trash2, UserCheck } from 'lucide-react';
import { db, deleteResponsesAtomically } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { SurveyResponse } from '../../types';
import { findDuplicateRespondentGroups } from '../../lib/logic';
import { ConfirmModal, NoProjectBanner, PageHeader, StatusBadge } from '../ui/Common';

export const RespondentsView: React.FC = () => {
  const { activeProject, currentUser, setNav, setEditingResponseId, notify } = useApp();
  const [search, setSearch] = useState('');
  const [maskPii, setMaskPii] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<SurveyResponse | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [cleanDupesOpen, setCleanDupesOpen] = useState(false);

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const dupInfo = useMemo(() => findDuplicateRespondentGroups(responses), [responses]);

  const filtered = useMemo(() => {
    const base = responses.filter((r) => {
      if (duplicatesOnly && !dupInfo.duplicateRecordIds.has(r.id)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        r.respondentId.toLowerCase().includes(q) ||
        r.surveyId.toLowerCase().includes(q) ||
        (r.householdId || '').toLowerCase().includes(q) ||
        String(r.answers?.respondent_name || '').toLowerCase().includes(q) ||
        (r.geoPath?.village?.name || '').toLowerCase().includes(q)
      );
    });
    if (duplicatesOnly) {
      // Group identical Respondent IDs side by side, recommended keeper first.
      return [...base].sort((a, b) => {
        const cmp = a.respondentId.trim().toLowerCase().localeCompare(b.respondentId.trim().toLowerCase());
        if (cmp !== 0) return cmp;
        const ka = dupInfo.recommendedKeepIds.has(a.id) ? 0 : 1;
        const kb = dupInfo.recommendedKeepIds.has(b.id) ? 0 : 1;
        if (ka !== kb) return ka - kb;
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
    }
    return [...base].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }, [responses, duplicatesOnly, dupInfo, search]);

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const actor = { id: currentUser?.id || 'local', name: currentUser?.name || 'Researcher' };
  const visibleRows = filtered.slice(0, 200);
  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const r of visibleRows) next.delete(r.id);
      } else {
        for (const r of visibleRows) next.add(r.id);
      }
      return next;
    });
  };

  const selectExtraDuplicates = () => {
    setDuplicatesOnly(true);
    setSelectedIds(new Set(dupInfo.extraDuplicateIds));
  };

  return (
    <div>
      <PageHeader
        title="Respondent Directory"
        subtitle="Manage respondent IDs, linked households, privacy masking, and clean up duplicate entries safely."
        badge={`${responses.length} saved`}
        actions={
          <button type="button" className="ka-btn-secondary" onClick={() => setMaskPii(!maskPii)}>
            {maskPii ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            {maskPii ? 'Show Personal Identifiers' : 'Anonymize View'}
          </button>
        }
      />

      {dupInfo.extraDuplicateIds.length > 0 && (
        <div className="mb-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-red-800 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <strong>
                {dupInfo.duplicateIdCount} duplicate Respondent ID(s)
              </strong>{' '}
              found ({dupInfo.extraDuplicateIds.length} extra saved cop{dupInfo.extraDuplicateIds.length === 1 ? 'y' : 'ies'}).{' '}
              <span className="opacity-90">
                1 best/latest record per respondent will always be kept safe. / प्रत्येक रेस्पोंडेंट का 1 सही रिकॉर्ड सुरक्षित रहेगा।
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={selectExtraDuplicates}>
              <CheckSquare className="w-3.5 h-3.5" /> Select Extras ({dupInfo.extraDuplicateIds.length})
            </button>
            <button type="button" className="ka-btn-danger text-xs py-1.5" onClick={() => setCleanDupesOpen(true)}>
              <Trash2 className="w-3.5 h-3.5" /> Delete Extra Duplicates / डुप्लिकेट हटाएँ
            </button>
          </div>
        </div>
      )}

      <div className="ka-card p-3.5 mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="ka-input pl-9 text-sm"
            placeholder="Search Respondent ID, Survey ID, Household ID, Name, Village…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDuplicatesOnly(false)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              !duplicatesOnly
                ? 'bg-brand-700 text-white border-brand-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            All ({responses.length})
          </button>
          <button
            type="button"
            onClick={() => setDuplicatesOnly(true)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              duplicatesOnly
                ? 'bg-red-600 text-white border-red-600'
                : dupInfo.duplicateIdCount > 0
                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Duplicates Only ({dupInfo.duplicateRecordIds.size})
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              className="ka-btn-danger text-xs py-1.5"
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({selectedIds.size})
            </button>
          )}
        </div>
      </div>

      <div className="ka-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th w-9">
                  <input
                    type="checkbox"
                    aria-label="Select all visible respondents"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                  />
                </th>
                <th className="ka-th">Respondent ID</th>
                <th className="ka-th">Survey ID</th>
                <th className="ka-th">Name</th>
                <th className="ka-th">Saved On</th>
                <th className="ka-th">Village / Block</th>
                <th className="ka-th">Linked</th>
                <th className="ka-th">Status</th>
                <th className="ka-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="ka-td text-center py-8 text-xs text-slate-400">
                    {duplicatesOnly ? 'No duplicate respondents found! / कोई डुप्लिकेट रेस्पोंडेंट नहीं है।' : 'No matching respondents found.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => {
                  const isDup = dupInfo.duplicateRecordIds.has(r.id);
                  const isKeep = dupInfo.recommendedKeepIds.has(r.id);
                  const linkedCount = Object.values(r.repeatingData || {}).reduce((s, arr) => s + (arr?.length || 0), 0);
                  const filledCount = Object.values(r.answers || {}).filter(
                    (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0)
                  ).length;
                  return (
                    <tr
                      key={r.id}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/30 ${
                        selectedIds.has(r.id) ? 'bg-red-50/40 dark:bg-red-950/20' : ''
                      }`}
                    >
                      <td className="ka-td">
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.surveyId}`}
                          checked={selectedIds.has(r.id)}
                          onChange={() => toggleSelect(r.id)}
                        />
                      </td>
                      <td className="ka-td font-mono text-xs font-semibold whitespace-nowrap">
                        {maskPii ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId}
                        {isDup && (
                          <span
                            className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-sans font-semibold ${
                              isKeep
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            }`}
                          >
                            {isKeep ? 'KEEP' : 'DUP'}
                          </span>
                        )}
                      </td>
                      <td className="ka-td font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>{r.surveyId}</div>
                        <div className="text-[10px] text-slate-400">{filledCount} ans</div>
                      </td>
                      <td className="ka-td text-sm">
                        {maskPii ? <span className="italic text-slate-400">Redacted</span> : String(r.answers?.respondent_name || '—')}
                      </td>
                      <td className="ka-td text-xs tabular-nums whitespace-nowrap text-slate-500">
                        <div>{r.surveyDate}</div>
                        <div className="text-[10px]">{r.surveyTime || ''}</div>
                      </td>
                      <td className="ka-td text-xs">
                        {r.geoPath?.village?.name || '—'}
                        {r.geoPath?.block?.name ? `, ${r.geoPath.block.name}` : ''}
                      </td>
                      <td className="ka-td text-xs font-mono">{linkedCount}</td>
                      <td className="ka-td"><StatusBadge status={r.status} /></td>
                      <td className="ka-td text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            className="ka-btn-ghost text-xs text-brand-700 px-2 py-1"
                            onClick={() => {
                              setEditingResponseId(r.id);
                              setNav('collect');
                            }}
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Open
                          </button>
                          <button
                            type="button"
                            className="ka-btn-ghost text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 px-2 py-1"
                            aria-label={`Delete ${r.surveyId}`}
                            title="Delete respondent record"
                            onClick={() => setDeleteTarget(r)}
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {filtered.length > 200 && (
            <div className="px-4 py-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800">
              Showing first 200 of {filtered.length} respondents. Use search or Duplicates Only to filter specific records.
            </div>
          )}
        </div>
      </div>

      {/* Single Record Delete Confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Respondent Record? / रिकॉर्ड डिलीट करें?"
        message={`Permanently delete ${deleteTarget?.respondentId || ''} (Survey: ${deleteTarget?.surveyId || ''}, Status: ${deleteTarget?.status || ''})? Other respondents and records will stay safe. / केवल यही रिकॉर्ड हटेगा, बाकी सभी सुरक्षित रहेंगे।`}
        confirmLabel="Delete / डिलीट करें"
        onConfirm={async () => {
          if (deleteTarget) {
            const count = await deleteResponsesAtomically(
              [deleteTarget.id],
              activeProject.id,
              actor,
              'Deleted from Respondent Directory'
            );
            setSelectedIds((prev) => {
              const next = new Set(prev);
              next.delete(deleteTarget.id);
              return next;
            });
            notify(`Deleted ${count} record (${deleteTarget.surveyId}).`, 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Selected Bulk Delete Confirmation */}
      <ConfirmModal
        open={bulkDeleteOpen}
        title={`Delete ${selectedIds.size} Selected Record(s)?`}
        message={`Permanently delete ${selectedIds.size} selected respondent record(s)? Linked livestock rows and attachments for those records will also be cleaned up. All unselected records stay safe.`}
        confirmLabel={`Delete ${selectedIds.size} Record(s)`}
        onConfirm={async () => {
          const ids = Array.from(selectedIds);
          const count = await deleteResponsesAtomically(ids, activeProject.id, actor, 'Bulk delete from Respondent Directory');
          setSelectedIds(new Set());
          setBulkDeleteOpen(false);
          notify(`Deleted ${count} selected respondent record(s).`, 'success');
        }}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      {/* One-Click Extra Duplicate Cleanup Confirmation */}
      <ConfirmModal
        open={cleanDupesOpen}
        title="Remove Extra Duplicate Respondents? / डुप्लिकेट हटाएँ?"
        message={`This will delete ${dupInfo.extraDuplicateIds.length} extra duplicate copy/copies across ${dupInfo.duplicateIdCount} Respondent ID(s), while keeping 1 best record (Approved/Submitted/most complete/latest) safe for every single Respondent ID. / प्रत्येक रेस्पोंडेंट का 1 सबसे सही रिकॉर्ड सुरक्षित रहेगा और सिर्फ अतिरिक्त डुप्लिकेट कॉपी हटेंगी।`}
        confirmLabel={`Delete ${dupInfo.extraDuplicateIds.length} Extra Duplicate(s)`}
        onConfirm={async () => {
          const count = await deleteResponsesAtomically(
            dupInfo.extraDuplicateIds,
            activeProject.id,
            actor,
            'Duplicate respondent cleanup'
          );
          setSelectedIds(new Set());
          setCleanDupesOpen(false);
          notify(`Cleaned up ${count} duplicate record(s). 1 record kept per respondent!`, 'success');
        }}
        onCancel={() => setCleanDupesOpen(false)}
      />
    </div>
  );
};
