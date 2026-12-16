import { loadConfig } from './config.js';
import { buildAtlasSystemPrompt } from './persona.js';
import { executeTool, getGeminiTools, getOpenAITools, selectOpenAIToolsForTurn } from './tools.js';
import { synthesizeSpeech } from './tts.js';
import { isStandbyPhrase } from '../public/wake-phrases.js';
import { assertNotEmergencyStopped, registerActiveAbortController } from './emergencyStop.js';
import { assertMachinePermission } from './machinePermissions.js';
import { redactSensitiveData } from './securityPrivacy.js';
import { getLocalSpeechStatus, resolveSpeechProvider, transcribeLocalAudio } from './localSpeech.js';

/**
 * Transcribes audio locally when configured, otherwise through the available cloud providers.
 */
export async function transcribeAudio(audioBase64, mimeType = 'audio/wav', cfg = loadConfig()) {
  assertNotEmergencyStopped();
  assertMachinePermission('voiceAndChat');
  const buffer = Buffer.from(audioBase64, 'base64');
  if (buffer.length < 400) return '';

  const localSpeech = getLocalSpeechStatus();
  const provider = resolveSpeechProvider(cfg.sttProvider, localSpeech.available);
  if (provider === 'local') {
    const abortController = new AbortController();
    const unregisterAbort = registerActiveAbortController(abortController);
    try {
      return await transcribeLocalAudio(buffer, mimeType, { signal: abortController.signal });
    } finally {
      unregisterAbort();
    }
  }

  const ext = mimeType.includes('webm') ? 'webm' : 'wav';
  const errors = [];

  if (cfg.groqApiKey) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType }), `speech.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('language', 'fr');
      form.append('response_format', 'json');

      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.groqApiKey}` },
        body: form,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Erreur Groq Whisper (${res.status}) : ${errText}`);
      }
      const data = await res.json();
      return (data.text || '').trim();
    } catch (err) {
      errors.push(err);
    }
  }

  if (cfg.openAiApiKey) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType }), `speech.${ext}`);
      form.append('model', 'whisper-1');
      form.append('language', 'fr');
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.openAiApiKey}` },
        body: form,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Erreur transcription OpenAI (${res.status}) : ${errText}`);
      }
      const data = await res.json();
      return (data.text || '').trim();
    } catch (err) {
      errors.push(err);
    }
  }

  if (cfg.geminiApiKey) {
    const modelsToTry = [...new Set([cfg.geminiTextModel || 'gemini-3.5-flash', 'gemini-3.5-flash', 'gemini-flash-latest'])];
    for (const model of modelsToTry) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: 'Transcris exactement et uniquement les paroles prononcées en français dans cet audio. S’il n’y a aucune parole claire, réponds une chaîne vide.' },
                  { inlineData: { mimeType, data: audioBase64 } },
                ],
              },
            ],
            generationConfig: { temperature: 0 },
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Erreur transcription Gemini (${res.status}) : ${errText}`);
        }
        const data = await res.json();
        return (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
      } catch (err) {
        errors.push(err);
      }
    }
  }

  if (errors.length > 0) {
    throw errors[0];
  }

  throw new Error('Aucune clé Groq, OpenAI ou Gemini configurée pour la transcription serveur. Utilise la reconnaissance vocale du navigateur ou ajoute une clé compatible.');
}

async function callOpenAICompatible({ endpoint, apiKey, model, messages, tools, extraHeaders = {}, maxTokens = 600 }) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: 'auto',
      temperature: 0.6,
      max_tokens: maxTokens,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erreur API LLM (${res.status}) : ${errText}`);
  }
  return res.json();
}

function hasExplicitWeatherCity(text) {
  const phrase = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /\b(?:meteo|temps|temperature)\b.{0,35}\b(?:a|pour|sur)\s+[a-z]/.test(phrase)
    || /\b(?:a|pour|sur)\s+[a-z][a-z' -]{1,25}\b.{0,20}\b(?:meteo|temps|temperature)\b/.test(phrase);
}

function withDeviceLocation(toolName, args, location, userText) {
  if (toolName !== 'get_weather' || !location || hasExplicitWeatherCity(userText)) return args;
  return { ...args, latitude: location.latitude, longitude: location.longitude };
}

async function runOpenAILoop({ endpoint, apiKey, model, userText, history, cfg, location, extraHeaders, compact = false, maxTokens = 600 }) {
  const systemPrompt = buildAtlasSystemPrompt({ userName: cfg.userName, city: cfg.city, forVoice: true, compact });
  const recentHistory = history.slice(compact ? -6 : -12);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: userText },
  ];

  const tools = compact ? selectOpenAIToolsForTurn(userText, history) : getOpenAITools();
  const toolsUsed = [];

  for (let step = 0; step < 5; step++) {
    const data = await callOpenAICompatible({ endpoint, apiKey, model, messages, tools, extraHeaders, maxTokens });
    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error('Réponse vide du modèle.');

    if (msg.tool_calls?.length) {
      messages.push({
        role: 'assistant',
        content: msg.content || '',
        tool_calls: msg.tool_calls,
      });
      for (const tc of msg.tool_calls) {
        let args = {};
        try {
          args = JSON.parse(tc.function.arguments || '{}');
        } catch {
          args = {};
        }
        let result;
        try {
          result = await executeTool(
            tc.function.name,
            withDeviceLocation(tc.function.name, args, location, userText)
          );
        } catch (err) {
          result = { error: err.message };
        }
        toolsUsed.push({ name: tc.function.name, args, result });
        messages.push({
          role: 'tool',
          name: tc.function.name,
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
      continue;
    }

    return { reply: (msg.content || '').trim(), toolsUsed };
  }

  return { reply: 'Traitement terminé, mais la boucle d’outils a atteint sa limite.', toolsUsed };
}

async function runAnthropicLoop({ apiKey, model, userText, history, cfg, location }) {
  const systemPrompt = buildAtlasSystemPrompt({ userName: cfg.userName, city: cfg.city, forVoice: true });
  const messages = [
    ...history.slice(-12).map((item) => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content,
    })),
    { role: 'user', content: userText },
  ];
  const tools = getOpenAITools().map(({ function: tool }) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters,
  }));
  const toolsUsed = [];

  for (let step = 0; step < 5; step += 1) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        temperature: 0.6,
        system: systemPrompt,
        messages,
        tools,
        tool_choice: { type: 'auto' },
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Erreur Anthropic (${response.status}) : ${detail}`);
    }

    const data = await response.json();
    const blocks = Array.isArray(data.content) ? data.content : [];
    const toolCalls = blocks.filter((block) => block.type === 'tool_use');
    if (toolCalls.length) {
      messages.push({ role: 'assistant', content: blocks });
      const toolResults = [];
      for (const call of toolCalls) {
        const args = call.input && typeof call.input === 'object' ? call.input : {};
        let result;
        try {
          result = await executeTool(
            call.name,
            withDeviceLocation(call.name, args, location, userText),
          );
        } catch (error) {
          result = { error: error.message };
        }
        toolsUsed.push({ name: call.name, args, result });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: JSON.stringify(result),
        });
      }
      messages.push({ role: 'user', content: toolResults });
      continue;
    }

    const reply = blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text || '')
      .join('')
      .trim();
    return { reply: reply || 'Bien reçu.', toolsUsed };
  }

  return { reply: 'Traitement terminé, mais la boucle d’outils a atteint sa limite.', toolsUsed };
}

