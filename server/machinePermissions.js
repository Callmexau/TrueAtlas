import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordAuditEvent } from './auditLog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const PERMISSIONS_PATH = path.join(DATA_DIR, 'permissions.json');

export const PERMISSION_DEFINITIONS = [
  { key: 'voiceAndChat', label: 'Voix & conversation IA' },
  { key: 'webAccess', label: 'Recherche web & lecture de sites' },
  { key: 'memoryWrite', label: 'Écriture dans la mémoire persistante' },
  { key: 'codeExecution', label: 'Exécution isolée de code & scripts' },
  { key: 'machineControl', label: 'Contrôle des dossiers & applications' },
  { key: 'financialOps', label: 'Opérations financières & transactions' },
  { key: 'emailSending', label: 'Envoi d’e-mails' },
];

const PRIMARY_LOCAL_DEFAULTS = {
  voiceAndChat: true,
  webAccess: true,
  memoryWrite: true,
  codeExecution: true,
  machineControl: true,
  financialOps: true,
  emailSending: true,
};

// Least-privilege defaults for any additional/remote connected machine
const SECONDARY_MACHINE_DEFAULTS = {
  voiceAndChat: true,
  webAccess: true,
  memoryWrite: false,
  codeExecution: false,
  machineControl: false,
  financialOps: false,
  emailSending: false,
};

const machineContextStorage = new AsyncLocalStorage();

function loadStore(filePath = PERMISSIONS_PATH) {
  if (!fs.existsSync(filePath)) return { machines: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed.machines === 'object' && parsed.machines !== null) {
      return parsed;
    }
  } catch {
    // ignore corrupt store and reinitialize safely
  }
  return { machines: {} };
}

function saveStore(store, filePath = PERMISSIONS_PATH) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), 'utf8');
}

export function sanitizeMachineId(rawId) {
  const cleaned = String(rawId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'local-default';
}

export function registerOrTouchMachine({
  machineId,
  label = '',
  ip = '127.0.0.1',
  userAgent = '',
  filePath = PERMISSIONS_PATH,
} = {}) {
  const id = sanitizeMachineId(machineId);
  const store = loadStore(filePath);
  const existing = store.machines[id];
  const isFirstMachine = Object.keys(store.machines).length === 0;
  const now = new Date().toISOString();

  if (existing) {
    existing.lastSeenAt = now;
    if (ip) existing.ip = String(ip).slice(0, 64);
    if (userAgent && !existing.userAgent) existing.userAgent = String(userAgent).slice(0, 140);
    if (label && !existing.customLabel) existing.label = String(label).slice(0, 80);
    saveStore(store, filePath);
    return existing;
  }

  const defaults = isFirstMachine ? PRIMARY_LOCAL_DEFAULTS : SECONDARY_MACHINE_DEFAULTS;
  const record = {
    machineId: id,
    label: String(label || (isFirstMachine ? 'Machine principale' : `Machine ${id.slice(0, 8)}`)).slice(0, 80),
    customLabel: Boolean(label),
    isPrimary: isFirstMachine,
    ip: String(ip || '127.0.0.1').slice(0, 64),
    userAgent: String(userAgent || '').slice(0, 140),
    createdAt: now,
    lastSeenAt: now,
    permissions: { ...defaults },
  };
  store.machines[id] = record;
  saveStore(store, filePath);

  recordAuditEvent({
    category: 'security',
    action: 'machine_registered',
    status: 'ok',
    machineId: id,
    details: { isPrimary: isFirstMachine, permissions: record.permissions },
  });

  return record;
}

export function listMachines(filePath = PERMISSIONS_PATH) {
  const store = loadStore(filePath);
  return Object.values(store.machines).sort((a, b) =>
    new Date(b.lastSeenAt || 0).getTime() - new Date(a.lastSeenAt || 0).getTime()
  );
}

export function getMachineRecord(machineId, filePath = PERMISSIONS_PATH) {
  const id = sanitizeMachineId(machineId);
  const store = loadStore(filePath);
  return store.machines[id] || null;
}

export function updateMachinePermissions(machineId, { label, permissions } = {}, filePath = PERMISSIONS_PATH) {
  const id = sanitizeMachineId(machineId);
  const store = loadStore(filePath);
  const record = store.machines[id] || registerOrTouchMachine({ machineId: id, filePath });
  const refreshed = loadStore(filePath);
  const target = refreshed.machines[id] || record;

  if (typeof label === 'string' && label.trim()) {
    target.label = label.trim().slice(0, 80);
    target.customLabel = true;
  }

  if (permissions && typeof permissions === 'object') {
    for (const def of PERMISSION_DEFINITIONS) {
      if (typeof permissions[def.key] === 'boolean') {
        target.permissions[def.key] = permissions[def.key];
      }
    }
  }

  refreshed.machines[id] = target;
  saveStore(refreshed, filePath);

  recordAuditEvent({
    category: 'security',
    action: 'machine_permissions_updated',
    status: 'ok',
    machineId: id,
    details: { label: target.label, permissions: target.permissions },
  });

  return target;
}

export function runWithMachineContext(machineId, fn) {
  return machineContextStorage.run(sanitizeMachineId(machineId), fn);
}

export function getCurrentMachineId() {
  return machineContextStorage.getStore() || null;
}

export function checkMachinePermission(capability, machineId = getCurrentMachineId(), filePath = PERMISSIONS_PATH) {
  // Direct internal/unit-test calls without HTTP/WS machine context pass through to approval layer.
  if (!machineId) return { allowed: true, machineId: null };
  const record = getMachineRecord(machineId, filePath);
  if (!record) return { allowed: false, machineId, reason: 'Machine non enregistrée.' };
  const allowed = Boolean(record.permissions?.[capability]);
  return { allowed, machineId, label: record.label };
}

export function assertMachinePermission(capability, machineId = getCurrentMachineId(), filePath = PERMISSIONS_PATH) {
  const check = checkMachinePermission(capability, machineId, filePath);
  if (!check.allowed) {
    const def = PERMISSION_DEFINITIONS.find((d) => d.key === capability);
    const label = def ? def.label : capability;
    recordAuditEvent({
      category: 'security',
      action: 'permission_denied',
      status: 'denied',
      machineId: check.machineId || 'unknown',
      details: { capability, label },
    });
    throw new Error(`Permission refusée pour cette machine (${check.label || check.machineId}) : « ${label} » est désactivée dans les paramètres de sécurité.`);
  }
}
