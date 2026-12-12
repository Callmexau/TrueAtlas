export const WAKE_PHRASES = Object.freeze([
  'atlas',
  'hey atlas',
  'hello atlas',
  'bonjour atlas',
  'salut atlas',
  'coucou atlas',
  'wake up atlas',
  'reveille toi atlas',
  'atlas reveille toi',
  'lumo',
  'hey lumo',
  'bonjour lumo',
  'salut lumo',
  'wake up daddy shampoo',
]);

export const STANDBY_PHRASES = Object.freeze([
  'bonne nuit',
  'bonne nuit atlas',
  'atlas bonne nuit',
  'bonne nuit lumo',
  'veille',
  'en veille',
  'mise en veille',
  'atlas veille',
  'lumo veille',
  'mets toi en veille',
  'mettez vous en veille',
  'passe en veille',
  'va en veille',
  'dors',
  'dors atlas',
  'atlas dors',
  'dors maintenant',
  'va dormir',
  'endors toi',
  'arrete l ecoute',
  'arrete de m ecouter',
  'ne m ecoute plus',
  'n ecoute plus',
  'cesse de m ecouter',
  'stop listening',
  'stop listening atlas',
  'go to sleep',
  'go to sleep atlas',
  'standby',
  'sleep mode',
  'put atlas to sleep',
]);

const WAKE_PHRASE_SET = new Set(WAKE_PHRASES);
const STANDBY_PHRASE_SET = new Set(STANDBY_PHRASES);

export function normalizeWakePhrase(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(?:dadi|dady|daddie|daddy)\b/g, 'daddy')
    .replace(/\bshamp(?:o|oo|u)?\b/g, 'shampoo')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isWakePhrase(text) {
  const source = String(text || '').trim();
  const norm = normalizeWakePhrase(source);
  if (!norm) return false;
  if (WAKE_PHRASE_SET.has(norm)) return true;

  const directAddress = source.match(/^(.+?)\s*[,!:?]\s+\S+/u);
  if (directAddress && WAKE_PHRASE_SET.has(normalizeWakePhrase(directAddress[1]))) {
    return true;
  }

  // Also recognize direct spoken commands starting with a wake phrase without punctuation
  // (e.g. "Atlas ouvre le calendrier", "Bonjour Atlas quelle heure est-il"),
  // while still ignoring third-person descriptive sentences like "Lumo est un personnage".
  if (/^(?:atlas|lumo)\s+(?:est|etait|c est|reste|semble|a dit)\b/.test(norm)) {
    return false;
  }
  const sortedPrefixes = [...WAKE_PHRASE_SET].sort((a, b) => b.length - a.length);
  for (const prefix of sortedPrefixes) {
    if (norm.startsWith(`${prefix} `) && norm.length > prefix.length + 1) {
      return true;
    }
  }
  return false;
}

export function extractWakeCommand(text) {
  const source = String(text || '').trim();
  if (!source) return '';
  const punctuated = source.match(/^(.+?)\s*[,!:?]\s+(.+)$/u);
  if (punctuated && WAKE_PHRASE_SET.has(normalizeWakePhrase(punctuated[1]))) {
    return punctuated[2].trim();
  }
  const tokens = source.split(/\s+/);
  for (let count = Math.min(4, tokens.length); count >= 1; count -= 1) {
    const candidate = tokens.slice(0, count).join(' ');
    if (WAKE_PHRASE_SET.has(normalizeWakePhrase(candidate))) {
      return tokens.slice(count).join(' ').replace(/^[,!:?\s]+/, '').trim();
    }
  }
  return '';
}

export function isStandbyPhrase(text) {
  const phrase = normalizeWakePhrase(text);
  if (STANDBY_PHRASE_SET.has(phrase)) return true;

  const command = phrase.replace(/^(?:atlas|lumo)\s+/, '');
  if (STANDBY_PHRASE_SET.has(command)) return true;
  return /^(?:(?:s il te plait|s il vous plait)\s+)?(?:mets?|mettez|mettre|passe|passer|basculer|va|allez|dors?|dormir|endors?|endormir|coupe|couper|stop|stoppe|arrete|arret|cesse|suspend|suspends|suspendez)\b.{0,45}\b(?:veille|sommeil|dormir|dors?|ecoute|ecouter|assistant|micro)\b(?:\s+(?:maintenant|merci|s il te plait|s il vous plait))?$/.test(command);
}
