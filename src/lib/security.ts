import type { PermissionSet, UserAccount, UserRole } from '../types';

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, PermissionSet> = {
  owner: {
    manageProjects: true,
    manageTeam: true,
    editForms: true,
    manageGeo: true,
    collectData: true,
    editOwnRecords: true,
    editAllRecords: true,
    deleteRecords: true,
    reviewRecords: true,
    approveRecords: true,
    viewAllData: true,
    runStats: true,
    exportData: true,
    exportRawIdentifiers: true,
    manageBackups: true,
  },
  assistant: {
    manageProjects: false,
    manageTeam: false,
    editForms: false,
    manageGeo: false,
    collectData: true,
    editOwnRecords: true,
    editAllRecords: false,
    deleteRecords: false,
    reviewRecords: false,
    approveRecords: false,
    viewAllData: true,
    runStats: true,
    exportData: true,
    exportRawIdentifiers: false,
    manageBackups: false,
  },
  investigator: {
    manageProjects: false,
    manageTeam: false,
    editForms: false,
    manageGeo: false,
    collectData: true,
    editOwnRecords: true,
    editAllRecords: false,
    deleteRecords: false,
    reviewRecords: false,
    approveRecords: false,
    viewAllData: false,
    runStats: false,
    exportData: false,
    exportRawIdentifiers: false,
    manageBackups: false,
  },
  reviewer: {
    manageProjects: false,
    manageTeam: false,
    editForms: false,
    manageGeo: false,
    collectData: false,
    editOwnRecords: false,
    editAllRecords: true,
    deleteRecords: false,
    reviewRecords: true,
    approveRecords: true,
    viewAllData: true,
    runStats: true,
    exportData: true,
    exportRawIdentifiers: false,
    manageBackups: false,
  },
};

export const ROLE_LABELS: Record<UserRole, { en: string; hi: string; desc: string }> = {
  owner: {
    en: 'Owner / Admin',
    hi: 'स्वामी / प्रशासक',
    desc: 'Complete project control, team management, forms, approval, export & backups',
  },
  assistant: {
    en: 'Research Assistant',
    hi: 'शोध सहायक',
    desc: 'Access assigned projects, collect data, view progress, and run analysis',
  },
  investigator: {
    en: 'Field Investigator',
    hi: 'क्षेत्रीय अन्वेषक',
    desc: 'Access assigned forms & geo units, collect offline data, view personal progress',
  },
  reviewer: {
    en: 'Data Reviewer',
    hi: 'डेटा समीक्षक',
    desc: 'Review submitted records, flag errors, return corrections & approve verified records',
  },
};

export function hasPermission(
  user: UserAccount | null | undefined,
  permission: keyof PermissionSet,
  appMode: 'single' | 'multi'
): boolean {
  if (appMode === 'single') return true;
  if (!user || !user.active) return false;
  if (user.role === 'owner') return true;
  return Boolean(user.permissions?.[permission]);
}

export function canAccessProject(
  user: UserAccount | null | undefined,
  projectId: string,
  appMode: 'single' | 'multi'
): boolean {
  if (appMode === 'single') return true;
  if (!user || !user.active) return false;
  if (user.role === 'owner') return true;
  if (!user.assignedProjectIds || user.assignedProjectIds.length === 0) return false;
  return user.assignedProjectIds.includes(projectId);
}

// Cryptographic password/PIN hashing via Web Crypto PBKDF2-SHA256
export async function hashSecret(secret: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const encoder = new TextEncoder();
  const saltBytes = existingSalt
    ? hexToBytes(existingSalt)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes.buffer as ArrayBuffer,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    return { hash: bytesToHex(new Uint8Array(derived)), salt: saltHex };
  }

  // Fallback deterministic SHA-like digest only when SubtleCrypto is unavailable (e.g. non-HTTPS sandbox)
  let h = 2166136261;
  const combined = `${saltHex}:${secret}`;
  for (let i = 0; i < combined.length; i++) {
    h ^= combined.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return { hash: (h >>> 0).toString(16).padStart(8, '0'), salt: saltHex };
}

export async function verifySecret(secret: string, hash: string, salt: string): Promise<boolean> {
  const computed = await hashSecret(secret, salt);
  return timingSafeEqual(computed.hash, hash);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

export async function computeChecksum(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return bytesToHex(new Uint8Array(buf)).slice(0, 16);
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function generateId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Mitigate spreadsheet formula injection (CSV Injection) when opening in Excel/Calc
  const needsPrefix = /^[=+\-@\t\r]/.test(str);
  const safe = needsPrefix ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
