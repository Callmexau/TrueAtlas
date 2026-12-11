import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createExcelDocument, createWordDocument, safeDownloadName } from './localAi.js';

test('Word export creates a valid Office document archive', async () => {
  const buffer = await createWordDocument({ title: 'Compte rendu', content: 'Première ligne\nDeuxième ligne' });

  assert.equal(buffer.subarray(0, 2).toString(), 'PK');
  assert.ok(buffer.length > 1000);
});

test('Excel export writes values as cells and prevents formula injection', async () => {
  const buffer = await createExcelDocument({
    title: 'Budget',
    rows: [
      ['Poste', 'Valeur'],
      ['Salaire', 1200],
      ['Entrée non fiable', '=HYPERLINK("https://example.invalid")'],
    ],
  });
  const files = unzipSync(buffer);
  const worksheet = strFromU8(files['xl/worksheets/sheet1.xml']);

  assert.match(worksheet, /<c r="B2" t="n"><v>1200<\/v><\/c>/);
  assert.match(worksheet, /<c r="B3" t="inlineStr">/);
  assert.match(worksheet, /&quot;https:\/\/example\.invalid&quot;/);
  assert.doesNotMatch(worksheet, /<f>/);
});

test('document filenames are reduced to safe ASCII names', () => {
  assert.equal(safeDownloadName('Résumé 2026', 'docx'), 'Resume-2026.docx');
});
