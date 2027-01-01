import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileUp,
  List,
  Navigation,
  Plus,
  Save,
  Send,
  Smartphone,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { db, logAudit, queueSyncChange, saveResponseAtomically } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type {
  AttachmentMeta,
  GeoPathEntry,
  IndividualAnimalRecord,
  LivestockCountingMethod,
  LivestockEntryMode,
  LivestockRecord,
  QuestionDef,
  SurveyResponse,
  SurveyLayout,
} from '../../types';
import {
  evaluateCondition,
  evaluateFormula,
  filterDependentDropdownOptions,
  filterGeoUnitsBySelectedAncestors,
  formatLabel,
  getNextSequenceNumber,
  normalizeMultiChoiceArray,
  selectSingleChoice,
  toggleMultipleChoice,
  validateQuestionValue,
} from '../../lib/logic';
import { computeLivestockSummary, convertLegacyRepeatToLivestockRecords } from '../../lib/livestock';
import { generateId } from '../../lib/security';
import { EmptyState, NoProjectBanner, PageHeader } from '../ui/Common';
import { LivestockEntrySection } from '../livestock/LivestockEntrySection';

// Touch/Mouse Signature Pad (zero external dependency)
const SignaturePad: React.FC<{ value?: string; onChange: (dataUrl: string) => void }> = ({ value, onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    }
    return { x: (e as React.MouseEvent).clientX - rect.left, y: (e as React.MouseEvent).clientY - rect.top };
  };

  const start = (e: React.MouseEvent | React.TouchEvent) => {
    drawing.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const move = (e: React.MouseEvent | React.TouchEvent) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.strokeStyle = '#0f5c52';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const url = canvasRef.current?.toDataURL('image/png');
    if (url) onChange(url);
  };

  const clear = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-white overflow-hidden touch-none">
        <canvas
          ref={canvasRef}
          width={420}
          height={130}
          className="w-full h-32 cursor-crosshair block"
          onMouseDown={start}
          onMouseMove={move}
          onMouseUp={end}
          onMouseLeave={end}
          onTouchStart={start}
          onTouchMove={move}
          onTouchEnd={end}
        />
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-500">{value ? 'Signature captured locally' : 'Sign above using mouse or finger'}</span>
        <button type="button" className="text-red-600 hover:underline font-medium" onClick={clear}>
          Clear Signature
        </button>
      </div>
    </div>
  );
};

