import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifySpontaneousAvatar, invokeProvider, processTextTurn, runLocalFallback, transcribeAudio } from './pipeline.js';
import { buildAtlasSystemPrompt } from './persona.js';
import { pcm16ToWav, synthesizeGeminiTts, synthesizeSpeech } from './tts.js';
import { executeTool, getActiveTimers, getStopwatchState, setUiNotifier } from './tools.js';
import { getRuntimeCapabilities, resolveEngine } from './config.js';

test('spoken standby commands bypass model and tool processing', async () => {
  const result = await processTextTurn('Atlas, mets-toi en veille', [], { withTts: false });

  assert.equal(result.sleepRequested, true);
  assert.deepEqual(result.toolsUsed, []);
  assert.equal(result.reply, '');
});

test('OpenAI and Anthropic keys resolve to the pipeline', () => {
  assert.equal(resolveEngine({ engine: 'auto', openAiApiKey: 'openai-test-key' }), 'pipeline');
  assert.equal(resolveEngine({ engine: 'auto', anthropicApiKey: 'anthropic-test-key' }), 'pipeline');
});

test('OpenAI-compatible provider uses the configured OpenAI model and key', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'Réponse OpenAI.' } }] }),
    };
  };
  try {
    const result = await invokeProvider(
      'openai',
      'Bonjour',
      [],
      { openAiApiKey: 'openai-test-key', openAiModel: 'test-model', userName: '', city: 'Kinshasa' },
      null,
    );
    assert.equal(result.reply, 'Réponse OpenAI.');
    assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer openai-test-key');
    assert.equal(JSON.parse(request.options.body).model, 'test-model');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Anthropic provider sends tool schemas and handles a text response', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: 'Réponse Anthropic.' }] }),
    };
  };
  try {
    const result = await invokeProvider(
      'anthropic',
      'Bonjour',
      [],
      { anthropicApiKey: 'anthropic-test-key', anthropicModel: 'test-model', userName: '', city: 'Kinshasa' },
      null,
    );
    const requestBody = JSON.parse(request.options.body);
    assert.equal(result.reply, 'Réponse Anthropic.');
    assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(request.options.headers['x-api-key'], 'anthropic-test-key');
    assert.equal(requestBody.model, 'test-model');
    assert.ok(requestBody.tools.some((tool) => tool.name === 'get_current_datetime'));
    assert.equal(requestBody.tools[0].input_schema.type, 'object');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Anthropic tool use is returned to the model as a tool result', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    const responseIndex = requests.length;
    return {
      ok: true,
      json: async () => responseIndex === 1
        ? { content: [{ type: 'tool_use', id: 'tool-1', name: 'calculate', input: { expression: '2 + 2' } }] }
        : { content: [{ type: 'text', text: 'Le résultat est 4.' }] },
    };
  };
  try {
    const result = await invokeProvider(
      'anthropic',
      'Combien font 2 + 2 ?',
      [],
      { anthropicApiKey: 'anthropic-test-key', anthropicModel: 'test-model', userName: '', city: 'Kinshasa' },
      null,
    );
    const followup = JSON.parse(requests[1].options.body);
    assert.equal(result.reply, 'Le résultat est 4.');
    assert.equal(result.toolsUsed[0].result.result, 4);
    assert.equal(followup.messages[1].role, 'assistant');
    assert.equal(followup.messages[2].role, 'user');
    assert.equal(followup.messages[2].content[0].type, 'tool_result');
    assert.equal(followup.messages[2].content[0].tool_use_id, 'tool-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAI transcription is available when Groq is not configured', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ text: 'transcription test' }) };
  };
  try {
    const audio = Buffer.alloc(500, 1).toString('base64');
    const transcript = await transcribeAudio(audio, 'audio/webm', {
      sttProvider: 'cloud',
      openAiApiKey: 'openai-test-key',
    });
    assert.equal(transcript, 'transcription test');
    assert.equal(request.url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(request.options.headers.Authorization, 'Bearer openai-test-key');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('local transcription fails closed instead of sending audio to a cloud provider', async () => {
  const originalFetch = globalThis.fetch;
  const originalExecutable = process.env.ATLAS_WHISPER_CPP_PATH;
  const originalModel = process.env.ATLAS_WHISPER_MODEL_PATH;
  let fetchCalled = false;
  process.env.ATLAS_WHISPER_CPP_PATH = path.join(os.tmpdir(), `missing-whisper-${Date.now()}.exe`);
  process.env.ATLAS_WHISPER_MODEL_PATH = path.join(os.tmpdir(), `missing-model-${Date.now()}.bin`);
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('Unexpected cloud request.');
  };

  try {
    await assert.rejects(
      () => transcribeAudio(
        Buffer.alloc(500, 1).toString('base64'),
        'audio/wav',
        { sttProvider: 'local', groqApiKey: 'test-key' }
      ),
      /Reconnaissance locale indisponible/
    );
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalExecutable === undefined) delete process.env.ATLAS_WHISPER_CPP_PATH;
    else process.env.ATLAS_WHISPER_CPP_PATH = originalExecutable;
    if (originalModel === undefined) delete process.env.ATLAS_WHISPER_MODEL_PATH;
    else process.env.ATLAS_WHISPER_MODEL_PATH = originalModel;
  }
});

