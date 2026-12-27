import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileSpreadsheet, Globe2, Shield } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import {
  downloadExcelWorkbook,
  generateCsvContent,
  generateGeoJson,
  triggerFileDownload,
} from '../../lib/excelExport';
import { NoProjectBanner, PageHeader } from '../ui/Common';

const SHEET_OPTIONS = [
  { key: 'rawData', label: '1. Raw_Data', desc: 'Original unaltered responses' },
  { key: 'cleanedData', label: '2. Cleaned_Data', desc: 'With accepted corrections applied' },
  { key: 'geoInfo', label: '3. Geographical_Information', desc: 'Codes, hierarchy & GPS' },
  { key: 'blockSummary', label: '4. Block_Wise_Summary', desc: 'Aggregated by block' },
  { key: 'villageSummary', label: '5. Village_Wise_Summary', desc: 'Aggregated by village' },
  { key: 'frequency', label: '6. Frequency_Distribution', desc: 'Categorical counts & %' },
  { key: 'descriptive', label: '7. Descriptive_Statistics', desc: 'Mean, SD, Q1–Q3, CI, skew' },
  { key: 'crossTab', label: '8. Cross_Tabulation', desc: 'Contingency table & χ²' },
  { key: 'statisticalAnalysis', label: '9. Statistical_Analysis', desc: 'Methodology & metadata' },
  { key: 'chartsData', label: '10. Charts', desc: 'Chart-ready summary tables' },
  { key: 'codebook', label: '11. Codebook', desc: 'Variables, Hindi labels, codes' },
  { key: 'qualityReport', label: '12. Data_Quality_Report', desc: 'Flagged anomalies & dupes' },
  { key: 'samplingSummary', label: '13. Sampling_Summary', desc: 'Planned vs actual sample' },
  { key: 'investigatorSummary', label: '14. Investigator_Summary', desc: 'Progress by investigator' },
  { key: 'repeatingGroups', label: 'Linked Repeating Sheets', desc: 'Members, Crops, Observations' },
  {
    key: 'livestockSheets',
    label: '9 Livestock Category Sheets',
    desc: 'Household_Livestock_Summary, Cow_Details, Buffalo_Details, Goat_Details, Sheep_Details, Other_Livestock, Total_Livestock_By_Household, Block_Wise_Livestock, Village_Wise_Livestock',
  },
] as const;

