import WebSocket from 'ws';
import { loadConfig } from './config.js';
import { buildAtlasSystemPrompt } from './persona.js';
import { executeTool, getGeminiTools } from './tools.js';
import { assertNotEmergencyStopped, registerActiveLiveSocket } from './emergencyStop.js';
import { assertMachinePermission, getCurrentMachineId, runWithMachineContext } from './machinePermissions.js';

const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

function validDeviceLocation(location) {
  if (location?.latitude == null || location?.longitude == null) return null;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90
    || Math.abs(longitude) > 180
  ) return null;
  return { latitude, longitude };
}

/**
 * Bridges a browser WebSocket client to Google's Gemini Live BidiGenerateContent WebSocket.
 */
export function attachLiveSession(clientWs, location = null) {
  try {
    assertNotEmergencyStopped();
    assertMachinePermission('voiceAndChat');
  } catch (err) {
    clientWs.send(JSON.stringify({ type: 'error', message: err.message }));
    clientWs.close();
    return;
  }

  const machineId = getCurrentMachineId();
  const cfg = loadConfig();
  const deviceLocation = validDeviceLocation(location);
  if (!cfg.geminiApiKey) {
    clientWs.send(
      JSON.stringify({
        type: 'error',
        message: 'La configuration du mode vocal est incomplète. Vérifiez les paramètres de l’assistant.',
      })
    );
    clientWs.close();
    return;
  }

  const modelName = (cfg.geminiLiveModel || 'gemini-4-live').replace(/^models\//, '');
  const upstreamUrl = `${GEMINI_LIVE_WS_BASE}?key=${encodeURIComponent(cfg.geminiApiKey)}`;
  const upstreamWs = new WebSocket(upstreamUrl);
  const unregisterClient = registerActiveLiveSocket(clientWs);
  const unregisterUpstream = registerActiveLiveSocket(upstreamWs);

  let isUpstreamReady = false;
  const pendingClientMessages = [];

  const sendToClient = (payload) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  upstreamWs.on('open', () => {
    const setupPayload = {
      setup: {
        model: `models/${modelName}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: cfg.geminiVoice || 'Charon',
              },
            },
          },
        },
        systemInstruction: {
          parts: [
            {
              text: buildAtlasSystemPrompt({
                userName: cfg.userName,
                city: cfg.city,
                forVoice: true,
              }),
            },
          ],
        },
        tools: getGeminiTools(),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
            endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
            prefixPaddingMs: 120,
            silenceDurationMs: 450,
          },
        },
      },
    };

    upstreamWs.send(JSON.stringify(setupPayload));
  });

  upstreamWs.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.setupComplete !== undefined) {
      isUpstreamReady = true;
      sendToClient({ type: 'ready' });
      while (pendingClientMessages.length > 0 && upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(pendingClientMessages.shift());
      }
      return;
    }

    if (msg.toolCall?.functionCalls?.length) {
      const functionResponses = [];
      for (const call of msg.toolCall.functionCalls) {
        sendToClient({ type: 'tool_call', name: call.name, args: call.args || {} });
        let result;
        try {
          const args = call.args || {};
          const toolArgs = call.name === 'get_weather' && !args.city && deviceLocation
            ? { ...args, ...deviceLocation }
            : args;
          const execFn = () => executeTool(call.name, toolArgs);
          result = await (machineId ? runWithMachineContext(machineId, execFn) : execFn());
        } catch (err) {
          result = { error: err.message || 'Erreur lors de l’exécution de l’outil.' };
        }
        sendToClient({ type: 'tool_result', name: call.name, result });
        functionResponses.push({
          id: call.id,
          name: call.name,
          response: { result },
        });
      }

      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(
          JSON.stringify({
            toolResponse: { functionResponses },
          })
        );
      }
      return;
    }

    if (msg.serverContent) {
      const sc = msg.serverContent;
      if (sc.interrupted) {
        sendToClient({ type: 'interrupted' });
      }
      if (sc.inputTranscription?.text) {
        sendToClient({ type: 'input_transcript', text: sc.inputTranscription.text });
      }
      if (sc.outputTranscription?.text) {
        sendToClient({ type: 'output_transcript', text: sc.outputTranscription.text });
      }
      if (sc.modelTurn?.parts?.length) {
        for (const part of sc.modelTurn.parts) {
          if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith('audio/')) {
            sendToClient({
              type: 'audio',
              mimeType: part.inlineData.mimeType,
              data: part.inlineData.data,
            });
          } else if (part.text) {
            sendToClient({ type: 'model_text', text: part.text });
          }
        }
      }
      if (sc.turnComplete) {
        sendToClient({ type: 'turn_complete' });
      }
    }
  });

  upstreamWs.on('error', (err) => {
    sendToClient({
      type: 'error',
      message: 'La connexion vocale a échoué. Vérifiez votre connexion et réessayez.',
    });
  });

  upstreamWs.on('close', (code, reasonBuf) => {
    unregisterUpstream();
    unregisterClient();
    const reason = reasonBuf?.toString() || '';
    sendToClient({
      type: 'closed',
      code,
      reason: code === 1008
        ? 'La configuration vocale doit être vérifiée.'
        : (reason ? 'La connexion vocale a été interrompue.' : ''),
    });
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.close();
    }
  });

  clientWs.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    let upstreamPayload = null;

    if (data.type === 'audio' && data.data) {
      upstreamPayload = JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: data.data,
          },
        },
      });
    } else if (data.type === 'audio_end') {
      upstreamPayload = JSON.stringify({
        realtimeInput: {
          audioStreamEnd: true,
        },
      });
    } else if (data.type === 'text' && data.text) {
      upstreamPayload = JSON.stringify({
        clientContent: {
          turns: [
            {
              role: 'user',
              parts: [{ text: String(data.text) }],
            },
          ],
          turnComplete: true,
        },
      });
    }

    if (!upstreamPayload) return;

    if (isUpstreamReady && upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.send(upstreamPayload);
    } else if (upstreamWs.readyState === WebSocket.OPEN) {
      pendingClientMessages.push(upstreamPayload);
    }
  });

  clientWs.on('close', () => {
    unregisterClient();
    unregisterUpstream();
    if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
      upstreamWs.close();
    }
  });
}
