import { extractWakeCommand, isStandbyPhrase, isWakePhrase } from './wake-phrases.js';

// Atlas Frontend Voice & HUD Controller

const CONTINUOUS_LISTENING = true;
const DEFAULT_TIME_ZONE = 'Africa/Kinshasa';
const STANDBY_INACTIVITY_MS = 5 * 60 * 1000;
let plannerTab = 'tasks';
let codeHistory = [];
let dashboardCollapseTimer = 0;
let dashboardHideTimer = 0;
let dashboardRevealTimer = 0;
let conversationInactivityTimer = 0;
let weatherRefreshTimer = 0;
let toolsRefreshTimer = 0;
let toolsAutoCloseTimer = 0;
let stopwatchPaintTimer = 0;
let hudClockRenderTimer = 0;
let hudClockSyncTimer = 0;
let browserSpeechRequestId = 0;
let hudClockSnapshot = null;
let hudClockError = '';
let pendingMachineActionId = '';
let avatarAutoMorphTimer = 0;
let avatarIdleStrollTimer = 0;
let avatarSubtitleTimer = 0;
let avatarManualHoldUntil = 0;
let currentAvatarImmersive = false;
let stopwatchSnapshot = { elapsedMs: 0, running: false, receivedAt: 0 };
const timerRowElements = new Map();
const stageIds = ['globeStage', 'chessStage', 'checkersStage', 'ticTacToeStage', 'connectFourStage', 'battleshipStage', 'minesweeperStage', 'ambienceStage', 'mediaStage', 'textChatStage'];
const immersiveStageIds = new Set([
  'chessStage', 'checkersStage', 'ticTacToeStage', 'connectFourStage',
  'battleshipStage', 'minesweeperStage', 'ambienceStage', 'mediaStage', 'textChatStage',
]);
for (const id of immersiveStageIds) {
  const stage = document.getElementById(id);
  if (stage) document.body.append(stage);
}
let mediaObjectUrl = null;
let selectedMediaFile = null;

const state = {
  config: null,
  ttsVoices: [],
  mode: 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  sessionActive: false,
  sleeping: false,
  mutedOutput: false,
  settingsSecurityToken: '',
  history: [],
  deviceLocation: null,

  // Hands-free wake monitoring
  handsFreeEnabled: false,
  handsFreeExplicitlyDisabled: localStorage.getItem('atlas_hands_free_disabled') === '1',
  handsFreePermissionDenied: false,
  wakeSpeechAvailable: true,
  wakeRecognition: null,
  wakeCaptureStarting: false,
  wakeTriggerPending: false,
  wakeTrailingCommand: '',
  wakeStarting: false,
  wakeStartedAt: 0,
  wakeRetryDelay: 350,

  // Audio capture
  captureCtx: null,
  micStream: null,
  workletNode: null,
  micRms: 0,
  outRms: 0,
  selectedMicId: localStorage.getItem('atlas_mic_id') || '',
  micStartedAt: 0,
  micPeakRms: 0,
  micWarned: false,

  // Gemini Live session
  liveWs: null,
  eventsWs: null,
  playCtx: null,
  nextPlayTime: 0,
  activeSources: [],
  liveInputText: '',
  liveOutputText: '',

  // Pipeline VAD & Playback
  vadRecording: false,
  vadBuffers: [],
  preRollBuffers: [],
  vadLastSpeechMs: 0,
  vadStartMs: 0,
  currentAudioEl: null,
  speechRec: null,
  mediaRecorder: null,
  recordingStarting: false,
  recordingStream: null,
  recordingChunks: [],
  recordingUrl: null,
  recordingStartedAt: 0,
  recordingTimer: 0,
  closeToolsAfterRecording: false,
  recordingResumeWake: false,
  recordingError: '',
};

const els = {
  securityCodeModal: document.getElementById('securityCodeModal'),
  securityCodeForm: document.getElementById('securityCodeForm'),
  securityCodeInput: document.getElementById('securityCodeInput'),
  btnToggleSecurityCode: document.getElementById('btnToggleSecurityCode'),
  securityCodeStatus: document.getElementById('securityCodeStatus'),
  btnCancelSecurityCode: document.getElementById('btnCancelSecurityCode'),
  machineActionModal: document.getElementById('machineActionModal'),
  machineActionDescription: document.getElementById('machineActionDescription'),
  machineActionDetails: document.getElementById('machineActionDetails'),
  btnRejectMachineAction: document.getElementById('btnRejectMachineAction'),
  btnApproveMachineAction: document.getElementById('btnApproveMachineAction'),
  hudClock: document.getElementById('hudClock'),
  taskWeatherWidget: document.getElementById('taskWeatherWidget'),
  taskWeatherIcon: document.getElementById('taskWeatherIcon'),
  taskWeatherTemperature: document.getElementById('taskWeatherTemperature'),
  taskWeatherPlace: document.getElementById('taskWeatherPlace'),
  taskWeatherCondition: document.getElementById('taskWeatherCondition'),
  timerNotificationButton: document.getElementById('timerNotificationButton'),
  timerNotificationHint: document.getElementById('timerNotificationHint'),
  notificationToast: document.getElementById('notificationToast'),
  statusTag: document.getElementById('statusTag'),
  statusDetail: document.getElementById('statusDetail'),
  globeStage: document.getElementById('globeStage'),
  mediaStage: document.getElementById('mediaStage'),
  mediaStatus: document.getElementById('mediaStatus'),
  mediaFileInput: document.getElementById('mediaFileInput'),
  mediaPreview: document.getElementById('mediaPreview'),
  mediaEmpty: document.getElementById('mediaEmpty'),
  btnChooseMedia: document.getElementById('btnChooseMedia'),
  btnMediaDocuments: document.getElementById('btnMediaDocuments'),
  btnMediaHoloform: document.getElementById('btnMediaHoloform'),
  youtubeForm: document.getElementById('youtubeForm'),
  youtubeUrl: document.getElementById('youtubeUrl'),
  mediaAnalysisControls: document.getElementById('mediaAnalysisControls'),
  mediaQuestion: document.getElementById('mediaQuestion'),
  btnAnalyzeMedia: document.getElementById('btnAnalyzeMedia'),
  mediaAnalysisResult: document.getElementById('mediaAnalysisResult'),
  btnOpenMedia: document.getElementById('btnOpenMedia'),
  btnOpenDocuments: document.getElementById('btnOpenDocuments'),
  documentsModal: document.getElementById('documentsModal'),
  btnCloseDocuments: document.getElementById('btnCloseDocuments'),
  documentConversion: document.getElementById('documentConversion'),
  documentConvertFile: document.getElementById('documentConvertFile'),
  documentConvertStatus: document.getElementById('documentConvertStatus'),
  btnConvertDocument: document.getElementById('btnConvertDocument'),
  documentsForm: document.getElementById('documentsForm'),
  documentKind: document.getElementById('documentKind'),
  documentTitle: document.getElementById('documentTitle'),
  documentPrompt: document.getElementById('documentPrompt'),
  documentContent: document.getElementById('documentContent'),
  documentRows: document.getElementById('documentRows'),
  wordEditor: document.getElementById('wordEditor'),
  excelEditor: document.getElementById('excelEditor'),
  documentsStatus: document.getElementById('documentsStatus'),
  btnGenerateDocumentDraft: document.getElementById('btnGenerateDocumentDraft'),
  btnExportDocument: document.getElementById('btnExportDocument'),
  btnCognitiveMap: document.getElementById('btnCognitiveMap'),
  cognitiveMapModal: document.getElementById('cognitiveMapModal'),
  cognitiveMapModalCard: document.getElementById('cognitiveMapModalCard'),
  btnCloseCognitiveMap: document.getElementById('btnCloseCognitiveMap'),
  cognitiveMapForm: document.getElementById('cognitiveMapForm'),
  cognitiveMapModes: document.querySelectorAll('.cognitive-map-mode'),
  cognitiveMapIdeaLabel: document.getElementById('cognitiveMapIdeaLabel'),
  cognitiveMapIdea: document.getElementById('cognitiveMapIdea'),
  btnMapToggleContext: document.getElementById('btnMapToggleContext'),
  cognitiveMapContextGroup: document.getElementById('cognitiveMapContextGroup'),
  cognitiveMapContextLabel: document.getElementById('cognitiveMapContextLabel'),
  cognitiveMapContext: document.getElementById('cognitiveMapContext'),
  cognitiveMapLocalContextOption: document.getElementById('cognitiveMapLocalContextOption'),
  cognitiveMapIncludeAtlasContext: document.getElementById('cognitiveMapIncludeAtlasContext'),
  cognitiveMapStatus: document.getElementById('cognitiveMapStatus'),
  btnMapCancelEdit: document.getElementById('btnMapCancelEdit'),
  btnGenerateCognitiveMap: document.getElementById('btnGenerateCognitiveMap'),
  cognitiveMapLoading: document.getElementById('cognitiveMapLoading'),
  cognitiveMapLoadingPhase: document.getElementById('cognitiveMapLoadingPhase'),
  cognitiveMapLoadingElapsed: document.getElementById('cognitiveMapLoadingElapsed'),
  cognitiveMapOutput: document.getElementById('cognitiveMapOutput'),
  cognitiveMapResultTitle: document.getElementById('cognitiveMapResultTitle'),
  cognitiveMapSummary: document.getElementById('cognitiveMapSummary'),
  cognitiveMapModel: document.getElementById('cognitiveMapModel'),
  btnMapToggleForm: document.getElementById('btnMapToggleForm'),
  btnMapToggleInsights: document.getElementById('btnMapToggleInsights'),
  cognitiveMapInsights: document.getElementById('cognitiveMapInsights'),
  btnMapCloseInsights: document.getElementById('btnMapCloseInsights'),
  cognitiveMapCanvas: document.getElementById('cognitiveMapCanvas'),
  cognitiveMapSvg: document.getElementById('cognitiveMapSvg'),
  cognitiveMapQuickType: document.getElementById('cognitiveMapQuickType'),
  cognitiveMapQuickTitle: document.getElementById('cognitiveMapQuickTitle'),
  cognitiveMapQuickDesc: document.getElementById('cognitiveMapQuickDesc'),
  cognitiveMapNodeTitle: document.getElementById('cognitiveMapNodeTitle'),
  cognitiveMapNodeDescription: document.getElementById('cognitiveMapNodeDescription'),
  cognitiveMapRecommendations: document.getElementById('cognitiveMapRecommendations'),
  cognitiveMapQuestionsSection: document.getElementById('cognitiveMapQuestionsSection'),
  cognitiveMapQuestions: document.getElementById('cognitiveMapQuestions'),
  btnMapPanLeft: document.getElementById('btnMapPanLeft'),
  btnMapPanRight: document.getElementById('btnMapPanRight'),
  btnMapZoomOut: document.getElementById('btnMapZoomOut'),
  cognitiveMapZoomValue: document.getElementById('cognitiveMapZoomValue'),
  btnMapZoomReset: document.getElementById('btnMapZoomReset'),
  btnMapZoomIn: document.getElementById('btnMapZoomIn'),
  standbyStatus: document.getElementById('standbyStatus'),
  btnMuteOut: document.getElementById('btnMuteOut'),
  btnHandsFree: document.getElementById('btnHandsFree'),
  btnTextChat: document.getElementById('btnTextChat'),
  textChatStage: document.getElementById('textChatStage'),
  textChatLog: document.getElementById('textChatLog'),
  textChatForm: document.getElementById('textChatForm'),
  textChatInput: document.getElementById('textChatInput'),
  textChatStatus: document.getElementById('textChatStatus'),
  btnExitTextChat: document.getElementById('btnExitTextChat'),
  btnClearTextChat: document.getElementById('btnClearTextChat'),
  btnMenu: document.getElementById('btnMenu'),
  toolsModal: document.getElementById('toolsModal'),
  toolsModalTitle: document.getElementById('toolsModalTitle'),
  toolsModalHint: document.getElementById('toolsModalHint'),
  toolsMenuStatus: document.getElementById('toolsMenuStatus'),
  timerHeroDisplay: document.getElementById('timerHeroDisplay'),
  timerHeroCaption: document.getElementById('timerHeroCaption'),
  btnCloseTools: document.getElementById('btnCloseTools'),
  timerForm: document.getElementById('timerForm'),
  timerMinutes: document.getElementById('timerMinutes'),
  timerSeconds: document.getElementById('timerSeconds'),
  timerLabel: document.getElementById('timerLabel'),
  timerStatus: document.getElementById('timerStatus'),
  timerList: document.getElementById('timerList'),
  stopwatchDisplay: document.getElementById('stopwatchDisplay'),
  stopwatchStatus: document.getElementById('stopwatchStatus'),
  btnStartStopwatch: document.getElementById('btnStartStopwatch'),
  btnPauseStopwatch: document.getElementById('btnPauseStopwatch'),
  btnResetStopwatch: document.getElementById('btnResetStopwatch'),
  calculatorForm: document.getElementById('calculatorForm'),
  calculatorExpression: document.getElementById('calculatorExpression'),
  calculatorResult: document.getElementById('calculatorResult'),
  calculatorStatus: document.getElementById('calculatorStatus'),
  dieVisual: document.getElementById('dieVisual'),
  dieResult: document.getElementById('dieResult'),
  dieStatus: document.getElementById('dieStatus'),
  btnRollDie: document.getElementById('btnRollDie'),
  coinVisual: document.getElementById('coinVisual'),
  coinResult: document.getElementById('coinResult'),
  coinStatus: document.getElementById('coinStatus'),
  btnFlipCoin: document.getElementById('btnFlipCoin'),
  btnStartRecording: document.getElementById('btnStartRecording'),
  btnStopRecording: document.getElementById('btnStopRecording'),
  recorderStatus: document.getElementById('recorderStatus'),
  recordingPlayback: document.getElementById('recordingPlayback'),
  recordingDownload: document.getElementById('recordingDownload'),
  canvas: document.getElementById('reactorCanvas'),
  plannerList: document.getElementById('plannerList'),
  plannerTaskCount: document.getElementById('plannerTaskCount'),
  taskForm: document.getElementById('taskForm'),
  taskTitle: document.getElementById('taskTitle'),
  taskDueAt: document.getElementById('taskDueAt'),
  taskPriority: document.getElementById('taskPriority'),
  eventForm: document.getElementById('eventForm'),
  signalDb: document.getElementById('signalDb'),
  worldScoutList: document.getElementById('worldScoutList'),
  worldScoutQuotes: document.getElementById('worldScoutQuotes'),
  worldScoutInsight: document.getElementById('worldScoutInsight'),
  worldScoutStatus: document.getElementById('worldScoutStatus'),
  worldLiveFeed: document.getElementById('worldLiveFeed'),
  worldLiveInsight: document.getElementById('worldLiveInsight'),
  worldLiveStatus: document.getElementById('worldLiveStatus'),
  // Settings & Security Governance modals
  btnSettings: document.getElementById('btnSettings'),
  btnSecurity: document.getElementById('btnSecurity'),
  securityModal: document.getElementById('securityModal'),
  btnCloseSecurity: document.getElementById('btnCloseSecurity'),
  btnUnlockMachines: document.getElementById('btnUnlockMachines'),
  machinesList: document.getElementById('machinesList'),
  btnRefreshAudit: document.getElementById('btnRefreshAudit'),
  auditLogList: document.getElementById('auditLogList'),
  auditIntegrityBadge: document.getElementById('auditIntegrityBadge'),
  btnEmergencyStop: document.getElementById('btnEmergencyStop'),
  emergencyBanner: document.getElementById('emergencyBanner'),
  emergencyBannerReason: document.getElementById('emergencyBannerReason'),
  btnEmergencyResume: document.getElementById('btnEmergencyResume'),
  btnCode: document.getElementById('btnCode'),
  codeModal: document.getElementById('codeModal'),
  btnCloseCode: document.getElementById('btnCloseCode'),
  codeWorkspaceLabel: document.getElementById('codeWorkspaceLabel'),
  codeScriptStatus: document.getElementById('codeScriptStatus'),
  codeScripts: document.getElementById('codeScripts'),
  codeMessages: document.getElementById('codeMessages'),
  codeForm: document.getElementById('codeForm'),
  codePrompt: document.getElementById('codePrompt'),
  codeStatus: document.getElementById('codeStatus'),
  btnCodeSubmit: document.getElementById('btnCodeSubmit'),
  settingsModal: document.getElementById('settingsModal'),
  btnCloseSettings: document.getElementById('btnCloseSettings'),
  btnCancelSettings: document.getElementById('btnCancelSettings'),
  settingsForm: document.getElementById('settingsForm'),
  cfgUserName: document.getElementById('cfgUserName'),
  cfgCity: document.getElementById('cfgCity'),
  cfgEngine: document.getElementById('cfgEngine'),
  cfgSttProvider: document.getElementById('cfgSttProvider'),
  cfgSttStatus: document.getElementById('cfgSttStatus'),
  cfgMicId: document.getElementById('cfgMicId'),
  cfgLlmProvider: document.getElementById('cfgLlmProvider'),
  cfgGeminiKey: document.getElementById('cfgGeminiKey'),
  cfgGeminiLiveModel: document.getElementById('cfgGeminiLiveModel'),
  cfgGeminiVoice: document.getElementById('cfgGeminiVoice'),
  cfgGroqKey: document.getElementById('cfgGroqKey'),
  cfgMistralKey: document.getElementById('cfgMistralKey'),
  cfgMistralModel: document.getElementById('cfgMistralModel'),
  cfgOpenRouterKey: document.getElementById('cfgOpenRouterKey'),
  cfgOpenRouterModel: document.getElementById('cfgOpenRouterModel'),
  cfgOpenAiKey: document.getElementById('cfgOpenAiKey'),
  cfgOpenAiModel: document.getElementById('cfgOpenAiModel'),
  cfgAnthropicKey: document.getElementById('cfgAnthropicKey'),
  cfgAnthropicModel: document.getElementById('cfgAnthropicModel'),
  cfgResendKey: document.getElementById('cfgResendKey'),
  cfgResendFromEmail: document.getElementById('cfgResendFromEmail'),
  cfgFootballDataKey: document.getElementById('cfgFootballDataKey'),
  cfgOddsApiKey: document.getElementById('cfgOddsApiKey'),
  cfgBallDontLieKey: document.getElementById('cfgBallDontLieKey'),
  cfgTtsVoice: document.getElementById('cfgTtsVoice'),
  cfgNewSecurityCode: document.getElementById('cfgNewSecurityCode'),
  btnChangeSecurityCode: document.getElementById('btnChangeSecurityCode'),
  cfgSecurityCodeStatus: document.getElementById('cfgSecurityCodeStatus'),
  optionalComponentsList: document.getElementById('optionalComponentsList'),
  setupModal: document.getElementById('setupModal'),
  setupForm: document.getElementById('setupForm'),
  setupUserName: document.getElementById('setupUserName'),
  setupCity: document.getElementById('setupCity'),
  setupSecurityCode: document.getElementById('setupSecurityCode'),
  setupSecurityCodeConfirm: document.getElementById('setupSecurityCodeConfirm'),
  setupGeminiKey: document.getElementById('setupGeminiKey'),
  setupGroqKey: document.getElementById('setupGroqKey'),
  setupAcceptLegal: document.getElementById('setupAcceptLegal'),
  setupStatus: document.getElementById('setupStatus'),
  btnSetupSubmit: document.getElementById('btnSetupSubmit'),
  legalModal: document.getElementById('legalModal'),
  legalTabs: document.getElementById('legalTabs'),
  legalDocumentBody: document.getElementById('legalDocumentBody'),
  legalAcceptanceMeta: document.getElementById('legalAcceptanceMeta'),
  btnCloseLegal: document.getElementById('btnCloseLegal'),
  btnCloseLegalFooter: document.getElementById('btnCloseLegalFooter'),
  creatorQuestOverlay: document.getElementById('creatorQuestOverlay'),
  creatorQuestBody: document.getElementById('creatorQuestBody'),
  creatorQuestSignature: document.getElementById('creatorQuestSignature'),
  btnCreatorQuestSkip: document.getElementById('btnCreatorQuestSkip'),
  btnCreatorQuestEnter: document.getElementById('btnCreatorQuestEnter'),
};

let notificationToastTimer = 0;

// ---------------- HUD Status & Chat ----------------

function dashboardModalIsOpen() {
  return [
    els.codeModal,
    els.settingsModal,
    els.securityModal,
    els.securityCodeModal,
    els.setupModal,
    els.creatorQuestOverlay,
    els.legalModal,
    els.toolsModal,
    els.documentsModal,
    els.cognitiveMapModal,
    els.machineActionModal,
  ]
    .some((modal) => modal && !modal.classList.contains('hidden'));
}

function showStage(stageId) {
  const immersive = immersiveStageIds.has(stageId);
  if (immersive) openDashboard();
  document.body.classList.toggle('immersive-mode-active', immersive);
  document.body.classList.toggle('ambience-active', stageId === 'ambienceStage');
  els.btnTextChat?.classList.toggle('active', stageId === 'textChatStage');
  if (stageId !== 'globeStage') {
    document.body.classList.remove('avatar-immersive-active');
  } else if (currentAvatarImmersive) {
    document.body.classList.add('avatar-immersive-active');
  }
  for (const id of stageIds) {
    const stage = document.getElementById(id);
    if (!stage) continue;
    if (id === stageId) {
      stage.classList.remove('hidden');
      stage.classList.remove('stage-entering');
      void stage.offsetWidth;
      stage.classList.add('stage-entering');
      window.setTimeout(() => stage.classList.remove('stage-entering'), 750);
    } else {
      stage.classList.remove('stage-entering');
      stage.classList.add('hidden');
    }
  }
}

function updateAvatarSubtitle(text, autoHideMs = 7000) {
  const el = document.getElementById('avatarSubtitle');
  if (!el) return;
  if (!text || !currentAvatarImmersive) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(avatarSubtitleTimer);
  if (autoHideMs > 0) {
    avatarSubtitleTimer = window.setTimeout(() => {
      if (state.mode !== 'speaking') el.classList.add('hidden');
    }, autoHideMs);
  }
}

function applyAvatarVisualState({ mode = 'abstract', immersive = null, expression = 'neutral', manual = false } = {}) {
  const allowed = new Set(['abstract', 'planet', 'face', 'walker']);
  const nextMode = allowed.has(mode) ? mode : 'abstract';
  const nextImmersive = immersive === null
    ? (nextMode === 'face' || nextMode === 'walker')
    : Boolean(immersive);

  if (manual) {
    avatarManualHoldUntil = Date.now() + 25_000;
  }

  currentAvatarImmersive = nextImmersive;
  window.AtlasVisuals?.setVisualMode?.(nextMode);
  window.AtlasVisuals?.setExpression?.(expression || 'neutral');

  const globeVisible = !document.getElementById('globeStage')?.classList.contains('hidden');
  document.body.classList.toggle('avatar-immersive-active', nextImmersive && globeVisible);
  if (!nextImmersive) {
    updateAvatarSubtitle('', 0);
  }
}

function detectExplicitAvatarRequest(text) {
  const norm = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’]/g, "'");
  if (/\b(quitte|ferme|arrete|cache|masque)\b.*\b(immersion|avatar|plein ecran)\b|\b(affiche|reviens|montre)\b.*\b(interface|tableau de bord|hud)\b/.test(norm)) {
    return { mode: 'abstract', immersive: false, expression: 'neutral' };
  }
  if (/\b(montre|affiche|fais voir|mets|transforme|voir|regarde)\b.{0,30}\b(visage|portrait|buste|ta tete|ton apparence|miroir)\b|\b(ton visage|blanche neige)\b/.test(norm)) {
    return { mode: 'face', immersive: true, expression: 'speaking' };
  }
  if (/\b(montre|affiche|fais voir|transforme|mets)\b.{0,30}\b(bonhomme|personnage|avatar qui marche)\b/.test(norm)) {
    return { mode: 'walker', immersive: true, expression: 'greeting' };
  }
  if (/\b(affiche|montre|mets|ouvre|voir|passe|bascule|reviens)\b.*\b(planete|globe|terre|monde)\b/.test(norm)) {
    return { mode: 'planet', immersive: false, expression: 'neutral' };
  }
  if (/\b(retour|retourne|reviens|affiche|montre|passe|bascule)\b.*\b(holoforme|forme abstraite)\b/.test(norm)) {
    return { mode: 'abstract', immersive: false, expression: 'neutral' };
  }
  return null;
}

function showHoloformStage(mode = null, options = {}) {
  if (mode) {
    applyAvatarVisualState({
      mode,
      immersive: options.immersive,
      expression: options.expression || 'neutral',
      manual: Boolean(options.manual),
    });
  }
  showStage('globeStage');
}

function showMediaStage(embedUrl = '') {
  openDashboard();
  showStage('mediaStage');
  if (embedUrl) displayYouTubeMedia(embedUrl);
}

function openDashboard() {
  const wasAwake = document.body.classList.contains('dashboard-awake');
  const wasCollapsing = document.body.classList.contains('dashboard-collapsing');
  clearTimeout(dashboardCollapseTimer);
  clearTimeout(dashboardHideTimer);
  clearTimeout(dashboardRevealTimer);
  dashboardCollapseTimer = 0;
  dashboardHideTimer = 0;
  document.body.classList.remove('dashboard-collapsing');
  document.body.classList.add('dashboard-awake');
  if (!wasAwake || wasCollapsing) {
    document.body.classList.add('dashboard-awakening');
    dashboardRevealTimer = window.setTimeout(() => {
      document.body.classList.remove('dashboard-awakening');
      dashboardRevealTimer = 0;
    }, 1500);
    requestAnimationFrame(() => {
      refreshWorldScout();
      refreshWorldLive();
    });
  }
}

