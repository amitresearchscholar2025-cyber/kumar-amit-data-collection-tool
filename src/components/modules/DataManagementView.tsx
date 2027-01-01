import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Edit3,
  Eye,
  FileSpreadsheet,
  GitMerge,
  History,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { db, deleteResponsesAtomically, logAudit } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { RecordStatus, SurveyResponse } from '../../types';
import { downloadExcelWorkbook } from '../../lib/excelExport';
import { resolveRecordConflict } from '../../lib/sync';
import { ConfirmModal, Modal, NoProjectBanner, PageHeader, StatusBadge } from '../ui/Common';

import { getVillagesForBlock } from '../../lib/logic';

export const DataManagementView: React.FC = () => {
  const { activeProject, currentUser, can, setNav, setEditingResponseId, notify } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [blockFilter, setBlockFilter] = useState<string>('all');
  const [villageFilter, setVillageFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'surveyId' | 'surveyDate'>('updatedAt');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectRecord, setInspectRecord] = useState<SurveyResponse | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SurveyResponse | null>(null);
  const [auditModal, setAuditModal] = useState(false);

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const geoUnits = useLiveQuery(
    () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const versions = useLiveQuery(
    () => (activeProject ? db.questionnaireVersions.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const auditLogs = useLiveQuery(
    () => (activeProject ? db.auditLogs.where('projectId').equals(activeProject.id).reverse().toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const blocks = useMemo(
    () => Array.from(new Set(responses.map((r) => r.geoPath?.block?.name).filter(Boolean) as string[])).sort(),
    [responses]
  );
  const villages = useMemo(() => getVillagesForBlock(responses, blockFilter), [responses, blockFilter]);

  const filtered = useMemo(() => {
    return responses
      .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
      .filter((r) => (blockFilter === 'all' ? true : r.geoPath?.block?.name === blockFilter))
      .filter((r) => (villageFilter === 'all' ? true : r.geoPath?.village?.name === villageFilter))
      .filter((r) => (dateFrom ? r.surveyDate >= dateFrom : true))
      .filter((r) => (dateTo ? r.surveyDate <= dateTo : true))
      .filter((r) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          r.surveyId.toLowerCase().includes(q) ||
          r.respondentId.toLowerCase().includes(q) ||
          (r.householdId || '').toLowerCase().includes(q) ||
          String(r.answers?.respondent_name || '').toLowerCase().includes(q) ||
          (r.geoPath?.village?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(b[sortBy] || '').localeCompare(String(a[sortBy] || '')));
  }, [responses, statusFilter, blockFilter, villageFilter, dateFrom, dateTo, search, sortBy]);

  if (!activeProject) {
    return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  }

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((r) => r.id)));
  };

  const updateRecordStatus = async (r: SurveyResponse, status: RecordStatus, note?: string) => {
    if (!can('reviewRecords') && !can('approveRecords') && status === 'approved') {
      notify('Your role does not have permission to approve records.', 'error');
      return;
    }
    const now = new Date().toISOString();
    await db.responses.update(r.id, {
      status,
      reviewerId: currentUser?.id,
      reviewerNote: note || r.reviewerNote,
      reviewedAt: now,
      updatedAt: now,
    });
    await logAudit({
      projectId: activeProject.id,
      responseId: r.id,
      userId: currentUser?.id || 'local',
      userName: currentUser?.name || 'Researcher',
      action: `STATUS_${status.toUpperCase()}`,
      previousValue: r.status,
      newValue: status,
      note,
    });
    notify(`Record ${r.surveyId} marked as ${status.replace(/_/g, ' ')}.`, 'success');
    if (inspectRecord?.id === r.id) setInspectRecord({ ...r, status, reviewerNote: note });
    setReviewNote('');
  };

  const handleBulkExport = () => {
    const subset = selectedIds.size > 0 ? filtered.filter((r) => selectedIds.has(r.id)) : filtered;
    const { fileName } = downloadExcelWorkbook({
      project: activeProject,
      responses: subset,
      geoUnits,
      versions,
      anonymize: activeProject.anonymizeByDefault,
    });
    notify(`Exported ${subset.length} record(s) to ${fileName}`, 'success');
  };

  const handleBulkApprove = async () => {
    const targets = filtered.filter((r) => selectedIds.has(r.id));
    for (const r of targets) {
      await db.responses.update(r.id, { status: 'approved', updatedAt: new Date().toISOString() });
    }
    notify(`Approved ${targets.length} selected record(s).`, 'success');
    setSelectedIds(new Set());
  };

  return (
    <div>
      <PageHeader
        title="Data Management & Review"
        subtitle="Inspect, filter, edit, approve, return for correction, export selected records, resolve sync conflicts, and trace immutable audit history."
        badge={`${filtered.length} / ${responses.length} records`}
        actions={
          <>
            <button type="button" className="ka-btn-secondary" onClick={() => setAuditModal(true)}>
              <History className="w-4 h-4" /> Audit Log ({auditLogs.length})
            </button>
            <button type="button" className="ka-btn-primary" onClick={handleBulkExport}>
              <FileSpreadsheet className="w-4 h-4" /> Export {selectedIds.size > 0 ? `Selected (${selectedIds.size})` : 'Filtered'}
            </button>
          </>
        }
      />

      {/* Filter Bar */}
      <div className="ka-card p-4 mb-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="ka-input pl-9 text-xs"
              placeholder="Search Survey ID, Respondent, Household, Name, Village…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="ka-select text-xs md:col-span-2" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="approved">Approved</option>
            <option value="returned">Returned</option>
          </select>
          <select
            className="ka-select text-xs md:col-span-2"
            value={blockFilter}
            onChange={(e) => {
              setBlockFilter(e.target.value);
              setVillageFilter('all');
            }}
          >
            <option value="all">All Blocks</option>
            {blocks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select className="ka-select text-xs md:col-span-2" value={villageFilter} onChange={(e) => setVillageFilter(e.target.value)}>
            <option value="all">All Villages</option>
            {villages.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select className="ka-select text-xs md:col-span-2" value={sortBy} onChange={(e) => setSortBy(e.target.value as 'updatedAt' | 'surveyId' | 'surveyDate')}>
            <option value="updatedAt">Sort: Latest Edit</option>
            <option value="surveyDate">Sort: Survey Date</option>
            <option value="surveyId">Sort: Survey ID</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Date Range:</span>
            <input type="date" className="ka-input py-1 text-xs w-36" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <span className="text-slate-400">to</span>
            <input type="date" className="ka-input py-1 text-xs w-36" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-brand-700">{selectedIds.size} selected</span>
              <button type="button" className="ka-btn-secondary py-1 px-2.5 text-xs" onClick={handleBulkApprove}>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Bulk Approve
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Data Table */}
      <div className="ka-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th w-9">
                  <input type="checkbox" checked={filtered.length > 0 && selectedIds.size === filtered.length} onChange={toggleSelectAll} />
                </th>
                <th className="ka-th">Survey ID</th>
                <th className="ka-th">Ver</th>
                <th className="ka-th">Respondent / HH</th>
                <th className="ka-th">Block / Village</th>
                <th className="ka-th">Date</th>
                <th className="ka-th">Investigator</th>
                <th className="ka-th">Status</th>
                <th className="ka-th">Sync</th>
                <th className="ka-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="ka-td text-center py-8 text-slate-400">
                    No matching survey records found.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 200).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="ka-td">
                      <input type="checkbox" checked={selectedIds.has(r.id)} onChange={() => toggleSelect(r.id)} />
                    </td>
                    <td className="ka-td font-mono text-xs font-semibold">
                      {r.surveyId}
                      {r.isSyntheticTest && (
                        <span className="ml-1 px-1 py-0.5 text-[9px] rounded bg-ochre-100 text-ochre-800">SYN</span>
                      )}
                    </td>
                    <td className="ka-td font-mono text-xs text-slate-500">v{r.versionNumber}</td>
                    <td className="ka-td text-xs">
                      <div className="font-mono">{r.respondentId}</div>
                      {r.householdId && <div className="text-[11px] text-slate-400">{r.householdId}</div>}
                    </td>
                    <td className="ka-td text-xs">
                      <div>{r.geoPath?.block?.name || '—'}</div>
                      <div className="text-[11px] text-slate-500">{r.geoPath?.village?.name || '—'}</div>
                    </td>
                    <td className="ka-td text-xs tabular-nums whitespace-nowrap">{r.surveyDate}</td>
                    <td className="ka-td text-xs">{r.investigatorName}</td>
                    <td className="ka-td"><StatusBadge status={r.status} /></td>
                    <td className="ka-td"><StatusBadge status={r.syncStatus} /></td>
                    <td className="ka-td text-right whitespace-nowrap">
                      <button type="button" className="ka-btn-ghost p-1.5" onClick={() => setInspectRecord(r)} title="Inspect record">
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="ka-btn-ghost p-1.5"
                        onClick={() => {
                          setEditingResponseId(r.id);
                          setNav('collect');
                        }}
                        title="Edit record"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="ka-btn-ghost p-1.5 text-red-600"
                        onClick={() => setDeleteTarget(r)}
                        title="Delete record"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {filtered.length > 200 && (
            <div className="px-4 py-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800">
              Showing first 200 of {filtered.length} records in table view for crisp performance. Filters and Excel/CSV exports always include all {filtered.length} records.
            </div>
          )}
        </div>
      </div>

      {/* Inspect & Review Modal */}
      <Modal
        open={Boolean(inspectRecord)}
        onClose={() => setInspectRecord(null)}
        title={`Record Details: ${inspectRecord?.surveyId || ''}`}
        subtitle={inspectRecord ? `Form v${inspectRecord.versionNumber}.0 · Collected ${inspectRecord.surveyDate} ${inspectRecord.surveyTime} by ${inspectRecord.investigatorName}` : ''}
        size="lg"
      >
        {inspectRecord && (
          <div className="space-y-4">
            {inspectRecord.syncStatus === 'conflict' && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-300">
                  <GitMerge className="w-4 h-4" /> Sync Conflict Detected — Never Silently Overwritten
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="ka-btn-secondary text-xs py-1"
                    onClick={async () => {
                      await resolveRecordConflict(inspectRecord.id, 'keep_local');
                      notify('Kept local version and queued for re-sync.', 'success');
                      setInspectRecord(null);
                    }}
                  >
                    Keep Local Version
                  </button>
                  <button
                    type="button"
                    className="ka-btn-secondary text-xs py-1"
                    onClick={async () => {
                      await resolveRecordConflict(inspectRecord.id, 'accept_server');
                      notify('Accepted server version.', 'success');
                      setInspectRecord(null);
                    }}
                  >
                    Accept Server Version
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 p-3 rounded-lg">
              <div><span className="text-slate-400 block">Status</span><StatusBadge status={inspectRecord.status} /></div>
              <div><span className="text-slate-400 block">Respondent ID</span><span className="font-mono font-semibold">{inspectRecord.respondentId}</span></div>
              <div><span className="text-slate-400 block">Household ID</span><span className="font-mono">{inspectRecord.householdId || '—'}</span></div>
              <div><span className="text-slate-400 block">GPS</span><span className="font-mono">{inspectRecord.lat ? `${inspectRecord.lat.toFixed(4)}, ${inspectRecord.lng?.toFixed(4)}` : '—'}</span></div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Original Responses (Preserved)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {Object.entries(inspectRecord.answers).map(([k, v]) => (
                  <div key={k} className="p-2 rounded border border-slate-100 dark:border-slate-800 flex justify-between gap-2">
                    <span className="font-mono text-slate-500 truncate">{k}</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                      {Array.isArray(v) ? v.join(', ') : String(v ?? '—').slice(0, 48)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {inspectRecord.cleanedOverrides && Object.keys(inspectRecord.cleanedOverrides).length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-700 mb-2">Accepted Quality Corrections (Separate Layer)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {Object.entries(inspectRecord.cleanedOverrides).map(([k, v]) => (
                    <div key={k} className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex justify-between gap-2">
                      <span className="font-mono">{k}</span>
                      <span className="font-semibold">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Object.entries(inspectRecord.repeatingData || {}).map(([groupKey, rows]) =>
              rows.length > 0 ? (
                <div key={groupKey}>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-brand-700 mb-1.5">
                    {groupKey} ({rows.length} linked row{rows.length > 1 ? 's' : ''})
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-xs">
                      <thead>
                        <tr>
                          {Object.keys(rows[0]).map((col) => <th key={col} className="ka-th py-1.5">{col}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, i) => (
                          <tr key={i}>
                            {Object.keys(rows[0]).map((col) => <td key={col} className="ka-td py-1.5">{String(row[col] ?? '')}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null
            )}

            {/* Reviewer Actions */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="ka-label">Reviewer Note</label>
              <input className="ka-input text-xs" placeholder="Add verification note or reason for return…" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="ka-btn-primary text-xs py-1.5" onClick={() => updateRecordStatus(inspectRecord, 'approved', reviewNote)}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve Record
                </button>
                <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => updateRecordStatus(inspectRecord, 'under_review', reviewNote)}>
                  Mark Under Review
                </button>
                <button type="button" className="ka-btn-danger text-xs py-1.5" onClick={() => updateRecordStatus(inspectRecord, 'returned', reviewNote)}>
                  <RotateCcw className="w-3.5 h-3.5" /> Return for Correction
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Audit History Modal */}
      <Modal open={auditModal} onClose={() => setAuditModal(false)} title="Immutable Project Audit Log" size="lg">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="ka-th">Timestamp</th>
                <th className="ka-th">User</th>
                <th className="ka-th">Action</th>
                <th className="ka-th">Details / Change</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.slice(0, 150).map((a) => (
                <tr key={a.id}>
                  <td className="ka-td font-mono whitespace-nowrap">{new Date(a.timestamp).toLocaleString()}</td>
                  <td className="ka-td">{a.userName}</td>
                  <td className="ka-td font-mono font-semibold text-brand-700 dark:text-brand-400">{a.action}</td>
                  <td className="ka-td">{a.note || `${a.field || ''}: ${a.previousValue ?? ''} → ${a.newValue ?? ''}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Survey Record?"
        message={`Permanently delete ${deleteTarget?.surveyId} (${deleteTarget?.respondentId})? This action is logged in the audit trail.`}
        confirmLabel="Delete Record"
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteResponsesAtomically(
              [deleteTarget.id],
              activeProject.id,
              { id: currentUser?.id || 'local', name: currentUser?.name || 'Researcher' },
              'Deleted from Data Management'
            );
            notify(`Deleted ${deleteTarget.surveyId}.`, 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
