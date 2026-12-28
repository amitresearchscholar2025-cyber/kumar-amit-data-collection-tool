import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  FileEdit,
  FolderKanban,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { db } from '../../db/database';
import {
  getProjectDeletionImpact,
  getQuestionnaireDeletionImpact,
  permanentlyDeleteProject,
  permanentlyDeleteQuestionnaire,
  restoreProjectFromTrash,
  restoreQuestionnaireFromTrash,
  type ProjectDeletionImpact,
  type QuestionnaireDeletionImpact,
} from '../../lib/trash';
import type { Questionnaire, ResearchProject } from '../../types';
import { EmptyState, Modal, PageHeader } from '../ui/Common';

export const TrashView: React.FC = () => {
  const { trashedProjects, trashedQuestionnaires, currentUser, notify, setNav } = useApp();
  const [tab, setTab] = useState<'projects' | 'questionnaires'>('projects');
  const [projectImpacts, setProjectImpacts] = useState<Record<string, ProjectDeletionImpact>>({});
  const [formImpacts, setFormImpacts] = useState<Record<string, QuestionnaireDeletionImpact>>({});
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});

  // Permanent delete modal state (NO title re-typing required!)
  const [permProject, setPermProject] = useState<ResearchProject | null>(null);
  const [permForm, setPermForm] = useState<Questionnaire | null>(null);
  const [deleteResponsesToo, setDeleteResponsesToo] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const pMap: Record<string, ProjectDeletionImpact> = {};
      for (const p of trashedProjects) {
        pMap[p.id] = await getProjectDeletionImpact(p.id);
      }
      const fMap: Record<string, QuestionnaireDeletionImpact> = {};
      const nameMap: Record<string, string> = {};
      for (const q of trashedQuestionnaires) {
        fMap[q.id] = await getQuestionnaireDeletionImpact(q.id);
        if (q.projectId && !nameMap[q.projectId]) {
          const parent = await db.projects.get(q.projectId);
          nameMap[q.projectId] = parent ? `${parent.code} — ${parent.title}` : 'Unknown Project';
        }
      }
      if (active) {
        setProjectImpacts(pMap);
        setFormImpacts(fMap);
        setProjectNames(nameMap);
      }
    })();
    return () => {
      active = false;
    };
  }, [trashedProjects, trashedQuestionnaires]);

  const handleRestoreProject = async (p: ResearchProject) => {
    setBusy(true);
    try {
      await restoreProjectFromTrash(p.id, currentUser);
      notify(`Restored project "${p.title}" with all questionnaires, geo units, and survey responses.`, 'success');
    } catch (err) {
      notify(`Restore failed: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreForm = async (q: Questionnaire) => {
    setBusy(true);
    try {
      await restoreQuestionnaireFromTrash(q.id, currentUser);
      notify(`Restored questionnaire "${q.title}" and all linked responses.`, 'success');
    } catch (err) {
      notify(`Restore failed: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    setBusy(true);
    try {
      if (permProject) {
        await permanentlyDeleteProject(permProject.id, currentUser);
        notify(`Permanently deleted "${permProject.title}". Other projects were untouched.`, 'success');
        setPermProject(null);
      } else if (permForm) {
        const res = await permanentlyDeleteQuestionnaire(permForm.id, currentUser, deleteResponsesToo);
        const respNote =
          res.preservedResponses > 0
            ? ` ${res.preservedResponses} survey response(s) preserved safely.`
            : res.deletedResponses > 0
              ? ` ${res.deletedResponses} response(s) deleted.`
              : '';
        notify(`Permanently deleted "${permForm.title}".${respNote}`, 'success');
        setPermForm(null);
        setDeleteResponsesToo(false);
      }
    } catch (err) {
      notify(`Permanent delete failed: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trash / Recycle Bin"
        subtitle="Safely review, restore, or permanently delete moved research projects and questionnaires. Deleting one item never affects sibling projects or forms."
        badge={`${trashedProjects.length + trashedQuestionnaires.length} item(s)`}
        actions={
          <button type="button" className="ka-btn-secondary" onClick={() => setNav('backup')}>
            <ArchiveRestore className="w-4 h-4" />
            Backup & Restore
          </button>
        }
      />

      {/* Safety Notice */}
      <div className="ka-card p-4 bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
          <strong className="font-semibold">Data Protection Active:</strong> Items inside Trash retain all linked survey responses, attachments, geographical units, sampling plans, and version histories until you explicitly choose <strong>Permanent Delete</strong> and re-type the exact name.
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setTab('projects')}
          className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            tab === 'projects'
              ? 'bg-brand-700 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
          Deleted Projects ({trashedProjects.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('questionnaires')}
          className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            tab === 'questionnaires'
              ? 'bg-brand-700 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FileEdit className="w-4 h-4" />
          Deleted Questionnaires ({trashedQuestionnaires.length})
        </button>
      </div>

      {tab === 'projects' && (
        trashedProjects.length === 0 ? (
          <EmptyState
            icon={<Trash2 className="w-6 h-6" />}
            title="No deleted projects"
            description="Projects you move to Trash from Research Projects will appear here so you can restore them anytime."
            action={
              <button type="button" className="ka-btn-secondary" onClick={() => setNav('projects')}>
                Go to Research Projects
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {trashedProjects.map((p) => {
              const imp = projectImpacts[p.id];
              return (
                <div key={p.id} className="ka-card p-5 space-y-3 border-l-4 border-l-amber-500">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="ka-badge bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300 mb-1">
                        {p.code} • In Trash
                      </span>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {p.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Deleted: {fmtDate(p.deletedAt)} {p.deletedBy ? `by ${p.deletedBy}` : ''}
                      </p>
                    </div>
                  </div>

                  {imp && (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-center bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-lg text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.responses}</div>
                        <div className="text-[10px] text-slate-500">Responses</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.questionnaires}</div>
                        <div className="text-[10px] text-slate-500">Forms</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.geoUnits}</div>
                        <div className="text-[10px] text-slate-500">Geo Units</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.attachments}</div>
                        <div className="text-[10px] text-slate-500">Attachments</div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRestoreProject(p)}
                      className="ka-btn-primary text-xs py-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore Project
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setPermProject(p);
                        setPermForm(null);
                        setDeleteResponsesToo(false);
                      }}
                      className="ka-btn-danger text-xs py-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Permanent Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'questionnaires' && (
        trashedQuestionnaires.length === 0 ? (
          <EmptyState
            icon={<FileEdit className="w-6 h-6" />}
            title="No deleted questionnaires"
            description="Questionnaires moved to Trash from Form Builder appear here and can be restored with all linked survey responses intact."
            action={
              <button type="button" className="ka-btn-secondary" onClick={() => setNav('forms')}>
                Go to Form Builder
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {trashedQuestionnaires.map((q) => {
              const imp = formImpacts[q.id];
              return (
                <div key={q.id} className="ka-card p-5 space-y-3 border-l-4 border-l-amber-500">
                  <div>
                    <span className="ka-badge bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300 mb-1">
                      v{q.currentVersion} • In Trash
                    </span>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                      {q.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Project: {q.projectId ? projectNames[q.projectId] || q.projectId : 'Template Library'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Deleted: {fmtDate(q.deletedAt)} {q.deletedBy ? `by ${q.deletedBy}` : ''}
                    </p>
                  </div>

                  {imp && (
                    <div className="grid grid-cols-4 gap-2 text-center bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-lg text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.responses}</div>
                        <div className="text-[10px] text-slate-500">Responses</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.versions}</div>
                        <div className="text-[10px] text-slate-500">Versions</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.attachments}</div>
                        <div className="text-[10px] text-slate-500">Attachments</div>
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{imp.sourceDocuments}</div>
                        <div className="text-[10px] text-slate-500">Source Files</div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRestoreForm(q)}
                      className="ka-btn-primary text-xs py-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore Form
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setPermForm(q);
                        setPermProject(null);
                        setDeleteResponsesToo(false);
                      }}
                      className="ka-btn-danger text-xs py-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Permanent Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Simple One-Click Confirmation Modal for Permanent Delete (No Title Re-Type Required) */}
      <Modal
        open={Boolean(permProject || permForm)}
        onClose={() => {
          setPermProject(null);
          setPermForm(null);
          setDeleteResponsesToo(false);
        }}
        title={permProject ? 'Delete Project Permanently?' : 'Delete Questionnaire?'}
        subtitle="This action cannot be undone. Consider exporting a Backup first."
        size="md"
        footer={
          <>
            <button
              type="button"
              className="ka-btn-secondary"
              disabled={busy}
              onClick={() => {
                setPermProject(null);
                setPermForm(null);
                setDeleteResponsesToo(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="ka-btn-danger"
              disabled={busy}
              onClick={handleConfirmPermanentDelete}
            >
              <Trash2 className="w-4 h-4" />
              {busy ? 'Deleting…' : 'Permanently Delete'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            Are you sure you want to permanently delete{' '}
            <strong>&ldquo;{permProject?.title || permForm?.title}&rdquo;</strong>? This action cannot be undone.
          </p>

          <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              {permProject ? (
                <>
                  This removes <strong>{permProject.title}</strong> along with{' '}
                  {projectImpacts[permProject.id]?.responses || 0} survey responses,{' '}
                  {projectImpacts[permProject.id]?.questionnaires || 0} questionnaires,{' '}
                  {projectImpacts[permProject.id]?.geoUnits || 0} geographical units,{' '}
                  {projectImpacts[permProject.id]?.livestockRecords || 0} livestock records, and{' '}
                  {projectImpacts[permProject.id]?.attachments || 0} attachments.
                  All other projects remain 100% untouched.
                </>
              ) : permForm ? (
                <>
                  Linked data: <strong>{formImpacts[permForm.id]?.responses || 0}</strong> survey response(s),{' '}
                  <strong>{formImpacts[permForm.id]?.versions || 0}</strong> form version(s),{' '}
                  <strong>{formImpacts[permForm.id]?.sourceDocuments || 0}</strong> source file(s).
                  All sibling questionnaires remain 100% untouched.
                </>
              ) : null}
            </div>
          </div>

          {permForm && (formImpacts[permForm.id]?.responses || 0) > 0 && (
            <label className="flex items-start gap-2 text-xs p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteResponsesToo}
                onChange={(e) => setDeleteResponsesToo(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Also delete <strong>{formImpacts[permForm.id]?.responses}</strong> collected survey response(s) linked to this form. (Leave unchecked to keep responses safely stored!)
              </span>
            </label>
          )}
        </div>
      </Modal>
    </div>
  );
};