function scheduleDashboardStandby() {
  clearTimeout(dashboardCollapseTimer);
  if (!document.body.classList.contains('dashboard-awake')) return;
  if (state.sessionActive || state.wakeStarting || state.mode !== 'idle') return;

  dashboardCollapseTimer = window.setTimeout(() => {
    if (state.sessionActive || state.wakeStarting || state.mode !== 'idle' || dashboardModalIsOpen()) {
      scheduleDashboardStandby();
      return;
    }

    showHoloformStage();
    document.body.classList.add('dashboard-collapsing');
    dashboardHideTimer = window.setTimeout(() => {
      if (state.sessionActive || state.wakeStarting || state.mode !== 'idle' || dashboardModalIsOpen()) {
        openDashboard();
        scheduleDashboardStandby();
        return;
      }
      document.body.classList.remove('dashboard-awake', 'dashboard-collapsing');
      dashboardCollapseTimer = 0;
      dashboardHideTimer = 0;
    }, 650);
  }, STANDBY_INACTIVITY_MS);
}

function resetConversationInactivityTimer() {
  clearTimeout(conversationInactivityTimer);
  conversationInactivityTimer = 0;
  if (!state.sessionActive) return;
  conversationInactivityTimer = window.setTimeout(() => {
    conversationInactivityTimer = 0;
    if (state.sessionActive) void enterStandbyMode();
  }, STANDBY_INACTIVITY_MS);
}

function collapseDashboardImmediately() {
  clearTimeout(dashboardCollapseTimer);
  clearTimeout(dashboardHideTimer);
  clearTimeout(dashboardRevealTimer);
  dashboardCollapseTimer = 0;
  dashboardRevealTimer = 0;
  document.body.classList.remove('dashboard-awakening');
  showHoloformStage();
  document.body.classList.add('dashboard-collapsing');
  dashboardHideTimer = window.setTimeout(() => {
    if (state.sessionActive || state.wakeStarting || state.mode !== 'idle') {
      openDashboard();
      return;
    }
    document.body.classList.remove('dashboard-awake', 'dashboard-collapsing');
    dashboardHideTimer = 0;
  }, 650);
}

function syncDashboardPresence() {
  if (state.sessionActive || state.wakeStarting || state.mode !== 'idle') {
    openDashboard();
  } else {
    scheduleDashboardStandby();
  }
}

function setMode(mode, detail = '') {
  state.mode = mode;
  const labels = {
    idle: 'VEILLE',
    listening: 'ÉCOUTE',
    thinking: 'ANALYSE',
    speaking: 'PAROLE',
  };
  els.statusTag.textContent = labels[mode] || mode.toUpperCase();
  if (detail) els.statusDetail.textContent = detail;

  els.globeStage?.setAttribute(
    'aria-label',
    state.sessionActive ? 'Mettre fin à la session vocale Atlas' : 'Activer la conversation avec Atlas'
  );

  // Update avatar facial/body expression smoothly without hijacking the holoform on casual turns
  clearTimeout(avatarAutoMorphTimer);
  clearTimeout(avatarIdleStrollTimer);
  if (mode === 'thinking') {
    window.AtlasVisuals?.setExpression?.('thinking');
  } else if (mode === 'speaking') {
    window.AtlasVisuals?.setExpression?.('speaking');
  } else {
    window.AtlasVisuals?.setExpression?.('neutral');
  }

  syncDashboardPresence();
}

function appendMessage(role, text, metaLabel = null) {
  const label =
    metaLabel ||
    (role === 'user' ? state.config?.userName || 'Vous' : role === 'atlas' ? 'Atlas' : role === 'tool' ? 'Outil' : 'Système');
  if (els.statusDetail && role !== 'tool') {
    els.statusDetail.textContent = `${label} : ${text}`;
  }
  if (currentAvatarImmersive && (role === 'atlas' || role === 'user')) {
    updateAvatarSubtitle(role === 'user' ? `Vous : ${text}` : text, role === 'atlas' ? 9000 : 4500);
  }
  if (els.textChatLog) {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${role}`;
    const meta = document.createElement('span');
    meta.className = 'chat-bubble-meta';
    meta.textContent = label.toUpperCase();
    const p = document.createElement('p');
    p.textContent = text;
    bubble.append(meta, p);
    els.textChatLog.appendChild(bubble);
    while (els.textChatLog.children.length > 80) {
      els.textChatLog.firstElementChild.remove();
    }
    els.textChatLog.scrollTop = els.textChatLog.scrollHeight;
  }
}

function pushHistory(role, content) {
  state.history.push({ role, content });
  if (state.history.length > 24) {
    state.history = state.history.slice(-24);
  }
}

function populateTicker(container, cards, durationSeconds) {
  container.replaceChildren();
  if (!cards.length) return;

  const track = document.createElement('div');
  track.className = container === els.worldLiveFeed ? 'live-track' : 'scout-track';
  track.style.setProperty('--ticker-duration', `${durationSeconds}s`);
  const group = document.createElement('div');
  group.className = 'ticker-group';
  for (const card of cards) group.appendChild(card);
  track.appendChild(group);
  container.appendChild(track);
  const loopHeight = Math.ceil(Math.max(group.getBoundingClientRect().height, group.scrollHeight));
  if (!loopHeight) return;

  const copies = Math.min(20, Math.max(4, Math.ceil(container.clientHeight / loopHeight) + 1));
  for (let index = 1; index < copies; index += 1) {
    const segment = group.cloneNode(true);
    segment.setAttribute('aria-hidden', 'true');
    segment.inert = true;
    track.appendChild(segment);
  }
  track.style.setProperty('--ticker-shift', `${-loopHeight}px`);
}

function createTickerInsight(className, text) {
  const card = document.createElement('article');
  card.className = className;
  card.textContent = text;
  return card;
}

// ---------------- Visual Sync ----------------

(function initVisualSync() {
  function tick() {
    const energy = Math.min(1, Math.max(state.micRms * 10, state.outRms * 1.4));
    if (window.AtlasVisuals) {
      window.AtlasVisuals.setState(state.mode, energy);
    }
    const pct = Math.round(energy * 100);
    if (els.signalDb) {
      if (state.mode === 'speaking') {
        els.signalDb.textContent = 'SYNTHÈSE ACTIVE';
      } else if (state.sessionActive) {
        if (state.micWarned && state.micPeakRms < 0.0008) {
          els.signalDb.textContent = '⚠ MICRO MUET / NON DÉTECTÉ';
        } else {
          els.signalDb.textContent = pct > 8 ? `VOIX CAPTÉE (${pct}%)` : `ÉCOUTE (${pct}%)`;
        }
      } else if (state.handsFreeEnabled) {
        els.signalDb.textContent = pct > 5 ? `VOIX (${pct}%)` : `ÉCOUTE VEILLE (${pct}%)`;
      } else {
        els.signalDb.textContent = 'EN VEILLE';
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

function startHudClock() {
  const maxCacheAgeMs = 6 * 60 * 60 * 1000;
  const render = () => {
    if (!els.hudClock) return;
    if (!hudClockSnapshot) {
      els.hudClock.textContent = '--:--:--';
      els.hudClock.title = `Heure du Congo indisponible : ${hudClockError || 'aucune synchronisation réseau n’a été effectuée.'}`;
      els.hudClock.setAttribute('aria-label', 'Heure du Congo indisponible');
      return;
    }

    const elapsed = Math.max(0, performance.now() - hudClockSnapshot.receivedAt);
    const syncAge = hudClockSnapshot.syncAgeMs + elapsed;
    if (syncAge > maxCacheAgeMs) {
      els.hudClock.textContent = '--:--:--';
      els.hudClock.title = 'Heure du Congo indisponible : la dernière synchronisation est trop ancienne.';
      els.hudClock.setAttribute('aria-label', 'Heure du Congo indisponible');
      return;
    }

    const now = new Date(hudClockSnapshot.epochMs + elapsed);
    els.hudClock.textContent = new Intl.DateTimeFormat('fr-FR', {
      timeZone: DEFAULT_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(now);
    const status = hudClockSnapshot.synchronized
      ? `Heure du Congo synchronisée via ${hudClockSnapshot.provider}.`
      : `Heure du Congo estimée depuis la dernière synchronisation réseau (${Math.floor(syncAge / 60000)} min).`;
    els.hudClock.title = hudClockSnapshot.error ? `${status} ${hudClockSnapshot.error}` : status;
    els.hudClock.setAttribute('aria-label', `${status} ${els.hudClock.textContent}`);
  };

  const synchronize = async () => {
    try {
      const response = await fetch('/api/time');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Erreur serveur (${response.status}).`);
      const epochMs = Date.parse(data.iso);
      if (!Number.isFinite(epochMs)) throw new Error('L’heure reçue du serveur est invalide.');
      hudClockError = '';
      hudClockSnapshot = {
        epochMs,
        receivedAt: performance.now(),
        syncAgeMs: Math.max(0, Number(data.syncAgeMs) || 0),
        synchronized: Boolean(data.synchronized),
        provider: data.provider || 'réseau',
        error: '',
      };
    } catch (error) {
      hudClockError = error.message;
      if (hudClockSnapshot) hudClockSnapshot.error = `Actualisation impossible : ${error.message}`;
    }
    render();
  };

  synchronize();
  clearInterval(hudClockRenderTimer);
  clearInterval(hudClockSyncTimer);
  hudClockRenderTimer = window.setInterval(render, 1000);
  hudClockSyncTimer = window.setInterval(synchronize, 60_000);
}

function getHudClockDate() {
  if (!hudClockSnapshot) return null;
  const age = hudClockSnapshot.syncAgeMs + Math.max(0, performance.now() - hudClockSnapshot.receivedAt);
  if (age > 6 * 60 * 60 * 1000) return null;
  return new Date(hudClockSnapshot.epochMs + Math.max(0, performance.now() - hudClockSnapshot.receivedAt));
}

function weatherIconFor(code) {
  if (code === 0) return '☀';
  if ([1, 2, 3].includes(code)) return '☁';
  if ([45, 48].includes(code)) return '≋';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '☂';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return '❄';
  if ([95, 96, 99].includes(code)) return '⚡';
  return '◌';
}

function setWeatherStatus(status, icon = '◌') {
  if (els.taskWeatherTemperature) els.taskWeatherTemperature.textContent = '--°';
  if (els.taskWeatherPlace) els.taskWeatherPlace.textContent = status;
  if (els.taskWeatherIcon) els.taskWeatherIcon.textContent = icon;
  if (els.taskWeatherCondition) els.taskWeatherCondition.textContent = 'Données météo en attente';
}

async function loadWeatherForDeviceLocation(location) {
  const query = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
  });
  const response = await fetch(`/api/weather?${query}`, { signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Météo indisponible.');

  if (els.taskWeatherTemperature) els.taskWeatherTemperature.textContent = `${Math.round(data.temperatureC)}°`;
  if (els.taskWeatherPlace) els.taskWeatherPlace.textContent = 'APPAREIL';
  if (els.taskWeatherIcon) els.taskWeatherIcon.textContent = weatherIconFor(data.weatherCode);
  if (els.taskWeatherCondition) {
    els.taskWeatherCondition.textContent = `${data.condition} · Ressenti ${Math.round(data.feelsLikeC)}°`;
  }
  if (els.taskWeatherWidget) {
    els.taskWeatherWidget.title = `${data.condition} · Ressenti ${Math.round(data.feelsLikeC)}° · Position de l’appareil`;
  }
}

function refreshDeviceWeather() {
  if (!navigator.geolocation) {
    setWeatherStatus('GÉOLOCALISATION INDISPONIBLE');
    return;
  }

  setWeatherStatus('LOCALISATION…');
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      const location = { latitude: coords.latitude, longitude: coords.longitude };
      state.deviceLocation = location;
      try {
        await loadWeatherForDeviceLocation(location);
      } catch (error) {
        setWeatherStatus('MÉTÉO INDISPONIBLE');
        if (els.weatherWidget) els.weatherWidget.title = error.message;
        if (els.taskWeatherWidget) els.taskWeatherWidget.title = error.message;
      }
    },
    (error) => {
      const status = error.code === error.PERMISSION_DENIED
        ? 'POSITION REFUSÉE'
        : error.code === error.TIMEOUT
          ? 'POSITION TROP LENTE'
          : 'POSITION INDISPONIBLE';
      setWeatherStatus(status);
      if (els.weatherWidget) {
        els.weatherWidget.title = 'Autorisez la localisation de cet appareil dans le navigateur, puis rechargez Atlas.';
      }
      if (els.taskWeatherWidget) {
        els.taskWeatherWidget.title = 'Autorisez la localisation de cet appareil dans le navigateur, puis rechargez Atlas.';
      }
    },
    { enableHighAccuracy: false, maximumAge: 600000, timeout: 12000 }
  );
}

function startDeviceWeather() {
  refreshDeviceWeather();
  clearInterval(weatherRefreshTimer);
  weatherRefreshTimer = window.setInterval(refreshDeviceWeather, 15 * 60 * 1000);
}

function updateTimerNotificationPermission() {
  if (!els.timerNotificationButton || !els.timerNotificationHint) return;
  if (!('Notification' in window)) {
    els.timerNotificationButton.disabled = true;
    els.timerNotificationButton.textContent = 'NOTIFICATIONS INDISPONIBLES';
    els.timerNotificationHint.textContent = 'Ce navigateur ne prend pas en charge les notifications système.';
  } else if (Notification.permission === 'granted') {
    els.timerNotificationButton.disabled = true;
    els.timerNotificationButton.textContent = 'NOTIFICATIONS ACTIVÉES';
    els.timerNotificationHint.textContent = 'Atlas affichera une notification visuelle à la fin du minuteur.';
  } else if (Notification.permission === 'denied') {
    els.timerNotificationButton.disabled = true;
    els.timerNotificationButton.textContent = 'AUTORISATION REFUSÉE';
    els.timerNotificationHint.textContent = 'Autorisez les notifications Atlas dans les paramètres du navigateur.';
  } else {
    els.timerNotificationButton.disabled = false;
    els.timerNotificationButton.textContent = 'ACTIVER LES NOTIFICATIONS';
    els.timerNotificationHint.textContent = 'Alertes visuelles uniquement; Atlas ne parlera pas à la fin du minuteur.';
  }
}

function showTimerNotification(message) {
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const notification = new Notification('Atlas · Minuteur terminé', { body: message });
      notification.onclick = () => window.focus();
      return;
    } catch {
      // Fall back to the in-page alert when the browser blocks system notifications.
    }
  }
  if (!els.notificationToast) return;
  els.notificationToast.textContent = message;
  els.notificationToast.classList.remove('hidden');
  window.clearTimeout(notificationToastTimer);
  notificationToastTimer = window.setTimeout(() => {
    els.notificationToast.classList.add('hidden');
  }, 8000);
}

// ---------------- Config & Telemetry ----------------

async function loadRuntimeConfig() {
  const res = await fetch('/api/runtime', { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Impossible de charger les capacités runtime.');
  state.config = { ...(state.config || {}), ...(data.config || {}) };
  state.ttsVoices = data.ttsVoices || state.ttsVoices || [];
  return state.config;
}

async function loadConfig() {
  const res = await fetch('/api/config', {
    headers: { 'X-Atlas-Security-Session': state.settingsSecurityToken },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Impossible de charger les paramètres.');
  state.config = data.config;
  state.ttsVoices = data.ttsVoices || [];

  // Populate settings inputs
  els.cfgUserName.value = state.config.userName || '';
  els.cfgCity.value = state.config.city || 'Brazzaville';
  els.cfgEngine.value = state.config.engine || 'auto';
  if (els.cfgSttProvider) els.cfgSttProvider.value = state.config.sttProvider || 'auto';
  if (els.cfgSttStatus) {
    els.cfgSttStatus.textContent = state.config.localSttAvailable
      ? 'whisper.cpp et son modèle sont prêts sur cette machine.'
      : `Reconnaissance locale non prête : ${state.config.localSttMessage || 'configurez whisper.cpp dans .env'}`;
  }
  if (els.cfgLlmProvider) els.cfgLlmProvider.value = state.config.llmProvider || 'auto';
  els.cfgGeminiKey.value = state.config.geminiKeyPreview || '';
  els.cfgGeminiLiveModel.value = state.config.geminiLiveModel || 'gemini-4-live';
  els.cfgGeminiVoice.value = state.config.geminiVoice || 'Charon';
  els.cfgGroqKey.value = state.config.groqKeyPreview || '';
  if (els.cfgMistralKey) els.cfgMistralKey.value = state.config.mistralKeyPreview || '';
  if (els.cfgMistralModel) els.cfgMistralModel.value = state.config.mistralModel || 'mistral-small-latest';
  if (els.cfgOpenRouterKey) els.cfgOpenRouterKey.value = state.config.openRouterKeyPreview || '';
  if (els.cfgOpenRouterModel) els.cfgOpenRouterModel.value = state.config.openRouterModel || 'openrouter/free';
  if (els.cfgOpenAiKey) els.cfgOpenAiKey.value = state.config.openAiKeyPreview || '';
  if (els.cfgOpenAiModel) els.cfgOpenAiModel.value = state.config.openAiModel || 'gpt-4.1-mini';
  if (els.cfgAnthropicKey) els.cfgAnthropicKey.value = state.config.anthropicKeyPreview || '';
  if (els.cfgAnthropicModel) els.cfgAnthropicModel.value = state.config.anthropicModel || 'claude-sonnet-4-5';
  if (els.cfgResendKey) els.cfgResendKey.value = state.config.resendKeyPreview || '';
  if (els.cfgResendFromEmail) els.cfgResendFromEmail.value = state.config.resendFromEmail || '';
  if (els.cfgFootballDataKey) els.cfgFootballDataKey.value = state.config.footballDataKeyPreview || '';
  if (els.cfgOddsApiKey) els.cfgOddsApiKey.value = state.config.oddsApiKeyPreview || '';
  if (els.cfgBallDontLieKey) els.cfgBallDontLieKey.value = state.config.ballDontLieKeyPreview || '';

  els.cfgTtsVoice.innerHTML = '';
  for (const v of state.ttsVoices) {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.label;
    els.cfgTtsVoice.appendChild(opt);
  }
  els.cfgTtsVoice.value = state.config.ttsVoice || 'fr-FR-HenriNeural';
  await refreshMicrophones();
}

async function refreshMicrophones() {
  if (!navigator.mediaDevices?.enumerateDevices || !els.cfgMicId) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === 'audioinput');
    els.cfgMicId.innerHTML = '<option value="">Microphone par défaut du système</option>';
    mics.forEach((m, i) => {
      const opt = document.createElement('option');
      opt.value = m.deviceId;
      opt.textContent = m.label || `Microphone ${i + 1}`;
      els.cfgMicId.appendChild(opt);
    });
    els.cfgMicId.value = state.selectedMicId || '';
  } catch {
    // ignore before mic permission
  }
}

function formatPlannerDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: DEFAULT_TIME_ZONE,
  });
}

function dateTimeLocalToCongoISOString(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wallTime = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  let timestamp = wallTime;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: DEFAULT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(timestamp))
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, Number(part.value)])
    );
    const representedWallTime = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    const adjusted = wallTime - (representedWallTime - timestamp);
    if (adjusted === timestamp) break;
    timestamp = adjusted;
  }
  return new Date(timestamp).toISOString();
}

