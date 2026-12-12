import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { decryptSecret, encryptSecret, isEncryptedSecret } from './securityPrivacy.js';
import { getLocalSpeechStatus } from './localSpeech.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

const DEFAULT_CONFIG = {
  engine: 'auto', // 'auto' | 'gemini-live' | 'pipeline' | 'browser'
  sttProvider: process.env.ATLAS_STT_PROVIDER || 'auto', // 'auto' | 'local' | 'cloud'
  llmProvider: 'auto', // 'auto' | 'groq' | 'mistral' | 'gemini' | 'openrouter' | 'openai' | 'anthropic'
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiLiveModel: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
  geminiTextModel: process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash',
  geminiVoice: 'Charon',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: 'openai/gpt-oss-120b',
  mistralApiKey: process.env.MISTRAL_API_KEY || '',
  mistralModel: process.env.MISTRAL_MODEL || 'mistral-small-latest',
  openRouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openRouterModel: process.env.OPENROUTER_MODEL || 'openrouter/free',
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  openAiModel: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
  resendApiKey: process.env.RESEND_API_KEY || '',
  resendFromEmail: process.env.RESEND_FROM_EMAIL || '',
  footballDataApiKey: process.env.FOOTBALL_DATA_API_KEY || '',
  theOddsApiKey: process.env.THE_ODDS_API_KEY || '',
  ballDontLieApiKey: process.env.BALLDONTLIE_API_KEY || '',
  ttsVoice: 'fr-FR-HenriNeural',
  userName: '',
  city: 'Brazzaville',
};

const ENCRYPTED_KEY_FIELDS = [
  'geminiApiKey',
  'groqApiKey',
  'mistralApiKey',
  'openRouterApiKey',
  'openAiApiKey',
  'anthropicApiKey',
  'resendApiKey',
  'footballDataApiKey',
  'theOddsApiKey',
  'ballDontLieApiKey',
];

export function loadConfig() {
  ensureDataDir();
  let saved = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch {
      saved = {};
    }
  }
  const merged = { ...DEFAULT_CONFIG, ...saved };
  if (!['auto', 'local', 'cloud'].includes(merged.sttProvider)) {
    merged.sttProvider = 'auto';
  }
  for (const keyField of ENCRYPTED_KEY_FIELDS) {
    if (merged[keyField]) {
      merged[keyField] = decryptSecret(merged[keyField]);
    }
  }
  if (merged.userName === 'Commandant' || merged.userName === 'Monsieur') {
    merged.userName = '';
  }
  // Migrate deprecated model defaults if still saved
  if (merged.groqModel === 'llama-3.3-70b-versatile') {
    merged.groqModel = 'openai/gpt-oss-120b';
  }
  if (merged.geminiTextModel === 'gemini-2.5-flash') {
    merged.geminiTextModel = 'gemini-3.5-flash';
  }
  if (merged.openRouterModel === 'meta-llama/llama-3.3-70b-instruct:free') {
    merged.openRouterModel = 'openrouter/free';
  }
  // Env vars take precedence only when saved value is empty
  if (!merged.geminiApiKey && process.env.GEMINI_API_KEY) merged.geminiApiKey = process.env.GEMINI_API_KEY;
  if (!merged.groqApiKey && process.env.GROQ_API_KEY) merged.groqApiKey = process.env.GROQ_API_KEY;
  if (!merged.mistralApiKey && process.env.MISTRAL_API_KEY) merged.mistralApiKey = process.env.MISTRAL_API_KEY;
  if (!merged.openRouterApiKey && process.env.OPENROUTER_API_KEY) merged.openRouterApiKey = process.env.OPENROUTER_API_KEY;
  if (!merged.openAiApiKey && process.env.OPENAI_API_KEY) merged.openAiApiKey = process.env.OPENAI_API_KEY;
  if (!merged.anthropicApiKey && process.env.ANTHROPIC_API_KEY) merged.anthropicApiKey = process.env.ANTHROPIC_API_KEY;
  if (!merged.resendApiKey && process.env.RESEND_API_KEY) merged.resendApiKey = process.env.RESEND_API_KEY;
  if (!merged.resendFromEmail && process.env.RESEND_FROM_EMAIL) merged.resendFromEmail = process.env.RESEND_FROM_EMAIL;
  if (!merged.footballDataApiKey && process.env.FOOTBALL_DATA_API_KEY) merged.footballDataApiKey = process.env.FOOTBALL_DATA_API_KEY;
  if (!merged.theOddsApiKey && process.env.THE_ODDS_API_KEY) merged.theOddsApiKey = process.env.THE_ODDS_API_KEY;
  if (!merged.ballDontLieApiKey && process.env.BALLDONTLIE_API_KEY) merged.ballDontLieApiKey = process.env.BALLDONTLIE_API_KEY;
  return merged;
}

