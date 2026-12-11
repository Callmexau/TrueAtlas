import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { hasExplicitWriteIntent } from './codeAgent.js';
import {
  createProjectFile,
  getProjectScripts,
  listProjectFiles,
  readProjectFile,
  replaceProjectText,
  runApprovedProjectScript,
} from './projectWorkspace.js';

const probe = `server/__atlas_workspace_test_${randomUUID()}.js`;
const probeAbsolutePath = path.resolve(probe);

after(() => {
  if (fs.existsSync(probeAbsolutePath)) fs.unlinkSync(probeAbsolutePath);
});

test('workspace listing excludes dependencies and stored secrets', () => {
  const { files } = listProjectFiles('.');
  assert.ok(files.includes('server/index.js'));
  assert.ok(!files.includes('data/config.json'));
  assert.ok(!files.some((file) => file.startsWith('node_modules/')));
});

test('workspace rejects traversal and sensitive files', () => {
  assert.throws(() => readProjectFile('../README.md'), /rester dans le dossier du projet/);
  assert.throws(() => readProjectFile('data/config.json'), /exclu/);
});

test('file edits require one exact match and never overwrite on create', () => {
  createProjectFile(probe, 'export const marker = "before";\n');
  replaceProjectText(probe, '"before"', '"after"');
  assert.match(readProjectFile(probe).content, /"after"/);
  assert.throws(() => replaceProjectText(probe, 'missing text', 'replacement'), /apparaît 0 fois/);
  assert.throws(() => createProjectFile(probe, 'overwrite'), /existe déjà/);
});

test('code writes require an explicit edit request', () => {
  assert.equal(hasExplicitWriteIntent('Corrige le bug dans ce fichier.'), true);
  assert.equal(hasExplicitWriteIntent('Analyse ce fichier et corrige le bug.'), true);
  assert.equal(hasExplicitWriteIntent('Comment corriger ce bug ?'), false);
  assert.equal(hasExplicitWriteIntent('Analyse seulement ce projet.'), false);
});

test('project commands require a short-lived approval token', () => {
  assert.ok(getProjectScripts().some((script) => script.name === 'test'));
  assert.throws(() => runApprovedProjectScript('not-an-approval-token'), /autorisation a expiré/);
});
