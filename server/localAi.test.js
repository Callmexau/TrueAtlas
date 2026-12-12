import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
  analyzeImage,
  createExcelDocument,
  createWordDocument,
  draftDocument,
  generateCognitiveMap,
  safeDownloadName,
} from './localAi.js';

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

test('cognitive mapping returns validated visual nodes and actionable recommendations', async () => {
  const originalFetch = globalThis.fetch;
  const map = {
    title: 'Service de livraison locale',
    summary: 'Une piste à tester auprès de commerces de proximité.',
    nodes: [
      { id: 'root', label: 'Livraison locale', type: 'root', description: 'Sujet à explorer.' },
      { id: 'pilot', label: 'Commerces pilotes', type: 'theme', description: 'Identifier trois partenaires.' },
    ],
    links: [{ source: 'root', target: 'pilot', label: 'valider auprès de', kind: 'branch' }],
    recommendations: ['Interroger trois commerçants avant d’investir.'],
    questions: ['Quel budget est disponible ?'],
  };
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(map) } }] }),
    };
  };

  try {
    const result = await generateCognitiveMap(
      { mode: 'mind', idea: 'Créer un service de livraison locale', context: 'Brazzaville' },
      { groqApiKey: 'groq-test', groqModel: 'test-model' }
    );
    assert.equal(result.title, map.title);
    assert.equal(result.nodes.length, 2);
    assert.equal(result.links[0].target, 'pilot');
    assert.match(result.recommendations[0], /trois commerçants/);
    assert.equal(result.provider, 'groq');
    assert.equal(result.localOnly, false);
    assert.match(requestBody.messages[1].content, /Brazzaville/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('cognitive mapping rejects malformed graph links and invalid modes', async () => {
  const originalFetch = globalThis.fetch;
  const malformedMap = {
    title: 'Carte invalide',
    summary: 'Test',
    nodes: [
      { id: 'root', label: 'Sujet', type: 'root' },
      { id: 'theme', label: 'Thème', type: 'theme' },
    ],
    links: [{ source: 'root', target: 'missing', label: 'lien' }],
    recommendations: ['Préciser le sujet.'],
  };
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(malformedMap) } }] }),
    };
  };

  try {
    await assert.rejects(
      () => generateCognitiveMap({ mode: 'mind', idea: 'Sujet à cartographier' }, { groqApiKey: 'groq-test' }),
      /connexion de la carte pointe/
    );
    await assert.rejects(
      () => generateCognitiveMap({ mode: 'unknown', idea: 'Sujet à cartographier' }, { groqApiKey: 'groq-test' }),
      /type de cartographie valide/
    );
    assert.equal(fetchCalled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
