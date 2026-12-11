import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { ROOT_DIR } from './config.js';
import { recordAuditEvent } from './auditLog.js';
import { buildIsolatedEnv } from './codeSandbox.js';
import { assertNotEmergencyStopped, registerActiveChildProcess } from './emergencyStop.js';

const PROJECT_ROOT = fs.realpathSync(ROOT_DIR);
const MAX_FILE_BYTES = 20 * 1024;
const MAX_CREATE_BYTES = 100 * 1024;
const MAX_LISTED_FILES = 400;
const MAX_COMMAND_OUTPUT = 25000;
const SCRIPT_APPROVAL_TTL_MS = 60 * 1000;
const CHECK_SCRIPT_NAME = /^(?:test|build|lint|check|typecheck|format:check)(?::[a-zA-Z0-9_-]+)?$/i;
const pendingScriptApprovals = new Map();
const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.cache',
  '.venv',
  'venv',
]);
const ALLOWED_EXTENSIONS = new Set([
  '.c',
  '.cc',
  '.cpp',
  '.cs',
  '.css',
  '.dart',
  '.go',
  '.h',
  '.html',
  '.java',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.mjs',
  '.mts',
  '.php',
  '.py',
  '.rb',
  '.rs',
  '.scss',
  '.sh',
  '.sql',
  '.svelte',
  '.ts',
  '.tsx',
  '.txt',
  '.vue',
  '.xml',
  '.yaml',
  '.yml',
]);
const ALLOWED_EXTENSIONLESS = new Set(['Dockerfile', 'Makefile']);

function isExcludedPath(relativePath) {
  const parts = relativePath.split(path.sep);
  if (parts.some((part) => EXCLUDED_DIRECTORIES.has(part))) return true;
  if (parts.includes('data') && parts.includes('sandbox')) return true;
  const name = path.basename(relativePath).toLowerCase();
  return (
    name.startsWith('.env') ||
    name === '.npmrc' ||
    name === '.vault.key' ||
    (parts.includes('data') && ['config.json', 'audit.jsonl', 'permissions.json', 'emergency.json', 'finance.json'].includes(name)) ||
    name.includes('secret') ||
    name.includes('credential') ||
    /\.(?:pem|key|p12|pfx)$/i.test(name)
  );
}

function isTextProjectFile(relativePath) {
  const name = path.basename(relativePath);
  return ALLOWED_EXTENSIONS.has(path.extname(name).toLowerCase()) || ALLOWED_EXTENSIONLESS.has(name);
}

function resolveProjectPath(inputPath, { allowMissing = false } = {}) {
  const requestedPath = String(inputPath || '').trim().replace(/[\\/]+/g, path.sep);
  if (!requestedPath || path.isAbsolute(requestedPath) || /^[a-z]:/i.test(requestedPath) || requestedPath.includes('\0')) {
    throw new Error('Indique un chemin relatif au projet.');
  }

  const absolutePath = path.resolve(PROJECT_ROOT, requestedPath);
  const relativePath = path.relative(PROJECT_ROOT, absolutePath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
    throw new Error('Le chemin doit rester dans le dossier du projet.');
  }
  if (isExcludedPath(relativePath)) {
    throw new Error('Ce chemin est exclu de l’accès de l’assistant.');
  }

  let currentPath = PROJECT_ROOT;
  const parts = relativePath.split(path.sep);
  for (let index = 0; index < parts.length; index += 1) {
    currentPath = path.join(currentPath, parts[index]);
    let stats;
    try {
      stats = fs.lstatSync(currentPath);
    } catch (error) {
      if (allowMissing && error.code === 'ENOENT' && index === parts.length - 1) break;
      if (allowMissing && error.code === 'ENOENT') continue;
      throw new Error('Le fichier ou dossier demandé est introuvable.');
    }
    if (stats.isSymbolicLink()) throw new Error('Les liens symboliques sont interdits dans le workspace.');
    if (index < parts.length - 1 && !stats.isDirectory()) throw new Error('Un élément du chemin n’est pas un dossier.');
  }

  return { absolutePath, relativePath };
}

function ensureTextFile(relativePath) {
  if (!isTextProjectFile(relativePath)) {
    throw new Error('Ce type de fichier n’est pas pris en charge par l’assistant de code.');
  }
}

