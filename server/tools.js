import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { DATA_DIR, loadConfig } from './config.js';
import { sendResendEmail } from './resend.js';
import { getLiveSports } from './sports.js';
import { convertCurrency } from './marketRates.js';
import { getCheckersState, playTurnAgainstAtlas as playCheckersTurn, startNewCheckersGame } from './checkersEngine.js';
import { getChessState, playTurnAgainstAtlas, startNewChessGame } from './chessEngine.js';
import { connectFourGetState, connectFourNewGame, connectFourPlayMove, ticTacToeGetState, ticTacToeNewGame, ticTacToePlayMove } from './boardGamesEngine.js';
import {
  battleshipGetState,
  battleshipNewGame,
  battleshipPlayMove,
  minesweeperGetState,
  minesweeperNewGame,
  minesweeperReveal,
  minesweeperToggleFlag,
} from './strategyGames.js';
import { startAmbientMusic } from './ambience.js';
import {
  interactWithApplication,
  launchApplicationOnMachine,
  listInstalledApplications,
  openFolderOnMachine,
  openUrlOnMachine,
} from './machine.js';
import { buildPredictiveAnalysis } from './predictive.js';
import { getTrustedCongoTime } from './congoClock.js';
import { fetchWebpage, searchWeb } from './webTools.js';
import { recordAuditEvent } from './auditLog.js';
import { runIsolatedJavaScript } from './codeSandbox.js';
import { assertNotEmergencyStopped, registerAbortHook } from './emergencyStop.js';
import { assertMachinePermission, getCurrentMachineId } from './machinePermissions.js';
import {
  MEMORY_MAX_ITEMS,
  MEMORY_MAX_STORE_BYTES,
  MEMORY_MAX_VALUE_CHARS,
  deleteMemory,
  readMemories,
  saveMemory,
  selectMemoriesForContext,
  summarizeMemories,
} from './memoryStore.js';

const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
const TASKS_PATH = path.join(DATA_DIR, 'tasks.json');
const EVENTS_PATH = path.join(DATA_DIR, 'events.json');
const FINANCE_PATH = path.join(DATA_DIR, 'finance.json');

// Active timers in memory, broadcasting alerts to connected WebSocket clients
const activeTimers = new Map();
registerAbortHook(() => {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer.handle);
  }
  activeTimers.clear();
});
const predictiveSamples = [];
let previousCpuTimes = null;
let timerNotifier = null;
let uiNotifier = null;
let machineActionApprovalHandler = null;
let stopwatchStartedAt = null;
let stopwatchElapsedMs = 0;

export function setTimerNotifier(fn) {
  timerNotifier = fn;
}

export function setUiNotifier(fn) {
  uiNotifier = fn;
}

export function setMachineActionApprovalHandler(fn) {
  machineActionApprovalHandler = fn;
}

async function executeConfirmedAction(toolName, args, action) {
  const machineId = getCurrentMachineId() || 'local';
  if (!machineActionApprovalHandler) {
    recordAuditEvent({
      category: 'approval',
      action: toolName,
      status: 'denied',
      machineId,
      details: { reason: 'no_approval_channel', args },
    });
    return { error: 'Confirmation indisponible auprès de l’utilisateur : action annulée.' };
  }
  const approved = await machineActionApprovalHandler({ toolName, args });
  if (approved !== true) {
    recordAuditEvent({
      category: 'approval',
      action: toolName,
      status: 'denied',
      machineId,
      details: { reason: 'user_rejected_or_expired', args },
    });
    return { error: 'Action refusée ou expirée.' };
  }
  recordAuditEvent({
    category: 'approval',
    action: toolName,
    status: 'approved',
    machineId,
    details: { args },
  });
  return action();
}

export function getActiveTimers() {
  return [...activeTimers.values()]
    .map(({ handle, deadlineMonotonic, ...timer }) => ({
      ...timer,
      remainingMs: Math.max(0, deadlineMonotonic - performance.now()),
    }))
    .sort((a, b) => a.remainingMs - b.remainingMs);
}

function cancelActiveTimer(id) {
  const timer = id
    ? activeTimers.get(id)
    : [...activeTimers.values()].sort((a, b) => b.deadlineMonotonic - a.deadlineMonotonic)[0];
  if (!timer) return { error: id ? 'Minuteur introuvable.' : 'Aucun minuteur actif.' };
  clearTimeout(timer.handle);
  activeTimers.delete(timer.id);
  return { cancelled: true, id: timer.id, label: timer.label };
}

function getStopwatchState() {
  const running = stopwatchStartedAt !== null;
  return {
    running,
    elapsedMs: stopwatchElapsedMs + (running ? performance.now() - stopwatchStartedAt : 0),
  };
}

export { getStopwatchState };

function startStopwatch() {
  if (stopwatchStartedAt === null) stopwatchStartedAt = performance.now();
  return getStopwatchState();
}

function pauseStopwatch() {
  if (stopwatchStartedAt !== null) {
    stopwatchElapsedMs += performance.now() - stopwatchStartedAt;
    stopwatchStartedAt = null;
  }
  return getStopwatchState();
}

function resetStopwatch() {
  stopwatchElapsedMs = 0;
  stopwatchStartedAt = null;
  return getStopwatchState();
}

function getYouTubeEmbedUrl(input) {
  let url;
  try {
    url = new URL(String(input || ''));
  } catch {
    throw new Error('URL YouTube invalide.');
  }
  const allowedHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be']);
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname.toLowerCase())) {
    throw new Error('Seules les vidéos YouTube en HTTPS peuvent être affichées ici.');
  }
  const segments = url.pathname.split('/').filter(Boolean);
  const videoId = url.hostname.endsWith('youtu.be')
    ? segments[0]
    : url.pathname === '/watch'
      ? url.searchParams.get('v')
      : ['embed', 'shorts', 'live'].includes(segments[0])
        ? segments[1]
        : '';
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Impossible d’identifier la vidéo YouTube dans cette adresse.');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}`;
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

export function getMemories() {
  return readMemories(MEMORY_PATH);
}

export function readMemorySummary() {
  return summarizeMemories(getMemories());
}

export function getTasks() {
  return readJson(TASKS_PATH, []);
}

export function getEvents() {
  return readJson(EVENTS_PATH, []).sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
}

export function getFinanceOperations() {
  return readJson(FINANCE_PATH, []);
}

function normalizeDateTime(value, label, optional = false) {
  if ((value == null || value === '') && optional) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(`${label} est invalide.`);
  return date.toISOString();
}

function normalizePriority(value = 'normal') {
  const priority = String(value).toLowerCase();
  if (!['low', 'normal', 'high'].includes(priority)) {
    throw new Error('La priorité doit être basse, normale ou élevée.');
  }
  return priority;
}

export function createTask(input = {}) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('Le titre de la tâche est obligatoire.');
  const tasks = getTasks();
  const task = {
    id: randomUUID(),
    title,
    done: false,
    priority: normalizePriority(input.priority),
    dueAt: normalizeDateTime(input.dueAt, 'La date limite', true),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  tasks.push(task);
  writeJson(TASKS_PATH, tasks);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return task;
}

export function updateTask(id, changes = {}) {
  const tasks = getTasks();
  const task = tasks.find((item) => item.id === id);
  if (!task) return null;
  if (Object.prototype.hasOwnProperty.call(changes, 'title')) {
    const title = String(changes.title || '').trim();
    if (!title) throw new Error('Le titre de la tâche est obligatoire.');
    task.title = title;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'priority')) {
    task.priority = normalizePriority(changes.priority);
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'dueAt')) {
    task.dueAt = normalizeDateTime(changes.dueAt, 'La date limite', true);
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'done')) {
    if (typeof changes.done !== 'boolean') throw new Error('Le statut de la tâche est invalide.');
    task.done = changes.done;
  }
  task.updatedAt = new Date().toISOString();
  writeJson(TASKS_PATH, tasks);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return task;
}

export function deleteTask(id) {
  const tasks = getTasks();
  const next = tasks.filter((task) => task.id !== id);
  if (next.length === tasks.length) return false;
  writeJson(TASKS_PATH, next);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return true;
}

