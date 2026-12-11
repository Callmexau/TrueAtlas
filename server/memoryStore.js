import fs from 'node:fs';
import path from 'node:path';
import { containsSensitiveSecretOrPii } from './securityPrivacy.js';

export const MEMORY_MAX_ITEMS = 300;
export const MEMORY_MAX_VALUE_CHARS = 2000;
export const MEMORY_MAX_STORE_BYTES = 256 * 1024;
const MEMORY_PROMPT_BUDGET = 5800;

export function readMemories(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(parsed) || parsed.some((item) =>
    !item || typeof item.key !== 'string' || typeof item.value !== 'string'
  )) {
    throw new Error('Le fichier de mémoire Atlas a un format invalide; il a été conservé sans modification.');
  }
  return parsed;
}

export function saveMemory(filePath, key, value) {
  if (!key || !value) throw new Error('Clé et valeur requises.');
  if (key.length > 80) throw new Error('La clé mémoire ne peut pas dépasser 80 caractères.');
  if (value.length > MEMORY_MAX_VALUE_CHARS) {
    throw new Error(`Un souvenir ne peut pas dépasser ${MEMORY_MAX_VALUE_CHARS} caractères.`);
  }
  const sensitiveReason = containsSensitiveSecretOrPii(value) || containsSensitiveSecretOrPii(key);
  if (sensitiveReason) {
    throw new Error(`Stockage refusé pour protéger vos données : ${sensitiveReason} détecté.`);
  }

  const memories = readMemories(filePath);
  const index = memories.findIndex((memory) => memory.key === key);
  const entry = { key, value, updatedAt: new Date().toISOString() };
  const next = [...memories];
  if (index >= 0) next[index] = entry;
  else next.push(entry);

  if (next.length > MEMORY_MAX_ITEMS) {
    throw new Error(`La mémoire Atlas est pleine (${MEMORY_MAX_ITEMS} éléments). Supprimez ou mettez à jour un souvenir avant d’en ajouter.`);
  }
  const serialized = JSON.stringify(next, null, 2);
  if (Buffer.byteLength(serialized, 'utf8') > MEMORY_MAX_STORE_BYTES) {
    throw new Error('La mémoire Atlas a atteint sa limite de stockage. Supprimez des souvenirs avant d’en ajouter.');
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, serialized, 'utf8');
  return { saved: true, key, value };
}

export function deleteMemory(filePath, key) {
  const memories = readMemories(filePath);
  const next = memories.filter((memory) => memory.key !== key);
  if (next.length === memories.length) return { deleted: false, key };
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  return { deleted: true, key };
}

export function selectMemoriesForContext(memories) {
  const recent = [...memories].sort((a, b) =>
    new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
  const selected = [];
  let used = 0;
  for (const memory of recent) {
    const value = memory.value.replace(/\s+/g, ' ').trim();
    const prefix = `- [${memory.key}] : `;
    const available = MEMORY_PROMPT_BUDGET - used - prefix.length;
    if (available < 1) break;
    const clippedValue = value.length > available
      ? `${value.slice(0, Math.max(0, available - 1))}…`
      : value;
    const line = `${prefix}${clippedValue}`;
    selected.push({ ...memory, value: clippedValue });
    used += line.length + 1;
    if (clippedValue.length < value.length) break;
  }
  return selected;
}

export function summarizeMemories(memories) {
  if (!memories.length) return 'Aucun souvenir enregistré pour le moment.';
  const selected = selectMemoriesForContext(memories);
  const lines = selected.map((memory) => `- [${memory.key}] : ${memory.value}`);
  if (selected.length < memories.length) {
    lines.push(`… ${memories.length - selected.length} souvenir(s) plus ancien(s) omis pour limiter le contexte.`);
  }
  return lines.join('\n');
}
