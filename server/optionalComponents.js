import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR, ensureDataDir } from './paths.js';
import { getLocalSpeechStatus } from './localSpeech.js';
import { recordAuditEvent } from './auditLog.js';

const OLLAMA_URL = 'http://127.0.0.1:11434';
const WHISPER_DIR = path.join(DATA_DIR, 'tools', 'whisper');

const installStates = new Map();

export const OPTIONAL_COMPONENT_CATALOG = [
  {
    id: 'ollama-coder',
    name: 'Ollama + Assistant Code local (qwen2.5-coder:3b)',
    description: 'Active l’atelier de code hors-ligne (~2 Go) en secours des API cloud.',
    sizeHint: '~2 Go',
  },
  {
    id: 'ollama-vision',
    name: 'Ollama Vision & Documents (qwen2.5vl:3b)',
    description: 'Active l’analyse d’images et la rédaction de documents Word/Excel hors-ligne.',
    sizeHint: '~3,2 Go',
  },
  {
    id: 'whisper-local',
    name: 'Whisper.cpp + modèle français (ggml-small.bin)',
    description: 'Active la reconnaissance vocale 100 % locale sans envoi audio vers le cloud.',
    sizeHint: '~500 Mo',
  },
];

function updateInstallState(id, patch) {
  const prev = installStates.get(id) || { status: 'idle', message: '', updatedAt: null };
  const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  installStates.set(id, next);
  return next;
}

async function queryOllamaModels() {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return { running: false, models: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    return { running: true, models };
  } catch {
    return { running: false, models: [] };
  }
}

export async function getOptionalComponentsStatus() {
  const ollama = await queryOllamaModels();
  const whisper = getLocalSpeechStatus();

  const hasModel = (prefix) => ollama.models.some((name) => name === prefix || name.startsWith(`${prefix}:`) || name.startsWith(prefix));

  return OPTIONAL_COMPONENT_CATALOG.map((item) => {
    let installed = false;
    if (item.id === 'ollama-coder') {
      installed = ollama.running && hasModel('qwen2.5-coder');
    } else if (item.id === 'ollama-vision') {
      installed = ollama.running && hasModel('qwen2.5vl');
    } else if (item.id === 'whisper-local') {
      installed = Boolean(whisper.available);
    }
    const job = installStates.get(item.id) || { status: 'idle', message: '', updatedAt: null };
    return {
      ...item,
      installed,
      ollamaRunning: ollama.running,
      jobStatus: installed && job.status !== 'installing' ? 'installed' : job.status,
      jobMessage: job.message,
      updatedAt: job.updatedAt,
    };
  });
}

function runPowerShellInstaller(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout = (stdout + chunk).slice(-4000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error((stderr || stdout || `Erreur installateur (code ${code})`).trim().slice(0, 400)));
    });
  });
}

function buildOllamaInstallScript(modelName) {
  const safeModel = modelName === 'qwen2.5vl:3b' ? 'qwen2.5vl:3b' : 'qwen2.5-coder:3b';
  return `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Find-Ollama {
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    "$env:LOCALAPPDATA\\Programs\\Ollama\\ollama.exe",
    "$env:ProgramFiles\\Ollama\\ollama.exe"
  )
  foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
  return $null
}

$ollamaExe = Find-Ollama
if (-not $ollamaExe) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    try {
      & winget install -e --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements | Out-Null
    } catch {}
    $ollamaExe = Find-Ollama
  }
}

if (-not $ollamaExe) {
  $setupPath = Join-Path $env:TEMP 'Atlas-OllamaSetup.exe'
  Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $setupPath -UseBasicParsing
  Start-Process -FilePath $setupPath -ArgumentList '/VERYSILENT','/NORESTART' -Wait
  Remove-Item $setupPath -Force -ErrorAction SilentlyContinue
  $ollamaExe = Find-Ollama
}

if (-not $ollamaExe) {
  throw 'Impossible de trouver ollama.exe après installation.'
}

try {
  Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null
} catch {
  Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden
  for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 1
    try {
      Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null
      break
    } catch {}
  }
}

& $ollamaExe pull '${safeModel}'
if ($LASTEXITCODE -ne 0) {
  throw "Échec du téléchargement du modèle ${safeModel}."
}
Write-Output "OK:${safeModel}"
`;
}

