import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { analyzeImage, createExcelDocument, createWordDocument, draftDocument, safeDownloadName } from './localAi.js';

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

test('draftDocument and analyzeImage prioritize configured cloud APIs before Ollama fallback', async () => {
  const originalFetch = globalThis.fetch;
  const calledUrls = [];
  globalThis.fetch = async (url) => {
    calledUrls.push(String(url));
    if (String(url).includes('api.groq.com')) {
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'Brouillon cloud prêt.' } }] }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Observation visuelle cloud.' }] } }],
      }),
    };
  };
  try {
    const draft = await draftDocument(
      { kind: 'word', prompt: 'Note de synthèse.' },
      { groqApiKey: 'groq-test', groqModel: 'openai/gpt-oss-120b' }
    );
    assert.equal(draft.localOnly, false);
    assert.equal(draft.provider, 'groq');
    assert.equal(draft.content, 'Brouillon cloud prêt.');

    const pngBase64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const vision = await analyzeImage(
      { imageBase64: pngBase64, mimeType: 'image/png', question: 'Que vois-tu ?' },
      { geminiApiKey: 'gemini-test', geminiTextModel: 'gemini-3.5-flash' }
    );
    assert.equal(vision.localOnly, false);
    assert.equal(vision.provider, 'gemini');
    assert.equal(vision.answer, 'Observation visuelle cloud.');
    assert.equal(calledUrls.some((u) => u.includes('127.0.0.1:11434')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
