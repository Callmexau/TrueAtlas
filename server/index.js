import http from 'node:http';
import path from 'node:path';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

import { ensureConfigSecretsEncrypted, getPublicConfig, getRuntimeCapabilities, loadConfig, saveConfig } from './config.js';
import { readAuditLogs, recordAuditEvent, verifyAuditIntegrity } from './auditLog.js';
import {
  getEmergencyState,
  isEmergencyStopped,
  registerAbortHook,
  resumeFromEmergencyStop,
  setEmergencyNotifier,
  triggerEmergencyStop,
} from './emergencyStop.js';
import {
  PERMISSION_DEFINITIONS,
  getMachineRecord,
  listMachines,
  registerOrTouchMachine,
  runWithMachineContext,
  sanitizeMachineId,
  updateMachinePermissions,
} from './machinePermissions.js';
import { redactSensitiveData } from './securityPrivacy.js';
import {
  getLegalAcceptance,
  hasLegalAcceptance,
  hasUserSecurityCode,
  MIN_SECURITY_CODE_LENGTH,
  setLegalAcceptance,
  setUserSecurityCode,
  verifySecurityCode,
} from './securityAuth.js';
import { getLegalDocuments, LEGAL_VERSION } from './legalDocs.js';
import { getOptionalComponentsStatus, startOptionalComponentInstall } from './optionalComponents.js';
import { getTrustedCongoTime } from './congoClock.js';
import { getLocalCodeStatus, runLocalCodeAgent } from './codeAgent.js';
import { getCheckersState, playTurnAgainstAtlas as playCheckersTurn, setCheckersNotifier, startNewCheckersGame } from './checkersEngine.js';
import { getChessState, playTurnAgainstAtlas, setChessNotifier, startNewChessGame } from './chessEngine.js';
import { connectFourGetState, connectFourNewGame, connectFourPlayMove, setBoardGamesNotifier, ticTacToeGetState, ticTacToeNewGame, ticTacToePlayMove } from './boardGamesEngine.js';
import {
  battleshipGetState,
  battleshipNewGame,
  battleshipPlayMove,
  minesweeperGetState,
  minesweeperNewGame,
  minesweeperReveal,
  minesweeperToggleFlag,
  setStrategyGamesNotifier,
} from './strategyGames.js';
import { attachLiveSession } from './liveProxy.js';
import { processTextTurn, transcribeAudio } from './pipeline.js';
import { convertDocument } from './documentConversions.js';
import {
  analyzeImage,
  createExcelDocument,
  createWordDocument,
  draftDocument,
  generateCognitiveMap,
  safeDownloadName,
} from './localAi.js';
import {
  createEvent,
  createTask,
  deleteEvent,
  deleteTask,
  executeTool,
  getActiveTimers,
  getEvents,
  getFinanceOperations,
  getMemories,
  getPredictiveAnalysis,
  getStopwatchState,
  getSystemTelemetry,
  getTasks,
  setMachineActionApprovalHandler,
  setTimerNotifier,
  setUiNotifier,
  updateEvent,
  updateTask,
} from './tools.js';
import { AVAILABLE_TTS_VOICES, synthesizeSpeech } from './tts.js';
import { getWorldScout } from './worldScout.js';
import { getWorldLive } from './worldLive.js';
import {
  getProjectScripts,
  getProjectSummary,
  prepareProjectScript,
  runApprovedProjectScript,
} from './projectWorkspace.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'atlas_session';
const MACHINE_COOKIE = 'atlas_machine_id';
const SESSION_TOKEN = randomBytes(32).toString('hex');

ensureConfigSecretsEncrypted();
const settingsUnlockTokens = new Map();
const securityAttempts = new Map();
const ALLOWED_HOSTS = new Set([
  `localhost:${PORT}`.toLowerCase(),
  `127.0.0.1:${PORT}`.toLowerCase(),
  `[::1]:${PORT}`.toLowerCase(),
]);
const ALLOWED_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  `http://[::1]:${PORT}`,
]);

