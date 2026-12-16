import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordAuditEvent } from './auditLog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const EMERGENCY_STATE_PATH = path.join(DATA_DIR, 'emergency.json');
let testStateCleanupRegistered = false;

function isRunningUnderTest() {
  return Boolean(process.env.NODE_TEST_CONTEXT)
    || process.argv.includes('--test')
    || process.execArgv.includes('--test')
    || process.execArgv.some((arg) => arg.startsWith('--test-reporter'));
}

function getDefaultEmergencyStatePath() {
  if (process.env.ATLAS_EMERGENCY_STATE_PATH) return process.env.ATLAS_EMERGENCY_STATE_PATH;
  if (isRunningUnderTest()) {
    const tempPath = path.join(os.tmpdir(), `atlas-test-emergency-${process.pid}.json`);
    if (!testStateCleanupRegistered) {
      testStateCleanupRegistered = true;
      process.once('exit', () => {
        try {
          fs.rmSync(tempPath, { force: true });
        } catch {
          // ignore cleanup failures on exit
        }
      });
    }
    return tempPath;
  }
  return EMERGENCY_STATE_PATH;
}

let state = {
  active: false,
  reason: '',
  triggeredAt: null,
  triggeredBy: null,
};

// Independent process/connection registries so emergency stop halts everything without consulting AI.
const activeAbortControllers = new Set();
const activeLiveSockets = new Set();
const activeChildProcesses = new Set();
const abortHooks = new Set();
let broadcastNotifier = null;

function loadEmergencyState(stateFilePath = getDefaultEmergencyStatePath()) {
  try {
    if (fs.existsSync(stateFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
      if (parsed && typeof parsed.active === 'boolean') {
        state = {
          active: parsed.active,
          reason: parsed.reason || '',
          triggeredAt: parsed.triggeredAt || null,
          triggeredBy: parsed.triggeredBy || null,
        };
      }
    }
  } catch {
    state = { active: false, reason: '', triggeredAt: null, triggeredBy: null };
  }
}

function saveEmergencyState(stateFilePath = getDefaultEmergencyStatePath()) {
  const dir = path.dirname(stateFilePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2), 'utf8');
}

loadEmergencyState();

export function setEmergencyNotifier(fn) {
  broadcastNotifier = fn;
}

export function registerAbortHook(fn) {
  abortHooks.add(fn);
  return () => abortHooks.delete(fn);
}

export function registerActiveAbortController(controller) {
  activeAbortControllers.add(controller);
  return () => activeAbortControllers.delete(controller);
}

export function registerActiveLiveSocket(ws) {
  activeLiveSockets.add(ws);
  return () => activeLiveSockets.delete(ws);
}

export function registerActiveChildProcess(child) {
  activeChildProcesses.add(child);
  return () => activeChildProcesses.delete(child);
}

export function isEmergencyStopped() {
  return Boolean(state.active);
}

export function getEmergencyState() {
  return { ...state };
}

export function assertNotEmergencyStopped() {
  if (state.active) {
    throw new Error('Arrêt d’urgence actif : toute exécution IA, vocale et machine est bloquée jusqu’à réarmement humain.');
  }
}

export function triggerEmergencyStop({
  reason = 'Arrêt d’urgence déclenché manuellement.',
  machineId = 'local',
  stateFilePath = getDefaultEmergencyStatePath(),
  auditFilePath,
} = {}) {
  state = {
    active: true,
    reason: String(reason || 'Arrêt d’urgence déclenché manuellement.'),
    triggeredAt: new Date().toISOString(),
    triggeredBy: String(machineId || 'local'),
  };
  saveEmergencyState(stateFilePath);

  for (const controller of [...activeAbortControllers]) {
    try {
      controller.abort(new Error('Emergency stop triggered'));
    } catch {
      // ignore
    }
  }
  activeAbortControllers.clear();

  for (const ws of [...activeLiveSockets]) {
    try {
      ws.send(JSON.stringify({ type: 'error', message: 'Arrêt d’urgence activé.' }));
    } catch {
      // ignore
    }
    try {
      ws.terminate();
    } catch {
      // ignore
    }
  }
  activeLiveSockets.clear();

  for (const child of [...activeChildProcesses]) {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  activeChildProcesses.clear();

  for (const hook of [...abortHooks]) {
    try {
      hook();
    } catch {
      // ignore
    }
  }

  recordAuditEvent({
    category: 'security',
    action: 'emergency_stop',
    status: 'blocked',
    machineId,
    details: { reason: state.reason },
    ...(auditFilePath ? { filePath: auditFilePath } : {}),
  });

  if (broadcastNotifier) {
    broadcastNotifier({ type: 'emergency_stop', ...state });
  }

  return getEmergencyState();
}

export function resumeFromEmergencyStop({
  machineId = 'local',
  stateFilePath = getDefaultEmergencyStatePath(),
  auditFilePath,
} = {}) {
  state = {
    active: false,
    reason: '',
    triggeredAt: null,
    triggeredBy: null,
  };
  saveEmergencyState(stateFilePath);

  recordAuditEvent({
    category: 'security',
    action: 'emergency_resume',
    status: 'ok',
    machineId,
    ...(auditFilePath ? { filePath: auditFilePath } : {}),
  });

  if (broadcastNotifier) {
    broadcastNotifier({ type: 'emergency_resume', ...state });
  }

  return getEmergencyState();
}