test('the current-time tool always reports the Congo timezone', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 204,
    headers: { get: (name) => name.toLowerCase() === 'date' ? 'Wed, 09 Dec 2026 14:04:35 GMT' : null },
  });
  let result;
  try {
    result = await executeTool('get_current_datetime');
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(result.timeZone, 'Africa/Kinshasa');
  assert.ok(Math.abs(Date.parse(result.iso) - Date.parse('2026-12-09T14:04:35.000Z')) < 1000);
  assert.equal(result.synchronized, true);
});

test('Atlas explains its name in the local responder', async () => {
  const result = await runLocalFallback('En dehors de la mythologie, que signifie Atlas ?', {});

  assert.match(result.reply, /Assistant de Traitement Logique et d’Analyse Stratégique/);
});

test('local responder converts currencies and reports an indicative quote time', async () => {
  const originalFetch = globalThis.fetch;
  const quotedAt = 1_800_000_000;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      chart: {
        result: [{
          meta: { currency: 'JPY', regularMarketTime: quotedAt + 120 },
          timestamp: [quotedAt - 300, quotedAt],
          indicators: { quote: [{ close: [107, 108] }] },
        }],
      },
    }),
  });

  try {
    const result = await runLocalFallback('Convertis 10 CAD en JPY', {});
    assert.equal(result.toolsUsed[0].name, 'convert_currency');
    assert.equal(result.toolsUsed[0].result.convertedAmount, 1080);
    assert.match(result.reply, /Cours indicatif Yahoo Finance/);
    assert.match(result.reply, /10 CAD/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('local voice commands expose the tools and control the stopwatch', async () => {
  const opened = await runLocalFallback('Ouvre le panneau outils', {});
  assert.equal(opened.toolsUsed[0].name, 'show_tools');
  assert.equal(opened.toolsUsed[0].args.section, 'all');

  const games = await runLocalFallback('Ouvre le menu des jeux', {});
  assert.equal(games.toolsUsed[0].name, 'show_tools');
  assert.equal(games.toolsUsed[0].args.section, 'games');
  assert.match(games.reply, /menu des jeux/);

  const calculator = await runLocalFallback('Ouvre la calculatrice', {});
  assert.equal(calculator.toolsUsed[0].args.section, 'calculator');
  const timer = await runLocalFallback('Affiche le minuteur', {});
  assert.equal(timer.toolsUsed[0].args.section, 'timer');
  const recorder = await runLocalFallback('Ouvre l’enregistreur vocal', {});
  assert.equal(recorder.toolsUsed[0].args.section, 'recorder');
  assert.match(recorder.reply, /ne démarrera qu’après votre clic/);

  const started = await runLocalFallback('Démarre le chronomètre', {});
  assert.match(started.reply, /Chronomètre démarré/);
  assert.equal(started.toolsUsed[0].name, 'start_stopwatch');

  const paused = await runLocalFallback('Mets le chronomètre en pause', {});
  assert.match(paused.reply, /Chronomètre en pause/);
  await executeTool('reset_stopwatch');
});

test('local voice commands start the new games and open lounge ambience immediately', async () => {
  const battleship = await runLocalFallback('Lance une bataille navale', {});
  assert.equal(battleship.toolsUsed[0].name, 'battleship_new_game');

  const shot = await runLocalFallback('Tire sur A1', {});
  assert.equal(shot.toolsUsed[0].name, 'battleship_play_move');
  assert.match(shot.reply, /A1 : (touché|à l’eau)/);

  const minesweeper = await runLocalFallback('Démarre le démineur', {});
  assert.equal(minesweeper.toolsUsed[0].name, 'minesweeper_new_game');

  const reveal = await runLocalFallback('Révèle A1', {});
  assert.equal(reveal.toolsUsed[0].name, 'minesweeper_reveal');
  assert.match(reveal.reply, /A1 est sûre/);

  const ambience = await runLocalFallback('Mode ambiance lounge', {});
  assert.equal(ambience.toolsUsed[0].name, 'start_ambience');
  assert.equal(ambience.toolsUsed[0].result.shown, true);
  assert.match(ambience.reply, /Mode ambiance lounge activé/);
});

test('tool window notifications carry the requested focused section', async () => {
  let notification;
  setUiNotifier((message) => { notification = message; });
  try {
    const result = await executeTool('show_tools', { section: 'recorder' });
    assert.deepEqual(notification, { type: 'show_tools', section: 'recorder' });
    assert.equal(result.section, 'recorder');
  } finally {
    setUiNotifier(null);
  }
});

test('dice and coin tools support dedicated windows', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    for (const section of ['dice', 'coin']) {
      const result = await executeTool('show_tools', { section });
      assert.equal(result.shown, true);
      assert.equal(result.section, section);
    }
  } finally {
    setUiNotifier(null);
  }

  assert.deepEqual(notifications, [
    { type: 'show_tools', section: 'dice' },
    { type: 'show_tools', section: 'coin' },
  ]);
});

