import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckSquare, Plus, Square, Trash2, Settings2 } from 'lucide-react';
import { db } from '../../db/database';
import type {
  IndividualAnimalRecord,
  LivestockCategoryDef,
  LivestockCountingMethod,
  LivestockCustomFieldDef,
  LivestockEntryMode,
  LivestockRecord,
} from '../../types';
import { computeLivestockSummary, isYoungStockCategory } from '../../lib/livestock';
import { generateId } from '../../lib/security';
import { normalizeLivestockCode } from '../../data/livestockPresets';

interface LivestockEntrySectionProps {
  projectId: string;
  responseId: string;
  surveyId: string;
  householdId: string;
  respondentId: string;
  blockId?: string;
  blockCode?: string;
  blockName?: string;
  villageId?: string;
  villageCode?: string;
  villageName?: string;
  language: 'en' | 'hi' | 'both';
  countingMethod: LivestockCountingMethod;
  onCountingMethodChange: (m: LivestockCountingMethod) => void;
  entryMode: LivestockEntryMode;
  onEntryModeChange: (m: LivestockEntryMode) => void;
  records: LivestockRecord[];
  onRecordsChange: (recs: LivestockRecord[]) => void;
  individualAnimals: IndividualAnimalRecord[];
  onIndividualAnimalsChange: (animals: IndividualAnimalRecord[]) => void;
}