async function refreshPlanner() {
  if (!els.plannerList) return;
  try {
    const response = await fetch('/api/planner');
    const data = await response.json();
    els.plannerList.replaceChildren();
    const openTaskCount = data.tasks.filter((task) => !task.done).length;
    if (els.plannerTaskCount) {
      els.plannerTaskCount.textContent = `${openTaskCount} tâche${openTaskCount === 1 ? '' : 's'}`;
    }
    if (plannerTab === 'tasks') {
      if (!data.tasks.length) {
        els.plannerList.innerHTML = '<div class="intel-empty">Aucune tâche pour le moment.</div>';
        return;
      }
      for (const task of data.tasks) {
        const row = document.createElement('div');
        row.className = `planner-item ${task.priority || 'normal'}${task.done ? ' done' : ''}`;
        const check = document.createElement('button');
        check.type = 'button';
        check.className = 'planner-check';
        check.textContent = task.done ? '✓' : '';
        check.title = task.done ? 'Rouvrir la tâche' : 'Marquer terminée';
        check.addEventListener('click', async () => {
          await fetch(`/api/planner/tasks/${encodeURIComponent(task.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ done: !task.done }),
          });
          refreshPlanner();
        });
        const titleWrap = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'planner-item-title';
        title.textContent = task.title;
        const meta = document.createElement('div');
        meta.className = 'planner-item-meta';
        meta.textContent = `${task.priority === 'high' ? 'Priorité élevée' : task.priority === 'low' ? 'Priorité basse' : 'Priorité normale'}${task.dueAt ? ` · ${formatPlannerDate(task.dueAt)}` : ''}`;
        titleWrap.append(title, meta);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'planner-delete';
        remove.textContent = '×';
        remove.title = 'Supprimer';
        remove.addEventListener('click', async () => {
          await fetch(`/api/planner/tasks/${encodeURIComponent(task.id)}`, { method: 'DELETE' });
          refreshPlanner();
        });
        row.append(check, titleWrap, remove);
        els.plannerList.appendChild(row);
      }
    } else {
      if (!data.events.length) {
        els.plannerList.innerHTML = '<div class="intel-empty">Aucun rendez-vous à venir.</div>';
        return;
      }
      for (const event of data.events) {
        const row = document.createElement('div');
        row.className = 'planner-item';
        const marker = document.createElement('span');
        marker.className = 'planner-check';
        marker.textContent = '•';
        const titleWrap = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'planner-item-title';
        title.textContent = event.title;
        const meta = document.createElement('div');
        meta.className = 'planner-item-meta';
        meta.textContent = `${formatPlannerDate(event.startAt)}${event.location ? ` · ${event.location}` : ''}`;
        titleWrap.append(title, meta);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'planner-delete';
        remove.textContent = '×';
        remove.title = 'Supprimer';
        remove.addEventListener('click', async () => {
          await fetch(`/api/planner/events/${encodeURIComponent(event.id)}`, { method: 'DELETE' });
          refreshPlanner();
        });
        row.append(marker, titleWrap, remove);
        els.plannerList.appendChild(row);
      }
    }
  } catch {
    els.plannerList.textContent = 'Impossible de charger le gestionnaire.';
  }
}

let worldScoutRefreshing = false;
let worldScoutHasData = false;

async function refreshWorldScout() {
  if (!els.worldScoutList) return;
  if (worldScoutRefreshing) return;
  worldScoutRefreshing = true;
  try {
    const response = await fetch('/api/world-scout', { signal: AbortSignal.timeout(20000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'World Scout indisponible.');
    const opportunities = Array.isArray(data.opportunities) ? data.opportunities : [];
    const sourceWarnings = Array.isArray(data.sourceWarnings) ? data.sourceWarnings : [];

    els.worldScoutQuotes?.replaceChildren();
    for (const quote of data.quotes || []) {
      const card = document.createElement('div');
      card.className = `scout-quote ${quote.changePercent >= 0 ? 'up' : 'down'}`;
      const label = document.createElement('span');
      label.textContent = quote.label;
      const value = document.createElement('strong');
      value.className = 'scout-quote-value';
      value.textContent = `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(quote.value)} ${quote.unit || ''}`.trim();
      const change = document.createElement('span');
      change.className = 'scout-quote-change';
      change.textContent = `${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent}%`;
      const meter = document.createElement('div');
      meter.className = 'scout-quote-meter';
      meter.setAttribute('aria-label', `Variation ${quote.changePercent}%`);
      const bar = document.createElement('span');
      bar.style.setProperty('--quote-scale', String(Math.max(0.08, Math.min(1, Math.abs(quote.changePercent) / 1.5))));
      meter.appendChild(bar);
      const quotedAt = quote.quotedAt ? new Date(quote.quotedAt) : null;
      card.title = quotedAt && Number.isFinite(quotedAt.getTime())
        ? `Cours indicatif Yahoo Finance · dernière cotation ${quotedAt.toLocaleString('fr-FR')}`
        : 'Cours indicatif Yahoo Finance';
      card.append(label, value, change, meter);
      els.worldScoutQuotes.appendChild(card);
    }

    if (!opportunities.length) {
      els.worldScoutList.textContent = sourceWarnings.length
        ? 'Des flux de veille sont temporairement indisponibles; Atlas réessaiera automatiquement.'
        : 'Aucune opportunité exploitable dans les sources disponibles.';
      els.worldScoutInsight.textContent = sourceWarnings.length
        ? 'Analyse partielle : Atlas attend le rétablissement des sources avant de proposer une piste.'
        : 'Atlas n’a pas repéré de piste suffisamment étayée pour vous en proposer une.';
    } else {
      const cards = [];
      for (const item of opportunities.slice(0, 10)) {
        const card = document.createElement('article');
        card.className = 'scout-item';
        const meta = document.createElement('div');
        meta.className = 'scout-meta';
        const category = document.createElement('span');
        category.textContent = ({
          public: 'Appels d’offres',
          commercial: 'Marchés',
          economics: 'Économie',
          revenue: 'Idée légale',
          stocks: 'Bourse',
        })[item.category] || item.category;
        const source = document.createElement('span');
        source.textContent = item.source || 'Source mondiale';
        meta.append(category, source);
        const title = document.createElement('a');
        title.className = 'scout-title';
        title.href = item.link;
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
        title.textContent = item.title;
        card.append(meta, title);
        if (item.description) {
          const description = document.createElement('p');
          description.textContent = item.description;
          card.appendChild(description);
        }
        cards.push(card);
      }
      const recentOpportunities = opportunities
        .filter((item) => item.publishedAt && Number.isFinite(Date.parse(item.publishedAt)))
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
      const proposed = recentOpportunities[0] || opportunities[0];
      const publishedTime = proposed.publishedAt ? Date.parse(proposed.publishedAt) : NaN;
      const isRecent = Number.isFinite(publishedTime) && Date.now() - publishedTime < 7 * 24 * 60 * 60 * 1000;
      const categoryLabel = ({
        public: 'marchés publics',
        commercial: 'marchés commerciaux',
        economics: 'économie',
        revenue: 'idée de revenu',
        stocks: 'marchés financiers',
      })[proposed.category] || 'opportunité';
      const dateLabel = Number.isFinite(publishedTime)
        ? `, publiée le ${new Date(publishedTime).toLocaleDateString('fr-FR', { timeZone: DEFAULT_TIME_ZONE })}`
        : '';
      els.worldScoutInsight.textContent = isRecent
        ? `Piste à examiner · ${categoryLabel} : « ${proposed.title} »${dateLabel}. Atlas recommande de vérifier les critères et délais à la source.`
        : `Piste à vérifier · ${categoryLabel} : « ${proposed.title} ». Aucune opportunité récente n’est confirmée par les dates disponibles.`;
      cards.unshift(createTickerInsight('scout-insight-item', els.worldScoutInsight.textContent));
      populateTicker(els.worldScoutList, cards, Math.max(26, cards.length * 5));
    }
    const updated = new Date(data.updatedAt).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: DEFAULT_TIME_ZONE,
    });
    const warningText = sourceWarnings.length ? ` · ${sourceWarnings.length} flux partiel(s)` : '';
    els.worldScoutStatus.textContent = `Veille automatique · vérifiée à ${updated}${warningText} · cours indicatifs Yahoo Finance, retard ou clôture possible`;
    worldScoutHasData = true;
  } catch (error) {
    if (!worldScoutHasData) {
      els.worldScoutList.textContent = error.message;
      els.worldScoutInsight.textContent = 'L’analyse automatique reprendra lorsque les sources seront accessibles.';
    }
    els.worldScoutStatus.textContent = `Actualisation automatique en échec · ${error.message}`;
  } finally {
    worldScoutRefreshing = false;
  }
}

function setupWorldScout() {
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') refreshWorldScout();
  };
  refreshWorldScout();
  setInterval(refreshWhenVisible, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshWorldScout();
  });
}

let worldLiveSeen = new Set();
let worldLiveRefreshing = false;
let worldLiveHasData = false;

async function refreshWorldLive() {
  if (!els.worldLiveFeed) return;
  if (worldLiveRefreshing) return;
  worldLiveRefreshing = true;
  try {
    const response = await fetch('/api/world-live', { signal: AbortSignal.timeout(20000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'WORLD LIVE est momentanément indisponible.');

    const labels = {
      politics: 'Politique & diplomatie',
      conflicts: 'Guerres & conflits',
      economy: 'Économie & marchés',
      science: 'Sciences & technologies',
      health: 'Santé & environnement',
      sports: 'Sports & événements',
    };
    const nextSeen = new Set();
    const articles = Array.isArray(data.articles) ? data.articles : [];
    if (!articles.length) {
      els.worldLiveFeed.textContent = 'Aucune actualité disponible dans les sources pour le moment.';
      els.worldLiveInsight.textContent = 'Atlas n’a pas de signal d’actualité suffisamment étayé à vous recommander.';
      els.worldLiveStatus.textContent = data.failedSources
        ? `Veille partielle · ${data.failedSources} flux indisponible(s)`
        : 'Veille automatique · aucune donnée dans les sources';
      worldLiveSeen = nextSeen;
      worldLiveHasData = true;
      return;
    }

    const rankedArticles = articles
      .map((article) => {
        const headline = article.title.toLowerCase();
        const serverScore = Number(article.importanceScore);
        if (Number.isFinite(serverScore)) {
          return { article, score: serverScore };
        }
        const urgency = /\b(war|attack|killed|ceasefire|election|president|minister|earthquake|crash|emergency|sanction|crisis|conflict|strike|summit|guerre|attaque|conflit|crise|séisme|élection)\b/i.test(headline) ? 4 : 0;
        const publishedTime = Date.parse(article.publishedAt || '');
        const ageHours = Number.isFinite(publishedTime) ? Math.max(0, (Date.now() - publishedTime) / 3600000) : 48;
        const recency = ageHours < 1 ? 3 : ageHours < 6 ? 2 : ageHours < 24 ? 1 : 0;
        return { article, score: urgency + recency };
      })
      .sort((a, b) => b.score - a.score ||
        (Date.parse(b.article.publishedAt || '') || 0) - (Date.parse(a.article.publishedAt || '') || 0))
      .slice(0, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 3 : 8);
    const proposedStories = rankedArticles.slice(0, 2).map(({ article }) => `« ${article.title} »`);
    const firstPriority = rankedArticles[0];
    els.worldLiveInsight.textContent = firstPriority.score >= 5
      ? `Essentiel prioritaire · ${proposedStories.join(' · ')}. Filtré par pertinence et impact; vérifiez les sources.`
      : `À surveiller · ${proposedStories.join(' · ')}. Informations filtrées selon leur pertinence et fraîcheur.`;
    const cards = [
      createTickerInsight('live-insight-item', els.worldLiveInsight.textContent),
    ];

    for (const { article, score } of rankedArticles) {
      nextSeen.add(article.link);
      const card = document.createElement('article');
      card.className = 'live-item';
      if (score >= 5) card.classList.add('priority');
      const meta = document.createElement('div');
      meta.className = 'live-meta';
      const topic = document.createElement('span');
      topic.textContent = article.relevanceReason || labels[article.topic] || 'International';
      const source = document.createElement('span');
      source.textContent = article.source;
      meta.append(topic, source);
      const headline = document.createElement('a');
      headline.className = 'live-headline';
      headline.href = article.link;
      headline.target = '_blank';
      headline.rel = 'noopener noreferrer';
      headline.textContent = article.title;
      card.append(meta, headline);

      const footer = document.createElement('div');
      footer.className = 'live-footer';
      if (score >= 5) {
        const priority = document.createElement('span');
        priority.className = 'live-priority';
        priority.textContent = 'ESSENTIEL';
        footer.appendChild(priority);
      }
      const timestamp = document.createElement('time');
      if (article.publishedAt) {
        timestamp.dateTime = article.publishedAt;
        timestamp.textContent = new Date(article.publishedAt).toLocaleString('fr-FR', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: DEFAULT_TIME_ZONE,
        });
      } else {
        timestamp.textContent = 'Date non précisée';
      }
      footer.appendChild(timestamp);
      if (!worldLiveSeen.has(article.link) && article.publishedAt &&
          Date.now() - new Date(article.publishedAt).getTime() < 10 * 60 * 1000) {
        const fresh = document.createElement('span');
        fresh.className = 'live-new';
        fresh.textContent = 'RÉCENT';
        footer.appendChild(fresh);
      }
      card.appendChild(footer);
      cards.push(card);
    }

    if (cards.length) {
      populateTicker(els.worldLiveFeed, cards, Math.max(32, cards.length * 7));
    }
    worldLiveSeen = nextSeen;
    const updated = new Date(data.updatedAt).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: DEFAULT_TIME_ZONE,
    });
    const warningText = data.failedSources ? ` · ${data.failedSources} flux indisponible(s)` : '';
    els.worldLiveStatus.textContent = `Veille mondiale automatique · vérifiée à ${updated}${warningText}`;
    worldLiveHasData = true;
  } catch (error) {
    if (!worldLiveHasData) {
      els.worldLiveFeed.textContent = error.message;
      els.worldLiveInsight.textContent = 'L’analyse automatique reprendra lorsque les sources seront accessibles.';
    }
    els.worldLiveStatus.textContent = `Actualisation automatique en échec · ${error.message}`;
  } finally {
    worldLiveRefreshing = false;
  }
}

function setupWorldLive() {
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') refreshWorldLive();
  };
  refreshWorldLive();
  setInterval(refreshWhenVisible, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshWorldLive();
  });
}

function answerMachineAction(approved) {
  if (!pendingMachineActionId) return;
  const ws = state.eventsWs;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'machine_action_confirmation_response',
      requestId: pendingMachineActionId,
      approved,
    }));
  }
  pendingMachineActionId = '';
  clearTimeout(machineActionTimeout);
  machineActionTimeout = 0;
  els.machineActionModal.classList.add('hidden');
}

function showMachineActionConfirmation(message) {
  const ws = state.eventsWs;
  if (!message.requestId || !ws || ws.readyState !== WebSocket.OPEN) return;
  if (pendingMachineActionId) {
    ws.send(JSON.stringify({
      type: 'machine_action_confirmation_response',
      requestId: message.requestId,
      approved: false,
    }));
    return;
  }

  const labels = {
    open_folder: 'ouvrir un dossier',
    launch_application: 'lancer une application',
    interact_with_application: 'interagir avec une application',
    open_url: 'ouvrir un site web',
    manage_tasks: 'modifier le gestionnaire de tâches',
    manage_events: 'modifier l’agenda',
    send_email: 'envoyer cet e-mail via Resend',
    manage_finance_operation: 'valider cette opération financière / transaction',
    run_isolated_code: 'exécuter ce script JavaScript dans le bac à sable isolé',
  };
  pendingMachineActionId = message.requestId;
  els.machineActionDescription.textContent =
    `Atlas demande votre validation humaine pour ${labels[message.toolName] || 'effectuer une action sur cet appareil'}.`;
  if (message.toolName === 'manage_finance_operation') {
    const a = message.args || {};
    els.machineActionDetails.textContent = [
      `Opération : ${a.operationType || 'transaction'} (${a.action || 'record'})`,
      `Montant   : ${a.amount ?? '--'} ${a.currency || 'XAF'}`,
      `Tiers     : ${a.counterparty || 'Non spécifié'}`,
      `Libellé   : ${a.description || ''}`,
      a.id ? `Référence : ${a.id}` : null,
    ].filter(Boolean).join('\n');
  } else {
    els.machineActionDetails.textContent = JSON.stringify(message.args || {}, null, 2);
  }
  els.machineActionModal.classList.remove('hidden');
  clearTimeout(machineActionTimeout);
  machineActionTimeout = window.setTimeout(() => answerMachineAction(false), 44000);
}

function connectEventsSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws/events`);
  state.eventsWs = ws;
  ws.onmessage = async (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'machine_action_confirmation_required') {
        showMachineActionConfirmation(msg);
      } else if (msg.type === 'timer_done') {
        appendMessage('atlas', `⏰ ${msg.message}`, 'ALERTE MINUTEUR');
        showTimerNotification(msg.message);
      } else if ((msg.type === 'chess_open' || msg.type === 'chess_update') && window.AtlasChess) {
        showStage('chessStage');
        window.AtlasChess.openAndSync(msg.state);
      } else if (msg.type === 'checkers_open' && window.AtlasCheckers) {
        showStage('checkersStage');
        window.AtlasCheckers.openAndSync(msg.state);
      } else if ((msg.type === 'tic_tac_toe_open' || msg.type === 'tic_tac_toe_update') && window.AtlasBoardGames) {
        showStage('ticTacToeStage');
        window.AtlasBoardGames.openTicTacToe(false).then(() => {});
      } else if ((msg.type === 'connect_four_open' || msg.type === 'connect_four_update') && window.AtlasBoardGames) {
        showStage('connectFourStage');
        window.AtlasBoardGames.openConnectFour(false).then(() => {});
      } else if ((msg.type === 'battleship_open' || msg.type === 'battleship_update') && window.AtlasBoardGames) {
        openDashboard();
        showStage('battleshipStage');
        window.AtlasBoardGames.openBattleship(false).then(() => {});
      } else if ((msg.type === 'minesweeper_open' || msg.type === 'minesweeper_update') && window.AtlasBoardGames) {
        openDashboard();
        showStage('minesweeperStage');
        window.AtlasBoardGames.openMinesweeper(false).then(() => {});
      } else if (msg.type === 'planner_update') {
        refreshPlanner();
      } else if (msg.type === 'randomizer_roll') {
        if (msg.kind === 'dice') {
          openToolsModal('dice');
          void rollDie(msg.value);
        } else if (msg.kind === 'coin') {
          openToolsModal('coin');
          void flipCoin(msg.value);
        }
      } else if (msg.type === 'show_tools') {
        openToolsModal(msg.section || 'all');
      } else if (msg.type === 'show_media') {
        showMediaStage(msg.embedUrl || '');
      } else if (msg.type === 'show_ambience') {
        openDashboard();
        showStage('ambienceStage');
        const status = document.getElementById('ambienceStatus');
        if (status) status.textContent = msg.status || 'Ambiance lounge';
      } else if (msg.type === 'ambience_status') {
        const status = document.getElementById('ambienceStatus');
        if (status) status.textContent = msg.status || '';
      } else if (msg.type === 'show_documents') {
        openDocumentsModal();
      } else if (msg.type === 'show_cognitive_map') {
        openCognitiveMap();
        setCognitiveMapMode(COGNITIVE_MAP_MODE_CONTENT[msg.mode] ? msg.mode : 'mind');
        els.cognitiveMapIdea.value = typeof msg.idea === 'string' ? msg.idea : '';
        els.cognitiveMapContext.value = typeof msg.context === 'string' ? msg.context : '';
        setCognitiveMapContextExpanded(Boolean(els.cognitiveMapContext.value.trim()));
        setCognitiveMapEditing(true);
      } else if (msg.type === 'show_holoform') {
        const nextMode = ['abstract', 'planet', 'face', 'walker'].includes(msg.mode) ? msg.mode : 'abstract';
        showHoloformStage(nextMode, {
          immersive: msg.immersive,
          expression: msg.expression || 'neutral',
          manual: nextMode !== 'abstract',
        });
      } else if (msg.type === 'emergency_stop') {
        applyEmergencyUiState(msg);
      } else if (msg.type === 'emergency_resume') {
        applyEmergencyUiState({ active: false });
      }
    } catch {
      // ignore
    }
  };
  ws.onclose = () => {
    if (state.eventsWs === ws) state.eventsWs = null;
    if (pendingMachineActionId) {
      pendingMachineActionId = '';
      clearTimeout(machineActionTimeout);
      machineActionTimeout = 0;
      els.machineActionModal.classList.add('hidden');
    }
    setTimeout(connectEventsSocket, 3000);
  };
}

// ---------------- Audio Helpers ----------------

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function encodeWavFromInt16Chunks(chunks, sampleRate = 16000) {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;

  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // linear PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i], true);
      offset += 2;
    }
  }
  return buffer;
}

function stopAllPlayback() {
  // Stop Gemini Live queued PCM buffers
  for (const src of state.activeSources) {
    try {
      src.stop();
    } catch {
      // already stopped
    }
  }
  state.activeSources = [];
  if (state.playCtx) {
    state.nextPlayTime = state.playCtx.currentTime;
  }

  // Stop HTMLAudioElement (Edge TTS)
  if (state.currentAudioEl) {
    state.currentAudioEl.pause();
    state.currentAudioEl = null;
  }

  // Stop browser TTS
  if ('speechSynthesis' in window) {
    browserSpeechRequestId += 1;
    window.speechSynthesis.cancel();
  }
  state.outRms = 0;
}

function firstFrenchVoice(voices) {
  return voices.find((voice) => voice.lang.toLowerCase().startsWith('fr')) || null;
}

let browserFrenchVoice = null;
let browserFrenchVoicePromise = null;

function waitForFrenchVoice() {
  const synth = window.speechSynthesis;
  if (browserFrenchVoice) return Promise.resolve(browserFrenchVoice);
  if (browserFrenchVoicePromise) return browserFrenchVoicePromise;

  const firstVoice = firstFrenchVoice(synth.getVoices());
  if (firstVoice) {
    browserFrenchVoice = firstVoice;
    return Promise.resolve(firstVoice);
  }

  browserFrenchVoicePromise = new Promise((resolve) => {
    let timeout = 0;
    let settled = false;
    const finish = (voice) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      synth.removeEventListener('voiceschanged', onVoicesChanged);
      if (voice) browserFrenchVoice = voice;
      browserFrenchVoicePromise = null;
      resolve(voice || firstFrenchVoice(synth.getVoices()));
    };
    const onVoicesChanged = () => {
      const voice = firstFrenchVoice(synth.getVoices());
      if (voice) finish(voice);
    };
    synth.addEventListener('voiceschanged', onVoicesChanged);
    timeout = window.setTimeout(() => finish(firstFrenchVoice(synth.getVoices())), 5000);
  });
  return browserFrenchVoicePromise;
}

if ('speechSynthesis' in window) void waitForFrenchVoice();

function speakBrowser(text) {
  return new Promise((resolve) => {
    if (state.mutedOutput || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    const requestId = ++browserSpeechRequestId;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.04;
    utter.pitch = 0.94;
    const finish = () => {
      if (requestId === browserSpeechRequestId) state.outRms = 0;
      resolve();
    };
    utter.onend = finish;
    utter.onerror = finish;
    waitForFrenchVoice().then((voice) => {
      if (requestId !== browserSpeechRequestId || state.mutedOutput) {
        resolve();
        return;
      }
      if (voice) utter.voice = voice;
      setMode('speaking', 'Atlas répond...');
      state.outRms = 0.35;
      window.speechSynthesis.speak(utter);
    });
  });
}

function playBase64Audio(b64, mimeType = 'audio/mpeg') {
  return new Promise((resolve) => {
    if (state.mutedOutput) {
      resolve();
      return;
    }
    stopAllPlayback();
    const audio = new Audio(`data:${mimeType};base64,${b64}`);
    state.currentAudioEl = audio;
    setMode('speaking', 'Atlas parle...');
    state.outRms = 0.42;

    const pulse = setInterval(() => {
      state.outRms = 0.25 + Math.random() * 0.35;
    }, 90);

    const cleanup = () => {
      clearInterval(pulse);
      state.outRms = 0;
      state.currentAudioEl = null;
      resolve();
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(cleanup);
  });
}

function ensurePlayContext() {
  if (!state.playCtx) {
    state.playCtx = new AudioContext({ sampleRate: 24000 });
    state.nextPlayTime = state.playCtx.currentTime;
  }
  if (state.playCtx.state === 'suspended') {
    state.playCtx.resume().catch(() => {});
  }
}

function playLivePcm24k(base64Data) {
  if (state.mutedOutput) return;
  ensurePlayContext();

  const bytes = base64ToUint8Array(base64Data);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) return;
  const int16 = new Int16Array(bytes.buffer, 0, sampleCount);
  const float32 = new Float32Array(int16.length);
  let sumSq = 0;
  for (let i = 0; i < int16.length; i++) {
    const f = int16[i] / 32768;
    float32[i] = f;
    sumSq += f * f;
  }
  state.outRms = Math.sqrt(sumSq / Math.max(1, float32.length)) * 1.8;

  const audioBuffer = state.playCtx.createBuffer(1, float32.length, 24000);
  audioBuffer.copyToChannel(float32, 0);

  const source = state.playCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(state.playCtx.destination);

  const startAt = Math.max(state.playCtx.currentTime, state.nextPlayTime);
  source.start(startAt);
  state.nextPlayTime = startAt + audioBuffer.duration;
  state.activeSources.push(source);

  source.onended = () => {
    state.activeSources = state.activeSources.filter((s) => s !== source);
    if (state.activeSources.length === 0) {
      state.outRms = 0;
      if (state.sessionActive) {
        setMode('listening', 'À l’écoute — parle naturellement');
      }
    }
  };
}

// ---------------- Microphone Capture (AudioWorklet) ----------------

function playHudBeep(high = true) {
  if (state.mutedOutput) return;
  try {
    ensurePlayContext();
    const ctx = state.playCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(high ? 660 : 440, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 990 : 330, now + 0.11);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  } catch {
    // ignore
  }
}

async function openMicrophoneStream() {
  const baseConstraints = {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: false,
    autoGainControl: true,
  };
  if (state.selectedMicId) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { ...baseConstraints, deviceId: { ideal: state.selectedMicId } },
      });
    } catch {
      // Fallback cleanly to default device if selected mic changed or failed
    }
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
  } catch {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

async function startMicCapture(onChunk) {
  stopStandbyAudioMonitor();
  state.micStream = await openMicrophoneStream();
  await refreshMicrophones();

  state.captureCtx = new AudioContext();
  if (state.captureCtx.state === 'suspended') {
    await state.captureCtx.resume();
  }
  await state.captureCtx.audioWorklet.addModule('/pcm-worklet.js');

  const source = state.captureCtx.createMediaStreamSource(state.micStream);
  const worklet = new AudioWorkletNode(state.captureCtx, 'atlas-pcm-processor');

  // Keep worklet graph alive without outputting mic feedback to speakers
  const silentGain = state.captureCtx.createGain();
  silentGain.gain.value = 0;

  source.connect(worklet);
  worklet.connect(silentGain);
  silentGain.connect(state.captureCtx.destination);

  state.micStartedAt = Date.now();
  state.micPeakRms = 0;
  state.micWarned = false;

  worklet.port.onmessage = (ev) => {
    const { pcm16, rms } = ev.data;
    state.micRms = rms;
    if (rms > state.micPeakRms) state.micPeakRms = rms;
    if (!state.micWarned && Date.now() - state.micStartedAt > 4000 && state.micPeakRms < 0.0008) {
      state.micWarned = true;
      appendMessage(
        'system',
        '⚠ Aucun signal capté sur le microphone actuel. Vérifie que ton micro n’est pas muet dans Windows ou choisis le bon micro dans Paramètres.'
      );
    }
    onChunk(new Int16Array(pcm16), rms);
  };

  state.workletNode = worklet;
}

function stopMicCapture() {
  if (state.workletNode) {
    state.workletNode.disconnect();
    state.workletNode = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach((t) => t.stop());
    state.micStream = null;
  }
  if (state.captureCtx) {
    state.captureCtx.close().catch(() => {});
    state.captureCtx = null;
  }
  state.micRms = 0;
}

function speechRecognitionConstructor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

function usesLocalSpeechRecognition() {
  return state.config?.sttProvider === 'local'
    || (state.config?.sttProvider === 'auto' && state.config?.localSttAvailable);
}

function updateHandsFreeButton() {
  if (!els.btnHandsFree) return;
  const label = els.btnHandsFree.querySelector('.hands-free-label');
  if (label) label.textContent = state.handsFreeEnabled ? 'MIC ON' : 'MIC OFF';
  els.btnHandsFree.setAttribute('aria-pressed', String(state.handsFreeEnabled));
  els.btnHandsFree.setAttribute(
    'aria-label',
    state.handsFreeEnabled ? 'Désactiver la veille mains libres' : 'Activer la veille mains libres'
  );
  els.btnHandsFree.title = state.handsFreeEnabled
    ? 'Micro en veille; seuls les mots d’activation réveillent Atlas.'
    : state.handsFreePermissionDenied
      ? 'Le navigateur bloque le microphone. Autorisez-le dans les paramètres du site, puis rechargez Atlas.'
      : 'Activer la veille mains libres — une autorisation du microphone sera demandée';
  els.btnHandsFree.classList.toggle('active', state.handsFreeEnabled);
  if (els.standbyStatus) {
    els.standbyStatus.textContent = state.handsFreeEnabled
      ? 'ATLAS · VEILLE MAINS LIBRES'
      : 'ATLAS · EN VEILLE';
  }
}

function setHandsFreeDetail(detail) {
  if (!state.sessionActive && !state.wakeStarting) setMode('idle', detail);
}

let standbyMonitorStream = null;
let standbyMonitorCtx = null;
let standbyMonitorTimer = 0;

function stopStandbyAudioMonitor() {
  if (standbyMonitorTimer) {
    clearInterval(standbyMonitorTimer);
    standbyMonitorTimer = 0;
  }
  if (standbyMonitorStream) {
    standbyMonitorStream.getTracks().forEach((t) => t.stop());
    standbyMonitorStream = null;
  }
  if (standbyMonitorCtx) {
    standbyMonitorCtx.close().catch(() => {});
    standbyMonitorCtx = null;
  }
  if (!state.sessionActive) state.micRms = 0;
}

async function startStandbyAudioMonitor() {
  if (standbyMonitorTimer || state.sessionActive || !state.handsFreeEnabled) return;
  if (!navigator.mediaDevices?.getUserMedia) return;

  try {
    standbyMonitorStream = await openMicrophoneStream();
    standbyMonitorCtx = new AudioContext();
    if (standbyMonitorCtx.state === 'suspended') {
      await standbyMonitorCtx.resume();
    }
    const source = standbyMonitorCtx.createMediaStreamSource(standbyMonitorStream);
    const analyser = standbyMonitorCtx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let voiceActiveSince = 0;

    standbyMonitorTimer = window.setInterval(() => {
      if (!state.handsFreeEnabled || state.sessionActive) {
        stopStandbyAudioMonitor();
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      let sumSq = 0;
      for (let i = 0; i < samples.length; i++) {
        sumSq += samples[i] * samples[i];
      }
      const rms = Math.sqrt(sumSq / samples.length);
      state.micRms = rms;

      // Safety net: if user speaks clearly into mic for >=450ms and SpeechRecognition hasn't woken Atlas, wake immediately
      if (!state.wakeTriggerPending && !state.wakeStarting) {
        if (rms > 0.012) {
          if (!voiceActiveSince) voiceActiveSince = Date.now();
          else if (Date.now() - voiceActiveSince >= 450) {
            voiceActiveSince = 0;
            triggerHandsFreeWake();
          }
        } else {
          voiceActiveSince = 0;
        }
      }
    }, 45);
  } catch {
    stopStandbyAudioMonitor();
  }
}

function releaseWakeCapture() {
  stopStandbyAudioMonitor();
}

function stopWakeRecognition() {
  const rec = state.wakeRecognition;
  state.wakeRecognition = null;
  if (!rec) return;
  rec.onresult = null;
  rec.onerror = null;
  rec.onend = null;
  try {
    rec.stop();
  } catch {
    // Recognition may already have stopped.
  }
}

async function enterStandbyMode() {
  if (state.sleeping) return;
  state.sleeping = true;
  const acknowledgement = state.handsFreeEnabled
    ? 'Je me mets en veille.'
    : 'Je me mets en veille. Le réveil mains libres est désactivé.';
  appendMessage('atlas', acknowledgement);
  pushHistory('assistant', acknowledgement);
  stopVoiceSession({ resumeHandsFree: false });
  playHudBeep(false);

  await new Promise((resolve) => window.setTimeout(resolve, 250));
  setMode('idle', state.handsFreeEnabled
    ? 'En veille — parlez ou dites « Atlas » pour réactiver.'
    : 'En veille — réactivation par l’holoforme.');
  applyAvatarVisualState({ mode: 'abstract', immersive: false, expression: 'neutral' });
  if (state.handsFreeEnabled) await startWakeCapture();
  collapseDashboardImmediately();
}

async function handleStandbyRequest(text, { recordUser = true } = {}) {
  if (!isStandbyPhrase(text)) return false;
  if (recordUser) {
    appendMessage('user', text);
    pushHistory('user', text);
  }
  await enterStandbyMode();
  return true;
}

function extractTrailingWakeCommand(text) {
  return extractWakeCommand(text);
}

function triggerHandsFreeWake(trailingCommand = '') {
  if (!state.handsFreeEnabled || state.sessionActive || state.wakeStarting) return;
  if (trailingCommand) {
    state.wakeTrailingCommand = trailingCommand;
  }
  if (state.wakeTriggerPending) return;
  state.wakeTriggerPending = true;
  if (state.wakeRecognition) {
    try {
      state.wakeRecognition.stop();
    } catch {
      finishHandsFreeWake();
    }
    setTimeout(() => {
      if (state.wakeTriggerPending) finishHandsFreeWake();
    }, 350);
  } else {
    finishHandsFreeWake();
  }
}

async function finishHandsFreeWake() {
  if (!state.wakeTriggerPending || state.wakeStarting) return;
  const initialText = state.wakeTrailingCommand || '';
  state.wakeTriggerPending = false;
  state.wakeTrailingCommand = '';
  state.sleeping = false;
  state.wakeStarting = true;
  state.wakeStartedAt = Date.now();
  stopWakeRecognition();
  releaseWakeCapture();
  setMode('thinking', 'Réveil détecté — connexion...');
  playHudBeep(true);
  if (!state.config) {
    await loadRuntimeConfig().catch(() => {});
  }
  const engine = state.config?.resolvedEngine || 'browser';

  try {
    await startVoiceSession({ initialText });
  } catch (error) {
    appendMessage('system', `Impossible de démarrer la session vocale : ${error.message}`);
    stopVoiceSession();
    return;
  }

  if (state.sessionActive) {
    state.wakeStarting = false;
    return;
  }
  if (engine !== 'gemini-live') {
    state.wakeStarting = false;
    setHandsFreeDetail('Réveil détecté. Réessayez ou activez Atlas avec le bouton du micro.');
    setTimeout(() => startWakeCapture(), 500);
    return;
  }
  setTimeout(() => {
    if (state.wakeStarting && !state.sessionActive && Date.now() - state.wakeStartedAt >= 12000) {
      state.wakeStarting = false;
      setHandsFreeDetail('La connexion vocale a échoué. La veille mains libres reprend.');
      startWakeCapture();
    }
  }, 12500);
}

function startWakeRecognition() {
  const SpeechRecognition = speechRecognitionConstructor();
  if (!SpeechRecognition || !state.handsFreeEnabled || state.sessionActive || state.wakeRecognition) return false;

  const rec = new SpeechRecognition();
  rec.lang = 'fr-FR';
  rec.continuous = true;
  rec.interimResults = true;
  state.wakeRecognition = rec;
  state.wakeTrailingCommand = '';

  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript?.trim() || '';
      if (!transcript || !isWakePhrase(transcript)) continue;
      state.wakeRetryDelay = 350;
      const trailing = result.isFinal ? extractTrailingWakeCommand(transcript) : '';
      triggerHandsFreeWake(trailing);
      return;
    }
  };

  rec.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      disableHandsFree('Accès au microphone refusé dans le navigateur.');
    } else if (event.error === 'network') {
      state.wakeRetryDelay = Math.min(Math.max(state.wakeRetryDelay * 2, 1000), 10000);
      setHandsFreeDetail('Écoute directe active par détection vocale.');
    }
  };

  rec.onend = () => {
    if (state.wakeRecognition === rec) state.wakeRecognition = null;
    if (state.wakeTriggerPending) {
      finishHandsFreeWake();
      return;
    }
    if (state.handsFreeEnabled && !state.sessionActive && !state.wakeStarting && state.wakeSpeechAvailable) {
      const delay = state.wakeRetryDelay;
      state.wakeRetryDelay = 350;
      setTimeout(() => startWakeRecognition(), delay);
    }
  };

  try {
    rec.start();
    return true;
  } catch (error) {
    state.wakeRecognition = null;
    state.wakeSpeechAvailable = false;
    setHandsFreeDetail(`Détection des mots d’activation indisponible : ${error.message}`);
    return false;
  }
}