test('local voice requests open the dedicated dice and coin windows', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    const dice = await runLocalFallback('Ouvre le dé', {});
    assert.match(dice.reply, /dé à six faces/);

    const coin = await runLocalFallback('Ouvre la pièce', {});
    assert.match(coin.reply, /pièce pour jouer à pile ou face/);
  } finally {
    setUiNotifier(null);
  }

  assert.deepEqual(notifications, [
    { type: 'show_tools', section: 'dice' },
    { type: 'show_tools', section: 'coin' },
  ]);
});

test('local dice and coin commands return outcomes and trigger their animations', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    const die = await runLocalFallback('Lance le dé', {});
    assert.match(die.reply, /Le dé indique [1-6]\./);

    const coin = await runLocalFallback('Pile ou face', {});
    assert.match(coin.reply, /La pièce tombe sur (pile|face)\./);
  } finally {
    setUiNotifier(null);
  }

  assert.deepEqual(notifications.map(({ type, kind }) => [type, kind]), [
    ['randomizer_roll', 'dice'],
    ['randomizer_roll', 'coin'],
  ]);
});

test('local voice commands open the document composer', async () => {
  const result = await runLocalFallback('Crée un document Word', {});

  assert.equal(result.toolsUsed[0].name, 'show_documents');
  assert.equal(result.toolsUsed[0].result.localOnly, true);
});

test('local voice commands open and prefill the requested cognitive map mode', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    const mindMap = await runLocalFallback('Crée une carte mentale sur mon idée un coach de langues', {});
    assert.equal(mindMap.toolsUsed[0].name, 'show_cognitive_map');
    assert.deepEqual(mindMap.toolsUsed[0].args, { mode: 'mind', idea: 'un coach de langues' });

    const strategyMap = await runLocalFallback('Ouvre une carte stratégique sur mon objectif lancer une boutique', {});
    assert.deepEqual(strategyMap.toolsUsed[0].args, { mode: 'strategic', idea: 'lancer une boutique' });
  } finally {
    setUiNotifier(null);
  }

  assert.deepEqual(notifications, [
    { type: 'show_cognitive_map', mode: 'mind', idea: 'un coach de langues', context: '' },
    { type: 'show_cognitive_map', mode: 'strategic', idea: 'lancer une boutique', context: '' },
  ]);
});