export const ExportView: React.FC = () => {
  const { activeProject, setNav, notify, can } = useApp();
  const [blockFilter, setBlockFilter] = useState('all');
  const [villageFilter, setVillageFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [anonymize, setAnonymize] = useState(false);
  const [selectedSheets, setSelectedSheets] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, true]))
  );
  const [selectedVars, setSelectedVars] = useState<string[]>([]);
  const [selectedLivestockCats, setSelectedLivestockCats] = useState<string[]>([]);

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
  const samplingPlan = useLiveQuery(
    () => (activeProject ? db.samplingPlans.where('projectId').equals(activeProject.id).first() : undefined),
    [activeProject?.id]
  );
  const livestockRecords = useLiveQuery(
    () => (activeProject ? db.livestockRecords.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];
  const individualAnimals = useLiveQuery(
    () => (activeProject ? db.individualAnimals.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];
  const livestockCategories = useLiveQuery(
    () =>
      activeProject
        ? db.livestockCategories.filter((c) => c.projectId === null || c.projectId === activeProject.id).toArray()
        : [],
    [activeProject?.id],
    []
  ) || [];

  const blocks = useMemo(() => Array.from(new Set(responses.map((r) => r.geoPath?.block?.name).filter(Boolean) as string[])).sort(), [responses]);
  const villages = useMemo(() => Array.from(new Set(responses.map((r) => r.geoPath?.village?.name).filter(Boolean) as string[])).sort(), [responses]);

  const allVars = useMemo(() => {
    const set = new Set<string>();
    for (const v of versions) {
      for (const q of v.questions) {
        if (!['section_heading', 'info_text', 'household_members', 'livestock_records', 'agricultural_records', 'multiple_observations', 'repeating_group'].includes(q.type)) {
          set.add(q.variableName);
        }
      }
    }
    return Array.from(set);
  }, [versions]);

  const filteredResponses = responses
    .filter((r) => (blockFilter === 'all' ? true : r.geoPath?.block?.name === blockFilter))
    .filter((r) => (villageFilter === 'all' ? true : r.geoPath?.village?.name === villageFilter))
    .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter));

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const handleExcelExport = () => {
    if (!can('exportData')) {
      notify('Your role does not have permission to export data.', 'error');
      return;
    }
    const file = downloadExcelWorkbook({
      project: activeProject,
      responses: filteredResponses,
      geoUnits,
      versions,
      samplingPlan,
      livestockRecords,
      individualAnimals,
      selectedLivestockCategories: selectedLivestockCats.length > 0 ? selectedLivestockCats : undefined,
      anonymize,
      includeSheets: selectedSheets,
      selectedVariables: selectedVars.length > 0 ? selectedVars : undefined,
    });
    notify(`Generated Excel workbook: ${file} (${filteredResponses.length} records, ${livestockRecords.length} livestock rows).`, 'success');
  };

  const handleLivestockOnlyExport = () => {
    if (!can('exportData')) {
      notify('Your role does not have permission to export data.', 'error');
      return;
    }
    const file = downloadExcelWorkbook({
      project: activeProject,
      responses: filteredResponses,
      geoUnits,
      versions,
      livestockRecords,
      individualAnimals,
      selectedLivestockCategories: selectedLivestockCats.length > 0 ? selectedLivestockCats : undefined,
      anonymize,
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
        livestockSheets: true,
      },
      filename: `${activeProject.code}_Livestock_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`,
    });
    notify(`Exported 9-sheet Livestock Excel workbook: ${file}`, 'success');
  };

  const handleCsvExport = () => {
    const csv = generateCsvContent(activeProject, filteredResponses, versions, anonymize, true, selectedVars.length > 0 ? selectedVars : undefined);
    const fn = `${activeProject.code}_Dataset_${new Date().toISOString().slice(0, 10)}${anonymize ? '_ANON' : ''}.csv`;
    triggerFileDownload(csv, fn, 'text/csv;charset=utf-8');
    notify(`Exported ${fn} (UTF-8 BOM for Hindi compatibility).`, 'success');
  };

  const handleGeoJsonExport = () => {
    const gj = generateGeoJson(activeProject, filteredResponses, versions, anonymize);
    const fn = `${activeProject.code}_Spatial_${new Date().toISOString().slice(0, 10)}${anonymize ? '_ANON' : ''}.geojson`;
    triggerFileDownload(JSON.stringify(gj, null, 2), fn, 'application/geo+json');
    notify(`Exported ${gj.features.length} spatial feature(s) to ${fn}.`, 'success');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Advanced Excel, Livestock, CSV & GIS Export"
        subtitle="Generate publication-ready multi-sheet Excel workbooks (.xlsx) locally via SheetJS — including all 14 research sheets AND 9 dedicated category-wise livestock sheets."
        badge={`${filteredResponses.length} records · ${livestockRecords.length} livestock rows`}
      />

      {/* Scope & Privacy Filters */}
      <div className="ka-card p-5 space-y-4">
        <h3 className="text-sm font-bold">1. Export Scope & Privacy</h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="ka-label">Filter by Block</label>
            <select className="ka-select text-xs" value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)}>
              <option value="all">All Blocks</option>
              {blocks.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div>
            <label className="ka-label">Filter by Village</label>
            <select className="ka-select text-xs" value={villageFilter} onChange={(e) => setVillageFilter(e.target.value)}>
              <option value="all">All Villages</option>
              {villages.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="ka-label">Record Status</label>
            <select className="ka-select text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="approved">Approved Only</option>
              <option value="submitted">Submitted Only</option>
              <option value="draft">Drafts Only</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer bg-slate-50 dark:bg-slate-900/60 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 w-full">
              <input type="checkbox" checked={anonymize} onChange={(e) => setAnonymize(e.target.checked)} />
              <Shield className="w-3.5 h-3.5 text-brand-700 shrink-0" />
              <span>Anonymize PII & blur GPS</span>
            </label>
          </div>
        </div>
      </div>

      {/* Sheet Picker */}
      <div className="ka-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">2. Select Excel Workbook Sheets</h3>
          <div className="flex gap-2 text-xs">
            <button type="button" className="text-brand-700 font-semibold hover:underline" onClick={() => setSelectedSheets(Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, true])))}>Select All</button>
            <span className="text-slate-300">|</span>
            <button type="button" className="text-slate-500 hover:underline" onClick={() => setSelectedSheets(Object.fromEntries(SHEET_OPTIONS.map((s) => [s.key, false])))}>Clear</button>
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

      {/* Livestock Category Filter */}
      {livestockCategories.length > 0 && (
        <div className="ka-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">
              3. Filter Livestock Categories (Leave empty to export ALL categories)
            </h3>
            {selectedLivestockCats.length > 0 && (
              <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setSelectedLivestockCats([])}>
                Reset to All Categories
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {livestockCategories.sort((a, b) => a.order - b.order).map((cat) => {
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
                  {active ? '✓ ' : ''}{cat.name}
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
            <h3 className="text-sm font-bold">4. Variable Subset (Leave empty to export ALL {allVars.length} variables)</h3>
            {selectedVars.length > 0 && (
              <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setSelectedVars([])}>Reset to All Variables</button>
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
                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition-colors ${
                    active ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {v}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="ka-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs text-slate-500 max-w-md">
          All exports execute 100% locally in your browser (and via native Share/Save on Android APK). Hindi Devanagari exports cleanly with UTF-8 encoding.
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className="ka-btn-secondary" onClick={handleGeoJsonExport}>
            <Globe2 className="w-4 h-4" /> Export GeoJSON (QGIS)
          </button>
          <button type="button" className="ka-btn-secondary" onClick={handleCsvExport}>
            <Download className="w-4 h-4" /> Export CSV
          </button>
          <button type="button" className="ka-btn-secondary" onClick={handleLivestockOnlyExport}>
            <FileSpreadsheet className="w-4 h-4" /> Livestock Excel (9 Sheets)
          </button>
          <button type="button" className="ka-btn-primary" onClick={handleExcelExport}>
            <FileSpreadsheet className="w-4 h-4" /> Complete Excel Workbook (.xlsx)
          </button>
        </div>
      </div>
    </div>
  );
};
