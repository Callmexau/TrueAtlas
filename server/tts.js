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
    }, 15000);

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
