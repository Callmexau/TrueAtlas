import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, ROOT_DIR } from './paths.js';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 100_000;
const TRANSCRIPTION_TIMEOUT_MS = 120_000;

function configuredPaths(env = process.env) {
  let executable = String(env.ATLAS_WHISPER_CPP_PATH || '').trim();
  let model = String(env.ATLAS_WHISPER_MODEL_PATH || '').trim();
  // Auto-detect optional component downloaded into DATA_DIR/tools/whisper when env vars are unset
  if (!executable && !model) {
    const autoExe = path.join(DATA_DIR, 'tools', 'whisper', 'whisper-cli.exe');
    const autoModel = path.join(DATA_DIR, 'tools', 'whisper', 'ggml-small.bin');
    if (isFile(autoExe) && isFile(autoModel)) {
      return { executable: autoExe, model: autoModel };
    }
  }
  return {
    executable: executable ? path.resolve(ROOT_DIR, executable) : '',
    model: model ? path.resolve(ROOT_DIR, model) : '',
  };
}

function isFile(filePath) {
  try {
    return Boolean(filePath && fs.statSync(filePath).isFile());
  } catch {
    return false;
  }
}

export function getLocalSpeechStatus(env = process.env) {
  const paths = configuredPaths(env);
  const executableExists = isFile(paths.executable);
  const modelExists = isFile(paths.model);
  let message = '';

  if (!paths.executable) {
    message = 'Chemin de whisper-cli.exe non configuré.';
  } else if (!executableExists) {
    message = 'whisper-cli.exe est introuvable au chemin configuré.';
  } else if (!paths.model) {
    message = 'Chemin du modèle Whisper non configuré.';
  } else if (!modelExists) {
    message = 'Le modèle Whisper est introuvable au chemin configuré.';
  }

  return {
    available: executableExists && modelExists,
    message,
  };
}

function runWhisper(executable, model, audioPath, { spawnImpl = spawn, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Transcription locale interrompue.'));
      return;
    }

    const childEnv = { PATH: process.env.PATH || '' };
    for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
      if (process.env[key]) childEnv[key] = process.env[key];
    }

    const child = spawnImpl(executable, [
      '-m', model,
      '-f', audioPath,
      '-l', 'fr',
      '-nt',
      '-np',
    ], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timeout;

    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(result);
    };

    const abort = () => {
      child.kill();
      finish(new Error('Transcription locale interrompue.'));
    };

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > MAX_OUTPUT_CHARS) {
        child.kill();
        finish(new Error('La sortie de whisper.cpp dépasse la limite autorisée.'));
      }
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 16_000) stderr += chunk.toString().slice(0, 16_000 - stderr.length);
    });
    child.once('error', (error) => {
      finish(new Error(`Impossible de lancer whisper.cpp : ${error.message}`));
    });
    child.once('close', (code) => {
      if (code !== 0) {
        finish(new Error(`whisper.cpp a échoué (${code}): ${stderr.trim().slice(-2000) || 'aucun détail fourni'}`));
        return;
      }
      finish(null, stdout.trim());
    });

    timeout = setTimeout(() => {
      child.kill();
      finish(new Error('La transcription locale a dépassé le délai maximal de 120 secondes.'));
    }, TRANSCRIPTION_TIMEOUT_MS);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function transcribeLocalAudio(audioBuffer, mimeType = 'audio/wav', options = {}) {
  const paths = options.executable && options.model
    ? { executable: options.executable, model: options.model }
    : configuredPaths(options.env);

  const status = getLocalSpeechStatus({
    ATLAS_WHISPER_CPP_PATH: paths.executable,
    ATLAS_WHISPER_MODEL_PATH: paths.model,
  });
  if (!status.available) {
    throw new Error(`Reconnaissance locale indisponible : ${status.message}`);
  }
  if (mimeType !== 'audio/wav' || audioBuffer.length < 44
    || audioBuffer.toString('ascii', 0, 4) !== 'RIFF'
    || audioBuffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('La reconnaissance locale accepte uniquement un fichier audio WAV valide.');
  }
  if (audioBuffer.length > MAX_AUDIO_BYTES) {
    throw new Error('Le fichier audio dépasse la limite de 10 Mio pour la transcription locale.');
  }

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'atlas-speech-'));
  const audioPath = path.join(tempDir, 'utterance.wav');
  try {
    await fs.promises.writeFile(audioPath, audioBuffer, { mode: 0o600 });
    return await runWhisper(paths.executable, paths.model, audioPath, options);
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}

export function resolveSpeechProvider(provider, localAvailable) {
  if (provider === 'local' || provider === 'cloud') return provider;
  return localAvailable ? 'local' : 'cloud';
}