async function startWakeCapture() {
  if (!state.handsFreeEnabled || state.sessionActive || state.mediaRecorder?.state === 'recording'
    || state.wakeCaptureStarting) return;

  state.wakeCaptureStarting = true;
  try {
    if (state.config?.sttProvider === 'local' && !state.config.localSttAvailable) {
      stopWakeRecognition();
      stopStandbyAudioMonitor();
      state.wakeSpeechAvailable = false;
      setHandsFreeDetail(`Reconnaissance locale indisponible : ${state.config.localSttMessage || 'configurez whisper.cpp dans .env'}`);
      return;
    }
    void startStandbyAudioMonitor();
    if (usesLocalSpeechRecognition()) {
      stopWakeRecognition();
      state.wakeSpeechAvailable = false;
      setHandsFreeDetail('Veille locale active — une voix réveille Atlas; le mot-clé vocal n’est pas filtré.');
    } else if (speechRecognitionConstructor() && !state.wakeRecognition) {
      state.wakeSpeechAvailable = true;
      startWakeRecognition();
    }
    if (!usesLocalSpeechRecognition()) {
      setHandsFreeDetail('Veille active — parlez ou dites « Atlas » pour activer.');
    }
  } catch (error) {
    disableHandsFree(`Accès au microphone impossible : ${error.message}`);
  } finally {
    state.wakeCaptureStarting = false;
  }
}

async function enableHandsFree() {
  state.handsFreeEnabled = true;
  state.handsFreeExplicitlyDisabled = false;
  state.handsFreePermissionDenied = false;
  localStorage.removeItem('atlas_hands_free_disabled');
  localStorage.setItem('atlas_hands_free', '1');
  updateHandsFreeButton();
  if (state.sessionActive) return;
  await startWakeCapture();
}

function disableHandsFree(message = '', rememberChoice = false) {
  state.handsFreeEnabled = false;
  state.wakeTriggerPending = false;
  state.wakeStarting = false;
  localStorage.removeItem('atlas_hands_free');
  if (rememberChoice) {
    state.handsFreeExplicitlyDisabled = true;
    localStorage.setItem('atlas_hands_free_disabled', '1');
  }
  stopWakeRecognition();
  releaseWakeCapture();
  if (state.sessionActive) stopVoiceSession();
  updateHandsFreeButton();
  if (message) appendMessage('system', message);
  setMode('idle', message || 'Micro en veille désactivé.');
}

async function restoreHandsFreePreference() {
  if (state.handsFreeExplicitlyDisabled) return;
  const previouslyEnabled = localStorage.getItem('atlas_hands_free') === '1';
  let permission = null;
  if (navigator.permissions?.query) {
    try {
      permission = await navigator.permissions.query({ name: 'microphone' });
    } catch {
      permission = null;
    }
  }
  if (permission?.state === 'denied') {
    state.handsFreePermissionDenied = true;
    updateHandsFreeButton();
    setHandsFreeDetail('Accès micro refusé — autorisez-le dans les réglages du navigateur.');
    return;
  }

  state.handsFreePermissionDenied = false;
  if (!previouslyEnabled && permission?.state !== 'granted') return;

  state.handsFreeEnabled = true;
  state.handsFreeExplicitlyDisabled = false;
  localStorage.setItem('atlas_hands_free', '1');
  updateHandsFreeButton();
  await startWakeCapture();
}

// ---------------- Engine 1: Gemini Live Real-Time ----------------

async function startGeminiLiveSession({ initialText = '' } = {}) {
  setMode('thinking', 'Connexion vocale en cours...');
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const liveUrl = new URL(`${proto}//${location.host}/ws/live`);
  if (state.deviceLocation) {
    liveUrl.searchParams.set('latitude', String(state.deviceLocation.latitude));
    liveUrl.searchParams.set('longitude', String(state.deviceLocation.longitude));
  }
  const ws = new WebSocket(liveUrl.toString());
  state.liveWs = ws;
  let liveSpeechPendingSince = 0;
  let liveReady = false;
  let fellBack = false;

  const fallbackFromLive = async (reason) => {
    if (fellBack || liveReady) return;
    fellBack = true;
    clearTimeout(liveSetupTimeout);
    if (state.liveWs === ws) state.liveWs = null;
    try { ws.close(); } catch { /* ignore */ }
    stopMicCapture();
    const cfg = state.config;
    if (cfg && (cfg.hasGroqKey || cfg.hasGeminiKey || cfg.hasOpenAiKey)) {
      appendMessage('system', `${reason} Bascule automatique sur le pipeline vocal.`);
      await startPipelineVadSession({ initialText });
    } else {
      appendMessage('system', `${reason} Bascule sur l’écoute navigateur.`);
      startBrowserSpeechSession({ initialText });
    }
  };

  const liveSetupTimeout = window.setTimeout(() => {
    if (!liveReady) {
      void fallbackFromLive('La connexion temps réel met trop de temps à répondre.');
    }
  }, 6000);

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);

    if (msg.type === 'ready') {
      liveReady = true;
      clearTimeout(liveSetupTimeout);
      state.sessionActive = true;
      resetConversationInactivityTimer();
      state.wakeStarting = false;
      state.liveInputText = '';
      state.liveOutputText = '';
      playHudBeep(true);
      setMode('listening', 'À l’écoute — Parlez librement');
      appendMessage('system', 'Atlas est prêt. Je vous écoute.');
      startMicCapture((pcm16, rms) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'audio', data: arrayBufferToBase64(pcm16.buffer) }));
        }
        if (rms > 0.008 && state.mode === 'listening') {
          if (!liveSpeechPendingSince) liveSpeechPendingSince = Date.now();
          else if (Date.now() - liveSpeechPendingSince > 4500 && !fellBack) {
            liveSpeechPendingSince = 0;
            fellBack = true;
            try { ws.close(); } catch { /* ignore */ }
            if (state.liveWs === ws) state.liveWs = null;
            stopMicCapture();
            const cfg = state.config;
            if (cfg && (cfg.hasGroqKey || cfg.hasGeminiKey || cfg.hasOpenAiKey)) {
              appendMessage('system', 'Passage instantané au pipeline vocal haute sensibilité.');
              void startPipelineVadSession();
            } else {
              startBrowserSpeechSession();
            }
          }
        } else if (state.mode !== 'listening') {
          liveSpeechPendingSince = 0;
        }
      }).catch((err) => {
        appendMessage('system', `Impossible d’accéder au micro : ${err.message}`);
        stopVoiceSession();
      });
      if (initialText) {
        appendMessage('user', initialText);
        pushHistory('user', initialText);
        setMode('thinking', 'Analyse en cours...');
        ws.send(JSON.stringify({ type: 'text', text: initialText }));
      }
    } else if (msg.type === 'input_transcript') {
      liveSpeechPendingSince = 0;
      resetConversationInactivityTimer();
      state.liveInputText += msg.text;
      if (isStandbyPhrase(state.liveInputText)) {
        const command = state.liveInputText;
        state.liveInputText = '';
        void handleStandbyRequest(command);
        return;
      }
      appendMessage('user', state.liveInputText);
      const explicitAvatar = detectExplicitAvatarRequest(state.liveInputText);
      if (explicitAvatar) {
        showHoloformStage(explicitAvatar.mode, { ...explicitAvatar, manual: true });
      }
    } else if (msg.type === 'output_transcript') {
      state.liveOutputText += msg.text;
      appendMessage('atlas', state.liveOutputText);
    } else if (msg.type === 'audio') {
      liveSpeechPendingSince = 0;
      setMode('speaking', 'Atlas répond...');
      playLivePcm24k(msg.data);
    } else if (msg.type === 'interrupted') {
      stopAllPlayback();
      state.liveOutputText = '';
      setMode('listening', 'Interrompu — Je t’écoute');
    } else if (msg.type === 'turn_complete') {
      if (state.liveInputText) pushHistory('user', state.liveInputText);
      if (state.liveOutputText) pushHistory('assistant', state.liveOutputText);
      state.liveInputText = '';
      state.liveOutputText = '';
    } else if (msg.type === 'tool_call') {
      appendMessage('tool', `Exécution : ${msg.name}(${JSON.stringify(msg.args)})`);
    } else if (msg.type === 'error' || (msg.type === 'closed' && msg.reason)) {
      if (!liveReady) {
        void fallbackFromLive(msg.message || msg.reason || 'Connexion temps réel indisponible.');
      } else {
        appendMessage('system', msg.message || msg.reason);
        stopVoiceSession();
      }
    }
  };

  ws.onerror = () => {
    if (!liveReady) {
      void fallbackFromLive('La connexion vocale temps réel a échoué.');
    } else {
      appendMessage('system', 'La connexion vocale a échoué. Réessayez dans un instant.');
      stopVoiceSession();
    }
  };

  ws.onclose = () => {
    clearTimeout(liveSetupTimeout);
    if (!liveReady) {
      void fallbackFromLive('Connexion temps réel interrompue.');
    } else if (state.sessionActive && state.config?.resolvedEngine === 'gemini-live') {
      stopVoiceSession();
    }
  };
}

// ---------------- Engine 2: Pipeline VAD (Groq/Gemini + Edge TTS) ----------------

async function startPipelineVadSession({ initialText = '' } = {}) {
  state.sessionActive = true;
  state.wakeStarting = false;
  resetConversationInactivityTimer();
  state.vadRecording = false;
  state.vadBuffers = [];
  state.preRollBuffers = [];
  setMode('listening', 'Écoute active — Parlez librement');

  let noiseFloor = 0.0018;
  const SILENCE_MS = 480;
  const MIN_SPEECH_MS = 160;

  try {
    playHudBeep(true);
    if (initialText) {
      void sendTextTurn(initialText, { fromVoice: true });
    }
    await startMicCapture((pcm16, rms) => {
      if (!state.sessionActive) return;
      // Pause VAD recording while Atlas is thinking or speaking
      if (state.mode === 'thinking' || state.mode === 'speaking') return;

      const now = Date.now();
      const speechThreshold = Math.max(0.004, Math.min(0.014, noiseFloor * 1.9));

      if (!state.vadRecording) {
        noiseFloor = noiseFloor * 0.94 + Math.min(rms, 0.015) * 0.06;
        state.preRollBuffers.push(pcm16);
        if (state.preRollBuffers.length > 10) state.preRollBuffers.shift();

        if (rms > speechThreshold) {
          state.vadRecording = true;
          state.vadStartMs = now;
          state.vadLastSpeechMs = now;
          state.vadBuffers = [...state.preRollBuffers];
          els.statusDetail.textContent = 'Voix détectée — Enregistrement...';
        }
      } else {
        state.vadBuffers.push(pcm16);
        if (rms > speechThreshold * 0.85) {
          state.vadLastSpeechMs = now;
        } else if (now - state.vadLastSpeechMs >= SILENCE_MS) {
          const duration = now - state.vadStartMs;
          const recorded = state.vadBuffers;
          state.vadRecording = false;
          state.vadBuffers = [];
          state.preRollBuffers = [];

          if (duration >= MIN_SPEECH_MS) {
            handleRecordedUtterance(recorded);
          } else {
            els.statusDetail.textContent = 'Écoute active — Parlez librement';
          }
        }
      }
    });
  } catch (err) {
    appendMessage('system', `Impossible d’accéder au microphone : ${err.message}`);
    stopVoiceSession();
  }
}

async function handleRecordedUtterance(int16Chunks) {
  setMode('thinking', 'Transcription et analyse stratégique...');
  try {
    const wavBuffer = encodeWavFromInt16Chunks(int16Chunks, 16000);
    const audioBase64 = arrayBufferToBase64(wavBuffer);

    const res = await fetch('/api/pipeline/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType: 'audio/wav',
        history: state.history,
        withTts: !state.mutedOutput,
        location: state.deviceLocation,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erreur serveur');

    if (!data.transcript) {
      setMode('listening', 'Bruit non reconnu ignoré — je reste à l’écoute.');
      return;
    }

    resetConversationInactivityTimer();
    if (data.understood === false) {
      const fallbackMsg = data.reply || "Je vous ai entendu, mais je n'ai pas compris. Pouvez-vous répéter ?";
      appendMessage('atlas', fallbackMsg);
      if (!state.mutedOutput) {
        if (data.ttsAudioBase64) {
          await playBase64Audio(data.ttsAudioBase64, data.ttsMimeType || 'audio/mpeg');
        } else {
          await speakBrowser(fallbackMsg);
        }
      }
      if (state.sessionActive && CONTINUOUS_LISTENING) {
        setMode('listening', 'Je n’ai pas compris — Répète quand tu veux');
      } else {
        stopVoiceSession();
      }
      return;
    }

    if (data.sleepRequested) {
      appendMessage('user', data.transcript);
      pushHistory('user', data.transcript);
      await enterStandbyMode();
      return;
    }
    if (await handleStandbyRequest(data.transcript)) return;
    appendMessage('user', data.transcript);
    pushHistory('user', data.transcript);

    if (data.toolsUsed?.length) {
      for (const t of data.toolsUsed) {
        appendMessage('tool', `Outil ${t.name} → ${JSON.stringify(t.result)}`);
      }
    }
    if (data.avatarState?.mode) {
      showHoloformStage(data.avatarState.mode, data.avatarState);
    }

    if (data.reply) {
      appendMessage('atlas', data.reply);
      pushHistory('assistant', data.reply);
      if (data.ttsAudioBase64) {
        await playBase64Audio(data.ttsAudioBase64, data.ttsMimeType || 'audio/mpeg');
      } else {
        await speakBrowser(data.reply);
      }
    }

  } catch (error) {
    appendMessage('system', `Le traitement vocal a échoué : ${error.message}`);
  }

  if (state.sessionActive && CONTINUOUS_LISTENING) {
    setMode('listening', 'Écoute active — À toi');
  } else {
    stopVoiceSession();
  }
}

// ---------------- Engine 3: Browser SpeechRecognition (0 clé requise) ----------------

function startBrowserSpeechSession({ initialText = '' } = {}) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    appendMessage(
      'system',
      'La reconnaissance vocale n’est pas disponible dans ce navigateur. Essayez un navigateur compatible.'
    );
    return;
  }

  state.sessionActive = true;
  state.wakeStarting = false;
  resetConversationInactivityTimer();
  if (initialText) {
    void sendTextTurn(initialText, { fromVoice: true });
  }
  const rec = new SpeechRecognition();
  rec.lang = 'fr-FR';
  rec.interimResults = false;
  rec.continuous = false;
  state.speechRec = rec;

  setMode('listening', 'Écoute navigateur active — Parle maintenant');

  rec.onresult = async (ev) => {
    const transcript = ev.results[0]?.[0]?.transcript?.trim();
    if (!transcript) return;
    resetConversationInactivityTimer();
    await sendTextTurn(transcript, { fromVoice: true });
    if (state.sessionActive && CONTINUOUS_LISTENING) {
      setTimeout(() => {
        if (state.sessionActive) startBrowserSpeechSession();
      }, 60);
    } else {
      stopVoiceSession();
    }
  };

  rec.onnomatch = async () => {
    const msg = "Je vous ai entendu, mais je n'ai pas compris. Pouvez-vous répéter ?";
    appendMessage('atlas', msg);
    await speakBrowser(msg);
  };

  rec.onerror = (ev) => {
    if (ev.error === 'no-speech' && state.sessionActive && CONTINUOUS_LISTENING) {
      setTimeout(() => {
        if (state.sessionActive) startBrowserSpeechSession();
      }, 60);
      return;
    }
    if (ev.error !== 'aborted') {
      appendMessage('system', `Reconnaissance vocale : ${ev.error}`);
    }
    stopVoiceSession();
  };

  rec.start();
}

// ---------------- Session Orchestration ----------------

async function startVoiceSession(options = {}) {
  const initialText = typeof options?.initialText === 'string' ? options.initialText.trim() : '';
  if (state.sessionActive) {
    stopVoiceSession();
    return;
  }

  state.sleeping = false;
  openDashboard();
  if (!state.handsFreeEnabled && !state.handsFreeExplicitlyDisabled) {
    let permissionStream;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Ce navigateur ne permet pas l’accès au microphone.');
      }
      const audio = state.selectedMicId ? { deviceId: { exact: state.selectedMicId } } : true;
      permissionStream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (error) {
      state.handsFreePermissionDenied = ['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error.name);
      updateHandsFreeButton();
      appendMessage('system', `Autorisez le microphone pour activer la conversation mains libres : ${error.message}`);
      setMode('idle', 'Autorisation du microphone requise.');
      return;
    } finally {
      permissionStream?.getTracks().forEach((track) => track.stop());
    }

    state.handsFreeEnabled = true;
    localStorage.setItem('atlas_hands_free', '1');
    updateHandsFreeButton();
  }

  if (state.handsFreeEnabled && !state.wakeStarting) {
    stopWakeRecognition();
    releaseWakeCapture();
  }

  if (!state.config) {
    await loadRuntimeConfig().catch(() => {});
  }

  ensurePlayContext();
  stopAllPlayback();
  const cfg = state.config;
  const engine = cfg?.resolvedEngine || 'browser';

  if (cfg?.sttProvider === 'local' && !cfg.localSttAvailable) {
    state.wakeStarting = false;
    appendMessage('system', `La reconnaissance locale n’est pas prête : ${cfg.localSttMessage || 'configurez whisper.cpp dans .env'}`);
    setMode('idle', 'Configurez whisper.cpp puis redémarrez Atlas.');
    if (state.handsFreeEnabled) await startWakeCapture();
  } else if (usesLocalSpeechRecognition()) {
    await startPipelineVadSession({ initialText });
  } else if (engine === 'gemini-live') {
    await startGeminiLiveSession({ initialText });
  } else if (engine === 'pipeline' && (cfg?.hasGroqKey || cfg?.hasGeminiKey || cfg?.hasOpenAiKey)) {
    await startPipelineVadSession({ initialText });
  } else {
    // Use browser speech whenever server-side transcription is not configured.
    startBrowserSpeechSession({ initialText });
  }
}

function stopVoiceSession({ resumeHandsFree = true } = {}) {
  state.sessionActive = false;
  clearTimeout(conversationInactivityTimer);
  conversationInactivityTimer = 0;
  state.wakeStarting = false;
  state.vadRecording = false;
  state.vadBuffers = [];
  if (state.liveWs) {
    try {
      if (state.liveWs.readyState === WebSocket.OPEN) {
        state.liveWs.send(JSON.stringify({ type: 'audio_end' }));
      }
      state.liveWs.close();
    } catch {
      // ignore
    }
    state.liveWs = null;
  }
  if (state.speechRec) {
    try {
      state.speechRec.abort();
    } catch {
      // ignore
    }
    state.speechRec = null;
  }
  stopMicCapture();
  stopAllPlayback();
  setMode(
    'idle',
    state.handsFreeEnabled
      ? 'Micro en veille — seuls les mots d’activation réactivent Atlas.'
      : 'Cliquez sur l’holoforme, puis parlez à Atlas.'
  );
  if (resumeHandsFree && state.handsFreeEnabled && !state.sleeping) {
    setTimeout(() => {
      if (state.handsFreeEnabled && !state.sessionActive) startWakeCapture();
    }, 350);
  }
}

async function sendTextTurn(text, { fromVoice = false } = {}) {
  const clean = text.trim();
  if (!clean) return;
  if (fromVoice) resetConversationInactivityTimer();
  if (await handleStandbyRequest(clean)) return;

  const explicitAvatar = detectExplicitAvatarRequest(clean);
  if (explicitAvatar) {
    showHoloformStage(explicitAvatar.mode, { ...explicitAvatar, manual: true });
  }

  // If Gemini Live socket is already open, inject text right into the live conversation
  if (state.liveWs && state.liveWs.readyState === WebSocket.OPEN) {
    appendMessage('user', clean);
    pushHistory('user', clean);
    state.liveWs.send(JSON.stringify({ type: 'text', text: clean }));
    return;
  }

  appendMessage('user', clean);
  pushHistory('user', clean);
  setMode('thinking', 'Analyse en cours...');

  try {
    const res = await fetch('/api/pipeline/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: clean,
        history: state.history.slice(0, -1),
        withTts: !state.mutedOutput,
        location: state.deviceLocation,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error('Le traitement a échoué. Vérifiez les réglages avancés ou réessayez.');
    if (data.sleepRequested) {
      await enterStandbyMode();
      return;
    }

    if (data.toolsUsed?.length) {
      for (const t of data.toolsUsed) {
        appendMessage('tool', `Outil ${t.name} → ${JSON.stringify(t.result)}`);
      }
    }
    if (data.avatarState?.mode) {
      showHoloformStage(data.avatarState.mode, data.avatarState);
    }

    if (data.reply) {
      appendMessage('atlas', data.reply);
      pushHistory('assistant', data.reply);
      if (!state.mutedOutput) {
        if (data.ttsAudioBase64) {
          await playBase64Audio(data.ttsAudioBase64, data.ttsMimeType || 'audio/mpeg');
        } else {
          await speakBrowser(data.reply);
        }
      }
    }

  } catch (err) {
    appendMessage('system', err.message);
  }

  if (!fromVoice) {
    setMode(state.sessionActive ? 'listening' : 'idle', state.sessionActive ? 'À l’écoute' : 'Prêt');
  }
}

function renderCodeMessage(role, text, filesChanged = []) {
  if (!els.codeMessages) return;
  if (els.codeMessages.querySelector('.code-empty')) els.codeMessages.replaceChildren();

  const message = document.createElement('article');
  message.className = `code-message ${role}`;
  const label = document.createElement('div');
  label.className = 'code-message-label';
  label.textContent = role === 'user' ? 'Vous' : role === 'assistant' ? 'Atlas · local' : 'Système';
  const content = document.createElement('div');
  content.className = 'code-message-content';
  content.textContent = text;
  message.append(label, content);

  if (filesChanged.length) {
    const files = document.createElement('div');
    files.className = 'code-message-files';
    files.textContent = `Fichiers modifiés : ${filesChanged.join(', ')}`;
    message.appendChild(files);
  }
  els.codeMessages.appendChild(message);
  els.codeMessages.scrollTop = els.codeMessages.scrollHeight;
}

async function refreshCodeContext() {
  els.codeStatus.textContent = 'Vérification du moteur IA…';
  els.codeScriptStatus.textContent = 'Chargement…';
  try {
    const [statusResponse, scriptsResponse] = await Promise.all([
      fetch('/api/code/status'),
      fetch('/api/code/scripts'),
    ]);
    const status = await statusResponse.json();
    const scripts = await scriptsResponse.json();
    if (!statusResponse.ok) throw new Error(status.error || 'Statut du modèle indisponible.');
    if (!scriptsResponse.ok) throw new Error(scripts.error || 'Scripts du projet indisponibles.');

    els.codeWorkspaceLabel.textContent = `Projet autorisé : ${status.workspace.name} · ${status.workspace.root}`;
    els.codeStatus.textContent = status.cloudAvailable
      ? `API cloud (${status.model}) prête · Ollama (${status.localModel || 'qwen2.5-coder:3b'}) en secours.`
      : status.ollamaAvailable
        ? `Mode local de secours : ${status.localModel || status.model} est prêt.`
        : `Aucune API cloud configurée et modèle local ${status.localModel || status.model} indisponible.`;

    els.codeScripts.replaceChildren();
    if (!scripts.scripts.length) {
      els.codeScriptStatus.textContent = 'Aucun script trouvé';
      return;
    }
    els.codeScriptStatus.textContent = `${scripts.scripts.length} script(s) · confirmation requise`;
    for (const script of scripts.scripts) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-script-button';
      button.textContent = `npm run ${script.name}`;
      button.title = script.command;
      button.addEventListener('click', () => runProjectScriptWithApproval(button, script));
      els.codeScripts.appendChild(button);
    }
  } catch (error) {
    els.codeStatus.textContent = error.message;
    els.codeScriptStatus.textContent = 'Scripts indisponibles';
  }
}

