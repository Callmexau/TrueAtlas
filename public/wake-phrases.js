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
  if (WAKE_PHRASE_SET.has(normalizeWakePhrase(source))) return true;

  const directAddress = source.match(/^(.+?)\s*[,!:?]\s+\S+/u);
  return Boolean(directAddress && WAKE_PHRASE_SET.has(normalizeWakePhrase(directAddress[1])));
}

export function isStandbyPhrase(text) {
  const phrase = normalizeWakePhrase(text);
  if (STANDBY_PHRASE_SET.has(phrase)) return true;

  const command = phrase.replace(/^(?:atlas|lumo)\s+/, '');
  if (STANDBY_PHRASE_SET.has(command)) return true;
  return /^(?:(?:s il te plait|s il vous plait)\s+)?(?:mets?|mettez|mettre|passe|passer|basculer|va|allez|dors?|dormir|endors?|endormir|coupe|couper|stop|stoppe|arrete|arret|cesse|suspend|suspends|suspendez)\b.{0,45}\b(?:veille|sommeil|dormir|dors?|ecoute|ecouter|assistant|micro)\b(?:\s+(?:maintenant|merci|s il te plait|s il vous plait))?$/.test(command);
}
