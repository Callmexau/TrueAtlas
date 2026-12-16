import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const AVAILABLE_TTS_VOICES = [
  { id: 'fr-FR-HenriNeural', label: 'Henri (FR - Grave & Posé, style JARVIS)' },
  { id: 'fr-FR-RemyMultilingualNeural', label: 'Rémy (FR - Naturel & Chaleureux)' },
  { id: 'fr-FR-VivienneMultilingualNeural', label: 'Vivienne (FR - Élégante)' },
  { id: 'fr-FR-DeniseNeural', label: 'Denise (FR - Claire)' },
  { id: 'fr-CA-AntoineNeural', label: 'Antoine (FR-CA - Posé)' },
];

/**
 * Cleans markdown / symbols so TTS reads naturally.
 */
export function sanitizeForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' bloc de code omis. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Synthesizes French speech via Microsoft Edge Neural TTS (free, no API key).
 * Returns a Buffer containing MP3 audio.
 */
export async function synthesizeEdgeTts(text, voice = 'fr-FR-HenriNeural') {
  const cleanText = sanitizeForSpeech(text);
  if (!cleanText) {
    return Buffer.alloc(0);
  }

  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

  const { audioStream } = tts.toStream(cleanText);
  const chunks = [];

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Edge TTS timeout'));
    }, 5000);

    audioStream.on('data', (chunk) => chunks.push(chunk));
    audioStream.on('end', () => {
      clearTimeout(timer);
      resolve();
    });
    audioStream.on('closed', () => {
      clearTimeout(timer);
      resolve();
    });
    audioStream.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return Buffer.concat(chunks);
}

/**
 * Wraps raw signed 16-bit little-endian PCM bytes in a standard RIFF/WAVE header.
 */
export function pcm16ToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function resolveGeminiVoiceName(edgeVoice = '') {
  return /(Vivienne|Denise)/i.test(edgeVoice) ? 'Aoede' : 'Charon';
}

/**
 * Synthesizes speech via Gemini 2.5 Flash Preview TTS and returns playable WAV audio.
 */
export async function synthesizeGeminiTts(
  text,
  {
    apiKey,
    voiceName = 'Charon',
    model = 'gemini-2.5-flash-preview-tts',
    fetchImpl = globalThis.fetch,
  } = {},
) {
  const cleanText = sanitizeForSpeech(text);
  if (!cleanText) {
    return { audio: Buffer.alloc(0), mimeType: 'audio/wav', provider: 'gemini-tts' };
  }
  if (!apiKey) {
    throw new Error('Clé Gemini manquante pour Gemini TTS.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: cleanText }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erreur Gemini TTS (${res.status}) : ${errText}`);
  }

  const data = await res.json();
  const inlineData = data?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData;
  if (!inlineData?.data) {
    throw new Error('Réponse audio Gemini TTS vide.');
  }

  const rawBuffer = Buffer.from(inlineData.data, 'base64');
  const rawMime = String(inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000');
  if (/audio\/(L16|pcm)/i.test(rawMime)) {
    const rateMatch = rawMime.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    return {
      audio: pcm16ToWav(rawBuffer, sampleRate),
      mimeType: 'audio/wav',
      provider: 'gemini-tts',
    };
  }

  return {
    audio: rawBuffer,
    mimeType: rawMime.split(';')[0] || 'audio/wav',
    provider: 'gemini-tts',
  };
}

/**
 * Synthesizes speech using Edge TTS first, then automatically falls back to Gemini TTS.
 */
export async function synthesizeSpeech(
  text,
  cfg = {},
  {
    edgeTts = synthesizeEdgeTts,
    geminiTts = synthesizeGeminiTts,
  } = {},
) {
  const cleanText = sanitizeForSpeech(text);
  if (!cleanText) {
    return { audio: Buffer.alloc(0), mimeType: 'audio/mpeg', provider: 'none' };
  }

  const voice = cfg?.ttsVoice || 'fr-FR-HenriNeural';
  let lastError = null;

  try {
    const mp3 = await edgeTts(cleanText, voice);
    if (mp3 && mp3.length > 0) {
      return { audio: mp3, mimeType: 'audio/mpeg', provider: 'edge' };
    }
  } catch (err) {
    lastError = err;
  }

  if (cfg?.geminiApiKey) {
    return geminiTts(cleanText, {
      apiKey: cfg.geminiApiKey,
      voiceName: resolveGeminiVoiceName(voice),
    });
  }

  throw lastError || new Error('Synthèse vocale indisponible.');
}
