import {
  interactWithApplication,
  launchApplicationOnMachine,
  listInstalledApplications,
} from './machine.js';

const MUSIC_APP_PRIORITY = [
  (name) => /^itunes$/i.test(name),
  (name) => /^apple music$/i.test(name),
  (name) => /^spotify(?:\s|$)/i.test(name),
  (name) => /^vlc media player$/i.test(name),
  (name) => /^windows media player(?: legacy)?$/i.test(name),
];

function findMusicApplication(applications) {
  for (const matches of MUSIC_APP_PRIORITY) {
    const application = applications.find((name) => matches(String(name).trim()));
    if (application) return application;
  }
  return null;
}

function controlNamed(controls, expression) {
  return controls.find((control) =>
    control?.type === 'Button' && control.enabled && expression.test(String(control.name || '').trim())
  );
}

function shuffleIsOn(control) {
  return String(control.toggleState || '').toLowerCase() === 'on'
    || /^(turn shuffle off|désactiver la lecture aléatoire)$/i.test(String(control.name || '').trim());
}

export async function startAmbientMusic({
  listApps = listInstalledApplications,
  launch = launchApplicationOnMachine,
  interact = interactWithApplication,
} = {}) {
  let applications;
  try {
    applications = await listApps();
  } catch (error) {
    return { musicStarted: false, error: `Impossible de rechercher un lecteur musical : ${error.message}` };
  }

  const application = findMusicApplication(Array.isArray(applications) ? applications : []);
  if (!application) {
    return {
      musicStarted: false,
      error: 'Aucun lecteur pris en charge trouvé. Installez iTunes, Apple Music, Spotify, VLC ou Windows Media Player.',
    };
  }

  let launchResult;
  try {
    launchResult = await launch(application);
  } catch (error) {
    return { musicStarted: false, application, error: `Impossible de lancer ${application} : ${error.message}` };
  }
  if (!launchResult?.launched) {
    return {
      musicStarted: false,
      application,
      error: launchResult?.error || `Impossible de lancer ${application}.`,
    };
  }

  const windowName = launchResult.application || application;
  let inspection;
  try {
    inspection = await interact({ application: windowName, action: 'inspect' });
  } catch (error) {
    return {
      musicStarted: false,
      application: windowName,
      error: `${windowName} est ouvert, mais ses commandes de lecture sont inaccessibles : ${error.message}`,
    };
  }

  const controls = Array.isArray(inspection?.controls) ? inspection.controls : [];
  const shuffleButton = controlNamed(
    controls,
    /^(shuffle|lecture aléatoire|mélanger|turn shuffle on|turn shuffle off|activer la lecture aléatoire|désactiver la lecture aléatoire)$/i
  );
  if (!shuffleButton) {
    return {
      musicStarted: false,
      application: windowName,
      error: `${windowName} est ouvert, mais aucun contrôle Lecture aléatoire accessible n’a été trouvé. La musique n’a pas été lancée.`,
    };
  }

  if (!shuffleIsOn(shuffleButton)) {
    try {
      const result = await interact({
        application: windowName,
        action: 'set_toggle',
        control: shuffleButton.name,
        enabled: true,
      });
      if (!result?.completed || String(result.toggleState).toLowerCase() !== 'on') {
        return {
          musicStarted: false,
          application: windowName,
          error: `Impossible de confirmer l’activation du mode aléatoire dans ${windowName}. La musique n’a pas été lancée.`,
        };
      }
    } catch (error) {
      return {
        musicStarted: false,
        application: windowName,
        error: `Impossible d’activer le mode aléatoire dans ${windowName} : ${error.message}`,
      };
    }
  }

  if (controlNamed(controls, /^(pause|mettre en pause|suspendre)$/i)) {
    return { musicStarted: true, alreadyPlaying: true, shuffleEnabled: true, application: windowName };
  }

  const playButton = controlNamed(controls, /^(play|lecture|lire|reprendre|reprendre la lecture)$/i);
  if (!playButton) {
    return {
      musicStarted: false,
      application: windowName,
      shuffleEnabled: true,
      error: `${windowName} est ouvert et le mode aléatoire est activé, mais aucun bouton Lecture accessible n’a été trouvé. Sélectionnez une musique dans le lecteur puis réessayez.`,
    };
  }

  try {
    const result = await interact({
      application: windowName,
      action: 'click_button',
      control: playButton.name,
    });
    if (!result?.completed) {
      return {
        musicStarted: false,
        application: windowName,
        error: `Le lecteur ${windowName} n’a pas confirmé le démarrage de la lecture.`,
      };
    }
    return { musicStarted: true, shuffleEnabled: true, application: windowName };
  } catch (error) {
    return {
      musicStarted: false,
      application: windowName,
      error: `Impossible de démarrer la lecture dans ${windowName} : ${error.message}`,
    };
  }
}
