import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Cloud, Plus, RefreshCw, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { db } from '../../db/database';
import { useApp } from '../../context/AppContext';
import type { PermissionSet, SyncConfig, UserAccount, UserRole } from '../../types';
import { generateId, hashSecret, ROLE_DEFAULT_PERMISSIONS, ROLE_LABELS } from '../../lib/security';
import { runSyncCycle } from '../../lib/sync';
import { Modal, PageHeader, StatusBadge } from '../ui/Common';

const PERM_LABELS: Array<{ key: keyof PermissionSet; label: string }> = [
  { key: 'manageProjects', label: 'Manage Projects' },
  { key: 'manageTeam', label: 'Manage Team' },
  { key: 'editForms', label: 'Create/Edit Forms' },
  { key: 'manageGeo', label: 'Manage Geo Units' },
  { key: 'collectData', label: 'Collect Field Data' },
  { key: 'editOwnRecords', label: 'Edit Own Records' },
  { key: 'editAllRecords', label: 'Edit All Records' },
  { key: 'deleteRecords', label: 'Delete Records' },
  { key: 'reviewRecords', label: 'Review Records' },
  { key: 'approveRecords', label: 'Approve Records' },
  { key: 'viewAllData', label: 'View All Data' },
  { key: 'runStats', label: 'Run Statistics' },
  { key: 'exportData', label: 'Export Data' },
  { key: 'exportRawIdentifiers', label: 'Export Raw PII' },
  { key: 'manageBackups', label: 'Manage Backups' },
];