test('opening a PDF uses the media viewer instead of the document composer', async () => {
  const result = await runLocalFallback('Ouvre le document PDF', {});

  assert.equal(result.toolsUsed[0].name, 'show_media');
});

test('stopwatch starts, pauses, and resets', async () => {
  await executeTool('reset_stopwatch');
  const started = await executeTool('start_stopwatch');
  assert.equal(started.running, true);

  const paused = await executeTool('pause_stopwatch');
  assert.equal(paused.running, false);
  assert.ok(paused.elapsedMs >= 0);

  const reset = await executeTool('reset_stopwatch');
  assert.equal(reset.running, false);
  assert.equal(reset.elapsedMs, 0);
  assert.equal(getStopwatchState().elapsedMs, 0);
});

test('timer can be listed and cancelled', async () => {
  const timer = await executeTool('set_timer', { seconds: 60, label: 'Test' });
  const active = getActiveTimers().find((item) => item.id === timer.id);
  assert.ok(active);
  assert.ok(active.remainingMs > 0 && active.remainingMs <= 60_000);
  assert.equal('endsAt' in timer, false);
  assert.equal('endsAt' in active, false);

  const cancelled = await executeTool('cancel_timer', { id: timer.id });
  assert.equal(cancelled.cancelled, true);
  assert.equal(getActiveTimers().some((active) => active.id === timer.id), false);
});

test('calculator evaluates arithmetic and rejects division by zero', async () => {
  const result = await executeTool('calculate', { expression: '2 * (3 + 4)' });
  assert.equal(result.result, 14);
  await assert.rejects(executeTool('calculate', { expression: '1 / 0' }), /Division par zéro/);
});

test('show_holoform switches between abstract holoform and planet mode', async () => {
  const notifications = [];
  setUiNotifier((event) => notifications.push(event));

  try {
    const planetTurn = await runLocalFallback('Atlas, affiche la planète', {});
    assert.equal(planetTurn.toolsUsed[0].name, 'show_holoform');
    assert.deepEqual(planetTurn.toolsUsed[0].args, { mode: 'planet' });
    assert.deepEqual(planetTurn.toolsUsed[0].result, { shown: true, mode: 'planet' });

    const abstractTurn = await runLocalFallback('Reviens à l’holoforme', {});
    assert.equal(abstractTurn.toolsUsed[0].name, 'show_holoform');
    assert.deepEqual(abstractTurn.toolsUsed[0].args, { mode: 'abstract' });
    assert.deepEqual(abstractTurn.toolsUsed[0].result, { shown: true, mode: 'abstract' });

    const defaultCall = await executeTool('show_holoform');
    assert.deepEqual(defaultCall, { shown: true, mode: 'abstract' });
  } finally {
    setUiNotifier(null);
  }

  assert.deepEqual(notifications, [
    { type: 'show_holoform', mode: 'planet' },
    { type: 'show_holoform', mode: 'abstract' },
    { type: 'show_holoform', mode: 'abstract' },
  ]);
});

