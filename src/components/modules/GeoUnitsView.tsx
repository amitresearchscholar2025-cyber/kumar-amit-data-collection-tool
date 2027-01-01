import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Edit3,
  Layers,
  MapPin,
  Navigation,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { GeoLevelDef, GeoUnit } from '../../types';
import { HIERARCHY_PRESETS } from '../../data/presets';
import { generateId } from '../../lib/security';
import { downloadGeoUnitTemplateExcel, parseGeoUnitsFromExcel } from '../../lib/excelExport';
import { ConfirmModal, Modal, NoProjectBanner, PageHeader } from '../ui/Common';
import { normalizeGeoCode } from '../../lib/logic';

export const GeoUnitsView: React.FC = () => {
  const { activeProject, users, settings, notify, setNav } = useApp();
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [blockFilter, setBlockFilter] = useState<string>('all');
  const [tab, setTab] = useState<'units' | 'hierarchy'>('units');

  const [unitModal, setUnitModal] = useState(false);
  const [editingUnit, setEditingUnit] = useState<GeoUnit | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GeoUnit | null>(null);
  const [form, setForm] = useState({
    levelId: '',
    parentId: '',
    code: '',
    name: '',
    nameHi: '',
    lat: '',
    lng: '',
    population: '',
    householdsCount: '',
    assignedInvestigatorIds: [] as string[],
    notes: '',
  });

  const [newLevel, setNewLevel] = useState({ name: '', nameHi: '', codePrefix: '' });
  const fileRef = useRef<HTMLInputElement>(null);

  const geoUnits = useLiveQuery(
    () => (activeProject ? db.geoUnits.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const unitMap = useMemo(() => new Map(geoUnits.map((u) => [u.id, u])), [geoUnits]);

  const coverageMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of responses) {
      for (const entry of Object.values(r.geoPath || {})) {
        map.set(entry.unitId, (map.get(entry.unitId) || 0) + 1);
      }
    }
    return map;
  }, [responses]);

  if (!activeProject) {
    return <NoProjectBanner onGoProjects={() => setNav('projects')} />;
  }

  const levels = [...activeProject.hierarchyLevels].sort((a, b) => a.order - b.order);
  const blockUnits = geoUnits
    .filter((u) => u.levelId === 'block' || u.levelId.toLowerCase().includes('block'))
    .sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));

  const belongsToFilteredBlock = (u: GeoUnit): boolean => {
    if (blockFilter === 'all') return true;
    const target = unitMap.get(blockFilter);
    const targetCode = normalizeGeoCode(target?.code);
    if (u.id === blockFilter || (targetCode && normalizeGeoCode(u.code) === targetCode)) return true;
    const visited = new Set<string>();
    let currParent = u.parentId || null;
    while (currParent && !visited.has(currParent)) {
      visited.add(currParent);
      if (currParent === blockFilter) return true;
      const p = unitMap.get(currParent);
      if (!p) return Boolean(targetCode && normalizeGeoCode(currParent) === targetCode);
      if (targetCode && normalizeGeoCode(p.code) === targetCode) return true;
      currParent = p.parentId || null;
    }
    return false;
  };

  const filteredUnits = geoUnits
    .filter((u) => (levelFilter === 'all' ? true : u.levelId === levelFilter))
    .filter(belongsToFilteredBlock)
    .filter((u) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return u.name.toLowerCase().includes(q) || (u.nameHi || '').toLowerCase().includes(q) || u.code.toLowerCase().includes(q);
    })
    .sort((a, b) => a.levelOrder - b.levelOrder || a.code.localeCompare(b.code));

  const openAddUnit = () => {
    const defaultLvl = levels.find((l) => l.isPrimaryUnit) || levels[0];
    setEditingUnit(null);
    setForm({
      levelId: defaultLvl?.id || '',
      parentId: '',
      code: `${defaultLvl?.codePrefix || 'UN'}-${String(geoUnits.length + 1).padStart(3, '0')}`,
      name: '',
      nameHi: '',
      lat: '',
      lng: '',
      population: '',
      householdsCount: '',
      assignedInvestigatorIds: [],
      notes: '',
    });
    setUnitModal(true);
  };

  const openEditUnit = (u: GeoUnit) => {
    setEditingUnit(u);
    setForm({
      levelId: u.levelId,
      parentId: u.parentId || '',
      code: u.code,
      name: u.name,
      nameHi: u.nameHi || '',
      lat: u.lat !== undefined ? String(u.lat) : '',
      lng: u.lng !== undefined ? String(u.lng) : '',
      population: u.population !== undefined ? String(u.population) : '',
      householdsCount: u.householdsCount !== undefined ? String(u.householdsCount) : '',
      assignedInvestigatorIds: u.assignedInvestigatorIds || [],
      notes: u.notes || '',
    });
    setUnitModal(true);
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lvl = levels.find((l) => l.id === form.levelId);
    if (!lvl) {
      notify('Please select a valid geographical level.', 'error');
      return;
    }
    const now = new Date().toISOString();
    const payload: GeoUnit = {
      id: editingUnit?.id || generateId('geo'),
      projectId: activeProject.id,
      levelId: lvl.id,
      levelOrder: lvl.order,
      parentId: form.parentId || null,
      code: form.code.trim(),
      name: form.name.trim(),
      nameHi: form.nameHi.trim() || undefined,
      lat: form.lat !== '' && Number.isFinite(Number(form.lat)) ? Number(form.lat) : undefined,
      lng: form.lng !== '' && Number.isFinite(Number(form.lng)) ? Number(form.lng) : undefined,
      population: form.population !== '' && Number.isFinite(Number(form.population)) ? Number(form.population) : undefined,
      householdsCount: form.householdsCount !== '' && Number.isFinite(Number(form.householdsCount)) ? Number(form.householdsCount) : undefined,
      assignedInvestigatorIds: form.assignedInvestigatorIds,
      notes: form.notes.trim() || undefined,
      createdAt: editingUnit?.createdAt || now,
      updatedAt: now,
    };
    await db.geoUnits.put(payload);
    notify(editingUnit ? 'Geographical unit updated.' : 'Geographical unit added.', 'success');
    setUnitModal(false);
  };

  const captureGpsForUnit = () => {
    if (!navigator.geolocation) {
      notify('Geolocation not supported by this browser.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        notify(`Captured GPS (±${Math.round(pos.coords.accuracy)}m)`, 'success');
      },
      (err) => notify(`GPS error: ${err.message}. You can enter coordinates manually.`, 'warning'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseGeoUnitsFromExcel(file);
      if (rows.length === 0) {
        notify('No valid geographical unit rows found in Excel file.', 'warning');
        return;
      }
      const now = new Date().toISOString();
      const byCode = new Map<string, string>();
      for (const existing of geoUnits) byCode.set(normalizeGeoCode(existing.code), existing.id);

      // Pass 1: assign stable IDs for every row regardless of row order in Excel
      const resolvedIds = rows.map((r) => {
        const normCode = normalizeGeoCode(r.code);
        const existingId = byCode.get(normCode);
        const id = existingId || generateId('geo');
        byCode.set(normCode, id);
        return id;
      });

      // Pass 2: link parentId strictly using normalized Parent_Code (works even if village precedes block!)
      const newUnits: GeoUnit[] = rows.map((r, i) => {
        const lvl = levels.find((l) => l.id === r.levelId || l.name.toLowerCase() === r.levelId) || levels[levels.length - 1];
        const normParent = normalizeGeoCode(r.parentCode);
        return {
          id: resolvedIds[i],
          projectId: activeProject.id,
          levelId: lvl.id,
          levelOrder: lvl.order,
          parentId: normParent ? byCode.get(normParent) || null : null,
          code: r.code.trim(),
          name: r.name,
          nameHi: r.nameHi,
          lat: r.lat,
          lng: r.lng,
          population: r.population,
          assignedInvestigatorIds: [],
          createdAt: now,
          updatedAt: now,
        };
      });
      await db.geoUnits.bulkPut(newUnits);
      notify(`Imported ${newUnits.length} geographical unit(s) from Excel.`, 'success');
    } catch (err) {
      notify(`Import failed: ${(err as Error).message}`, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleExportUnitsExcel = () => {
    const data = geoUnits.map((u) => ({
      Level_ID: u.levelId,
      Code: u.code,
      Name_EN: u.name,
      Name_HI: u.nameHi || '',
      Parent_Code: u.parentId ? unitMap.get(u.parentId)?.code || '' : '',
      Latitude: u.lat ?? '',
      Longitude: u.lng ?? '',
      Population: u.population ?? '',
      Survey_Count: coverageMap.get(u.id) || 0,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data.length ? data : [{ Note: 'No units' }]);
    XLSX.utils.book_append_sheet(wb, ws, 'Geographical_Units');
    XLSX.writeFile(wb, `${activeProject.code}_Geographical_Units.xlsx`);
    notify('Exported geographical units to Excel.', 'success');
  };

  // Hierarchy level editor
  const saveLevels = async (next: GeoLevelDef[]) => {
    const ordered = next.map((l, idx) => ({ ...l, order: idx }));
    await db.projects.update(activeProject.id, {
      hierarchyLevels: ordered,
      updatedAt: new Date().toISOString(),
    });
    notify('Geographical hierarchy updated.', 'success');
  };

  const addLevel = async () => {
    if (!newLevel.name.trim()) return;
    const id = newLevel.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const next: GeoLevelDef[] = [
      ...levels,
      {
        id: levels.some((l) => l.id === id) ? `${id}_${Date.now().toString(36).slice(-3)}` : id,
        name: newLevel.name.trim(),
        nameHi: newLevel.nameHi.trim() || undefined,
        order: levels.length,
        codePrefix: (newLevel.codePrefix || newLevel.name.slice(0, 2)).toUpperCase(),
      },
    ];
    await saveLevels(next);
    setNewLevel({ name: '', nameHi: '', codePrefix: '' });
  };

  const moveLevel = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= levels.length) return;
    const arr = [...levels];
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    await saveLevels(arr);
  };

  const removeLevel = async (id: string) => {
    if (levels.length <= 1) {
      notify('At least one geographical level is required.', 'warning');
      return;
    }
    await saveLevels(levels.filter((l) => l.id !== id));
  };

  const renameLevel = async (id: string, patch: Partial<GeoLevelDef>) => {
    await saveLevels(levels.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const selectedLevelOrder = levels.find((l) => l.id === form.levelId)?.order ?? 0;
  const parentCandidates = geoUnits.filter((u) => u.levelOrder < selectedLevelOrder);

  return (
    <div>
      <PageHeader
        title="Geographical Units"
        subtitle="Configure a flexible geographical hierarchy and manage administrative or physical sampling units with GPS coordinates, investigator assignments, and Excel import/export."
        badge={activeProject.code}
        actions={
          <>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportExcel} />
            <button type="button" className="ka-btn-secondary" onClick={() => downloadGeoUnitTemplateExcel(activeProject)}>
              <Download className="w-4 h-4" /> Template
            </button>
            <button type="button" className="ka-btn-secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4" /> Import Excel
            </button>
            <button type="button" className="ka-btn-secondary" onClick={handleExportUnitsExcel}>
              <Download className="w-4 h-4" /> Export
            </button>
            <button type="button" className="ka-btn-primary" onClick={openAddUnit}>
              <Plus className="w-4 h-4" /> Add Unit
            </button>
          </>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-2 mb-5">
        <button
          type="button"
          onClick={() => setTab('units')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${
            tab === 'units' ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <MapPin className="w-4 h-4" /> Units ({geoUnits.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('hierarchy')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium ${
            tab === 'hierarchy' ? 'bg-brand-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <Layers className="w-4 h-4" /> Configure Hierarchy ({levels.length} levels)
        </button>
      </div>

      {tab === 'hierarchy' ? (
        <div className="space-y-5">
          {/* Hierarchy breadcrumb */}
          <div className="ka-card p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Current Project Hierarchy
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {levels.map((l, idx) => (
                <React.Fragment key={l.id}>
                  <span className="px-3 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/70 text-brand-800 dark:text-brand-300 text-xs font-semibold">
                    {l.name}
                    {l.nameHi && settings.showHindiLabels ? ` (${l.nameHi})` : ''}
                  </span>
                  {idx < levels.length - 1 && <span className="text-slate-400 text-xs">→</span>}
                </React.Fragment>
              ))}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 block mb-2">
                Apply Geography Preset
              </span>
              <div className="flex flex-wrap gap-2">
                {Object.entries(HIERARCHY_PRESETS).map(([k, preset]) => (
                  <button
                    key={k}
                    type="button"
                    className="ka-btn-secondary text-xs py-1.5"
                    onClick={() => saveLevels(preset.levels.map((l) => ({ ...l })))}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Level editor */}
          <div className="ka-card overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="ka-th w-16">Order</th>
                  <th className="ka-th">Level Name (English)</th>
                  <th className="ka-th">Level Name (Hindi)</th>
                  <th className="ka-th w-28">Code Prefix</th>
                  <th className="ka-th w-32 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {levels.map((l, idx) => (
                  <tr key={l.id}>
                    <td className="ka-td font-mono text-xs">{idx + 1}</td>
                    <td className="ka-td">
                      <input
                        className="ka-input py-1 text-xs"
                        defaultValue={l.name}
                        onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && renameLevel(l.id, { name: e.target.value.trim() })}
                      />
                    </td>
                    <td className="ka-td">
                      <input
                        className="ka-input py-1 text-xs"
                        defaultValue={l.nameHi || ''}
                        placeholder="हिंदी नाम"
                        onBlur={(e) => e.target.value !== (l.nameHi || '') && renameLevel(l.id, { nameHi: e.target.value.trim() })}
                      />
                    </td>
                    <td className="ka-td">
                      <input
                        className="ka-input py-1 text-xs font-mono uppercase"
                        defaultValue={l.codePrefix}
                        onBlur={(e) => e.target.value.trim() && renameLevel(l.id, { codePrefix: e.target.value.trim().toUpperCase() })}
                      />
                    </td>
                    <td className="ka-td text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" className="ka-btn-ghost p-1" onClick={() => moveLevel(idx, -1)} disabled={idx === 0}>
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className="ka-btn-ghost p-1" onClick={() => moveLevel(idx, 1)} disabled={idx === levels.length - 1}>
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className="ka-btn-ghost p-1 text-red-600" onClick={() => removeLevel(l.id)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="p-4 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row gap-2">
              <input className="ka-input text-sm" placeholder="New level name (e.g., Watershed, Ward, Hamlet)" value={newLevel.name} onChange={(e) => setNewLevel({ ...newLevel, name: e.target.value })} />
              <input className="ka-input text-sm" placeholder="Hindi label (optional)" value={newLevel.nameHi} onChange={(e) => setNewLevel({ ...newLevel, nameHi: e.target.value })} />
              <input className="ka-input text-sm sm:w-32 font-mono uppercase" placeholder="Prefix (WS)" value={newLevel.codePrefix} onChange={(e) => setNewLevel({ ...newLevel, codePrefix: e.target.value })} />
              <button type="button" className="ka-btn-primary shrink-0" onClick={addLevel}>
                <Plus className="w-4 h-4" /> Add Level
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Search & filter */}
          <div className="ka-card p-3.5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                className="ka-input pl-9"
                placeholder="Search by unit code, English name, or Hindi name…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="ka-select sm:w-56" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              <option value="all">All Hierarchy Levels</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({geoUnits.filter((u) => u.levelId === l.id).length})
                </option>
              ))}
            </select>
            {blockUnits.length > 0 && (
              <select className="ka-select sm:w-56" value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)}>
                <option value="all">All Blocks ({blockUnits.length})</option>
                {blockUnits.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="ka-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="ka-th">Code</th>
                    <th className="ka-th">Level</th>
                    <th className="ka-th">Unit Name</th>
                    <th className="ka-th">Parent Unit</th>
                    <th className="ka-th">GPS (Lat, Lng)</th>
                    <th className="ka-th">Population</th>
                    <th className="ka-th">Surveys</th>
                    <th className="ka-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUnits.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="ka-td text-center py-8 text-slate-400">
                        No geographical units yet. Add units manually or import from Excel using the Template button above.
                      </td>
                    </tr>
                  ) : (
                    filteredUnits.map((u) => {
                      const lvl = levels.find((l) => l.id === u.levelId);
                      const parent = u.parentId ? unitMap.get(u.parentId) : null;
                      const count = coverageMap.get(u.id) || 0;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="ka-td font-mono text-xs font-semibold text-brand-700 dark:text-brand-400">{u.code}</td>
                          <td className="ka-td text-xs">{lvl?.name || u.levelId}</td>
                          <td className="ka-td">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{u.name}</div>
                            {u.nameHi && <div className="text-xs text-slate-500">{u.nameHi}</div>}
                          </td>
                          <td className="ka-td text-xs text-slate-500">
                            {parent ? `${parent.name} (${parent.code})` : '—'}
                          </td>
                          <td className="ka-td font-mono text-xs">
                            {u.lat !== undefined && u.lng !== undefined
                              ? `${u.lat.toFixed(4)}, ${u.lng.toFixed(4)}`
                              : '—'}
                          </td>
                          <td className="ka-td text-xs tabular-nums">
                            {u.population !== undefined ? u.population.toLocaleString('en-IN') : '—'}
                          </td>
                          <td className="ka-td">
                            <span className={`ka-badge ${count > 0 ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 ring-slate-300/60 dark:bg-slate-800 dark:text-slate-400'}`}>
                              {count}
                            </span>
                          </td>
                          <td className="ka-td text-right whitespace-nowrap">
                            <button type="button" className="ka-btn-ghost p-1.5" onClick={() => openEditUnit(u)}>
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" className="ka-btn-ghost p-1.5 text-red-600" onClick={() => setDeleteTarget(u)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Unit Modal */}
      <Modal
        open={unitModal}
        onClose={() => setUnitModal(false)}
        title={editingUnit ? 'Edit Geographical Unit' : 'Add Geographical Unit'}
        size="md"
        footer={
          <>
            <button type="button" className="ka-btn-secondary" onClick={() => setUnitModal(false)}>Cancel</button>
            <button type="submit" form="geo-form" className="ka-btn-primary">Save Unit</button>
          </>
        }
      >
        <form id="geo-form" onSubmit={handleSaveUnit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="ka-label">Hierarchy Level *</label>
              <select className="ka-select" value={form.levelId} onChange={(e) => setForm({ ...form, levelId: e.target.value, parentId: '' })}>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="ka-label">Unique Code *</label>
              <input className="ka-input font-mono" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </div>
          </div>

          <div>
            <label className="ka-label">Parent Geographical Unit</label>
            <select className="ka-select" value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
              <option value="">None (Root Level)</option>
              {parentCandidates.map((u) => (
                <option key={u.id} value={u.id}>
                  [{levels.find((l) => l.id === u.levelId)?.name}] {u.name} ({u.code})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="ka-label">Name (English) *</label>
              <input className="ka-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="ka-label">Name (Hindi)</label>
              <input className="ka-input" value={form.nameHi} onChange={(e) => setForm({ ...form, nameHi: e.target.value })} placeholder="हिंदी नाम" />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="ka-label mb-0">GPS Coordinates (Optional)</label>
              <button type="button" className="text-xs font-medium text-brand-700 dark:text-brand-400 inline-flex items-center gap-1 hover:underline" onClick={captureGpsForUnit}>
                <Navigation className="w-3 h-3" /> Capture Current GPS
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" step="any" className="ka-input font-mono" placeholder="Latitude (e.g. 26.8467)" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
              <input type="number" step="any" className="ka-input font-mono" placeholder="Longitude (e.g. 80.9462)" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="ka-label">Total Population</label>
              <input type="number" min={0} className="ka-input" value={form.population} onChange={(e) => setForm({ ...form, population: e.target.value })} />
            </div>
            <div>
              <label className="ka-label">Total Households</label>
              <input type="number" min={0} className="ka-input" value={form.householdsCount} onChange={(e) => setForm({ ...form, householdsCount: e.target.value })} />
            </div>
          </div>

          {users.length > 0 && (
            <div>
              <label className="ka-label">Assign Investigators</label>
              <div className="flex flex-wrap gap-2">
                {users.map((u) => {
                  const checked = form.assignedInvestigatorIds.includes(u.id);
                  return (
                    <label key={u.id} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setForm((prev) => ({
                            ...prev,
                            assignedInvestigatorIds: checked
                              ? prev.assignedInvestigatorIds.filter((id) => id !== u.id)
                              : [...prev.assignedInvestigatorIds, u.id],
                          }))
                        }
                      />
                      {u.name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Geographical Unit?"
        message={`Delete "${deleteTarget?.name}" (${deleteTarget?.code})? Existing survey records will retain their saved geo path snapshot.`}
        confirmLabel="Delete Unit"
        onConfirm={async () => {
          if (deleteTarget) {
            await db.geoUnits.delete(deleteTarget.id);
            notify('Geographical unit deleted.', 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