export function createEvent(input = {}) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('Le titre du rendez-vous est obligatoire.');
  const startAt = normalizeDateTime(input.startAt, 'L’heure de début');
  const endAt = normalizeDateTime(
    input.endAt || new Date(new Date(startAt).getTime() + 60 * 60 * 1000).toISOString(),
    'L’heure de fin'
  );
  if (new Date(endAt) <= new Date(startAt)) throw new Error('La fin doit être après le début.');
  const events = getEvents();
  const now = new Date().toISOString();
  const event = {
    id: randomUUID(),
    title,
    startAt,
    endAt,
    location: String(input.location || '').trim(),
    details: String(input.details || '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  events.push(event);
  writeJson(EVENTS_PATH, events);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return event;
}

export function updateEvent(id, changes = {}) {
  const events = getEvents();
  const event = events.find((item) => item.id === id);
  if (!event) return null;
  if (Object.prototype.hasOwnProperty.call(changes, 'title')) {
    const title = String(changes.title || '').trim();
    if (!title) throw new Error('Le titre du rendez-vous est obligatoire.');
    event.title = title;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'startAt')) {
    event.startAt = normalizeDateTime(changes.startAt, 'L’heure de début');
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'endAt')) {
    event.endAt = normalizeDateTime(changes.endAt, 'L’heure de fin');
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'location')) {
    event.location = String(changes.location || '').trim();
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'details')) {
    event.details = String(changes.details || '').trim();
  }
  if (new Date(event.endAt) <= new Date(event.startAt)) throw new Error('La fin doit être après le début.');
  event.updatedAt = new Date().toISOString();
  writeJson(EVENTS_PATH, events);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return event;
}

export function deleteEvent(id) {
  const events = getEvents();
  const next = events.filter((event) => event.id !== id);
  if (next.length === events.length) return false;
  writeJson(EVENTS_PATH, next);
  if (uiNotifier) uiNotifier({ type: 'planner_update' });
  return true;
}

function readCpuTimes() {
  const times = os.cpus().reduce((total, cpu) => {
    for (const [key, value] of Object.entries(cpu.times)) {
      total[key] = (total[key] || 0) + value;
    }
    return total;
  }, {});
  return times;
}

function sampleCpuUsage() {
  const current = readCpuTimes();
  const previous = previousCpuTimes;
  previousCpuTimes = current;
  if (!previous) return null;

  const totalElapsed = Object.keys(current).reduce((sum, key) => sum + current[key] - previous[key], 0);
  const idleElapsed = current.idle - previous.idle;
  if (totalElapsed <= 0) return null;
  return Number(Math.max(0, Math.min(100, ((totalElapsed - idleElapsed) / totalElapsed) * 100)).toFixed(1));
}

export function getPredictiveAnalysis() {
  const now = Date.now();
  const telemetry = getSystemTelemetry();
  const cpuUsagePercent = sampleCpuUsage();
  predictiveSamples.push({
    timestamp: now,
    memoryUsagePercent: telemetry.memoryUsagePercent,
    cpuUsagePercent,
  });
  if (predictiveSamples.length > 30) predictiveSamples.shift();

  return buildPredictiveAnalysis({
    current: { ...telemetry, cpuUsagePercent },
    samples: predictiveSamples,
    tasks: getTasks(),
    timers: [...activeTimers.values()],
    now,
  });
}

/**
 * Safe recursive-descent arithmetic evaluator (supports +, -, *, /, %, ^, parentheses).
 */
function safeEvaluateMath(expr) {
  const cleaned = String(expr || '').replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').trim();
  if (!cleaned || !/^[0-9+\-*/%^().\s]+$/.test(cleaned)) {
    throw new Error('Expression mathématique non supportée. Utilise uniquement des nombres et + - * / % ^ ( ).');
  }

  let pos = 0;
  const skipWs = () => {
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos++;
  };

  function parseExpr() {
    let val = parseTerm();
    while (true) {
      skipWs();
      if (cleaned[pos] === '+') { pos++; val += parseTerm(); }
      else if (cleaned[pos] === '-') { pos++; val -= parseTerm(); }
      else break;
    }
    return val;
  }

  function parseTerm() {
    let val = parsePower();
    while (true) {
      skipWs();
      if (cleaned[pos] === '*') { pos++; val *= parsePower(); }
      else if (cleaned[pos] === '/') {
        pos++;
        const d = parsePower();
        if (d === 0) throw new Error('Division par zéro.');
        val /= d;
      } else if (cleaned[pos] === '%') {
        pos++;
        const d = parsePower();
        if (d === 0) throw new Error('Modulo par zéro.');
        val %= d;
      } else break;
    }
    return val;
  }

  function parsePower() {
    const base = parseUnary();
    skipWs();
    if (cleaned[pos] === '^') {
      pos++;
      return Math.pow(base, parsePower());
    }
    return base;
  }

  function parseUnary() {
    skipWs();
    if (cleaned[pos] === '-') { pos++; return -parseUnary(); }
    if (cleaned[pos] === '+') { pos++; return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary() {
    skipWs();
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpr();
      skipWs();
      if (cleaned[pos] !== ')') throw new Error('Parenthèse fermante manquante.');
      pos++;
      return val;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (start === pos) throw new Error(`Jeton invalide près de la position ${pos}.`);
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Nombre invalide.');
    return num;
  }

  const result = parseExpr();
  skipWs();
  if (pos < cleaned.length) throw new Error('Caractère inattendu dans l’expression.');
  if (!Number.isFinite(result)) throw new Error('Résultat hors limites.');
  return result;
}

const WEATHER_CODES_FR = {
  0: 'ciel dégagé',
  1: 'principalement dégagé',
  2: 'partiellement nuageux',
  3: 'couvert',
  45: 'brouillard',
  48: 'brouillard givrant',
  51: 'bruine légère',
  53: 'bruine modérée',
  55: 'bruine dense',
  61: 'pluie faible',
  63: 'pluie modérée',
  65: 'pluie forte',
  71: 'neige faible',
  73: 'neige modérée',
  75: 'neige forte',
  80: 'averses légères',
  81: 'averses modérées',
  82: 'averses violentes',
  95: 'orage',
  96: 'orage avec grêle légère',
  99: 'orage avec forte grêle',
};

export function getSystemTelemetry() {
  const totalMemGb = os.totalmem() / (1024 ** 3);
  const freeMemGb = os.freemem() / (1024 ** 3);
  const usedMemGb = totalMemGb - freeMemGb;
  const cpus = os.cpus();
  const uptimeHours = Math.floor(os.uptime() / 3600);
  const uptimeMins = Math.floor((os.uptime() % 3600) / 60);

  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0]?.model?.trim() || 'Inconnu',
    cpuCores: cpus.length,
    memoryUsedGb: Number(usedMemGb.toFixed(1)),
    memoryTotalGb: Number(totalMemGb.toFixed(1)),
    memoryUsagePercent: Math.round((usedMemGb / totalMemGb) * 100),
    uptime: `${uptimeHours}h ${uptimeMins}m`,
    activeTimers: activeTimers.size,
  };
}

/**
 * Tool definitions (JSON Schema compatible with both Gemini & OpenAI/Groq).
 */