test('transcribeAudio cascades to fallback STT provider if primary fails', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.includes('api.groq.com')) {
      return { ok: false, status: 503, text: async () => 'Groq temporarily unavailable' };
    }
    return { ok: true, json: async () => ({ text: 'fallback openai ok' }) };
  };
  try {
    const audio = Buffer.alloc(500, 1).toString('base64');
    const transcript = await transcribeAudio(audio, 'audio/wav', {
      sttProvider: 'cloud',
      groqApiKey: 'groq-test',
      openAiApiKey: 'openai-test',
    });
    assert.equal(transcript, 'fallback openai ok');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('getRuntimeCapabilities exposes routing booleans without secrets or key previews', () => {
  const runtime = getRuntimeCapabilities();
  assert.ok(['gemini-live', 'pipeline', 'browser'].includes(runtime.resolvedEngine));
  assert.ok(['auto', 'local', 'cloud'].includes(runtime.sttProvider));
  assert.equal(typeof runtime.localSttAvailable, 'boolean');
  assert.equal('geminiKeyPreview' in runtime, false);
  assert.equal('groqKeyPreview' in runtime, false);
  assert.equal('userName' in runtime, false);
  assert.equal('resendFromEmail' in runtime, false);
  assert.equal('ATLAS_WHISPER_CPP_PATH' in runtime, false);
  assert.equal('ATLAS_WHISPER_MODEL_PATH' in runtime, false);
});

test('show_holoform supports Magic Mirror face, walker avatar, and spontaneous topic classification', async () => {
  const notifications = [];
  setUiNotifier((event) => notifications.push(event));

  try {
    const faceTurn = await runLocalFallback('Miroir de Blanche-Neige, montre ton visage', {});
    assert.equal(faceTurn.toolsUsed[0].name, 'show_holoform');
    assert.deepEqual(faceTurn.toolsUsed[0].result, {
      shown: true,
      mode: 'face',
      immersive: true,
      expression: 'speaking',
    });

    const walkerTurn = await runLocalFallback('Transforme-toi en petit bonhomme qui marche', {});
    assert.equal(walkerTurn.toolsUsed[0].name, 'show_holoform');
    assert.deepEqual(walkerTurn.toolsUsed[0].result, {
      shown: true,
      mode: 'walker',
      immersive: true,
      expression: 'greeting',
    });

    const exitTurn = await runLocalFallback('Quitte l’immersion et affiche l’interface', {});
    assert.deepEqual(exitTurn.toolsUsed[0].result, {
      shown: true,
      mode: 'abstract',
      immersive: false,
      expression: 'neutral',
    });
  } finally {
    setUiNotifier(null);
  }

  assert.equal(notifications.length, 3);
  assert.equal(classifySpontaneousAvatar('Raconte-moi une histoire philosophique').mode, 'face');
  assert.equal(classifySpontaneousAvatar('Montre-moi ton portrait').mode, 'face');
  assert.equal(classifySpontaneousAvatar('Partons en mission explorer ce parcours').mode, 'walker');
  assert.equal(classifySpontaneousAvatar('Bonjour Atlas, comment vas-tu ?', 'Bonjour ! Je pense pouvoir vous conseiller.'), null);
  assert.equal(classifySpontaneousAvatar('Combien font 2 + 2 ?'), null);
});

test('Groq cascades to fallback Groq model on 429 and uses compact prompt and selected tools', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    if (requests.length === 1) {
      return {
        ok: false,
        status: 429,
        text: async () => 'Rate limit reached for tokens per minute (TPM): Limit 8000',
      };
    }
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '100 euros valent 65595 francs CFA.' } }] }),
    };
  };

  try {
    const result = await invokeProvider(
      'groq',
      'Convertis 100 euros en XAF',
      [],
      { groqApiKey: 'groq-test-key', groqModel: 'openai/gpt-oss-120b', city: 'Brazzaville' },
      null,
    );
    assert.equal(result.reply, '100 euros valent 65595 francs CFA.');
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body.model, 'openai/gpt-oss-120b');
    assert.equal(requests[1].body.model, 'qwen/qwen3.8-27b');
    assert.ok(requests[1].body.tools.some((t) => t.function.name === 'convert_currency'));
    assert.ok(requests[1].body.tools.length <= 14);
    assert.ok(requests[1].body.messages[0].content.length < buildAtlasSystemPrompt({ city: 'Brazzaville' }).length / 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('synthesizeSpeech falls back to Gemini TTS WAV when Edge TTS fails', async () => {
  const pcm = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]);
  const wav = pcm16ToWav(pcm, 24000);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.length, 44 + pcm.length);

  const result = await synthesizeSpeech(
    'Bonjour Exaucé.',
    { geminiApiKey: 'gemini-test-key', ttsVoice: 'fr-FR-HenriNeural' },
    {
      edgeTts: async () => {
        throw new Error('CERT_NOT_YET_VALID');
      },
      geminiTts: async (text, opts) => synthesizeGeminiTts(text, {
        ...opts,
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcm.toString('base64'),
                  },
                }],
              },
            }],
          }),
        }),
      }),
    },
  );

  assert.equal(result.provider, 'gemini-tts');
  assert.equal(result.mimeType, 'audio/wav');
  assert.equal(result.audio.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(result.audio.length, 44 + pcm.length);
});
