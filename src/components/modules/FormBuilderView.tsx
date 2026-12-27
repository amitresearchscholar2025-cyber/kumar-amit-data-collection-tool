import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  FileEdit,
  GitCompare,
  History,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, logAudit } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type {
  ConditionOperator,
  CustomValidationRule,
  FormSection,
  QuestionDef,
  Questionnaire,
  QuestionnaireVersion,
  QuestionOption,
  QuestionType,
} from '../../types';
import { QUESTION_TYPE_CATALOG } from '../../data/presets';
import { DEFAULT_REPEAT_FIELDS_MAP } from '../../data/templates';
import { generateId } from '../../lib/security';
import { slugifyVariableName } from '../../lib/logic';
import { triggerFileDownload } from '../../lib/excelExport';
import { EmptyState, Modal, NoProjectBanner, PageHeader, StatusBadge } from '../ui/Common';

export const FormBuilderView: React.FC = () => {
  const { activeProject, currentUser, notify, setNav } = useApp();
  const [subTab, setSubTab] = useState<'forms' | 'builder' | 'templates'>('forms');
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [draftSections, setDraftSections] = useState<FormSection[]>([]);
  const [draftQuestions, setDraftQuestions] = useState<QuestionDef[]>([]);
  const [draftRules, setDraftRules] = useState<CustomValidationRule[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [changeSummary, setChangeSummary] = useState('');
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [compareIds, setCompareIds] = useState<[string, string]>(['', '']);
  const [addTypeModal, setAddTypeModal] = useState(false);
  const [rulesModal, setRulesModal] = useState(false);
  const [newRule, setNewRule] = useState<Omit<CustomValidationRule, 'id'>>({
    name: '',
    expression: '',
    message: '',
    severity: 'warning',
    field: '',
  });
  const importRef = useRef<HTMLInputElement>(null);

  const projectForms = useLiveQuery(
    () => (activeProject ? db.questionnaires.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const templates = useLiveQuery(() => db.questionnaires.filter((q) => q.isTemplate).toArray(), [], []) || [];
  const allVersions = useLiveQuery(() => db.questionnaireVersions.toArray(), [], []) || [];
  const projectResponses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const activeQuestionnaire = projectForms.find((q) => q.id === editingQId) || null;
  const activeVersions = useMemo(
    () =>
      allVersions
        .filter((v) => v.questionnaireId === editingQId)
        .sort((a, b) => b.versionNumber - a.versionNumber),
    [allVersions, editingQId]
  );

  const existingResponsesForForm = useMemo(
    () => projectResponses.filter((r) => r.questionnaireId === editingQId).length,
    [projectResponses, editingQId]
  );

  if (!activeProject) {
    return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  }

  const openBuilder = async (q: Questionnaire) => {
    const ver = await db.questionnaireVersions.get(q.currentVersionId);
    if (!ver) {
      notify('Questionnaire version not found.', 'error');
      return;
    }
    setEditingQId(q.id);
    setDraftSections(JSON.parse(JSON.stringify(ver.sections)));
    setDraftQuestions(JSON.parse(JSON.stringify(ver.questions)));
    setDraftRules(JSON.parse(JSON.stringify(ver.validationRules || [])));
    setSelectedSectionId(ver.sections[0]?.id || '');
    setSelectedQuestionId(ver.questions[0]?.id || null);
    setChangeSummary('');
    setSubTab('builder');
  };

  const createBlankForm = async () => {
    const now = new Date().toISOString();
    const qId = generateId('q');
    const vId = generateId('qv');
    const secId = generateId('sec');
    const q: Questionnaire = {
      id: qId,
      projectId: activeProject.id,
      title: 'New Custom Survey Schedule',
      titleHi: 'नया कस्टम सर्वेक्षण प्रपत्र',
      description: 'Customized questionnaire for field data collection.',
      category: 'Custom',
      isTemplate: false,
      currentVersion: 1,
      currentVersionId: vId,
      status: 'published',
      createdBy: currentUser?.id || 'local',
      createdAt: now,
      updatedAt: now,
    };
    const v: QuestionnaireVersion = {
      id: vId,
      questionnaireId: qId,
      projectId: activeProject.id,
      versionNumber: 1,
      versionLabel: 'v1.0',
      changeSummary: 'Initial blank questionnaire',
      sections: [{ id: secId, title: '1. Basic Information', titleHi: '1. मूलभूत जानकारी', order: 0 }],
      questions: [],
      validationRules: [],
      isPublished: true,
      createdBy: currentUser?.id || 'local',
      createdAt: now,
    };
    await db.questionnaires.put(q);
    await db.questionnaireVersions.put(v);
    if (!activeProject.activeQuestionnaireId) {
      await db.projects.update(activeProject.id, { activeQuestionnaireId: qId });
    }
    notify('Created blank questionnaire.', 'success');
    await openBuilder(q);
  };

  const cloneTemplateToProject = async (tpl: Questionnaire) => {
    const tplVer = await db.questionnaireVersions.get(tpl.currentVersionId);
    if (!tplVer) return;
    const now = new Date().toISOString();
    const qId = generateId('q');
    const vId = generateId('qv');
    const newQ: Questionnaire = {
      ...tpl,
      id: qId,
      projectId: activeProject.id,
      isTemplate: false,
      currentVersion: 1,
      currentVersionId: vId,
      status: 'published',
      createdBy: currentUser?.id || 'local',
      createdAt: now,
      updatedAt: now,
    };
    const newV: QuestionnaireVersion = {
      ...tplVer,
      id: vId,
      questionnaireId: qId,
      projectId: activeProject.id,
      versionNumber: 1,
      versionLabel: 'v1.0',
      changeSummary: `Cloned from template: ${tpl.title}`,
      createdBy: currentUser?.id || 'local',
      createdAt: now,
    };
    await db.questionnaires.put(newQ);
    await db.questionnaireVersions.put(newV);
    await db.projects.update(activeProject.id, { activeQuestionnaireId: qId });
    notify(`Added "${tpl.title}" to project and set as active survey.`, 'success');
    await openBuilder(newQ);
  };

  const saveAsTemplate = async () => {
    if (!activeQuestionnaire) return;
    const now = new Date().toISOString();
    const tplId = generateId('tpl');
    const vId = generateId('tplv');
    await db.questionnaires.put({
      ...activeQuestionnaire,
      id: tplId,
      projectId: null,
      isTemplate: true,
      title: `${activeQuestionnaire.title} (Custom Template)`,
      currentVersion: 1,
      currentVersionId: vId,
      createdAt: now,
      updatedAt: now,
    });
    await db.questionnaireVersions.put({
      id: vId,
      questionnaireId: tplId,
      projectId: null,
      versionNumber: 1,
      versionLabel: 'v1.0',
      changeSummary: 'Saved as reusable custom template',
      sections: draftSections,
      questions: draftQuestions,
      validationRules: draftRules,
      isPublished: true,
      createdBy: currentUser?.id || 'local',
      createdAt: now,
    });
    notify('Saved current form as a reusable template!', 'success');
  };

  const handleExportTemplateJson = async (q: Questionnaire) => {
    const v = await db.questionnaireVersions.get(q.currentVersionId);
    if (!v) return;
    const bundle = { format: 'KumarAmit-Questionnaire-v1', questionnaire: q, version: v };
    triggerFileDownload(JSON.stringify(bundle, null, 2), `${slugifyVariableName(q.title)}.json`, 'application/json');
    notify('Exported questionnaire template JSON.', 'success');
  };

  const handleImportTemplateJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.format !== 'KumarAmit-Questionnaire-v1') {
        notify('Invalid questionnaire JSON format.', 'error');
        return;
      }
      const now = new Date().toISOString();
      const qId = generateId('q');
      const vId = generateId('qv');
      const newQ: Questionnaire = {
        ...parsed.questionnaire,
        id: qId,
        projectId: activeProject.id,
        isTemplate: false,
        currentVersion: 1,
        currentVersionId: vId,
        createdAt: now,
        updatedAt: now,
      };
      await db.questionnaires.put(newQ);
      await db.questionnaireVersions.put({
        ...parsed.version,
        id: vId,
        questionnaireId: qId,
        projectId: activeProject.id,
        versionNumber: 1,
        createdAt: now,
      });
      notify(`Imported questionnaire "${newQ.title}".`, 'success');
    } catch (err) {
      notify(`Import failed: ${(err as Error).message}`, 'error');
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  };

  /**
   * TRUE VERSION CONTROL:
   * If responses already exist for the active questionnaire version, ALWAYS create a NEW version snapshot
   * so historical responses remain strictly bound to their original questionnaire schema!
   */
  const handlePublishVersion = async (forceNewVersion = false) => {
    if (!activeQuestionnaire) return;
    const now = new Date().toISOString();
    const curVer = activeVersions[0];
    const responsesOnCurrent = curVer
      ? projectResponses.filter((r) => r.questionnaireVersionId === curVer.id).length
      : 0;

    const shouldCreateNew = forceNewVersion || responsesOnCurrent > 0;

    if (shouldCreateNew) {
      const nextNum = (curVer?.versionNumber || activeQuestionnaire.currentVersion) + 1;
      const newVId = generateId('qv');
      const newV: QuestionnaireVersion = {
        id: newVId,
        questionnaireId: activeQuestionnaire.id,
        projectId: activeProject.id,
        versionNumber: nextNum,
        versionLabel: `v${nextNum}.0`,
        changeSummary:
          changeSummary.trim() ||
          `Updated questionnaire (${responsesOnCurrent} historical response(s) preserved on v${curVer?.versionNumber || 1}.0)`,
        sections: draftSections,
        questions: draftQuestions,
        validationRules: draftRules,
        isPublished: true,
        createdBy: currentUser?.id || 'local',
        createdAt: now,
      };
      await db.questionnaireVersions.put(newV);
      await db.questionnaires.update(activeQuestionnaire.id, {
        currentVersion: nextNum,
        currentVersionId: newVId,
        updatedAt: now,
      });
      await logAudit({
        projectId: activeProject.id,
        userId: currentUser?.id || 'local',
        userName: currentUser?.name || 'Researcher',
        action: 'NEW_QUESTIONNAIRE_VERSION',
        note: `Created v${nextNum}.0 of "${activeQuestionnaire.title}" preserving ${responsesOnCurrent} responses on v${curVer?.versionNumber || 1}.0.`,
      });
      notify(
        `Saved as NEW version v${nextNum}.0! Original ${responsesOnCurrent} response(s) remain safely linked to v${curVer?.versionNumber || 1}.0.`,
        'success'
      );
    } else if (curVer) {
      await db.questionnaireVersions.update(curVer.id, {
        sections: draftSections,
        questions: draftQuestions,
        validationRules: draftRules,
        changeSummary: changeSummary.trim() || curVer.changeSummary,
      });
      await db.questionnaires.update(activeQuestionnaire.id, { updatedAt: now });
      notify(`Saved changes to v${curVer.versionNumber}.0 (no responses collected yet on this version).`, 'success');
    }
    setChangeSummary('');
  };

  // Builder mutations
  const addSection = () => {
    const id = generateId('sec');
    const sec: FormSection = {
      id,
      title: `${draftSections.length + 1}. New Section`,
      titleHi: '',
      order: draftSections.length,
    };
    setDraftSections([...draftSections, sec]);
    setSelectedSectionId(id);
  };

  const addQuestion = (type: QuestionType) => {
    const secId = selectedSectionId || draftSections[0]?.id || generateId('sec');
    if (!draftSections.some((s) => s.id === secId)) {
      setDraftSections([...draftSections, { id: secId, title: '1. General', order: 0 }]);
      setSelectedSectionId(secId);
    }
    const meta = QUESTION_TYPE_CATALOG.find((t) => t.type === type)!;
    const idx = draftQuestions.filter((q) => q.sectionId === secId).length;
    const qId = generateId('q');
    const isRepeat = [
      'repeating_group',
      'household_members',
      'livestock_records',
      'agricultural_records',
      'multiple_observations',
    ].includes(type);
    const repeatNames: Record<string, string> = {
      household_members: 'Household_Members',
      livestock_records: 'Livestock_Records',
      agricultural_records: 'Agricultural_Records',
      multiple_observations: 'Observation_Records',
      repeating_group: `Custom_Group_${draftQuestions.length + 1}`,
    };

    const newQ: QuestionDef = {
      id: qId,
      sectionId: secId,
      order: idx,
      type,
      variableName: `${slugifyVariableName(meta.label)}_${draftQuestions.length + 1}`,
      label: meta.label,
      labelHi: meta.labelHi,
      required: false,
      options: ['single_choice', 'multiple_choice', 'dropdown', 'ranking'].includes(type)
        ? [
            { code: 'opt_1', label: 'Option 1', labelHi: 'विकल्प 1' },
            { code: 'opt_2', label: 'Option 2', labelHi: 'विकल्प 2' },
          ]
        : type === 'yes_no'
          ? [
              { code: 'Yes', label: 'Yes', labelHi: 'हाँ' },
              { code: 'No', label: 'No', labelHi: 'नहीं' },
            ]
          : undefined,
      matrixRows: type === 'matrix' ? [{ code: 'r1', label: 'Row 1' }, { code: 'r2', label: 'Row 2' }] : undefined,
      matrixCols: type === 'matrix' ? [{ code: 'low', label: 'Low' }, { code: 'med', label: 'Medium' }, { code: 'high', label: 'High' }] : undefined,
      scaleMin: type === 'rating_scale' || type === 'linear_scale' ? 1 : undefined,
      scaleMax: type === 'rating_scale' || type === 'linear_scale' ? 5 : undefined,
      repeatGroupKey: isRepeat ? repeatNames[type] : undefined,
      repeatFields: isRepeat ? JSON.parse(JSON.stringify(DEFAULT_REPEAT_FIELDS_MAP[type] || [])) : undefined,
    };
    setDraftQuestions([...draftQuestions, newQ]);
    setSelectedQuestionId(qId);
    setAddTypeModal(false);
  };

  const updateQuestion = (id: string, patch: Partial<QuestionDef>) => {
    setDraftQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const duplicateQuestion = (q: QuestionDef) => {
    const copy: QuestionDef = {
      ...JSON.parse(JSON.stringify(q)),
      id: generateId('q'),
      variableName: `${q.variableName}_copy`,
      label: `${q.label} (Copy)`,
      order: q.order + 1,
    };
    setDraftQuestions([...draftQuestions, copy]);
    setSelectedQuestionId(copy.id);
  };

  const deleteQuestion = (id: string) => {
    setDraftQuestions((prev) => prev.filter((q) => q.id !== id));
    if (selectedQuestionId === id) setSelectedQuestionId(null);
  };

  const moveQuestion = (qId: string, dir: -1 | 1) => {
    const secQs = draftQuestions.filter((q) => q.sectionId === selectedSectionId).sort((a, b) => a.order - b.order);
    const idx = secQs.findIndex((q) => q.id === qId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= secQs.length) return;
    [secQs[idx], secQs[target]] = [secQs[target], secQs[idx]];
    const orderMap = new Map(secQs.map((q, i) => [q.id, i]));
    setDraftQuestions((prev) => prev.map((q) => (orderMap.has(q.id) ? { ...q, order: orderMap.get(q.id)! } : q)));
  };

  const selectedQ = draftQuestions.find((q) => q.id === selectedQuestionId) || null;
  const sectionQuestions = draftQuestions
    .filter((q) => q.sectionId === selectedSectionId)
    .sort((a, b) => a.order - b.order);

  // Version diff computation
  const versionDiff = useMemo(() => {
    const [aId, bId] = compareIds;
    const va = activeVersions.find((v) => v.id === aId);
    const vb = activeVersions.find((v) => v.id === bId);
    if (!va || !vb) return null;
    const aMap = new Map(va.questions.map((q) => [q.variableName, q]));
    const bMap = new Map(vb.questions.map((q) => [q.variableName, q]));
    const added = vb.questions.filter((q) => !aMap.has(q.variableName));
    const removed = va.questions.filter((q) => !bMap.has(q.variableName));
    const changed = vb.questions.filter((q) => {
      const prev = aMap.get(q.variableName);
      return prev && (prev.label !== q.label || prev.type !== q.type || prev.required !== q.required);
    });
    return { va, vb, added, removed, changed };
  }, [compareIds, activeVersions]);

  return (
    <div>
      <PageHeader
        title="Custom Questionnaire Builder"
        subtitle="Build customized bilingual research forms with 26 question types, conditional skip logic, calculated fields, repeating household/livestock records, and immutable version control."
        badge={activeProject.code}
        actions={
          <>
            <input ref={importRef} type="file" accept=".json" className="hidden" onChange={handleImportTemplateJson} />
            <button type="button" className="ka-btn-secondary" onClick={() => importRef.current?.click()}>
              <Upload className="w-4 h-4" /> Import JSON
            </button>
            <button type="button" className="ka-btn-primary" onClick={createBlankForm}>
              <Plus className="w-4 h-4" /> New Blank Form
            </button>
          </>
        }
      />

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <button
          type="button"
          onClick={() => setSubTab('forms')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${
            subTab === 'forms' ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <FileEdit className="w-4 h-4" /> Project Forms ({projectForms.length})
        </button>
        {activeQuestionnaire && (
          <button
            type="button"
            onClick={() => setSubTab('builder')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${
              subTab === 'builder' ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
            }`}
          >
            <EditBuilderIcon /> Visual Builder ({activeQuestionnaire.title.slice(0, 22)})
          </button>
        )}
        <button
          type="button"
          onClick={() => setSubTab('templates')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${
            subTab === 'templates' ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <BookOpen className="w-4 h-4" /> Editable Templates ({templates.length})
        </button>
      </div>

      {/* TAB 1: Project Forms */}
      {subTab === 'forms' && (
        projectForms.length === 0 ? (
          <EmptyState
            icon={<FileEdit className="w-6 h-6" />}
            title="No Questionnaires in This Project Yet"
            description="Start from a blank form or clone one of 12 editable geographical research templates (Household, Village, Population, Agriculture, Livestock, Land Use, Water, Climate & more)."
            action={
              <>
                <button type="button" className="ka-btn-primary" onClick={() => setSubTab('templates')}>
                  <BookOpen className="w-4 h-4" /> Browse 12 Templates
                </button>
                <button type="button" className="ka-btn-secondary" onClick={createBlankForm}>
                  <Plus className="w-4 h-4" /> Create Blank Form
                </button>
              </>
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {projectForms.map((q) => {
              const isActive = activeProject.activeQuestionnaireId === q.id;
              const vCount = allVersions.filter((v) => v.questionnaireId === q.id).length;
              const rCount = projectResponses.filter((r) => r.questionnaireId === q.id).length;
              return (
                <div key={q.id} className={`ka-card p-5 ${isActive ? 'ring-2 ring-brand-600/70' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="ka-badge bg-brand-50 text-brand-700 ring-brand-600/20 dark:bg-brand-950 dark:text-brand-300 font-mono">
                          v{q.currentVersion}.0
                        </span>
                        <StatusBadge status={q.status} />
                        {isActive && <span className="ka-badge bg-brand-700 text-white ring-brand-700">Active Survey</span>}
                      </div>
                      <h3 className="font-bold text-slate-900 dark:text-slate-100">{q.title}</h3>
                      {q.titleHi && <p className="text-xs text-slate-500">{q.titleHi}</p>}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-2">{q.description}</p>
                  <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span>Versions: <strong>{vCount}</strong></span>
                    <span>Responses: <strong>{rCount}</strong></span>
                    <span>Category: <strong>{q.category}</strong></span>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button type="button" className="ka-btn-primary text-xs py-1.5" onClick={() => openBuilder(q)}>
                      <FileEdit className="w-3.5 h-3.5" /> Open Builder
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        className="ka-btn-secondary text-xs py-1.5"
                        onClick={async () => {
                          await db.projects.update(activeProject.id, { activeQuestionnaireId: q.id });
                          notify(`Set "${q.title}" as active survey form.`, 'success');
                        }}
                      >
                        <Check className="w-3.5 h-3.5" /> Set Active
                      </button>
                    )}
                    <button type="button" className="ka-btn-ghost text-xs" onClick={() => handleExportTemplateJson(q)}>
                      <Download className="w-3.5 h-3.5" /> Export JSON
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 2: Visual Form Builder */}
      {subTab === 'builder' && activeQuestionnaire && (
        <div className="space-y-4">
          {/* Builder Toolbar */}
          <div className="ka-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
              <input
                className="ka-input font-semibold text-sm py-1.5 sm:w-72"
                value={activeQuestionnaire.title}
                onChange={(e) => db.questionnaires.update(activeQuestionnaire.id, { title: e.target.value })}
              />
              <span className="ka-badge bg-brand-50 text-brand-700 ring-brand-600/20 font-mono">
                v{activeQuestionnaire.currentVersion}.0 · {existingResponsesForForm} responses
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => setRulesModal(true)}>
                <ShieldAlert className="w-3.5 h-3.5" /> Consistency Rules ({draftRules.length})
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs py-1.5"
                onClick={() => {
                  if (activeVersions.length >= 2) {
                    setCompareIds([activeVersions[1].id, activeVersions[0].id]);
                  }
                  setShowVersionModal(true);
                }}
              >
                <History className="w-3.5 h-3.5" /> Version History ({activeVersions.length})
              </button>
              <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={saveAsTemplate}>
                <Copy className="w-3.5 h-3.5" /> Save as Template
              </button>
              <button type="button" className="ka-btn-primary text-xs py-1.5" onClick={() => handlePublishVersion(false)}>
                <Save className="w-3.5 h-3.5" />
                {existingResponsesForForm > 0 ? 'Save as New Version' : 'Save Form'}
              </button>
            </div>
          </div>

          {existingResponsesForForm > 0 && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <History className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Version Control Active:</strong> {existingResponsesForForm} response(s) are already linked to existing versions. Saving your edits will automatically create a <strong>new immutable version</strong> without altering historical data.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Sections */}
            <div className="lg:col-span-3 ka-card p-3 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sections</span>
                <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={addSection}>
                  + Add
                </button>
              </div>
              <div className="space-y-1">
                {draftSections.sort((a, b) => a.order - b.order).map((sec) => {
                  const cnt = draftQuestions.filter((q) => q.sectionId === sec.id).length;
                  const active = selectedSectionId === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSelectedSectionId(sec.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium transition-colors flex items-center justify-between gap-2 ${
                        active ? 'bg-brand-700 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="truncate">{sec.title}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[10px] ${active ? 'bg-white/20' : 'bg-slate-200 dark:bg-slate-700'}`}>
                        {cnt}
                      </span>
                    </button>
                  );
                })}
              </div>
              {selectedSectionId && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <input
                    className="ka-input text-xs py-1.5"
                    placeholder="Section Title (EN)"
                    value={draftSections.find((s) => s.id === selectedSectionId)?.title || ''}
                    onChange={(e) =>
                      setDraftSections((prev) => prev.map((s) => (s.id === selectedSectionId ? { ...s, title: e.target.value } : s)))
                    }
                  />
                  <input
                    className="ka-input text-xs py-1.5"
                    placeholder="Section Title (Hindi)"
                    value={draftSections.find((s) => s.id === selectedSectionId)?.titleHi || ''}
                    onChange={(e) =>
                      setDraftSections((prev) => prev.map((s) => (s.id === selectedSectionId ? { ...s, titleHi: e.target.value } : s)))
                    }
                  />
                </div>
              )}
              <div className="pt-2">
                <input
                  className="ka-input text-xs py-1.5"
                  placeholder="Version change summary note…"
                  value={changeSummary}
                  onChange={(e) => setChangeSummary(e.target.value)}
                />
              </div>
            </div>

            {/* Center: Question List */}
            <div className="lg:col-span-5 ka-card p-3 space-y-2">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Questions ({sectionQuestions.length})
                </span>
                <button type="button" className="ka-btn-primary py-1 px-2.5 text-xs" onClick={() => setAddTypeModal(true)}>
                  <Plus className="w-3.5 h-3.5" /> Add Question
                </button>
              </div>
              {sectionQuestions.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No questions in this section. Click <strong>Add Question</strong> to choose from 26 research field types.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[60vh] overflow-y-auto pr-1">
                  {sectionQuestions.map((q, idx) => {
                    const selected = q.id === selectedQuestionId;
                    return (
                      <div
                        key={q.id}
                        onClick={() => setSelectedQuestionId(q.id)}
                        className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                          selected
                            ? 'border-brand-600 bg-brand-50/70 dark:bg-brand-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {q.label} {q.required && <span className="text-red-500">*</span>}
                            </div>
                            {q.labelHi && <div className="text-[11px] text-slate-500 truncate">{q.labelHi}</div>}
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {q.variableName}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-100/70 dark:bg-brand-900/50 text-brand-800 dark:text-brand-300">
                                {q.type.replace(/_/g, ' ')}
                              </span>
                              {q.condition?.rules?.length ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-ochre-100 text-ochre-800 dark:bg-ochre-950 dark:text-ochre-300">
                                  Conditional
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className="ka-btn-ghost p-1" onClick={() => moveQuestion(q.id, -1)} disabled={idx === 0}>
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button type="button" className="ka-btn-ghost p-1" onClick={() => moveQuestion(q.id, 1)} disabled={idx === sectionQuestions.length - 1}>
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button type="button" className="ka-btn-ghost p-1" onClick={() => duplicateQuestion(q)}>
                              <Copy className="w-3 h-3" />
                            </button>
                            <button type="button" className="ka-btn-ghost p-1 text-red-600" onClick={() => deleteQuestion(q.id)}>
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Question Property Inspector */}
            <div className="lg:col-span-4 ka-card p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              {!selectedQ ? (
                <div className="text-center py-10 text-xs text-slate-400">
                  Select a question to customize its labels, variable name, options, validation rules, formula, or conditional logic.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-400">
                      Properties: {selectedQ.type.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div>
                    <label className="ka-label">Question Title (English)</label>
                    <input className="ka-input text-xs" value={selectedQ.label} onChange={(e) => updateQuestion(selectedQ.id, { label: e.target.value })} />
                  </div>
                  <div>
                    <label className="ka-label">Hindi Label (हिंदी)</label>
                    <input className="ka-input text-xs" value={selectedQ.labelHi || ''} onChange={(e) => updateQuestion(selectedQ.id, { labelHi: e.target.value })} placeholder="हिंदी में प्रश्न लिखें" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="ka-label">Variable Name</label>
                      <input
                        className="ka-input text-xs font-mono"
                        value={selectedQ.variableName}
                        onChange={(e) => updateQuestion(selectedQ.id, { variableName: slugifyVariableName(e.target.value) })}
                      />
                    </div>
                    <div>
                      <label className="ka-label">Measurement Unit</label>
                      <input className="ka-input text-xs" placeholder="ha, kg, INR, yrs" value={selectedQ.unit || ''} onChange={(e) => updateQuestion(selectedQ.id, { unit: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="ka-label">Description / Investigator Help</label>
                    <textarea rows={2} className="ka-input text-xs" value={selectedQ.description || ''} onChange={(e) => updateQuestion(selectedQ.id, { description: e.target.value })} />
                  </div>

                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={selectedQ.required} onChange={(e) => updateQuestion(selectedQ.id, { required: e.target.checked })} />
                      Required
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(selectedQ.isPersonalIdentifier)} onChange={(e) => updateQuestion(selectedQ.id, { isPersonalIdentifier: e.target.checked })} />
                      Personal Identifier (PII)
                    </label>
                  </div>

                  {(selectedQ.type === 'integer' || selectedQ.type === 'decimal') && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="ka-label">Min</label>
                        <input type="number" className="ka-input text-xs" value={selectedQ.min ?? ''} onChange={(e) => updateQuestion(selectedQ.id, { min: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      </div>
                      <div>
                        <label className="ka-label">Max</label>
                        <input type="number" className="ka-input text-xs" value={selectedQ.max ?? ''} onChange={(e) => updateQuestion(selectedQ.id, { max: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      </div>
                      <div>
                        <label className="ka-label">Decimals</label>
                        <input type="number" min={0} max={6} className="ka-input text-xs" value={selectedQ.decimalPrecision ?? ''} onChange={(e) => updateQuestion(selectedQ.id, { decimalPrecision: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      </div>
                    </div>
                  )}

                  {selectedQ.type === 'calculated' && (
                    <div>
                      <label className="ka-label">Calculation Formula</label>
                      <input
                        className="ka-input text-xs font-mono"
                        placeholder="{irrigated_land_ha} + {rainfed_land_ha}"
                        value={selectedQ.formula || ''}
                        onChange={(e) => updateQuestion(selectedQ.id, { formula: e.target.value })}
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Use <code>{'{variable_name}'}</code>, <code>COUNT_REPEAT(Sheet)</code>, or <code>SUM_REPEAT(Sheet, field)</code>.
                      </p>
                    </div>
                  )}

                  {selectedQ.options && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="ka-label mb-0">Answer Options</label>
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand-700"
                          onClick={() => {
                            const nextOpt: QuestionOption = {
                              code: `opt_${(selectedQ.options?.length || 0) + 1}`,
                              label: `Option ${(selectedQ.options?.length || 0) + 1}`,
                              labelHi: '',
                            };
                            updateQuestion(selectedQ.id, { options: [...(selectedQ.options || []), nextOpt] });
                          }}
                        >
                          + Option
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {selectedQ.options.map((opt, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1 items-center">
                            <input
                              className="ka-input text-[11px] py-1 px-1.5 font-mono col-span-3"
                              placeholder="code"
                              value={opt.code}
                              onChange={(e) => {
                                const arr = [...selectedQ.options!];
                                arr[idx] = { ...arr[idx], code: e.target.value };
                                updateQuestion(selectedQ.id, { options: arr });
                              }}
                            />
                            <input
                              className="ka-input text-[11px] py-1 px-1.5 col-span-4"
                              placeholder="Label EN"
                              value={opt.label}
                              onChange={(e) => {
                                const arr = [...selectedQ.options!];
                                arr[idx] = { ...arr[idx], label: e.target.value };
                                updateQuestion(selectedQ.id, { options: arr });
                              }}
                            />
                            <input
                              className="ka-input text-[11px] py-1 px-1.5 col-span-4"
                              placeholder="हिंदी"
                              value={opt.labelHi || ''}
                              onChange={(e) => {
                                const arr = [...selectedQ.options!];
                                arr[idx] = { ...arr[idx], labelHi: e.target.value };
                                updateQuestion(selectedQ.id, { options: arr });
                              }}
                            />
                            <button
                              type="button"
                              className="text-red-500 p-1 col-span-1"
                              onClick={() => updateQuestion(selectedQ.id, { options: selectedQ.options!.filter((_, i) => i !== idx) })}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedQ.repeatFields && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                      <label className="ka-label">Repeating Sheet Name (Excel Link)</label>
                      <input
                        className="ka-input text-xs font-mono mb-2"
                        value={selectedQ.repeatGroupKey || ''}
                        onChange={(e) => updateQuestion(selectedQ.id, { repeatGroupKey: e.target.value.replace(/\s+/g, '_') })}
                      />
                      <div className="text-[11px] text-slate-500">
                        Sub-fields: {selectedQ.repeatFields.map((f) => f.label).join(', ')}
                      </div>
                    </div>
                  )}

                  {/* Conditional Logic Builder */}
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="ka-label mb-0">Conditional Visibility Logic</label>
                      <button
                        type="button"
                        className="text-xs font-semibold text-brand-700"
                        onClick={() => {
                          const existing = selectedQ.condition || { logic: 'AND', rules: [] };
                          updateQuestion(selectedQ.id, {
                            condition: {
                              ...existing,
                              rules: [...existing.rules, { sourceVariable: '', operator: 'equals', value: '' }],
                            },
                          });
                        }}
                      >
                        + Rule
                      </button>
                    </div>
                    {selectedQ.condition?.rules.map((rule, rIdx) => (
                      <div key={rIdx} className="grid grid-cols-12 gap-1 mb-1.5 items-center">
                        <select
                          className="ka-select text-[11px] py-1 px-1 col-span-4"
                          value={rule.sourceVariable}
                          onChange={(e) => {
                            const rules = [...selectedQ.condition!.rules];
                            rules[rIdx] = { ...rules[rIdx], sourceVariable: e.target.value };
                            updateQuestion(selectedQ.id, { condition: { ...selectedQ.condition!, rules } });
                          }}
                        >
                          <option value="">Source var…</option>
                          {draftQuestions
                            .filter((dq) => dq.id !== selectedQ.id && dq.type !== 'section_heading' && dq.type !== 'info_text')
                            .map((dq) => (
                              <option key={dq.id} value={dq.variableName}>{dq.variableName}</option>
                            ))}
                        </select>
                        <select
                          className="ka-select text-[11px] py-1 px-1 col-span-3"
                          value={rule.operator}
                          onChange={(e) => {
                            const rules = [...selectedQ.condition!.rules];
                            rules[rIdx] = { ...rules[rIdx], operator: e.target.value as ConditionOperator };
                            updateQuestion(selectedQ.id, { condition: { ...selectedQ.condition!, rules } });
                          }}
                        >
                          <option value="equals">=</option>
                          <option value="not_equals">≠</option>
                          <option value="greater_than">&gt;</option>
                          <option value="less_than">&lt;</option>
                          <option value="contains">contains</option>
                          <option value="is_not_empty">not empty</option>
                        </select>
                        <input
                          className="ka-input text-[11px] py-1 px-1.5 col-span-4"
                          placeholder="Value (e.g. Yes)"
                          value={String(rule.value ?? '')}
                          onChange={(e) => {
                            const rules = [...selectedQ.condition!.rules];
                            rules[rIdx] = { ...rules[rIdx], value: e.target.value };
                            updateQuestion(selectedQ.id, { condition: { ...selectedQ.condition!, rules } });
                          }}
                        />
                        <button
                          type="button"
                          className="text-red-500 col-span-1 text-xs"
                          onClick={() => {
                            const rules = selectedQ.condition!.rules.filter((_, i) => i !== rIdx);
                            updateQuestion(selectedQ.id, { condition: rules.length ? { ...selectedQ.condition!, rules } : undefined });
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Editable Built-In & Custom Templates */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((tpl) => (
            <div key={tpl.id} className="ka-card p-5 flex flex-col justify-between">
              <div>
                <span className="ka-badge bg-brand-50 text-brand-700 ring-brand-600/20 dark:bg-brand-950 dark:text-brand-300 mb-2">
                  {tpl.category}
                </span>
                <h3 className="font-bold text-slate-900 dark:text-slate-100">{tpl.title}</h3>
                {tpl.titleHi && <p className="text-xs text-slate-500">{tpl.titleHi}</p>}
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{tpl.description}</p>
              </div>
              <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button type="button" className="ka-btn-primary text-xs py-1.5 flex-1" onClick={() => cloneTemplateToProject(tpl)}>
                  <Plus className="w-3.5 h-3.5" /> Use & Customize
                </button>
                <button type="button" className="ka-btn-ghost text-xs p-1.5" onClick={() => handleExportTemplateJson(tpl)} title="Export template JSON">
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Question Type Modal */}
      <Modal open={addTypeModal} onClose={() => setAddTypeModal(false)} title="Choose Question Type (26 Types)" size="lg">
        <div className="space-y-4">
          {(['Text & Numbers', 'Choice & Scale', 'Field & Media', 'Structure & Logic', 'Repeating Records'] as const).map((grp) => (
            <div key={grp}>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">{grp}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {QUESTION_TYPE_CATALOG.filter((t) => t.group === grp).map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addQuestion(item.type)}
                    className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-brand-600 hover:bg-brand-50/50 dark:hover:bg-brand-950/40 transition-colors"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{item.label}</div>
                    <div className="text-[10px] text-brand-700 dark:text-brand-400">{item.labelHi}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{item.description}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Version History & Diff Modal */}
      <Modal open={showVersionModal} onClose={() => setShowVersionModal(false)} title="Questionnaire Version History & Comparison" size="lg">
        <div className="space-y-4">
          <div className="space-y-2">
            {activeVersions.map((v) => {
              const rCnt = projectResponses.filter((r) => r.questionnaireVersionId === v.id).length;
              return (
                <div key={v.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-brand-700 dark:text-brand-400">{v.versionLabel}</span>
                      <span className="text-xs text-slate-500">{new Date(v.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">{v.changeSummary}</p>
                  </div>
                  <div className="text-xs font-mono shrink-0 text-slate-600 dark:text-slate-300">
                    {v.questions.length} Qs · <strong>{rCnt}</strong> responses
                  </div>
                </div>
              );
            })}
          </div>

          {activeVersions.length >= 2 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-3">
                <GitCompare className="w-4 h-4 text-brand-700" />
                <h4 className="text-sm font-semibold">Compare Two Versions</h4>
              </div>
              <div className="grid grid-cols-2 gap-3 mb-3">
                <select className="ka-select text-xs" value={compareIds[0]} onChange={(e) => setCompareIds([e.target.value, compareIds[1]])}>
                  {activeVersions.map((v) => <option key={v.id} value={v.id}>{v.versionLabel} ({v.questions.length} Qs)</option>)}
                </select>
                <select className="ka-select text-xs" value={compareIds[1]} onChange={(e) => setCompareIds([compareIds[0], e.target.value])}>
                  {activeVersions.map((v) => <option key={v.id} value={v.id}>{v.versionLabel} ({v.questions.length} Qs)</option>)}
                </select>
              </div>
              {versionDiff && (
                <div className="text-xs space-y-2 bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg">
                  <div><strong className="text-emerald-700">Added ({versionDiff.added.length}):</strong> {versionDiff.added.map((q) => q.variableName).join(', ') || 'None'}</div>
                  <div><strong className="text-red-600">Removed ({versionDiff.removed.length}):</strong> {versionDiff.removed.map((q) => q.variableName).join(', ') || 'None'}</div>
                  <div><strong className="text-amber-700">Modified ({versionDiff.changed.length}):</strong> {versionDiff.changed.map((q) => q.variableName).join(', ') || 'None'}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Custom Validation Rules Modal */}
      <Modal open={rulesModal} onClose={() => setRulesModal(false)} title="Cross-Variable Consistency Rules" size="md">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Example expression: <code>owns_livestock == 'No' && total_livestock &gt; 0</code>
          </p>
          {draftRules.map((rule) => (
            <div key={rule.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold">{rule.name} <StatusBadge status={rule.severity} /></div>
                <div className="font-mono text-[11px] text-brand-700 dark:text-brand-400 mt-0.5">{rule.expression}</div>
                <div className="text-slate-500 mt-0.5">{rule.message}</div>
              </div>
              <button type="button" className="text-red-600 p-1" onClick={() => setDraftRules(draftRules.filter((r) => r.id !== rule.id))}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <input className="ka-input text-xs" placeholder="Rule Name" value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} />
            <input className="ka-input text-xs font-mono" placeholder="Expression (e.g. age > 120)" value={newRule.expression} onChange={(e) => setNewRule({ ...newRule, expression: e.target.value })} />
            <input className="ka-input text-xs" placeholder="Warning / Error Message" value={newRule.message} onChange={(e) => setNewRule({ ...newRule, message: e.target.value })} />
            <div className="flex gap-2">
              <select className="ka-select text-xs w-36" value={newRule.severity} onChange={(e) => setNewRule({ ...newRule, severity: e.target.value as 'error' | 'warning' })}>
                <option value="warning">Warning</option>
                <option value="error">Error</option>
              </select>
              <button
                type="button"
                className="ka-btn-primary text-xs"
                onClick={() => {
                  if (!newRule.name || !newRule.expression || !newRule.message) return;
                  setDraftRules([...draftRules, { ...newRule, id: generateId('vr') }]);
                  setNewRule({ name: '', expression: '', message: '', severity: 'warning', field: '' });
                }}
              >
                Add Rule
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

const EditBuilderIcon = () => <Save className="w-4 h-4" />;