function redactSecrets(content) {
  return String(content)
    .replace(/\b(?:sk-[a-zA-Z0-9_-]{20,}|gsk_[a-zA-Z0-9_-]{20,}|mstrl_[a-zA-Z0-9_-]{20,}|AIza[a-zA-Z0-9_-]{30,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|xox[baprs]-[a-zA-Z0-9-]{20,})\b/g, '[SECRET MASQUÉ]')
    .replace(/((?:api[_-]?key|client[_-]?secret|password|passwd|access[_-]?token|auth[_-]?token)\s*["']?\s*[:=]\s*["'])([^"']{8,})(["'])/gi, '$1[SECRET MASQUÉ]$3');
}

function readTextFile(inputPath) {
  const { absolutePath, relativePath } = resolveProjectPath(inputPath);
  ensureTextFile(relativePath);
  const stats = fs.statSync(absolutePath);
  if (!stats.isFile()) throw new Error('Le chemin demandé n’est pas un fichier.');
  if (stats.size > MAX_FILE_BYTES) throw new Error(`Le fichier dépasse la limite de ${MAX_FILE_BYTES / 1024} Ko.`);
  const content = fs.readFileSync(absolutePath, 'utf8');
  if (content.includes('\u0000')) throw new Error('Le fichier semble être binaire.');
  return { absolutePath, relativePath, content: redactSecrets(content) };
}

export function getProjectSummary() {
  return {
    name: path.basename(PROJECT_ROOT),
    root: PROJECT_ROOT,
  };
}

export function listProjectFiles(directory = '.') {
  const { absolutePath, relativePath } =
    directory === '.' ? { absolutePath: PROJECT_ROOT, relativePath: '' } : resolveProjectPath(directory);
  if (!fs.statSync(absolutePath).isDirectory()) throw new Error('Le chemin demandé n’est pas un dossier.');

  const files = [];
  const walk = (currentDirectory, relativeDirectory) => {
    if (files.length >= MAX_LISTED_FILES) return;
    for (const entry of fs.readdirSync(currentDirectory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRECTORIES.has(entry.name) || entry.name.startsWith('.')) continue;
        walk(
          path.join(currentDirectory, entry.name),
          path.join(relativeDirectory, entry.name)
        );
      } else if (entry.isFile()) {
        const relativeFile = path.join(relativeDirectory, entry.name);
        if (!isExcludedPath(relativeFile) && isTextProjectFile(relativeFile)) {
          files.push(relativeFile.split(path.sep).join('/'));
          if (files.length >= MAX_LISTED_FILES) return;
        }
      }
    }
  };

  walk(absolutePath, relativePath);
  return { files, truncated: files.length >= MAX_LISTED_FILES };
}

export function readProjectFile(filePath) {
  const { relativePath, content } = readTextFile(filePath);
  return { path: relativePath.split(path.sep).join('/'), content };
}

export function searchProjectFiles(query, directory = '.') {
  const needle = String(query || '').trim();
  if (needle.length < 2) throw new Error('La recherche doit contenir au moins deux caractères.');
  const { files, truncated } = listProjectFiles(directory);
  const matches = [];

  for (const file of files) {
    let content;
    try {
      content = readTextFile(file).content;
    } catch (error) {
      if (error.message.includes('dépasse la limite')) continue;
      throw error;
    }
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.toLowerCase().includes(needle.toLowerCase()) && matches.length < 40) {
        matches.push({
          path: file,
          line: index + 1,
          text: line.trim().slice(0, 300),
        });
      }
    });
    if (matches.length >= 40) break;
  }

  return { matches, truncated };
}

