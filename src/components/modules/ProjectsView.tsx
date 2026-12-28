import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Archive,
  Copy,
  Download,
  FlaskConical,
  FolderKanban,
  HardDrive,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, generateSyntheticDemoProject, logAudit } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { DataNature, ProjectStatus, ResearchProject, SamplingTechnique } from '../../types';
import { HIERARCHY_PRESETS, SAMPLING_TECHNIQUE_LABELS } from '../../data/presets';
import { generateId } from '../../lib/security';
import { createBackupSnapshot, restoreFromBackupPayload, verifyBackupJson } from '../../lib/backup';
import { triggerFileDownload } from '../../lib/excelExport';
import {
  getProjectDeletionImpact,
  moveProjectToTrash,
  permanentlyDeleteProject,
  type ProjectDeletionImpact,
} from '../../lib/trash';
import { EmptyState, Modal, PageHeader, StatusBadge } from '../ui/Common';

const EMPTY_FORM = {
  code: '',
  title: '',
  topic: '',
  objectives: '',
  researchQuestions: '',
  studyArea: '',
  methodology: '',
  researchPeriod: '',
  dataCollectionPeriod: '',
  dataType: 'primary' as DataNature,
  samplingTechnique: 'multistage' as SamplingTechnique,
  targetSampleSize: 200,
  description: '',
  status: 'active' as ProjectStatus,
  gpsEnabled: true,
  anonymizeByDefault: false,
  hierarchyPreset: 'indian_admin',
};

