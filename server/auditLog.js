import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSensitiveData } from './securityPrivacy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const AUDIT_LOG_PATH = path.join(DATA_DIR, 'audit.jsonl');
const MAX_AUDIT_BYTES = 2 * 1024 * 1024;
let testAuditCleanupRegistered = false;

function isRunningUnderTest() {
  return Boolean(process.env.NODE_TEST_CONTEXT)
    || process.argv.includes('--test')
    || process.execArgv.includes('--test')
    || process.execArgv.some((arg) => arg.startsWith('--test-reporter'));
}

function getDefaultAuditLogPath() {
  if (process.env.ATLAS_AUDIT_LOG_PATH) return process.env.ATLAS_AUDIT_LOG_PATH;
  if (isRunningUnderTest()) {
    const tempPath = path.join(os.tmpdir(), `atlas-test-audit-${process.pid}.jsonl`);
    if (!testAuditCleanupRegistered) {
      testAuditCleanupRegistered = true;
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
  return AUDIT_LOG_PATH;
}

function computeEntryHash(prevHash, payload) {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${JSON.stringify(payload)}`)
    .digest('hex');
}

function getLastHash(filePath = getDefaultAuditLogPath()) {
  if (!fs.existsSync(filePath)) return 'GENESIS';
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return 'GENESIS';
  const lines = raw.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (!lines[i].trim()) continue;
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed?.hash) return parsed.hash;
    } catch {
      return 'CORRUPTED';
    }
  }
  return 'GENESIS';
}

function rotateIfOversized(filePath = AUDIT_LOG_PATH) {
  if (!fs.existsSync(filePath)) return;
  const stat = fs.statSync(filePath);
  if (stat.size >= MAX_AUDIT_BYTES) {
    const archivePath = `${filePath}.${Date.now()}.bak`;
    fs.renameSync(filePath, archivePath);
  }
}

export function recordAuditEvent({
  category = 'system',
  action = 'event',
  status = 'ok',
  machineId = 'local',
  details = {},
  filePath = getDefaultAuditLogPath(),
} = {}) {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (filePath === AUDIT_LOG_PATH) {
      rotateIfOversized(filePath);
    }

    const prevHash = getLastHash(filePath);
    const body = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      category: String(category),
      action: String(action),
      status: String(status),
      machineId: String(machineId || 'local'),
      details: redactSensitiveData(details || {}),
    };
    const hash = computeEntryHash(prevHash, body);
    const entry = { ...body, prevHash, hash };
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  } catch {
    return null;
  }
}

export function readAuditLogs({ limit = 80, category = '', filePath = getDefaultAuditLogPath() } = {}) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];

  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (!category || parsed.category === category) {
        entries.push(parsed);
      }
    } catch {
      // Skip malformed line during listing; verifyAuditIntegrity catches it.
    }
  }
  const capped = Math.max(1, Math.min(500, Number(limit) || 80));
  return entries.slice(-capped).reverse();
}

export function verifyAuditIntegrity(filePath = getDefaultAuditLogPath()) {
  if (!fs.existsSync(filePath)) {
    return { valid: true, count: 0 };
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return { valid: true, count: 0 };

  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < lines.length; i += 1) {
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      return { valid: false, count: lines.length, brokenAtIndex: i, reason: 'JSON invalide' };
    }
    if (entry.prevHash !== expectedPrev) {
      return { valid: false, count: lines.length, brokenAtIndex: i, reason: 'Chaînage prevHash rompu' };
    }
    const { prevHash, hash, ...body } = entry;
    const expectedHash = computeEntryHash(prevHash, body);
    if (hash !== expectedHash) {
      return { valid: false, count: lines.length, brokenAtIndex: i, reason: 'Empreinte SHA-256 altérée' };
    }
    expectedPrev = hash;
  }
  return { valid: true, count: lines.length, headHash: expectedPrev };
}