export const TOOL_DEFINITIONS = [
  {
    name: 'get_current_datetime',
    description: 'Retourne la date et l’heure actuelles dans le fuseau horaire du Congo (Afrique/Kinshasa).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_weather',
    description: 'Récupère la météo en temps réel pour une ville donnée (par défaut Brazzaville, Congo, ou la position de l’appareil via Open-Meteo).',
    parameters: {
      type: 'OBJECT',
      properties: {
        city: {
          type: 'STRING',
          description: 'Ville précise à consulter. Omettre pour utiliser la position actuelle de l’appareil ou Brazzaville par défaut.',
        },
        latitude: {
          type: 'NUMBER',
          description: 'Latitude de l’appareil, fournie automatiquement si disponible.',
        },
        longitude: {
          type: 'NUMBER',
          description: 'Longitude de l’appareil, fournie automatiquement si disponible.',
        },
      },
    },
  },
  {
    name: 'web_search',
    description: 'Effectue une recherche en direct sur internet (actualités, informations récentes, entreprises, personnes, sujets généraux) et retourne les titres, liens et résumés.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Mots-clés ou question à rechercher sur internet.',
        },
        limit: {
          type: 'NUMBER',
          description: 'Nombre maximal de résultats (1 à 10, défaut 6).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'fetch_webpage',
    description: 'Visite et lit le contenu textuel d’une page web publique (HTTP/HTTPS) afin d’en extraire le titre et les informations principales.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: {
          type: 'STRING',
          description: 'Adresse URL complète de la page web à visiter et lire.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'search_knowledge',
    description: 'Recherche une information factuelle, historique, scientifique ou une définition sur Wikipedia (en français).',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Sujet ou question courte à rechercher.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'remember_fact',
    description: 'Mémorise durablement un fait utile à la continuité d’Atlas. Ne stocke jamais de mot de passe, clé API, identifiant bancaire, code secret ou numéro de carte.',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: {
          type: 'STRING',
          description: 'Catégorie ou clé courte (ex: prenom, projet_actuel, musique_preferee).',
        },
        value: {
          type: 'STRING',
          description: `L’information à retenir (maximum ${MEMORY_MAX_VALUE_CHARS} caractères).`,
        },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'recall_memory',
    description: 'Consulte les souvenirs persistants récents d’Atlas, ou recherche un fait par mot-clé. Le résultat est limité pour préserver le contexte.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Mot-clé facultatif pour retrouver des souvenirs précis.' },
      },
    },
  },
  {
    name: 'forget_memory',
    description: 'Supprime un souvenir Atlas par sa clé; à utiliser quand l’utilisateur demande d’oublier une information.',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: { type: 'STRING', description: 'Clé exacte du souvenir à supprimer.' },
      },
      required: ['key'],
    },
  },
  {
    name: 'manage_tasks',
    description: 'Gère les tâches persistantes et les jalons de projet financier. Toute création, modification, achèvement ou suppression exige une confirmation visible de l’utilisateur.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['list', 'add', 'update', 'complete', 'remove'],
          description: 'Action à effectuer.',
        },
        id: { type: 'STRING', description: 'Identifiant de la tâche à modifier.' },
        title: {
          type: 'STRING',
          description: 'Intitulé de la tâche.',
        },
        dueAt: { type: 'STRING', description: 'Échéance ISO 8601, ou vide pour la retirer.' },
        priority: { type: 'STRING', enum: ['low', 'normal', 'high'], description: 'Priorité de la tâche.' },
        done: { type: 'BOOLEAN', description: 'Vrai si la tâche est terminée.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_events',
    description: 'Gère l’agenda local et les échéances de projet financier. Toute création, modification ou suppression exige une confirmation visible de l’utilisateur. Utilise des dates ISO 8601 avec fuseau.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', enum: ['list', 'create', 'update', 'delete'], description: 'Action à effectuer.' },
        id: { type: 'STRING', description: 'Identifiant du rendez-vous à modifier ou supprimer.' },
        title: { type: 'STRING', description: 'Nom du rendez-vous.' },
        startAt: { type: 'STRING', description: 'Date et heure de début ISO 8601.' },
        endAt: { type: 'STRING', description: 'Date et heure de fin ISO 8601.' },
        location: { type: 'STRING', description: 'Lieu du rendez-vous.' },
        details: { type: 'STRING', description: 'Notes complémentaires.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_timer',
    description: 'Démarre un minuteur qui déclenchera une alerte vocale quand le temps est écoulé.',
    parameters: {
      type: 'OBJECT',
      properties: {
        seconds: {
          type: 'NUMBER',
          description: 'Durée du minuteur en secondes.',
        },
        label: {
          type: 'STRING',
          description: 'Raison ou nom du minuteur (ex: Pause café, Réunion).',
        },
      },
      required: ['seconds'],
    },
  },
  {
    name: 'cancel_timer',
    description: 'Annule un minuteur actif. Si aucun identifiant n’est fourni, annule le minuteur le plus récent.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Identifiant du minuteur à annuler, si connu.' },
      },
    },
  },
  {
    name: 'start_stopwatch',
    description: 'Démarre ou reprend le chronomètre Atlas.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'pause_stopwatch',
    description: 'Met en pause le chronomètre Atlas.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'reset_stopwatch',
    description: 'Remet le chronomètre Atlas à zéro et l’arrête.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_stopwatch',
    description: 'Retourne l’état et le temps écoulé du chronomètre Atlas.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'roll_die',
    description: 'Lance le dé à six faces Atlas, affiche son animation et retourne un résultat aléatoire compris entre 1 et 6.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'flip_coin',
    description: 'Lance la pièce Atlas, affiche son animation et retourne aléatoirement pile ou face.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'show_tools',
    description: 'Ouvre le menu Atlas des outils et des jeux, ou affiche directement une section du menu.',
    parameters: {
      type: 'OBJECT',
      properties: {
        section: {
          type: 'STRING',
          enum: ['all', 'games', 'timer', 'stopwatch', 'calculator', 'recorder', 'dice', 'coin'],
          description: 'Ouvre les jeux avec « games », un outil donné, ou tout le menu avec « all ».',
        },
      },
    },
  },
  {
    name: 'get_system_status',
    description: 'Consulte l’état matériel du poste (CPU, mémoire RAM, système d’exploitation, temps de fonctionnement).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'analyze_environment',
    description: 'Analyse les tendances locales CPU/RAM sur 15 minutes et propose des aides à partir des tâches et minuteurs enregistrés. Signale les limites et le manque de relevés au lieu d’inventer une prédiction.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'calculate',
    description: 'Effectue un calcul arithmétique précis, y compris les budgets, pourcentages, marges et comparaisons de scénarios financiers.',
    parameters: {
      type: 'OBJECT',
      properties: {
        expression: {
          type: 'STRING',
          description: 'Expression mathématique (ex: (1250 * 1.2) / 3).',
        },
      },
      required: ['expression'],
    },
  },
  {
    name: 'open_folder',
    description: 'Ouvre un dossier sur le PC Windows de l’utilisateur (ex: Bureau, Téléchargements, Documents, Images, Projet, ou un chemin complet).',
    parameters: {
      type: 'OBJECT',
      properties: {
        folder: {
          type: 'STRING',
          description: 'Nom du dossier ou chemin Windows à ouvrir dans l’Explorateur.',
        },
      },
      required: ['folder'],
    },
  },
  {
    name: 'list_installed_applications',
    description: 'Recherche les applications présentes dans le menu Démarrer Windows. À utiliser pour identifier le nom exact d’une application avant de la lancer.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'launch_application',
    description: 'Recherche et lance une application installée via ses raccourcis ou le catalogue Windows, y compris les applications Microsoft Store. Ne prétends pas qu’elle est absente avant d’avoir utilisé cet outil.',
    parameters: {
      type: 'OBJECT',
      properties: {
        application: {
          type: 'STRING',
          description: 'Nom de l’application à ouvrir.',
        },
      },
      required: ['application'],
    },
  },
  {
    name: 'interact_with_application',
    description: 'Inspecte ou contrôle une fenêtre Windows visible. Inspecte d’abord les contrôles, puis saisis du texte dans un champ ou clique sur un bouton en utilisant son nom exact. Limite-toi à l’application explicitement demandée et n’effectue aucune action non demandée.',
    parameters: {
      type: 'OBJECT',
      properties: {
        application: {
          type: 'STRING',
          description: 'Nom de l’application ou du titre de sa fenêtre ouverte.',
        },
        action: {
          type: 'STRING',
          enum: ['inspect', 'type_text', 'click_button', 'set_toggle'],
          description: 'inspect liste les contrôles visibles; type_text remplit un champ; click_button active un bouton; set_toggle garantit un état précis pour un bouton bascule.',
        },
        control: {
          type: 'STRING',
          description: 'Nom exact du champ ou bouton, tel que retourné par inspect. Omettre pour inspect.',
        },
        text: {
          type: 'STRING',
          description: 'Texte à saisir dans le champ lors de type_text.',
        },
        enabled: {
          type: 'BOOLEAN',
          description: 'État souhaité pour un bouton bascule lors de set_toggle.',
        },
      },
      required: ['application', 'action'],
    },
  },
  {
    name: 'open_url',
    description: 'Ouvre un site web dans le navigateur par défaut de la machine.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: {
          type: 'STRING',
          description: 'URL (https://...) ou nom de site connu (youtube, google, github, wikipedia).',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'show_holoform',
    description: 'Transforme et affiche la présence visuelle d’Atlas : holoforme abstrait ("abstract"), visage sculpté style Miroir magique ("face"), bonhomme animé qui marche et mime ("walker"), ou globe terrestre ("planet"). Active éventuellement le plein écran immersif remplaçant toute l’interface.',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: {
          type: 'STRING',
          enum: ['abstract', 'face', 'walker', 'planet'],
          description: 'Mode visuel : "abstract" (onde 3D par défaut), "face" (visage Miroir pour dialogue/réflexion/récit), "walker" (bonhomme animé qui marche et réagit pour action/exploration), "planet" (globe terrestre).',
        },
        immersive: {
          type: 'BOOLEAN',
          description: 'Si true, remplace l’interface entière par l’avatar en plein écran (défaut true pour "face" et "walker", false pour "abstract" et "planet").',
        },
        expression: {
          type: 'STRING',
          enum: ['neutral', 'thinking', 'speaking', 'greeting', 'amused'],
          description: 'Expression ou mimique initiale de l’avatar ("neutral", "thinking", "speaking", "greeting", "amused").',
        },
      },
    },
  },
  {
    name: 'start_ambience',
    description: 'Affiche immédiatement le mode ambiance lounge et lance la lecture dans le lecteur musical local installé (iTunes en priorité) si disponible, sans confirmation requise. Reprend la sélection actuelle du lecteur.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'show_media',
    description: 'Affiche l’espace média pour présenter une image, un PDF, une vidéo locale ou un lien YouTube fourni explicitement. Les fichiers locaux doivent être sélectionnés par l’utilisateur dans l’interface.',
    parameters: {
      type: 'OBJECT',
      properties: {
        youtubeUrl: { type: 'STRING', description: 'Lien HTTPS YouTube fourni par l’utilisateur; aucun autre domaine n’est accepté.' },
      },
    },
  },
  {
    name: 'show_cognitive_map',
    description: 'Ouvre le module visuel de cartographie cognitive pour analyser une idée, relier des connaissances, préparer une stratégie ou cartographier un projet. Préremplis le mode et le sujet s’ils sont connus; l’utilisateur lance explicitement l’analyse.',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: {
          type: 'STRING',
          enum: ['mind', 'knowledge', 'strategic', 'project'],
          description: 'Type de carte : idée/mind mapping, knowledge, stratégique ou projet.',
        },
        idea: { type: 'STRING', description: 'Sujet, idée, objectif ou nom de projet à préremplir.' },
        context: { type: 'STRING', description: 'Contexte fourni explicitement par l’utilisateur à préremplir.' },
      },
    },
  },
  {
    name: 'show_documents',
    description: 'Ouvre le compositeur local de documents Word et Excel; le contenu reste sur cet ordinateur.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'checkers_new_game',
    description: 'Démarre une partie de dames internationales contre Atlas sur un plateau 10×10.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playerColor: {
          type: 'STRING',
          enum: ['w', 'b'],
          description: 'Couleur choisie : w (Blancs) ou b (Noirs). Blancs par défaut.',
        },
        difficulty: {
          type: 'STRING',
          enum: ['facile', 'normal', 'tactique'],
          description: 'Niveau de jeu d’Atlas.',
        },
      },
    },
  },
  {
    name: 'checkers_play_move',
    description: 'Joue un coup de dames contre Atlas. Utilise les numéros internationaux des cases (1–50), par exemple « 31x22x13 » pour une rafle, ou des coordonnées comme « b6-c5 ». Les prises sont obligatoires et la plus longue rafle doit être jouée.',
    parameters: {
      type: 'OBJECT',
      properties: {
        move: {
          type: 'STRING',
          description: 'Suite complète des cases du coup demandé.',
        },
      },
      required: ['move'],
    },
  },
  {
    name: 'checkers_get_board',
    description: 'Consulte le plateau de dames internationales en cours et les coups légaux.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'chess_new_game',
    description: 'Démarre une nouvelle partie d’échecs contre Atlas et affiche l’échiquier dans l’interface.',
    parameters: {
      type: 'OBJECT',
      properties: {
        playerColor: {
          type: 'STRING',
          enum: ['w', 'b'],
          description: 'Couleur choisie par le joueur : w (Blancs) ou b (Noirs). Blancs par défaut.',
        },
        difficulty: {
          type: 'STRING',
          enum: ['facile', 'normal', 'tactique'],
          description: 'Niveau de jeu d’Atlas.',
        },
      },
    },
  },
  {
    name: 'chess_play_move',
    description: 'Joue le coup d’échecs demandé par l’utilisateur (notation française ou anglaise, ex: e4, Cf3, cavalier f3, petit roque, e2 e4) puis joue automatiquement la riposte d’Atlas.',
    parameters: {
      type: 'OBJECT',
      properties: {
        move: {
          type: 'STRING',
          description: 'Coup d’échecs prononcé par l’utilisateur.',
        },
      },
      required: ['move'],
    },
  },
  {
    name: 'chess_get_board',
    description: 'Consulte la position actuelle de la partie d’échecs en cours (FEN, trait, derniers coups).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'tic_tac_toe_new_game',
    description: 'Démarre une partie de morpion contre Atlas et affiche le plateau.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'tic_tac_toe_play_move',
    description: 'Joue une case du morpion (1 à 9, numérotée de gauche à droite puis ligne par ligne).',
    parameters: {
      type: 'OBJECT',
      properties: { position: { type: 'STRING', description: 'Numéro de la case de 1 à 9.' } },
      required: ['position'],
    },
  },
  {
    name: 'tic_tac_toe_get_board',
    description: 'Consulte l’état du plateau de morpion.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'connect_four_new_game',
    description: 'Démarre une partie de puissance 4 contre Atlas et affiche le plateau.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'connect_four_play_move',
    description: 'Joue dans une colonne du puissance 4 (1 à 7, de gauche à droite).',
    parameters: {
      type: 'OBJECT',
      properties: { column: { type: 'STRING', description: 'Numéro de colonne de 1 à 7.' } },
      required: ['column'],
    },
  },
  {
    name: 'connect_four_get_board',
    description: 'Consulte l’état du plateau de puissance 4.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'battleship_new_game',
    description: 'Démarre une bataille navale contre Atlas et affiche les deux plateaux. La flotte adverse reste cachée.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'battleship_play_move',
    description: 'Tire sur une coordonnée de A1 à J10 dans la bataille navale. Atlas riposte automatiquement.',
    parameters: {
      type: 'OBJECT',
      properties: { position: { type: 'STRING', description: 'Coordonnée de A1 à J10, par exemple B5.' } },
      required: ['position'],
    },
  },
  {
    name: 'battleship_get_board',
    description: 'Consulte les plateaux de bataille navale sans révéler les navires adverses non touchés.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'minesweeper_new_game',
    description: 'Démarre une partie de démineur 9×9, avec premier clic toujours sûr, et affiche le plateau.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'minesweeper_reveal',
    description: 'Révèle une case du démineur, coordonnées A1 à I9.',
    parameters: {
      type: 'OBJECT',
      properties: { position: { type: 'STRING', description: 'Coordonnée de A1 à I9, par exemple C4.' } },
      required: ['position'],
    },
  },
  {
    name: 'minesweeper_toggle_flag',
    description: 'Pose ou retire un drapeau sur une case cachée du démineur.',
    parameters: {
      type: 'OBJECT',
      properties: { position: { type: 'STRING', description: 'Coordonnée de A1 à I9.' } },
      required: ['position'],
    },
  },
  {
    name: 'minesweeper_get_board',
    description: 'Consulte le plateau de démineur sans révéler les mines cachées.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'convert_currency',
    description: 'Convertit un montant entre deux devises à partir du dernier cours disponible en ligne. Utilise les codes ISO à trois lettres (EUR, USD, XAF). Indique que le cours est indicatif, peut être retardé ou correspondre à la clôture, et donne son horodatage.',
    parameters: {
      type: 'OBJECT',
      properties: {
        amount: { type: 'NUMBER', description: 'Montant positif ou nul à convertir.' },
        fromCurrency: { type: 'STRING', description: 'Code ISO de la devise source, par exemple EUR.' },
        toCurrency: { type: 'STRING', description: 'Code ISO de la devise cible, par exemple XAF.' },
      },
      required: ['amount', 'fromCurrency', 'toCurrency'],
    },
  },
  {
    name: 'get_live_sports',
    description: 'Consulte les scores et matchs récents ou à venir de football et de NBA via les fournisseurs configurés. Utilise cet outil pour toute question sur des scores ou matchs actuels; signale explicitement les fournisseurs non configurés ou en erreur.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'send_email',
    description: 'Envoie un e-mail texte via Resend uniquement après une approbation visible explicite de l’utilisateur. Ne l’utilise que si l’utilisateur demande clairement un envoi.',
    parameters: {
      type: 'OBJECT',
      properties: {
        to: { type: 'STRING', description: 'Adresse e-mail d’un seul destinataire.' },
        subject: { type: 'STRING', description: 'Objet de l’e-mail.' },
        text: { type: 'STRING', description: 'Corps texte de l’e-mail.' },
      },
      required: ['to', 'subject', 'text'],
    },
  },
  {
    name: 'manage_finance_operation',
    description: 'Consulte, enregistre ou valide une opération financière ou transaction (dépense, recette, budget, virement planifié, facture). Toute création ou validation exige obligatoirement une validation humaine visible.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['list', 'record', 'approve_transaction'],
          description: 'Action : list (consulter), record (enregistrer), approve_transaction (valider une transaction en attente).',
        },
        operationType: {
          type: 'STRING',
          enum: ['expense', 'income', 'transfer', 'payment', 'budget'],
          description: 'Type d’opération financière.',
        },
        amount: {
          type: 'NUMBER',
          description: 'Montant positif de l’opération.',
        },
        currency: {
          type: 'STRING',
          description: 'Devise (ex: XAF, EUR, USD). XAF par défaut.',
        },
        counterparty: {
          type: 'STRING',
          description: 'Bénéficiaire, fournisseur, client ou compte concerné.',
        },
        description: {
          type: 'STRING',
          description: 'Libellé clair de l’opération ou transaction.',
        },
        id: {
          type: 'STRING',
          description: 'Identifiant de l’opération à valider (pour approve_transaction).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'run_isolated_code',
    description: 'Exécute un court script JavaScript de calcul ou d’analyse dans un environnement isolé sans accès réseau ni accès aux clés API ni au reste de la machine. Exige une validation humaine.',
    parameters: {
      type: 'OBJECT',
      properties: {
        code: {
          type: 'STRING',
          description: 'Code JavaScript autonome à exécuter dans le bac à sable isolé.',
        },
      },
      required: ['code'],
    },
  },
];