export const TeamView: React.FC = () => {
  const { users, projects, currentUser, updateSettings, notify, pendingSyncCount } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserAccount | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    institution: '',
    role: 'investigator' as UserRole,
    password: '',
    assignedProjectIds: [] as string[],
    permissions: { ...ROLE_DEFAULT_PERMISSIONS.investigator },
  });

  const savedSyncCfg = useLiveQuery(() => db.syncConfig.get('default'));
  const [syncForm, setSyncForm] = useState<SyncConfig>({
    id: 'default',
    enabled: false,
    provider: 'none',
    endpointUrl: '',
    apiKey: '',
    autoSyncOnOnline: false,
    conflictStrategy: 'manual',
  });
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (savedSyncCfg) setSyncForm(savedSyncCfg);
  }, [savedSyncCfg]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      email: '',
      phone: '',
      institution: '',
      role: 'investigator',
      password: '',
      assignedProjectIds: projects.map((p) => p.id),
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.investigator },
    });
    setModalOpen(true);
  };

  const openEdit = (u: UserAccount) => {
    setEditing(u);
    setForm({
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      institution: u.institution || '',
      role: u.role,
      password: '',
      assignedProjectIds: u.assignedProjectIds || [],
      permissions: { ...u.permissions },
    });
    setModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    let passwordHash = editing?.passwordHash;
    let passwordSalt = editing?.passwordSalt;
    if (form.password.trim()) {
      const hashed = await hashSecret(form.password.trim());
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const user: UserAccount = {
      id: editing?.id || generateId('usr'),
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim() || undefined,
      institution: form.institution.trim() || undefined,
      role: form.role,
      permissions: form.permissions,
      passwordHash,
      passwordSalt,
      assignedProjectIds: form.assignedProjectIds,
      assignedGeoUnitIds: editing?.assignedGeoUnitIds || [],
      active: true,
      createdAt: editing?.createdAt || now,
      updatedAt: now,
    };
    await db.users.put(user);
    notify(editing ? 'Updated team member.' : 'Added team member with RBAC permissions.', 'success');
    setModalOpen(false);
  };

  const saveSync = async () => {
    await db.syncConfig.put(syncForm);
    notify('Optional self-hosted sync configuration saved locally.', 'success');
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await runSyncCycle();
      notify(res.message, res.success ? 'success' : 'info');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Management & Multi-User Sync"
        subtitle="Configure role-based access control (Owner, Research Assistant, Field Investigator, Data Reviewer), customize granular permissions, and link an optional free self-hosted Supabase Community Edition backend."
        actions={
          <button type="button" className="ka-btn-primary" onClick={openAdd}>
            <UserPlus className="w-4 h-4" /> Add Team Member
          </button>
        }
      />

      {/* Roles Reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {(Object.entries(ROLE_LABELS) as Array<[UserRole, typeof ROLE_LABELS.owner]>).map(([role, meta]) => (
          <div key={role} className="ka-card p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-700 dark:text-brand-400">
              <Shield className="w-3.5 h-3.5" /> {meta.en}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{meta.desc}</div>
          </div>
        ))}
      </div>

      {/* Team Table */}
      <div className="ka-card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-400" />
          <h3 className="text-sm font-semibold">Research Team Members ({users.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="ka-th">Name</th>
                <th className="ka-th">Email</th>
                <th className="ka-th">Role</th>
                <th className="ka-th">Assigned Projects</th>
                <th className="ka-th">Active Session</th>
                <th className="ka-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isCur = currentUser?.id === u.id;
                return (
                  <tr key={u.id}>
                    <td className="ka-td font-medium">{u.name}</td>
                    <td className="ka-td text-xs font-mono">{u.email}</td>
                    <td className="ka-td"><StatusBadge status={u.role} /></td>
                    <td className="ka-td text-xs">{u.role === 'owner' ? 'All Projects' : `${u.assignedProjectIds.length} assigned`}</td>
                    <td className="ka-td">
                      {isCur ? (
                        <span className="ka-badge bg-emerald-50 text-emerald-700 ring-emerald-600/20">Current User</span>
                      ) : (
                        <button
                          type="button"
                          className="text-xs text-brand-700 font-medium hover:underline"
                          onClick={async () => {
                            await updateSettings({ currentUserId: u.id });
                            notify(`Switched active local session to ${u.name} (${u.role}).`, 'info');
                          }}
                        >
                          Switch User
                        </button>
                      )}
                    </td>
                    <td className="ka-td text-right">
                      <button type="button" className="ka-btn-ghost text-xs" onClick={() => openEdit(u)}>Permissions</button>
                      {u.role !== 'owner' && (
                        <button
                          type="button"
                          className="ka-btn-ghost text-xs text-red-600"
                          onClick={async () => {
                            await db.users.delete(u.id);
                            notify('Removed team member.', 'info');
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional Self-Hosted Sync Panel */}
      <div className="ka-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5 text-brand-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Optional Self-Hosted Backend Synchronization (Zero-Cost Policy)
              </h3>
              <p className="text-xs text-slate-500">
                Connect your own free self-hosted Supabase Community Edition (see <code>docs/supabase_schema.sql</code> for Row-Level Security policies) or custom REST API.
              </p>
            </div>
          </div>
          <span className="ka-badge bg-ochre-50 text-ochre-700 ring-ochre-600/20">
            {pendingSyncCount} Pending Item(s)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="ka-label">Sync Provider</label>
            <select
              className="ka-select text-xs"
              value={syncForm.provider}
              onChange={(e) => setSyncForm({ ...syncForm, provider: e.target.value as SyncConfig['provider'], enabled: e.target.value !== 'none' })}
            >
              <option value="none">Disabled (Local-Only Mode)</option>
              <option value="supabase">Supabase Community Edition (Self-Hosted)</option>
              <option value="custom_rest">Custom REST Sync Endpoint</option>
            </select>
          </div>
          <div>
            <label className="ka-label">Endpoint URL</label>
            <input className="ka-input text-xs font-mono" placeholder="https://your-self-hosted-instance" value={syncForm.endpointUrl} onChange={(e) => setSyncForm({ ...syncForm, endpointUrl: e.target.value })} />
          </div>
          <div>
            <label className="ka-label">Anon / API Key (stored locally only)</label>
            <input type="password" className="ka-input text-xs font-mono" placeholder="Optional key" value={syncForm.apiKey} onChange={(e) => setSyncForm({ ...syncForm, apiKey: e.target.value })} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <span>Conflict Strategy:</span>
              <select className="ka-select py-1 text-xs w-40" value={syncForm.conflictStrategy} onChange={(e) => setSyncForm({ ...syncForm, conflictStrategy: e.target.value as SyncConfig['conflictStrategy'] })}>
                <option value="manual">Manual Resolution (Safe)</option>
                <option value="local_wins">Local Wins</option>
                <option value="server_wins">Server Wins</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className="ka-btn-secondary text-xs" onClick={saveSync}>Save Sync Settings</button>
            <button type="button" className="ka-btn-primary text-xs" onClick={runSync} disabled={syncing}>
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync Now
            </button>
          </div>
        </div>
      </div>

      {/* Add/Edit User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Member: ${editing.name}` : 'Add Team Member'}
        size="lg"
        footer={
          <>
            <button type="button" className="ka-btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" form="team-form" className="ka-btn-primary">
              <Plus className="w-4 h-4" /> Save Member
            </button>
          </>
        }
      >
        <form id="team-form" onSubmit={handleSaveUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="ka-label">Full Name *</label>
              <input className="ka-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="ka-label">Email *</label>
              <input type="email" className="ka-input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="ka-label">Role</label>
              <select
                className="ka-select"
                value={form.role}
                onChange={(e) => {
                  const r = e.target.value as UserRole;
                  setForm({ ...form, role: r, permissions: { ...ROLE_DEFAULT_PERMISSIONS[r] } });
                }}
              >
                <option value="owner">Owner / Admin</option>
                <option value="assistant">Research Assistant</option>
                <option value="investigator">Field Investigator</option>
                <option value="reviewer">Data Reviewer</option>
              </select>
            </div>
            <div>
              <label className="ka-label">Set Local Passphrase / PIN (hashed PBKDF2)</label>
              <input type="password" className="ka-input" placeholder={editing ? 'Leave blank to keep existing' : 'Optional local PIN'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
          </div>

          <div>
            <label className="ka-label">Assigned Projects</label>
            <div className="flex flex-wrap gap-2">
              {projects.map((p) => {
                const checked = form.assignedProjectIds.includes(p.id);
                return (
                  <label key={p.id} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setForm({
                          ...form,
                          assignedProjectIds: checked
                            ? form.assignedProjectIds.filter((id) => id !== p.id)
                            : [...form.assignedProjectIds, p.id],
                        })
                      }
                    />
                    {p.code}
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="ka-label">Custom Granular Permissions</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PERM_LABELS.map((pl) => (
                <label key={pl.key} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.permissions[pl.key])}
                    onChange={(e) =>
                      setForm({ ...form, permissions: { ...form.permissions, [pl.key]: e.target.checked } })
                    }
                  />
                  {pl.label}
                </label>
              ))}
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