function writeAtomically(absolutePath, content) {
  const temporaryPath = path.join(path.dirname(absolutePath), `.atlas-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temporaryPath, absolutePath);
  } catch (error) {
    try {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    } catch {
      // Preserve the original write error.
    }
    throw error;
  }
}

export function replaceProjectText(filePath, searchText, replacementText) {
  const search = String(searchText || '');
  const replacement = String(replacementText ?? '');
  if (!search) throw new Error('Le texte à remplacer ne peut pas être vide.');
  if (Buffer.byteLength(replacement, 'utf8') > MAX_FILE_BYTES) throw new Error('Le remplacement dépasse la limite autorisée.');
  if (redactSecrets(replacement) !== replacement) throw new Error('Le remplacement ressemble à un secret; écriture refusée.');

  const { absolutePath, relativePath, content } = readTextFile(filePath);
  const occurrences = content.split(search).length - 1;
  if (occurrences !== 1) {
    throw new Error(`Le texte fourni apparaît ${occurrences} fois; le fichier n’a pas été modifié. Relis le fichier et fournis un extrait unique.`);
  }

  const current = fs.readFileSync(absolutePath, 'utf8');
  if (redactSecrets(current) !== current) throw new Error('Le fichier contient une valeur qui ressemble à un secret; modification refusée.');
  const next = current.replace(search, replacement);
  resolveProjectPath(relativePath);
  writeAtomically(absolutePath, next);
  return { path: relativePath.split(path.sep).join('/'), changed: true };
}

export function createProjectFile(filePath, content) {
  const value = String(content ?? '');
  if (Buffer.byteLength(value, 'utf8') > MAX_CREATE_BYTES) throw new Error('Le nouveau fichier dépasse la limite autorisée.');
  const { absolutePath, relativePath } = resolveProjectPath(filePath, { allowMissing: true });
  ensureTextFile(relativePath);
  if (fs.existsSync(absolutePath)) throw new Error('Le fichier existe déjà; utilise une modification ciblée.');
  if (!fs.existsSync(path.dirname(absolutePath)) || !fs.statSync(path.dirname(absolutePath)).isDirectory()) {
    throw new Error('Le dossier parent doit déjà exister.');
  }
  if (redactSecrets(value) !== value) throw new Error('Le contenu ressemble à un secret; création refusée.');
  writeAtomically(absolutePath, value);
  return { path: relativePath.split(path.sep).join('/'), changed: true };
}

export function getProjectScripts() {
  const packagePath = path.join(PROJECT_ROOT, 'package.json');
  if (!fs.existsSync(packagePath)) return [];
  const packageData = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const scripts = packageData.scripts || {};
  return Object.entries(scripts)
    .filter(([name, command]) => CHECK_SCRIPT_NAME.test(name) && typeof command === 'string')
    .map(([name, command]) => ({ name, command: command.slice(0, 500) }))
    .slice(0, 20);
}

export function prepareProjectScript(scriptName) {
  const script = getProjectScripts().find((item) => item.name === scriptName);
  if (!script) throw new Error('Ce script n’existe pas dans le package.json autorisé.');
  const approvalId = randomUUID();
  pendingScriptApprovals.set(approvalId, {
    script,
    expiresAt: Date.now() + SCRIPT_APPROVAL_TTL_MS,
  });
  return {
    approvalId,
    command: `npm run ${script.name}`,
    script: script.command,
    expiresInSeconds: SCRIPT_APPROVAL_TTL_MS / 1000,
  };
}

export function runApprovedProjectScript(approvalId) {
  assertNotEmergencyStopped();
  const approval = pendingScriptApprovals.get(String(approvalId || ''));
  pendingScriptApprovals.delete(String(approvalId || ''));
  if (!approval || approval.expiresAt < Date.now()) {
    throw new Error('L’autorisation a expiré. Demande à nouveau le lancement du script.');
  }
  const currentScript = getProjectScripts().find((item) => item.name === approval.script.name);
  if (!currentScript || currentScript.command !== approval.script.command) {
    throw new Error('Le script a changé depuis la demande d’autorisation. Vérifie-le puis réessaie.');
  }

  return new Promise((resolve, reject) => {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', 'npm.cmd', 'run', approval.script.name], {
      cwd: PROJECT_ROOT,
      env: buildIsolatedEnv(),
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const unregister = registerActiveChildProcess(child);
    let output = '';
    let truncated = false;
    let timedOut = false;
    const appendOutput = (chunk) => {
      const text = chunk.toString('utf8');
      const remaining = MAX_COMMAND_OUTPUT - output.length;
      if (text.length > remaining) {
        output += text.slice(0, Math.max(0, remaining));
        truncated = true;
      } else {
        output += text;
      }
    };
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 120 * 1000);
    child.stdout.on('data', appendOutput);
    child.stderr.on('data', appendOutput);
    child.on('error', (error) => {
      clearTimeout(timeout);
      unregister();
      recordAuditEvent({
        category: 'code_sandbox',
        action: 'run_project_script',
        status: 'error',
        details: { script: approval.script.name, error: error.message },
      });
      reject(new Error(`Impossible de lancer le script : ${error.message}`));
    });
    child.on('close', (exitCode) => {
      clearTimeout(timeout);
      unregister();
      recordAuditEvent({
        category: 'code_sandbox',
        action: 'run_project_script',
        status: exitCode === 0 && !timedOut ? 'ok' : 'error',
        details: { script: approval.script.name, exitCode, timedOut },
      });
      resolve({
        command: `npm run ${approval.script.name}`,
        script: approval.script.command,
        exitCode,
        timedOut,
        truncated,
        isolatedEnv: true,
        output,
      });
    });
  });
}
