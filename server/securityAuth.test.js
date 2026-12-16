import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('first-run tester security code can be created and verifies alongside creator admin code', (t) => {
  const dir = makeTempDir(t, 'atlas-sec-auth-');
  const storePath = path.join(dir, 'security.json');

  assert.equal(hasUserSecurityCode({ storePath, envUserCode: '' }), false);
  assert.throws(() => setUserSecurityCode('tropcourt', storePath), new RegExp(String(MIN_SECURITY_CODE_LENGTH)));

  setUserSecurityCode('MonCodeTesteur2026!', storePath);
  assert.equal(hasUserSecurityCode({ storePath, envUserCode: '' }), true);

  const userCheck = verifySecurityCode('MonCodeTesteur2026!', {
    storePath,
    envUserCode: '',
    envAdminCode: 'AdminMasterSecret2026!',
  });
  assert.deepEqual(userCheck, { valid: true, role: 'user' });

  const adminCheck = verifySecurityCode('AdminMasterSecret2026!', {
    storePath,
    envUserCode: '',
    envAdminCode: 'AdminMasterSecret2026!',
  });
  assert.deepEqual(adminCheck, { valid: true, role: 'admin' });

  const badCheck = verifySecurityCode('MauvaisCode2026!', {
    storePath,
    envUserCode: '',
    envAdminCode: 'AdminMasterSecret2026!',
  });
  assert.equal(badCheck.valid, false);
});

test('optional components catalog lists modules cleanly and rejects unknown IDs', async () => {
  const list = await getOptionalComponentsStatus();
  assert.ok(Array.isArray(list));
  assert.deepEqual(
    list.map((c) => c.id),
    ['ollama-coder', 'ollama-vision', 'whisper-local'],
  );
  assert.throws(() => startOptionalComponentInstall('unknown-module'), /inconnu/i);
});

test('legal documents exist and legal acceptance is persisted cleanly', (t) => {
  const dir = makeTempDir(t, 'atlas-legal-');
  const storePath = path.join(dir, 'security.json');
  const docs = getLegalDocuments();

  assert.equal(docs.length, 4);
  assert.ok(docs.every((d) => d.content.length > 300));
  assert.equal(hasLegalAcceptance({ storePath }), false);

  const saved = setLegalAcceptance({ version: LEGAL_VERSION, source: 'first_run_ui' }, storePath);
  assert.equal(saved.accepted, true);
  assert.equal(saved.version, LEGAL_VERSION);
  assert.equal(hasLegalAcceptance({ storePath }), true);
  assert.equal(getLegalAcceptance({ storePath })?.source, 'first_run_ui');
});

test('installed server reports installed flag and shuts down cleanly on window-closing beacon', async (t) => {
  const dir = makeTempDir(t, 'atlas-winclose-');
  const testPort = 39470 + Math.floor(Math.random() * 400);
  const serverEntry = fileURLToPath(new URL('./index.js', import.meta.url));
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      PORT: String(testPort),
      ATLAS_DATA_DIR: path.join(dir, 'data'),
      ATLAS_ENV_PATH: path.join(dir, '.env'),
      ATLAS_INSTALLED_APP: '1',
      ATLAS_EXIT_ON_WINDOW_CLOSE: '1',
      ATLAS_SECURITY_CODE: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });

  t.after(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  });

  const baseUrl = `http://127.0.0.1:${testPort}`;
  let health = null;
  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${baseUrl}/healthz`);
      if (res.ok) {
        health = await res.json();
        break;
      }
    } catch {
      // waiting for startup
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  assert.equal(health?.ok, true, `Server failed to become ready (exit=${child.exitCode}, stderr=${stderr})`);
  assert.equal(health?.installed, true);

  // Unauthenticated window-closing call must be rejected
  const unauthRes = await fetch(`${baseUrl}/api/app/window-closing`, {
    method: 'POST',
    headers: { Origin: baseUrl },
  });
  assert.equal(unauthRes.status, 401);

  // Obtain local session cookie + confirm /api/setup/status sees first-run setup needed
  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);
  const cookies = rootRes.headers.getSetCookie?.() || [];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  assert.ok(cookieHeader.includes('atlas_session='));

  const setupRes = await fetch(`${baseUrl}/api/setup/status`, {
    headers: { Cookie: cookieHeader },
  });
  const setupJson = await setupRes.json();
  assert.equal(setupJson.needsSetup, true);

  // Trigger window-closing beacon and confirm Node process exits cleanly
  const closeRes = await fetch(`${baseUrl}/api/app/window-closing`, {
    method: 'POST',
    headers: { Origin: baseUrl, Cookie: cookieHeader },
  });
  assert.equal(closeRes.status, 200);

  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Le moteur Node ne s’est pas arrêté à temps.')), 5000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  assert.equal(exitCode, 0);
});

