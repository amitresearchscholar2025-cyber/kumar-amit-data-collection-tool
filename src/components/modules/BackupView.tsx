import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, CheckCircle2, Download, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import {
  createBackupSnapshot,
  restoreFromBackupPayload,
  verifyBackupJson,
  type BackupPayload,
} from '../../lib/backup';
import { triggerFileDownload } from '../../lib/excelExport';
import { ConfirmModal, PageHeader, StatCard } from '../ui/Common';

export const BackupView: React.FC = () => {
  const { activeProject, notify } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    payload: BackupPayload;
    checksumMatch: boolean;
    duplicateNote?: string;
    fileName: string;
  } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const backups = useLiveQuery(() => db.backups.orderBy('createdAt').reverse().toArray(), [], []) || [];
  const totalRecords = useLiveQuery(() => db.responses.count(), [], 0) || 0;
  const totalProjects = useLiveQuery(() => db.projects.count(), [], 0) || 0;

  const handleCreateFull = async () => {
    setCreating(true);
    try {
      const snap = await createBackupSnapshot('manual', `Full Database Backup (${new Date().toLocaleDateString()})`);
      notify(`Created verified backup (${(snap.sizeBytes / 1024).toFixed(1)} KB, checksum ${snap.checksum}).`, 'success');
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadFullFile = async () => {
    const snap = await createBackupSnapshot('manual', `Downloaded Full Backup`);
    triggerFileDownload(
      snap.payloadJson,
      `KumarAmit_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    notify('Saved full verified backup JSON to your device.', 'success');
  };

  const handleDownloadProjectBackup = async () => {
    if (!activeProject) {
      notify('Select a project first.', 'warning');
      return;
    }
    const snap = await createBackupSnapshot('project', `${activeProject.code} Backup`, activeProject.id);
    triggerFileDownload(
      snap.payloadJson,
      `${activeProject.code}_Project_Backup_${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    notify(`Downloaded project backup for ${activeProject.code}.`, 'success');
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const check = await verifyBackupJson(text);
      if (!check.valid || !check.payload) {
        notify(check.error || 'Backup file verification failed.', 'error');
        return;
      }
      setPendingRestore({
        payload: check.payload,
        checksumMatch: check.checksumMatch,
        duplicateNote: check.duplicateOf ? `Matches existing local snapshot "${check.duplicateOf.name}"` : undefined,
        fileName: file.name,
      });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const executeRestore = async (mode: 'merge' | 'replace') => {
    if (!pendingRestore) return;
    const res = await restoreFromBackupPayload(pendingRestore.payload, mode);
    notify(`Restored ${res.projectsRestored} project(s) and ${res.responsesRestored} record(s) (${mode}).`, 'success');
    setPendingRestore(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Backup & Data Recovery"
        subtitle="Protect valuable field research data with SHA-256 verified local snapshots, duplicate backup detection, downloadable JSON archives, and safe merge/replace recovery."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleFilePick} />
            <button type="button" className="ka-btn-secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4" /> Restore from File
            </button>
            <button type="button" className="ka-btn-secondary" onClick={handleCreateFull} disabled={creating}>
              <Archive className="w-4 h-4" /> Snapshot Now
            </button>
            <button type="button" className="ka-btn-primary" onClick={handleDownloadFullFile}>
              <Download className="w-4 h-4" /> Download Full Backup
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Local Backups" value={backups.length} hint="Saved in IndexedDB" icon={<Archive className="w-5 h-5" />} tone="brand" />
        <StatCard label="Protected Projects" value={totalProjects} hint="Independent datasets" icon={<ShieldCheck className="w-5 h-5" />} tone="emerald" />
        <StatCard label="Protected Records" value={totalRecords} hint="Incl. repeating groups" icon={<CheckCircle2 className="w-5 h-5" />} tone="sky" />
      </div>

      {activeProject && (
        <div className="ka-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Single Project Archive</h3>
            <p className="text-xs text-slate-500">Export only <strong>{activeProject.code} — {activeProject.title}</strong> as a portable research archive.</p>
          </div>
          <button type="button" className="ka-btn-secondary text-xs" onClick={handleDownloadProjectBackup}>
            <Download className="w-3.5 h-3.5" /> Backup {activeProject.code}
          </button>
        </div>
      )}

      {/* Pending Restore Verification Banner */}
      {pendingRestore && (
        <div className="ka-card p-5 border-2 border-brand-600 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold">Verified Backup Ready to Restore: {pendingRestore.fileName}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Contains <strong>{pendingRestore.payload.data.projects.length}</strong> project(s) and <strong>{pendingRestore.payload.data.responses.length}</strong> survey record(s).
                Checksum status: {pendingRestore.checksumMatch ? <strong className="text-emerald-700">VERIFIED ✓</strong> : <strong className="text-red-600">MISMATCH ⚠</strong>}
              </p>
              {pendingRestore.duplicateNote && (
                <p className="text-xs text-amber-700 mt-1">Duplicate detection: {pendingRestore.duplicateNote}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ka-btn-primary text-xs" onClick={() => executeRestore('merge')}>
              <RotateCcw className="w-3.5 h-3.5" /> Merge Into Existing Data (Recommended)
            </button>
            <button type="button" className="ka-btn-danger text-xs" onClick={() => executeRestore('replace')}>
              Replace Local Database
            </button>
            <button type="button" className="ka-btn-secondary text-xs" onClick={() => setPendingRestore(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Stored Snapshots Table */}
      <div className="ka-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Local Backup Snapshots
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="ka-th">Snapshot Name</th>
                <th className="ka-th">Type</th>
                <th className="ka-th">Projects / Records</th>
                <th className="ka-th">Size</th>
                <th className="ka-th">Checksum</th>
                <th className="ka-th">Created</th>
                <th className="ka-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="ka-td text-center py-8 text-slate-400">
                    No backup snapshots created yet. Click <strong>Snapshot Now</strong> or <strong>Download Full Backup</strong> above.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id}>
                    <td className="ka-td font-medium">{b.name}</td>
                    <td className="ka-td capitalize">{b.type}</td>
                    <td className="ka-td font-mono">{b.projectCount} / {b.recordCount}</td>
                    <td className="ka-td font-mono">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                    <td className="ka-td font-mono text-[11px] text-emerald-700">{b.checksum}</td>
                    <td className="ka-td whitespace-nowrap">{new Date(b.createdAt).toLocaleString()}</td>
                    <td className="ka-td text-right whitespace-nowrap">
                      <button
                        type="button"
                        className="ka-btn-ghost text-xs"
                        onClick={() => triggerFileDownload(b.payloadJson, `${b.name.replace(/[^a-z0-9]/gi, '_')}.json`, 'application/json')}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        className="ka-btn-ghost text-xs text-brand-700"
                        onClick={async () => {
                          const v = await verifyBackupJson(b.payloadJson);
                          if (v.valid && v.payload) {
                            setPendingRestore({ payload: v.payload, checksumMatch: v.checksumMatch, fileName: b.name });
                          }
                        }}
                      >
                        Restore
                      </button>
                      <button type="button" className="ka-btn-ghost text-xs text-red-600" onClick={() => setDeleteId(b.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteId)}
        title="Delete Backup Snapshot?"
        message="Remove this local backup snapshot from IndexedDB? Live research projects and records will NOT be affected."
        confirmLabel="Delete Snapshot"
        onConfirm={async () => {
          if (deleteId) {
            await db.backups.delete(deleteId);
            notify('Backup snapshot deleted.', 'info');
          }
          setDeleteId(null);
        }}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
};
