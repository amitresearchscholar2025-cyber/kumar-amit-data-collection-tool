import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Download, FileSpreadsheet, FileText, Globe2, Shield, Sparkles } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import {
  downloadExcelWorkbook,
  generateCsvContent,
  generateGeoJson,
  generateResearchExcelWorkbook,
  triggerFileDownload,
} from '../../lib/excelExport';
import { downloadWordReport } from '../../lib/wordExport';
import { getVillagesForBlock } from '../../lib/logic';
import { NoProjectBanner, PageHeader } from '../ui/Common';

const SHEET_OPTIONS = [
  { key: 'rawData', label: 'Raw_Data', desc: 'Original untouched coded responses' },
  { key: 'cleanedData', label: 'Cleaned_Data', desc: 'Readable labels, expanded matrix & accepted fixes' },
  { key: 'descriptive', label: 'Descriptive_Statistics', desc: 'Mean, SD, Q1–Q3, CI (incl. ₹ Currency & %)' },
  { key: 'frequency', label: 'Frequency_Distribution', desc: 'Single-choice counts & % with real labels' },
  { key: 'multiSelectSummary', label: 'Multi_Select_Summary', desc: 'Multiple-choice % of respondents & selections' },
  { key: 'rankingSummary', label: 'Ranking_Summary', desc: 'Mean Rank, Borda Score & #1–#K counts' },
  { key: 'matrixSummary', label: 'Matrix_Summary', desc: 'Row × column counts & %' },
  { key: 'empowermentIndex', label: 'Women_Empowerment_Index', desc: '0–100 WEI scores (when Sitapur form active)' },
  { key: 'crossTab', label: 'Cross_Tabulation', desc: 'Contingency table & χ² test' },
  { key: 'codebook', label: 'Codebook', desc: 'Variables, Hindi labels, codes & rules' },
  { key: 'statisticalAnalysis', label: 'Statistical_Analysis', desc: 'Concise methodology & missing-value notes' },
  { key: 'qualityReport', label: 'Data_Quality_Report', desc: 'Included only if anomalies/dupes exist' },
  { key: 'geoInfo', label: 'Geographical_Information', desc: 'Included only if geo units exist' },
  { key: 'blockSummary', label: 'Block_Wise_Summary', desc: 'Included only if blocks are assigned' },
  { key: 'villageSummary', label: 'Village_Wise_Summary', desc: 'Included only if villages are assigned' },
  { key: 'chartsData', label: 'Charts', desc: 'Included only if village data exists' },
  { key: 'samplingSummary', label: 'Sampling_Summary', desc: 'Included only if sampling plan exists' },
  { key: 'investigatorSummary', label: 'Investigator_Summary', desc: 'Included only if >1 investigator exists' },
  { key: 'repeatingGroups', label: 'Linked Repeating Sheets', desc: 'Only non-empty repeating groups' },
  { key: 'livestockSheets', label: 'Livestock Category Sheets', desc: 'Only when livestock rows exist' },
] as const;