function buildWhisperInstallScript(targetDir) {
  const escapedDir = targetDir.replace(/'/g, "''");
  return `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$dir = '${escapedDir}'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

$zipPath = Join-Path $env:TEMP 'atlas-whisper-bin.zip'
Invoke-WebRequest -Uri 'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip' -OutFile $zipPath -UseBasicParsing
$extractDir = Join-Path $env:TEMP ('atlas-whisper-extract-' + [guid]::NewGuid().ToString('N'))
Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force
Get-ChildItem -Path $extractDir -Recurse -Include '*.exe','*.dll' | ForEach-Object {
  Copy-Item -Path $_.FullName -Destination (Join-Path $dir $_.Name) -Force
}
if (-not (Test-Path (Join-Path $dir 'whisper-cli.exe'))) {
  $mainExe = Get-ChildItem -Path $dir -Filter '*cli*.exe' | Select-Object -First 1
  if ($mainExe) { Copy-Item -Path $mainExe.FullName -Destination (Join-Path $dir 'whisper-cli.exe') -Force }
}
Remove-Item $zipPath,$extractDir -Recurse -Force -ErrorAction SilentlyContinue

$modelPath = Join-Path $dir 'ggml-small.bin'
if (-not (Test-Path $modelPath)) {
  Invoke-WebRequest -Uri 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin' -OutFile $modelPath -UseBasicParsing
}
if (-not (Test-Path (Join-Path $dir 'whisper-cli.exe')) -or -not (Test-Path $modelPath)) {
  throw 'Installation whisper.cpp incomplète.'
}
Write-Output 'OK:whisper-local'
`;
}

export function startOptionalComponentInstall(componentId, { machineId = 'local' } = {}) {
  const entry = OPTIONAL_COMPONENT_CATALOG.find((item) => item.id === componentId);
  if (!entry) {
    throw new Error('Composant optionnel inconnu.');
  }

  const current = installStates.get(componentId);
  if (current?.status === 'installing') {
    return { started: false, alreadyRunning: true, state: current };
  }

  const state = updateInstallState(componentId, {
    status: 'installing',
    message: `Téléchargement et installation de ${entry.name} en cours…`,
  });

  recordAuditEvent({
    category: 'setup',
    action: 'optional_component_install_started',
    status: 'ok',
    machineId,
    details: { componentId },
  });

  (async () => {
    try {
      if (componentId === 'ollama-coder') {
        await runPowerShellInstaller(buildOllamaInstallScript('qwen2.5-coder:3b'));
      } else if (componentId === 'ollama-vision') {
        await runPowerShellInstaller(buildOllamaInstallScript('qwen2.5vl:3b'));
      } else if (componentId === 'whisper-local') {
        ensureDataDir(WHISPER_DIR);
        await runPowerShellInstaller(buildWhisperInstallScript(WHISPER_DIR));
        const exePath = path.join(WHISPER_DIR, 'whisper-cli.exe');
        const modelPath = path.join(WHISPER_DIR, 'ggml-small.bin');
        if (fs.existsSync(exePath) && fs.existsSync(modelPath)) {
          process.env.ATLAS_WHISPER_CPP_PATH = exePath;
          process.env.ATLAS_WHISPER_MODEL_PATH = modelPath;
        }
      }
      updateInstallState(componentId, {
        status: 'installed',
        message: `${entry.name} installé et prêt.`,
      });
      recordAuditEvent({
        category: 'setup',
        action: 'optional_component_installed',
        status: 'ok',
        machineId,
        details: { componentId },
      });
    } catch (err) {
      updateInstallState(componentId, {
        status: 'error',
        message: err.message || 'Échec de l’installation.',
      });
      recordAuditEvent({
        category: 'setup',
        action: 'optional_component_failed',
        status: 'error',
        machineId,
        details: { componentId, error: err.message },
      });
    }
  })();

  return { started: true, state };
}

