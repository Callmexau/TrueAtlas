import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { recordAuditEvent } from './auditLog.js';
import { assertNotEmergencyStopped, registerActiveChildProcess } from './emergencyStop.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SANDBOX_ROOT = path.resolve(__dirname, '../data/sandbox');
const MAX_CODE_CHARS = 8000;
const MAX_OUTPUT_CHARS = 12000;
const SANDBOX_TIMEOUT_MS = 10_000;

const SAFE_ENV_KEYS = [
  'PATH',
  'Path',
  'SystemRoot',
  'SYSTEMROOT',
  'ComSpec',
  'COMSPEC',
  'PATHEXT',
  'OS',
  'LANG',
  'LC_ALL',
  'NODE_ENV',
];

/**
 * Builds a minimal environment with all API keys, secrets, and auth tokens stripped.
 */
export function buildIsolatedEnv(tempDir = null) {
  const env = {
    ATLAS_ISOLATED_EXECUTION: '1',
  };
  for (const key of SAFE_ENV_KEYS) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key];
    }
  }
  if (tempDir) {
    env.TEMP = tempDir;
    env.TMP = tempDir;
  }
  return env;
}

/**
 * Executes a JavaScript snippet inside an isolated temporary directory using Node's --permission sandbox:
 * - FS read/write restricted strictly to the ephemeral sandbox directory
 * - No child_process, worker_threads, or native addons
 * - All API keys and environment secrets stripped
 * - 128 MB heap cap and 10s execution timeout
 */
export function runIsolatedJavaScript(code, { machineId = 'local', timeoutMs = SANDBOX_TIMEOUT_MS } = {}) {
  assertNotEmergencyStopped();

  const source = String(code || '').trim();
  if (!source) throw new Error('Code JavaScript requis.');
  if (source.length > MAX_CODE_CHARS) {
    throw new Error(`Le script dépasse la limite de ${MAX_CODE_CHARS} caractères.`);
  }

  if (!fs.existsSync(SANDBOX_ROOT)) {
    fs.mkdirSync(SANDBOX_ROOT, { recursive: true });
  }

  const runId = randomUUID();
  const runDir = path.join(SANDBOX_ROOT, runId);
  fs.mkdirSync(runDir, { recursive: true });
  const scriptPath = path.join(runDir, 'snippet.mjs');
  fs.writeFileSync(scriptPath, source, 'utf8');

  const effectiveTimeout = Math.max(500, Math.min(15000, Number(timeoutMs) || SANDBOX_TIMEOUT_MS));

  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${runDir}`,
        `--allow-fs-write=${runDir}`,
        '--max-old-space-size=128',
        scriptPath,
      ],
      {
        cwd: runDir,
        env: buildIsolatedEnv(runDir),
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const unregister = registerActiveChildProcess(child);
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const append = (current, chunk) => {
      const text = chunk.toString('utf8');
      const remaining = MAX_OUTPUT_CHARS - current.length;
      return remaining > 0 ? current + text.slice(0, remaining) : current;
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, effectiveTimeout);

    child.stdout.on('data', (c) => {
      stdout = append(stdout, c);
    });
    child.stderr.on('data', (c) => {
      stderr = append(stderr, c);
    });

    const cleanup = () => {
      clearTimeout(timer);
      unregister();
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    };

    child.on('error', (err) => {
      cleanup();
      recordAuditEvent({
        category: 'code_sandbox',
        action: 'run_isolated_js',
        status: 'error',
        machineId,
        details: { error: err.message },
      });
      reject(new Error(`Erreur du bac à sable : ${err.message}`));
    });

    child.on('close', (exitCode) => {
      cleanup();
      const result = {
        isolated: true,
        exitCode,
        timedOut,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      };
      recordAuditEvent({
        category: 'code_sandbox',
        action: 'run_isolated_js',
        status: exitCode === 0 && !timedOut ? 'ok' : 'error',
        machineId,
        details: { exitCode, timedOut, codeLength: source.length },
      });
      resolve(result);
    });
  });
}
