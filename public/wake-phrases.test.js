import assert from 'node:assert/strict';
import test from 'node:test';
import { isStandbyPhrase, isWakePhrase } from './wake-phrases.js';

test('all configured spoken wake phrases are recognized', () => {
  for (const phrase of [
    'Atlas',
    'Hey Atlas',
    'Hello Atlas',
    'Bonjour Atlas',
    'Salut Atlas',
    'Coucou Atlas',
    'Wake Up Atlas',
    'Réveille-toi Atlas',
    'Atlas réveille-toi',
    'Wake Up Daddy Shampoo',
    'Lumo',
    'Hey Lumo',
    'Bonjour Lumo',
    'Salut Lumo',
    'Lúmo',
  ]) {
    assert.equal(isWakePhrase(phrase), true, phrase);
  }
});

test('a wake phrase can lead a clearly addressed spoken request', () => {
  assert.equal(isWakePhrase('Bonjour Atlas, quelle heure est-il ?'), true);
  assert.equal(isWakePhrase('Atlas, ouvre le calendrier'), true);
  assert.equal(isWakePhrase('Lumo! Allume la lumière'), true);
  assert.equal(isWakePhrase('Hey Atlas, ouvre le minuteur'), true);
});

test('wake phrase matching ignores ambient mentions', () => {
  assert.equal(isWakePhrase('volume'), false);
  assert.equal(isWakePhrase('bonjour'), false);
  assert.equal(isWakePhrase('J’ai entendu Atlas hier'), false);
  assert.equal(isWakePhrase('Lumo est un personnage'), false);
  assert.equal(isWakePhrase('Atlas ouvre le calendrier'), false);
  assert.equal(isWakePhrase('La radio a dit hey Atlas hier'), false);
});

test('a recognized wake phrase is not rejected by confidence metadata', () => {
  assert.equal(isWakePhrase('Atlas', 0.3), true);
  assert.equal(isWakePhrase('Atlas', 0.7), true);
  assert.equal(isWakePhrase('Atlas', 0), true);
});

test('standby phrases cover direct, polite, and English commands', () => {
  for (const phrase of [
    'Atlas, mets-toi en veille',
    'Mettez-vous en veille, s’il vous plaît',
    'Bonne nuit Atlas',
    'Arrête de m’écouter',
    'Atlas, dors maintenant',
    'Go to sleep',
    'Stop listening Atlas',
  ]) {
    assert.equal(isStandbyPhrase(phrase), true, phrase);
  }
});

test('standby phrases do not trigger on incidental mentions', () => {
  assert.equal(isStandbyPhrase('Il a dit mets-toi en veille hier'), false);
  assert.equal(isStandbyPhrase('Je vais dormir après le travail'), false);
  assert.equal(isStandbyPhrase('Atlas écoute bien'), false);
});
