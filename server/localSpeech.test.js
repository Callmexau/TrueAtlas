import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { getLocalSpeechStatus, resolveSpeechProvider, transcribeLocalAudio } from './localSpeech.js';

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-local-speech-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createWav() {
  const buffer = Buffer.alloc(48);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8, 'ascii');
  return buffer;
}

function createChildProcess(stdoutText) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => true;
  queueMicrotask(() => {
    child.stdout.emit('data', Buffer.from(stdoutText));
    child.emit('close', 0, null);
  });
  return child;
}

test('local speech status requires an existing whisper executable and model', (t) => {
  const dir = makeTempDir(t);
  const executable = path.join(dir, 'whisper-cli.exe');
  const model = path.join(dir, 'ggml-small.bin');
  fs.writeFileSync(executable, 'test');
  fs.writeFileSync(model, 'test');

  assert.deepEqual(getLocalSpeechStatus({
    ATLAS_WHISPER_CPP_PATH: executable,
    ATLAS_WHISPER_MODEL_PATH: model,
  }), { available: true, message: '' });
  assert.equal(getLocalSpeechStatus({}).available, false);
});

test('automatic provider prefers local speech when configured and honors explicit cloud mode', () => {
  assert.equal(resolveSpeechProvider('auto', true), 'local');
  assert.equal(resolveSpeechProvider('auto', false), 'cloud');
  assert.equal(resolveSpeechProvider('cloud', true), 'cloud');
  assert.equal(resolveSpeechProvider('local', false), 'local');
});

test('local transcription invokes whisper.cpp with French settings and cleans up the WAV', async (t) => {
  const dir = makeTempDir(t);
  const executable = path.join(dir, 'whisper-cli.exe');
  const model = path.join(dir, 'ggml-small.bin');
  fs.writeFileSync(executable, 'test');
  fs.writeFileSync(model, 'test');
  let args;
  let audioPath;

  const transcript = await transcribeLocalAudio(createWav(), 'audio/wav', {
    executable,
    model,
    spawnImpl: (_command, commandArgs) => {
      args = commandArgs;
      audioPath = commandArgs[commandArgs.indexOf('-f') + 1];
      assert.equal(fs.existsSync(audioPath), true);
      return createChildProcess('  transcription française  \n');
    },
  });

  assert.equal(transcript, 'transcription française');
  assert.equal(args[args.indexOf('-l') + 1], 'fr');
  assert.equal(fs.existsSync(audioPath), false);
});

test('local transcription rejects non-WAV audio instead of passing it to whisper.cpp', async (t) => {
  const dir = makeTempDir(t);
  const executable = path.join(dir, 'whisper-cli.exe');
  const model = path.join(dir, 'ggml-small.bin');
  fs.writeFileSync(executable, 'test');
  fs.writeFileSync(model, 'test');

  await assert.rejects(
    () => transcribeLocalAudio(Buffer.alloc(500), 'audio/webm', { executable, model }),
    /WAV valide/
  );
});
