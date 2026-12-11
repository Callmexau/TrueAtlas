import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const VAULT_KEY_PATH = path.join(DATA_DIR, '.vault.key');
const ENCRYPTED_PREFIX = 'enc:v1:';

function getOrCreateVaultKey() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(VAULT_KEY_PATH)) {
    const hex = fs.readFileSync(VAULT_KEY_PATH, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const rawKey = crypto.randomBytes(32);
  fs.writeFileSync(VAULT_KEY_PATH, rawKey.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return rawKey;
}

export function isEncryptedSecret(value) {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
}

export function encryptSecret(plainText) {
  const value = String(plainText || '').trim();
  if (!value) return '';
  if (isEncryptedSecret(value)) return value;

  const key = getOrCreateVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(storedValue) {
  const value = String(storedValue || '').trim();
  if (!value) return '';
  if (!isEncryptedSecret(value)) return value;

  try {
    const payload = value.slice(ENCRYPTED_PREFIX.length);
    const [ivB64, tagB64, cipherB64] = payload.split(':');
    if (!ivB64 || !tagB64 || !cipherB64) return '';
    const key = getOrCreateVaultKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function containsSensitiveSecretOrPii(value) {
  const text = String(value || '');
  if (!text) return null;

  if (/\b(?:sk-[a-zA-Z0-9_-]{16,}|gsk_[a-zA-Z0-9_-]{16,}|mstr[a-z]*_[a-zA-Z0-9_-]{12,}|AIza[a-zA-Z0-9_-]{24,}|AQ\.[a-zA-Z0-9._-]{16,}|re_[a-zA-Z0-9_]{12,}|gh[pousr]_[a-zA-Z0-9]{16,}|github_pat_[a-zA-Z0-9_]{16,})\b/.test(text)) {
    return 'clé API ou jeton d’accès';
  }
  if (/\b(?:mot\s+de\s+passe|password|code\s*(?:pin|secret|bancaire)|cvv|cvc)\s*[:=]\s*\S+/i.test(text)) {
    return 'mot de passe ou code secret';
  }
  if (/\b(?:\d[ -]?){13,19}\b/.test(text)) {
    const digits = text.replace(/[^0-9]/g, '');
    if (digits.length >= 13 && digits.length <= 19) {
      return 'numéro de carte bancaire potentiel';
    }
  }
  if (/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/.test(text.replace(/\s+/g, ''))) {
    return 'identifiant IBAN potentiel';
  }
  return null;
}

export function redactSensitiveData(input) {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input
      .replace(/\b(?:sk-[a-zA-Z0-9_-]{16,}|gsk_[a-zA-Z0-9_-]{16,}|mstr[a-z]*_[a-zA-Z0-9_-]{12,}|AIza[a-zA-Z0-9_-]{24,}|AQ\.[a-zA-Z0-9._-]{16,}|re_[a-zA-Z0-9_]{12,}|gh[pousr]_[a-zA-Z0-9]{16,}|github_pat_[a-zA-Z0-9_]{16,}|xox[baprs]-[a-zA-Z0-9-]{16,})\b/g, '[CLÉ MASQUÉE]')
      .replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, '$1[JETON MASQUÉ]')
      .replace(/((?:api[_-]?key|client[_-]?secret|password|passwd|mot\s+de\s+passe|securityCode|access[_-]?token|auth[_-]?token)\s*["']?\s*[:=]\s*["']?)([^"'\s,}]{4,})(["']?)/gi, '$1[SECRET MASQUÉ]$3')
      .replace(/\b([A-Z0-9._%+-])[A-Z0-9._%+-]*(@[A-Z0-9.-]+\.[A-Z]{2,})\b/gi, '$1***$2')
      .replace(/\b(?:\d[ -]?){13,19}\b/g, '[DONNÉE BANCAIRE MASQUÉE]')
      .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, '[IBAN MASQUÉ]');
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveData(item));
  }
  if (typeof input === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(input)) {
      if (/(?:apiKey|secret|password|token|securityCode|privateKey)/i.test(key)) {
        out[key] = val ? '[SECRET MASQUÉ]' : '';
      } else {
        out[key] = redactSensitiveData(val);
      }
    }
    return out;
  }
  return input;
}