async function runGeminiRestLoop({ apiKey, model, userText, history, cfg, location }) {
  const systemPrompt = buildAtlasSystemPrompt({ userName: cfg.userName, city: cfg.city, forVoice: true });
  const contents = [
    ...history.slice(-12).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: userText }] },
  ];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const tools = getGeminiTools();
  const toolsUsed = [];

  for (let step = 0; step < 5; step++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        tools,
        generationConfig: { temperature: 0.6, maxOutputTokens: 600 },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erreur Gemini REST (${res.status}) : ${errText}`);
    }

    const data = await res.json();
    const candidateContent = data.candidates?.[0]?.content;
    const parts = candidateContent?.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length) {
      contents.push(candidateContent);
      const responseParts = [];
      for (const part of fnCalls) {
        const { name, args } = part.functionCall;
        let result;
        try {
          result = await executeTool(name, withDeviceLocation(name, args || {}, location, userText));
        } catch (err) {
          result = { error: err.message };
        }
        toolsUsed.push({ name, args, result });
        responseParts.push({
          functionResponse: {
            name,
            response: { result },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const text = parts.map((p) => p.text || '').join('').trim();
    return { reply: text || 'Bien reçu.', toolsUsed };
  }

  return { reply: 'Analyse terminée.', toolsUsed };
}

/**
 * Local fallback responder when no LLM API key has been entered yet.
 */
export async function runLocalFallback(userText, cfg, location = null) {
  const q = userText.toLowerCase();
  const normalizedQuery = q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!])$/g, '$1')
    .trim();
  const toolsUsed = [];

  const creatorQuestionPrefixes = /^(?:(?:et|alors|dis[- ]moi|dites[- ]moi|peux[- ]tu me dire|pouvez[- ]vous me dire|sais[- ]tu|savez[- ]vous)\s+)*/;
  const creatorQuestion = [
    new RegExp(`${creatorQuestionPrefixes.source}(?:qui (?:t'a|vous a) (?:cree|concu)|qui a (?:cree|concu) atlas|qui est (?:ton|votre) createur|quel(?:le)? est (?:le nom de )?(?:ton|votre) createur|qui est (?:le )?createur d(?:'|e )atlas|comment (?:as tu|avez vous) ete (?:cree|concu))\\??$`),
    new RegExp(`${creatorQuestionPrefixes.source}qui est le createur\\??$`),
    /^(?:tu|vous) as ete (?:cree|concu) par qui\??$/,
    /^(?:ton|votre) createur(?:,? c'est| est) qui\??$/,
    /^(?:exauce jackson )?est(?:[- ]il| ce que) (?:ton|votre) createur\??$/,
  ].some((pattern) => pattern.test(normalizedQuery));
  if (creatorQuestion) {
    return { reply: 'Exaucé Jackson m’a créé.', toolsUsed };
  }

  const mapRequest = /\b(?:carte mentale|mind map|cartographie|knowledge map|carte de connaissances|strategic map|carte strategique|carte de projet)\b/.test(normalizedQuery)
    && /\b(?:ouvre|affiche|montre|cree|fais|construis|analyse|visualise|cartographie)\b/.test(normalizedQuery);
  if (mapRequest) {
    const mode = /\b(?:connaissance|knowledge)\b/.test(normalizedQuery)
      ? 'knowledge'
      : /\b(?:strategique|strategie|strategic)\b/.test(normalizedQuery)
        ? 'strategic'
        : /\b(?:projet|architecture|project)\b/.test(normalizedQuery)
          ? 'project'
          : 'mind';
    const subjectMatch = normalizedQuery.match(/\b(?:sur|concernant|autour de)\s+(.+)$/);
    const idea = (subjectMatch ? subjectMatch[1] : normalizedQuery)
      .replace(/^(?:atlas[, ]*)?(?:ouvre|affiche|montre|cree|fais|construis|analyse|visualise|cartographie)\s+/i, '')
      .replace(/^(?:une?\s+)?(?:carte mentale|mind map|cartographie cognitive|cartographie des connaissances|carte de connaissances|cartographie strategique|carte strategique|carte de projet)\b/i, '')
      .replace(/^(?:sur|de|pour|autour de)\s+/i, '')
      .replace(/^(?:mon idee|mon objectif|mon projet)\s*/i, '')
      .trim()
      .slice(0, 3000);
    const args = { mode, idea };
    const result = await executeTool('show_cognitive_map', args);
    toolsUsed.push({ name: 'show_cognitive_map', args, result });
    return {
      reply: `J’ouvre la cartographie ${mode === 'mind' ? 'mentale' : mode === 'knowledge' ? 'des connaissances' : mode === 'strategic' ? 'stratégique' : 'du projet'}${idea ? ` sur « ${idea} »` : ''}. Vérifie le sujet puis lance l’analyse.`,
      toolsUsed,
    };
  }

  if (/\batlas\b/.test(normalizedQuery) && /\b(?:signifie|signification|veut dire|acronyme|developpe)\b/.test(normalizedQuery)) {
    return {
      reply: 'En dehors de la mythologie, ATLAS signifie « Assistant de Traitement Logique et d’Analyse Stratégique ».',
      toolsUsed,
    };
  }

  if (/\bpile ou face\b/.test(normalizedQuery)
    || /\b(?:lance|lancer|jette|jeter|tire|tirer)\b.{0,24}\b(?:piece|pile|face)\b/.test(normalizedQuery)) {
    const res = await executeTool('flip_coin');
    toolsUsed.push({ name: 'flip_coin', args: {}, result: res });
    return { reply: `La pièce tombe sur ${res.value}.`, toolsUsed };
  }

  if (/\b(?:lance|lancer|jette|jeter|tire|tirer|roll)\b.{0,24}\b(?:de|dice|die)\b/.test(normalizedQuery)) {
    const res = await executeTool('roll_die');
    toolsUsed.push({ name: 'roll_die', args: {}, result: res });
    return { reply: `Le dé indique ${res.value}.`, toolsUsed };
  }

  const currencyMatch = userText.match(
    /\b(?:convertis?|convertir|conversion|combien\s+(?:font|fait|vaut|valent))\s+([\d][\d\s.,]*?)\s*([a-z]{3})\s+(?:en|vers|to)\s*([a-z]{3})\b/i
  );
  if (currencyMatch) {
    const rawAmount = currencyMatch[1].replace(/\s/g, '');
    const normalizedAmount = rawAmount.includes(',')
      ? rawAmount.replace(/\./g, '').replace(',', '.')
      : rawAmount;
    const args = {
      amount: Number(normalizedAmount),
      fromCurrency: currencyMatch[2],
      toCurrency: currencyMatch[3],
    };
    const res = await executeTool('convert_currency', args);
    toolsUsed.push({ name: 'convert_currency', args, result: res });
    if (res.error) return { reply: res.error, toolsUsed };

    const amountLabel = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format(res.amount);
    const convertedLabel = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format(res.convertedAmount);
    const quoteDescription = res.method === 'identity'
      ? 'les deux devises sont identiques'
      : `au dernier cours disponible (${new Date(res.quotedAt).toLocaleString('fr-FR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Africa/Kinshasa',
      })}). Cours indicatif Yahoo Finance, susceptible d’être retardé`;
    return {
      reply: `${amountLabel} ${res.fromCurrency} valent environ ${convertedLabel} ${res.toCurrency}, ${quoteDescription}.`,
      toolsUsed,
    };
  }

  if (/\b(?:ouvre|affiche|montre)\b.*\b(?:outils|menu|jeux|jeu|calculatrice|enregistreur|chronometre|minuteur|de|dice|piece|pile|face)\b/.test(normalizedQuery)) {
    const section = /\b(?:jeux|parties)\b/.test(normalizedQuery)
      ? 'games'
      : /\bcalculatrice\b/.test(normalizedQuery)
      ? 'calculator'
      : /\b(?:enregistreur|enregistrer)\b/.test(normalizedQuery)
        ? 'recorder'
        : /\b(?:chronometre|chrono)\b/.test(normalizedQuery)
          ? 'stopwatch'
          : /\bminuteur\b/.test(normalizedQuery)
            ? 'timer'
            : /\b(?:piece|pile|face)\b/.test(normalizedQuery)
              ? 'coin'
              : /\b(?:de|dice)\b/.test(normalizedQuery)
                ? 'dice'
                : 'all';
    const args = { section };
    const res = await executeTool('show_tools', args);
    toolsUsed.push({ name: 'show_tools', args, result: res });
    return {
      reply: section === 'recorder'
        ? 'J’ouvre l’enregistreur vocal. Pour protéger votre vie privée, l’enregistrement ne démarrera qu’après votre clic sur Enregistrer.'
        : section === 'all'
          ? 'J’ouvre le menu Atlas.'
          : section === 'games'
            ? 'J’ouvre le menu des jeux.'
          : section === 'dice'
            ? 'J’ouvre le dé à six faces. Demandez-moi de le lancer ou appuyez sur Lancer le dé.'
            : section === 'coin'
              ? 'J’ouvre la pièce pour jouer à pile ou face.'
              : `J’ouvre ${section === 'calculator' ? 'la calculatrice' : section === 'stopwatch' ? 'le chronomètre' : 'le minuteur'}.`,
      toolsUsed,
    };
  }

  const youtubeUrl = userText.match(/https:\/\/(?:www\.)?(?:youtube\.com\/[^\s]+|youtu\.be\/[^\s]+)/i)?.[0];
  if (
    /\b(?:ouvre|affiche|montre|cree|prepare)\b.*\b(?:document|word|excel|tableur|feuille de calcul)\b/.test(normalizedQuery)
    && !/\b(?:pdf|video|image|photo)\b/.test(normalizedQuery)
  ) {
    const res = await executeTool('show_documents');
    toolsUsed.push({ name: 'show_documents', args: {}, result: res });
    return {
      reply: 'J’ouvre le compositeur de documents. Le brouillon et les exports restent locaux; vérifiez le contenu avant de télécharger.',
      toolsUsed,
    };
  }

  if (/\b(?:ouvre|affiche|montre)\b.*\b(?:media|visuel|image|pdf|video|youtube|fichier)\b/.test(normalizedQuery)) {
    const args = youtubeUrl ? { youtubeUrl } : {};
    const res = await executeTool('show_media', args);
    toolsUsed.push({ name: 'show_media', args, result: res });
    return {
      reply: res.error || (youtubeUrl
        ? 'J’affiche la vidéo YouTube dans l’espace visuel.'
        : 'J’ouvre l’espace visuel. Choisissez un fichier local ou collez un lien YouTube.'),
      toolsUsed,
    };
  }

  if (/\b(?:quelles? applications?|logiciels?)\b.*\b(?:installees?|disponibles?)\b|\bapplications? installees?\b/.test(normalizedQuery)) {
    let res;
    try {
      res = await executeTool('list_installed_applications');
    } catch (error) {
      res = { error: error.message };
    }
    toolsUsed.push({ name: 'list_installed_applications', args: {}, result: res });
    const applications = res.applications || [];
    return {
      reply: res.error || (applications.length
        ? `J’ai trouvé ces applications : ${applications.slice(0, 30).join(', ')}${applications.length > 30 ? ', et d’autres.' : '.'}`
        : 'Je n’ai trouvé aucune application dans le menu Démarrer.'),
      toolsUsed,
    };
  }

  if (/\b(qui es[- ]tu|que peux[- ]tu faire|que sais[- ]tu faire)\b/.test(normalizedQuery)) {
    return {
      reply: 'Je suis Atlas, Assistant de Traitement Logique et d’Analyse Stratégique. Je peux consulter l’heure et la météo, gérer vos tâches, minuteurs et chronomètre, calculer, enregistrer votre voix localement depuis le panneau Outils, et vous aider avec les jeux et les applications.',
      toolsUsed,
    };
  }

  if (
    /\b(analyse predictive|prevision)\b/.test(normalizedQuery) ||
    /\b(anticipe|anticiper|prevois|prevoir)\b.*\b(besoins|environnement|ressources|situation)\b/.test(normalizedQuery)
  ) {
    const res = await executeTool('analyze_environment');
    toolsUsed.push({ name: 'analyze_environment', args: {}, result: res });
    return {
      reply: `Voici mon analyse indicative pour les ${res.horizonMinutes} prochaines minutes : ${res.needs.recommendations.join(' ')}`,
      toolsUsed,
    };
  }

  if (/\b(quitte|ferme|arrete)\b.*\b(?:mode )?ambiance\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform');
    toolsUsed.push({ name: 'show_holoform', args: {}, result: res });
    return {
      reply: 'Je quitte l’affichage ambiance et reviens à Atlas. La musique peut continuer dans le lecteur local.',
      toolsUsed,
    };
  }

  if (/\b(?:mode ambiance|ambiance lounge|ambiance tamisee|lumiere tamisee|eclairage tamise)\b/.test(normalizedQuery)) {
    const res = await executeTool('start_ambience');
    toolsUsed.push({ name: 'start_ambience', args: {}, result: res });
    const reply = res.musicStarted
      ? res.alreadyPlaying
        ? `Mode ambiance lounge activé. ${res.application} joue déjà votre sélection.`
        : `Mode ambiance lounge activé. Lecture lancée dans ${res.application}.`
      : `Mode ambiance lounge activé. ${res.error || 'Aucun lecteur musical local démarré.'}`;
    return { reply, toolsUsed };
  }

  if (/\b(quitte|ferme|arrete|cache|masque)\b.*\b(immersion|avatar|plein ecran)\b|\b(affiche|reviens|montre)\b.*\b(interface|tableau de bord|hud)\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform', { mode: 'abstract', immersive: false });
    toolsUsed.push({ name: 'show_holoform', args: { mode: 'abstract', immersive: false }, result: res });
    return { reply: 'Très bien. Je restaure l’interface complète et mon holoforme.', toolsUsed };
  }

  if (/\b(visage|miroir|blanche neige|avatar visage|portrait|buste|ta tete|ton apparence)\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform', { mode: 'face', immersive: true, expression: 'speaking' });
    toolsUsed.push({ name: 'show_holoform', args: { mode: 'face', immersive: true, expression: 'speaking' }, result: res });
    return { reply: 'Me voici sous la forme du visage miroir, prêt à échanger avec vous.', toolsUsed };
  }

  if (/\b(bonhomme|personnage|avatar qui marche|marche pour moi|transforme.*bonhomme)\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform', { mode: 'walker', immersive: true, expression: 'greeting' });
    toolsUsed.push({ name: 'show_holoform', args: { mode: 'walker', immersive: true, expression: 'greeting' }, result: res });
    return { reply: 'Très bien. Je prends forme animée et me mets en mouvement.', toolsUsed };
  }

  if (/\b(affiche|montre|mets|ouvre|voir|passe|bascule|reviens)\b.*\b(planete|globe|terre|monde)\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform', { mode: 'planet' });
    toolsUsed.push({ name: 'show_holoform', args: { mode: 'planet' }, result: res });
    return { reply: 'Très bien. Voici la représentation planétaire.', toolsUsed };
  }

  if (/\b(retour|retourne|reviens|affiche|ouvre|montre|passe|bascule)\b.*\b(holoforme|forme abstraite|accueil|ecran principal)\b/.test(normalizedQuery)) {
    const res = await executeTool('show_holoform', { mode: 'abstract' });
    toolsUsed.push({ name: 'show_holoform', args: { mode: 'abstract' }, result: res });
    return { reply: 'Bien sûr. Voici mon holoforme.', toolsUsed };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(bataille navale|battleship)\b/.test(normalizedQuery)) {
    const res = await executeTool('battleship_new_game');
    toolsUsed.push({ name: 'battleship_new_game', args: {}, result: res });
    return {
      reply: res.error || 'Bataille navale lancée. Choisissez une coordonnée de A1 à J10 pour tirer.',
      toolsUsed,
    };
  }

  const battleMove = normalizedQuery.match(/\b(?:tire|attaque|vise|joue)\b(?:\s+(?:sur|en|la case))?\s*([a-j])\s*(10|[1-9])\b/);
  if (battleMove) {
    const position = `${battleMove[1].toUpperCase()}${battleMove[2]}`;
    const res = await executeTool('battleship_play_move', { position });
    toolsUsed.push({ name: 'battleship_play_move', args: { position }, result: res });
    return {
      reply: res.error || `${position} : ${res.playerShot.hit ? 'touché' : 'à l’eau'}${res.playerShot.sunk ? ', navire coulé' : ''}. Atlas a tiré en ${res.atlasShot || 'attente'}${res.state.gameOver ? `. ${res.state.statusText}` : '.'}`,
      toolsUsed,
    };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(demineur|minesweeper)\b/.test(normalizedQuery)) {
    const res = await executeTool('minesweeper_new_game');
    toolsUsed.push({ name: 'minesweeper_new_game', args: {}, result: res });
    return {
      reply: res.error || 'Démineur lancé. Le premier clic est toujours sûr. Révélez une case de A1 à I9.',
      toolsUsed,
    };
  }

  const mineAction = normalizedQuery.match(/\b(revele|ouvre|marque|drapeau|case)\s+(?:la\s+)?([a-i])\s*([1-9])\b/);
  if (mineAction && (/\b(demineur|minesweeper|revele|ouvre|marque|drapeau)\b/.test(normalizedQuery))) {
    const position = `${mineAction[2].toUpperCase()}${mineAction[3]}`;
    const isFlag = /^(marque|drapeau)$/.test(mineAction[1]);
    const toolName = isFlag ? 'minesweeper_toggle_flag' : 'minesweeper_reveal';
    const args = { position };
    const res = await executeTool(toolName, args);
    toolsUsed.push({ name: toolName, args, result: res });
    if (res.error) return { reply: res.error, toolsUsed };
    if (isFlag) {
      return { reply: `Drapeau ${res.flagged ? 'posé' : 'retiré'} en ${position}.`, toolsUsed };
    }
    const row = Number(mineAction[3]) - 1;
    const column = mineAction[2].toUpperCase().charCodeAt(0) - 65;
    const cell = res.state.board[row][column];
    return {
      reply: cell.mine
        ? `Mine révélée en ${position}. ${res.state.statusText}`
        : cell.adjacent
          ? `${position} est sûre; ${cell.adjacent} mine(s) voisine(s).`
          : `${position} est sûre et vide; les cases voisines ont été révélées.`,
      toolsUsed,
    };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(morpion|tic tac toe)\b/.test(normalizedQuery)) {
    const res = await executeTool('tic_tac_toe_new_game');
    toolsUsed.push({ name: 'tic_tac_toe_new_game', args: {}, result: res });
    return { reply: 'Partie de morpion lancée. Vous jouez les Croix. Choisissez une case de 1 à 9.', toolsUsed };
  }

  const ticMove = normalizedQuery.match(/\bcase\s*(?:numero\s*)?([1-9])\b/) || normalizedQuery.match(/\bmorpion\s*([1-9])\b/);
  if (ticMove) {
    const position = ticMove[1];
    const res = await executeTool('tic_tac_toe_play_move', { position });
    toolsUsed.push({ name: 'tic_tac_toe_play_move', args: { position }, result: res });
    return {
      reply: res.error
        ? res.error
        : res.state?.winner
          ? res.state.statusText
          : res.state?.isDraw
            ? 'Match nul.'
            : `Votre coup est joué en case ${position}. J’ai joué en case ${res.atlasMove}. À vous.`,
      toolsUsed,
    };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(puissance 4|puissance quatre|4 en ligne|quatre en ligne)\b/.test(normalizedQuery)) {
    const res = await executeTool('connect_four_new_game');
    toolsUsed.push({ name: 'connect_four_new_game', args: {}, result: res });
    return { reply: 'Partie de puissance 4 lancée. Vous avez les jetons rouges. Choisissez une colonne de 1 à 7.', toolsUsed };
  }

  const connectMove = normalizedQuery.match(/\bcolonne\s*(?:numero\s*)?([1-7])\b/) || normalizedQuery.match(/\bpuissance\s*(?:4|quatre)\s*([1-7])\b/);
  if (connectMove) {
    const column = connectMove[1];
    const res = await executeTool('connect_four_play_move', { column });
    toolsUsed.push({ name: 'connect_four_play_move', args: { column }, result: res });
    return {
      reply: res.error
        ? res.error
        : res.state?.winner
          ? res.state.statusText
          : res.state?.isDraw
            ? 'Match nul.'
            : `Votre jeton est tombé dans la colonne ${column}. J’ai joué dans la colonne ${res.atlasMove?.column}. À vous.`,
      toolsUsed,
    };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(partie d'echecs|jeu d'echecs|echecs)\b/.test(normalizedQuery)) {
    const playerColor = /\b(noir|noirs|noire|noires)\b/.test(normalizedQuery) ? 'b' : 'w';
    const res = await executeTool('chess_new_game', { playerColor });
    toolsUsed.push({ name: 'chess_new_game', args: { playerColor }, result: res });
    return {
      reply: res.atlasFirstMove
        ? `Partie d’échecs lancée. J’ouvre avec ${res.atlasFirstMove}. À vous.`
        : 'Partie d’échecs lancée. Vous avez les Blancs.',
      toolsUsed,
    };
  }

  const chessMoveMatch = userText.match(/^(?:je joue|joue|mon coup(?: est)?)(?: aux echecs)?\s+(.+)$/i);
  if (chessMoveMatch && (/[a-h][1-8]/i.test(chessMoveMatch[1]) || /\broque\b/i.test(chessMoveMatch[1]))) {
    const move = chessMoveMatch[1].trim();
    const res = await executeTool('chess_play_move', { move });
    toolsUsed.push({ name: 'chess_play_move', args: { move }, result: res });
    return {
      reply: res.error
        || (res.state?.isCheckmate
          ? 'Échec et mat. La partie est terminée.'
          : res.atlasMove?.san
            ? `Je réponds par ${res.atlasMove.san}.`
            : 'Votre coup est joué.'),
      toolsUsed,
    };
  }

  if (/\b(nouvelle|lance|demarre|commence).*\b(partie de dames|jeu de dames|dames internationales)\b/.test(normalizedQuery)) {
    const playerColor = /\b(noir|noirs|noire|noires)\b/.test(normalizedQuery) ? 'b' : 'w';
    const res = await executeTool('checkers_new_game', { playerColor });
    toolsUsed.push({ name: 'checkers_new_game', args: { playerColor }, result: res });
    return {
      reply: res.atlasMove
        ? `Partie de dames internationales lancée. J’ouvre avec ${res.atlasMove.notation}. À vous.`
        : 'Partie de dames internationales lancée. Vous avez les Blancs.',
      toolsUsed,
    };
  }

  if (/\b(plateau de dames|position de dames|etat de la partie de dames)\b/.test(normalizedQuery)) {
    const res = await executeTool('checkers_get_board');
    toolsUsed.push({ name: 'checkers_get_board', args: {}, result: res });
    return { reply: `${res.statusText}. ${res.legalMoves.length} coup(s) légal(aux) disponible(s).`, toolsUsed };
  }

  const checkersMoveMatch = userText.match(/^(?:je joue|joue|mon coup)\s+(.+)$/i);
  if (checkersMoveMatch && (/\d/.test(checkersMoveMatch[1]) || /\b[a-j](?:10|[1-9])\b/i.test(checkersMoveMatch[1]))) {
    const move = checkersMoveMatch[1].trim();
    const res = await executeTool('checkers_play_move', { move });
    toolsUsed.push({ name: 'checkers_play_move', args: { move }, result: res });
    return {
      reply: res.atlasMove
        ? `Je réponds par ${res.atlasMove.notation}.`
        : 'Votre coup est joué.',
      toolsUsed,
    };
  }

  const calculationMatch = userText.match(/(?:calcule|combien font|combien fait|résous|resous)\s+([\d\s()+*/%^.,×÷-]+)/i);
  if (calculationMatch) {
    const res = await executeTool('calculate', { expression: calculationMatch[1].trim() });
    toolsUsed.push({ name: 'calculate', args: { expression: calculationMatch[1].trim() }, result: res });
    return { reply: `Le résultat est ${res.result}.`, toolsUsed };
  }

  if (/\b(?:chronometre|chrono)\b/.test(normalizedQuery)) {
    const resetRequested = /\b(?:reinitialise|reinitialiser|remets?(?: le)? a zero|mets?(?: le)? a zero)\b/.test(normalizedQuery);
    const pauseRequested = /\b(?:pause|arrete|stoppe|stop)\b/.test(normalizedQuery);
    const queryRequested = /\b(?:combien|temps|etat|affiche|indique)\b/.test(normalizedQuery)
      && !/\b(?:demarre|lance|reprends|continue)\b/.test(normalizedQuery);
    const toolName = resetRequested
      ? 'reset_stopwatch'
      : pauseRequested
        ? 'pause_stopwatch'
        : queryRequested
          ? 'get_stopwatch'
          : 'start_stopwatch';
    const res = await executeTool(toolName);
    toolsUsed.push({ name: toolName, args: {}, result: res });
    const elapsedSeconds = Math.floor(res.elapsedMs / 1000);
    const hours = String(Math.floor(elapsedSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((elapsedSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(elapsedSeconds % 60).padStart(2, '0');
    const readableTime = `${hours}:${minutes}:${seconds}`;
    const reply = resetRequested
      ? 'Chronomètre remis à zéro.'
      : pauseRequested
        ? `Chronomètre en pause à ${readableTime}.`
        : queryRequested
          ? `Le chronomètre est ${res.running ? 'en marche' : 'en pause'} à ${readableTime}.`
          : 'Chronomètre démarré.';
    return { reply, toolsUsed };
  }

  const taskAddMatch = userText.match(/^(?:ajoute|crée|cree|note)\s+(?:une?\s+)?t[âa]che\s*:?\s*(.+)$/i);
  if (taskAddMatch) {
    const title = taskAddMatch[1].trim();
    const res = await executeTool('manage_tasks', { action: 'add', title });
    toolsUsed.push({ name: 'manage_tasks', args: { action: 'add', title }, result: res });
    return {
      reply: res.error || `C’est noté : « ${title} » a été ajouté à vos tâches.`,
      toolsUsed,
    };
  }

  const taskCompleteMatch = userText.match(/^(?:termine|complète|complete|coche)\s+(?:la\s+)?t[âa]che\s*:?\s*(.+)$/i);
  if (taskCompleteMatch) {
    const title = taskCompleteMatch[1].trim();
    const res = await executeTool('manage_tasks', { action: 'complete', title });
    toolsUsed.push({ name: 'manage_tasks', args: { action: 'complete', title }, result: res });
    return { reply: res.error || `La tâche « ${title} » est terminée.`, toolsUsed };
  }

  const taskRemoveMatch = userText.match(/^(?:supprime|efface)\s+(?:la\s+)?t[âa]che\s*:?\s*(.+)$/i);
  if (taskRemoveMatch) {
    const title = taskRemoveMatch[1].trim();
    const res = await executeTool('manage_tasks', { action: 'remove', title });
    toolsUsed.push({ name: 'manage_tasks', args: { action: 'remove', title }, result: res });
    return {
      reply: res.error || `${res.removedCount} tâche${res.removedCount === 1 ? '' : 's'} supprimée${res.removedCount === 1 ? '' : 's'}.`,
      toolsUsed,
    };
  }

  if (/\b(tâches|taches|liste des tâches|liste des taches)\b/.test(normalizedQuery)) {
    const res = await executeTool('manage_tasks', { action: 'list' });
    toolsUsed.push({ name: 'manage_tasks', args: { action: 'list' }, result: res });
    const openTasks = res.tasks.filter((task) => !task.done);
    return {
      reply: openTasks.length
        ? `Voici vos tâches en cours : ${openTasks.map((task) => task.title).join('; ')}.`
        : 'Vous n’avez aucune tâche en cours.',
      toolsUsed,
    };
  }

  const rememberMatch = userText.match(/^(?:retiens|souviens-toi|mémorise|memorise)(?:\s+que)?\s+(.+)$/i);
  if (rememberMatch) {
    const value = rememberMatch[1].trim();
    const key = `note_${Date.now().toString(36)}`;
    const res = await executeTool('remember_fact', { key, value });
    toolsUsed.push({ name: 'remember_fact', args: { key, value }, result: res });
    return { reply: res.error || 'Je le retiendrai.', toolsUsed };
  }

  const forgetMemoryMatch = userText.match(/^(?:oublie|efface|supprime)\s+(?:le\s+)?souvenir\s*:?\s*(.+)$/i);
  if (forgetMemoryMatch) {
    const key = forgetMemoryMatch[1].trim().toLowerCase().replace(/\s+/g, '_');
    const res = await executeTool('forget_memory', { key });
    toolsUsed.push({ name: 'forget_memory', args: { key }, result: res });
    return {
      reply: res.error || (res.deleted ? 'J’ai supprimé ce souvenir.' : 'Je n’ai trouvé aucun souvenir avec cette clé.'),
      toolsUsed,
    };
  }

  if (/\b(qu'as-tu retenu|que sais-tu sur moi|quels souvenirs|souviens-tu)\b/.test(normalizedQuery)) {
    const res = await executeTool('recall_memory');
    toolsUsed.push({ name: 'recall_memory', args: {}, result: res });
    const memories = res.memories || [];
    return {
      reply: memories.length
        ? `Voici ce que j’ai retenu : ${memories.map((memory) => memory.value).join('; ')}.`
        : 'Je n’ai encore rien mémorisé.',
      toolsUsed,
    };
  }

  const visitPageMatch = userText.match(/^(?:visite|lis(?:\s+la\s+page)?|résume|resume|consulte)\s+(https?:\/\/\S+|[a-z0-9.-]+\.[a-z]{2,}(?:\/\S*)?)$/i);
  if (visitPageMatch) {
    const url = visitPageMatch[1].trim();
    try {
      const res = await executeTool('fetch_webpage', { url });
      toolsUsed.push({ name: 'fetch_webpage', args: { url }, result: res });
      return {
        reply: res.ok
          ? `${res.title || res.url} : ${(res.excerpt || '').slice(0, 600)}`
          : res.error || 'Impossible de lire cette page web.',
        toolsUsed,
      };
    } catch (error) {
      return { reply: error.message || 'URL invalide ou inaccessible.', toolsUsed };
    }
  }

  if (/^(recherche sur internet|cherche sur internet|google|actualités|actualites|news)\b/i.test(normalizedQuery)) {
    const query = userText.replace(/^(?:recherche sur internet|cherche sur internet|google|actualités|actualites|news)\s*/i, '').trim() || 'Congo Brazzaville';
    const res = await executeTool('web_search', { query, limit: 4 });
    toolsUsed.push({ name: 'web_search', args: { query }, result: res });
    const top = (res.results || []).slice(0, 3);
    return {
      reply: top.length
        ? top.map((item) => `${item.title}${item.snippet ? ` — ${item.snippet}` : ''}`).join(' | ')
        : res.message || 'Aucun résultat trouvé sur le web.',
      toolsUsed,
    };
  }

  if (/^(recherche|cherche|qu'est-ce que|qu'est ce que|qui est|définis|definis|définition de|definition de)\b/i.test(normalizedQuery)) {
    const query = userText.replace(/^(?:recherche|cherche|qu'est-ce que|qu'est ce que|qui est|définis|definis|définition de|definition de)\s*/i, '').trim();
    const res = await executeTool('search_knowledge', { query });
    toolsUsed.push({ name: 'search_knowledge', args: { query }, result: res });
    return {
      reply: res.extract
        ? `${res.title} : ${res.extract}`
        : res.snippet || res.message || 'Je n’ai pas trouvé de résultat pertinent.',
      toolsUsed,
    };
  }

  const stripQuotes = (value) => value.trim().replace(/^[«“"'`]|[»”"'`]$/g, '').trim();
  const inspectApplicationMatch = userText.match(/^(?:inspecte|examine|montre les contrôles de|quels contrôles sont disponibles dans)\s+(.+)$/i);
  if (inspectApplicationMatch) {
    const application = stripQuotes(inspectApplicationMatch[1].replace(/^l['’]application\s+/i, ''));
    const args = { application, action: 'inspect' };
    let res;
    try {
      res = await executeTool('interact_with_application', args);
    } catch (error) {
      res = { error: error.message };
    }
    toolsUsed.push({ name: 'interact_with_application', args, result: res });
    const controls = res.controls || [];
    return {
      reply: res.error || (controls.length
        ? `La fenêtre ${res.application} est prête. Contrôles accessibles : ${controls.map((item) => `${item.type} « ${item.name} »`).join(', ')}.`
        : `La fenêtre ${res.application} est ouverte, mais je n’y trouve aucun contrôle accessible.`),
      toolsUsed,
    };
  }

  const typeTextMatch = userText.match(/^(?:tape|écris|ecris|saisis)\s+(.+?)\s+dans\s+(?:le champ\s+)?(.+?)\s+(?:de|dans)\s+(.+)$/i);
  if (typeTextMatch) {
    const args = {
      application: stripQuotes(typeTextMatch[3].replace(/^l['’]application\s+/i, '')),
      action: 'type_text',
      control: stripQuotes(typeTextMatch[2]),
      text: stripQuotes(typeTextMatch[1]),
    };
    let res;
    try {
      res = await executeTool('interact_with_application', args);
    } catch (error) {
      res = { error: error.message };
    }
    toolsUsed.push({ name: 'interact_with_application', args: { ...args, text: '[masqué]' }, result: res });
    return {
      reply: res.error || `Texte saisi dans « ${args.control} » de ${res.application}.`,
      toolsUsed,
    };
  }

  const clickButtonMatch = userText.match(/^(?:clique|appuie)\s+sur\s+(?:le bouton\s+)?(.+?)\s+(?:dans|de)\s+(.+)$/i);
  if (clickButtonMatch) {
    const args = {
      application: stripQuotes(clickButtonMatch[2].replace(/^l['’]application\s+/i, '')),
      action: 'click_button',
      control: stripQuotes(clickButtonMatch[1]),
    };
    let res;
    try {
      res = await executeTool('interact_with_application', args);
    } catch (error) {
      res = { error: error.message };
    }
    toolsUsed.push({ name: 'interact_with_application', args, result: res });
    return {
      reply: res.error || `J’ai activé « ${args.control} » dans ${res.application}.`,
      toolsUsed,
    };
  }

  const openMatch = userText.match(/^(?:(?:s'il te plaît|s’il te plaît|peux-tu|pourrais-tu)\s+)?(?:ouvre|ouvrir|lance|démarre|demarre)\s+(.+)$/i);
  if (openMatch) {
    const target = openMatch[1]
      .replace(/^(?:(?:l['’]application|application|app|mon|ma|mes|le|la)\s+)/i, '')
      .trim();
    const isFolder = /\b(dossier|répertoire|repertoire|téléchargements|telechargements|bureau|documents|images|musique|vidéos|videos)\b/i.test(target);
    const folder = target.replace(/^(?:dossier|répertoire|repertoire)\s*/i, '');
    const toolName = isFolder ? 'open_folder' : (/^(https?:\/\/|www\.)/i.test(target) || /^(google|youtube|github|gmail|wikipedia|aistudio)$/i.test(target) ? 'open_url' : 'launch_application');
    const args = { [toolName === 'open_folder' ? 'folder' : toolName === 'open_url' ? 'url' : 'application']: isFolder ? folder : target };
    const res = await executeTool(toolName, args);
    toolsUsed.push({ name: toolName, args, result: res });
    return { reply: res.error || (res.opened || res.launched ? 'C’est fait.' : 'Je n’ai pas pu effectuer cette action.'), toolsUsed };
  }

  if (/(heure|date|jour)/.test(q)) {
    const res = await executeTool('get_current_datetime');
    toolsUsed.push({ name: 'get_current_datetime', args: {}, result: res });
    if (res.error) return { reply: res.error, toolsUsed };
    return { reply: `Nous sommes le ${res.readableFr}.`, toolsUsed };
  }

  if (/(météo|meteo|temps fait|quel temps|température)/.test(q)) {
    const cityMatch = userText.match(/(?:à|a|pour|sur)\s+([A-ZÀ-ÿa-zà-ÿ\-'\s]{2,30})/i);
    const cityCandidate = cityMatch?.[1];
    const city = cityCandidate
      ?.replace(/\s+\b(?:aujourd'hui|demain|actuellement|maintenant|ce matin|ce soir)\b.*$/i, '')
      .trim();
    const args = city ? { city } : location || { city: cfg.city };
    const res = await executeTool('get_weather', args);
    toolsUsed.push({ name: 'get_weather', args, result: res });
    if (res.error) return { reply: res.error, toolsUsed };
    return {
      reply: `À ${res.city}, il fait actuellement ${res.temperatureC} degrés avec un ${res.condition}. Le vent souffle à ${res.windKmh} kilomètres-heure.`,
      toolsUsed,
    };
  }

  if (/(système|systeme|ram|mémoire|cpu|pc|statut|état)/.test(q)) {
    const res = await executeTool('get_system_status');
    toolsUsed.push({ name: 'get_system_status', args: {}, result: res });
    return {
      reply: `Tous les systèmes locaux sont opérationnels. Mémoire utilisée à ${res.memoryUsagePercent} pour cent, soit ${res.memoryUsedGb} gigaoctets sur ${res.memoryTotalGb}, sur ${res.cpuCores} cœurs logiques.`,
      toolsUsed,
    };
  }

  if (/\b(?:annule|arrete|stoppe)\b.*\b(?:minuteur|timer)\b/.test(normalizedQuery)) {
    const res = await executeTool('cancel_timer');
    toolsUsed.push({ name: 'cancel_timer', args: {}, result: res });
    return {
      reply: res.error || `Minuteur « ${res.label} » annulé.`,
      toolsUsed,
    };
  }

  if (/(minuteur|timer)/.test(q)) {
    const m = q.match(/(\d+)\s*(seconde|minute|heure)/);
    if (m) {
      const n = Number(m[1]);
      const mult = m[2].startsWith('heure') ? 3600 : m[2].startsWith('minute') ? 60 : 1;
      const res = await executeTool('set_timer', { seconds: n * mult, label: 'Minuteur vocal' });
      toolsUsed.push({ name: 'set_timer', args: { seconds: n * mult }, result: res });
      return { reply: `Minuteur réglé sur ${m[1]} ${m[2]}s. Je te préviendrai dès que ce sera terminé.`, toolsUsed };
    }
  }

  if (/(bonjour|salut|bonsoir|coucou|atlas)/.test(q) && q.length < 40) {
    return {
      reply: cfg.userName
        ? `Bonjour ${cfg.userName}. Atlas est en ligne et prêt à vous aider.`
        : 'Bonjour. Atlas est en ligne et prêt à vous aider.',
      toolsUsed,
    };
  }

  return {
    reply: 'Je peux vous aider avec l’heure, la météo, les recherches, la mémoire, les tâches, les minuteurs, le chronomètre, les calculs et les applications disponibles sur ce PC. Le panneau Outils contient aussi un enregistreur vocal local. Pouvez-vous préciser votre demande ?',
    toolsUsed,
  };
}

export async function invokeProvider(provider, userText, history, cfg, location) {
  if (provider === 'groq' && cfg.groqApiKey) {
    const candidates = [...new Set([cfg.groqModel || 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'])];
    let groqErr = null;
    for (const model of candidates) {
      try {
        return await runOpenAILoop({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: cfg.groqApiKey,
          model,
          userText,
          history,
          cfg,
          location,
          compact: true,
          maxTokens: 450,
        });
      } catch (err) {
        groqErr = err;
        if (!/(429|404|413|rate limit|tokens per minute|request too large|model_not_found|decommissioned|overloaded)/i.test(err.message || '')) {
          throw err;
        }
      }
    }
    throw groqErr;
  }
  if (provider === 'mistral' && cfg.mistralApiKey) {
    return runOpenAILoop({
      endpoint: 'https://api.mistral.ai/v1/chat/completions',
      apiKey: cfg.mistralApiKey,
      model: cfg.mistralModel || 'mistral-small-latest',
      userText,
      history,
      cfg,
      location,
    });
  }
  if (provider === 'gemini' && cfg.geminiApiKey) {
    const candidates = [...new Set([cfg.geminiTextModel || 'gemini-3.5-flash', 'gemini-3.5-flash', 'gemini-flash-latest'])];
    let geminiErr = null;
    for (const model of candidates) {
      try {
        return await runGeminiRestLoop({
          apiKey: cfg.geminiApiKey,
          model,
          userText,
          history,
          cfg,
          location,
        });
      } catch (err) {
        geminiErr = err;
      }
    }
    throw geminiErr;
  }
  if (provider === 'openrouter' && cfg.openRouterApiKey) {
    return runOpenAILoop({
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: cfg.openRouterApiKey,
      model: cfg.openRouterModel || 'openrouter/free',
      userText,
      history,
      cfg,
      location,
      compact: true,
      maxTokens: 500,
      extraHeaders: {
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'Atlas Assistant',
      },
    });
  }
  if (provider === 'openai' && cfg.openAiApiKey) {
    return runOpenAILoop({
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: cfg.openAiApiKey,
      model: cfg.openAiModel || 'gpt-4.1-mini',
      userText,
      history,
      cfg,
      location,
    });
  }
  if (provider === 'anthropic' && cfg.anthropicApiKey) {
    return runAnthropicLoop({
      apiKey: cfg.anthropicApiKey,
      model: cfg.anthropicModel || 'claude-sonnet-4-5',
      userText,
      history,
      cfg,
      location,
    });
  }
  return null;
}

export async function processTextTurn(userText, history = [], { withTts = true, location = null } = {}) {
  if (isStandbyPhrase(userText)) {
    return { reply: '', toolsUsed: [], sleepRequested: true, ttsAudioBase64: null, ttsMimeType: null };
  }
  assertNotEmergencyStopped();
  assertMachinePermission('voiceAndChat');
  const abortController = new AbortController();
  const unregisterAbort = registerActiveAbortController(abortController);
  try {
    return await processTextTurnWithSignal(userText, history, { withTts, location, signal: abortController.signal });
  } catch (err) {
    throw new Error(redactSensitiveData(err.message || 'Erreur traitement IA.'));
  } finally {
    unregisterAbort();
  }
}

const UI_STAGE_TOOLS = new Set([
  'show_holoform',
  'show_tools',
  'show_media',
  'show_documents',
  'show_cognitive_map',
  'start_ambience',
  'chess_new_game',
  'checkers_new_game',
  'tic_tac_toe_new_game',
  'connect_four_new_game',
  'battleship_new_game',
  'minesweeper_new_game',
]);

export function classifySpontaneousAvatar(userText = '', _replyText = '') {
  const normUser = String(userText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’]/g, "'");

  if (/\b(quitte|ferme|arrete|cache|masque)\b.*\b(immersion|avatar|plein ecran)\b|\b(affiche|reviens|montre)\b.*\b(interface|tableau de bord|hud)\b/.test(normUser)) {
    return { mode: 'abstract', immersive: false, expression: 'neutral' };
  }
  if (/\b(visage|portrait|buste|ta tete|ton apparence|miroir|blanche neige)\b/.test(normUser)) {
    return { mode: 'face', immersive: true, expression: 'speaking' };
  }
  if (/\b(bonhomme|personnage|avatar qui marche|marche pour moi|transforme.*bonhomme)\b/.test(normUser)) {
    return { mode: 'walker', immersive: true, expression: 'greeting' };
  }

  // Trigger spontaneously ONLY on clear deep philosophical, storytelling, or active mission user prompts
  if (/\b(partons en mission|explore ce parcours|fais une promenade|mode aventure|mets[- ]toi en marche)\b/.test(normUser)) {
    return { mode: 'walker', immersive: true, expression: 'speaking' };
  }

  if (/\b(raconte[- ]moi une histoire|philosophie|as[- ]tu une conscience|qui es[- ]tu vraiment|parle[- ]moi de toi)\b/.test(normUser)) {
    return { mode: 'face', immersive: true, expression: 'speaking' };
  }

  return null;
}

async function processTextTurnWithSignal(userText, history = [], { withTts = true, location = null, signal } = {}) {
  if (signal?.aborted) {
    throw new Error('Traitement interrompu par arrêt d’urgence.');
  }

  const deviceLocation = location
    && Number.isFinite(Number(location.latitude))
    && Number.isFinite(Number(location.longitude))
    && Math.abs(Number(location.latitude)) <= 90
    && Math.abs(Number(location.longitude)) <= 180
    ? { latitude: Number(location.latitude), longitude: Number(location.longitude) }
    : null;
  const cfg = loadConfig();
  const defaultOrder = ['groq', 'gemini', 'openrouter', 'openai', 'anthropic', 'mistral'];
  const preferred = cfg.llmProvider && cfg.llmProvider !== 'auto' ? [cfg.llmProvider] : [];
  const chain = [...new Set([...preferred, ...defaultOrder])];

  let result = null;
  let lastError = null;

  for (const provider of chain) {
    try {
      const attempt = await invokeProvider(provider, userText, history, cfg, deviceLocation);
      if (attempt) {
        result = attempt;
        break;
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (!result) {
    result = await runLocalFallback(userText, cfg, deviceLocation);
    if (lastError && (!result.toolsUsed || result.toolsUsed.length === 0)) {
      result = {
        ...result,
        reply: `Les API cloud étant momentanément inaccessibles, j’utilise le mode local de secours. ${result.reply}`,
        fallbackUsed: true,
      };
    }
  }

  let avatarState = null;
  const hadUiStageTool = Array.isArray(result.toolsUsed) && result.toolsUsed.some((t) => UI_STAGE_TOOLS.has(t.name));
  if (!hadUiStageTool) {
    const spontaneous = classifySpontaneousAvatar(userText, result.reply);
    if (spontaneous) {
      avatarState = spontaneous;
      await executeTool('show_holoform', spontaneous);
    }
  } else {
    const explicitHolo = [...(result.toolsUsed || [])].reverse().find((t) => t.name === 'show_holoform');
    if (explicitHolo?.result) avatarState = explicitHolo.result;
  }

  let ttsAudioBase64 = null;
  let ttsMimeType = null;
  if (withTts && result.reply) {
    try {
      const ttsResult = await synthesizeSpeech(result.reply, cfg);
      if (ttsResult?.audio?.length > 0) {
        ttsAudioBase64 = ttsResult.audio.toString('base64');
        ttsMimeType = ttsResult.mimeType || 'audio/mpeg';
      }
    } catch {
      // Frontend falls back to browser speechSynthesis if all server TTS providers are unreachable
      ttsAudioBase64 = null;
      ttsMimeType = null;
    }
  }

  return {
    reply: result.reply,
    toolsUsed: result.toolsUsed,
    avatarState,
    ttsAudioBase64,
    ttsMimeType,
  };
}