async function submitCodeRequest(event) {
  event.preventDefault();
  const prompt = els.codePrompt.value.trim();
  if (!prompt) return;

  const history = codeHistory.slice(-8);
  codeHistory.push({ role: 'user', content: prompt });
  renderCodeMessage('user', prompt);
  els.codePrompt.value = '';
  els.btnCodeSubmit.disabled = true;
  els.codeStatus.textContent = 'Analyse en cours…';

  try {
    const response = await fetch('/api/code/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, history }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'L’assistant de code a échoué.');
    renderCodeMessage('assistant', data.reply, data.filesChanged || []);
    codeHistory.push({ role: 'assistant', content: data.reply });
    els.codeStatus.textContent = data.localOnly
      ? 'Réponse produite en mode secours local (Ollama).'
      : `Réponse produite via API (${data.model || 'cloud'}).`;
  } catch (error) {
    renderCodeMessage('system', error.message);
    els.codeStatus.textContent = error.message;
  } finally {
    els.btnCodeSubmit.disabled = false;
    els.codePrompt.focus();
  }
}

async function runProjectScriptWithApproval(button, script) {
  button.disabled = true;
  try {
    const prepareResponse = await fetch('/api/code/scripts/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: script.name }),
    });
    const prepared = await prepareResponse.json();
    if (!prepareResponse.ok) throw new Error(prepared.error || 'Impossible de préparer le script.');

    const approved = window.confirm(
      `Autoriser cette commande pour le projet local ?\n\n${prepared.command}\n${prepared.script}\n\nUn script de projet peut modifier des fichiers ou accéder au réseau. Il ne sera lancé que si tu confirmes.`
    );
    if (!approved) return;

    els.codeScriptStatus.textContent = `Exécution de ${prepared.command}…`;
    const runResponse = await fetch('/api/code/scripts/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId: prepared.approvalId }),
    });
    const result = await runResponse.json();
    if (!runResponse.ok) throw new Error(result.error || 'La commande n’a pas pu démarrer.');
    const outcome = result.timedOut
      ? 'Arrêtée après deux minutes.'
      : `Terminée avec le code de sortie ${result.exitCode}.`;
    const output = result.output || '(aucune sortie)';
    renderCodeMessage('system', `${result.command} — ${outcome}\n\n${output}${result.truncated ? '\n[Sortie tronquée]' : ''}`);
    codeHistory.push({
      role: 'user',
      content: `Résultat local de ${result.command} (${outcome}):\n${output.slice(-5000)}`,
    });
    els.codeScriptStatus.textContent = outcome;
  } catch (error) {
    renderCodeMessage('system', error.message);
    els.codeScriptStatus.textContent = 'Échec de la commande';
  } finally {
    button.disabled = false;
  }
}

function clearMediaPreview() {
  if (mediaObjectUrl) URL.revokeObjectURL(mediaObjectUrl);
  mediaObjectUrl = null;
  selectedMediaFile = null;
  els.mediaPreview.replaceChildren(els.mediaEmpty);
  els.mediaEmpty.classList.remove('hidden');
  els.mediaAnalysisControls.classList.add('hidden');
  els.mediaAnalysisResult.classList.add('hidden');
  els.mediaAnalysisResult.textContent = '';
}

function displayYouTubeMedia(embedUrl) {
  let url;
  try {
    url = new URL(embedUrl);
  } catch {
    els.mediaStatus.textContent = 'Adresse vidéo invalide.';
    return;
  }
  if (url.origin !== 'https://www.youtube-nocookie.com' || !/^\/embed\/[a-zA-Z0-9_-]{11}$/.test(url.pathname)) {
    els.mediaStatus.textContent = 'Seules les vidéos YouTube validées peuvent être affichées.';
    return;
  }
  clearMediaPreview();
  const frame = document.createElement('iframe');
  frame.className = 'media-frame youtube-frame';
  frame.title = 'Vidéo YouTube';
  frame.src = url.href;
  frame.allow = 'accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share';
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  els.mediaPreview.replaceChildren(frame);
  els.mediaStatus.textContent = 'Vidéo YouTube affichée; le lecteur se connecte au site YouTube.';
}

function normalizeYouTubeEmbedUrl(input) {
  const url = new URL(input);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'].includes(host)) {
    throw new Error('Collez un lien HTTPS provenant de YouTube.');
  }
  const segments = url.pathname.split('/').filter(Boolean);
  const videoId = host.endsWith('youtu.be')
    ? segments[0]
    : url.pathname === '/watch'
      ? url.searchParams.get('v')
      : ['embed', 'shorts', 'live'].includes(segments[0])
        ? segments[1]
        : '';
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Le lien ne contient pas d’identifiant de vidéo YouTube reconnu.');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}`;
}

function showMediaFile(file) {
  if (!file) return;
  if (file.size > 500 * 1024 * 1024) {
    els.mediaStatus.textContent = 'Le fichier dépasse la limite d’affichage de 500 Mo.';
    return;
  }
  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/');
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isImage && !isVideo && !isPdf) {
    els.mediaStatus.textContent = 'Format non pris en charge. Choisissez une image, un PDF ou une vidéo.';
    return;
  }
  clearMediaPreview();
  selectedMediaFile = file;
  mediaObjectUrl = URL.createObjectURL(file);
  let preview;
  if (isImage) {
    preview = document.createElement('img');
    preview.className = 'media-image';
    preview.alt = file.name;
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= 10 * 1024 * 1024) {
      els.mediaAnalysisControls.classList.remove('hidden');
    }
  } else if (isVideo) {
    preview = document.createElement('video');
    preview.className = 'media-video';
    preview.controls = true;
    preview.playsInline = true;
    preview.preload = 'metadata';
  } else {
    preview = document.createElement('iframe');
    preview.className = 'media-frame pdf-frame';
    preview.title = `Aperçu PDF : ${file.name}`;
  }
  preview.src = mediaObjectUrl;
  els.mediaPreview.replaceChildren(preview);
  els.mediaStatus.textContent = `${file.name} · affiché localement${isImage && file.size > 10 * 1024 * 1024 ? ' · trop volumineux pour l’analyse locale' : ''}.`;
}

function encodeFileAsBase64(file) {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  });
}

async function analyzeCurrentImage() {
  if (!selectedMediaFile) return;
  if (selectedMediaFile.size > 10 * 1024 * 1024) {
    els.mediaStatus.textContent = 'L’analyse locale accepte les images de 10 Mo maximum.';
    return;
  }
  els.btnAnalyzeMedia.disabled = true;
  els.mediaAnalysisResult.classList.remove('hidden');
  els.mediaAnalysisResult.textContent = 'Analyse en cours…';
  try {
    const imageBase64 = await encodeFileAsBase64(selectedMediaFile);
    const result = await requestToolApi('/api/media/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64,
        mimeType: selectedMediaFile.type,
        question: els.mediaQuestion.value.trim(),
      }),
    });
    els.mediaAnalysisResult.textContent = result.answer;
    els.mediaStatus.textContent = result.localOnly
      ? `Analyse locale de secours terminée · ${result.model}.`
      : `Analyse API terminée · ${result.model}.`;
  } catch (error) {
    els.mediaAnalysisResult.textContent = '';
    els.mediaAnalysisResult.classList.add('hidden');
    els.mediaStatus.textContent = `Analyse indisponible : ${error.message}`;
  } finally {
    els.btnAnalyzeMedia.disabled = false;
  }
}

function openMediaFromTools() {
  els.toolsModal.classList.add('hidden');
  stopToolsWindowTimers();
  showMediaStage();
}

function openDocumentsModal() {
  els.toolsModal.classList.add('hidden');
  stopToolsWindowTimers();
  showMediaStage();
  els.documentsModal.classList.remove('hidden');
  updateDocumentEditor();
}

function closeDocumentsModal() {
  els.documentsModal.classList.add('hidden');
  scheduleDashboardStandby();
}

const COGNITIVE_MAP_MODE_CONTENT = {
  mind: {
    ideaLabel: 'Quelle idée veux-tu explorer ?',
    ideaPlaceholder: 'Ex. Créer un service de livraison locale pour les commerces de Brazzaville…',
    contextLabel: 'Contexte complémentaire (facultatif)',
    contextPlaceholder: 'Ajoute des thèmes, contraintes ou éléments déjà envisagés…',
  },
  knowledge: {
    ideaLabel: 'Quel sujet ou ensemble de connaissances relier ?',
    ideaPlaceholder: 'Ex. Relier mon projet de boutique, ses partenaires et les événements à venir…',
    contextLabel: 'Faits, personnes, projets et événements à relier (facultatif)',
    contextPlaceholder: 'Colle les informations utiles ou les faits mémorisés que tu veux faire apparaître…',
  },
  strategic: {
    ideaLabel: 'Quel objectif ou quelle décision analyser ?',
    ideaPlaceholder: 'Ex. Lancer une activité rentable à Brazzaville dans les six prochains mois…',
    contextLabel: 'Ressources, contraintes et contexte (facultatif)',
    contextPlaceholder: 'Budget, délai, compétences, obstacles connus, opportunités ou critères de réussite…',
  },
  project: {
    ideaLabel: 'Quel projet veux-tu cartographier ?',
    ideaPlaceholder: 'Ex. Atlas : architecture, modules, tâches prioritaires et avancement…',
    contextLabel: 'Architecture, modules, dépendances et tâches (facultatif)',
    contextPlaceholder: 'Colle une description du projet, un README, une arborescence ou un état des tâches…',
  },
};

const COGNITIVE_NODE_TYPE_LABELS = {
  root: 'Sujet',
  theme: 'Thème',
  detail: 'Détail',
  person: 'Personne',
  project: 'Projet',
  event: 'Événement',
  knowledge: 'Connaissance',
  obstacle: 'Obstacle',
  opportunity: 'Opportunité',
  scenario: 'Scénario',
  action: 'Action',
  module: 'Module',
  task: 'Tâche',
  milestone: 'Jalon',
  risk: 'Risque',
  decision: 'Décision',
  question: 'Question',
};

const COGNITIVE_MAP_SVG_NS = 'http://www.w3.org/2000/svg';
let cognitiveMapMode = 'mind';
let cognitiveMapZoom = 1;
let cognitiveMapPanX = 0;
let cognitiveMapPanY = 0;
let cognitiveMapDimensions = null;
let cognitiveMapDragMoved = false;

function setCognitiveMapContextExpanded(expanded) {
  if (!els.cognitiveMapContextGroup || !els.btnMapToggleContext) return;
  els.cognitiveMapContextGroup.classList.toggle('hidden', !expanded);
  els.btnMapToggleContext.setAttribute('aria-expanded', String(expanded));
  els.btnMapToggleContext.textContent = expanded
    ? '− Masquer le contexte'
    : '+ Ajouter du contexte (facultatif)';
}

function setCognitiveMapEditing(editing) {
  const hasMap = Boolean(cognitiveMapDimensions);
  els.cognitiveMapModalCard?.classList.toggle('has-map', hasMap);
  els.cognitiveMapModalCard?.classList.toggle('is-editing-map', Boolean(editing));
  els.btnMapCancelEdit?.classList.toggle('hidden', !hasMap || !editing);
  if (editing) {
    els.cognitiveMapIdea?.focus();
  }
}

function setCognitiveMapInsightsOpen(open) {
  if (!els.cognitiveMapInsights || !els.btnMapToggleInsights) return;
  els.cognitiveMapInsights.classList.toggle('hidden', !open);
  els.btnMapToggleInsights.setAttribute('aria-expanded', String(open));
}

function setCognitiveMapMode(mode) {
  const content = COGNITIVE_MAP_MODE_CONTENT[mode];
  if (!content) return;
  cognitiveMapMode = mode;
  for (const button of els.cognitiveMapModes) {
    const active = button.dataset.mapMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  }
  els.cognitiveMapIdeaLabel.textContent = content.ideaLabel;
  els.cognitiveMapIdea.placeholder = content.ideaPlaceholder;
  els.cognitiveMapContextLabel.textContent = content.contextLabel;
  els.cognitiveMapContext.placeholder = content.contextPlaceholder;
  const isKnowledgeMap = mode === 'knowledge';
  els.cognitiveMapLocalContextOption.classList.toggle('hidden', !isKnowledgeMap);
  if (!isKnowledgeMap) els.cognitiveMapIncludeAtlasContext.checked = false;
  if (isKnowledgeMap) setCognitiveMapContextExpanded(true);
}

function openCognitiveMap() {
  els.cognitiveMapModal.classList.remove('hidden');
  if (cognitiveMapDimensions) {
    setCognitiveMapEditing(false);
    requestAnimationFrame(() => fitCognitiveMap());
  } else {
    setCognitiveMapEditing(true);
  }
}

function closeCognitiveMap() {
  els.cognitiveMapModal.classList.add('hidden');
  scheduleDashboardStandby();
}

function createCognitiveSvgElement(tag, attributes = {}) {
  const element = document.createElementNS(COGNITIVE_MAP_SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

function wrapCognitiveNodeLabel(label, maxLength = 24) {
  const words = String(label).split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxLength && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  if (lines.length > 2) {
    lines.length = 2;
    lines[1] = `${lines[1].slice(0, maxLength - 1)}…`;
  }
  return lines;
}

function updateCognitiveMapQuickNode(node, fallbackDescription = '') {
  const typeLabel = COGNITIVE_NODE_TYPE_LABELS[node?.type] || 'Élément';
  const label = node?.label || 'Sélectionne un nœud';
  const desc = node?.description || fallbackDescription || 'Aucun détail supplémentaire.';
  els.cognitiveMapNodeTitle.textContent = label;
  els.cognitiveMapNodeDescription.textContent = desc;
  if (els.cognitiveMapQuickType) els.cognitiveMapQuickType.textContent = typeLabel;
  if (els.cognitiveMapQuickTitle) els.cognitiveMapQuickTitle.textContent = label;
  if (els.cognitiveMapQuickDesc) els.cognitiveMapQuickDesc.textContent = desc;
}

function showCognitiveMapNode(node, group) {
  if (cognitiveMapDragMoved) return;
  els.cognitiveMapSvg.querySelectorAll('.cognitive-map-node.selected')
    .forEach((item) => item.classList.remove('selected'));
  group.classList.add('selected');
  updateCognitiveMapQuickNode(node);
}

function computeCognitiveSubtreeLayout(nodes, links, { useBilateral = true } = {}) {
  const root = nodes[0];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const childrenMap = new Map(nodes.map((node) => [node.id, []]));
  const attached = new Set([root.id]);

  // Construire l'arbre couvrant principal en conservant l'ordre des nœuds
  for (const link of links) {
    if (!nodeById.has(link.source) || !nodeById.has(link.target)) continue;
    if (attached.has(link.target)) continue;
    if (attached.has(link.source)) {
      childrenMap.get(link.source).push(link.target);
      attached.add(link.target);
    }
  }
  // Passes complémentaires si certains liens apparaissaient avant leur parent dans la liste
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let added = false;
    for (const link of links) {
      if (!nodeById.has(link.source) || !nodeById.has(link.target)) continue;
      if (attached.has(link.source) && !attached.has(link.target)) {
        childrenMap.get(link.source).push(link.target);
        attached.add(link.target);
        added = true;
      }
    }
    if (!added) break;
  }
  for (const node of nodes) {
    if (!attached.has(node.id)) {
      childrenMap.get(root.id).push(node.id);
      attached.add(node.id);
    }
  }

  const nodeWidth = 204;
  const nodeHeight = 76;
  const columnGap = 136;
  const vGap = 22;
  const branchGap = 30;

  const spanCache = new Map();
  function measureSubtreeSpan(nodeId) {
    if (spanCache.has(nodeId)) return spanCache.get(nodeId);
    const children = childrenMap.get(nodeId) || [];
    if (children.length === 0) {
      spanCache.set(nodeId, nodeHeight);
      return nodeHeight;
    }
    let total = 0;
    children.forEach((childId, idx) => {
      if (idx > 0) total += vGap;
      total += measureSubtreeSpan(childId);
    });
    const span = Math.max(nodeHeight, total);
    spanCache.set(nodeId, span);
    return span;
  }

  const rootChildren = childrenMap.get(root.id) || [];
  const rightBranches = [];
  const leftBranches = [];

  if (useBilateral && rootChildren.length >= 3) {
    let rightWeight = 0;
    let leftWeight = 0;
    const sorted = [...rootChildren].sort((a, b) => measureSubtreeSpan(b) - measureSubtreeSpan(a));
    for (const childId of sorted) {
      const w = measureSubtreeSpan(childId);
      if (rightWeight <= leftWeight) {
        rightBranches.push(childId);
        rightWeight += w + branchGap;
      } else {
        leftBranches.push(childId);
        leftWeight += w + branchGap;
      }
    }
  } else {
    rightBranches.push(...rootChildren);
  }

  const rawPositions = new Map();

  function placeSubtree(nodeId, depth, dir, topY) {
    const span = measureSubtreeSpan(nodeId);
    const x = dir * depth * (nodeWidth + columnGap);
    const y = topY + (span - nodeHeight) / 2;
    rawPositions.set(nodeId, { x, y });
    const children = childrenMap.get(nodeId) || [];
    let childY = topY;
    for (const childId of children) {
      const childSpan = measureSubtreeSpan(childId);
      placeSubtree(childId, depth + 1, dir, childY);
      childY += childSpan + vGap;
    }
  }

  function measureSideHeight(branchIds) {
    if (!branchIds.length) return nodeHeight;
    return branchIds.reduce((sum, id, idx) => sum + measureSubtreeSpan(id) + (idx > 0 ? branchGap : 0), 0);
  }

  const rightHeight = measureSideHeight(rightBranches);
  const leftHeight = measureSideHeight(leftBranches);
  const totalHeight = Math.max(nodeHeight, rightHeight, leftHeight);

  rawPositions.set(root.id, { x: 0, y: (totalHeight - nodeHeight) / 2 });

  let cursorRight = (totalHeight - rightHeight) / 2;
  for (const childId of rightBranches) {
    placeSubtree(childId, 1, 1, cursorRight);
    cursorRight += measureSubtreeSpan(childId) + branchGap;
  }

  let cursorLeft = (totalHeight - leftHeight) / 2;
  for (const childId of leftBranches) {
    placeSubtree(childId, 1, -1, cursorLeft);
    cursorLeft += measureSubtreeSpan(childId) + branchGap;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pos of rawPositions.values()) {
    minX = Math.min(minX, pos.x);
    maxX = Math.max(maxX, pos.x + nodeWidth);
    minY = Math.min(minY, pos.y);
    maxY = Math.max(maxY, pos.y + nodeHeight);
  }

  const padX = 56;
  const padY = 44;
  const positions = new Map();
  for (const [id, pos] of rawPositions) {
    positions.set(id, {
      x: pos.x - minX + padX,
      y: pos.y - minY + padY,
    });
  }

  return {
    positions,
    nodeWidth,
    nodeHeight,
    width: maxX - minX + padX * 2,
    height: maxY - minY + padY * 2,
  };
}

function renderCognitiveMap(map) {
  const nodes = map.nodes;
  const root = nodes[0];
  const { positions, nodeWidth, nodeHeight, width, height } = computeCognitiveSubtreeLayout(nodes, map.links, {
    useBilateral: true,
  });

  const svg = els.cognitiveMapSvg;
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  const defs = createCognitiveSvgElement('defs');
  const marker = createCognitiveSvgElement('marker', {
    id: 'cognitive-map-arrow',
    viewBox: '0 0 10 10',
    refX: '8',
    refY: '5',
    markerWidth: '6',
    markerHeight: '6',
    orient: 'auto-start-reverse',
  });
  marker.appendChild(createCognitiveSvgElement('path', { d: 'M 0 0 L 10 5 L 0 10 z' }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  const linksGroup = createCognitiveSvgElement('g', { class: 'cognitive-map-links' });
  for (const link of map.links) {
    const source = positions.get(link.source);
    const target = positions.get(link.target);
    if (!source || !target) continue;
    const sameColumn = Math.abs(source.x - target.x) < 12;
    let x1;
    let x2;
    let y1;
    let y2;
    let pathD;
    let labelX;
    let labelY;

    if (sameColumn) {
      const sourceIsAbove = source.y <= target.y;
      x1 = source.x + nodeWidth / 2;
      x2 = target.x + nodeWidth / 2;
      y1 = source.y + (sourceIsAbove ? nodeHeight : 0);
      y2 = target.y + (sourceIsAbove ? 0 : nodeHeight);
      const curveOffset = 38;
      pathD = `M ${x1} ${y1} C ${x1 - curveOffset} ${(y1 + y2) / 2}, ${x2 - curveOffset} ${(y1 + y2) / 2}, ${x2} ${y2}`;
      labelX = x1 - 24;
      labelY = (y1 + y2) / 2;
    } else {
      const sourceIsLeft = source.x <= target.x;
      x1 = source.x + (sourceIsLeft ? nodeWidth : 0);
      x2 = target.x + (sourceIsLeft ? 0 : nodeWidth);
      y1 = source.y + nodeHeight / 2;
      y2 = target.y + nodeHeight / 2;
      const middle = (x1 + x2) / 2;
      pathD = `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`;
      labelX = x1 * 0.42 + x2 * 0.58;
      labelY = y1 * 0.42 + y2 * 0.58 - 6;
    }

    linksGroup.appendChild(createCognitiveSvgElement('path', {
      d: pathD,
      class: `cognitive-map-link cognitive-map-link-${link.kind}`,
      'marker-end': 'url(#cognitive-map-arrow)',
    }));
    const linkLabel = createCognitiveSvgElement('text', {
      x: labelX,
      y: labelY,
      class: 'cognitive-map-link-label',
      'text-anchor': 'middle',
    });
    linkLabel.textContent = link.label;
    linksGroup.appendChild(linkLabel);
  }
  svg.appendChild(linksGroup);

  const nodesGroup = createCognitiveSvgElement('g', { class: 'cognitive-map-nodes' });
  for (const node of nodes) {
    const position = positions.get(node.id);
    const group = createCognitiveSvgElement('g', {
      class: 'cognitive-map-node',
      transform: `translate(${position.x} ${position.y})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${COGNITIVE_NODE_TYPE_LABELS[node.type]} : ${node.label}`,
      'data-node-type': node.type,
    });
    group.appendChild(createCognitiveSvgElement('rect', {
      width: nodeWidth,
      height: nodeHeight,
      rx: 12,
    }));
    const typeLabel = createCognitiveSvgElement('text', {
      x: 12,
      y: 19,
      class: 'cognitive-map-node-type',
    });
    typeLabel.textContent = COGNITIVE_NODE_TYPE_LABELS[node.type];
    group.appendChild(typeLabel);

    const nodeLabel = createCognitiveSvgElement('text', {
      x: 12,
      y: 42,
      class: 'cognitive-map-node-label',
    });
    for (const [index, line] of wrapCognitiveNodeLabel(node.label).entries()) {
      const span = createCognitiveSvgElement('tspan', {
        x: 12,
        dy: index === 0 ? 0 : 17,
      });
      span.textContent = line;
      nodeLabel.appendChild(span);
    }
    group.appendChild(nodeLabel);
    const title = createCognitiveSvgElement('title');
    title.textContent = `${node.label}${node.description ? ` — ${node.description}` : ''}`;
    group.appendChild(title);
    group.addEventListener('click', () => showCognitiveMapNode(node, group));
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        showCognitiveMapNode(node, group);
      }
    });
    nodesGroup.appendChild(group);
  }
  svg.appendChild(nodesGroup);

  els.cognitiveMapResultTitle.textContent = map.title;
  els.cognitiveMapSummary.textContent = map.summary;
  els.cognitiveMapModel.textContent = `${map.localOnly ? 'LOCAL' : map.provider.toUpperCase()} · ${map.model}`;
  els.cognitiveMapRecommendations.replaceChildren();
  for (const recommendation of map.recommendations) {
    const item = document.createElement('li');
    item.textContent = recommendation;
    els.cognitiveMapRecommendations.appendChild(item);
  }
  els.cognitiveMapQuestions.replaceChildren();
  for (const question of map.questions) {
    const item = document.createElement('li');
    item.textContent = question;
    els.cognitiveMapQuestions.appendChild(item);
  }
  els.cognitiveMapQuestionsSection.classList.toggle('hidden', map.questions.length === 0);
  els.cognitiveMapOutput.classList.remove('hidden', 'is-revealing');
  void els.cognitiveMapOutput.offsetWidth;
  els.cognitiveMapOutput.classList.add('is-revealing');
  updateCognitiveMapQuickNode(root, map.summary);
  nodesGroup.querySelector('.cognitive-map-node')?.classList.add('selected');
  cognitiveMapDimensions = { width, height };
  setCognitiveMapInsightsOpen(false);
  setCognitiveMapEditing(false);
  requestAnimationFrame(() => fitCognitiveMap());
}