export const FieldCollectionView: React.FC = () => {
  const {
    activeProject,
    currentUser,
    settings,
    updateSettings,
    notify,
    setNav,
    editingResponseId,
    setEditingResponseId,
    isOnline,
  } = useApp();

  const [layout, setLayout] = useState<SurveyLayout>(settings.surveyLayout || 'section');
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [currentSectionIdx, setCurrentSectionIdx] = useState(0);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [startedAt, setStartedAt] = useState<string>(() => new Date().toISOString());

  const [surveyId, setSurveyId] = useState('');
  const [respondentId, setRespondentId] = useState('');
  const [householdId, setHouseholdId] = useState('');
  const [selectedGeoIds, setSelectedGeoIds] = useState<Record<string, string>>({});
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [accuracy, setAccuracy] = useState<number | undefined>(undefined);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [repeatingData, setRepeatingData] = useState<Record<string, Array<Record<string, unknown>>>>({});
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [livestockCountingMethod, setLivestockCountingMethod] = useState<LivestockCountingMethod>('separate_categories');
  const [livestockEntryMode, setLivestockEntryMode] = useState<LivestockEntryMode>('aggregate');
  const [livestockRecords, setLivestockRecords] = useState<LivestockRecord[]>([]);
  const [individualAnimals, setIndividualAnimals] = useState<IndividualAnimalRecord[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submittedBanner, setSubmittedBanner] = useState<string | null>(null);

  // Warn before closing tab if there are unsaved survey edits
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const projectForms = useLiveQuery(
    () => (activeProject ? db.questionnaires.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const geoUnits = useLiveQuery(
    () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const existingResponsesRaw = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id]
  );
  const existingResponsesLoaded = existingResponsesRaw !== undefined;
  const existingResponses = existingResponsesRaw || [];

  const activeFormId = selectedFormId || activeProject?.activeQuestionnaireId || projectForms[0]?.id || '';
  const activeForm = projectForms.find((q) => q.id === activeFormId) || null;

  const editingRecord = useLiveQuery(
    () => (editingResponseId ? db.responses.get(editingResponseId) : undefined),
    [editingResponseId]
  );

  // Bind to exact historical version when editing an existing record!
  const targetVersionId = editingRecord?.questionnaireVersionId || activeForm?.currentVersionId || '';
  const formVersion = useLiveQuery(
    () => (targetVersionId ? db.questionnaireVersions.get(targetVersionId) : undefined),
    [targetVersionId]
  );

  // Draft persistence key so pressing Back while filling NEVER loses entered answers!
  const draftStorageKey = activeProject ? `ka_active_draft_${activeProject.id}` : '';

  // Restore unfinished draft automatically when returning to Fill Questionnaire
  useEffect(() => {
    if (!activeProject || editingResponseId || !draftStorageKey) return;
    try {
      const raw = sessionStorage.getItem(draftStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        savedRecordId?: string | null;
        selectedFormId?: string;
        surveyId?: string;
        respondentId?: string;
        householdId?: string;
        selectedGeoIds?: Record<string, string>;
        lat?: string;
        lng?: string;
        accuracy?: number;
        answers?: Record<string, unknown>;
        repeatingData?: Record<string, Array<Record<string, unknown>>>;
        livestockRecords?: LivestockRecord[];
        individualAnimals?: IndividualAnimalRecord[];
        livestockCountingMethod?: LivestockCountingMethod;
        livestockEntryMode?: LivestockEntryMode;
        currentSectionIdx?: number;
        currentQIdx?: number;
      };
      if (saved.savedRecordId) setSavedRecordId(saved.savedRecordId);
      if (saved.selectedFormId) setSelectedFormId(saved.selectedFormId);
      if (saved.surveyId) setSurveyId(saved.surveyId);
      if (saved.respondentId) setRespondentId(saved.respondentId);
      if (saved.householdId) setHouseholdId(saved.householdId);
      if (saved.selectedGeoIds) setSelectedGeoIds(saved.selectedGeoIds);
      if (saved.lat !== undefined) setLat(saved.lat);
      if (saved.lng !== undefined) setLng(saved.lng);
      if (saved.accuracy !== undefined) setAccuracy(saved.accuracy);
      if (saved.answers) setAnswers(saved.answers);
      if (saved.repeatingData) setRepeatingData(saved.repeatingData);
      if (saved.livestockRecords) setLivestockRecords(saved.livestockRecords);
      if (saved.individualAnimals) setIndividualAnimals(saved.individualAnimals);
      if (saved.livestockCountingMethod) setLivestockCountingMethod(saved.livestockCountingMethod);
      if (saved.livestockEntryMode) setLivestockEntryMode(saved.livestockEntryMode);
      if (typeof saved.currentSectionIdx === 'number') setCurrentSectionIdx(saved.currentSectionIdx);
      if (typeof saved.currentQIdx === 'number') setCurrentQIdx(saved.currentQIdx);
    } catch {
      // Ignore corrupt draft cache
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, editingResponseId]);

  // Keep unfinished draft synced continuously whenever user edits answers
  useEffect(() => {
    if (!draftStorageKey || editingResponseId || !isDirty) return;
    try {
      sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          savedRecordId,
          selectedFormId,
          surveyId,
          respondentId,
          householdId,
          selectedGeoIds,
          lat,
          lng,
          accuracy,
          answers,
          repeatingData,
          livestockRecords,
          individualAnimals,
          livestockCountingMethod,
          livestockEntryMode,
          currentSectionIdx,
          currentQIdx,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    draftStorageKey,
    editingResponseId,
    isDirty,
    savedRecordId,
    selectedFormId,
    surveyId,
    respondentId,
    householdId,
    selectedGeoIds,
    lat,
    lng,
    accuracy,
    answers,
    repeatingData,
    livestockRecords,
    individualAnimals,
    livestockCountingMethod,
    livestockEntryMode,
    currentSectionIdx,
    currentQIdx,
  ]);

  const resetNewSurvey = (extraUsedIds?: { surveyId?: string; respondentId?: string; householdId?: string }) => {
    const prefix = activeProject?.code || 'SV';
    const svSeq = getNextSequenceNumber([
      ...existingResponses.map((r) => r.surveyId),
      ...(extraUsedIds?.surveyId ? [extraUsedIds.surveyId] : []),
    ]);
    const rpSeq = getNextSequenceNumber([
      ...existingResponses.map((r) => r.respondentId),
      ...(extraUsedIds?.respondentId ? [extraUsedIds.respondentId] : []),
    ]);
    const hhSeq = getNextSequenceNumber([
      ...existingResponses.map((r) => r.householdId || ''),
      ...(extraUsedIds?.householdId ? [extraUsedIds.householdId] : []),
    ]);
    const seq = Math.max(svSeq, rpSeq, hhSeq);
    if (draftStorageKey) {
      try {
        sessionStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore
      }
    }
    setEditingResponseId(null);
    setSavedRecordId(null);
    setSurveyId(`${prefix}-SV-${String(seq).padStart(4, '0')}`);
    setRespondentId(`RP-${String(seq).padStart(4, '0')}`);
    setHouseholdId(`HH-${String(seq).padStart(4, '0')}`);
    setSelectedGeoIds({});
    setLat('');
    setLng('');
    setAccuracy(undefined);
    setAnswers({});
    setRepeatingData({});
    setAttachments([]);
    setLivestockCountingMethod('separate_categories');
    setLivestockEntryMode('aggregate');
    setLivestockRecords([]);
    setIndividualAnimals([]);
    setIsDirty(false);
    setValidationErrors({});
    setCurrentSectionIdx(0);
    setCurrentQIdx(0);
    setStartedAt(new Date().toISOString());
  };

  // Initialize IDs on first project load or when exiting edit mode (wait until IndexedDB finishes loading so sequence numbers never reset to 0001)
  useEffect(() => {
    if (activeProject && existingResponsesLoaded && !editingResponseId && !surveyId) {
      const hasDraft = draftStorageKey && sessionStorage.getItem(draftStorageKey);
      if (!hasDraft) resetNewSurvey();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, existingResponsesLoaded, editingResponseId]);

  // Populate form AND relational livestock records when editing an existing record
  useEffect(() => {
    if (editingRecord) {
      setSavedRecordId(editingRecord.id);
      setSelectedFormId(editingRecord.questionnaireId);
      setSurveyId(editingRecord.surveyId);
      setRespondentId(editingRecord.respondentId);
      setHouseholdId(editingRecord.householdId || '');
      const gp: Record<string, string> = {};
      for (const [lvlId, entry] of Object.entries(editingRecord.geoPath || {})) {
        gp[lvlId] = entry.unitId;
      }
      setSelectedGeoIds(gp);
      setLat(editingRecord.lat !== undefined ? String(editingRecord.lat) : '');
      setLng(editingRecord.lng !== undefined ? String(editingRecord.lng) : '');
      setAccuracy(editingRecord.accuracy);
      setAnswers({ ...editingRecord.answers });
      setRepeatingData(JSON.parse(JSON.stringify(editingRecord.repeatingData || {})));
      setAttachments(editingRecord.attachments || []);
      setStartedAt(editingRecord.startedAt || new Date().toISOString());
      if (editingRecord.answers?.livestock_counting_method === 'young_inside_parent') {
        setLivestockCountingMethod('young_inside_parent');
      } else {
        setLivestockCountingMethod('separate_categories');
      }
      setIsDirty(false);

      // Load relational livestock rows (or convert legacy repeat rows cleanly)
      Promise.all([
        db.livestockRecords.where('responseId').equals(editingRecord.id).toArray(),
        db.individualAnimals.where('responseId').equals(editingRecord.id).toArray(),
      ]).then(([lRecs, indAnis]) => {
        if (lRecs.length > 0) {
          setLivestockRecords(lRecs);
        } else if (Array.isArray(editingRecord.repeatingData?.Livestock_Records) && editingRecord.repeatingData.Livestock_Records.length > 0) {
          setLivestockRecords(
            convertLegacyRepeatToLivestockRecords(editingRecord.repeatingData.Livestock_Records, {
              projectId: editingRecord.projectId,
              responseId: editingRecord.id,
              surveyId: editingRecord.surveyId,
              householdId: editingRecord.householdId || editingRecord.surveyId,
              respondentId: editingRecord.respondentId,
              blockId: editingRecord.geoPath?.block?.unitId,
              blockCode: editingRecord.geoPath?.block?.code,
              blockName: editingRecord.geoPath?.block?.name,
              villageId: editingRecord.geoPath?.village?.unitId,
              villageCode: editingRecord.geoPath?.village?.code,
              villageName: editingRecord.geoPath?.village?.name,
              createdAt: editingRecord.startedAt || editingRecord.updatedAt,
            })
          );
        } else {
          setLivestockRecords([]);
        }
        setIndividualAnimals(indAnis);
      });
    }
  }, [editingRecord]);

  // Recompute calculated fields automatically whenever answers or repeatingData change
  const computedAnswers = useMemo(() => {
    if (!formVersion) return answers;
    const next = { ...answers };
    for (const q of formVersion.questions) {
      if (q.type === 'calculated' && q.formula) {
        const res = evaluateFormula(q.formula, next, repeatingData);
        if (res !== null) next[q.variableName] = res;
      }
    }
    return next;
  }, [answers, repeatingData, formVersion]);

  const visibleQuestions = useMemo(() => {
    if (!formVersion) return [];
    return [...formVersion.questions]
      .sort((a, b) => a.order - b.order)
      .filter((q) => evaluateCondition(q.condition, computedAnswers));
  }, [formVersion, computedAnswers]);

  const sections = useMemo(
    () => (formVersion ? [...formVersion.sections].sort((a, b) => a.order - b.order) : []),
    [formVersion]
  );

  // Completion %
  const completionPct = useMemo(() => {
    const answerable = visibleQuestions.filter(
      (q) => !['section_heading', 'info_text', 'calculated'].includes(q.type)
    );
    if (answerable.length === 0) return 0;
    const filled = answerable.filter((q) => {
      if (q.repeatGroupKey) return (repeatingData[q.repeatGroupKey] || []).length > 0;
      const v = computedAnswers[q.variableName];
      return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
    }).length;
    return Math.round((filled / answerable.length) * 100);
  }, [visibleQuestions, computedAnswers, repeatingData]);

  // Live duplicate check
  const activeRecordId = editingResponseId || savedRecordId;
  const isDuplicateRespId = useMemo(() => {
    if (!respondentId.trim()) return false;
    return existingResponses.some(
      (r) => r.id !== activeRecordId && r.respondentId.trim().toLowerCase() === respondentId.trim().toLowerCase()
    );
  }, [existingResponses, respondentId, activeRecordId]);

  if (!activeProject) {
    return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  }

  if (projectForms.length === 0 || !activeForm || !formVersion) {
    return (
      <EmptyState
        icon={<Smartphone className="w-6 h-6" />}
        title="No Questionnaire Ready for Fieldwork"
        description="Create a custom form or clone one of 12 templates in the Form Builder before collecting field data."
        action={
          <button type="button" className="ka-btn-primary" onClick={() => setNav('forms')}>
            Open Form Builder
          </button>
        }
      />
    );
  }

  const levels = [...activeProject.hierarchyLevels].sort((a, b) => a.order - b.order);

  const captureGps = (targetVar?: string) => {
    if (!navigator.geolocation) {
      notify('Device geolocation API unavailable. Enter coordinates manually.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = Number(pos.coords.latitude.toFixed(6));
        const ln = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy * 10) / 10;
        setLat(String(la));
        setLng(String(ln));
        setAccuracy(acc);
        if (targetVar) {
          setAnswers((prev) => ({ ...prev, [targetVar]: `${la}, ${ln} (±${acc}m)` }));
        }
        notify(`GPS captured: ${la}, ${ln} (±${acc}m)`, 'success');
      },
      (err) => notify(`Unable to get GPS: ${err.message}. You may enter coordinates manually.`, 'warning'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleFileAttach = (q: QuestionDef, file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify('Please select a file smaller than 5 MB for offline IndexedDB storage.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      const attId = generateId('att');
      await db.attachments.put({
        id: attId,
        responseId: editingResponseId || surveyId,
        projectId: activeProject.id,
        questionId: q.id,
        fileName: file.name,
        mimeType: file.type,
        size: file.size,
        dataUrl,
        createdAt: new Date().toISOString(),
      });
      setAttachments((prev) => [
        ...prev.filter((a) => a.questionId !== q.id),
        { id: attId, questionId: q.id, variableName: q.variableName, fileName: file.name, mimeType: file.type, size: file.size },
      ]);
      setAnswers((prev) => ({ ...prev, [q.variableName]: `[Attached: ${file.name}]` }));
      notify(`Saved "${file.name}" offline.`, 'success');
    };
    reader.readAsDataURL(file);
  };

  const buildGeoPath = (): Record<string, GeoPathEntry> => {
    const out: Record<string, GeoPathEntry> = {};
    for (const lvl of levels) {
      const uid = selectedGeoIds[lvl.id];
      if (!uid) continue;
      const u = geoUnits.find((x) => x.id === uid);
      if (u) {
        out[lvl.id] = { levelId: lvl.id, levelName: lvl.name, unitId: u.id, code: u.code, name: u.name };
      }
    }
    return out;
  };

  const persistSurvey = async (status: SurveyResponse['status'], resetAfter = false) => {
    if (isSaving) return;
    if (status !== 'draft') {
      const errs: Record<string, string> = {};
      for (const q of visibleQuestions) {
        if (q.repeatGroupKey) {
          if (q.type === 'livestock_records' || q.repeatGroupKey === 'Livestock_Records') {
            if (q.required && livestockRecords.length === 0) {
              errs[q.variableName] = `Please select at least one livestock category in ${q.label}.`;
            }
            continue;
          }
          if (q.required && (repeatingData[q.repeatGroupKey] || []).length === 0) {
            errs[q.variableName] = `Please add at least one record in ${q.label}.`;
          }
          continue;
        }
        const err = validateQuestionValue(q, computedAnswers[q.variableName], computedAnswers);
        if (err) errs[q.variableName] = err;
      }
      if (Object.keys(errs).length > 0) {
        setValidationErrors(errs);
        notify(`Please complete ${Object.keys(errs).length} required / invalid field(s) before submitting.`, 'error');
        return;
      }
    }

    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const durationSec = Math.max(1, Math.round((Date.now() - new Date(startedAt).getTime()) / 1000));
      const geoPath = buildGeoPath();
      const primaryLvl = levels.find((l) => l.isPrimaryUnit) || levels[levels.length - 1];
      const primaryUnitId = primaryLvl ? selectedGeoIds[primaryLvl.id] : Object.values(selectedGeoIds)[0];

      const recordId = editingRecord?.id || savedRecordId || generateId('resp');
      const finalSurveyId = surveyId.trim() || `${activeProject.code}-SV-${Date.now().toString().slice(-4)}`;
      const finalRespondentId = respondentId.trim() || `RP-${Date.now().toString().slice(-4)}`;
      const finalHouseholdId = householdId.trim() || finalSurveyId;

      // Bind full relational IDs onto every livestock record & individual animal row
      const linkedLivestock: LivestockRecord[] = livestockRecords.map((lr) => ({
        ...lr,
        projectId: activeProject.id,
        responseId: recordId,
        surveyId: finalSurveyId,
        householdId: finalHouseholdId,
        respondentId: finalRespondentId,
        blockId: geoPath.block?.unitId,
        blockCode: geoPath.block?.code,
        blockName: geoPath.block?.name,
        villageId: geoPath.village?.unitId,
        villageCode: geoPath.village?.code,
        villageName: geoPath.village?.name,
        updatedAt: now,
      }));
      const linkedIndividuals: IndividualAnimalRecord[] = individualAnimals.map((a) => ({
        ...a,
        projectId: activeProject.id,
        responseId: recordId,
        surveyId: finalSurveyId,
        householdId: finalHouseholdId,
        respondentId: finalRespondentId,
        blockId: geoPath.block?.unitId,
        blockName: geoPath.block?.name,
        villageId: geoPath.village?.unitId,
        villageName: geoPath.village?.name,
        updatedAt: now,
      }));

      const liveSummary = computeLivestockSummary(linkedLivestock, livestockCountingMethod, undefined, linkedIndividuals);
      const mergedAnswers: Record<string, unknown> = { ...computedAnswers };
      if (linkedLivestock.length > 0 || mergedAnswers.owns_livestock === 'Yes') {
        mergedAnswers.livestock_counting_method = livestockCountingMethod;
        if (linkedLivestock.length > 0) {
          mergedAnswers.total_livestock = liveSummary.totalLivestock;
        }
      }

      const mergedRepeating: Record<string, Array<Record<string, unknown>>> = { ...repeatingData };
      if (linkedLivestock.length > 0) {
        mergedRepeating.Livestock_Records = linkedLivestock.map((lr) => ({
          id: lr.id,
          animal_type: lr.categoryCode,
          categoryCode: lr.categoryCode,
          categoryName: lr.categoryName,
          count: lr.totalCount,
          totalCount: lr.totalCount,
          maleCount: lr.maleCount,
          femaleCount: lr.femaleCount,
          indigenousCount: lr.indigenousCount,
          crossbredCount: lr.crossbredCount,
          breed: lr.indigenousBreed || lr.crossbredBreed || '',
          purpose: lr.purposeText || (lr.purpose || []).join(', '),
          daily_milk_liters: lr.dailyMilkLiters ?? 0,
        }));
      }

      const existingMatch = editingRecord || existingResponses.find((r) => r.id === recordId);
      const record: SurveyResponse = {
        id: recordId,
        projectId: activeProject.id,
        surveyId: finalSurveyId,
        respondentId: finalRespondentId,
        householdId: finalHouseholdId,
        questionnaireId: activeForm.id,
        questionnaireVersionId: formVersion.id,
        versionNumber: formVersion.versionNumber,
        geoPath,
        primaryGeoUnitId: primaryUnitId,
        surveyDate: existingMatch?.surveyDate || now.slice(0, 10),
        surveyTime: existingMatch?.surveyTime || now.slice(11, 16),
        startedAt,
        submittedAt: status === 'draft' ? undefined : now,
        durationSeconds: existingMatch?.durationSeconds ?? durationSec,
        investigatorId: existingMatch?.investigatorId || currentUser?.id || 'local',
        investigatorName: existingMatch?.investigatorName || currentUser?.name || 'Lead Researcher',
        createdBy: existingMatch?.createdBy || currentUser?.id || 'local',
        lat: lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : undefined,
        lng: lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : undefined,
        accuracy,
        locationSource: lat !== '' ? (accuracy ? 'gps' : 'manual') : undefined,
        answers: mergedAnswers,
        cleanedOverrides: existingMatch?.cleanedOverrides,
        repeatingData: mergedRepeating,
        attachments,
        status,
        syncStatus: 'pending',
        syncVersion: (existingMatch?.syncVersion || 0) + 1,
        updatedAt: now,
      };

      await saveResponseAtomically(record, linkedLivestock, linkedIndividuals);
      await queueSyncChange(activeProject.id, 'response', record.id, 'upsert', record);
      await logAudit({
        projectId: activeProject.id,
        responseId: record.id,
        userId: currentUser?.id || 'local',
        userName: currentUser?.name || 'Researcher',
        action: existingMatch ? 'UPDATE_RESPONSE' : status === 'draft' ? 'SAVE_DRAFT' : 'SUBMIT_RESPONSE',
        note: `Survey ${record.surveyId} saved (${status}) on form v${formVersion.versionNumber}.0 with ${linkedLivestock.length} livestock category record(s)`,
      });

      setSavedRecordId(record.id);
      setIsDirty(false);
      setValidationErrors({});
      if (status === 'draft') {
        notify(`Draft ${record.respondentId} (${record.surveyId}) saved offline — clicking Save/Submit again updates this same record.`, 'success');
      } else {
        setSubmittedBanner(`Respondent ${record.respondentId} (${record.surveyId}) saved & submitted (${isOnline ? 'queued for sync' : 'offline mode'}).`);
        notify(`Respondent ${record.respondentId} saved & submitted successfully!`, 'success');
        if (resetAfter) {
          resetNewSurvey({
            surveyId: record.surveyId,
            respondentId: record.respondentId,
            householdId: record.householdId,
          });
        }
      }
    } catch (err) {
      console.error('Failed to save survey response:', err);
      notify(`ERROR saving survey: ${(err as Error).message}. Data kept in form — do NOT close.`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Render an individual question control
  const renderQuestion = (q: QuestionDef) => {
    const labelText = formatLabel(q.label, q.labelHi, settings.language);
    const val = computedAnswers[q.variableName];
    const err = validationErrors[q.variableName];

    if (q.type === 'section_heading') {
      return (
        <div key={q.id} className="pt-3 pb-1 border-b border-slate-200 dark:border-slate-700">
          <h4 className="text-sm font-bold text-brand-700 dark:text-brand-400">{labelText}</h4>
        </div>
      );
    }

    if (q.type === 'info_text') {
      return (
        <div key={q.id} className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300">
          {labelText}
          {q.description && <p className="mt-1 text-slate-500">{q.description}</p>}
        </div>
      );
    }

    const setVal = (v: unknown) => {
      setIsDirty(true);
      setAnswers((prev) => ({ ...prev, [q.variableName]: v }));
      if (validationErrors[q.variableName]) {
        setValidationErrors((prev) => {
          const copy = { ...prev };
          delete copy[q.variableName];
          return copy;
        });
      }
    };

    // Dedicated Multi-Category Relational Livestock Section!
    if (q.type === 'livestock_records' || q.repeatGroupKey === 'Livestock_Records') {
      const geoPath = buildGeoPath();
      return (
        <div key={q.id} className="space-y-1.5">
          <LivestockEntrySection
            projectId={activeProject.id}
            responseId={editingRecord?.id || surveyId || 'new'}
            surveyId={surveyId}
            householdId={householdId || surveyId}
            respondentId={respondentId}
            blockId={geoPath.block?.unitId}
            blockCode={geoPath.block?.code}
            blockName={geoPath.block?.name}
            villageId={geoPath.village?.unitId}
            villageCode={geoPath.village?.code}
            villageName={geoPath.village?.name}
            language={settings.language}
            countingMethod={livestockCountingMethod}
            onCountingMethodChange={(m) => {
              setIsDirty(true);
              setLivestockCountingMethod(m);
            }}
            entryMode={livestockEntryMode}
            onEntryModeChange={(m) => {
              setIsDirty(true);
              setLivestockEntryMode(m);
            }}
            records={livestockRecords}
            onRecordsChange={(nextRecs) => {
              setIsDirty(true);
              setLivestockRecords(nextRecs);
              const liveTot = computeLivestockSummary(nextRecs, livestockCountingMethod, undefined, individualAnimals).totalLivestock;
              setAnswers((prev) => ({ ...prev, total_livestock: liveTot }));
            }}
            individualAnimals={individualAnimals}
            onIndividualAnimalsChange={(nextAnimals) => {
              setIsDirty(true);
              setIndividualAnimals(nextAnimals);
            }}
          />
          {err && <p className="text-xs text-red-600 font-medium">{err}</p>}
        </div>
      );
    }

    // Repeating Group Renderer (Household Members, Agriculture, Observations, Custom)
    if (q.repeatGroupKey && q.repeatFields) {
      const rows = repeatingData[q.repeatGroupKey] || [];
      const addRow = () => {
        setIsDirty(true);
        const blank: Record<string, unknown> = {};
        for (const f of q.repeatFields!) blank[f.variableName] = '';
        setRepeatingData((prev) => ({
          ...prev,
          [q.repeatGroupKey!]: [...(prev[q.repeatGroupKey!] || []), blank],
        }));
      };
      const updateCell = (rowIdx: number, fieldVar: string, cellVal: unknown) => {
        setRepeatingData((prev) => {
          const list = [...(prev[q.repeatGroupKey!] || [])];
          list[rowIdx] = { ...list[rowIdx], [fieldVar]: cellVal };
          return { ...prev, [q.repeatGroupKey!]: list };
        });
      };
      const removeRow = (rowIdx: number) => {
        setRepeatingData((prev) => ({
          ...prev,
          [q.repeatGroupKey!]: (prev[q.repeatGroupKey!] || []).filter((_, i) => i !== rowIdx),
        }));
      };

      return (
        <div key={q.id} className="space-y-2 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div>
              <label className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {labelText} {q.required && <span className="text-red-500">*</span>}
              </label>
              <div className="text-[11px] font-mono text-brand-700 dark:text-brand-400">
                Linked Sheet: {q.repeatGroupKey} · {rows.length} record(s) under {householdId || surveyId}
              </div>
            </div>
            <button type="button" className="ka-btn-primary py-1.5 px-3 text-xs" onClick={addRow}>
              <Plus className="w-3.5 h-3.5" /> Add Row
            </button>
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-slate-400 py-3 text-center">No entries yet. Click <strong>Add Row</strong> to record multiple entries under this Household ID.</p>
          ) : (
            <div className="space-y-2">
              {rows.map((row, rIdx) => (
                <div key={rIdx} className="p-3 bg-white dark:bg-[#131a1a] rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono font-semibold text-slate-500">#{rIdx + 1}</span>
                    <button type="button" className="text-red-500 hover:bg-red-50 p-1 rounded" onClick={() => removeRow(rIdx)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {q.repeatFields!.map((f) => (
                      <div key={f.id}>
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block mb-1">
                          {formatLabel(f.label, f.labelHi, settings.language)}
                          {f.unit ? ` (${f.unit})` : ''}
                        </label>
                        {f.type === 'dropdown' || f.type === 'single_choice' ? (
                          <select className="ka-select text-xs py-1.5" value={String(row[f.variableName] ?? '')} onChange={(e) => updateCell(rIdx, f.variableName, e.target.value)}>
                            <option value="">Select…</option>
                            {f.options?.map((o) => <option key={o.code} value={o.code}>{formatLabel(o.label, o.labelHi, settings.language)}</option>)}
                          </select>
                        ) : f.type === 'yes_no' ? (
                          <select className="ka-select text-xs py-1.5" value={String(row[f.variableName] ?? '')} onChange={(e) => updateCell(rIdx, f.variableName, e.target.value)}>
                            <option value="">Select…</option>
                            <option value="Yes">Yes / हाँ</option>
                            <option value="No">No / नहीं</option>
                          </select>
                        ) : (
                          <input
                            type={f.type === 'integer' || f.type === 'decimal' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                            step={f.type === 'decimal' ? 'any' : f.type === 'integer' ? '1' : undefined}
                            className="ka-input text-xs py-1.5"
                            value={String(row[f.variableName] ?? '')}
                            onChange={(e) => updateCell(rIdx, f.variableName, f.type === 'integer' || f.type === 'decimal' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
      );
    }

    return (
      <div key={q.id} className="space-y-1.5">
        <label className="block text-sm font-medium text-slate-900 dark:text-slate-100">
          {labelText}
          {q.unit && <span className="ml-1.5 text-xs font-mono text-slate-500">({q.unit})</span>}
          {q.required && <span className="ml-1 text-red-500">*</span>}
        </label>
        {q.description && (
          <p className="text-xs text-slate-500">
            {formatLabel(q.description, q.descriptionHi, settings.language)}
          </p>
        )}

        {q.type === 'short_text' && (
          <input
            className="ka-input"
            value={String(val ?? '')}
            placeholder={q.placeholder || ''}
            minLength={q.minLength}
            maxLength={q.maxLength}
            onChange={(e) => setVal(e.target.value)}
          />
        )}
        {q.type === 'long_text' && (
          <textarea
            rows={3}
            className="ka-input"
            value={String(val ?? '')}
            placeholder={q.placeholder || ''}
            minLength={q.minLength}
            maxLength={q.maxLength}
            onChange={(e) => setVal(e.target.value)}
          />
        )}
        {(q.type === 'integer' || q.type === 'decimal' || q.type === 'percentage' || q.type === 'currency') && (
          <div className="relative flex items-center">
            {q.type === 'currency' && (
              <span className="absolute left-3 text-sm font-semibold text-slate-500">₹</span>
            )}
            <input
              type="number"
              step={q.type === 'integer' ? '1' : 'any'}
              min={q.type === 'percentage' ? (q.min ?? 0) : q.min}
              max={q.type === 'percentage' ? (q.max ?? 100) : q.max}
              className={`ka-input font-mono ${q.type === 'currency' ? 'pl-7' : ''} ${q.type === 'percentage' ? 'pr-8' : ''}`}
              value={val === undefined || val === null ? '' : String(val)}
              onChange={(e) => setVal(e.target.value === '' ? '' : Number(e.target.value))}
              placeholder={q.placeholder || (q.min !== undefined || q.max !== undefined ? `Range: ${q.min ?? '…'} to ${q.max ?? '…'}` : q.type === 'percentage' ? '0 – 100' : 'Enter number')}
            />
            {q.type === 'percentage' && (
              <span className="absolute right-3 text-sm font-semibold text-slate-500">%</span>
            )}
          </div>
        )}
        {q.type === 'date' && <input type="date" className="ka-input" value={String(val ?? '')} onChange={(e) => setVal(e.target.value)} />}
        {q.type === 'time' && <input type="time" className="ka-input" value={String(val ?? '')} onChange={(e) => setVal(e.target.value)} />}
        {q.type === 'datetime' && <input type="datetime-local" className="ka-input" value={String(val ?? '')} onChange={(e) => setVal(e.target.value)} />}

        {(q.type === 'single_choice' || q.type === 'yes_no') && (
          <div className="space-y-2 pt-0.5">
            <div className="flex flex-wrap gap-2">
              {(q.options || [{ code: 'Yes', label: 'Yes', labelHi: 'हाँ' }, { code: 'No', label: 'No', labelHi: 'नहीं' }]).map((opt) => {
                const selected = String(val ?? '').trim() === String(opt.code).trim();
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setIsDirty(true);
                      setAnswers((prev) => ({
                        ...prev,
                        [q.variableName]: selectSingleChoice(prev[q.variableName], opt.code, Boolean(q.allowDeselect)),
                      }));
                      if (validationErrors[q.variableName]) {
                        setValidationErrors((prev) => {
                          const copy = { ...prev };
                          delete copy[q.variableName];
                          return copy;
                        });
                      }
                    }}
                    className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors ${
                      selected
                        ? 'bg-brand-700 text-white border-brand-700 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-500'
                    }`}
                  >
                    {formatLabel(opt.label, opt.labelHi, settings.language)}
                  </button>
                );
              })}
              {q.allowOtherSpecify && (
                <button
                  type="button"
                  aria-pressed={String(val ?? '') === '__other__'}
                  onClick={() => {
                    setIsDirty(true);
                    setAnswers((prev) => ({
                      ...prev,
                      [q.variableName]: selectSingleChoice(prev[q.variableName], '__other__', Boolean(q.allowDeselect)),
                    }));
                  }}
                  className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    String(val ?? '') === '__other__'
                      ? 'bg-brand-700 text-white border-brand-700 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-500'
                  }`}
                >
                  {q.otherOptionLabel || 'Other (Specify)'}
                </button>
              )}
            </div>
            {q.allowOtherSpecify && String(val ?? '') === '__other__' && (
              <input
                className="ka-input text-xs"
                placeholder="Please specify…"
                value={String(answers[`${q.variableName}__other`] ?? '')}
                onChange={(e) => {
                  setIsDirty(true);
                  setAnswers((prev) => ({ ...prev, [`${q.variableName}__other`]: e.target.value }));
                }}
              />
            )}
          </div>
        )}

        {q.type === 'multiple_choice' && (() => {
          const selectedArr = normalizeMultiChoiceArray(val);
          return (
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap gap-2">
                {(q.options || []).map((opt) => {
                  const optCode = String(opt.code).trim();
                  const checked = selectedArr.includes(optCode);
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => {
                        setIsDirty(true);
                        setAnswers((prev) => ({
                          ...prev,
                          [q.variableName]: toggleMultipleChoice(prev[q.variableName], optCode),
                        }));
                        if (validationErrors[q.variableName]) {
                          setValidationErrors((prev) => {
                            const copy = { ...prev };
                            delete copy[q.variableName];
                            return copy;
                          });
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        checked
                          ? 'bg-brand-700 text-white border-brand-700'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-500'
                      }`}
                    >
                      {checked ? '✓ ' : ''}{formatLabel(opt.label, opt.labelHi, settings.language)}
                    </button>
                  );
                })}
                {q.allowOtherSpecify && (() => {
                  const checked = selectedArr.includes('__other__');
                  return (
                    <button
                      type="button"
                      aria-pressed={checked}
                      onClick={() => {
                        setIsDirty(true);
                        setAnswers((prev) => ({
                          ...prev,
                          [q.variableName]: toggleMultipleChoice(prev[q.variableName], '__other__'),
                        }));
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        checked
                          ? 'bg-brand-700 text-white border-brand-700'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-500'
                      }`}
                    >
                      {checked ? '✓ ' : ''}{q.otherOptionLabel || 'Other (Specify)'}
                    </button>
                  );
                })()}
              </div>
              {q.allowOtherSpecify && selectedArr.includes('__other__') && (
                <input
                  className="ka-input text-xs"
                  placeholder="Please specify other option…"
                  value={String(answers[`${q.variableName}__other`] ?? '')}
                  onChange={(e) => {
                    setIsDirty(true);
                    setAnswers((prev) => ({ ...prev, [`${q.variableName}__other`]: e.target.value }));
                  }}
                />
              )}
            </div>
          );
        })()}

        {q.type === 'dropdown' && (() => {
          const parentVal = q.parentDropdownVariable ? computedAnswers[q.parentDropdownVariable] : undefined;
          const parentBlank = Boolean(q.parentDropdownVariable) && !String(parentVal ?? '').trim();
          const filteredOpts = filterDependentDropdownOptions(q.options || [], q.parentDropdownVariable, parentVal);
          const parentQ = q.parentDropdownVariable
            ? formVersion.questions.find((pq) => pq.variableName === q.parentDropdownVariable)
            : undefined;
          return (
            <select
              className="ka-select"
              value={String(val ?? '')}
              disabled={parentBlank}
              onChange={(e) => {
                const nextVal = e.target.value;
                setVal(nextVal);
                // Clear any dependent child dropdown answers linked to this question (e.g. Village when Block changes)
                const children = formVersion.questions.filter((cq) => cq.parentDropdownVariable === q.variableName);
                if (children.length > 0) {
                  setAnswers((prev) => {
                    const updated = { ...prev, [q.variableName]: nextVal };
                    for (const child of children) {
                      delete updated[child.variableName];
                    }
                    return updated;
                  });
                }
              }}
            >
              <option value="">
                {parentBlank
                  ? `Select ${parentQ ? formatLabel(parentQ.label, parentQ.labelHi, settings.language) : q.parentDropdownVariable} first…`
                  : filteredOpts.length === 0 && q.parentDropdownVariable
                  ? 'No options linked to selected code'
                  : 'Select an option…'}
              </option>
              {filteredOpts.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {formatLabel(opt.label, opt.labelHi, settings.language)}
                </option>
              ))}
            </select>
          );
        })()}

        {(q.type === 'rating_scale' || q.type === 'linear_scale') && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {q.scaleMinLabel && <span className="text-xs text-slate-500">{q.scaleMinLabel}</span>}
            {Array.from(
              { length: (q.scaleMax ?? 5) - (q.scaleMin ?? 1) + 1 },
              (_, i) => (q.scaleMin ?? 1) + i
            ).map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setVal(num)}
                className={`w-10 h-10 rounded-lg font-mono text-sm font-bold border transition-colors ${
                  Number(val) === num
                    ? 'bg-brand-700 text-white border-brand-700'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {num}
              </button>
            ))}
            {q.scaleMaxLabel && <span className="text-xs text-slate-500">{q.scaleMaxLabel}</span>}
          </div>
        )}

        {q.type === 'calculated' && (
          <div className="ka-input bg-brand-50/70 dark:bg-brand-950/40 font-mono font-semibold text-brand-800 dark:text-brand-300 flex items-center justify-between">
            <span>{val !== undefined && val !== null ? String(val) : '0'}</span>
            <span className="text-[10px] font-sans uppercase tracking-wider opacity-75">Auto-Calculated</span>
          </div>
        )}

        {q.type === 'gps' && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => captureGps(q.variableName)}>
                <Navigation className="w-3.5 h-3.5" /> Capture GPS Location
              </button>
              {accuracy !== undefined && <span className="text-xs text-emerald-700 font-mono">±{accuracy}m accuracy</span>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="any" className="ka-input text-xs font-mono" placeholder="Latitude" value={lat} onChange={(e) => { setLat(e.target.value); setVal(`${e.target.value}, ${lng}`); }} />
              <input type="number" step="any" className="ka-input text-xs font-mono" placeholder="Longitude" value={lng} onChange={(e) => { setLng(e.target.value); setVal(`${lat}, ${e.target.value}`); }} />
            </div>
          </div>
        )}

        {(q.type === 'image' || q.type === 'document') && (
          <div className="flex items-center gap-3">
            <label className="ka-btn-secondary text-xs py-2 cursor-pointer">
              {q.type === 'image' ? <Camera className="w-4 h-4" /> : <FileUp className="w-4 h-4" />}
              <span>{q.type === 'image' ? 'Choose / Capture Photo' : 'Attach Document'}</span>
              <input
                type="file"
                accept={q.type === 'image' ? 'image/*' : '.pdf,.doc,.docx,.jpg,.png,.txt'}
                capture={q.type === 'image' ? 'environment' : undefined}
                className="hidden"
                onChange={(e) => handleFileAttach(q, e.target.files?.[0])}
              />
            </label>
            <span className="text-xs text-slate-500 truncate">{String(val || 'No file attached')}</span>
          </div>
        )}

        {q.type === 'signature' && (
          <SignaturePad
            value={typeof val === 'string' ? val : undefined}
            onChange={(url) => setVal(url)}
          />
        )}

        {q.type === 'matrix' && q.matrixRows && q.matrixCols && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="ka-th">Item</th>
                  {q.matrixCols.map((c) => <th key={c.code} className="ka-th text-center">{formatLabel(c.label, c.labelHi, settings.language)}</th>)}
                </tr>
              </thead>
              <tbody>
                {q.matrixRows.map((row) => {
                  const obj = (typeof val === 'object' && val !== null && !Array.isArray(val) ? val : {}) as Record<string, string>;
                  return (
                    <tr key={row.code}>
                      <td className="ka-td font-medium">{formatLabel(row.label, row.labelHi, settings.language)}</td>
                      {q.matrixCols!.map((col) => {
                        const checked = obj[row.code] === col.code;
                        return (
                          <td key={col.code} className="ka-td text-center">
                            <button
                              type="button"
                              aria-pressed={checked}
                              onClick={() => {
                                const next = { ...obj };
                                if (checked && q.allowDeselect) {
                                  delete next[row.code];
                                } else {
                                  next[row.code] = col.code;
                                }
                                setVal(next);
                              }}
                              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                                checked
                                  ? 'bg-brand-700 text-white border-brand-700 shadow-sm'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-brand-500'
                              }`}
                            >
                              {checked ? '✓ ' : ''}{formatLabel(col.label, col.labelHi, settings.language)}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {q.type === 'ranking' && q.options && (() => {
          const order = Array.isArray(val) && val.length ? val.map(String) : q.options.map((o) => o.code);
          const swap = (i: number, j: number) => {
            const arr = [...order];
            [arr[i], arr[j]] = [arr[j], arr[i]];
            setVal(arr);
          };
          return (
            <div className="space-y-1.5">
              {order.map((code, idx) => {
                const opt = q.options!.find((o) => o.code === code);
                return (
                  <div key={code} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-xs">
                    <span><strong className="font-mono text-brand-700 mr-2">#{idx + 1}</strong> {opt ? formatLabel(opt.label, opt.labelHi, settings.language) : code}</span>
                    <div className="flex gap-1">
                      <button type="button" className="ka-btn-ghost p-1" disabled={idx === 0} onClick={() => swap(idx, idx - 1)}><ArrowUp className="w-3 h-3" /></button>
                      <button type="button" className="ka-btn-ghost p-1" disabled={idx === order.length - 1} onClick={() => swap(idx, idx + 1)}><ArrowDown className="w-3 h-3" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}

        {err && <p className="text-xs text-red-600 font-medium">{err}</p>}
      </div>
    );
  };

  const activeSection = sections[currentSectionIdx];
  const currentSectionQuestions = activeSection
    ? visibleQuestions.filter((q) => q.sectionId === activeSection.id)
    : visibleQuestions;

  const singleQ = visibleQuestions[currentQIdx];

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        title={editingRecord ? `Editing ${editingRecord.surveyId}` : 'Field Data Collection'}
        subtitle={`Form: ${activeForm.title} (v${formVersion.versionNumber}.0) · Works 100% offline via IndexedDB`}
        badge={isOnline ? 'Online Ready' : 'Offline Mode'}
        actions={
          <>
            <button
              type="button"
              className="ka-btn-secondary text-xs py-1.5"
              onClick={() => {
                const next = layout === 'section' ? 'single' : 'section';
                setLayout(next);
                updateSettings({ surveyLayout: next });
              }}
            >
              {layout === 'section' ? <Smartphone className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
              {layout === 'section' ? 'One Question View' : 'Section Form View'}
            </button>
            <button type="button" className="ka-btn-secondary text-xs py-1.5" onClick={() => resetNewSurvey()}>
              New Blank Record
            </button>
          </>
        }
      />

      {submittedBanner && (
        <div className="mb-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{submittedBanner}</span>
          </div>
          <button type="button" className="text-xs font-semibold underline" onClick={() => setSubmittedBanner(null)}>Dismiss</button>
        </div>
      )}

      {/* Progress Bar */}
      <div className="ka-card p-4 mb-4">
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Survey Completion</span>
          <span className="font-mono font-bold text-brand-700 dark:text-brand-400">{completionPct}%</span>
        </div>
        <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-brand-700 rounded-full transition-all duration-300" style={{ width: `${completionPct}%` }} />
        </div>
      </div>

      {/* Record Identification & Geographical Assignment Header */}
      <div className="ka-card p-4 sm:p-5 mb-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="ka-label">Survey ID (Auto)</label>
            <input className="ka-input font-mono text-xs" value={surveyId} onChange={(e) => setSurveyId(e.target.value)} />
          </div>
          <div>
            <label className="ka-label">Respondent ID</label>
            <input className="ka-input font-mono text-xs" value={respondentId} onChange={(e) => setRespondentId(e.target.value)} />
            {isDuplicateRespId && (
              <p className="text-[11px] text-amber-700 flex flex-wrap items-center gap-1.5 mt-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>Duplicate Respondent ID detected!</span>
                <button
                  type="button"
                  className="underline font-semibold hover:text-amber-900"
                  onClick={() => setNav('respondents')}
                >
                  View / Delete Duplicates
                </button>
              </p>
            )}
          </div>
          <div>
            <label className="ka-label">Household ID</label>
            <input className="ka-input font-mono text-xs" value={householdId} onChange={(e) => setHouseholdId(e.target.value)} />
          </div>
        </div>

        {geoUnits.length > 0 && (
          <div>
            <label className="ka-label">Geographical Location Hierarchy</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {levels.map((lvl, idx) => {
                const levelHasAnyUnits = geoUnits.some((u) => u.levelId === lvl.id);
                if (!levelHasAnyUnits) return null;
                const { candidates, waitingForParentName } = filterGeoUnitsBySelectedAncestors(
                  geoUnits,
                  levels,
                  idx,
                  selectedGeoIds
                );
                const selectedVal = selectedGeoIds[lvl.id] || '';
                const isWaiting = Boolean(waitingForParentName);
                return (
                  <div key={lvl.id}>
                    <span className="text-[11px] text-slate-500 block mb-0.5">{lvl.name}</span>
                    <select
                      className="ka-select text-xs py-1.5"
                      value={selectedVal}
                      disabled={isWaiting}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedGeoIds((prev) => {
                          const updated: Record<string, string> = { ...prev, [lvl.id]: nextId };
                          // Clear all lower-level selections (e.g. Village) when parent (e.g. Block) changes
                          for (let d = idx + 1; d < levels.length; d++) {
                            delete updated[levels[d].id];
                          }
                          return updated;
                        });
                      }}
                    >
                      <option value="">
                        {isWaiting
                          ? `Select ${waitingForParentName} first…`
                          : candidates.length === 0
                          ? `No ${lvl.name} linked to selected code`
                          : `Select ${lvl.name}…`}
                      </option>
                      {candidates.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.code})
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section Navigation Pills */}
      {layout === 'section' && sections.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
          {sections.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setCurrentSectionIdx(idx)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                idx === currentSectionIdx
                  ? 'bg-brand-700 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {formatLabel(s.title, s.titleHi, settings.language)}
            </button>
          ))}
        </div>
      )}

      {/* Survey Body */}
      <div className="ka-card p-5 sm:p-6 space-y-5 mb-5">
        {layout === 'section' ? (
          <>
            {activeSection && (
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {formatLabel(activeSection.title, activeSection.titleHi, settings.language)}
                </h2>
                {activeSection.description && <p className="text-xs text-slate-500 mt-0.5">{activeSection.description}</p>}
              </div>
            )}
            <div className="space-y-5">
              {currentSectionQuestions.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  All questions in this section are hidden by conditional logic.
                </p>
              ) : (
                currentSectionQuestions.map((q) => renderQuestion(q))
              )}
            </div>
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                className="ka-btn-secondary text-xs"
                disabled={currentSectionIdx === 0}
                onClick={() => setCurrentSectionIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="w-4 h-4" /> Previous Section
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs"
                disabled={currentSectionIdx >= sections.length - 1}
                onClick={() => setCurrentSectionIdx((i) => Math.min(sections.length - 1, i + 1))}
              >
                Next Section <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-xs font-mono text-slate-500">
              Question {Math.min(currentQIdx + 1, visibleQuestions.length)} of {visibleQuestions.length}
            </div>
            {singleQ && renderQuestion(singleQ)}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                className="ka-btn-secondary text-xs"
                disabled={currentQIdx === 0}
                onClick={() => setCurrentQIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </button>
              <button
                type="button"
                className="ka-btn-secondary text-xs"
                disabled={currentQIdx >= visibleQuestions.length - 1}
                onClick={() => setCurrentQIdx((i) => Math.min(visibleQuestions.length - 1, i + 1))}
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Combined Save & Submit Action Bar */}
      <div className="ka-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {savedRecordId ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Saved: <span className="font-mono">{respondentId}</span> (re-saving updates this same record — no duplicates)
            </span>
          ) : (
            <span>Save & Submit updates the same respondent safely without creating duplicate entries.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
          <button
            type="button"
            disabled={isSaving}
            className="ka-btn-secondary flex-1 sm:flex-initial justify-center"
            onClick={() => persistSurvey('draft', false)}
          >
            <Save className="w-4 h-4" /> {isSaving ? 'Saving…' : 'Save Draft / सेव'}
          </button>
          <button
            type="button"
            disabled={isSaving}
            className="ka-btn-primary flex-1 sm:flex-initial justify-center"
            onClick={() => persistSurvey('submitted', true)}
          >
            <Send className="w-4 h-4" /> {isSaving ? 'Submitting…' : 'Save & Submit / सेव और सबमिट'}
          </button>
        </div>
      </div>
    </div>
  );
};