export const ProjectsView: React.FC = () => {
  const { projects, activeProject, setActiveProjectId, currentUser, notify, setNav, trashedProjects } = useApp();
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ResearchProject | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<ResearchProject | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<ProjectDeletionImpact | null>(null);
  const [permMode, setPermMode] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [generatingDemo, setGeneratingDemo] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const responseCounts: Record<string, number> = useLiveQuery(async () => {
    const all = await db.responses.toArray();
    const map: Record<string, number> = {};
    for (const r of all) map[r.projectId] = (map[r.projectId] || 0) + 1;
    return map;
  }, [], {} as Record<string, number>) || {};

  const filtered = projects.filter((p) => {
    if (filter === 'active') return p.status !== 'archived';
    if (filter === 'archived') return p.status === 'archived';
    return true;
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      code: `PRJ-${String(projects.length + 1).padStart(2, '0')}`,
    });
    setModalOpen(true);
  };

  const openEdit = (p: ResearchProject) => {
    setEditing(p);
    setForm({
      code: p.code,
      title: p.title,
      topic: p.topic,
      objectives: p.objectives,
      researchQuestions: p.researchQuestions,
      studyArea: p.studyArea,
      methodology: p.methodology,
      researchPeriod: p.researchPeriod,
      dataCollectionPeriod: p.dataCollectionPeriod,
      dataType: p.dataType,
      samplingTechnique: p.samplingTechnique,
      targetSampleSize: p.targetSampleSize,
      description: p.description,
      status: p.status,
      gpsEnabled: p.gpsEnabled,
      anonymizeByDefault: p.anonymizeByDefault,
      hierarchyPreset: 'indian_admin',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      notify('Please enter a research project title.', 'error');
      return;
    }
    const now = new Date().toISOString();
    try {
      if (editing) {
        await db.projects.put({
          ...editing,
          code: form.code.trim() || editing.code,
          title: form.title.trim(),
          topic: form.topic.trim(),
          objectives: form.objectives.trim(),
          researchQuestions: form.researchQuestions.trim(),
          studyArea: form.studyArea.trim(),
          methodology: form.methodology.trim(),
          researchPeriod: form.researchPeriod.trim(),
          dataCollectionPeriod: form.dataCollectionPeriod.trim(),
          dataType: form.dataType,
          samplingTechnique: form.samplingTechnique,
          targetSampleSize: Number(form.targetSampleSize) || 0,
          description: form.description.trim(),
          status: form.status,
          gpsEnabled: form.gpsEnabled,
          anonymizeByDefault: form.anonymizeByDefault,
          updatedAt: now,
        });
        await logAudit({
          projectId: editing.id,
          userId: currentUser?.id || 'local',
          userName: currentUser?.name || 'Researcher',
          action: 'UPDATE_PROJECT',
          note: `Updated project "${form.title}"`,
        });
        const { syncRecoveryMirrorFromDB } = await import('../../db/database');
        await syncRecoveryMirrorFromDB();
        notify(`Project "${form.title.trim()}" saved permanently to persistent local database.`, 'success');
      } else {
        const preset = HIERARCHY_PRESETS[form.hierarchyPreset] || HIERARCHY_PRESETS.indian_admin;
        const newId = generateId('proj');
        const proj: ResearchProject = {
          id: newId,
          code: form.code.trim() || `PRJ-${Date.now().toString().slice(-4)}`,
          title: form.title.trim(),
          topic: form.topic.trim(),
          objectives: form.objectives.trim(),
          researchQuestions: form.researchQuestions.trim(),
          studyArea: form.studyArea.trim(),
          methodology: form.methodology.trim(),
          researchPeriod: form.researchPeriod.trim(),
          dataCollectionPeriod: form.dataCollectionPeriod.trim(),
          dataType: form.dataType,
          samplingTechnique: form.samplingTechnique,
          targetSampleSize: Number(form.targetSampleSize) || 0,
          description: form.description.trim(),
          status: form.status,
          gpsEnabled: form.gpsEnabled,
          anonymizeByDefault: form.anonymizeByDefault,
          defaultLanguage: 'both',
          hierarchyLevels: preset.levels.map((l) => ({ ...l })),
          createdBy: currentUser?.id || 'local',
          createdAt: now,
          updatedAt: now,
        };
        await db.projects.put(proj);
        await setActiveProjectId(newId);
        // Verify write actually persisted in IndexedDB
        const verified = await db.projects.get(newId);
        if (!verified) {
          throw new Error('Write verification failed — database did not retain the new project.');
        }
        await logAudit({
          projectId: newId,
          userId: currentUser?.id || 'local',
          userName: currentUser?.name || 'Researcher',
          action: 'CREATE_PROJECT',
          note: `Created project "${proj.title}" (${preset.name})`,
        });
        const { syncRecoveryMirrorFromDB } = await import('../../db/database');
        await syncRecoveryMirrorFromDB();
        notify(`Project "${proj.title}" created & verified in persistent storage!`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      console.error('Project save error:', err);
      notify(
        `FAILED to save project: ${(err as Error).message}. Your form is still open — please do NOT close this window.`,
        'error'
      );
    }
  };

  const handleDuplicate = async (p: ResearchProject) => {
    const now = new Date().toISOString();
    const newId = generateId('proj');
    const copy: ResearchProject = {
      ...p,
      id: newId,
      code: `${p.code}-COPY`,
      title: `${p.title} (Copy)`,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(copy);
    // Duplicate geo units & questionnaires structure (not responses)
    const oldGeo = await db.geoUnits.where('projectId').equals(p.id).toArray();
    const idMap = new Map<string, string>();
    for (const g of oldGeo) idMap.set(g.id, generateId('geo'));
    await db.geoUnits.bulkPut(
      oldGeo.map((g) => ({
        ...g,
        id: idMap.get(g.id)!,
        projectId: newId,
        parentId: g.parentId ? idMap.get(g.parentId) || null : null,
        createdAt: now,
        updatedAt: now,
      }))
    );
    const oldQs = await db.questionnaires.where('projectId').equals(p.id).toArray();
    for (const q of oldQs) {
      const newQId = generateId('q');
      const oldVers = await db.questionnaireVersions.where('questionnaireId').equals(q.id).toArray();
      let newLatestVId = '';
      for (const v of oldVers) {
        const newVId = generateId('qv');
        if (v.id === q.currentVersionId) newLatestVId = newVId;
        await db.questionnaireVersions.put({ ...v, id: newVId, questionnaireId: newQId, projectId: newId });
      }
      await db.questionnaires.put({ ...q, id: newQId, projectId: newId, currentVersionId: newLatestVId });
      if (q.id === p.activeQuestionnaireId) {
        await db.projects.update(newId, { activeQuestionnaireId: newQId });
      }
    }
    notify(`Duplicated "${p.title}" (structure & geo units copied; responses start clean).`, 'success');
  };

  const handleArchiveToggle = async (p: ResearchProject) => {
    const newStatus: ProjectStatus = p.status === 'archived' ? 'active' : 'archived';
    await db.projects.update(p.id, { status: newStatus, updatedAt: new Date().toISOString() });
    notify(newStatus === 'archived' ? 'Project archived.' : 'Project restored.', 'success');
  };

  const openDeleteModal = async (p: ResearchProject) => {
    setDeleteTarget(p);
    setPermMode(false);
    setDeleteConfirmText('');
    setDeleteImpact(null);
    try {
      const imp = await getProjectDeletionImpact(p.id);
      setDeleteImpact(imp);
    } catch {
      setDeleteImpact(null);
    }
  };

  const handleMoveToTrash = async () => {
    if (!deleteTarget) return;
    try {
      await moveProjectToTrash(deleteTarget.id, currentUser);
      notify(`Moved "${deleteTarget.title}" to Trash / Recycle Bin. You can restore it anytime.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(`Could not move project to Trash: ${(err as Error).message}`, 'error');
    }
  };

  const handlePermanentDelete = async () => {
    if (!deleteTarget) return;
    if (deleteConfirmText.trim() !== deleteTarget.title.trim()) {
      notify('Exact project title does not match. Permanent delete cancelled.', 'warning');
      return;
    }
    try {
      await permanentlyDeleteProject(deleteTarget.id, currentUser);
      notify(`Permanently deleted "${deleteTarget.title}". Other projects remain untouched.`, 'info');
      setDeleteTarget(null);
      setPermMode(false);
      setDeleteConfirmText('');
    } catch (err) {
      notify(`Permanent delete failed: ${(err as Error).message}`, 'error');
    }
  };

  const handleBackupProjectSnapshot = async (p: ResearchProject) => {
    const snap = await createBackupSnapshot('project', `${p.code} Safety Snapshot`, p.id);
    notify(`Local backup created for "${p.code}" (${snap.recordCount} responses).`, 'success');
  };

  const handleExportProject = async (p: ResearchProject) => {
    const snap = await createBackupSnapshot('project', `${p.code} Export`, p.id);
    triggerFileDownload(snap.payloadJson, `${p.code}_Project_Backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    notify(`Exported project "${p.code}" backup JSON.`, 'success');
  };

  const handleImportProject = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const check = await verifyBackupJson(text);
      if (!check.valid || !check.payload) {
        notify(check.error || 'Invalid project file.', 'error');
        return;
      }
      const res = await restoreFromBackupPayload(check.payload, 'merge');
      notify(`Imported ${res.projectsRestored} project(s) and ${res.responsesRestored} record(s).`, 'success');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleLoadSynthetic = async () => {
    setGeneratingDemo(true);
    try {
      await generateSyntheticDemoProject(60, currentUser?.id);
      notify('Created synthetic test project with 60 sample records.', 'success');
    } finally {
      setGeneratingDemo(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Research Projects"
        subtitle="Manage independent geographical & social science research projects. Each project has isolated questionnaires, geographical units, records, sampling plans, and analysis."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportProject} />
            <button type="button" className="ka-btn-secondary" onClick={() => setNav('trash')}>
              <Trash2 className="w-4 h-4" /> Trash ({trashedProjects.length})
            </button>
            <button type="button" className="ka-btn-secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4" /> Import Project
            </button>
            <button type="button" className="ka-btn-secondary" onClick={handleLoadSynthetic} disabled={generatingDemo}>
              <FlaskConical className="w-4 h-4" /> {generatingDemo ? 'Generating…' : 'Synthetic Test Project'}
            </button>
            <button type="button" className="ka-btn-primary" onClick={openCreate}>
              <Plus className="w-4 h-4" /> New Project
            </button>
          </>
        }
      />

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 mb-5">
        {(['all', 'active', 'archived'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
              filter === tab
                ? 'bg-brand-700 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50'
            }`}
          >
            {tab} ({tab === 'all' ? projects.length : tab === 'archived' ? projects.filter((p) => p.status === 'archived').length : projects.filter((p) => p.status !== 'archived').length})
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-6 h-6" />}
          title="No research projects found"
          description="Create a new project for your PhD, institutional, or field geography study, or import a previously exported project backup."
          action={
            <>
              <button type="button" className="ka-btn-primary" onClick={openCreate}>
                <Plus className="w-4 h-4" /> Create Project
              </button>
              <button type="button" className="ka-btn-secondary" onClick={handleLoadSynthetic}>
                <FlaskConical className="w-4 h-4" /> Load Synthetic Test Data
              </button>
            </>
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filtered.map((p) => {
            const isSelected = activeProject?.id === p.id;
            const recCount = responseCounts[p.id] || 0;
            return (
              <div
                key={p.id}
                className={`ka-card p-5 flex flex-col justify-between transition-all ${
                  isSelected ? 'ring-2 ring-brand-600/70' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-mono text-xs font-semibold text-brand-700 dark:text-brand-400">
                          {p.code}
                        </span>
                        <StatusBadge status={p.status} />
                        {isSelected && (
                          <span className="ka-badge bg-brand-700 text-white ring-brand-700">Active Workspace</span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {p.title}
                      </h3>
                      {p.topic && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{p.topic}</p>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-3 line-clamp-2">
                    {p.description || p.objectives || 'No description provided yet.'}
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-slate-400 block">Study Area</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate block">{p.studyArea || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Sampling</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate block capitalize">
                        {p.samplingTechnique.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Collected / Target</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {recCount} / {p.targetSampleSize}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Geo Levels</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {p.hierarchyLevels.length} levels · GPS {p.gpsEnabled ? 'On' : 'Off'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {!isSelected && p.status !== 'archived' && (
                      <button
                        type="button"
                        className="ka-btn-primary py-1.5 px-3 text-xs"
                        onClick={async () => {
                          await setActiveProjectId(p.id);
                          notify(`Switched workspace to ${p.code}`, 'info');
                        }}
                      >
                        Set Active
                      </button>
                    )}
                    {isSelected && (
                      <button type="button" className="ka-btn-primary py-1.5 px-3 text-xs" onClick={() => setNav('forms')}>
                        Open Forms
                      </button>
                    )}
                    <button type="button" className="ka-btn-ghost text-xs" onClick={() => openEdit(p)} title="Edit / Project Settings">
                      <Settings2 className="w-3.5 h-3.5" /> Edit / Settings
                    </button>
                    <button type="button" className="ka-btn-ghost text-xs" onClick={() => handleDuplicate(p)} title="Duplicate project">
                      <Copy className="w-3.5 h-3.5" /> Duplicate
                    </button>
                    <button type="button" className="ka-btn-ghost text-xs" onClick={() => handleBackupProjectSnapshot(p)} title="Save local backup snapshot">
                      <HardDrive className="w-3.5 h-3.5" /> Backup
                    </button>
                    <button type="button" className="ka-btn-ghost text-xs" onClick={() => handleExportProject(p)} title="Export project JSON">
                      <Download className="w-3.5 h-3.5" /> Export
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="ka-btn-ghost text-xs"
                      onClick={() => handleArchiveToggle(p)}
                      title={p.status === 'archived' ? 'Restore project' : 'Archive project'}
                    >
                      {p.status === 'archived' ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      className="ka-btn-ghost text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      onClick={() => void openDeleteModal(p)}
                      title="Delete project (Move to Trash or Permanent Delete)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Research Project' : 'Create Research Project'}
        subtitle="Define metadata, methodology, sampling target, and geographical hierarchy."
        size="lg"
        footer={
          <>
            <button type="button" className="ka-btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="project-form" className="ka-btn-primary">
              {editing ? 'Save Changes' : 'Create Project'}
            </button>
          </>
        }
      >
        <form id="project-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="ka-label">Project Code</label>
              <input className="ka-input font-mono" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="PRJ-01" />
            </div>
            <div className="sm:col-span-2">
              <label className="ka-label">Research Title *</label>
              <input className="ka-input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g., Spatial Pattern of Dairy Farming in Eastern UP" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="ka-label">Research Topic</label>
              <input className="ka-input" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder="Agricultural & Livestock Geography" />
            </div>
            <div>
              <label className="ka-label">Study Area</label>
              <input className="ka-input" value={form.studyArea} onChange={(e) => setForm({ ...form, studyArea: e.target.value })} placeholder="District / Region / River Basin" />
            </div>
          </div>

          {!editing && (
            <div>
              <label className="ka-label">Default Geographical Hierarchy Template (editable later)</label>
              <select className="ka-select" value={form.hierarchyPreset} onChange={(e) => setForm({ ...form, hierarchyPreset: e.target.value })}>
                {Object.entries(HIERARCHY_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.name} — {v.description}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="ka-label">Data Type</label>
              <select className="ka-select" value={form.dataType} onChange={(e) => setForm({ ...form, dataType: e.target.value as DataNature })}>
                <option value="primary">Primary Field Data</option>
                <option value="secondary">Secondary Data</option>
                <option value="both">Primary + Secondary</option>
              </select>
            </div>
            <div>
              <label className="ka-label">Sampling Technique</label>
              <select className="ka-select" value={form.samplingTechnique} onChange={(e) => setForm({ ...form, samplingTechnique: e.target.value as SamplingTechnique })}>
                {Object.entries(SAMPLING_TECHNIQUE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="ka-label">Target Sample Size</label>
              <input type="number" min={1} className="ka-input" value={form.targetSampleSize} onChange={(e) => setForm({ ...form, targetSampleSize: Number(e.target.value) })} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="ka-label">Research Period</label>
              <input className="ka-input" value={form.researchPeriod} onChange={(e) => setForm({ ...form, researchPeriod: e.target.value })} placeholder="2025–2028" />
            </div>
            <div>
              <label className="ka-label">Data Collection Period</label>
              <input className="ka-input" value={form.dataCollectionPeriod} onChange={(e) => setForm({ ...form, dataCollectionPeriod: e.target.value })} placeholder="Nov 2026 – Feb 2027" />
            </div>
            <div>
              <label className="ka-label">Project Status</label>
              <select className="ka-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          <div>
            <label className="ka-label">Research Objectives</label>
            <textarea rows={2} className="ka-input" value={form.objectives} onChange={(e) => setForm({ ...form, objectives: e.target.value })} placeholder="State the primary objectives of this study..." />
          </div>

          <div>
            <label className="ka-label">Research Questions</label>
            <textarea rows={2} className="ka-input" value={form.researchQuestions} onChange={(e) => setForm({ ...form, researchQuestions: e.target.value })} placeholder="Key research questions to evaluate..." />
          </div>

          <div>
            <label className="ka-label">Methodology & Description</label>
            <textarea rows={2} className="ka-input" value={form.methodology} onChange={(e) => setForm({ ...form, methodology: e.target.value })} placeholder="Describe survey schedule, tools, indices, GIS overlays..." />
          </div>

          <div className="flex flex-wrap gap-6 pt-2">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={form.gpsEnabled} onChange={(e) => setForm({ ...form, gpsEnabled: e.target.checked })} className="rounded text-brand-700" />
              <span>Enable GPS Coordinate Capture for this project</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={form.anonymizeByDefault} onChange={(e) => setForm({ ...form, anonymizeByDefault: e.target.checked })} className="rounded text-brand-700" />
              <span>Anonymize personal identifiers by default on export</span>
            </label>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setPermMode(false);
          setDeleteConfirmText('');
        }}
        title="Delete Research Project"
        subtitle={deleteTarget ? `Project: ${deleteTarget.title} (${deleteTarget.code})` : ''}
        size="md"
        footer={
          <>
            <button
              type="button"
              className="ka-btn-secondary"
              onClick={() => {
                setDeleteTarget(null);
                setPermMode(false);
                setDeleteConfirmText('');
              }}
            >
              Cancel
            </button>
            {deleteTarget && (
              <button
                type="button"
                className="ka-btn-secondary"
                onClick={() => void handleExportProject(deleteTarget)}
              >
                <Download className="w-3.5 h-3.5" />
                Backup First
              </button>
            )}
            {!permMode ? (
              <button type="button" className="ka-btn-primary" onClick={handleMoveToTrash}>
                <Trash2 className="w-4 h-4" />
                Move to Trash
              </button>
            ) : (
              <button
                type="button"
                className="ka-btn-danger"
                disabled={!deleteTarget || deleteConfirmText.trim() !== deleteTarget.title.trim()}
                onClick={handlePermanentDelete}
              >
                <Trash2 className="w-4 h-4" />
                Permanent Delete
              </button>
            )}
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>{deleteTarget.title}</strong> currently contains linked research data. Deleting this project will <strong>never</strong> affect any other project.
              </div>
            </div>

            {deleteImpact && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-center bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg text-xs">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.responses}</div>
                  <div className="text-[10px] text-slate-500">Responses</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.questionnaires}</div>
                  <div className="text-[10px] text-slate-500">Forms</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.geoUnits}</div>
                  <div className="text-[10px] text-slate-500">Geo Units</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.attachments}</div>
                  <div className="text-[10px] text-slate-500">Attachments</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.samplingPlans}</div>
                  <div className="text-[10px] text-slate-500">Sampling Plans</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.livestockRecords}</div>
                  <div className="text-[10px] text-slate-500">Livestock Recs</div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{deleteImpact.sourceDocuments}</div>
                  <div className="text-[10px] text-slate-500">Source Docs</div>
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="delmode"
                  checked={!permMode}
                  onChange={() => setPermMode(false)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">Move to Trash / Recycle Bin (Recommended)</strong> — Safely hides this project and keeps all responses, forms, and attachments restorable anytime.
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="delmode"
                  checked={permMode}
                  onChange={() => setPermMode(true)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-red-600 dark:text-red-400">Permanent Delete</strong> — Immediately erases this project and all linked records above. Cannot be undone!
                </span>
              </label>
            </div>

            {permMode && (
              <div>
                <label className="ka-label">
                  Re-type exact project title to unlock Permanent Delete:{' '}
                  <span className="font-mono font-bold text-red-600 normal-case">{deleteTarget.title}</span>
                </label>
                <input
                  type="text"
                  className="ka-input mt-1"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type exact project name"
                  autoFocus
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