function updateCognitiveMapZoom() {
  if (!cognitiveMapDimensions) return;
  els.cognitiveMapSvg.style.width = `${cognitiveMapDimensions.width}px`;
  els.cognitiveMapSvg.style.height = `${cognitiveMapDimensions.height}px`;
  els.cognitiveMapSvg.style.transform = `translate3d(${Math.round(cognitiveMapPanX)}px, ${Math.round(cognitiveMapPanY)}px, 0) scale(${cognitiveMapZoom})`;
  if (els.cognitiveMapZoomValue) {
    els.cognitiveMapZoomValue.textContent = `${Math.round(cognitiveMapZoom * 100)}%`;
  }
}

function clampCognitiveMapPan() {
  if (!cognitiveMapDimensions || !els.cognitiveMapCanvas) return;
  const viewW = els.cognitiveMapCanvas.clientWidth || 600;
  const viewH = els.cognitiveMapCanvas.clientHeight || 400;
  const scaledW = cognitiveMapDimensions.width * cognitiveMapZoom;
  const scaledH = cognitiveMapDimensions.height * cognitiveMapZoom;
  const pad = 100;
  const minX = Math.min(viewW - scaledW - 24, viewW / 2 - scaledW + pad);
  const maxX = Math.max(24, viewW / 2 - pad);
  const minY = Math.min(viewH - scaledH - 24, viewH / 2 - scaledH + pad);
  const maxY = Math.max(24, viewH / 2 - pad);
  cognitiveMapPanX = Math.max(minX, Math.min(maxX, cognitiveMapPanX));
  cognitiveMapPanY = Math.max(minY, Math.min(maxY, cognitiveMapPanY));
}

function panCognitiveMap(dx, dy) {
  if (!cognitiveMapDimensions) return;
  cognitiveMapPanX += dx;
  cognitiveMapPanY += dy;
  clampCognitiveMapPan();
  updateCognitiveMapZoom();
}

function zoomCognitiveMapAt(nextZoom, clientX = null, clientY = null) {
  if (!cognitiveMapDimensions || !els.cognitiveMapCanvas) return;
  const clamped = Math.max(0.22, Math.min(2.5, nextZoom));
  const rect = els.cognitiveMapCanvas.getBoundingClientRect();
  const anchorX = clientX === null ? rect.width / 2 : clientX - rect.left;
  const anchorY = clientY === null ? rect.height / 2 : clientY - rect.top;
  const worldX = (anchorX - cognitiveMapPanX) / cognitiveMapZoom;
  const worldY = (anchorY - cognitiveMapPanY) / cognitiveMapZoom;
  cognitiveMapZoom = clamped;
  cognitiveMapPanX = anchorX - worldX * cognitiveMapZoom;
  cognitiveMapPanY = anchorY - worldY * cognitiveMapZoom;
  clampCognitiveMapPan();
  updateCognitiveMapZoom();
}

function zoomCognitiveMap(delta) {
  zoomCognitiveMapAt(cognitiveMapZoom + delta);
}

function fitCognitiveMap() {
  if (!cognitiveMapDimensions || !els.cognitiveMapCanvas) return;
  const viewW = Math.max(320, els.cognitiveMapCanvas.clientWidth);
  const viewH = Math.max(280, els.cognitiveMapCanvas.clientHeight);
  const availableW = Math.max(240, viewW - 64);
  const availableH = Math.max(200, viewH - 96);
  const scaleX = availableW / cognitiveMapDimensions.width;
  const scaleY = availableH / cognitiveMapDimensions.height;
  cognitiveMapZoom = Math.max(0.22, Math.min(1.08, Math.min(scaleX, scaleY)));
  cognitiveMapPanX = (viewW - cognitiveMapDimensions.width * cognitiveMapZoom) / 2;
  cognitiveMapPanY = Math.max(24, (viewH - cognitiveMapDimensions.height * cognitiveMapZoom - 34) / 2);
  updateCognitiveMapZoom();
}

let cognitiveMapLoadingTimer = 0;

function setCognitiveMapLoadingState(loading) {
  clearInterval(cognitiveMapLoadingTimer);
  cognitiveMapLoadingTimer = 0;
  const btn = els.btnGenerateCognitiveMap;
  if (btn) {
    btn.disabled = loading;
    btn.classList.toggle('is-loading', loading);
    const spinner = btn.querySelector('.btn-spinner');
    const label = btn.querySelector('.btn-label');
    if (spinner) spinner.classList.toggle('hidden', !loading);
    if (label) label.textContent = loading ? 'Analyse en cours…' : 'Analyser et cartographier';
  }
  els.cognitiveMapLoading?.classList.toggle('hidden', !loading);
  if (loading) {
    const phases = [
      'Analyse structurelle du sujet…',
      'Identification des thèmes et connexions…',
      'Organisation du graphe bilatéral…',
      'Finalisation des pistes d’exploration…',
    ];
    const startedAt = Date.now();
    if (els.cognitiveMapLoadingPhase) els.cognitiveMapLoadingPhase.textContent = phases[0];
    if (els.cognitiveMapLoadingElapsed) els.cognitiveMapLoadingElapsed.textContent = '0.0 s';
    cognitiveMapLoadingTimer = window.setInterval(() => {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      if (els.cognitiveMapLoadingElapsed) {
        els.cognitiveMapLoadingElapsed.textContent = `${elapsedSec.toFixed(1)} s`;
      }
      if (els.cognitiveMapLoadingPhase) {
        const phaseIndex = elapsedSec < 2.2 ? 0 : elapsedSec < 5.2 ? 1 : elapsedSec < 8.5 ? 2 : 3;
        els.cognitiveMapLoadingPhase.textContent = phases[phaseIndex];
      }
    }, 100);
  }
}

async function submitCognitiveMap(event) {
  event.preventDefault();
  const idea = els.cognitiveMapIdea.value.trim();
  if (!idea) {
    els.cognitiveMapStatus.textContent = 'Décris d’abord le sujet à cartographier.';
    els.cognitiveMapIdea?.focus();
    return;
  }
  if (els.btnGenerateCognitiveMap) {
    els.btnGenerateCognitiveMap.classList.remove('is-clicked');
    void els.btnGenerateCognitiveMap.offsetWidth;
    els.btnGenerateCognitiveMap.classList.add('is-clicked');
  }
  setCognitiveMapLoadingState(true);
  els.cognitiveMapStatus.textContent = 'Atlas analyse le sujet et construit la carte…';
  els.cognitiveMapOutput.classList.add('hidden');
  try {
    const map = await requestToolApi('/api/cognitive-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: cognitiveMapMode,
        idea,
        context: els.cognitiveMapContext.value.trim(),
        includeAtlasContext: cognitiveMapMode === 'knowledge' && els.cognitiveMapIncludeAtlasContext.checked,
      }),
    });
    setCognitiveMapLoadingState(false);
    renderCognitiveMap(map);
    els.cognitiveMapStatus.textContent = map.localOnly
      ? `Carte créée localement avec ${map.model}.`
      : `Carte créée avec ${map.provider} (${map.model}).`;
  } catch (error) {
    setCognitiveMapLoadingState(false);
    els.cognitiveMapStatus.textContent = `Analyse indisponible : ${error.message}`;
  }
}

function updateDocumentEditor() {
  const isWord = els.documentKind.value === 'word';
  els.wordEditor.classList.toggle('hidden', !isWord);
  els.excelEditor.classList.toggle('hidden', isWord);
  els.btnGenerateDocumentDraft.textContent = isWord ? 'Générer le brouillon Word' : 'Générer le tableau Excel';
  els.btnExportDocument.textContent = isWord ? 'Télécharger le Word' : 'Télécharger l’Excel';
}

async function generateDocumentDraft() {
  const kind = els.documentKind.value;
  const prompt = els.documentPrompt.value.trim();
  if (!prompt) {
    els.documentsStatus.textContent = 'Décris d’abord ce que doit contenir le document.';
    return;
  }
  els.btnGenerateDocumentDraft.disabled = true;
  els.documentsStatus.textContent = 'Génération en cours…';
  try {
    const draft = await requestToolApi('/api/documents/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, prompt }),
    });
    if (kind === 'word') {
      els.documentContent.value = draft.content;
    } else {
      els.documentRows.value = draft.rows.map((row) => row.map((cell) => String(cell).replace(/[\t\r\n]/g, ' ')).join('\t')).join('\n');
      if (draft.sheetName && els.documentTitle.value === 'Document Atlas') {
        els.documentTitle.value = draft.sheetName;
      }
    }
    els.documentsStatus.textContent = draft.localOnly
      ? `Brouillon créé en mode secours local avec ${draft.model}. Relisez-le avant export.`
      : `Brouillon créé via API (${draft.model}). Relisez-le avant export.`;
  } catch (error) {
    els.documentsStatus.textContent = `Génération indisponible : ${error.message}`;
  } finally {
    els.btnGenerateDocumentDraft.disabled = false;
  }
}

