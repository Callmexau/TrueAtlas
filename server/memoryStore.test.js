import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  MEMORY_MAX_VALUE_CHARS,
  deleteMemory,
  readMemories,
  saveMemory,
  summarizeMemories,
} from './memoryStore.js';

function createMemoryFile(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-memory-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, 'memory.json');
}

test('memory entries can be updated and explicitly removed', (t) => {
  const filePath = createMemoryFile(t);
  saveMemory(filePath, 'project', 'Atlas');
  saveMemory(filePath, 'project', 'Atlas finance');

  assert.equal(readMemories(filePath).length, 1);
  assert.equal(readMemories(filePath)[0].value, 'Atlas finance');
  assert.deepEqual(deleteMemory(filePath, 'project'), { deleted: true, key: 'project' });
  assert.deepEqual(readMemories(filePath), []);
});

test('oversized memories are rejected without changing stored data', (t) => {
  const filePath = createMemoryFile(t);
  saveMemory(filePath, 'note', 'safe');
  const before = fs.readFileSync(filePath, 'utf8');

  assert.throws(
    () => saveMemory(filePath, 'note', 'x'.repeat(MEMORY_MAX_VALUE_CHARS + 1)),
    /ne peut pas dépasser/
  );
  assert.equal(fs.readFileSync(filePath, 'utf8'), before);
});

test('the prompt summary stays within its context budget', () => {
  const memories = Array.from({ length: 20 }, (_, index) => ({
    key: `note_${index}`,
    value: 'x'.repeat(500),
    updatedAt: new Date(index * 1000).toISOString(),
  }));
  assert.ok(summarizeMemories(memories).length <= 6000);
});
