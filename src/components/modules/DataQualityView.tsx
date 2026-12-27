import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckCircle2, Download, ShieldCheck, XCircle } from 'lucide-react';
import { db, logAudit } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { DataQualityIssue } from '../../types';
import { runDataQualityAudit } from '../../lib/dataQuality';
import { sanitizeCsvCell } from '../../lib/security';
import { triggerFileDownload } from '../../lib/excelExport';
import { NoProjectBanner, PageHeader, StatCard, StatusBadge } from '../ui/Common';

export const DataQualityView: React.FC = () => {
  const { activeProject, currentUser, notify, setNav, setEditingResponseId } = useApp();
  const [severityFilter, setSeverityFilter] = useState<'all' | 'error' | 'warning' | 'info'>('all');
  const [ruleFilter, setRuleFilter] = useState<string>('all');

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

  const savedIssues = useLiveQuery(
    () => (activeProject ? db.qualityIssues.where('projectId').equals(activeProject.id).toArray() : []),
    [activeProject?.id],
    []
  ) || [];

  const report = useMemo(() => {
    if (!activeProject) return null;
    const vMap = new Map(versions.map((v) => [v.id, v]));
    const existingMap = new Map<string, DataQualityIssue>();
    for (const si of savedIssues) {
      existingMap.set(`${si.responseId}|${si.ruleType}|${si.field || ''}|${si.message}`, si);
    }
    return runDataQualityAudit(activeProject.id, responses, vMap, existingMap);
  }, [activeProject, responses, versions, savedIssues]);

  if (!activeProject || !report) return <NoProjectBanner onGoProjects={() => setNav('projects')} />;

  const filteredIssues = report.issues
    .filter((i) => (severityFilter === 'all' ? true : i.severity === severityFilter))
    .filter((i) => (ruleFilter === 'all' ? true : i.ruleType === ruleFilter));

  const ruleTypes = Array.from(new Set(report.issues.map((i) => i.ruleType)));

  const handleAcceptCorrection = async (issue: DataQualityIssue) => {
    const resp = await db.responses.get(issue.responseId);
    if (!resp) return;
    const now = new Date().toISOString();
    // Preserve original `answers` strictly; store accepted correction in separate `cleanedOverrides` layer!
    if (issue.field && issue.suggestedValue !== undefined) {
      const overrides = { ...(resp.cleanedOverrides || {}), [issue.field]: issue.suggestedValue };
      await db.responses.update(resp.id, { cleanedOverrides: overrides, updatedAt: now });
    }
    await db.qualityIssues.put({
      ...issue,
      status: 'accepted',
      resolvedBy: currentUser?.id || 'local',
      resolvedAt: now,
    });
    await logAudit({
      projectId: activeProject.id,
      responseId: resp.id,
      userId: currentUser?.id || 'local',
      userName: currentUser?.name || 'Researcher',
      action: 'ACCEPT_QUALITY_CORRECTION',
      field: issue.field,
      previousValue: String(issue.currentValue ?? ''),
      newValue: String(issue.suggestedValue ?? ''),
      note: 'Original response preserved in Raw Data; correction stored in Cleaned Data layer.',
    });
    notify('Correction accepted into Cleaned Data layer (original raw response preserved).', 'success');
  };

  const handleRejectIssue = async (issue: DataQualityIssue) => {
    await db.qualityIssues.put({
      ...issue,
      status: 'rejected',
      resolvedBy: currentUser?.id || 'local',
      resolvedAt: new Date().toISOString(),
    });
    notify('Marked issue as reviewed / rejected.', 'info');
  };

  const exportReportCsv = () => {
    const headers = ['Survey_ID', 'Rule_Type', 'Severity', 'Field', 'Message', 'Current_Value', 'Suggested_Value', 'Status'];
    const lines = [
      headers.join(','),
      ...filteredIssues.map((i) =>
        [i.surveyId, i.ruleType, i.severity, i.field || '', i.message, i.currentValue ?? '', i.suggestedValue ?? '', i.status]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];
    triggerFileDownload('\uFEFF' + lines.join('\r\n'), `${activeProject.code}_Data_Quality_Report.csv`, 'text/csv;charset=utf-8');
    notify('Exported Data Quality Report CSV.', 'success');
  };

  return (
    <div>
      <PageHeader
        title="Data Quality & Validation Audit"
        subtitle="Automatically detect missing values, out-of-range outliers (e.g., age 250), duplicate IDs, inconsistent answers, and unusually fast submissions. Original raw responses are NEVER altered automatically."
        badge={activeProject.code}
        actions={
          <button type="button" className="ka-btn-primary" onClick={exportReportCsv}>
            <Download className="w-4 h-4" /> Export Quality CSV
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-6">
        <StatCard label="Completeness" value={`${report.completenessScore}%`} hint="Required fields filled" icon={<ShieldCheck className="w-5 h-5" />} tone="brand" />
        <StatCard label="Clean Records" value={report.cleanRecords} hint={`of ${report.totalRecords} total`} icon={<CheckCircle2 className="w-5 h-5" />} tone="emerald" />
        <StatCard label="With Errors" value={report.recordsWithErrors} hint="Action recommended" icon={<XCircle className="w-5 h-5" />} tone="red" />
        <StatCard label="With Warnings" value={report.recordsWithWarnings} hint="Review suggested" icon={<AlertTriangle className="w-5 h-5" />} tone="ochre" />
        <StatCard label="Duplicates" value={report.duplicateRespondents + report.duplicateHouseholds} hint={`${report.duplicateRespondents} resp · ${report.duplicateHouseholds} HH`} icon={<AlertTriangle className="w-5 h-5" />} tone="sky" />
      </div>

      {/* Filters */}
      <div className="ka-card p-3.5 mb-4 flex flex-wrap items-center gap-3">
        <select className="ka-select text-xs w-40" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)}>
          <option value="all">All Severities ({report.issues.length})</option>
          <option value="error">Errors Only</option>
          <option value="warning">Warnings Only</option>
          <option value="info">Info Only</option>
        </select>
        <select className="ka-select text-xs w-56" value={ruleFilter} onChange={(e) => setRuleFilter(e.target.value)}>
          <option value="all">All Issue Types</option>
          {ruleTypes.map((rt) => (
            <option key={rt} value={rt}>{rt.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <span className="text-xs text-slate-500 ml-auto">
          Showing {filteredIssues.length} finding(s)
        </span>
      </div>

      <div className="ka-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th">Severity</th>
                <th className="ka-th">Survey ID</th>
                <th className="ka-th">Type</th>
                <th className="ka-th">Field & Issue Description</th>
                <th className="ka-th">Current</th>
                <th className="ka-th">Suggested</th>
                <th className="ka-th">Status</th>
                <th className="ka-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredIssues.length === 0 ? (
                <tr>
                  <td colSpan={8} className="ka-td text-center py-8 text-emerald-700 font-medium">
                    No data quality issues detected for the selected filters!
                  </td>
                </tr>
              ) : (
                filteredIssues.slice(0, 200).map((issue) => (
                  <tr key={issue.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="ka-td"><StatusBadge status={issue.severity} /></td>
                    <td className="ka-td">
                      <button
                        type="button"
                        className="font-mono text-xs text-brand-700 hover:underline font-semibold"
                        onClick={() => {
                          setEditingResponseId(issue.responseId);
                          setNav('collect');
                        }}
                      >
                        {issue.surveyId}
                      </button>
                    </td>
                    <td className="ka-td text-xs capitalize whitespace-nowrap">{issue.ruleType.replace(/_/g, ' ')}</td>
                    <td className="ka-td text-xs max-w-md">
                      {issue.field && <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 mr-1.5">{issue.field}</span>}
                      <span>{issue.message}</span>
                    </td>
                    <td className="ka-td font-mono text-xs text-red-600">{issue.currentValue !== undefined ? String(issue.currentValue) : '—'}</td>
                    <td className="ka-td font-mono text-xs text-emerald-700">{issue.suggestedValue !== undefined ? String(issue.suggestedValue) : '—'}</td>
                    <td className="ka-td"><StatusBadge status={issue.status} /></td>
                    <td className="ka-td text-right whitespace-nowrap">
                      {issue.status === 'open' && (
                        <div className="inline-flex gap-1">
                          {issue.suggestedValue !== undefined && (
                            <button type="button" className="ka-btn-primary text-[11px] py-1 px-2" onClick={() => handleAcceptCorrection(issue)}>
                              Accept
                            </button>
                          )}
                          <button type="button" className="ka-btn-secondary text-[11px] py-1 px-2" onClick={() => handleRejectIssue(issue)}>
                            Dismiss
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