async function exportDocument(event) {
  event.preventDefault();
  const kind = els.documentKind.value;
  const title = els.documentTitle.value.trim();
  let body;
  if (kind === 'word') {
    body = { title, content: els.documentContent.value };
  } else {
    const rows = els.documentRows.value
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => line.split('\t'));
    body = { title, sheetName: title, rows };
  }
  els.documentsStatus.textContent = 'Création du fichier…';
  try {
    const response = await fetch(`/api/documents/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `Erreur serveur (${response.status}).`);
    }
    const file = await response.blob();
    const downloadUrl = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `${title.replace(/[<>:"/\\|?*]+/g, '-').trim() || 'atlas'}.${kind === 'word' ? 'docx' : 'xlsx'}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    els.documentsStatus.textContent = 'Fichier créé localement et téléchargé.';
  } catch (error) {
    els.documentsStatus.textContent = `Export impossible : ${error.message}`;
  }
}

async function convertDocumentFile() {
  const file = els.documentConvertFile.files?.[0];
  if (!file) {
    els.documentConvertStatus.textContent = 'Choisis un fichier à convertir.';
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    els.documentConvertStatus.textContent = 'Le fichier dépasse la limite de 10 Mo.';
    return;
  }

  const conversion = els.documentConversion.value;
  const extension = conversion === 'pdf-to-word' ? 'docx' : 'pdf';
  els.btnConvertDocument.disabled = true;
  els.documentConvertStatus.textContent = 'Conversion locale en cours…';
  try {
    const response = await fetch(`/api/documents/convert/${encodeURIComponent(conversion)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `Erreur serveur (${response.status}).`);
    }

    const downloadUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]+/g, '-').trim() || 'atlas';
    link.href = downloadUrl;
    link.download = `${baseName}.${extension}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    els.documentConvertStatus.textContent = 'Conversion terminée. Le fichier converti a été téléchargé.';
  } catch (error) {
    els.documentConvertStatus.textContent = `Conversion impossible : ${error.message}`;
  } finally {
    els.btnConvertDocument.disabled = false;
  }
}

function formatToolTime(milliseconds, roundUp = false) {
  const totalSeconds = Math.max(0, (roundUp ? Math.ceil : Math.floor)(milliseconds / 1000));
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

function formatStopwatchTime(milliseconds) {
  const centiseconds = Math.floor(Math.max(0, milliseconds) / 10);
  const hours = String(Math.floor(centiseconds / 360000)).padStart(2, '0');
  const minutes = String(Math.floor((centiseconds % 360000) / 6000)).padStart(2, '0');
  const seconds = String(Math.floor((centiseconds % 6000) / 100)).padStart(2, '0');
  const hundredths = String(centiseconds % 100).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}.${hundredths}`;
}

async function requestToolApi(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Erreur serveur (${response.status}).`);
  return data;
}

function renderActiveTimers(timers) {
  const activeIds = new Set(timers.map((timer) => timer.id));
  for (const [id, row] of timerRowElements) {
    if (!activeIds.has(id)) {
      row.remove();
      timerRowElements.delete(id);
    }
  }

  if (!timers.length) {
    els.timerList.textContent = 'Aucun minuteur actif.';
    els.timerHeroDisplay.textContent = '--:--:--';
    els.timerHeroCaption.textContent = 'PRÊT';
    return;
  }
  const nextTimer = timers[0];
  els.timerHeroDisplay.textContent = formatToolTime(nextTimer.remainingMs, true);
  els.timerHeroCaption.textContent = timers.length > 1
    ? `${timers.length} MINUTEURS ACTIFS`
    : 'TEMPS RESTANT';
  if (els.timerList.textContent === 'Aucun minuteur actif.') els.timerList.textContent = '';

  for (const timer of timers) {
    let row = timerRowElements.get(timer.id);
    if (!row) {
      row = document.createElement('div');
      row.className = 'timer-row';
      row.dataset.timerId = timer.id;
      const label = document.createElement('span');
      label.className = 'timer-row-label';
      const countdown = document.createElement('span');
      countdown.className = 'timer-row-time';
      const cancel = document.createElement('button');
      cancel.className = 'btn-danger-outline';
      cancel.type = 'button';
      cancel.textContent = 'ANNULER';
      cancel.setAttribute('aria-label', `Annuler le minuteur ${timer.label}`);
      cancel.addEventListener('click', () => cancelActiveTimer(timer.id));
      row.append(label, countdown, cancel);
      timerRowElements.set(timer.id, row);
    }
    row.querySelector('.timer-row-label').textContent = timer.label;
    row.querySelector('.timer-row-time').textContent = formatToolTime(
      timer.remainingMs,
      true,
    );
    if (row.parentElement !== els.timerList) els.timerList.append(row);
  }
}

function renderStopwatchDisplay() {
  const elapsed = stopwatchSnapshot.elapsedMs
    + (stopwatchSnapshot.running ? Math.max(0, performance.now() - stopwatchSnapshot.receivedAt) : 0);
  els.stopwatchDisplay.textContent = formatStopwatchTime(elapsed);
}

async function refreshToolsState() {
  try {
    const [timerData, stopwatch] = await Promise.all([
      requestToolApi('/api/timers'),
      requestToolApi('/api/stopwatch'),
    ]);
    renderActiveTimers(timerData.timers || []);
    stopwatchSnapshot = {
      elapsedMs: stopwatch.elapsedMs,
      running: stopwatch.running,
      receivedAt: performance.now(),
    };
    renderStopwatchDisplay();
    els.stopwatchStatus.textContent = stopwatch.running ? 'En marche' : 'En pause';
  } catch (error) {
    els.timerStatus.textContent = `Outils indisponibles : ${error.message}`;
    els.stopwatchStatus.textContent = 'État du chronomètre indisponible.';
  }
}

function stopToolsWindowTimers() {
  clearInterval(toolsRefreshTimer);
  clearInterval(stopwatchPaintTimer);
  clearTimeout(toolsAutoCloseTimer);
  toolsRefreshTimer = 0;
  stopwatchPaintTimer = 0;
  toolsAutoCloseTimer = 0;
}

function resetToolsAutoClose() {
  clearTimeout(toolsAutoCloseTimer);
  toolsAutoCloseTimer = 0;
  if (
    els.toolsModal.classList.contains('hidden')
    || state.recordingStarting
    || state.mediaRecorder?.state === 'recording'
    || state.closeToolsAfterRecording
  ) return;
  toolsAutoCloseTimer = window.setTimeout(closeToolsModal, 5 * 60 * 1000);
}

function secureRandomIndex(maxExclusive) {
  const cryptoApi = window.crypto;
  if (!cryptoApi?.getRandomValues || !Number.isInteger(maxExclusive) || maxExclusive < 1) {
    throw new Error('Le générateur aléatoire sécurisé est indisponible.');
  }
  const range = 0x100000000;
  const limit = Math.floor(range / maxExclusive) * maxExclusive;
  const sample = new Uint32Array(1);
  do {
    cryptoApi.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % maxExclusive;
}

const DIE_PIPS_BY_VALUE = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

// Euler angles that bring each face straight toward the camera (+Z)
const DIE_REST_ROTATION = {
  1: { x: -12, y: 14 },
  2: { x: -10, y: -90 },
  3: { x: -90, y: 12 },
  4: { x: 90, y: -12 },
  5: { x: -10, y: 90 },
  6: { x: -12, y: 180 },
};

let currentDieRot = { x: -12, y: 14, z: 0 };
let currentCoinAngle = 0;

function ensureDieCubeBuilt() {
  if (!els.dieVisual || els.dieVisual.dataset.built === '1') return;
  const faces = [];
  for (let faceVal = 1; faceVal <= 6; faceVal += 1) {
    const faceEl = document.createElement('div');
    faceEl.className = `die-face die-face-${faceVal}`;
    const visible = new Set(DIE_PIPS_BY_VALUE[faceVal]);
    for (let i = 0; i < 9; i += 1) {
      const pip = document.createElement('span');
      pip.className = 'die-pip';
      if (visible.has(i)) pip.classList.add('is-visible');
      faceEl.appendChild(pip);
    }
    faces.push(faceEl);
  }
  els.dieVisual.replaceChildren(...faces);
  els.dieVisual.dataset.built = '1';
}

function renderDieFace(value) {
  ensureDieCubeBuilt();
  const rest = DIE_REST_ROTATION[value] || DIE_REST_ROTATION[1];
  currentDieRot = { x: rest.x, y: rest.y, z: 0 };
  if (els.dieVisual) {
    els.dieVisual.style.transform = `translate3d(0px, 0px, 0px) rotateX(${rest.x}deg) rotateY(${rest.y}deg) rotateZ(0deg)`;
    els.dieVisual.dataset.value = String(value);
  }
  const shadow = document.getElementById('dieShadow');
  if (shadow) {
    shadow.style.transform = 'translateX(-50%) scale(1)';
    shadow.style.opacity = '0.72';
  }
}

function animateDieThrow(targetValue) {
  ensureDieCubeBuilt();
  const shadow = document.getElementById('dieShadow');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    renderDieFace(targetValue);
    return Promise.resolve();
  }

  const startRot = { ...currentDieRot };
  const targetRest = DIE_REST_ROTATION[targetValue] || DIE_REST_ROTATION[1];
  const endRot = {
    x: targetRest.x + (3 + secureRandomIndex(2)) * 360,
    y: targetRest.y + (3 + secureRandomIndex(2)) * 360,
    z: (2 + secureRandomIndex(2)) * 360,
  };
  const throwDirX = secureRandomIndex(2) === 0 ? -1 : 1;
  const durationMs = 1900;

  return new Promise((resolve) => {
    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const easeOut = 1 - Math.pow(1 - t, 3);

      // Multi-bounce vertical arc
      let lift = 0;
      if (t < 0.48) {
        const u = t / 0.48;
        lift = Math.sin(u * Math.PI) * 58;
      } else if (t < 0.78) {
        const u = (t - 0.48) / 0.30;
        lift = Math.sin(u * Math.PI) * 22;
      } else if (t < 0.93) {
        const u = (t - 0.78) / 0.15;
        lift = Math.sin(u * Math.PI) * 7;
      }

      const tx = Math.sin(t * Math.PI) * 24 * throwDirX * (1 - t);
      const tz = Math.sin(t * Math.PI) * 34;
      const rx = startRot.x + (endRot.x - startRot.x) * easeOut;
      const ry = startRot.y + (endRot.y - startRot.y) * easeOut;
      const rz = startRot.z + (endRot.z - startRot.z) * easeOut;

      els.dieVisual.style.transform =
        `translate3d(${tx.toFixed(1)}px, ${(-lift).toFixed(1)}px, ${tz.toFixed(1)}px) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotateZ(${rz.toFixed(1)}deg)`;

      if (shadow) {
        const heightNorm = Math.min(1, lift / 58);
        const sScale = 1 - heightNorm * 0.45;
        const sOp = 0.75 - heightNorm * 0.45;
        shadow.style.transform = `translateX(calc(-50% + ${tx.toFixed(1)}px)) scale(${sScale.toFixed(2)})`;
        shadow.style.opacity = sOp.toFixed(2);
      }

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        renderDieFace(targetValue);
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}

async function rollDie(requestedValue) {
  if (els.btnRollDie.disabled) return;
  els.btnRollDie.disabled = true;
  try {
    const value = requestedValue === undefined ? secureRandomIndex(6) + 1 : requestedValue;
    if (!Number.isInteger(value) || value < 1 || value > 6) {
      throw new Error('Le résultat du dé doit être compris entre 1 et 6.');
    }
    els.dieStatus.textContent = 'Lancer du dé en 3D…';
    els.dieResult.textContent = '…';
    await animateDieThrow(value);
    els.dieResult.textContent = `Résultat : ${value}`;
    els.dieStatus.textContent = 'Lancer terminé.';
    resetToolsAutoClose();
  } catch (error) {
    els.dieStatus.textContent = `Lancer impossible : ${error.message}`;
  } finally {
    els.btnRollDie.disabled = false;
  }
}

function animateCoinToss(result) {
  const shadow = document.getElementById('coinShadow');
  const targetMod = result === 'face' ? 180 : 0;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    currentCoinAngle = targetMod;
    els.coinVisual.style.transform = `rotateX(10deg) rotateY(${targetMod}deg)`;
    return Promise.resolve();
  }

  const baseAngle = currentCoinAngle % 360;
  const deltaToTarget = ((targetMod - baseAngle) % 360 + 360) % 360;
  const fullFlips = (5 + secureRandomIndex(2)) * 360;
  const endAngle = baseAngle + fullFlips + deltaToTarget;
  const durationMs = 2050;

  return new Promise((resolve) => {
    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const easeOut = 1 - Math.pow(1 - t, 3);

      let lift = 0;
      if (t < 0.72) {
        const u = t / 0.72;
        lift = Math.sin(u * Math.PI) * 64;
      } else if (t < 0.92) {
        const u = (t - 0.72) / 0.20;
        lift = Math.sin(u * Math.PI) * 14;
      }

      const ry = baseAngle + (endAngle - baseAngle) * easeOut;
      const rx = 10 + Math.sin(t * Math.PI * 5) * 18 * (1 - t);
      const rz = Math.sin(t * Math.PI * 3) * 14 * (1 - t);
      const tz = Math.sin(t * Math.PI) * 42;
      const sheenX = `${Math.sin(t * Math.PI * 6) * 45}%`;

      els.coinVisual.style.setProperty('--coin-sheen-x', sheenX);
      els.coinVisual.style.transform =
        `translate3d(0px, ${(-lift).toFixed(1)}px, ${tz.toFixed(1)}px) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotateZ(${rz.toFixed(1)}deg)`;

      if (shadow) {
        const heightNorm = Math.min(1, lift / 64);
        const sScale = 1 - heightNorm * 0.45;
        const sOp = 0.75 - heightNorm * 0.45;
        shadow.style.transform = `translateX(-50%) scale(${sScale.toFixed(2)})`;
        shadow.style.opacity = sOp.toFixed(2);
      }

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        currentCoinAngle = targetMod;
        els.coinVisual.style.setProperty('--coin-sheen-x', '-22%');
        els.coinVisual.style.transform = `rotateX(10deg) rotateY(${targetMod}deg)`;
        if (shadow) {
          shadow.style.transform = 'translateX(-50%) scale(1)';
          shadow.style.opacity = '0.72';
        }
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}

async function flipCoin(requestedResult) {
  if (els.btnFlipCoin.disabled) return;
  els.btnFlipCoin.disabled = true;
  try {
    const result = requestedResult === undefined
      ? (secureRandomIndex(2) === 0 ? 'pile' : 'face')
      : requestedResult;
    if (!['pile', 'face'].includes(result)) {
      throw new Error('Le résultat doit être pile ou face.');
    }
    els.coinStatus.textContent = 'La pièce sculptée tournoie en 3D…';
    els.coinResult.textContent = '…';
    await animateCoinToss(result);
    els.coinVisual.dataset.result = result;
    els.coinVisual.style.setProperty('--coin-rest-angle', result === 'face' ? '180deg' : '0deg');
    const label = result === 'pile' ? 'Pile' : 'Face';
    els.coinResult.textContent = label;
    els.coinStatus.textContent = 'Lancer terminé.';
    resetToolsAutoClose();
  } catch (error) {
    els.coinStatus.textContent = `Lancer impossible : ${error.message}`;
  } finally {
    els.btnFlipCoin.disabled = false;
  }
}

function openToolsModal(section = 'all') {
  if (!els.toolsModal) return;
  const sections = {
    all: ['MENU ATLAS', 'Accès direct aux outils, modules et jeux'],
    games: ['JEUX ATLAS', 'Échecs · dames · morpion · Puissance 4 · bataille navale · démineur'],
    timer: ['MINUTEUR', 'Compte à rebours en direct · fermeture manuelle ou automatique'],
    stopwatch: ['CHRONOMÈTRE', 'Temps écoulé au centième · basé sur une horloge monotone'],
    calculator: ['CALCULATRICE', 'Calcul sécurisé · résultat affiché dans cette fenêtre'],
    recorder: ['ENREGISTREUR VOCAL', 'Audio enregistré localement · le microphone démarre après votre clic'],
    code: ['ATELIER DE CODE', 'Analyse IA du workspace · modifications explicites uniquement'],
    'cognitive-map': ['CARTOGRAPHIE COGNITIVE', 'Cartes mentales · connaissances · stratégies · projets'],
    security: ['CENTRE DE SÉCURITÉ', 'Permissions par machine · journal d’activité SHA-256'],
    dice: ['DÉ À 6 FACES', 'Lancer animé · résultat aléatoire sécurisé de 1 à 6'],
    coin: ['PILE OU FACE', 'Lancer animé · résultat aléatoire sécurisé et équiprobable'],
  };
  if (!Object.hasOwn(sections, section)) section = 'all';
  const [title, hint] = sections[section];
  els.toolsModalTitle.textContent = title;
  els.toolsModalHint.textContent = hint;
  els.toolsMenuStatus.textContent = '';
  els.toolsModal.dataset.toolSection = section;
  els.toolsModal.querySelector('.tools-grid').classList.toggle('is-focused', section !== 'all');
  els.toolsModal.classList.toggle('is-focused', section !== 'all');
  for (const card of els.toolsModal.querySelectorAll('.tool-card[data-tool-section]')) {
    card.classList.toggle('hidden', section !== 'all' && card.dataset.toolSection !== section);
  }
  for (const heading of els.toolsModal.querySelectorAll('[data-menu-group]')) {
    const showHeading = section === 'all'
      || (heading.dataset.menuGroup === 'games' ? section === 'games' : section !== 'games');
    heading.classList.toggle('hidden', !showHeading);
  }

  openDashboard();
  els.toolsModal.classList.remove('hidden');
  refreshToolsState();
  if (!toolsRefreshTimer) toolsRefreshTimer = window.setInterval(refreshToolsState, 1000);
  if (!stopwatchPaintTimer) stopwatchPaintTimer = window.setInterval(renderStopwatchDisplay, 50);
  resetToolsAutoClose();
}

function closeToolsForMenuNavigation() {
  if (state.recordingStarting || state.mediaRecorder?.state === 'recording') {
    closeToolsModal();
    return false;
  }
  closeToolsModal();
  return els.toolsModal.classList.contains('hidden');
}

async function openGameFromMenu(game) {
  if (!closeToolsForMenuNavigation()) return;
  openDashboard();
  try {
    if (game === 'chess' || game === 'checkers') {
      const gameName = game === 'chess' ? 'Échecs' : 'Dames';
      const data = await requestToolApi(`/api/${game}/new`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerColor: 'w', difficulty: 'normal' }),
      });
      const stageId = game === 'chess' ? 'chessStage' : 'checkersStage';
      const controller = game === 'chess' ? window.AtlasChess : window.AtlasCheckers;
      if (!controller) throw new Error(`L’interface ${gameName.toLowerCase()} n’est pas chargée.`);
      showStage(stageId);
      controller.openAndSync(data.state || data);
      return;
    }

    const gameOptions = {
      'tic-tac-toe': ['ticTacToeStage', window.AtlasBoardGames?.openTicTacToe],
      'connect-four': ['connectFourStage', window.AtlasBoardGames?.openConnectFour],
      battleship: ['battleshipStage', window.AtlasBoardGames?.openBattleship],
      minesweeper: ['minesweeperStage', window.AtlasBoardGames?.openMinesweeper],
    };
    const option = gameOptions[game];
    if (!option?.[1]) throw new Error('L’interface du jeu n’est pas chargée.');
    showStage(option[0]);
    await option[1](true);
  } catch (error) {
    openToolsModal('games');
    els.toolsMenuStatus.textContent = `Impossible d’ouvrir ce jeu : ${error.message}`;
  }
}

function closeToolsModal() {
  if (state.recordingStarting) {
    state.closeToolsAfterRecording = true;
    els.recorderStatus.textContent = 'Fermeture demandée — la fenêtre se fermera après la réponse du microphone.';
    return;
  }
  if (state.mediaRecorder?.state === 'recording') {
    state.closeToolsAfterRecording = true;
    els.recorderStatus.textContent = 'Arrêt et sauvegarde locale de l’enregistrement avant fermeture…';
    stopVoiceRecording();
    return;
  }
  els.toolsModal.classList.add('hidden');
  stopToolsWindowTimers();
  scheduleDashboardStandby();
}

async function startTimerFromForm(event) {
  event.preventDefault();
  const minutes = Number(els.timerMinutes.value);
  const seconds = Number(els.timerSeconds.value);
  const duration = minutes * 60 + seconds;
  if (!Number.isInteger(minutes) || !Number.isInteger(seconds)
    || minutes < 0 || minutes > 1440 || seconds < 0 || seconds > 59
    || duration <= 0 || duration > 86400) {
    els.timerStatus.textContent = 'Choisissez une durée entre 1 seconde et 24 heures.';
    return;
  }

  try {
    const timer = await requestToolApi('/api/timers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seconds: duration, label: els.timerLabel.value.trim() }),
    });
    els.timerStatus.textContent = `Minuteur « ${timer.label} » démarré.`;
    els.timerForm.reset();
    els.timerMinutes.value = '0';
    els.timerSeconds.value = '30';
    await refreshToolsState();
  } catch (error) {
    els.timerStatus.textContent = `Impossible de démarrer le minuteur : ${error.message}`;
  }
}

async function cancelActiveTimer(id) {
  try {
    const result = await requestToolApi(`/api/timers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    els.timerStatus.textContent = `Minuteur « ${result.label} » annulé.`;
    await refreshToolsState();
  } catch (error) {
    els.timerStatus.textContent = `Impossible d’annuler le minuteur : ${error.message}`;
  }
}

async function controlStopwatch(action) {
  try {
    await requestToolApi(`/api/stopwatch/${action}`, { method: 'POST' });
    await refreshToolsState();
  } catch (error) {
    els.stopwatchStatus.textContent = `Action impossible : ${error.message}`;
  }
}

async function calculateExpression(event) {
  event.preventDefault();
  const expression = els.calculatorExpression.value.trim();
  if (!expression) return;
  els.calculatorStatus.textContent = 'Calcul en cours…';
  try {
    const result = await requestToolApi('/api/calculator', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expression }),
    });
    els.calculatorResult.textContent = `Résultat : ${result.result.toLocaleString('fr-FR', { maximumFractionDigits: 12 })}`;
    els.calculatorStatus.textContent = '';
  } catch (error) {
    els.calculatorStatus.textContent = `Calcul impossible : ${error.message}`;
  }
}

function restoreHandsFreeAfterRecording() {
  const shouldResume = state.recordingResumeWake;
  state.recordingResumeWake = false;
  if (shouldResume && state.handsFreeEnabled && !state.sessionActive) {
    window.setTimeout(() => startWakeCapture(), 250);
  }
}

function finishVoiceRecording(recorder) {
  clearInterval(state.recordingTimer);
  state.recordingTimer = 0;
  state.recordingStartedAt = 0;
  els.toolsModal.classList.remove('recording-active');
  state.recordingStream?.getTracks().forEach((track) => track.stop());
  state.recordingStream = null;
  state.recordingStarting = false;
  if (state.mediaRecorder === recorder) state.mediaRecorder = null;
  els.btnStartRecording.disabled = false;
  els.btnStopRecording.disabled = true;

  if (state.recordingError) {
    els.recorderStatus.textContent = `Erreur d’enregistrement : ${state.recordingError}`;
    state.recordingError = '';
    state.recordingChunks = [];
    finishToolsAfterRecording();
    return;
  }
  const blob = new Blob(state.recordingChunks, { type: recorder.mimeType || 'audio/webm' });
  state.recordingChunks = [];
  if (!blob.size) {
    els.recorderStatus.textContent = 'Aucun son n’a été capturé.';
    finishToolsAfterRecording();
    return;
  }

  if (state.recordingUrl) URL.revokeObjectURL(state.recordingUrl);
  state.recordingUrl = URL.createObjectURL(blob);
  els.recordingPlayback.src = state.recordingUrl;
  els.recordingPlayback.classList.remove('hidden');
  els.recordingDownload.href = state.recordingUrl;
  els.recordingDownload.download = `atlas-enregistrement-${new Date().toISOString().replace(/[:.]/g, '-')}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`;
  els.recordingDownload.classList.remove('hidden');
  els.recorderStatus.textContent = 'Enregistrement terminé. Lecture ou téléchargement disponible.';
  finishToolsAfterRecording();
}

function finishToolsAfterRecording() {
  restoreHandsFreeAfterRecording();
  if (state.closeToolsAfterRecording) {
    state.closeToolsAfterRecording = false;
    closeToolsModal();
  } else {
    resetToolsAutoClose();
  }
}

async function startVoiceRecording() {
  if (state.sessionActive) {
    els.recorderStatus.textContent = 'Terminez la conversation vocale avant de démarrer un enregistrement.';
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    els.recorderStatus.textContent = 'Cet enregistreur nécessite un navigateur compatible avec le microphone et MediaRecorder.';
    return;
  }
  if (state.mediaRecorder?.state === 'recording') return;

  state.closeToolsAfterRecording = false;
  els.btnStartRecording.disabled = true;
  state.recordingStarting = true;
  clearTimeout(toolsAutoCloseTimer);
  toolsAutoCloseTimer = 0;
  els.recorderStatus.textContent = 'Demande d’accès au microphone…';
  state.recordingResumeWake = state.handsFreeEnabled && !state.sessionActive;
  state.recordingError = '';
  state.recordingChunks = [];
  if (state.recordingUrl) {
    URL.revokeObjectURL(state.recordingUrl);
    state.recordingUrl = null;
  }
  els.recordingPlayback.pause();
  els.recordingPlayback.removeAttribute('src');
  els.recordingPlayback.classList.add('hidden');
  els.recordingDownload.removeAttribute('href');
  els.recordingDownload.classList.add('hidden');
  stopWakeRecognition();
  releaseWakeCapture();

  try {
    const audio = state.selectedMicId ? { deviceId: { exact: state.selectedMicId } } : true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    state.recordingStream = stream;
    const supportedTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported?.(type));
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    state.mediaRecorder = recorder;
    state.recordingStarting = false;
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) state.recordingChunks.push(event.data);
    });
    recorder.addEventListener('error', (event) => {
      state.recordingError = event.error?.message || 'Le navigateur n’a pas pu enregistrer l’audio.';
      if (recorder.state === 'recording') recorder.stop();
    });
    recorder.addEventListener('stop', () => finishVoiceRecording(recorder), { once: true });
    recorder.start(250);
    state.recordingStartedAt = performance.now();
    els.toolsModal.classList.add('recording-active');
    els.btnStopRecording.disabled = false;
    els.recorderStatus.textContent = 'Enregistrement en cours — 00:00.';
    state.recordingTimer = window.setInterval(() => {
      const elapsedSeconds = Math.floor((performance.now() - state.recordingStartedAt) / 1000);
      els.recorderStatus.textContent = `Enregistrement en cours — ${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}.`;
    }, 500);
    if (state.closeToolsAfterRecording) stopVoiceRecording();
  } catch (error) {
    state.recordingStream?.getTracks().forEach((track) => track.stop());
    state.recordingStream = null;
    state.mediaRecorder = null;
    state.recordingStarting = false;
    state.recordingChunks = [];
    els.toolsModal.classList.remove('recording-active');
    els.btnStartRecording.disabled = false;
    els.btnStopRecording.disabled = true;
    els.recorderStatus.textContent = `Microphone indisponible : ${error.message}`;
    finishToolsAfterRecording();
  }
}

function stopVoiceRecording() {
  const recorder = state.mediaRecorder;
  if (recorder?.state === 'recording') recorder.stop();
}

// ---------------- Event Listeners ----------------

if (els.globeStage) {
  els.globeStage.addEventListener('click', () => {
    window.AtlasVisuals?.triggerReaction?.('greet');
    startVoiceSession();
  });
  els.globeStage.addEventListener('pointermove', (event) => {
    const rect = els.globeStage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    window.AtlasVisuals?.setPointer?.(nx, ny, true);
  });
  els.globeStage.addEventListener('pointerleave', () => {
    window.AtlasVisuals?.setPointer?.(0, 0, false);
  });
  els.globeStage.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      event.preventDefault();
      window.AtlasVisuals?.triggerReaction?.('greet');
      startVoiceSession();
    }
  });
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && currentAvatarImmersive) {
    applyAvatarVisualState({ mode: 'abstract', immersive: false, expression: 'neutral', manual: true });
  }
});

for (const eventName of ['pointerdown', 'focusin', 'keydown']) {
  document.addEventListener(eventName, () => {
    if (state.mode === 'idle' && !state.sessionActive && !state.wakeStarting) {
      scheduleDashboardStandby();
    }
  });
}

els.btnCode?.addEventListener('click', () => {
  if (!closeToolsForMenuNavigation()) return;
  els.codeModal.classList.remove('hidden');
  refreshCodeContext();
  els.codePrompt.focus();
});
els.btnRejectMachineAction?.addEventListener('click', () => answerMachineAction(false));
els.btnApproveMachineAction?.addEventListener('click', () => answerMachineAction(true));
els.btnCloseCode?.addEventListener('click', () => els.codeModal.classList.add('hidden'));
els.codeModal?.addEventListener('click', (event) => {
  if (event.target === els.codeModal) els.codeModal.classList.add('hidden');
});
els.btnMenu?.addEventListener('click', () => openToolsModal('all'));
els.btnCloseTools?.addEventListener('click', closeToolsModal);
els.toolsModal?.addEventListener('click', (event) => {
  const gameButton = event.target.closest('[data-open-game]');
  if (gameButton) {
    void openGameFromMenu(gameButton.dataset.openGame);
    return;
  }
  if (event.target === els.toolsModal) closeToolsModal();
});
const resetDashboardStandbyOnActivity = () => scheduleDashboardStandby();
for (const eventName of ['pointerdown', 'keydown', 'touchstart', 'wheel']) {
  document.addEventListener(eventName, resetDashboardStandbyOnActivity, { passive: true });
}
for (const eventName of ['pointerdown', 'keydown', 'input', 'change']) {
  els.toolsModal?.addEventListener(eventName, resetToolsAutoClose);
}
els.timerForm?.addEventListener('submit', startTimerFromForm);
updateTimerNotificationPermission();
els.timerNotificationButton?.addEventListener('click', async () => {
  if (!('Notification' in window)) return;
  try {
    await Notification.requestPermission();
    updateTimerNotificationPermission();
  } catch (error) {
    els.timerNotificationHint.textContent = `Impossible d’activer les notifications : ${error.message}`;
  }
});
renderDieFace(1);
els.btnRollDie?.addEventListener('click', () => { void rollDie(); });
els.btnFlipCoin?.addEventListener('click', () => { void flipCoin(); });
els.btnStartStopwatch?.addEventListener('click', () => controlStopwatch('start'));
els.btnPauseStopwatch?.addEventListener('click', () => controlStopwatch('pause'));
els.btnResetStopwatch?.addEventListener('click', () => controlStopwatch('reset'));
els.calculatorForm?.addEventListener('submit', calculateExpression);
els.btnStartRecording?.addEventListener('click', startVoiceRecording);
els.btnStopRecording?.addEventListener('click', stopVoiceRecording);
els.btnOpenMedia?.addEventListener('click', openMediaFromTools);
els.btnOpenDocuments?.addEventListener('click', openDocumentsModal);
els.btnChooseMedia?.addEventListener('click', () => els.mediaFileInput.click());
els.mediaFileInput?.addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (file) showMediaFile(file);
  event.target.value = '';
});
els.youtubeForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    displayYouTubeMedia(normalizeYouTubeEmbedUrl(els.youtubeUrl.value.trim()));
  } catch (error) {
    els.mediaStatus.textContent = error.message;
  }
});
els.btnAnalyzeMedia?.addEventListener('click', analyzeCurrentImage);
els.btnMediaDocuments?.addEventListener('click', openDocumentsModal);
els.btnMediaHoloform?.addEventListener('click', showHoloformStage);
document.getElementById('btnHome')?.addEventListener('click', () => {
  for (const modal of [
    els.toolsModal,
    els.documentsModal,
    els.cognitiveMapModal,
    els.codeModal,
    els.securityModal,
    els.settingsModal,
  ]) {
    modal?.classList.add('hidden');
  }
  showHoloformStage('abstract', { immersive: false, expression: 'neutral', manual: true });
});
document.getElementById('btnExitAmbience')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitBattleship')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitMinesweeper')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitChess')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitCheckers')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitTicTacToe')?.addEventListener('click', showHoloformStage);
document.getElementById('btnExitConnectFour')?.addEventListener('click', showHoloformStage);
els.documentKind?.addEventListener('change', updateDocumentEditor);
els.btnGenerateDocumentDraft?.addEventListener('click', generateDocumentDraft);
els.btnConvertDocument?.addEventListener('click', convertDocumentFile);
els.documentsForm?.addEventListener('submit', exportDocument);
els.btnCloseDocuments?.addEventListener('click', closeDocumentsModal);
els.documentsModal?.addEventListener('click', (event) => {
  if (event.target === els.documentsModal) closeDocumentsModal();
});
els.btnCognitiveMap?.addEventListener('click', () => {
  if (closeToolsForMenuNavigation()) openCognitiveMap();
});
els.btnCloseCognitiveMap?.addEventListener('click', closeCognitiveMap);
els.cognitiveMapModal?.addEventListener('click', (event) => {
  if (event.target === els.cognitiveMapModal) closeCognitiveMap();
});
for (const modeButton of els.cognitiveMapModes) {
  modeButton.addEventListener('click', () => setCognitiveMapMode(modeButton.dataset.mapMode));
}
els.cognitiveMapForm?.addEventListener('submit', submitCognitiveMap);
els.btnMapToggleContext?.addEventListener('click', () => {
  const expanded = els.btnMapToggleContext.getAttribute('aria-expanded') === 'true';
  setCognitiveMapContextExpanded(!expanded);
});
els.btnMapToggleForm?.addEventListener('click', () => setCognitiveMapEditing(true));
els.btnMapCancelEdit?.addEventListener('click', () => setCognitiveMapEditing(false));
els.btnMapToggleInsights?.addEventListener('click', () => {
  const open = els.btnMapToggleInsights.getAttribute('aria-expanded') === 'true';
  setCognitiveMapInsightsOpen(!open);
});
els.btnMapCloseInsights?.addEventListener('click', () => setCognitiveMapInsightsOpen(false));
els.btnMapPanLeft?.addEventListener('click', () => panCognitiveMap(180, 0));
els.btnMapPanRight?.addEventListener('click', () => panCognitiveMap(-180, 0));
els.btnMapZoomOut?.addEventListener('click', () => zoomCognitiveMap(-0.18));
els.btnMapZoomIn?.addEventListener('click', () => zoomCognitiveMap(0.18));
els.btnMapZoomReset?.addEventListener('click', fitCognitiveMap);

if (els.cognitiveMapCanvas) {
  let dragStartX = 0;
  let dragStartY = 0;
  let dragLastX = 0;
  let dragLastY = 0;
  let activePointerId = null;

  els.cognitiveMapCanvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('.cognitive-map-quick-node')) return;
    activePointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragLastX = event.clientX;
    dragLastY = event.clientY;
    cognitiveMapDragMoved = false;
    els.cognitiveMapCanvas.classList.add('is-panning');
    try { els.cognitiveMapCanvas.setPointerCapture(event.pointerId); } catch {}
  });

  els.cognitiveMapCanvas.addEventListener('pointermove', (event) => {
    if (activePointerId !== event.pointerId) return;
    const dx = event.clientX - dragLastX;
    const dy = event.clientY - dragLastY;
    dragLastX = event.clientX;
    dragLastY = event.clientY;
    if (Math.hypot(event.clientX - dragStartX, event.clientY - dragStartY) > 5) {
      cognitiveMapDragMoved = true;
    }
    panCognitiveMap(dx, dy);
  });

  const endMapPan = (event) => {
    if (activePointerId !== event.pointerId) return;
    activePointerId = null;
    els.cognitiveMapCanvas.classList.remove('is-panning');
    window.setTimeout(() => { cognitiveMapDragMoved = false; }, 0);
  };
  els.cognitiveMapCanvas.addEventListener('pointerup', endMapPan);
  els.cognitiveMapCanvas.addEventListener('pointercancel', endMapPan);

  els.cognitiveMapCanvas.addEventListener('wheel', (event) => {
    if (!cognitiveMapDimensions) return;
    event.preventDefault();
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const shiftAmount = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
      panCognitiveMap(-shiftAmount, 0);
      return;
    }
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    zoomCognitiveMapAt(cognitiveMapZoom * factor, event.clientX, event.clientY);
  }, { passive: false });

  els.cognitiveMapCanvas.addEventListener('keydown', (event) => {
    if (!cognitiveMapDimensions) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); panCognitiveMap(120, 0); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); panCognitiveMap(-120, 0); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); panCognitiveMap(0, 100); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); panCognitiveMap(0, -100); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomCognitiveMap(0.18); }
    else if (event.key === '-') { event.preventDefault(); zoomCognitiveMap(-0.18); }
    else if (event.key === '0') { event.preventDefault(); fitCognitiveMap(); }
  });
}

window.addEventListener('resize', () => {
  if (cognitiveMapDimensions && els.cognitiveMapModal && !els.cognitiveMapModal.classList.contains('hidden')) {
    fitCognitiveMap();
  }
});
window.addEventListener('beforeunload', (event) => {
  if (state.recordingStarting || state.mediaRecorder?.state === 'recording') {
    event.preventDefault();
    event.returnValue = '';
  }
  if (state.recordingUrl) URL.revokeObjectURL(state.recordingUrl);
  if (mediaObjectUrl) URL.revokeObjectURL(mediaObjectUrl);
});
els.codeForm?.addEventListener('submit', submitCodeRequest);
els.codePrompt?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    els.codeForm.requestSubmit();
  }
});

els.btnHandsFree?.addEventListener('click', () => {
  if (state.handsFreeEnabled) {
    disableHandsFree('', true);
  } else {
    enableHandsFree();
  }
});

els.btnMuteOut?.addEventListener('click', () => {
  state.mutedOutput = !state.mutedOutput;
  els.btnMuteOut.classList.toggle('muted', state.mutedOutput);
  els.btnMuteOut.setAttribute('aria-pressed', String(state.mutedOutput));
  els.btnMuteOut.title = state.mutedOutput ? 'Voix d’Atlas coupée (cliquer pour activer)' : 'Voix d’Atlas active (cliquer pour couper)';
  if (state.mutedOutput) stopAllPlayback();
});

els.btnTextChat?.addEventListener('click', () => {
  const isAlreadyOpen = els.textChatStage && !els.textChatStage.classList.contains('hidden');
  if (isAlreadyOpen) {
    showHoloformStage();
    return;
  }
  openDashboard();
  showStage('textChatStage');
  els.textChatInput?.focus();
});

els.btnExitTextChat?.addEventListener('click', () => {
  showHoloformStage();
});

els.btnClearTextChat?.addEventListener('click', () => {
  if (!els.textChatLog) return;
  els.textChatLog.innerHTML =
    '<div class="chat-bubble system"><span class="chat-bubble-meta">ATLAS · CANAL ÉCRIT</span><p>Conversation effacée. Écrivez votre demande ci-dessous.</p></div>';
});

els.textChatForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const value = String(els.textChatInput?.value || '').trim();
  if (!value) return;
  els.textChatInput.value = '';
  const lower = value.toLowerCase();
  if (/^(?:ouvre|affiche)\s+(?:les?\s+)?param[eè]tres?$/.test(lower)) {
    openSettingsFlow();
    return;
  }
  if (/^(?:ouvre|affiche)\s+(?:la\s+|le\s+)?(?:s[eé]curit[eé]|journal|audit)/.test(lower)) {
    els.securityModal?.classList.remove('hidden');
    refreshAuditLogs();
    refreshMachinesPermissions();
    return;
  }
  if (/^(?:ouvre|affiche)\s+(?:l['’]?atelier\s+de\s+)?code$/.test(lower)) {
    els.codeModal?.classList.remove('hidden');
    return;
  }
  if (els.textChatStatus) els.textChatStatus.textContent = 'Atlas traite votre message…';
  await sendTextTurn(value, { fromVoice: false });
  if (els.textChatStatus) els.textChatStatus.textContent = 'Mode clavier actif — idéal si le micro est indisponible';
});

// Settings, Security & Emergency Kill Switch
let pendingSecurityAction = 'settings';

function applyEmergencyUiState(emergency) {
  const active = Boolean(emergency?.active);
  els.emergencyBanner?.classList.toggle('hidden', !active);
  els.btnEmergencyStop?.classList.toggle('active', active);
  if (active) {
    if (els.emergencyBannerReason) {
      els.emergencyBannerReason.textContent = emergency.reason || 'Arrêt d’urgence actif : IA et actions machine bloquées.';
    }
    if (state.sessionActive) stopVoiceSession();
    if (typeof stopHandsFreeWake === 'function') {
      try { stopHandsFreeWake(); } catch {}
    }
    stopAllPlayback();
    setMode('idle', 'ARRÊT D’URGENCE ACTIF');
  } else if (state.mode === 'idle') {
    setMode('idle', 'Cliquez pour activer Atlas');
  }
}

async function refreshSecurityStatus() {
  try {
    const res = await fetch('/api/security/status');
    if (!res.ok) return;
    const data = await res.json();
    applyEmergencyUiState(data.emergency);
  } catch {
    // ignore
  }
}

async function triggerClientEmergencyStop() {
  try {
    const res = await fetch('/api/security/emergency-stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Arrêt d’urgence déclenché manuellement depuis l’interface.' }),
    });
    const data = await res.json();
    applyEmergencyUiState(data.emergency || { active: true });
    appendMessage('system', '⛔ ARRÊT D’URGENCE ACTIVÉ : toutes les sessions IA, vocales et actions machine ont été immédiatement coupées.');
  } catch {
    applyEmergencyUiState({ active: true });
  }
}

async function resumeClientEmergencyStop() {
  const res = await fetch('/api/security/emergency-resume', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Atlas-Security-Session': state.settingsSecurityToken,
    },
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 403) {
      state.settingsSecurityToken = '';
      pendingSecurityAction = 'resume';
      els.securityCodeModal.classList.remove('hidden');
      els.securityCodeInput.focus();
      return;
    }
    appendMessage('system', data.error || 'Impossible de réarmer Atlas.');
    return;
  }
  applyEmergencyUiState(data.emergency || { active: false });
  appendMessage('system', 'Atlas réarmé manuellement après arrêt d’urgence.');
}

async function refreshAuditLogs() {
  if (!els.auditLogList) return;
  try {
    const res = await fetch('/api/audit?limit=60');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erreur lecture journal.');

    if (els.auditIntegrityBadge) {
      const ok = Boolean(data.integrity?.valid);
      els.auditIntegrityBadge.textContent = ok
        ? `CHAÎNE SHA-256 INTACTE (${data.integrity?.count || 0})`
        : `ALERTE INTÉGRITÉ : ${data.integrity?.reason || 'ALTÉRÉE'}`;
      els.auditIntegrityBadge.classList.toggle('broken', !ok);
    }

    const logs = data.logs || [];
    if (!logs.length) {
      els.auditLogList.innerHTML = '<div class="hint">Aucune activité enregistrée pour le moment.</div>';
      return;
    }
    els.auditLogList.innerHTML = '';
    for (const item of logs) {
      const row = document.createElement('div');
      row.className = `audit-entry ${item.status || 'ok'}`;
      const top = document.createElement('div');
      top.className = 'audit-entry-top';
      const timeStr = new Date(item.timestamp).toLocaleTimeString('fr-FR', { hour12: false });
      top.textContent = `[${timeStr}] ${item.category.toUpperCase()} · ${item.action} · ${String(item.status || '').toUpperCase()} (${item.machineId})`;
      const details = document.createElement('div');
      details.className = 'audit-entry-details';
      details.textContent = JSON.stringify(item.details || {});
      row.appendChild(top);
      row.appendChild(details);
      els.auditLogList.appendChild(row);
    }
  } catch (err) {
    els.auditLogList.innerHTML = `<div class="hint">${err.message}</div>`;
  }
}

async function refreshMachinesPermissions() {
  if (!els.machinesList) return;
  if (!state.settingsSecurityToken) {
    els.machinesList.innerHTML = '<div class="hint">Déverrouillez avec votre code de sécurité pour gérer les permissions par machine.</div>';
    return;
  }
  try {
    const res = await fetch('/api/security/machines', {
      headers: { 'X-Atlas-Security-Session': state.settingsSecurityToken },
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 403) state.settingsSecurityToken = '';
      throw new Error(data.error || 'Accès refusé.');
    }
    const machines = data.machines || [];
    const defs = data.permissionDefinitions || [];
    els.machinesList.innerHTML = '';
    for (const m of machines) {
      const card = document.createElement('div');
      card.className = 'machine-card';
      const head = document.createElement('div');
      head.className = 'machine-card-head';
      head.textContent = `${m.label} (${m.machineId}) — IP: ${m.ip || '?'}`;
      card.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'machine-perms-grid';
      for (const def of defs) {
        const lbl = document.createElement('label');
        lbl.className = 'machine-perm-toggle';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(m.permissions?.[def.key]);
        cb.addEventListener('change', async () => {
          const updateRes = await fetch(`/api/security/machines/${encodeURIComponent(m.machineId)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Atlas-Security-Session': state.settingsSecurityToken,
            },
            body: JSON.stringify({ permissions: { [def.key]: cb.checked } }),
          });
          if (!updateRes.ok) {
            cb.checked = !cb.checked;
          } else {
            refreshAuditLogs();
          }
        });
        const span = document.createElement('span');
        span.textContent = def.label;
        lbl.appendChild(cb);
        lbl.appendChild(span);
        grid.appendChild(lbl);
      }
      card.appendChild(grid);
      els.machinesList.appendChild(card);
    }
  } catch (err) {
    els.machinesList.innerHTML = `<div class="hint">${err.message}</div>`;
  }
}