export const ExportView: React.FC = () => {
  const { activeProject, settings, setNav, notify, can } = useApp();
  const [selectedFormId, setSelectedFormId] = useState<string>('all');
  const [blockFilter, setBlockFilter] = useState('all');
  const [villageFilter, setVillageFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [anonymize, setAnonymize] = useState(false);
  const [cleanWorkbook, setCleanWorkbook] = useState(true);
  const [selectedSheets, setSelectedSheets] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, true]))
  );
  const [selectedVars, setSelectedVars] = useState<string[]>([]);
  const [selectedLivestockCats, setSelectedLivestockCats] = useState<string[]>([]);
  const [wordBusy, setWordBusy] = useState(false);
  const [wordFlowCharts, setWordFlowCharts] = useState(true);
  const [wordCharts, setWordCharts] = useState(true);
  const [wordCodebook, setWordCodebook] = useState(true);
  const [wordRawAppendix, setWordRawAppendix] = useState(false);

  const responses =
    useLiveQuery(
      () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const projectForms =
    useLiveQuery(
      () => (activeProject ? db.questionnaires.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const geoUnits =
    useLiveQuery(
      () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const versions =
    useLiveQuery(
      () => (activeProject ? db.questionnaireVersions.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const samplingPlan = useLiveQuery(
    () => (activeProject ? db.samplingPlans.where('projectId').equals(activeProject.id).first() : undefined),
    [activeProject?.id]
  );
  const livestockRecords =
    useLiveQuery(
      () => (activeProject ? db.livestockRecords.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const individualAnimals =
    useLiveQuery(
      () => (activeProject ? db.individualAnimals.where('projectId').equals(activeProject.id).toArray() : []),
      [activeProject?.id],
      []
    ) || [];
  const livestockCategories =
    useLiveQuery(
      () =>
        activeProject
          ? db.livestockCategories.filter((c) => c.projectId === null || c.projectId === activeProject.id).toArray()
          : [],
      [activeProject?.id],
      []
    ) || [];

  // Default questionnaire selector to project's active form when >1 form has records
  useEffect(() => {
    if (!activeProject) return;
    if (selectedFormId !== 'all' && projectForms.some((f) => f.id === selectedFormId)) return;
    const activeId = activeProject.activeQuestionnaireId;
    if (projectForms.length > 1 && activeId && responses.some((r) => r.questionnaireId === activeId)) {
      setSelectedFormId(activeId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, projectForms.length, responses.length]);

  const formScopedResponses = useMemo(
    () => (selectedFormId === 'all' ? responses : responses.filter((r) => r.questionnaireId === selectedFormId)),
    [responses, selectedFormId]
  );

  const blocks = useMemo(
    () => Array.from(new Set(formScopedResponses.map((r) => r.geoPath?.block?.name).filter(Boolean) as string[])).sort(),
    [formScopedResponses]
  );
  const villages = useMemo(
    () => getVillagesForBlock(formScopedResponses, blockFilter),
    [formScopedResponses, blockFilter]
  );

  const scopedVersions = useMemo(() => {
    if (selectedFormId === 'all') return versions;
    const matched = versions.filter((v) => v.questionnaireId === selectedFormId);
    return matched.length > 0 ? matched : versions;
  }, [versions, selectedFormId]);

  const allVars = useMemo(() => {
    const set = new Set<string>();
    for (const v of scopedVersions) {
      for (const q of v.questions) {
        if (
          ![
            'section_heading',
            'info_text',
            'household_members',
            'livestock_records',
            'agricultural_records',
            'multiple_observations',
            'repeating_group',
          ].includes(q.type)
        ) {
          set.add(q.variableName);
        }
      }
    }
    return Array.from(set);
  }, [scopedVersions]);

  const filteredResponses = useMemo(
    () =>
      formScopedResponses
        .filter((r) => (blockFilter === 'all' ? true : r.geoPath?.block?.name === blockFilter))
        .filter((r) => (villageFilter === 'all' ? true : r.geoPath?.village?.name === villageFilter))
        .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter)),
    [formScopedResponses, blockFilter, villageFilter, statusFilter]
  );

  // Live preview of exact sheets that will actually be written (zero surprise blank tabs!)
  const previewSheetNames = useMemo(() => {
    if (!activeProject || filteredResponses.length === 0) return [];
    const { workbook } = generateResearchExcelWorkbook({
      project: activeProject,
      responses: filteredResponses,
      geoUnits,
      versions: scopedVersions,
      samplingPlan,
      livestockRecords,
      individualAnimals,
      selectedLivestockCategories: selectedLivestockCats.length > 0 ? selectedLivestockCats : undefined,
      anonymize,
      cleanWorkbook,
      includeSheets: selectedSheets,
      selectedVariables: selectedVars.length > 0 ? selectedVars : undefined,
    });
    return workbook.SheetNames;
  }, [
    activeProject,
    filteredResponses,
    geoUnits,
    scopedVersions,
    samplingPlan,
    livestockRecords,
    individualAnimals,
    selectedLivestockCats,
    anonymize,
    cleanWorkbook,
    selectedSheets,
    selectedVars,
  ]);

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const handleExcelExport = () => {
    if (!can('exportData')) {
      notify('Your role does not have permission to export data.', 'error');
      return;
    }
    const { fileName, sheetNames } = downloadExcelWorkbook({
      project: activeProject,
      responses: filteredResponses,
      geoUnits,
      versions: scopedVersions,
      samplingPlan,
      livestockRecords,
      individualAnimals,
      selectedLivestockCategories: selectedLivestockCats.length > 0 ? selectedLivestockCats : undefined,
      anonymize,
      cleanWorkbook,
      includeSheets: selectedSheets,
      selectedVariables: selectedVars.length > 0 ? selectedVars : undefined,
    });
    notify(`Downloaded ${fileName} (${filteredResponses.length} records, ${sheetNames.length} clean sheet(s)).`, 'success');
  };

  const handleLivestockOnlyExport = () => {
    if (!can('exportData')) {
      notify('Your role does not have permission to export data.', 'error');
      return;
    }
    const { fileName } = downloadExcelWorkbook({
      project: activeProject,
      responses: filteredResponses,
      geoUnits,
      versions: scopedVersions,
      livestockRecords,
      individualAnimals,
      selectedLivestockCategories: selectedLivestockCats.length > 0 ? selectedLivestockCats : undefined,
      anonymize,
      cleanWorkbook: false,
      forceLivestockSheets: true,
      includeSheets: {
        rawData: false,
        cleanedData: false,
        geoInfo: false,
        blockSummary: false,
        villageSummary: false,
        frequency: false,
        descriptive: false,
        crossTab: false,
        statisticalAnalysis: false,
        chartsData: false,
        codebook: false,
        qualityReport: false,
        samplingSummary: false,
        investigatorSummary: false,
        repeatingGroups: false,
        multiSelectSummary: false,
        rankingSummary: false,
        matrixSummary: false,
        empowermentIndex: false,
        livestockSheets: true,
      },
      filename: `${activeProject.code}_Livestock_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`,
    });
    notify(`Exported Livestock Excel workbook: ${fileName}`, 'success');
  };

  const handleCsvExport = () => {
    const csv = generateCsvContent(
      activeProject,
      filteredResponses,
      scopedVersions,
      anonymize,
      true,
      selectedVars.length > 0 ? selectedVars : undefined
    );
    const fn = `${activeProject.code}_Dataset_${new Date().toISOString().slice(0, 10)}${anonymize ? '_ANON' : ''}.csv`;
    triggerFileDownload(csv, fn, 'text/csv;charset=utf-8');
    notify(`Exported ${fn} (UTF-8 BOM, readable Hindi & English labels).`, 'success');
  };

  const handleGeoJsonExport = () => {
    const gj = generateGeoJson(activeProject, filteredResponses, scopedVersions, anonymize);
    const fn = `${activeProject.code}_Spatial_${new Date().toISOString().slice(0, 10)}${anonymize ? '_ANON' : ''}.geojson`;
    triggerFileDownload(JSON.stringify(gj, null, 2), fn, 'application/geo+json');
    notify(`Exported ${gj.features.length} spatial feature(s) to ${fn}.`, 'success');
  };

  const handleWordExport = async () => {
    if (!can('exportData')) {
      notify('Your role does not have permission to export data.', 'error');
      return;
    }
    if (filteredResponses.length === 0) {
      notify('No records available for the selected filters.', 'warning');
      return;
    }
    setWordBusy(true);
    try {
      const summary = await downloadWordReport({
        project: activeProject,
        responses: filteredResponses,
        geoUnits,
        versions: scopedVersions,
        language: settings.language,
        anonymize,
        includeFlowCharts: wordFlowCharts,
        includeCharts: wordCharts,
        includeCodebook: wordCodebook,
        includeRawDataAppendix: wordRawAppendix,
      });
      notify(
        `Downloaded ${summary.fileName} (${summary.recordCount} records, ${summary.flowchartCount} flow chart(s), ${summary.chartCount} chart(s)).`,
        'success'
      );
    } catch (err) {
      notify(`Word export failed: ${(err as Error).message}`, 'error');
    } finally {
      setWordBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Word, Excel, CSV & GIS Export"
        subtitle="Generate thesis-ready Word reports (.docx) with embedded flow charts & statistical charts, clean Excel workbooks (.xlsx), UTF-8 CSV, and QGIS GeoJSON — 100% offline."
        badge={`${filteredResponses.length} records · ${previewSheetNames.length} sheet(s)`}
      />

      {/* Scope & Privacy Filters */}
      <div className="ka-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">1. Export Scope & Clean Mode</h3>
          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
            <input type="checkbox" checked={cleanWorkbook} onChange={(e) => setCleanWorkbook(e.target.checked)} />
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Clean Workbook (skip empty sheets & unused columns)</span>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {projectForms.length > 1 && (
            <div>
              <label className="ka-label">Questionnaire</label>
              <select
                className="ka-select text-xs"
                value={selectedFormId}
                onChange={(e) => {
                  setSelectedFormId(e.target.value);
                  setSelectedVars([]);
                }}
              >
                <option value="all">All Project Forms ({responses.length})</option>
                {projectForms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title.slice(0, 34)} ({responses.filter((r) => r.questionnaireId === f.id).length})
                  </option>
                ))}
              </select>
            </div>
          )}
          {blocks.length > 0 && (
            <div>
              <label className="ka-label">Filter by Block</label>
              <select
                className="ka-select text-xs"
                value={blockFilter}
                onChange={(e) => {
                  setBlockFilter(e.target.value);
                  setVillageFilter('all');
                }}
              >
                <option value="all">All Blocks</option>
                {blocks.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          )}
          {villages.length > 0 && (
            <div>
              <label className="ka-label">Filter by Village</label>
              <select className="ka-select text-xs" value={villageFilter} onChange={(e) => setVillageFilter(e.target.value)}>
                <option value="all">All Villages</option>
                {villages.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="ka-label">Record Status</label>
            <select className="ka-select text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="approved">Approved Only</option>
              <option value="submitted">Submitted Only</option>
              <option value="draft">Drafts Only</option>
            </select>
          </div>
          <div className="flex items-end pb-0.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer bg-slate-50 dark:bg-slate-900/60 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 w-full">
              <input type="checkbox" checked={anonymize} onChange={(e) => setAnonymize(e.target.checked)} />
              <Shield className="w-3.5 h-3.5 text-brand-700 shrink-0" />
              <span>Anonymize PII & blur GPS</span>
            </label>
          </div>
        </div>
      </div>

      {/* Exact Included Sheets Preview */}
      {previewSheetNames.length > 0 && (
        <div className="ka-card p-4 border-brand-200 dark:border-brand-800 bg-brand-50/30 dark:bg-brand-950/20 space-y-2">
          <div className="text-xs font-semibold text-brand-800 dark:text-brand-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>Exact Sheets That Will Be Generated ({previewSheetNames.length}):</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {previewSheetNames.map((name) => (
              <span
                key={name}
                className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-brand-200 dark:border-brand-800 text-[11px] font-mono text-slate-700 dark:text-slate-200"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Sheet Picker */}
      <div className="ka-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">2. Select Excel Workbook Sheets</h3>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              className="text-brand-700 font-semibold hover:underline"
              onClick={() => setSelectedSheets(Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, true])))}
            >
              Select All
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              className="text-slate-500 hover:underline"
              onClick={() => setSelectedSheets(Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, false])))}
            >
              Clear
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {SHEET_OPTIONS.map((s) => (
            <label
              key={s.key}
              className={`p-3 rounded-lg border cursor-pointer flex items-start gap-2.5 transition-colors ${
                selectedSheets[s.key] ? 'border-brand-600 bg-brand-50/40 dark:bg-brand-950/30' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(selectedSheets[s.key])}
                onChange={(e) => setSelectedSheets({ ...selectedSheets, [s.key]: e.target.checked })}
              />
              <div>
                <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">{s.label}</div>
                <div className="text-[11px] text-slate-500">{s.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Livestock Category Filter (shown only when project has livestock records) */}
      {livestockRecords.length > 0 && livestockCategories.length > 0 && (
        <div className="ka-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">3. Filter Livestock Categories (Leave empty to export ALL)</h3>
            {selectedLivestockCats.length > 0 && (
              <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setSelectedLivestockCats([])}>
                Reset to All Categories
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[...livestockCategories]
              .sort((a, b) => a.order - b.order)
              .map((cat) => {
                const active = selectedLivestockCats.includes(cat.code);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setSelectedLivestockCats(
                        active ? selectedLivestockCats.filter((x) => x !== cat.code) : [...selectedLivestockCats, cat.code]
                      )
                    }
                    className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                      active ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {cat.name}
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Variable Subset Picker */}
      {allVars.length > 0 && (
        <div className="ka-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">
              {livestockRecords.length > 0 ? '4.' : '3.'} Variable Subset (Leave empty to export ALL {allVars.length} variables)
            </h3>
            {selectedVars.length > 0 && (
              <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setSelectedVars([])}>
                Reset to All
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allVars.map((v) => {
              const active = selectedVars.includes(v);
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setSelectedVars(active ? selectedVars.filter((x) => x !== v) : [...selectedVars, v])}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                    active ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {v}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Word Report (.docx) Options */}
      <div className="ka-card p-5 space-y-3 border-blue-200 dark:border-blue-900 bg-blue-50/30 dark:bg-blue-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
              <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Word Analysis Report &amp; Flow Charts (.docx)
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              सारा डेटा विश्लेषण, चार्ट और फ्लो-चार्ट एक ही Microsoft Word (.docx) फाइल में — Microsoft Word, LibreOffice और Google Docs के साथ 100% compatible।
            </p>
          </div>
          <button
            type="button"
            disabled={wordBusy || filteredResponses.length === 0}
            className="ka-btn-primary text-xs bg-blue-700 hover:bg-blue-800 border-blue-700 shrink-0"
            onClick={handleWordExport}
          >
            <FileText className="w-4 h-4" />
            {wordBusy ? 'Generating Word…' : 'Download Word Report (.docx)'}
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input type="checkbox" checked={wordFlowCharts} onChange={(e) => setWordFlowCharts(e.target.checked)} />
            <span>Flow Charts (Workflow + Pipeline + Skip Logic)</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input type="checkbox" checked={wordCharts} onChange={(e) => setWordCharts(e.target.checked)} />
            <span>Statistical Charts (Bar, Hist, Multi, Rank, Matrix)</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input type="checkbox" checked={wordCodebook} onChange={(e) => setWordCodebook(e.target.checked)} />
            <span>Codebook &amp; Variable Dictionary</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input type="checkbox" checked={wordRawAppendix} onChange={(e) => setWordRawAppendix(e.target.checked)} />
            <span>Respondent Data Summary Table</span>
          </label>
        </div>
      </div>

      {/* Download Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          disabled={wordBusy || filteredResponses.length === 0}
          className="ka-btn-primary py-3.5 text-sm bg-blue-700 hover:bg-blue-800 border-blue-700"
          onClick={handleWordExport}
        >
          <FileText className="w-5 h-5" /> {wordBusy ? 'Building .docx…' : 'Word Report (.docx)'}
        </button>
        <button type="button" className="ka-btn-primary py-3.5 text-sm" onClick={handleExcelExport}>
          <FileSpreadsheet className="w-5 h-5" /> Download Excel (.xlsx)
        </button>
        {livestockRecords.length > 0 && (
          <button type="button" className="ka-btn-secondary py-3.5 text-sm border-ochre-400" onClick={handleLivestockOnlyExport}>
            <FileSpreadsheet className="w-5 h-5 text-ochre-600" /> Livestock Workbook
          </button>
        )}
        <button type="button" className="ka-btn-secondary py-3.5 text-sm" onClick={handleCsvExport}>
          <Download className="w-5 h-5" /> Download CSV (UTF-8)
        </button>
        <button type="button" className="ka-btn-secondary py-3.5 text-sm" onClick={handleGeoJsonExport}>
          <Globe2 className="w-5 h-5" /> Download GeoJSON (QGIS)
        </button>
      </div>
    </div>
  );
};
