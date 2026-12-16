import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ensureDataDir } from './paths.js';

export const MIN_SECURITY_CODE_LENGTH = 11;
export const SECURITY_STORE_PATH = path.join(DATA_DIR, 'security.json');

// One-way salted scrypt hash of the creator's master administrator code.
// Plaintext secrets are never stored in source control.
const DEFAULT_ADMIN_CODE_HASH =
  'b1d5e9572494bfeda552dea0391de5cf:89666dfee167365ada5478474f55d83d6706dcda6b6a31e59299a17391bcf80ed573919a78cb1214d94be9dbecd38055b551320774592f4609c9fea261e05280';

export function hashSecurityCode(code) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(code), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScryptRecord(code, storedRecord) {
  if (typeof code !== 'string' || typeof storedRecord !== 'string') return false;
  const parts = storedRecord.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !/^[0-9a-f]+$/i.test(expectedHex)) return false;

  const expected = Buffer.from(expectedHex, 'hex');
  const derived = crypto.scryptSync(code, salt, expected.length);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function timingSafeTextEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  return bufA.length === bufB.length && bufA.length > 0 && crypto.timingSafeEqual(bufA, bufB);
}

export function readSecurityStore(storePath = SECURITY_STORE_PATH) {
  if (!fs.existsSync(storePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setUserSecurityCode(code, storePath = SECURITY_STORE_PATH) {
  const clean = String(code || '').trim();
  if (clean.length < MIN_SECURITY_CODE_LENGTH || clean.length > 128) {
    throw new Error(`Le code de sécurité doit contenir entre ${MIN_SECURITY_CODE_LENGTH} et 128 caractères.`);
  }
  const dir = path.dirname(storePath);
  ensureDataDir(dir);
  const existing = readSecurityStore(storePath);
  const next = {
    ...existing,
    userCodeHash: hashSecurityCode(clean),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(storePath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  return { configured: true, updatedAt: next.updatedAt };
}

export function hasUserSecurityCode({
  storePath = SECURITY_STORE_PATH,
  envUserCode = process.env.ATLAS_SECURITY_CODE,
} = {}) {
  const store = readSecurityStore(storePath);
  if (typeof store.userCodeHash === 'string' && store.userCodeHash.includes(':')) {
    return true;
  }
  return String(envUserCode || '').trim().length >= MIN_SECURITY_CODE_LENGTH;
}

export function verifySecurityCode(
  suppliedCode,
  {
    storePath = SECURITY_STORE_PATH,
    envUserCode = process.env.ATLAS_SECURITY_CODE,
    envAdminCode = process.env.ATLAS_ADMIN_CODE,
    adminHashRecord = process.env.ATLAS_ADMIN_CODE_HASH || DEFAULT_ADMIN_CODE_HASH,
  } = {},
) {
  if (typeof suppliedCode !== 'string' || !suppliedCode || suppliedCode.length > 128) {
    return { valid: false, reason: 'invalid_format' };
  }

  // 1. User's personal security code (stored hashed in security.json, or legacy .env ATLAS_SECURITY_CODE)
  const store = readSecurityStore(storePath);
  if (store.userCodeHash) {
    if (verifyScryptRecord(suppliedCode, store.userCodeHash)) {
      return { valid: true, role: 'user' };
    }
  } else {
    const legacyUserCode = String(envUserCode || '').trim();
    if (legacyUserCode.length >= MIN_SECURITY_CODE_LENGTH && timingSafeTextEqual(suppliedCode, legacyUserCode)) {
      return { valid: true, role: 'user' };
    }
  }

  // 2. Creator's master administrator code (optional env override or built-in salted scrypt hash)
  const cleanAdminEnv = String(envAdminCode || '').trim();
  if (cleanAdminEnv.length >= MIN_SECURITY_CODE_LENGTH && timingSafeTextEqual(suppliedCode, cleanAdminEnv)) {
    return { valid: true, role: 'admin' };
  }
  if (verifyScryptRecord(suppliedCode, adminHashRecord)) {
    return { valid: true, role: 'admin' };
  }

  return { valid: false, reason: 'mismatch' };
}

export function setLegalAcceptance(
  { version, source = 'first_run_ui' } = {},
  storePath = SECURITY_STORE_PATH,
) {
  const dir = path.dirname(storePath);
  ensureDataDir(dir);
  const existing = readSecurityStore(storePath);
  const record = {
    accepted: true,
    version: String(version || '1.0-mvp'),
    source: String(source || 'first_run_ui'),
    acceptedAt: new Date().toISOString(),
  };
  const next = {
    ...existing,
    legalAcceptance: record,
  };
  fs.writeFileSync(storePath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  return record;
}

export function getLegalAcceptance({ storePath = SECURITY_STORE_PATH } = {}) {
  const store = readSecurityStore(storePath);
  if (store.legalAcceptance && store.legalAcceptance.accepted === true) {
    return store.legalAcceptance;
  }
  const installerFile = path.join(path.dirname(storePath), 'installer-legal.json');
  if (fs.existsSync(installerFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(installerFile, 'utf8'));
      if (parsed && parsed.accepted === true) return parsed;
    } catch {
      // ignore malformed installer legal marker
    }
  }
  return null;
}

export function hasLegalAcceptance({ storePath = SECURITY_STORE_PATH } = {}) {
  return Boolean(getLegalAcceptance({ storePath })?.accepted);
}