export const LivestockEntrySection: React.FC<LivestockEntrySectionProps> = ({
  projectId,
  responseId,
  surveyId,
  householdId,
  respondentId,
  blockId,
  blockCode,
  blockName,
  villageId,
  villageCode,
  villageName,
  language,
  countingMethod,
  onCountingMethodChange,
  entryMode,
  onEntryModeChange,
  records,
  onRecordsChange,
  individualAnimals,
  onIndividualAnimalsChange,
}) => {
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatNameHi, setNewCatNameHi] = useState('');
  const [newCatDairy, setNewCatDairy] = useState(false);
  const [customizingCatId, setCustomizingCatId] = useState<string | null>(null);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<LivestockCustomFieldDef['type']>('integer');
  const [newFieldUnit, setNewFieldUnit] = useState('');

  // Load global defaults + project-specific custom categories
  const allCats = useLiveQuery(
    async () => {
      const list = await db.livestockCategories
        .filter((c) => c.projectId === null || c.projectId === projectId)
        .toArray();
      return list.sort((a, b) => a.order - b.order);
    },
    [projectId],
    [] as LivestockCategoryDef[]
  ) || [];

  const summary = useMemo(
    () => computeLivestockSummary(records, countingMethod, allCats, individualAnimals),
    [records, countingMethod, allCats, individualAnimals]
  );

  const selectedCodes = new Set(records.map((r) => r.categoryCode));

  const formatCatLabel = (cat: LivestockCategoryDef) => {
    if (language === 'hi' && cat.nameHi) return cat.nameHi;
    if (language === 'both' && cat.nameHi) return `${cat.name} / ${cat.nameHi}`;
    return cat.name;
  };

  const toggleCategory = (cat: LivestockCategoryDef) => {
    if (selectedCodes.has(cat.code)) {
      onRecordsChange(records.filter((r) => r.categoryCode !== cat.code));
      onIndividualAnimalsChange(individualAnimals.filter((a) => a.categoryCode !== cat.code));
    } else {
      const now = new Date().toISOString();
      const newRec: LivestockRecord = {
        id: generateId('lrec'),
        projectId,
        responseId,
        surveyId,
        householdId: householdId || surveyId,
        respondentId,
        blockId,
        blockCode,
        blockName,
        villageId,
        villageCode,
        villageName,
        categoryId: cat.id,
        categoryCode: cat.code,
        categoryName: cat.name,
        entryMode,
        totalCount: 1,
        maleCount: 0,
        femaleCount: 1,
        indigenousCount: 1,
        crossbredCount: 0,
        ageYoungCount: cat.isYoungStock ? 1 : 0,
        ageAdultCount: cat.isYoungStock ? 0 : 1,
        ageOldCount: 0,
        dailyMilkLiters: cat.supportsDairy ? 0 : undefined,
        purpose: cat.purposeOptions[0] ? [cat.purposeOptions[0]] : [],
        purposeText: cat.purposeOptions[0] || '',
        includedInParentTotal: countingMethod === 'young_inside_parent' && Boolean(cat.isYoungStock),
        customValues: {},
        createdAt: now,
        updatedAt: now,
      };
      onRecordsChange([...records, newRec]);
    }
  };

  const updateRecord = (id: string, patch: Partial<LivestockRecord>) => {
    onRecordsChange(
      records.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r))
    );
  };

  const handleAddCustomCategory = async () => {
    if (!newCatName.trim()) return;
    const code = normalizeLivestockCode(newCatName);
    const exists = allCats.find((c) => c.code === code);
    if (exists) {
      if (!selectedCodes.has(exists.code)) toggleCategory(exists);
      setShowAddCat(false);
      setNewCatName('');
      return;
    }
    const now = new Date().toISOString();
    const cat: LivestockCategoryDef = {
      id: generateId('lcat'),
      projectId,
      code,
      name: newCatName.trim(),
      nameHi: newCatNameHi.trim() || undefined,
      supportsDairy: newCatDairy,
      supportsBreedSplit: true,
      purposeOptions: ['Income / Sale', 'Domestic', 'Milk', 'Meat', 'Transport', 'Mixed'],
      customFields: [],
      order: allCats.length,
      isCustom: true,
      createdAt: now,
    };
    await db.livestockCategories.put(cat);
    toggleCategory(cat);
    setNewCatName('');
    setNewCatNameHi('');
    setNewCatDairy(false);
    setShowAddCat(false);
  };

  const handleAddCustomFieldToCategory = async (cat: LivestockCategoryDef) => {
    if (!newFieldLabel.trim()) return;
    const field: LivestockCustomFieldDef = {
      id: generateId('lcf'),
      key: newFieldLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
      label: newFieldLabel.trim(),
      type: newFieldType,
      unit: newFieldUnit.trim() || undefined,
    };
    const updated: LivestockCategoryDef = {
      ...cat,
      customFields: [...(cat.customFields || []), field],
    };
    await db.livestockCategories.put(updated);
    setNewFieldLabel('');
    setNewFieldUnit('');
  };

  const addIndividualAnimal = (rec: LivestockRecord) => {
    const now = new Date().toISOString();
    const catCount = individualAnimals.filter((a) => a.categoryCode === rec.categoryCode).length + 1;
    const animal: IndividualAnimalRecord = {
      id: generateId('ani'),
      projectId,
      responseId,
      livestockRecordId: rec.id,
      surveyId,
      householdId: householdId || surveyId,
      respondentId,
      blockId,
      blockName,
      villageId,
      villageName,
      categoryCode: rec.categoryCode,
      categoryName: rec.categoryName,
      animalTag: `${householdId || 'HH'}-${rec.categoryCode.slice(0, 2).toUpperCase()}${catCount}`,
      sex: 'female',
      breedType: 'indigenous',
      breedName: rec.indigenousBreed || '',
      ageMonths: 24,
      ageGroup: isYoungStockCategory(rec.categoryCode, allCats) ? 'young' : 'adult',
      lactationStatus: rec.categoryCode === 'cow' || rec.categoryCode === 'buffalo' ? 'lactating' : 'na',
      dailyMilkLiters: 0,
      purpose: rec.purpose?.[0] || '',
      healthStatus: 'Healthy',
      createdAt: now,
      updatedAt: now,
    };
    onIndividualAnimalsChange([...individualAnimals, animal]);
  };

  const updateAnimal = (id: string, patch: Partial<IndividualAnimalRecord>) => {
    onIndividualAnimalsChange(
      individualAnimals.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a))
    );
  };

  const syncAggregateFromIndividual = (rec: LivestockRecord) => {
    const list = individualAnimals.filter((a) => a.categoryCode === rec.categoryCode);
    if (list.length === 0) return;
    updateRecord(rec.id, {
      totalCount: list.length,
      maleCount: list.filter((a) => a.sex === 'male').length,
      femaleCount: list.filter((a) => a.sex === 'female').length,
      indigenousCount: list.filter((a) => a.breedType === 'indigenous').length,
      crossbredCount: list.filter((a) => a.breedType === 'crossbred' || a.breedType === 'exotic').length,
      ageYoungCount: list.filter((a) => a.ageGroup === 'young').length,
      ageAdultCount: list.filter((a) => a.ageGroup === 'adult').length,
      ageOldCount: list.filter((a) => a.ageGroup === 'old').length,
      dailyMilkLiters: Math.round(list.reduce((s, a) => s + (Number(a.dailyMilkLiters) || 0), 0) * 100) / 100,
    });
  };

  return (
    <div className="space-y-4 p-4 rounded-xl bg-brand-50/40 dark:bg-brand-950/20 border border-brand-200 dark:border-brand-800/70">
      {/* Header + Mode Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Multi-Category Livestock Details / बहु-श्रेणी पशुधन विवरण
          </h4>
          <p className="text-xs text-slate-500">
            Select ALL livestock categories owned by Household <strong className="font-mono">{householdId || surveyId}</strong> simultaneously.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={() => onEntryModeChange('aggregate')}
              className={`px-2.5 py-1.5 font-medium ${entryMode === 'aggregate' ? 'bg-brand-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Aggregate Entry
            </button>
            <button
              type="button"
              onClick={() => onEntryModeChange('individual')}
              className={`px-2.5 py-1.5 font-medium ${entryMode === 'individual' ? 'bg-brand-700 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Individual Animals
            </button>
          </div>
        </div>
      </div>

      {/* Counting Method Selector (Prevents Double-Counting!) */}
      <div className="p-3 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Counting Method (Double-Counting Guard):
        </span>
        <select
          className="ka-select text-xs py-1 sm:w-96"
          value={countingMethod}
          onChange={(e) => {
            const next = e.target.value as LivestockCountingMethod;
            onCountingMethodChange(next);
            onRecordsChange(
              records.map((r) => ({
                ...r,
                includedInParentTotal: next === 'young_inside_parent' && isYoungStockCategory(r.categoryCode, allCats),
              }))
            );
          }}
        >
          <option value="separate_categories">
            Calves & Heifers are separate categories (Sum ALL selected)
          </option>
          <option value="young_inside_parent">
            Calves & Heifers are already counted inside Cow/Buffalo (Exclude from total)
          </option>
        </select>
      </div>

      {/* Multi-Select Category Checkboxes */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Select All Applicable Livestock Categories ({records.length} selected)
          </span>
          <button
            type="button"
            onClick={() => setShowAddCat(!showAddCat)}
            className="text-xs font-semibold text-brand-700 dark:text-brand-400 inline-flex items-center gap-1 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" /> Add Custom Category
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
          {allCats.map((cat) => {
            const checked = selectedCodes.has(cat.code);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-all text-left ${
                  checked
                    ? 'bg-brand-700 text-white border-brand-700 shadow-sm'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-500'
                }`}
              >
                {checked ? <CheckSquare className="w-4 h-4 shrink-0" /> : <Square className="w-4 h-4 shrink-0 opacity-50" />}
                <span className="truncate">{formatCatLabel(cat)}</span>
              </button>
            );
          })}
        </div>

        {showAddCat && (
          <div className="mt-2 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 items-center">
            <input className="ka-input text-xs py-1.5 w-44" placeholder="Category name (e.g., Camel)" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} />
            <input className="ka-input text-xs py-1.5 w-36" placeholder="Hindi label (ऊँट)" value={newCatNameHi} onChange={(e) => setNewCatNameHi(e.target.value)} />
            <label className="inline-flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={newCatDairy} onChange={(e) => setNewCatDairy(e.target.checked)} />
              Dairy?
            </label>
            <button type="button" className="ka-btn-primary py-1.5 px-3 text-xs" onClick={handleAddCustomCategory}>
              Add & Select
            </button>
          </div>
        )}
      </div>

      {/* Independent Data Entry Section for EACH Selected Category */}
      {records.length === 0 ? (
        <div className="text-center py-6 text-xs text-slate-500 bg-white/60 dark:bg-slate-900/40 rounded-lg border border-dashed border-slate-300 dark:border-slate-700">
          Check one or more livestock categories above (e.g. <strong>Cow</strong>, <strong>Buffalo</strong>, <strong>Calf</strong>, <strong>Goat</strong>, <strong>Sheep</strong>) to enter details for each.
        </div>
      ) : (
        <div className="space-y-3">
          {records.map((rec) => {
            const cat = allCats.find((c) => c.code === rec.categoryCode);
            const isYoung = isYoungStockCategory(rec.categoryCode, allCats);
            const catAnimals = individualAnimals.filter((a) => a.categoryCode === rec.categoryCode);
            const sexMismatch = (Number(rec.maleCount) || 0) + (Number(rec.femaleCount) || 0) > rec.totalCount;
            const breedMismatch = (Number(rec.indigenousCount) || 0) + (Number(rec.crossbredCount) || 0) > rec.totalCount;

            return (
              <div key={rec.id} className="ka-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-brand-700 dark:text-brand-400">
                      {cat ? formatCatLabel(cat) : rec.categoryName}
                    </span>
                    <span className="ka-badge bg-brand-50 text-brand-700 ring-brand-600/20 font-mono">
                      Total: {rec.totalCount}
                    </span>
                    {rec.includedInParentTotal && (
                      <span className="ka-badge bg-amber-50 text-amber-700 ring-amber-600/20">
                        Subset of Cow/Buffalo (Not double-counted)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {cat && (
                      <button
                        type="button"
                        className="ka-btn-ghost text-xs p-1"
                        onClick={() => setCustomizingCatId(customizingCatId === cat.id ? null : cat.id)}
                        title="Add custom field for this animal category"
                      >
                        <Settings2 className="w-3.5 h-3.5" /> Fields
                      </button>
                    )}
                    <button
                      type="button"
                      className="ka-btn-ghost text-xs text-red-600 p-1"
                      onClick={() => cat && toggleCategory(cat)}
                      title="Remove category"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Custom Field Builder Drawer */}
                {cat && customizingCatId === cat.id && (
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 items-center text-xs">
                    <span className="font-semibold text-slate-600">Add custom field to {cat.name}:</span>
                    <input className="ka-input text-xs py-1 w-40" placeholder="e.g., Vaccination status" value={newFieldLabel} onChange={(e) => setNewFieldLabel(e.target.value)} />
                    <select className="ka-select text-xs py-1 w-28" value={newFieldType} onChange={(e) => setNewFieldType(e.target.value as LivestockCustomFieldDef['type'])}>
                      <option value="text">Text</option>
                      <option value="integer">Integer</option>
                      <option value="decimal">Decimal</option>
                    </select>
                    <input className="ka-input text-xs py-1 w-20" placeholder="Unit" value={newFieldUnit} onChange={(e) => setNewFieldUnit(e.target.value)} />
                    <button type="button" className="ka-btn-primary text-xs py-1 px-2.5" onClick={() => handleAddCustomFieldToCategory(cat)}>
                      Add Field
                    </button>
                  </div>
                )}

                {/* Aggregate Entry Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">Total Number *</label>
                    <input
                      type="number"
                      min={0}
                      className="ka-input py-1.5 font-mono font-bold text-sm"
                      value={rec.totalCount}
                      onChange={(e) => updateRecord(rec.id, { totalCount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Male Count</label>
                    <input
                      type="number"
                      min={0}
                      className="ka-input py-1.5 font-mono"
                      value={rec.maleCount ?? 0}
                      onChange={(e) => updateRecord(rec.id, { maleCount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Female Count</label>
                    <input
                      type="number"
                      min={0}
                      className="ka-input py-1.5 font-mono"
                      value={rec.femaleCount ?? 0}
                      onChange={(e) => updateRecord(rec.id, { femaleCount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Indigenous Qty</label>
                    <input
                      type="number"
                      min={0}
                      className="ka-input py-1.5 font-mono"
                      value={rec.indigenousCount ?? 0}
                      onChange={(e) => updateRecord(rec.id, { indigenousCount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Crossbred Qty</label>
                    <input
                      type="number"
                      min={0}
                      className="ka-input py-1.5 font-mono"
                      value={rec.crossbredCount ?? 0}
                      onChange={(e) => updateRecord(rec.id, { crossbredCount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  {(cat?.supportsDairy || rec.categoryCode === 'cow' || rec.categoryCode === 'buffalo') && (
                    <div>
                      <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Milk (L/day)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        className="ka-input py-1.5 font-mono"
                        value={rec.dailyMilkLiters ?? 0}
                        onChange={(e) => updateRecord(rec.id, { dailyMilkLiters: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </div>
                  )}
                </div>

                {/* Breed names & Age breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Indigenous Breed</label>
                    <input
                      className="ka-input py-1.5 text-xs"
                      list={`breeds_${rec.categoryCode}`}
                      placeholder="e.g., Sahiwal / Murrah"
                      value={rec.indigenousBreed || ''}
                      onChange={(e) => updateRecord(rec.id, { indigenousBreed: e.target.value })}
                    />
                    {cat?.defaultBreeds && (
                      <datalist id={`breeds_${rec.categoryCode}`}>
                        {cat.defaultBreeds.map((b) => <option key={b} value={b} />)}
                      </datalist>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Crossbred / Exotic Breed</label>
                    <input
                      className="ka-input py-1.5 text-xs"
                      placeholder="e.g., HF Cross / Jersey"
                      value={rec.crossbredBreed || ''}
                      onChange={(e) => updateRecord(rec.id, { crossbredBreed: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Young Age Qty</label>
                    <input type="number" min={0} className="ka-input py-1.5 font-mono" value={rec.ageYoungCount ?? 0} onChange={(e) => updateRecord(rec.id, { ageYoungCount: Number(e.target.value) || 0 })} />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Adult Age Qty</label>
                    <input type="number" min={0} className="ka-input py-1.5 font-mono" value={rec.ageAdultCount ?? 0} onChange={(e) => updateRecord(rec.id, { ageAdultCount: Number(e.target.value) || 0 })} />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">Old Age Qty</label>
                    <input type="number" min={0} className="ka-input py-1.5 font-mono" value={rec.ageOldCount ?? 0} onChange={(e) => updateRecord(rec.id, { ageOldCount: Number(e.target.value) || 0 })} />
                  </div>
                </div>

                {/* Purpose multi-select chips */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">Purpose:</span>
                  {(cat?.purposeOptions || ['Dairy / Milk', 'Meat', 'Draft', 'Income', 'Mixed']).map((p) => {
                    const active = (rec.purpose || []).includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          const cur = Array.from(new Set((rec.purpose || []).map(String)));
                          const next = cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p];
                          updateRecord(rec.id, { purpose: next, purposeText: next.join(', ') });
                        }}
                        className={`px-2 py-0.5 rounded-md border text-[11px] ${
                          active ? 'bg-brand-700 text-white border-brand-700' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                  {isYoung && (
                    <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(rec.includedInParentTotal)}
                        onChange={(e) => updateRecord(rec.id, { includedInParentTotal: e.target.checked })}
                      />
                      Already counted in Cow/Buffalo total
                    </label>
                  )}
                </div>

                {/* Custom researcher fields */}
                {cat?.customFields && cat.customFields.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                    {cat.customFields.map((cf) => (
                      <div key={cf.id}>
                        <label className="text-[11px] text-slate-500 block mb-1">
                          {cf.label}{cf.unit ? ` (${cf.unit})` : ''}
                        </label>
                        <input
                          type={cf.type === 'text' ? 'text' : 'number'}
                          step={cf.type === 'decimal' ? 'any' : '1'}
                          className="ka-input py-1 text-xs"
                          value={String(rec.customValues?.[cf.key] ?? '')}
                          onChange={(e) =>
                            updateRecord(rec.id, {
                              customValues: {
                                ...(rec.customValues || {}),
                                [cf.key]: cf.type === 'text' ? e.target.value : Number(e.target.value),
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Validation warnings */}
                {(sexMismatch || breedMismatch) && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {sexMismatch && `Male (${rec.maleCount}) + Female (${rec.femaleCount}) exceeds Total (${rec.totalCount}). `}
                    {breedMismatch && `Indigenous (${rec.indigenousCount}) + Crossbred (${rec.crossbredCount}) exceeds Total (${rec.totalCount}).`}
                  </p>
                )}

                {/* Individual Animal Entry Table (when Individual mode active OR animals already exist) */}
                {(entryMode === 'individual' || catAnimals.length > 0) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Individual {rec.categoryName} Records ({catAnimals.length})
                      </span>
                      <div className="flex gap-2">
                        {catAnimals.length > 0 && (
                          <button type="button" className="ka-btn-secondary py-1 px-2 text-[11px]" onClick={() => syncAggregateFromIndividual(rec)}>
                            Sync Totals from Rows
                          </button>
                        )}
                        <button type="button" className="ka-btn-primary py-1 px-2 text-[11px]" onClick={() => addIndividualAnimal(rec)}>
                          <Plus className="w-3 h-3" /> Add Animal
                        </button>
                      </div>
                    </div>
                    {catAnimals.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr>
                              <th className="ka-th py-1">Tag/ID</th>
                              <th className="ka-th py-1">Sex</th>
                              <th className="ka-th py-1">Breed Type</th>
                              <th className="ka-th py-1">Breed Name</th>
                              <th className="ka-th py-1">Age (mo)</th>
                              <th className="ka-th py-1">Milk (L)</th>
                              <th className="ka-th py-1">Health</th>
                              <th className="ka-th py-1"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {catAnimals.map((a) => (
                              <tr key={a.id}>
                                <td className="ka-td py-1"><input className="ka-input py-0.5 px-1.5 text-[11px] font-mono w-24" value={a.animalTag || ''} onChange={(e) => updateAnimal(a.id, { animalTag: e.target.value })} /></td>
                                <td className="ka-td py-1">
                                  <select className="ka-select py-0.5 px-1 text-[11px] w-20" value={a.sex} onChange={(e) => updateAnimal(a.id, { sex: e.target.value as IndividualAnimalRecord['sex'] })}>
                                    <option value="female">Female</option>
                                    <option value="male">Male</option>
                                    <option value="unknown">Unknown</option>
                                  </select>
                                </td>
                                <td className="ka-td py-1">
                                  <select className="ka-select py-0.5 px-1 text-[11px] w-24" value={a.breedType} onChange={(e) => updateAnimal(a.id, { breedType: e.target.value as IndividualAnimalRecord['breedType'] })}>
                                    <option value="indigenous">Indigenous</option>
                                    <option value="crossbred">Crossbred</option>
                                    <option value="exotic">Exotic</option>
                                  </select>
                                </td>
                                <td className="ka-td py-1"><input className="ka-input py-0.5 px-1.5 text-[11px] w-24" value={a.breedName || ''} onChange={(e) => updateAnimal(a.id, { breedName: e.target.value })} /></td>
                                <td className="ka-td py-1"><input type="number" min={0} className="ka-input py-0.5 px-1.5 text-[11px] w-16 font-mono" value={a.ageMonths ?? ''} onChange={(e) => updateAnimal(a.id, { ageMonths: Number(e.target.value) })} /></td>
                                <td className="ka-td py-1"><input type="number" min={0} step="0.5" className="ka-input py-0.5 px-1.5 text-[11px] w-16 font-mono" value={a.dailyMilkLiters ?? 0} onChange={(e) => updateAnimal(a.id, { dailyMilkLiters: Number(e.target.value) })} /></td>
                                <td className="ka-td py-1"><input className="ka-input py-0.5 px-1.5 text-[11px] w-20" value={a.healthStatus || ''} onChange={(e) => updateAnimal(a.id, { healthStatus: e.target.value })} /></td>
                                <td className="ka-td py-1">
                                  <button type="button" className="text-red-500 p-1" onClick={() => onIndividualAnimalsChange(individualAnimals.filter((x) => x.id !== a.id))}>×</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Automatic Livestock Summary Panel */}
      {records.length > 0 && (
        <div className="ka-card p-4 bg-white dark:bg-[#131a1a] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-400">
              Auto-Calculated Household Livestock Summary
            </h5>
            {summary.excludedYoungCount > 0 && (
              <span className="ka-badge bg-amber-50 text-amber-700 ring-amber-600/20">
                {summary.excludedYoungCount} young stock excluded to prevent double-counting
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center text-xs">
            {[
              ['Total Livestock', summary.totalLivestock, 'bg-brand-700 text-white'],
              ['Cows', summary.totalCows, 'bg-slate-100 dark:bg-slate-800'],
              ['Buffaloes', summary.totalBuffaloes, 'bg-slate-100 dark:bg-slate-800'],
              ['Goats', summary.totalGoats, 'bg-slate-100 dark:bg-slate-800'],
              ['Sheep', summary.totalSheep, 'bg-slate-100 dark:bg-slate-800'],
              ['Male / Female', `${summary.totalMale} / ${summary.totalFemale}`, 'bg-slate-100 dark:bg-slate-800'],
              ['Milk (L/day)', summary.totalDailyMilkLiters, 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className={`p-2 rounded-lg ${cls}`}>
                <div className="text-[10px] opacity-80">{label}</div>
                <div className="font-mono font-bold text-sm">{val}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            {summary.byCategory.map((c) => (
              <span key={c.code} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                {c.name}: {c.count} {c.includedInTotal ? `(${c.percentage}%)` : '[subset]'}
              </span>
            ))}
          </div>
          {summary.warnings.map((w, i) => (
            <p key={i} className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
