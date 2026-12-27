import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import L from 'leaflet';
import { Download, Layers, MapPin, Trash2, Upload, WifiOff } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import { generateGeoJson, triggerFileDownload } from '../../lib/excelExport';
import { generateId, sanitizeCsvCell } from '../../lib/security';
import { NoProjectBanner, PageHeader, StatCard } from '../ui/Common';

const STATUS_DOT: Record<string, string> = {
  approved: '#0f766e',
  submitted: '#0284c7',
  under_review: '#d97706',
  draft: '#64748b',
  returned: '#dc2626',
};

export const GisMapView: React.FC = () => {
  const { activeProject, isOnline, notify, setNav } = useApp();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const boundariesLayerRef = useRef<L.LayerGroup | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [anonymizeGis, setAnonymizeGis] = useState(false);

  const responses = useLiveQuery(
    () => (activeProject ? db.responses.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const versions = useLiveQuery(
    () => (activeProject ? db.questionnaireVersions.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const boundaryLayers = useLiveQuery(
    () => (activeProject ? db.geoBoundaries.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const spatialPoints = responses.filter(
    (r) => typeof r.lat === 'number' && typeof r.lng === 'number' && Number.isFinite(r.lat) && Number.isFinite(r.lng)
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [26.85, 80.95], // Central India / UP default viewport (only camera; zero fake data!)
      zoom: 6,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    boundariesLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Plot survey markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const r of spatialPoints) {
      const ll: L.LatLngExpression = [r.lat!, r.lng!];
      bounds.push(ll);
      const color = STATUS_DOT[r.status] || '#0f5c52';
      L.circleMarker(ll, {
        radius: 7,
        fillColor: color,
        color: '#ffffff',
        weight: 2,
        fillOpacity: 0.9,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.4">
            <strong>${r.surveyId}</strong> (${r.status})<br/>
            Village: ${r.geoPath?.village?.name || '—'}<br/>
            Block: ${r.geoPath?.block?.name || '—'}<br/>
            Coords: ${r.lat!.toFixed(5)}, ${r.lng!.toFixed(5)}
            ${r.accuracy ? `<br/>Accuracy: ±${r.accuracy}m` : ''}
          </div>`
        )
        .addTo(layer);
    }
    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    }
  }, [spatialPoints]);

  // Plot imported GeoJSON boundary layers
  useEffect(() => {
    const layer = boundariesLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const b of boundaryLayers) {
      if (!b.visible) continue;
      try {
        L.geoJSON(b.geojson as GeoJSON.GeoJsonObject, {
          style: { color: b.color || '#0f5c52', weight: 2, fillOpacity: 0.08 },
        }).addTo(layer);
      } catch {
        // skip invalid GeoJSON
      }
    }
  }, [boundaryLayers]);

  if (!activeProject) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const handleImportGeoJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const count = Array.isArray(json?.features) ? json.features.length : 1;
      await db.geoBoundaries.put({
        id: generateId('bnd'),
        projectId: activeProject.id,
        name: file.name.replace(/\.(geo)?json$/i, ''),
        featureCount: count,
        geojson: json,
        color: '#0f5c52',
        visible: true,
        importedAt: new Date().toISOString(),
      });
      notify(`Imported GeoJSON boundary layer "${file.name}" (${count} features).`, 'success');
    } catch (err) {
      notify(`Invalid GeoJSON file: ${(err as Error).message}`, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleExportGeoJson = () => {
    const gj = generateGeoJson(activeProject, responses, versions, anonymizeGis);
    triggerFileDownload(
      JSON.stringify(gj, null, 2),
      `${activeProject.code}_Survey_Points${anonymizeGis ? '_ANON' : ''}.geojson`,
      'application/geo+json'
    );
    notify(`Exported ${gj.features.length} spatial point(s) to QGIS-ready GeoJSON.`, 'success');
  };

  const handleExportCoordCsv = () => {
    const headers = ['Survey_ID', 'Respondent_ID', 'Block_Code', 'Block_Name', 'Village_Code', 'Village_Name', 'Latitude', 'Longitude', 'Accuracy_m', 'Status'];
    const lines = [
      headers.join(','),
      ...spatialPoints.map((r) =>
        [
          r.surveyId,
          anonymizeGis ? `ANON-${r.surveyId.slice(-6)}` : r.respondentId,
          r.geoPath?.block?.code || '',
          r.geoPath?.block?.name || '',
          r.geoPath?.village?.code || '',
          r.geoPath?.village?.name || '',
          anonymizeGis ? Math.round(r.lat! * 100) / 100 : r.lat,
          anonymizeGis ? Math.round(r.lng! * 100) / 100 : r.lng,
          r.accuracy ?? '',
          r.status,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];
    triggerFileDownload('\uFEFF' + lines.join('\r\n'), `${activeProject.code}_Coordinates_QGIS.csv`, 'text/csv;charset=utf-8');
    notify(`Exported ${spatialPoints.length} coordinate row(s) for QGIS / ArcGIS.`, 'success');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="GIS & Spatial Mapping"
        subtitle="Visualize field survey GPS points on OpenStreetMap via Leaflet, overlay your own administrative GeoJSON boundary files, and export RFC 7946 GeoJSON & CSV directly for QGIS / ArcGIS."
        badge={activeProject.code}
        actions={
          <>
            <input ref={fileRef} type="file" accept=".geojson,.json" className="hidden" onChange={handleImportGeoJson} />
            <button type="button" className="ka-btn-secondary text-xs" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4" /> Import Boundary GeoJSON
            </button>
            <button type="button" className="ka-btn-secondary text-xs" onClick={handleExportCoordCsv}>
              <Download className="w-4 h-4" /> CSV (Coords)
            </button>
            <button type="button" className="ka-btn-primary text-xs" onClick={handleExportGeoJson}>
              <Download className="w-4 h-4" /> Export GeoJSON
            </button>
          </>
        }
      />

      {!isOnline && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Offline: Map tiles require internet, but all GPS coordinates remain safely stored and GeoJSON/CSV exports work 100% offline.</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Geotagged Points" value={spatialPoints.length} hint={`of ${responses.length} total records`} icon={<MapPin className="w-5 h-5" />} tone="brand" />
        <StatCard label="Boundary Layers" value={boundaryLayers.length} hint="User-imported GeoJSON" icon={<Layers className="w-5 h-5" />} tone="ochre" />
        <div className="ka-card p-4 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 block">Export Privacy</span>
            <label className="inline-flex items-center gap-2 text-xs mt-1.5 cursor-pointer">
              <input type="checkbox" checked={anonymizeGis} onChange={(e) => setAnonymizeGis(e.target.checked)} />
              <span>Mask PII & blur coordinates (~1 km)</span>
            </label>
          </div>
        </div>
      </div>

      {/* Interactive Leaflet Map */}
      <div className="ka-card overflow-hidden">
        <div ref={mapContainerRef} className="w-full h-[460px] bg-slate-100 dark:bg-slate-900" />
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-4 text-xs">
          {Object.entries(STATUS_DOT).map(([st, col]) => (
            <span key={st} className="inline-flex items-center gap-1.5 capitalize">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col }} />
              {st.replace(/_/g, ' ')}
            </span>
          ))}
        </div>
      </div>

      {/* Imported Boundary Layers */}
      {boundaryLayers.length > 0 && (
        <div className="ka-card p-4 space-y-2">
          <h3 className="text-sm font-semibold">Imported GeoJSON Boundary Layers</h3>
          {boundaryLayers.map((b) => (
            <div key={b.id} className="flex items-center justify-between p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={b.visible}
                  onChange={() => db.geoBoundaries.update(b.id, { visible: !b.visible })}
                />
                <span className="font-semibold">{b.name}</span>
                <span className="text-slate-500">({b.featureCount} features)</span>
              </label>
              <button type="button" className="text-red-600 p-1" onClick={() => db.geoBoundaries.delete(b.id)}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Coordinate Table */}
      <div className="ka-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Spatial Observation Coordinates (EPSG:4326 / WGS84)
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="ka-th">Survey ID</th>
                <th className="ka-th">Block</th>
                <th className="ka-th">Village</th>
                <th className="ka-th">Latitude</th>
                <th className="ka-th">Longitude</th>
                <th className="ka-th">Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {spatialPoints.slice(0, 100).map((r) => (
                <tr key={r.id}>
                  <td className="ka-td font-mono font-semibold">{r.surveyId}</td>
                  <td className="ka-td">{r.geoPath?.block?.name || '—'}</td>
                  <td className="ka-td">{r.geoPath?.village?.name || '—'}</td>
                  <td className="ka-td font-mono">{r.lat!.toFixed(6)}</td>
                  <td className="ka-td font-mono">{r.lng!.toFixed(6)}</td>
                  <td className="ka-td font-mono">{r.accuracy ? `±${r.accuracy}m` : 'Manual'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