const app = express();
app.use((req, res, next) => {
  const host = String(req.headers.host || '').toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return res.status(403).send('Host non autorisé.');
  }
  next();
});
app.get('/healthz', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    name: 'Atlas',
    installed: process.env.ATLAS_INSTALLED_APP === '1',
  });
});
app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const existingMachine = getCookieValue(req.headers.cookie, MACHINE_COOKIE);
  const machineId = existingMachine ? sanitizeMachineId(existingMachine) : `m_${randomBytes(8).toString('hex')}`;
  registerOrTouchMachine({
    machineId,
    ip: req.socket.remoteAddress || '127.0.0.1',
    userAgent: req.get('user-agent') || '',
  });
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=${SESSION_TOKEN}; HttpOnly; SameSite=Strict; Path=/`,
    `${MACHINE_COOKIE}=${machineId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`,
  ]);
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});
app.use(express.static(PUBLIC_DIR));

function getCookieValue(header, name) {
  const prefix = `${name}=`;
  const item = String(header || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return item ? item.slice(prefix.length) : '';
}

function hasValidSession(req) {
  const supplied = Buffer.from(getCookieValue(req.headers.cookie, SESSION_COOKIE));
  const expected = Buffer.from(SESSION_TOKEN);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if ((origin && !ALLOWED_ORIGINS.has(origin)) ||
      (!origin && isMutating) ||
      fetchSite === 'cross-site') {
    return res.status(403).json({ error: 'Origine de requête non autorisée.' });
  }
  next();
});

app.use('/api', (req, res, next) => {
  if (!hasValidSession(req)) {
    return res.status(401).json({ error: 'Session locale requise.' });
  }
  const rawMachineId = req.get('x-atlas-machine-id') || getCookieValue(req.headers.cookie, MACHINE_COOKIE) || 'local-default';
  const machineId = sanitizeMachineId(rawMachineId);
  registerOrTouchMachine({
    machineId,
    ip: req.socket.remoteAddress || '127.0.0.1',
    userAgent: req.get('user-agent') || '',
  });
  req.atlasMachineId = machineId;
  runWithMachineContext(machineId, () => next());
});
app.use(express.json({ limit: '15mb' }));

// Security, Audit, Permissions & Emergency Kill Switch endpoints
app.get('/api/security/status', (req, res) => {
  res.json({
    emergency: getEmergencyState(),
    machine: getMachineRecord(req.atlasMachineId),
    permissionDefinitions: PERMISSION_DEFINITIONS,
    auditIntegrity: verifyAuditIntegrity(),
  });
});

app.post('/api/security/emergency-stop', (req, res) => {
  const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
    ? req.body.reason.trim().slice(0, 200)
    : 'Arrêt d’urgence déclenché manuellement par l’utilisateur.';
  const emergency = triggerEmergencyStop({ reason, machineId: req.atlasMachineId });
  res.json({ ok: true, emergency });
});

app.post('/api/security/emergency-resume', requireSettingsUnlock, (req, res) => {
  const emergency = resumeFromEmergencyStop({ machineId: req.atlasMachineId });
  res.json({ ok: true, emergency });
});

app.post('/api/app/window-closing', (_req, res) => {
  if (process.env.ATLAS_EXIT_ON_WINDOW_CLOSE === '1') {
    scheduleWindowShutdown(eventClients.size === 0 ? 1500 : 2200);
  }
  res.json({ ok: true, exitOnClose: process.env.ATLAS_EXIT_ON_WINDOW_CLOSE === '1' });
});

app.get('/api/security/machines', requireSettingsUnlock, (_req, res) => {
  res.json({
    machines: listMachines(),
    permissionDefinitions: PERMISSION_DEFINITIONS,
  });
});

app.post('/api/security/machines/:id', requireSettingsUnlock, (req, res) => {
  const updated = updateMachinePermissions(req.params.id, {
    label: req.body?.label,
    permissions: req.body?.permissions,
  });
  res.json({ ok: true, machine: updated });
});

app.get('/api/audit', (req, res) => {
  const limit = Number(req.query.limit || 80);
  const category = String(req.query.category || '').trim();
  res.json({
    logs: readAuditLogs({ limit, category }),
    integrity: verifyAuditIntegrity(),
  });
});

app.get('/api/finance', async (_req, res) => {
  try {
    res.json(await executeTool('manage_finance_operation', { action: 'list' }));
  } catch (error) {
    res.status(403).json({ error: error.message });
  }
});

app.post('/api/finance/operate', async (req, res) => {
  try {
    const result = await executeTool('manage_finance_operation', req.body || {});
    res.status(result.error ? 403 : 200).json(result);
  } catch (error) {
    res.status(403).json({ error: error.message });
  }
});

app.post('/api/code/sandbox/run', async (req, res) => {
  try {
    const result = await executeTool('run_isolated_code', { code: req.body?.code });
    res.status(result.error ? 403 : 200).json(result);
  } catch (error) {
    res.status(403).json({ error: error.message });
  }
});

function issueSettingsUnlockToken(role = 'user') {
  const now = Date.now();
  for (const [token, session] of settingsUnlockTokens) {
    if (!session || session.expiresAt <= now) settingsUnlockTokens.delete(token);
  }
  while (settingsUnlockTokens.size >= 32) {
    settingsUnlockTokens.delete(settingsUnlockTokens.keys().next().value);
  }
  const token = randomBytes(32).toString('hex');
  settingsUnlockTokens.set(token, { expiresAt: now + 8 * 60 * 60 * 1000, role });
  return token;
}

function requireSettingsUnlock(req, res, next) {
  const token = req.get('x-atlas-security-session') || '';
  const session = settingsUnlockTokens.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    settingsUnlockTokens.delete(token);
    return res.status(403).json({ error: 'Saisissez le code de sécurité pour accéder aux paramètres.' });
  }
  req.atlasSecurityRole = session.role || 'user';
  next();
}

app.get('/api/legal', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    version: LEGAL_VERSION,
    acceptance: getLegalAcceptance(),
    documents: getLegalDocuments(),
  });
});

app.get('/api/setup/status', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const configured = hasUserSecurityCode();
  const legalAcceptance = getLegalAcceptance();
  const components = await getOptionalComponentsStatus();
  res.json({
    needsSetup: !configured,
    securityConfigured: configured,
    legalAccepted: hasLegalAcceptance(),
    legalVersion: LEGAL_VERSION,
    legalAcceptance,
    minSecurityCodeLength: MIN_SECURITY_CODE_LENGTH,
    components,
  });
});

app.post('/api/setup/init', (req, res) => {
  if (hasUserSecurityCode()) {
    return res.status(409).json({ error: 'La configuration initiale a déjà été effectuée.' });
  }
  const {
    securityCode,
    userName = '',
    city = 'Brazzaville',
    geminiApiKey = '',
    groqApiKey = '',
    acceptLegal = false,
  } = req.body || {};
  if (acceptLegal !== true) {
    return res.status(400).json({
      error: 'Vous devez accepter les Mentions légales, les CGU et la Politique de confidentialité pour utiliser Atlas.',
    });
  }
  if (typeof securityCode !== 'string' || securityCode.trim().length < MIN_SECURITY_CODE_LENGTH || securityCode.trim().length > 128) {
    return res.status(400).json({ error: `Le code de sécurité doit contenir au moins ${MIN_SECURITY_CODE_LENGTH} caractères.` });
  }
  setUserSecurityCode(securityCode.trim());
  const legalRecord = setLegalAcceptance({ version: LEGAL_VERSION, source: 'first_run_ui' });
  const patch = {
    userName: String(userName || '').trim().slice(0, 60),
    city: String(city || 'Brazzaville').trim().slice(0, 60) || 'Brazzaville',
  };
  if (typeof geminiApiKey === 'string' && geminiApiKey.trim()) patch.geminiApiKey = geminiApiKey.trim();
  if (typeof groqApiKey === 'string' && groqApiKey.trim()) patch.groqApiKey = groqApiKey.trim();
  saveConfig(patch);

  const token = issueSettingsUnlockToken('user');
  recordAuditEvent({
    category: 'legal',
    action: 'legal_terms_accepted',
    status: 'ok',
    machineId: req.atlasMachineId,
    details: { version: legalRecord.version, source: legalRecord.source },
  });
  recordAuditEvent({
    category: 'setup',
    action: 'first_run_setup_completed',
    status: 'ok',
    machineId: req.atlasMachineId,
    details: { hasGemini: Boolean(patch.geminiApiKey), hasGroq: Boolean(patch.groqApiKey), legalVersion: legalRecord.version },
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, token, config: getPublicConfig(), legalAcceptance: legalRecord });
});

app.post('/api/security/change-code', requireSettingsUnlock, (req, res) => {
  const newCode = req.body?.newSecurityCode;
  if (typeof newCode !== 'string' || newCode.trim().length < MIN_SECURITY_CODE_LENGTH || newCode.trim().length > 128) {
    return res.status(400).json({ error: `Le nouveau code de sécurité doit contenir entre ${MIN_SECURITY_CODE_LENGTH} et 128 caractères.` });
  }
  setUserSecurityCode(newCode.trim());
  recordAuditEvent({
    category: 'security',
    action: 'user_security_code_updated',
    status: 'ok',
    machineId: req.atlasMachineId,
    details: { byRole: req.atlasSecurityRole },
  });
  res.json({ ok: true });
});

app.get('/api/setup/components', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ components: await getOptionalComponentsStatus() });
});

app.post('/api/setup/components/install', requireSettingsUnlock, (req, res) => {
  try {
    const componentId = String(req.body?.id || '').trim();
    const result = startOptionalComponentInstall(componentId, { machineId: req.atlasMachineId });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/security/unlock', (req, res) => {
  if (typeof req.body?.securityCode !== 'string' || req.body.securityCode.length > 128) {
    return res.status(400).json({ error: 'Le code de sécurité est invalide.' });
  }

  const address = req.socket.remoteAddress || 'local';
  const now = Date.now();
  const attempt = securityAttempts.get(address);
  if (attempt && now - attempt.startedAt < 5 * 60 * 1000 && attempt.count >= 5) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
  }
  if (!attempt || now - attempt.startedAt >= 5 * 60 * 1000) {
    securityAttempts.set(address, { startedAt: now, count: 1 });
  } else {
    attempt.count += 1;
  }

  const check = verifySecurityCode(String(req.body.securityCode));
  if (!check.valid) {
    return res.status(401).json({ error: 'Code de sécurité incorrect.' });
  }

  securityAttempts.delete(address);
  const token = issueSettingsUnlockToken(check.role);
  recordAuditEvent({
    category: 'security',
    action: 'settings_unlocked',
    status: 'ok',
    machineId: req.atlasMachineId,
    details: { role: check.role },
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ token, role: check.role });
});

// Runtime capability flags (no secrets or PII) so the UI uses configured APIs immediately at boot
app.get('/api/runtime', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    config: getRuntimeCapabilities(),
    ttsVoices: AVAILABLE_TTS_VOICES,
  });
});

// Health & config endpoints
app.get('/api/config', requireSettingsUnlock, (_req, res) => {
  res.json({
    config: getPublicConfig(),
    ttsVoices: AVAILABLE_TTS_VOICES,
  });
});

app.get('/api/time', async (_req, res) => {
  try {
    const clock = await getTrustedCongoTime();
    res.json({
      iso: clock.now.toISOString(),
      timeZone: 'Africa/Kinshasa',
      synchronized: clock.synchronized,
      syncAgeMs: clock.syncAgeMs,
      provider: clock.provider,
    });
  } catch (error) {
    res.status(503).json({ error: error.message });
  }
});

app.get('/api/code/status', async (_req, res) => {
  res.json(await getLocalCodeStatus());
});

app.get('/api/code/scripts', (_req, res) => {
  try {
    res.json({ workspace: getProjectSummary(), scripts: getProjectScripts() });
  } catch (error) {
    res.status(500).json({ error: `Impossible de lire les scripts du projet : ${error.message}` });
  }
});

app.post('/api/code/chat', async (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif : exécution bloquée.' });
  }
  try {
    const { prompt, history = [] } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Décris la tâche de code à effectuer.' });
    }
    recordAuditEvent({ category: 'code_sandbox', action: 'local_code_agent', status: 'ok', machineId: req.atlasMachineId });
    res.json(await runLocalCodeAgent({ prompt, history }));
  } catch (error) {
    const status = /pas installé|indisponible/i.test(error.message) ? 503 : 400;
    res.status(status).json({ error: redactSensitiveData(error.message || 'Erreur de l’assistant de code local.') });
  }
});

app.post('/api/code/scripts/prepare', (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif.' });
  }
  try {
    const prepared = prepareProjectScript(req.body?.name);
    recordAuditEvent({ category: 'code_sandbox', action: 'prepare_script', status: 'ok', machineId: req.atlasMachineId, details: { script: req.body?.name } });
    res.json(prepared);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/code/scripts/run', async (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif.' });
  }
  try {
    res.json(await runApprovedProjectScript(req.body?.approvalId));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/config', requireSettingsUnlock, (req, res) => {
  saveConfig(req.body || {});
  recordAuditEvent({ category: 'security', action: 'config_updated', status: 'ok', machineId: req.atlasMachineId });
  res.json({ ok: true, config: getPublicConfig() });
});

app.get('/api/weather', async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90
    || Math.abs(longitude) > 180
  ) {
    return res.status(400).json({ error: 'Coordonnées de localisation invalides.' });
  }
  try {
    res.json(await executeTool('get_weather', { latitude, longitude }));
  } catch (error) {
    res.status(502).json({ error: error.message || 'Service météo indisponible.' });
  }
});

app.get('/api/telemetry', (_req, res) => {
  res.json({
    system: getSystemTelemetry(),
    memories: getMemories(),
    tasks: getTasks(),
  });
});

app.get('/api/planner', (_req, res) => {
  res.json({ tasks: getTasks(), events: getEvents() });
});

app.post('/api/media/analyze', async (req, res) => {
  try {
    res.json(await analyzeImage(req.body || {}));
  } catch (error) {
    const unavailable = /Ollama local|n’est pas installé/i.test(error.message)
      || error.cause?.code === 'ECONNREFUSED'
      || error.name === 'TimeoutError';
    res.status(unavailable ? 503 : 400).json({ error: error.message || 'Analyse locale impossible.' });
  }
});

app.post('/api/cognitive-map', async (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif : analyse suspendue.' });
  }
  try {
    const input = req.body || {};
    let context = String(input.context || '').trim();
    if (input.includeAtlasContext === true) {
      if (input.mode !== 'knowledge') {
        return res.status(400).json({ error: 'Les données locales d’Atlas ne peuvent être ajoutées qu’à une carte de connaissances.' });
      }
      if (context.length > 3000) {
        return res.status(400).json({ error: 'Réduis le contexte saisi à 3 000 caractères pour inclure aussi les données locales.' });
      }
      const localKnowledge = {
        memories: getMemories().slice(-8).map((item) => ({
          fact: String(item.key).slice(0, 80),
          detail: String(item.value).slice(0, 180),
        })),
        tasks: getTasks().slice(0, 8).map((item) => ({
          task: String(item.title || '').slice(0, 120),
          status: String(item.status || 'unknown').slice(0, 40),
        })),
        events: getEvents().slice(-8).map((item) => ({
          event: String(item.title || '').slice(0, 120),
          date: String(item.startAt || '').slice(0, 40),
          location: String(item.location || '').slice(0, 100),
        })),
      };
      context = [
        context,
        `Données locales Atlas explicitement sélectionnées par l’utilisateur : ${JSON.stringify(localKnowledge)}`,
      ].filter(Boolean).join('\n\n');
    }

    const result = await generateCognitiveMap({ ...input, context });
    recordAuditEvent({
      category: 'ai_analysis',
      action: 'cognitive_map',
      status: 'ok',
      machineId: req.atlasMachineId,
      details: { mode: result.mode, provider: result.provider },
    });
    res.json(result);
  } catch (error) {
    const unavailable = /Ollama local|n’est pas installé|indisponible/i.test(error.message)
      || error.cause?.code === 'ECONNREFUSED'
      || error.name === 'TimeoutError';
    res.status(unavailable ? 503 : 400).json({
      error: redactSensitiveData(error.message || 'Cartographie cognitive impossible.'),
    });
  }
});

app.post('/api/documents/draft', async (req, res) => {
  try {
    res.json(await draftDocument(req.body || {}));
  } catch (error) {
    const unavailable = /Ollama local|n’est pas installé/i.test(error.message)
      || error.cause?.code === 'ECONNREFUSED'
      || error.name === 'TimeoutError';
    res.status(unavailable ? 503 : 400).json({ error: error.message || 'Brouillon local impossible.' });
  }
});

app.post('/api/documents/word', async (req, res) => {
  try {
    const buffer = await createWordDocument(req.body || {});
    const filename = safeDownloadName(req.body?.title, 'docx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Export Word impossible.' });
  }
});

app.post('/api/documents/excel', async (req, res) => {
  try {
    const buffer = await createExcelDocument(req.body || {});
    const filename = safeDownloadName(req.body?.title, 'xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Export Excel impossible.' });
  }
});

app.post('/api/documents/convert/:conversion', (req, res, next) => {
  express.raw({ type: 'application/octet-stream', limit: '10mb' })(req, res, (error) => {
    if (!error) return next();
    const status = error.status === 413 ? 413 : 400;
    res.status(status).json({
      error: status === 413 ? 'Le fichier dépasse la limite de 10 Mo.' : 'Le fichier envoyé est invalide.',
    });
  });
}, async (req, res) => {
  try {
    const result = await convertDocument({ conversion: req.params.conversion, file: req.body });
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('X-Atlas-File-Extension', result.extension);
    res.setHeader('Cache-Control', 'no-store');
    res.send(result.buffer);
  } catch (error) {
    res.status(400).json({ error: error.message || 'Conversion du document impossible.' });
  }
});

app.get('/api/timers', (_req, res) => {
  res.json({ timers: getActiveTimers() });
});

app.post('/api/timers', async (req, res) => {
  const result = await executeTool('set_timer', req.body || {});
  res.status(result.error ? 400 : 201).json(result);
});

app.delete('/api/timers/:id', async (req, res) => {
  const result = await executeTool('cancel_timer', { id: req.params.id });
  res.status(result.error ? 404 : 200).json(result);
});

app.get('/api/stopwatch', (_req, res) => {
  res.json(getStopwatchState());
});

app.post('/api/stopwatch/:action', async (req, res) => {
  const actionTools = {
    start: 'start_stopwatch',
    pause: 'pause_stopwatch',
    reset: 'reset_stopwatch',
  };
  const toolName = actionTools[req.params.action];
  if (!toolName) return res.status(404).json({ error: 'Action de chronomètre inconnue.' });
  res.json(await executeTool(toolName));
});

app.post('/api/calculator', async (req, res) => {
  const expression = req.body?.expression;
  if (typeof expression !== 'string' || !expression.trim()) {
    return res.status(400).json({ error: 'Saisis une expression mathématique.' });
  }
  try {
    res.json(await executeTool('calculate', { expression }));
  } catch (error) {
    res.status(400).json({ error: error.message || 'Calcul impossible.' });
  }
});

app.post('/api/planner/tasks', (req, res) => {
  try {
    res.status(201).json(createTask(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/planner/tasks/:id', (req, res) => {
  try {
    const task = updateTask(req.params.id, req.body || {});
    if (!task) return res.status(404).json({ error: 'Tâche introuvable.' });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/planner/tasks/:id', (req, res) => {
  res.json({ deleted: deleteTask(req.params.id) });
});

app.post('/api/planner/events', (req, res) => {
  try {
    res.status(201).json(createEvent(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/planner/events/:id', (req, res) => {
  try {
    const event = updateEvent(req.params.id, req.body || {});
    if (!event) return res.status(404).json({ error: 'Rendez-vous introuvable.' });
    res.json(event);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/planner/events/:id', (req, res) => {
  res.json({ deleted: deleteEvent(req.params.id) });
});

app.get('/api/insights', (_req, res) => {
  res.json({ analysis: getPredictiveAnalysis() });
});

app.get('/api/world-scout', async (req, res) => {
  try {
    res.json(await getWorldScout(req.query.category, req.query.query, req.query.refresh === '1'));
  } catch (err) {
    res.status(502).json({ error: err.message || 'World Scout indisponible.' });
  }
});

app.get('/api/world-live', async (req, res) => {
  try {
    res.json(await getWorldLive(req.query.topic, req.query.region, req.query.refresh === '1'));
  } catch (err) {
    res.status(502).json({ error: err.message || 'World Live indisponible.' });
  }
});

// International checkers endpoints
app.get('/api/checkers', (_req, res) => {
  res.json({ state: getCheckersState() });
});

app.post('/api/checkers/new', (req, res) => {
  const { playerColor = 'w', difficulty = 'normal' } = req.body || {};
  res.json(startNewCheckersGame({ color: playerColor, level: difficulty }));
});

app.post('/api/checkers/move', (req, res) => {
  try {
    const { path: movePath, move, from, to } = req.body || {};
    const result = playCheckersTurn(movePath || move || { from, to });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Coup de dames invalide.' });
  }
});

app.get('/api/tic-tac-toe', (_req, res) => {
  res.json({ state: ticTacToeGetState() });
});

app.post('/api/tic-tac-toe/new', (_req, res) => {
  res.json(ticTacToeNewGame());
});

app.post('/api/tic-tac-toe/move', (req, res) => {
  try {
    res.json(ticTacToePlayMove(req.body?.position));
  } catch (err) {
    res.status(400).json({ error: err.message || 'Coup de morpion invalide.' });
  }
});

app.get('/api/connect-four', (_req, res) => {
  res.json({ state: connectFourGetState() });
});

app.post('/api/connect-four/new', (_req, res) => {
  res.json(connectFourNewGame());
});

app.post('/api/connect-four/move', (req, res) => {
  try {
    res.json(connectFourPlayMove(req.body?.column));
  } catch (err) {
    res.status(400).json({ error: err.message || 'Coup de puissance 4 invalide.' });
  }
});

app.get('/api/battleship', (_req, res) => {
  res.json({ state: battleshipGetState() });
});

app.post('/api/battleship/new', (_req, res) => {
  try {
    res.json(battleshipNewGame());
  } catch (err) {
    res.status(500).json({ error: err.message || 'Impossible de lancer la bataille navale.' });
  }
});

app.post('/api/battleship/move', (req, res) => {
  try {
    res.json(battleshipPlayMove(req.body?.position));
  } catch (err) {
    res.status(400).json({ error: err.message || 'Coup de bataille navale invalide.' });
  }
});

app.get('/api/minesweeper', (_req, res) => {
  res.json({ state: minesweeperGetState() });
});

app.post('/api/minesweeper/new', (_req, res) => {
  res.json(minesweeperNewGame());
});

app.post('/api/minesweeper/reveal', (req, res) => {
  try {
    res.json(minesweeperReveal(req.body?.position));
  } catch (err) {
    res.status(400).json({ error: err.message || 'Action de démineur invalide.' });
  }
});

app.post('/api/minesweeper/flag', (req, res) => {
  try {
    res.json(minesweeperToggleFlag(req.body?.position));
  } catch (err) {
    res.status(400).json({ error: err.message || 'Action de démineur invalide.' });
  }
});

// Chess endpoints
app.get('/api/chess', (_req, res) => {
  res.json({ state: getChessState() });
});

app.post('/api/chess/new', (req, res) => {
  const { playerColor = 'w', difficulty = 'normal' } = req.body || {};
  res.json(startNewChessGame({ color: playerColor, level: difficulty }));
});

app.post('/api/chess/move', (req, res) => {
  try {
    const { from, to, promotion, san } = req.body || {};
    const moveArg = san ? san : { from, to, promotion: promotion || 'q' };
    const result = playTurnAgainstAtlas(moveArg);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Coup invalide.' });
  }
});

// Text / Pipeline chat turn
app.post('/api/pipeline/chat', async (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif : Atlas est verrouillé jusqu’à réarmement manuel.' });
  }
  try {
    const { text, history = [], withTts = true, location = null } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'Texte requis.' });
    }
    const result = await processTextTurn(String(text).trim(), history, { withTts, location });
    res.json(result);
  } catch (err) {
    const status = /Permission refusée|Arrêt d’urgence/i.test(err.message) ? 403 : 500;
    res.status(status).json({ error: redactSensitiveData(err.message || 'Erreur interne Atlas.') });
  }
});

// Voice turn for Hybrid Pipeline (WAV/WebM base64 -> STT -> LLM + tools -> Edge TTS)
app.post('/api/pipeline/voice', async (req, res) => {
  if (isEmergencyStopped()) {
    return res.status(503).json({ error: 'Arrêt d’urgence actif : Atlas est verrouillé jusqu’à réarmement manuel.' });
  }
  try {
    const { audioBase64, mimeType = 'audio/wav', history = [], withTts = true, location = null } = req.body || {};
    if (!audioBase64) {
      return res.status(400).json({ error: 'Audio requis.' });
    }
    const transcript = await transcribeAudio(audioBase64, mimeType);
    const cleanTranscript = (transcript || '').replace(/[^\p{L}\p{N}]/gu, '');
    if (!cleanTranscript || cleanTranscript.length < 1) {
      const reply = "Je vous ai entendu, mais je n'ai pas compris. Pouvez-vous répéter ?";
      let ttsAudioBase64 = null;
      let ttsMimeType = null;
      if (withTts) {
        try {
          const ttsResult = await synthesizeSpeech(reply, loadConfig());
          if (ttsResult?.audio?.length > 0) {
            ttsAudioBase64 = ttsResult.audio.toString('base64');
            ttsMimeType = ttsResult.mimeType || 'audio/mpeg';
          }
        } catch {
          ttsAudioBase64 = null;
          ttsMimeType = null;
        }
      }
      return res.json({
        understood: false,
        transcript: '',
        reply,
        toolsUsed: [],
        ttsAudioBase64,
        ttsMimeType,
      });
    }
    const result = await processTextTurn(transcript, history, { withTts, location });
    res.json({ understood: true, transcript, ...result });
  } catch (err) {
    const status = /Permission refusée|Arrêt d’urgence/i.test(err.message) ? 403 : 500;
    res.status(status).json({ error: redactSensitiveData(err.message || 'Erreur traitement vocal.') });
  }
});

// Dedicated TTS endpoint (Edge TTS primary, Gemini TTS WAV fallback)
app.post('/api/tts', async (req, res) => {
  try {
    const { text, voice } = req.body || {};
    if (!text) return res.status(400).json({ error: 'Texte requis.' });
    const cfg = loadConfig();
    const ttsResult = await synthesizeSpeech(text, { ...cfg, ttsVoice: voice || cfg.ttsVoice });
    res.setHeader('Content-Type', ttsResult.mimeType || 'audio/mpeg');
    res.send(ttsResult.audio);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Erreur synthèse vocale.' });
  }
});

const server = http.createServer(app);
const liveWss = new WebSocketServer({ noServer: true });
const eventsWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

const eventClients = new Set();
const pendingMachineApprovals = new Map();
let windowShutdownTimer = null;
let hasSeenEventClient = false;
let shutdownInProgress = false;

function cancelScheduledWindowShutdown() {
  if (windowShutdownTimer) {
    clearTimeout(windowShutdownTimer);
    windowShutdownTimer = null;
  }
}

function shutdownAtlasServer() {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  cancelScheduledWindowShutdown();
  console.log('\n  [Atlas] Fenêtre fermée — arrêt complet du moteur Node.js.\n');
  for (const client of eventClients) {
    try { client.close(1000, 'Atlas fermé'); } catch {}
  }
  try { eventsWss.close(); } catch {}
  try { liveWss.close(); } catch {}
  try {
    server.close(() => process.exit(0));
  } catch {
    process.exit(0);
  }
  setTimeout(() => process.exit(0), 500).unref();
}

function scheduleWindowShutdown(delayMs = 2500) {
  if (process.env.ATLAS_EXIT_ON_WINDOW_CLOSE !== '1' || shutdownInProgress) return;
  cancelScheduledWindowShutdown();
  windowShutdownTimer = setTimeout(() => {
    windowShutdownTimer = null;
    if (eventClients.size === 0) {
      shutdownAtlasServer();
    }
  }, delayMs);
}

function finishMachineApproval(requestId, approved) {
  const pending = pendingMachineApprovals.get(requestId);
  if (!pending) return;
  clearTimeout(pending.timeout);
  pendingMachineApprovals.delete(requestId);
  pending.resolve(approved);
}

eventsWss.on('connection', (ws) => {
  hasSeenEventClient = true;
  cancelScheduledWindowShutdown();
  eventClients.add(ws);
  ws.on('message', (raw) => {
    if (raw.length > 8192) return;
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (message?.type !== 'machine_action_confirmation_response' ||
        typeof message.requestId !== 'string') return;
    const pending = pendingMachineApprovals.get(message.requestId);
    if (!pending || !pending.clients.has(ws)) return;
    finishMachineApproval(message.requestId, message.approved === true);
  });
  ws.on('close', () => {
    eventClients.delete(ws);
    for (const [requestId, pending] of pendingMachineApprovals) {
      pending.clients.delete(ws);
      if (!pending.clients.size) finishMachineApproval(requestId, false);
    }
    if (hasSeenEventClient && eventClients.size === 0) {
      scheduleWindowShutdown(2800);
    }
  });
});

setMachineActionApprovalHandler(({ toolName, args }) => {
  const clients = new Set([...eventClients].filter((client) => client.readyState === WebSocket.OPEN));
  if (!clients.size) return Promise.resolve(false);

  const requestId = randomUUID();
  const serializedArgs = JSON.stringify(args || {});
  const displayLimit = toolName === 'send_email' ? 16000 : 6000;
  const displayArgs = serializedArgs.length > displayLimit
    ? { preview: `${serializedArgs.slice(0, displayLimit)}…` }
    : args || {};

  return new Promise((resolve) => {
    const timeout = setTimeout(() => finishMachineApproval(requestId, false), 45_000);
    pendingMachineApprovals.set(requestId, { clients, resolve, timeout });
    const payload = JSON.stringify({
      type: 'machine_action_confirmation_required',
      requestId,
      toolName,
      args: displayArgs,
    });
    for (const client of clients) {
      const handleSendError = (error) => {
        if (error) {
          const pending = pendingMachineApprovals.get(requestId);
          if (!pending) return;
          pending.clients.delete(client);
          if (!pending.clients.size) finishMachineApproval(requestId, false);
        }
      };
      try {
        client.send(payload, handleSendError);
      } catch {
        handleSendError(new Error('WebSocket client disconnected.'));
      }
    }
  });
});

setTimerNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

setUiNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

setChessNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

setCheckersNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

setBoardGamesNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

setStrategyGamesNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

registerAbortHook(() => {
  for (const requestId of [...pendingMachineApprovals.keys()]) {
    finishMachineApproval(requestId, false);
  }
});

setEmergencyNotifier((event) => {
  const payload = JSON.stringify(event);
  for (const client of eventClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
});

liveWss.on('connection', (ws, req) => {
  const params = new URL(req.url, `http://${req.headers.host}`).searchParams;
  const rawMachineId = getCookieValue(req.headers.cookie, MACHINE_COOKIE) || 'local-default';
  const machineId = sanitizeMachineId(rawMachineId);
  registerOrTouchMachine({ machineId, ip: req.socket.remoteAddress || '127.0.0.1' });
  runWithMachineContext(machineId, () => {
    attachLiveSession(ws, {
      latitude: params.get('latitude'),
      longitude: params.get('longitude'),
    });
  });
});

server.on('upgrade', (req, socket, head) => {
  const host = String(req.headers.host || '').toLowerCase();
  const origin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  const authorized = ALLOWED_HOSTS.has(host) &&
    ALLOWED_ORIGINS.has(origin) &&
    (fetchSite === undefined || fetchSite === 'same-origin' || fetchSite === 'none') &&
    hasValidSession(req);
  if (!authorized) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroy();
    return;
  }

  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  if (pathname === '/ws/live') {
    liveWss.handleUpgrade(req, socket, head, (ws) => {
      liveWss.emit('connection', ws, req);
    });
  } else if (pathname === '/ws/events') {
    eventsWss.handleUpgrade(req, socket, head, (ws) => {
      eventsWss.emit('connection', ws, req);
    });
  } else {
    socket.destroy();
  }
});

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.log(`\n  [Atlas] Une instance est déjà en ligne sur http://localhost:${PORT}\n`);
    process.exit(0);
  }
  console.error('[Atlas] Erreur serveur :', err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  [Atlas] Noyau en ligne sur http://localhost:${PORT}\n`);
});
