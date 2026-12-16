import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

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