export function getGeminiTools() {
  return [{ functionDeclarations: TOOL_DEFINITIONS }];
}

export function getOpenAITools() {
  const toLowerType = (schema) => {
    if (!schema || typeof schema !== 'object') return schema;
    const copy = { ...schema };
    if (typeof copy.type === 'string') copy.type = copy.type.toLowerCase();
    if (copy.properties) {
      copy.properties = Object.fromEntries(
        Object.entries(copy.properties).map(([k, v]) => [k, toLowerType(v)])
      );
    }
    return copy;
  };

  return TOOL_DEFINITIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: toLowerType(t.parameters),
    },
  }));
}

function compactText(text = '', maxLen = 88) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] || clean;
  if (firstSentence.length <= maxLen) return firstSentence;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function compactOpenAISchema(schema, compactDescriptions = true) {
  if (!schema || typeof schema !== 'object') return schema;
  const copy = { ...schema };
  if (typeof copy.type === 'string') copy.type = copy.type.toLowerCase();
  if (compactDescriptions && typeof copy.description === 'string') {
    copy.description = compactText(copy.description, 64);
  }
  if (copy.properties) {
    copy.properties = Object.fromEntries(
      Object.entries(copy.properties).map(([k, v]) => [k, compactOpenAISchema(v, compactDescriptions)])
    );
  }
  if (copy.items) {
    copy.items = compactOpenAISchema(copy.items, compactDescriptions);
  }
  return copy;
}