els.btnEmergencyStop?.addEventListener('click', triggerClientEmergencyStop);
els.btnEmergencyResume?.addEventListener('click', () => {
  if (!state.settingsSecurityToken) {
    pendingSecurityAction = 'resume';
    els.securityCodeModal.classList.remove('hidden');
    els.securityCodeInput.focus();
    return;
  }
  resumeClientEmergencyStop();
});
window.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'x') {
    event.preventDefault();
    triggerClientEmergencyStop();
  }
});

els.btnSecurity?.addEventListener('click', () => {
  if (!closeToolsForMenuNavigation()) return;
  els.securityModal?.classList.remove('hidden');
  refreshAuditLogs();
  refreshMachinesPermissions();
});
els.btnCloseSecurity?.addEventListener('click', () => els.securityModal?.classList.add('hidden'));
els.securityModal?.addEventListener('click', (event) => {
  if (event.target === els.securityModal) els.securityModal.classList.add('hidden');
});
els.btnRefreshAudit?.addEventListener('click', refreshAuditLogs);
els.btnUnlockMachines?.addEventListener('click', () => {
  if (state.settingsSecurityToken) {
    refreshMachinesPermissions();
    return;
  }
  pendingSecurityAction = 'security';
  els.securityCodeModal.classList.remove('hidden');
  els.securityCodeInput.focus();
});

const closeModal = () => els.settingsModal.classList.add('hidden');
const closeSecurityCodeModal = () => {
  els.securityCodeModal.classList.add('hidden');
  els.securityCodeInput.value = '';
  els.securityCodeInput.type = 'password';
  els.btnToggleSecurityCode.setAttribute('aria-pressed', 'false');
  els.btnToggleSecurityCode.setAttribute('aria-label', 'Afficher le code de sécurité');
  els.btnToggleSecurityCode.title = 'Afficher le code';
  els.securityCodeStatus.textContent = '';
};
function openSettingsFlow() {
  if (state.settingsSecurityToken) {
    els.settingsModal.classList.remove('hidden');
    void refreshOptionalComponents();
    return;
  }
  pendingSecurityAction = 'settings';
  els.securityCodeModal.classList.remove('hidden');
  els.securityCodeInput.focus();
}

let optionalComponentsTimer = 0;

function renderOptionalComponents(components = []) {
  if (!els.optionalComponentsList) return;
  els.optionalComponentsList.replaceChildren();
  if (!components.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Aucun composant optionnel disponible.';
    els.optionalComponentsList.appendChild(empty);
    return;
  }

  let hasInstalling = false;
  for (const comp of components) {
    const card = document.createElement('div');
    card.className = 'optional-component-card';

    const meta = document.createElement('div');
    meta.className = 'optional-component-meta';
    const title = document.createElement('strong');
    title.textContent = `${comp.name} (${comp.sizeHint})`;
    const desc = document.createElement('small');
    desc.textContent = comp.jobMessage || comp.description;
    meta.append(title, desc);

    const actions = document.createElement('div');
    actions.className = 'optional-component-actions';
    const badge = document.createElement('span');
    if (comp.jobStatus === 'installing') {
      hasInstalling = true;
      badge.className = 'component-badge busy';
      badge.textContent = 'INSTALLATION…';
    } else if (comp.installed) {
      badge.className = 'component-badge ok';
      badge.textContent = 'INSTALLÉ';
    } else if (comp.jobStatus === 'error') {
      badge.className = 'component-badge err';
      badge.textContent = 'ERREUR';
    } else {
      badge.className = 'component-badge';
      badge.textContent = 'OPTIONNEL';
    }
    actions.appendChild(badge);

    if (!comp.installed && comp.jobStatus !== 'installing') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-ghost compact';
      btn.textContent = comp.jobStatus === 'error' ? 'Réessayer' : 'Installer';
      btn.addEventListener('click', () => installOptionalComponent(comp.id, btn));
      actions.appendChild(btn);
    }

    card.append(meta, actions);
    els.optionalComponentsList.appendChild(card);
  }

  if (hasInstalling && !optionalComponentsTimer) {
    optionalComponentsTimer = window.setInterval(() => {
      if (els.settingsModal?.classList.contains('hidden')) {
        clearInterval(optionalComponentsTimer);
        optionalComponentsTimer = 0;
        return;
      }
      void refreshOptionalComponents();
    }, 3000);
  } else if (!hasInstalling && optionalComponentsTimer) {
    clearInterval(optionalComponentsTimer);
    optionalComponentsTimer = 0;
  }
}

async function refreshOptionalComponents() {
  try {
    const res = await fetch('/api/setup/components');
    const data = await res.json();
    if (res.ok) renderOptionalComponents(data.components || []);
  } catch {
    // ignore transient status failures
  }
}

async function installOptionalComponent(id, button) {
  if (!state.settingsSecurityToken) {
    openSettingsFlow();
    return;
  }
  button.disabled = true;
  try {
    const res = await fetch('/api/setup/components/install', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Security-Session': state.settingsSecurityToken,
      },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Installation impossible.');
    await refreshOptionalComponents();
  } catch (error) {
    button.disabled = false;
    if (els.cfgSecurityCodeStatus) els.cfgSecurityCodeStatus.textContent = error.message;
  }
}

let cachedLegalData = null;

function selectLegalTab(docId) {
  if (!cachedLegalData?.documents?.length) return;
  const doc = cachedLegalData.documents.find((d) => d.id === docId) || cachedLegalData.documents[0];
  if (!doc) return;
  for (const tab of els.legalTabs?.querySelectorAll('.legal-tab') || []) {
    const active = tab.dataset.legalId === doc.id;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  if (els.legalDocumentBody) {
    els.legalDocumentBody.textContent = doc.content || 'Document indisponible.';
    els.legalDocumentBody.scrollTop = 0;
  }
}

async function openLegalModal(initialDocId = 'cgu') {
  if (!els.legalModal) return;
  els.legalModal.classList.remove('hidden');
  if (els.legalDocumentBody) {
    els.legalDocumentBody.textContent = 'Chargement des documents légaux…';
  }
  try {
    const res = await fetch('/api/legal');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Chargement impossible.');
    cachedLegalData = data;

    if (els.legalAcceptanceMeta) {
      const acc = data.acceptance;
      els.legalAcceptanceMeta.textContent = acc?.acceptedAt
        ? `Version ${acc.version || data.version} · Accepté le ${new Date(acc.acceptedAt).toLocaleString('fr-FR')}`
        : `Version ${data.version} · En attente d’acceptation`;
    }

    if (els.legalTabs) {
      els.legalTabs.replaceChildren();
      for (const doc of data.documents || []) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'legal-tab';
        btn.role = 'tab';
        btn.dataset.legalId = doc.id;
        btn.textContent = doc.title;
        btn.addEventListener('click', () => selectLegalTab(doc.id));
        els.legalTabs.appendChild(btn);
      }
    }
    selectLegalTab(initialDocId);
  } catch (error) {
    if (els.legalDocumentBody) {
      els.legalDocumentBody.textContent = error.message;
    }
  }
}

for (const trigger of document.querySelectorAll('[data-open-legal]')) {
  trigger.addEventListener('click', () => {
    void openLegalModal(trigger.dataset.openLegal || 'cgu');
  });
}
els.btnCloseLegal?.addEventListener('click', () => els.legalModal?.classList.add('hidden'));
els.btnCloseLegalFooter?.addEventListener('click', () => els.legalModal?.classList.add('hidden'));
els.legalModal?.addEventListener('click', (event) => {
  if (event.target === els.legalModal) els.legalModal.classList.add('hidden');
});

const CREATOR_QUEST_PARAGRAPHS = [
  { text: 'À toi qui te lances dans cette aventure…', cls: 'is-opening' },
  { text: 'Je te souhaite de belles découvertes, de grandes idées et, surtout, suffisamment de patience pour supporter tes propres idées !' },
  { text: 'Inspiré de J.A.R.V.I.S., ATLAS a été conçu pour être à tes côtés et t’aider à accomplir tes plus grands rêves.' },
  { text: 'Explore, expérimente, ose. Après tout, c’est aussi pour ça que j’ai créé ATLAS.' },
  { text: 'Et souviens-toi : de grands pouvoirs impliquent de grandes responsabilités.', cls: 'is-motto' },
  { text: 'Bon voyage !', cls: 'is-farewell' },
];

function playCreatorQuestChord() {
  if (state.mutedOutput) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [146.83, 220.0, 293.66, 440.0]; // D3 - A3 - D4 - A4 (mystérieux & profond)
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.032 / (idx + 1), now + idx * 0.12 + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + 3.5);
    });
    window.setTimeout(() => ctx.close().catch(() => {}), 3800);
  } catch {
    // ignore Web Audio restrictions
  }
}

function showCreatorQuestIntro() {
  const overlay = els.creatorQuestOverlay;
  const body = els.creatorQuestBody;
  if (!overlay || !body) return Promise.resolve();

  return new Promise((resolve) => {
    let finished = false;
    let skipped = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
    const timers = [];

    const clearAllTimers = () => {
      while (timers.length) clearTimeout(timers.pop());
    };

    const revealImmediately = () => {
      clearAllTimers();
      skipped = true;
      body.replaceChildren();
      for (const item of CREATOR_QUEST_PARAGRAPHS) {
        const p = document.createElement('p');
        p.className = `creator-quest-line ${item.cls || ''}`.trim();
        p.textContent = item.text;
        body.appendChild(p);
      }
      els.creatorQuestSignature?.classList.remove('hidden');
      els.btnCreatorQuestSkip?.classList.add('hidden');
      els.btnCreatorQuestEnter?.classList.remove('hidden');
      els.btnCreatorQuestEnter?.focus();
    };

    const closeQuest = () => {
      if (finished) return;
      finished = true;
      clearAllTimers();
      overlay.classList.add('is-leaving');
      window.setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.classList.remove('is-leaving');
        window.AtlasVisuals?.triggerReaction?.('greet');
        resolve();
      }, 520);
    };

    els.btnCreatorQuestSkip?.addEventListener('click', revealImmediately, { once: true });
    els.btnCreatorQuestEnter?.addEventListener('click', closeQuest, { once: true });

    body.replaceChildren();
    els.creatorQuestSignature?.classList.add('hidden');
    els.btnCreatorQuestSkip?.classList.remove('hidden');
    els.btnCreatorQuestEnter?.classList.add('hidden');
    overlay.classList.remove('hidden', 'is-leaving');
    playCreatorQuestChord();

    if (skipped) {
      revealImmediately();
      return;
    }

    let pIndex = 0;
    const typeNextParagraph = () => {
      if (skipped || finished) return;
      if (pIndex >= CREATOR_QUEST_PARAGRAPHS.length) {
        els.creatorQuestSignature?.classList.remove('hidden');
        els.btnCreatorQuestSkip?.classList.add('hidden');
        els.btnCreatorQuestEnter?.classList.remove('hidden');
        els.btnCreatorQuestEnter?.focus();
        return;
      }

      const item = CREATOR_QUEST_PARAGRAPHS[pIndex];
      const p = document.createElement('p');
      p.className = `creator-quest-line ${item.cls || ''}`.trim();
      const textNode = document.createTextNode('');
      const cursor = document.createElement('span');
      cursor.className = 'creator-quest-cursor';
      p.append(textNode, cursor);
      body.appendChild(p);

      let charIndex = 0;
      const fullText = item.text;
      const stepChar = () => {
        if (skipped || finished) return;
        charIndex += 1;
        textNode.textContent = fullText.slice(0, charIndex);
        if (charIndex < fullText.length) {
          const ch = fullText[charIndex - 1];
          const pause = ch === '…' || ch === '!' || ch === '.' ? 180 : ch === ',' ? 80 : 22;
          timers.push(window.setTimeout(stepChar, pause));
        } else {
          cursor.remove();
          pIndex += 1;
          timers.push(window.setTimeout(typeNextParagraph, 460));
        }
      };
      timers.push(window.setTimeout(stepChar, 120));
    };

    timers.push(window.setTimeout(typeNextParagraph, 380));
  });
}

async function checkFirstRunSetup() {
  try {
    const res = await fetch('/api/setup/status');
    if (!res.ok) return;
    const status = await res.json();
    if (status.needsSetup && els.setupModal) {
      els.setupModal.classList.remove('hidden');
      els.setupSecurityCode?.focus();
    }
  } catch {
    // ignore startup probe failures
  }
}

els.setupForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = String(els.setupSecurityCode?.value || '').trim();
  const confirm = String(els.setupSecurityCodeConfirm?.value || '').trim();
  const acceptedLegal = Boolean(els.setupAcceptLegal?.checked);
  if (!acceptedLegal) {
    els.setupStatus.textContent = 'Veuillez lire et accepter les Mentions légales, les CGU et la Politique de confidentialité.';
    els.setupAcceptLegal?.focus();
    return;
  }
  if (code.length < 11) {
    els.setupStatus.textContent = 'Le code de sécurité doit contenir au moins 11 caractères.';
    return;
  }
  if (code !== confirm) {
    els.setupStatus.textContent = 'Les deux codes de sécurité ne correspondent pas.';
    return;
  }
  els.btnSetupSubmit.disabled = true;
  els.setupStatus.textContent = 'Enregistrement de votre configuration…';
  try {
    const res = await fetch('/api/setup/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userName: els.setupUserName?.value || '',
        city: els.setupCity?.value || 'Brazzaville',
        securityCode: code,
        geminiApiKey: els.setupGeminiKey?.value || '',
        groqApiKey: els.setupGroqKey?.value || '',
        acceptLegal: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Impossible d’enregistrer la configuration.');
    if (data.token) state.settingsSecurityToken = data.token;
    els.setupSecurityCode.value = '';
    els.setupSecurityCodeConfirm.value = '';
    els.setupModal.classList.add('hidden');
    await loadRuntimeConfig();
    await loadConfig().catch(() => {});
    await showCreatorQuestIntro();
    appendMessage('system', 'Configuration initiale enregistrée. Atlas est prêt.');
  } catch (error) {
    els.setupStatus.textContent = error.message;
  } finally {
    els.btnSetupSubmit.disabled = false;
  }
});

els.btnChangeSecurityCode?.addEventListener('click', async () => {
  const newCode = String(els.cfgNewSecurityCode?.value || '').trim();
  if (newCode.length < 11) {
    els.cfgSecurityCodeStatus.textContent = 'Le nouveau code doit contenir au moins 11 caractères.';
    return;
  }
  els.btnChangeSecurityCode.disabled = true;
  els.cfgSecurityCodeStatus.textContent = 'Mise à jour…';
  try {
    const res = await fetch('/api/security/change-code', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Security-Session': state.settingsSecurityToken,
      },
      body: JSON.stringify({ newSecurityCode: newCode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Mise à jour refusée.');
    els.cfgNewSecurityCode.value = '';
    els.cfgSecurityCodeStatus.textContent = 'Code de sécurité mis à jour avec succès.';
  } catch (error) {
    els.cfgSecurityCodeStatus.textContent = error.message;
  } finally {
    els.btnChangeSecurityCode.disabled = false;
  }
});

els.btnSettings?.addEventListener('click', openSettingsFlow);
els.securityCodeModal.addEventListener('click', (event) => {
  if (event.target === els.securityCodeModal) closeSecurityCodeModal();
});
els.btnCancelSecurityCode.addEventListener('click', closeSecurityCodeModal);
els.btnToggleSecurityCode.addEventListener('click', () => {
  const showCode = els.securityCodeInput.type === 'password';
  els.securityCodeInput.type = showCode ? 'text' : 'password';
  els.btnToggleSecurityCode.setAttribute('aria-pressed', String(showCode));
  els.btnToggleSecurityCode.setAttribute('aria-label', `${showCode ? 'Masquer' : 'Afficher'} le code de sécurité`);
  els.btnToggleSecurityCode.title = `${showCode ? 'Masquer' : 'Afficher'} le code`;
});
els.securityCodeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = els.securityCodeForm.querySelector('button[type="submit"]');
  button.disabled = true;
  els.securityCodeStatus.textContent = '';
  try {
    const response = await fetch('/api/security/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ securityCode: els.securityCodeInput.value }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Impossible de vérifier le code.');
    if (typeof data.token !== 'string' || !data.token) throw new Error('Réponse de sécurité invalide.');
    state.settingsSecurityToken = data.token;
    await loadConfig();
    closeSecurityCodeModal();
    if (pendingSecurityAction === 'resume') {
      await resumeClientEmergencyStop();
    } else if (pendingSecurityAction === 'security') {
      els.securityModal?.classList.remove('hidden');
      await refreshMachinesPermissions();
    } else {
      els.settingsModal.classList.remove('hidden');
      void refreshOptionalComponents();
    }
  } catch (error) {
    state.settingsSecurityToken = '';
    els.securityCodeStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
els.btnCloseSettings.addEventListener('click', closeModal);
els.btnCancelSettings.addEventListener('click', closeModal);

els.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (els.cfgMicId) {
    state.selectedMicId = els.cfgMicId.value;
    localStorage.setItem('atlas_mic_id', state.selectedMicId);
  }
  const payload = {
    userName: els.cfgUserName.value.trim(),
    city: els.cfgCity.value,
    engine: els.cfgEngine.value,
    sttProvider: els.cfgSttProvider ? els.cfgSttProvider.value : 'auto',
    llmProvider: els.cfgLlmProvider ? els.cfgLlmProvider.value : 'auto',
    geminiApiKey: els.cfgGeminiKey.value,
    geminiLiveModel: els.cfgGeminiLiveModel.value,
    geminiVoice: els.cfgGeminiVoice.value,
    groqApiKey: els.cfgGroqKey.value,
    mistralApiKey: els.cfgMistralKey ? els.cfgMistralKey.value : undefined,
    mistralModel: els.cfgMistralModel ? els.cfgMistralModel.value : undefined,
    openRouterApiKey: els.cfgOpenRouterKey ? els.cfgOpenRouterKey.value : undefined,
    openRouterModel: els.cfgOpenRouterModel ? els.cfgOpenRouterModel.value : undefined,
    openAiApiKey: els.cfgOpenAiKey ? els.cfgOpenAiKey.value : undefined,
    openAiModel: els.cfgOpenAiModel ? els.cfgOpenAiModel.value : undefined,
    anthropicApiKey: els.cfgAnthropicKey ? els.cfgAnthropicKey.value : undefined,
    anthropicModel: els.cfgAnthropicModel ? els.cfgAnthropicModel.value : undefined,
    resendApiKey: els.cfgResendKey ? els.cfgResendKey.value : undefined,
    resendFromEmail: els.cfgResendFromEmail ? els.cfgResendFromEmail.value.trim() : undefined,
    footballDataApiKey: els.cfgFootballDataKey ? els.cfgFootballDataKey.value : undefined,
    theOddsApiKey: els.cfgOddsApiKey ? els.cfgOddsApiKey.value : undefined,
    ballDontLieApiKey: els.cfgBallDontLieKey ? els.cfgBallDontLieKey.value : undefined,
    ttsVoice: els.cfgTtsVoice.value,
  };

  try {
    const response = await fetch('/api/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Atlas-Security-Session': state.settingsSecurityToken,
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const data = await response.json();
      if (response.status === 403) {
        state.settingsSecurityToken = '';
        closeModal();
        els.securityCodeModal.classList.remove('hidden');
      }
      appendMessage('system', data.error || 'La configuration n’a pas pu être enregistrée.');
      return;
    }

    await loadConfig();
  } catch (error) {
    appendMessage('system', `La configuration n’a pas pu être enregistrée : ${error.message}`);
    return;
  }

  closeModal();
  if (state.sessionActive) {
    stopVoiceSession();
  }
  appendMessage('system', 'Configuration enregistrée et appliquée.');
});

function setupPlanner() {
  document.querySelectorAll('[data-planner-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      plannerTab = tab.dataset.plannerTab;
      document.querySelectorAll('[data-planner-tab]').forEach((item) => item.classList.toggle('active', item === tab));
      els.taskForm?.classList.toggle('hidden', plannerTab !== 'tasks');
      els.eventForm?.classList.toggle('hidden', plannerTab !== 'agenda');
      refreshPlanner();
    });
  });

  els.taskForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = els.taskTitle.value.trim();
    if (!title) return;
    await fetch('/api/planner/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        dueAt: els.taskDueAt.value ? dateTimeLocalToCongoISOString(els.taskDueAt.value) : null,
        priority: els.taskPriority.value,
      }),
    });
    els.taskForm.reset();
    refreshPlanner();
  });

  const eventForm = els.eventForm;
  eventForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = document.getElementById('eventTitle').value.trim();
    const startAt = document.getElementById('eventStartAt').value;
    if (!title || !startAt) return;
    await fetch('/api/planner/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        startAt: dateTimeLocalToCongoISOString(startAt),
        endAt: document.getElementById('eventEndAt').value
          ? dateTimeLocalToCongoISOString(document.getElementById('eventEndAt').value)
          : null,
        location: document.getElementById('eventLocation').value.trim(),
      }),
    });
    eventForm.reset();
    refreshPlanner();
  });
}

// Notifier le serveur local lors de la fermeture complète de la fenêtre applicative
let sentWindowClosingBeacon = false;
function notifyWindowClosing() {
  if (sentWindowClosingBeacon) return;
  sentWindowClosingBeacon = true;
  try {
    state.eventsWs?.close();
  } catch {
    // ignore
  }
  try {
    navigator.sendBeacon?.('/api/app/window-closing');
  } catch {
    // ignore
  }
}
window.addEventListener('pagehide', notifyWindowClosing);
window.addEventListener('beforeunload', notifyWindowClosing);
window.addEventListener('pageshow', () => {
  sentWindowClosingBeacon = false;
});

// Boot
(async function init() {
  startHudClock();
  updateHandsFreeButton();
  setupPlanner();
  setupWorldScout();
  setupWorldLive();
  window.AtlasChess?.refresh();
  window.AtlasCheckers?.refresh();
  await loadRuntimeConfig().catch(() => {});
  await checkFirstRunSetup();
  await restoreHandsFreePreference();
  startDeviceWeather();
  await refreshPlanner();
  await refreshSecurityStatus();
  connectEventsSocket();
})();