export function saveConfig(patch) {
  ensureDataDir();
  const current = loadConfig();
  const allowedKeys = [
    'engine',
    'sttProvider',
    'llmProvider',
    'geminiApiKey',
    'geminiLiveModel',
    'geminiTextModel',
    'geminiVoice',
    'groqApiKey',
    'groqModel',
    'mistralApiKey',
    'mistralModel',
    'openRouterApiKey',
    'openRouterModel',
    'openAiApiKey',
    'openAiModel',
    'anthropicApiKey',
    'anthropicModel',
    'resendApiKey',
    'resendFromEmail',
    'footballDataApiKey',
    'theOddsApiKey',
    'ballDontLieApiKey',
    'ttsVoice',
    'userName',
    'city',
  ];

  for (const key of allowedKeys) {
    if (patch[key] !== undefined) {
      if (key === 'sttProvider' && !['auto', 'local', 'cloud'].includes(patch[key])) {
        continue;
      }
      // Avoid overwriting a real key with a masked placeholder or blank unless explicitly cleared
      if (key.endsWith('ApiKey') && typeof patch[key] === 'string' && patch[key].includes('•••')) {
        continue;
      }
      current[key] = typeof patch[key] === 'string' ? patch[key].trim() : patch[key];
    }
  }

  const toPersist = { ...current };
  for (const keyField of ENCRYPTED_KEY_FIELDS) {
    toPersist[keyField] = toPersist[keyField] ? encryptSecret(toPersist[keyField]) : '';
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(toPersist, null, 2), { encoding: 'utf8', mode: 0o600 });
  return current;
}

export function ensureConfigSecretsEncrypted() {
  if (!fs.existsSync(CONFIG_PATH)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const needsMigration = ENCRYPTED_KEY_FIELDS.some(
      (field) => typeof raw[field] === 'string' && raw[field].trim() && !isEncryptedSecret(raw[field].trim())
    );
    if (!needsMigration) return false;
    saveConfig({});
    return true;
  } catch {
    return false;
  }
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function getPublicConfig() {
  const cfg = loadConfig();
  const localSpeech = getLocalSpeechStatus();
  return {
    serverVersion: '1.2.0',
    engine: cfg.engine,
    sttProvider: cfg.sttProvider,
    localSttAvailable: localSpeech.available,
    localSttMessage: localSpeech.message,
    llmProvider: cfg.llmProvider,
    resolvedEngine: resolveEngine(cfg),
    hasGeminiKey: Boolean(cfg.geminiApiKey),
    geminiKeyPreview: maskKey(cfg.geminiApiKey),
    geminiLiveModel: cfg.geminiLiveModel,
    geminiTextModel: cfg.geminiTextModel,
    geminiVoice: cfg.geminiVoice,
    hasGroqKey: Boolean(cfg.groqApiKey),
    groqKeyPreview: maskKey(cfg.groqApiKey),
    groqModel: cfg.groqModel,
    hasMistralKey: Boolean(cfg.mistralApiKey),
    mistralKeyPreview: maskKey(cfg.mistralApiKey),
    mistralModel: cfg.mistralModel,
    hasOpenRouterKey: Boolean(cfg.openRouterApiKey),
    openRouterKeyPreview: maskKey(cfg.openRouterApiKey),
    openRouterModel: cfg.openRouterModel,
    hasOpenAiKey: Boolean(cfg.openAiApiKey),
    openAiKeyPreview: maskKey(cfg.openAiApiKey),
    openAiModel: cfg.openAiModel,
    hasAnthropicKey: Boolean(cfg.anthropicApiKey),
    anthropicKeyPreview: maskKey(cfg.anthropicApiKey),
    anthropicModel: cfg.anthropicModel,
    hasResendKey: Boolean(cfg.resendApiKey),
    resendKeyPreview: maskKey(cfg.resendApiKey),
    resendFromEmail: cfg.resendFromEmail,
    hasFootballDataKey: Boolean(cfg.footballDataApiKey),
    footballDataKeyPreview: maskKey(cfg.footballDataApiKey),
    hasOddsApiKey: Boolean(cfg.theOddsApiKey),
    oddsApiKeyPreview: maskKey(cfg.theOddsApiKey),
    hasBallDontLieKey: Boolean(cfg.ballDontLieApiKey),
    ballDontLieKeyPreview: maskKey(cfg.ballDontLieApiKey),
    ttsVoice: cfg.ttsVoice,
    userName: cfg.userName,
    city: cfg.city,
  };
}

export function getRuntimeCapabilities() {
  const cfg = loadConfig();
  const localSpeech = getLocalSpeechStatus();
  return {
    serverVersion: '1.2.0',
    engine: cfg.engine,
    sttProvider: cfg.sttProvider,
    localSttAvailable: localSpeech.available,
    localSttMessage: localSpeech.message,
    llmProvider: cfg.llmProvider,
    resolvedEngine: resolveEngine(cfg),
    hasGeminiKey: Boolean(cfg.geminiApiKey),
    geminiLiveModel: cfg.geminiLiveModel,
    geminiTextModel: cfg.geminiTextModel,
    geminiVoice: cfg.geminiVoice,
    hasGroqKey: Boolean(cfg.groqApiKey),
    groqModel: cfg.groqModel,
    hasMistralKey: Boolean(cfg.mistralApiKey),
    mistralModel: cfg.mistralModel,
    hasOpenRouterKey: Boolean(cfg.openRouterApiKey),
    openRouterModel: cfg.openRouterModel,
    hasOpenAiKey: Boolean(cfg.openAiApiKey),
    openAiModel: cfg.openAiModel,
    hasAnthropicKey: Boolean(cfg.anthropicApiKey),
    anthropicModel: cfg.anthropicModel,
    ttsVoice: cfg.ttsVoice,
    city: cfg.city,
  };
}

export function resolveEngine(cfg = loadConfig()) {
  if (cfg.engine && cfg.engine !== 'auto') {
    return cfg.engine;
  }
  if (cfg.geminiApiKey) return 'gemini-live';
  if (
    cfg.groqApiKey
    || cfg.mistralApiKey
    || cfg.openRouterApiKey
    || cfg.openAiApiKey
    || cfg.anthropicApiKey
  ) return 'pipeline';
  return 'browser';
}
