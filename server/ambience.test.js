import test from 'node:test';
import assert from 'node:assert/strict';
import { startAmbientMusic } from './ambience.js';

test('prefers iTunes, enables shuffle, then starts playback using exact controls', async () => {
  const calls = [];
  const result = await startAmbientMusic({
    listApps: async () => ['VLC media player', 'iTunes'],
    launch: async (application) => {
      calls.push(['launch', application]);
      return { launched: true, application: 'iTunes' };
    },
    interact: async (request) => {
      calls.push(['interact', request]);
      if (request.action === 'inspect') {
        return {
          controls: [
            { name: 'Shuffle', type: 'Button', enabled: true, toggleState: 'Off' },
            { name: 'Play', type: 'Button', enabled: true },
          ],
        };
      }
      return request.action === 'set_toggle'
        ? { completed: true, toggleState: 'On' }
        : { completed: true };
    },
  });

  assert.deepEqual(result, { musicStarted: true, shuffleEnabled: true, application: 'iTunes' });
  assert.deepEqual(calls, [
    ['launch', 'iTunes'],
    ['interact', { application: 'iTunes', action: 'inspect' }],
    ['interact', { application: 'iTunes', action: 'set_toggle', control: 'Shuffle', enabled: true }],
    ['interact', { application: 'iTunes', action: 'click_button', control: 'Play' }],
  ]);
});

test('keeps shuffle on and does not click Pause when the selected player is already playing', async () => {
  let clicked = false;
  const result = await startAmbientMusic({
    listApps: async () => ['iTunes'],
    launch: async () => ({ launched: true, application: 'iTunes' }),
    interact: async (request) => {
      if (request.action === 'click_button' || request.action === 'set_toggle') clicked = true;
      return {
        controls: [
          { name: 'Shuffle', type: 'Button', enabled: true, toggleState: 'On' },
          { name: 'Pause', type: 'Button', enabled: true },
        ],
      };
    },
  });

  assert.deepEqual(result, { musicStarted: true, alreadyPlaying: true, shuffleEnabled: true, application: 'iTunes' });
  assert.equal(clicked, false);
});

test('does not start playback when shuffle or its toggle is inaccessible', async () => {
  const missing = await startAmbientMusic({ listApps: async () => ['Calculator'] });
  assert.equal(missing.musicStarted, false);
  assert.match(missing.error, /Aucun lecteur pris en charge/);

  const inaccessible = await startAmbientMusic({
    listApps: async () => ['VLC media player'],
    launch: async () => ({ launched: true, application: 'VLC media player' }),
    interact: async () => ({
      controls: [{ name: 'Play', type: 'Button', enabled: true }],
    }),
  });
  assert.equal(inaccessible.musicStarted, false);
  assert.match(inaccessible.error, /aucun contrôle Lecture aléatoire accessible/);

  const cannotToggle = await startAmbientMusic({
    listApps: async () => ['VLC media player'],
    launch: async () => ({ launched: true, application: 'VLC media player' }),
    interact: async (request) => request.action === 'inspect'
      ? {
        controls: [
          { name: 'Shuffle', type: 'Button', enabled: true },
          { name: 'Play', type: 'Button', enabled: true },
        ],
      }
      : { completed: false },
  });
  assert.equal(cannotToggle.musicStarted, false);
  assert.match(cannotToggle.error, /Impossible de confirmer l’activation/);
});