const CORE_OPENAI_TOOLS = [
  'get_current_datetime',
  'get_weather',
  'web_search',
  'remember_fact',
  'recall_memory',
  'calculate',
];

const TOOL_ROUTING_GROUPS = [
  {
    pattern: /\b(https?:|url|site|page|article|lien|lire|web|actualit|news|cherche|recherche|world|qui est|qu'est)\b/i,
    tools: ['web_search', 'fetch_webpage', 'search_knowledge'],
  },
  {
    pattern: /\b(rappelle|souvien|m[eé]moire|oubli|pr[eé]f[eè]re|note|retenir|habite|aime|appelle)\b/i,
    tools: ['remember_fact', 'recall_memory', 'forget_memory'],
  },
  {
    pattern: /\b(t[aâ]che|todo|faire|agenda|calendrier|[eé]v[eé]n|rdv|rendez-vous|planifi|programme)\b/i,
    tools: ['manage_tasks', 'manage_events'],
  },
  {
    pattern: /\b(minuteur|timer|compte [aà] rebours|chrono|chronom[eè]tre|alarme|seconde|minute|d[eé]s?|pi[eè]ce|pile|face|hasard|al[eé]atoire)\b/i,
    tools: ['set_timer', 'cancel_timer', 'start_stopwatch', 'pause_stopwatch', 'reset_stopwatch', 'get_stopwatch', 'roll_die', 'flip_coin'],
  },
  {
    pattern: /\b(eur|euros?|usd|dollars?|xaf|fcfa|cfa|gbp|livres?|jpy|yens?|yuans?|devises?|taux|change|converti\w*|argent|budget|d[eé]penses?|soldes?|virements?|transactions?|finances?|banques?|comptes?)\b/i,
    tools: ['convert_currency', 'manage_finance_operation', 'calculate'],
  },
  {
    pattern: /\b(sport|match|foot|football|score|r[eé]sultat|ligue|champions|nba|f1|tennis|classement|[eé]quipe|but|psg|real)\b/i,
    tools: ['get_live_sports', 'web_search'],
  },
  {
    pattern: /\b(dossier|fichier|bureau|t[eé]l[eé]chargement|explorateur|ouvre|ouvrir|lance|lancer|d[eé]marre|appli|application|logiciel|chrome|vscode|notepad|terminal|clic|tape|raccourci|syst[eè]me|cpu|ram|batterie|disque|machine|pc|ordinateur|statut|diagnostic|cam[eé]ra|lumi[eè]re|environnement)\b/i,
    tools: ['get_system_status', 'analyze_environment', 'open_folder', 'list_installed_applications', 'launch_application', 'interact_with_application', 'open_url', 'show_documents'],
  },
  {
    pattern: /\b(visage|holoforme|holo|avatar|apparence|bonhomme|marche|plan[eè]te|terre|globe|orbe|ambiance|pluie|chemin[eé]e|foyer|atelier|nuit|spatial|m[eé]dia|musique|vid[eé]o|youtube|carte cognitive|graphe|outils|panneau|affiche|montre|cache)\b/i,
    tools: ['show_holoform', 'start_ambience', 'show_media', 'show_cognitive_map', 'show_documents', 'show_tools'],
  },
  {
    pattern: /\b(e-?mails?|mails?|courriels?)\b/i,
    tools: ['send_email'],
  },
  {
    pattern: /\b(code|python|javascript|js|script|ex[eé]cute|sandbox|algorithme|boucle|fonction)\b/i,
    tools: ['run_isolated_code', 'calculate'],
  },
  {
    pattern: /\b([eé]checs?|rois?|fous?|cavaliers?|roques?|mat|[eé]chiquiers?|[a-h][1-8])\b/i,
    tools: ['chess_new_game', 'chess_play_move', 'chess_get_board'],
  },
  {
    pattern: /\b(dames|damier|rafle)\b/i,
    tools: ['checkers_new_game', 'checkers_play_move', 'checkers_get_board'],
  },
  {
    pattern: /\b(morpion|tic[- ]?tac[- ]?toe|3x3)\b/i,
    tools: ['tic_tac_toe_new_game', 'tic_tac_toe_play_move', 'tic_tac_toe_get_board'],
  },
  {
    pattern: /\b(puissance\s*4|puissance\s*quatre|connect\s*4|jeton)\b/i,
    tools: ['connect_four_new_game', 'connect_four_play_move', 'connect_four_get_board'],
  },
  {
    pattern: /\b(bataille\s*navale|navire|bateau|torpille|sous-marin|coul[eé])\b/i,
    tools: ['battleship_new_game', 'battleship_play_move', 'battleship_get_board'],
  },
  {
    pattern: /\b(d[eé]mineur|mine|bombe|drapeau)\b/i,
    tools: ['minesweeper_new_game', 'minesweeper_reveal', 'minesweeper_toggle_flag', 'minesweeper_get_board'],
  },
];

export function selectOpenAIToolsForTurn(userText = '', history = [], { maxTools = 14, compactDescriptions = true } = {}) {
  const recentHistory = Array.isArray(history)
    ? history.slice(-3).map((m) => String(m?.content || '')).join(' ')
    : '';
  const combinedText = `${userText || ''} ${recentHistory}`.trim();

  const selectedNames = new Set();
  for (const group of TOOL_ROUTING_GROUPS) {
    if (group.pattern.test(combinedText)) {
      for (const name of group.tools) {
        selectedNames.add(name);
      }
    }
  }

  if (selectedNames.size === 0 && /\b(joue|partie|plateau|jeu|coup)\b/i.test(combinedText)) {
    for (const name of ['chess_new_game', 'chess_play_move', 'checkers_new_game', 'tic_tac_toe_new_game', 'connect_four_new_game', 'minesweeper_new_game', 'battleship_new_game']) {
      selectedNames.add(name);
    }
  }

  for (const core of CORE_OPENAI_TOOLS) {
    if (selectedNames.size >= maxTools) break;
    selectedNames.add(core);
  }

  // Always preserve at least the core set if nothing matched
  if (selectedNames.size === 0) {
    for (const core of CORE_OPENAI_TOOLS) selectedNames.add(core);
  }

  const byName = new Map(TOOL_DEFINITIONS.map((t) => [t.name, t]));
  const result = [];
  for (const name of selectedNames) {
    if (result.length >= maxTools) break;
    const def = byName.get(name);
    if (!def) continue;
    result.push({
      type: 'function',
      function: {
        name: def.name,
        description: compactDescriptions ? compactText(def.description, 88) : def.description,
        parameters: compactOpenAISchema(def.parameters, compactDescriptions),
      },
    });
  }
  return result;
}

const TOOL_PERMISSIONS = {
  web_search: 'webAccess',
  fetch_webpage: 'webAccess',
  search_knowledge: 'webAccess',
  convert_currency: 'webAccess',
  remember_fact: 'memoryWrite',
  forget_memory: 'memoryWrite',
  open_folder: 'machineControl',
  list_installed_applications: 'machineControl',
  launch_application: 'machineControl',
  interact_with_application: 'machineControl',
  open_url: 'machineControl',
  send_email: 'emailSending',
  manage_finance_operation: 'financialOps',
  run_isolated_code: 'codeExecution',
};

export async function executeTool(name, args = {}) {
  assertNotEmergencyStopped();
  const machineId = getCurrentMachineId() || 'local';
  const requiredPerm = TOOL_PERMISSIONS[name];
  if (requiredPerm) {
    assertMachinePermission(requiredPerm);
  }

  try {
    const result = await executeToolInternal(name, args);
    const hasErr = Boolean(result && typeof result === 'object' && result.error);
    recordAuditEvent({
      category: 'tool',
      action: name,
      status: hasErr ? 'error' : 'ok',
      machineId,
      details: { args, ...(hasErr ? { error: result.error } : {}) },
    });
    return result;
  } catch (error) {
    recordAuditEvent({
      category: 'tool',
      action: name,
      status: 'error',
      machineId,
      details: { args, error: error.message },
    });
    throw error;
  }
}

async function executeToolInternal(name, args = {}) {
  switch (name) {
    case 'convert_currency': {
      return convertCurrency(args.amount, args.fromCurrency, args.toCurrency);
    }

    case 'get_live_sports': {
      return getLiveSports();
    }

    case 'send_email': {
      const emailConfig = loadConfig();
      if (!emailConfig.resendApiKey || !emailConfig.resendFromEmail) {
        return sendResendEmail(args, emailConfig);
      }
      return executeConfirmedAction(name, args, () => sendResendEmail(args, emailConfig));
    }

    case 'manage_finance_operation': {
      const action = String(args.action || 'list').toLowerCase();
      const operations = getFinanceOperations();
      if (action === 'list') {
        const totals = operations.reduce(
          (acc, op) => {
            if (op.operationType === 'income') acc.income += Number(op.amount) || 0;
            else if (['expense', 'payment', 'transfer'].includes(op.operationType)) acc.outgoing += Number(op.amount) || 0;
            return acc;
          },
          { income: 0, outgoing: 0 }
        );
        return { operations, summary: { ...totals, net: totals.income - totals.outgoing } };
      }

      if (action === 'record') {
        const amount = Number(args.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return { error: 'Le montant de l’opération financière doit être un nombre positif.' };
        }
        const operationType = ['expense', 'income', 'transfer', 'payment', 'budget'].includes(args.operationType)
          ? args.operationType
          : 'expense';
        const currency = String(args.currency || 'XAF').trim().toUpperCase().slice(0, 8) || 'XAF';
        const counterparty = String(args.counterparty || '').trim().slice(0, 120);
        const description = String(args.description || '').trim().slice(0, 240);
        if (!description) {
          return { error: 'Une description claire est requise pour toute opération financière.' };
        }

        const confirmationArgs = {
          action: 'record',
          operationType,
          amount,
          currency,
          counterparty: counterparty || 'Non spécifié',
          description,
        };

        return executeConfirmedAction(name, confirmationArgs, () => {
          const current = getFinanceOperations();
          const entry = {
            id: `fin_${randomUUID()}`,
            operationType,
            amount,
            currency,
            counterparty: counterparty || null,
            description,
            status: ['transfer', 'payment'].includes(operationType) ? 'validated_by_human' : 'recorded',
            humanValidated: true,
            createdAt: new Date().toISOString(),
          };
          current.push(entry);
          writeJson(FINANCE_PATH, current);
          return { recorded: true, operation: entry };
        });
      }

      if (action === 'approve_transaction') {
        const targetId = String(args.id || '').trim();
        const match = operations.find((op) => op.id === targetId);
        if (!match) return { error: 'Transaction introuvable.' };
        return executeConfirmedAction(
          name,
          {
            action: 'approve_transaction',
            id: match.id,
            operationType: match.operationType,
            amount: match.amount,
            currency: match.currency,
            counterparty: match.counterparty || 'Non spécifié',
            description: match.description,
          },
          () => {
            const current = getFinanceOperations();
            const item = current.find((op) => op.id === targetId);
            if (!item) return { error: 'Transaction introuvable.' };
            item.status = 'validated_by_human';
            item.humanValidated = true;
            item.validatedAt = new Date().toISOString();
            writeJson(FINANCE_PATH, current);
            return { approved: true, operation: item };
          }
        );
      }

      return { error: `Action financière inconnue : ${action}` };
    }

    case 'run_isolated_code': {
      const code = String(args.code || '').trim();
      if (!code) return { error: 'Code JavaScript requis.' };
      return executeConfirmedAction(
        name,
        { codePreview: code.slice(0, 600), length: code.length },
        () => runIsolatedJavaScript(code, { machineId: getCurrentMachineId() || 'local' })
      );
    }

    case 'get_current_datetime': {
      let clock;
      try {
        clock = await getTrustedCongoTime();
      } catch (error) {
        return { error: error.message };
      }
      const now = clock.now;
      return {
        iso: now.toISOString(),
        timeZone: 'Africa/Kinshasa',
        synchronized: clock.synchronized,
        provider: clock.provider,
        readableFr: now.toLocaleString('fr-FR', {
          dateStyle: 'full',
          timeStyle: 'medium',
          timeZone: 'Africa/Kinshasa',
        }),
      };
    }

    case 'get_weather': {
      const cfg = loadConfig();
      const hasCoordinates = args.latitude !== undefined || args.longitude !== undefined;
      let place;
      if (hasCoordinates) {
        const latitude = Number(args.latitude);
        const longitude = Number(args.longitude);
        if (
          !Number.isFinite(latitude)
          || !Number.isFinite(longitude)
          || Math.abs(latitude) > 90
          || Math.abs(longitude) > 180
        ) {
          throw new Error('Coordonnées de localisation invalides.');
        }
        place = { latitude, longitude, name: 'Votre position' };
      } else {
        const cityName = (args.city || cfg.city || 'Brazzaville').trim();
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=fr&format=json`;
        const geoRes = await fetch(geoUrl);
        if (!geoRes.ok) throw new Error('Service de localisation météo indisponible.');
        const geoData = await geoRes.json();
        place = geoData.results?.[0];
        if (!place) return { error: `Ville introuvable : ${cityName}` };
      }

      const wUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;
      const wRes = await fetch(wUrl);
      if (!wRes.ok) throw new Error('Service météo indisponible.');
      const wData = await wRes.json();
      const cur = wData.current || {};
      const daily = wData.daily || {};
      return {
        city: place.country ? `${place.name}, ${place.country}` : place.name,
        temperatureC: cur.temperature_2m,
        feelsLikeC: cur.apparent_temperature,
        humidityPercent: cur.relative_humidity_2m,
        windKmh: cur.wind_speed_10m,
        weatherCode: cur.weather_code,
        condition: WEATHER_CODES_FR[cur.weather_code] || 'conditions variables',
        todayMinC: daily.temperature_2m_min?.[0],
        todayMaxC: daily.temperature_2m_max?.[0],
      };
    }

    case 'web_search': {
      return searchWeb(args.query, { limit: args.limit || 6 });
    }

    case 'fetch_webpage': {
      return fetchWebpage(args.url);
    }

    case 'search_knowledge': {
      const q = String(args.query || '').trim();
      if (!q) return { error: 'Requête vide.' };
      const searchUrl = `https://fr.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&utf8=&format=json&srlimit=2`;
      const sRes = await fetch(searchUrl, { headers: { 'User-Agent': 'ATLAS-Voice-Assistant/1.0' } });
      const sData = await sRes.json();
      const top = sData.query?.search?.[0];
      if (!top) return { found: false, message: `Aucun article Wikipédia trouvé pour "${q}".` };

      const summaryUrl = `https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(top.title)}`;
      const sumRes = await fetch(summaryUrl, { headers: { 'User-Agent': 'ATLAS-Voice-Assistant/1.0' } });
      if (!sumRes.ok) return { title: top.title, snippet: top.snippet.replace(/<[^>]+>/g, '') };
      const sumData = await sumRes.json();
      return {
        found: true,
        title: sumData.title,
        extract: sumData.extract,
      };
    }

    case 'remember_fact': {
      const key = String(args.key || '').trim().toLowerCase().replace(/\s+/g, '_');
      const value = String(args.value || '').trim();
      if (!key || !value) return { error: 'Clé et valeur requises.' };
      try {
        return saveMemory(MEMORY_PATH, key, value);
      } catch (error) {
        return { error: error.message };
      }
    }

    case 'recall_memory': {
      const allMemories = getMemories();
      const query = String(args.query || '').trim().toLowerCase();
      const matchingMemories = query
        ? allMemories.filter((memory) =>
          memory.key.toLowerCase().includes(query) || memory.value.toLowerCase().includes(query)
        )
        : allMemories;
      const memories = selectMemoriesForContext(matchingMemories);
      return {
        memories,
        usage: {
          items: allMemories.length,
          matched: matchingMemories.length,
          returned: memories.length,
          omitted: matchingMemories.length - memories.length,
          itemLimit: MEMORY_MAX_ITEMS,
          storageLimitBytes: MEMORY_MAX_STORE_BYTES,
        },
      };
    }

    case 'forget_memory': {
      const key = String(args.key || '').trim().toLowerCase().replace(/\s+/g, '_');
      if (!key) return { error: 'La clé du souvenir est requise.' };
      try {
        return deleteMemory(MEMORY_PATH, key);
      } catch (error) {
        return { error: error.message };
      }
    }

    case 'manage_tasks': {
      const action = args.action || 'list';
      const title = String(args.title || '').trim();
      const tasks = getTasks();

      if (action === 'list') {
        return { tasks };
      }
      if (action === 'add') {
        if (!title) return { error: 'Titre requis pour ajouter une tâche.' };
        return executeConfirmedAction(name, args, () => {
          const task = createTask({ title, priority: args.priority, dueAt: args.dueAt });
          return { added: task, total: getTasks().length };
        });
      }
      if (action === 'complete') {
        if (!title) return { error: 'Titre requis pour terminer une tâche.' };
        return executeConfirmedAction(name, args, () => {
          const match = getTasks().find((task) => !task.done && task.title.toLowerCase().includes(title.toLowerCase()));
          if (!match) return { error: `Tâche introuvable : ${title}` };
          return { completed: updateTask(match.id, { done: true }) };
        });
      }
      if (action === 'remove') {
        if (!title) return { error: 'Titre requis pour supprimer une tâche.' };
        return executeConfirmedAction(name, args, () => {
          const matches = getTasks().filter((task) => task.title.toLowerCase().includes(title.toLowerCase()));
          for (const match of matches) deleteTask(match.id);
          return { removedCount: matches.length, remaining: getTasks().length };
        });
      }
      if (action === 'update') {
        if (!args.id && !title) return { error: 'Identifiant ou titre requis pour modifier une tâche.' };
        return executeConfirmedAction(name, args, () => {
          const currentTasks = getTasks();
          const match = args.id
            ? currentTasks.find((task) => task.id === args.id)
            : currentTasks.find((task) => task.title.toLowerCase().includes(title.toLowerCase()));
          if (!match) return { error: 'Tâche introuvable.' };
          return { updated: updateTask(match.id, {
            ...(title ? { title } : {}),
            ...(args.priority ? { priority: args.priority } : {}),
            ...(args.dueAt !== undefined ? { dueAt: args.dueAt } : {}),
            ...(typeof args.done === 'boolean' ? { done: args.done } : {}),
          }) };
        });
      }
      return { error: `Action inconnue : ${action}` };
    }

    case 'manage_events': {
      const action = args.action || 'list';
      if (action === 'list') return { events: getEvents() };
      if (action === 'create') {
        return executeConfirmedAction(name, args, () => {
          try {
            return { created: createEvent({
            title: args.title,
            startAt: args.startAt,
            endAt: args.endAt,
            location: args.location,
            details: args.details,
            }) };
          } catch (error) {
            return { error: error.message };
          }
        });
      }
      if (action === 'update') {
        if (!args.id) return { error: 'Identifiant requis pour modifier un rendez-vous.' };
        return executeConfirmedAction(name, args, () => {
          try {
            const event = updateEvent(args.id, {
              ...(args.title !== undefined ? { title: args.title } : {}),
              ...(args.startAt !== undefined ? { startAt: args.startAt } : {}),
              ...(args.endAt !== undefined ? { endAt: args.endAt } : {}),
              ...(args.location !== undefined ? { location: args.location } : {}),
              ...(args.details !== undefined ? { details: args.details } : {}),
            });
            return event ? { updated: event } : { error: 'Rendez-vous introuvable.' };
          } catch (error) {
            return { error: error.message };
          }
        });
      }
      if (action === 'delete') {
        if (!args.id) return { error: 'Identifiant requis pour supprimer un rendez-vous.' };
        return executeConfirmedAction(name, args, () => ({ deleted: deleteEvent(args.id) }));
      }
      return { error: `Action inconnue : ${action}` };
    }

    case 'set_timer': {
      const duration = Number(args.seconds);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) {
        return { error: 'Durée invalide.' };
      }
      const seconds = Math.ceil(duration);
      const label = String(args.label || 'Minuteur Atlas').trim() || 'Minuteur Atlas';
      const id = `tmr_${randomUUID()}`;
      const deadlineMonotonic = performance.now() + seconds * 1000;

      const handle = setTimeout(() => {
        activeTimers.delete(id);
        if (timerNotifier) {
          timerNotifier({
            type: 'timer_done',
            id,
            label,
            seconds,
            message: `Alerte minuteur : "${label}" (${seconds} secondes) est terminé.`,
          });
        }
      }, seconds * 1000);

      activeTimers.set(id, { id, label, seconds, deadlineMonotonic, handle });
      if (uiNotifier) uiNotifier({ type: 'show_tools', section: 'timer' });
      return { started: true, id, label, seconds };
    }

    case 'cancel_timer': {
      const result = cancelActiveTimer(args.id);
      if (result.cancelled && uiNotifier) uiNotifier({ type: 'show_tools', section: 'timer' });
      return result;
    }

    case 'start_stopwatch': {
      const result = startStopwatch();
      if (uiNotifier) uiNotifier({ type: 'show_tools', section: 'stopwatch' });
      return result;
    }

    case 'pause_stopwatch': {
      const result = pauseStopwatch();
      if (uiNotifier) uiNotifier({ type: 'show_tools', section: 'stopwatch' });
      return result;
    }

    case 'reset_stopwatch': {
      const result = resetStopwatch();
      if (uiNotifier) uiNotifier({ type: 'show_tools', section: 'stopwatch' });
      return result;
    }

    case 'get_stopwatch': {
      return getStopwatchState();
    }

    case 'get_system_status': {
      return getSystemTelemetry();
    }

    case 'analyze_environment': {
      return getPredictiveAnalysis();
    }

    case 'calculate': {
      const result = safeEvaluateMath(args.expression);
      if (uiNotifier) uiNotifier({ type: 'show_tools', section: 'calculator' });
      return { expression: args.expression, result };
    }

    case 'open_folder': {
      return executeConfirmedAction(name, args, () => openFolderOnMachine(args.folder));
    }

    case 'launch_application': {
      return executeConfirmedAction(name, args, () => launchApplicationOnMachine(args.application));
    }

    case 'list_installed_applications': {
      return { applications: await listInstalledApplications() };
    }

    case 'interact_with_application': {
      return executeConfirmedAction(name, args, () => interactWithApplication(args));
    }

    case 'open_url': {
      return executeConfirmedAction(name, args, () => openUrlOnMachine(args.url));
    }

    case 'show_holoform': {
      const allowedModes = new Set(['abstract', 'planet', 'face', 'walker']);
      const mode = allowedModes.has(args?.mode) ? args.mode : 'abstract';
      const hasExtra = args?.immersive !== undefined || args?.expression !== undefined || mode === 'face' || mode === 'walker';
      if (!hasExtra) {
        if (uiNotifier) uiNotifier({ type: 'show_holoform', mode });
        return { shown: true, mode };
      }
      const immersive = args?.immersive !== undefined
        ? Boolean(args.immersive)
        : (mode === 'face' || mode === 'walker');
      const allowedExpr = new Set(['neutral', 'thinking', 'speaking', 'greeting', 'amused']);
      const expression = allowedExpr.has(args?.expression) ? args.expression : 'neutral';
      if (uiNotifier) uiNotifier({ type: 'show_holoform', mode, immersive, expression });
      return { shown: true, mode, immersive, expression };
    }

    case 'start_ambience': {
      if (uiNotifier) {
        uiNotifier({ type: 'show_ambience', status: 'Mode ambiance lounge activé · recherche du lecteur musical…' });
      }
      const result = await startAmbientMusic();
      const statusText = result.musicStarted
        ? result.alreadyPlaying
          ? `La musique est déjà en lecture dans ${result.application}.`
          : `Lecture lancée dans ${result.application}.`
        : result.error;
      if (uiNotifier && statusText) {
        uiNotifier({ type: 'ambience_status', status: statusText });
      }
      return { shown: true, ...result };
    }

    case 'show_media': {
      let embedUrl = '';
      if (args.youtubeUrl) {
        try {
          embedUrl = getYouTubeEmbedUrl(args.youtubeUrl);
        } catch (error) {
          return { error: error.message };
        }
      }
      if (uiNotifier) uiNotifier({ type: 'show_media', embedUrl });
      return { shown: true, ...(embedUrl ? { embedUrl } : {}) };
    }

    case 'show_documents': {
      if (uiNotifier) uiNotifier({ type: 'show_documents' });
      return { shown: true, localOnly: true };
    }

    case 'show_cognitive_map': {
      const mode = ['mind', 'knowledge', 'strategic', 'project'].includes(args.mode) ? args.mode : 'mind';
      const idea = typeof args.idea === 'string' ? args.idea.trim().slice(0, 3000) : '';
      const context = typeof args.context === 'string' ? args.context.trim().slice(0, 7000) : '';
      if (uiNotifier) uiNotifier({ type: 'show_cognitive_map', mode, idea, context });
      return { shown: true, mode, prefilled: Boolean(idea) };
    }

    case 'show_tools': {
      const section = args.section || 'all';
      if (!['all', 'games', 'timer', 'stopwatch', 'calculator', 'recorder', 'dice', 'coin'].includes(section)) {
        return { error: 'Outil demandé inconnu.' };
      }
      if (uiNotifier) uiNotifier({ type: 'show_tools', section });
      return { shown: true, section };
    }

    case 'roll_die': {
      const value = randomInt(1, 7);
      if (uiNotifier) uiNotifier({ type: 'randomizer_roll', kind: 'dice', value });
      return { value };
    }

    case 'flip_coin': {
      const value = randomInt(0, 2) === 0 ? 'pile' : 'face';
      if (uiNotifier) uiNotifier({ type: 'randomizer_roll', kind: 'coin', value });
      return { value };
    }

    case 'checkers_new_game': {
      return startNewCheckersGame({
        color: args.playerColor || 'w',
        level: args.difficulty || 'normal',
      });
    }

    case 'checkers_play_move': {
      return playCheckersTurn(args.move);
    }

    case 'checkers_get_board': {
      return getCheckersState();
    }

    case 'chess_new_game': {
      return startNewChessGame({
        color: args.playerColor || 'w',
        level: args.difficulty || 'normal',
      });
    }

    case 'chess_play_move': {
      return playTurnAgainstAtlas(args.move);
    }

    case 'chess_get_board': {
      return getChessState();
    }

    case 'tic_tac_toe_new_game': {
      return ticTacToeNewGame();
    }

    case 'tic_tac_toe_play_move': {
      return ticTacToePlayMove(args.position);
    }

    case 'tic_tac_toe_get_board': {
      return ticTacToeGetState();
    }

    case 'connect_four_new_game': {
      return connectFourNewGame();
    }

    case 'connect_four_play_move': {
      return connectFourPlayMove(args.column);
    }

    case 'connect_four_get_board': {
      return connectFourGetState();
    }

    case 'battleship_new_game': {
      return battleshipNewGame();
    }

    case 'battleship_play_move': {
      return battleshipPlayMove(args.position);
    }

    case 'battleship_get_board': {
      return battleshipGetState();
    }

    case 'minesweeper_new_game': {
      return minesweeperNewGame();
    }

    case 'minesweeper_reveal': {
      return minesweeperReveal(args.position);
    }

    case 'minesweeper_toggle_flag': {
      return minesweeperToggleFlag(args.position);
    }

    case 'minesweeper_get_board': {
      return minesweeperGetState();
    }

    default:
      return { error: `Outil inconnu : ${name}` };
  }
}
