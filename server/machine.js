import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT_DIR } from './config.js';

const HOME = os.homedir();

const FOLDER_ALIASES = {
  bureau: path.join(HOME, 'Desktop'),
  desktop: path.join(HOME, 'Desktop'),
  telechargements: path.join(HOME, 'Downloads'),
  téléchargements: path.join(HOME, 'Downloads'),
  downloads: path.join(HOME, 'Downloads'),
  documents: path.join(HOME, 'Documents'),
  images: path.join(HOME, 'Pictures'),
  pictures: path.join(HOME, 'Pictures'),
  musique: path.join(HOME, 'Music'),
  music: path.join(HOME, 'Music'),
  videos: path.join(HOME, 'Videos'),
  vidéos: path.join(HOME, 'Videos'),
  accueil: HOME,
  home: HOME,
  utilisateur: HOME,
  projet: ROOT_DIR,
  bref: ROOT_DIR,
  atlas: ROOT_DIR,
};

const APP_ALLOWLIST = {
  blocnotes: { cmd: 'notepad.exe', label: 'Bloc-notes' },
  'bloc-notes': { cmd: 'notepad.exe', label: 'Bloc-notes' },
  notepad: { cmd: 'notepad.exe', label: 'Bloc-notes' },
  calculatrice: { cmd: 'calc.exe', label: 'Calculatrice' },
  calc: { cmd: 'calc.exe', label: 'Calculatrice' },
  paint: { cmd: 'mspaint.exe', label: 'Paint' },
  explorateur: { cmd: 'explorer.exe', label: 'Explorateur Windows' },
  explorer: { cmd: 'explorer.exe', label: 'Explorateur Windows' },
  terminal: { cmd: 'wt.exe', fallback: 'powershell.exe', label: 'Terminal Windows' },
  powershell: { cmd: 'powershell.exe', label: 'PowerShell' },
  cmd: { cmd: 'cmd.exe', label: 'Invite de commandes' },
  vscode: { cmd: 'code', label: 'Visual Studio Code' },
  'visual studio code': { cmd: 'code', label: 'Visual Studio Code' },
  code: { cmd: 'code', label: 'Visual Studio Code' },
  chrome: { cmd: 'chrome.exe', startMenuHint: 'google chrome', label: 'Google Chrome' },
  'google chrome': { cmd: 'chrome.exe', startMenuHint: 'google chrome', label: 'Google Chrome' },
  edge: { cmd: 'msedge.exe', startMenuHint: 'microsoft edge', label: 'Microsoft Edge' },
  firefox: { cmd: 'firefox.exe', startMenuHint: 'mozilla firefox', label: 'Mozilla Firefox' },
  itunes: { startMenuHint: 'itunes', label: 'iTunes' },
  'apple music': { startMenuHint: 'apple music', label: 'Apple Music' },
  parametres: { uri: 'ms-settings:', label: 'Paramètres Windows' },
  paramètres: { uri: 'ms-settings:', label: 'Paramètres Windows' },
  settings: { uri: 'ms-settings:', label: 'Paramètres Windows' },
};

const URL_ALIASES = {
  google: 'https://www.google.com',
  youtube: 'https://www.youtube.com',
  github: 'https://github.com',
  gmail: 'https://mail.google.com',
  wikipedia: 'https://fr.wikipedia.org',
  aistudio: 'https://aistudio.google.com',
};

function spawnDetached(command, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      shell: false,
      windowsHide: false,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

const APP_NAME_ALIASES = {
  blocnotes: ['bloc notes', 'notepad'],
  notepad: ['bloc notes'],
  calculatrice: ['calculator', 'calc'],
  calc: ['calculatrice', 'calculator'],
  chrome: ['google chrome'],
  edge: ['microsoft edge'],
  firefox: ['mozilla firefox'],
  word: ['microsoft word'],
  excel: ['microsoft excel'],
  powerpoint: ['microsoft powerpoint'],
  outlook: ['microsoft outlook'],
  vscode: ['visual studio code', 'code'],
  code: ['visual studio code', 'vscode'],
  explorateur: ['explorateur de fichiers', 'file explorer'],
  explorer: ['explorateur de fichiers', 'file explorer'],
};

function normalizeApplicationName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.lnk$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function runPowerShell(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `PowerShell a quitté avec le code ${code}.`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

let startAppsCache = null;
let startAppsCacheAt = 0;

async function getStartMenuApplications() {
  if (startAppsCache && Date.now() - startAppsCacheAt < 60_000) return startAppsCache;
  const output = await runPowerShell(
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); ' +
      '$apps = @(Get-StartApps | Select-Object Name, AppID); ' +
      'ConvertTo-Json -InputObject $apps -Compress'
  );
  const parsed = JSON.parse(output || '[]');
  startAppsCache = (Array.isArray(parsed) ? parsed : [parsed])
    .filter((app) => app && app.Name && app.AppID);
  startAppsCacheAt = Date.now();
  return startAppsCache;
}

function findStartMenuShortcuts(query) {
  const roots = [
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu\\Programs'),
    path.join(process.env.APPDATA || path.join(HOME, 'AppData\\Roaming'), 'Microsoft\\Windows\\Start Menu\\Programs'),
  ];

  const q = normalizeApplicationName(query);
  const candidates = [];

  function walk(dir, depth) {
    if (depth > 3 || !fs.existsSync(dir)) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.lnk')) {
        const base = normalizeApplicationName(ent.name);
        if (base === q) {
          candidates.unshift({ name: ent.name.slice(0, -4), path: full, exact: true });
        } else if (q.length > 1 && base.includes(q)) {
          candidates.push({ name: ent.name.slice(0, -4), path: full, exact: false });
        }
      }
    }
  }

  for (const r of roots) walk(r, 0);
  return [...new Map(candidates.map((candidate) => [candidate.path, candidate])).values()];
}

function findStartAppMatches(query, applications) {
  const normalized = normalizeApplicationName(query);
  const compact = normalized.replace(/\s+/g, '');
  const aliases = APP_NAME_ALIASES[compact] || APP_NAME_ALIASES[normalized] || [];
  const terms = [normalized, ...aliases.map(normalizeApplicationName)].filter(Boolean);

  for (const term of terms) {
    const exact = applications.filter((app) => normalizeApplicationName(app.Name) === term);
    if (exact.length) return exact;
  }
  for (const term of terms) {
    if (term.length < 2) continue;
    const matches = applications.filter((app) => normalizeApplicationName(app.Name).includes(term));
    if (matches.length) return matches;
  }
  return [];
}

export async function openFolderOnMachine(folderInput) {
  const raw = String(folderInput || '').trim();
  if (!raw) throw new Error('Nom ou chemin de dossier requis.');

  const key = raw.toLowerCase().replace(/\s+/g, '');
  let target = FOLDER_ALIASES[raw.toLowerCase()] || FOLDER_ALIASES[key] || null;

  if (!target) {
    // Check relative to user home (e.g. "Desktop/MonDossier" or direct path "C:\...")
    if (path.isAbsolute(raw)) {
      target = path.normalize(raw);
    } else {
      const fromHome = path.join(HOME, raw);
      const fromDesktop = path.join(HOME, 'Desktop', raw);
      if (fs.existsSync(fromHome)) target = fromHome;
      else if (fs.existsSync(fromDesktop)) target = fromDesktop;
      else target = path.resolve(ROOT_DIR, raw);
    }
  }

  if (!fs.existsSync(target)) {
    return { opened: false, error: `Dossier introuvable : ${target}` };
  }
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) {
    return { opened: false, error: `Ce chemin n'est pas un dossier : ${target}` };
  }

  try {
    await spawnDetached('explorer.exe', [target]);
    return { opened: true, path: target };
  } catch (error) {
    return { opened: false, error: `Impossible d’ouvrir le dossier : ${error.message}` };
  }
}

export async function launchApplicationOnMachine(appInput) {
  const raw = String(appInput || '').trim();
  if (!raw) throw new Error('Nom d’application requis.');
  const lower = raw.toLowerCase();
  const normalized = normalizeApplicationName(raw);
  const entry = APP_ALLOWLIST[lower] ||
    Object.entries(APP_ALLOWLIST).find(([name]) => normalizeApplicationName(name) === normalized)?.[1];

  if (entry?.uri) {
    try {
      await spawnDetached('explorer.exe', [entry.uri]);
      return { launched: true, application: entry.label };
    } catch (error) {
      return { launched: false, error: `Impossible d’ouvrir ${entry.label} : ${error.message}` };
    }
  }

  const searchName = entry?.startMenuHint || raw;
  const shortcutCandidates = findStartMenuShortcuts(searchName);
  const exactShortcuts = shortcutCandidates.filter((candidate) => candidate.exact);
  const bestShortcuts = exactShortcuts.length ? exactShortcuts : shortcutCandidates;
  if (bestShortcuts.length === 1) {
    const shortcut = bestShortcuts[0];
    try {
      await spawnDetached('explorer.exe', [shortcut.path]);
      return { launched: true, application: shortcut.name, via: 'Start Menu' };
    } catch (error) {
      return { launched: false, error: `Impossible de lancer ${shortcut.name} : ${error.message}` };
    }
  }
  if (bestShortcuts.length > 1) {
    return {
      launched: false,
      error: `Plusieurs raccourcis correspondent à « ${raw} ».`,
      choices: bestShortcuts.map((shortcut) => shortcut.name),
    };
  }

  let startAppsError = null;
  try {
    const matches = findStartAppMatches(searchName, await getStartMenuApplications());
    const uniqueMatches = [...new Map(matches.map((app) => [app.AppID, app])).values()];
    if (uniqueMatches.length === 1) {
      const application = uniqueMatches[0];
      await spawnDetached('explorer.exe', [`shell:AppsFolder\\${application.AppID}`]);
      return { launched: true, application: application.Name, via: 'Windows app catalog' };
    }
    if (uniqueMatches.length > 1) {
      return {
        launched: false,
        error: `Plusieurs applications correspondent à « ${raw} ».`,
        choices: uniqueMatches.map((app) => app.Name),
      };
    }
  } catch (error) {
    startAppsError = error;
  }

  if (entry?.cmd) {
    try {
      await spawnDetached(entry.cmd);
      return { launched: true, application: entry.label };
    } catch (error) {
      if (entry.fallback) {
        try {
          await spawnDetached(entry.fallback);
          return { launched: true, application: entry.label };
        } catch (fallbackError) {
          return { launched: false, error: `Impossible de lancer ${entry.label} : ${fallbackError.message}` };
        }
      }
      return { launched: false, error: `Impossible de lancer ${entry.label} : ${error.message}` };
    }
  }

  if (startAppsError) {
    return { launched: false, error: `Impossible de rechercher les applications installées : ${startAppsError.message}` };
  }

  return {
    launched: false,
    error: `Aucune application installée ne correspond à « ${raw} ».`,
  };
}

export async function listInstalledApplications() {
  const applications = await getStartMenuApplications();
  return [...new Set(applications.map((app) => app.Name.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'fr'));
}

export async function interactWithApplication({ application, action, control, text, enabled } = {}) {
  const appName = String(application || '').trim();
  const targetControl = String(control || '').trim();
  if (!appName) throw new Error('Nom de l’application requise.');
  if (!['inspect', 'type_text', 'click_button', 'set_toggle'].includes(action)) {
    throw new Error('Action non prise en charge. Choisis inspect, type_text, click_button ou set_toggle.');
  }
  if (action !== 'inspect' && !targetControl) {
    throw new Error('Nom exact du champ ou du bouton requis.');
  }
  if (action === 'type_text' && typeof text !== 'string') {
    throw new Error('Texte à saisir requis.');
  }
  if (action === 'set_toggle' && typeof enabled !== 'boolean') {
    throw new Error('L’état demandé pour le bouton bascule doit être vrai ou faux.');
  }

  const normalized = normalizeApplicationName(appName);
  const aliases = APP_NAME_ALIASES[normalized.replace(/\s+/g, '')] || APP_NAME_ALIASES[normalized] || [];
  const matchNames = [appName, ...aliases];
  const request = Buffer.from(JSON.stringify({
    application: appName,
    matchNames,
    action,
    control: targetControl,
    text,
    enabled,
  }), 'utf8').toString('base64');
  const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AtlasForegroundWindow {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
}
"@
function Normalize-WindowName([string]$value) {
  $normalized = $value.Normalize([System.Text.NormalizationForm]::FormD)
  $normalized = [regex]::Replace($normalized, '\\p{Mn}', '')
  return ($normalized.ToLowerInvariant() -replace '[^a-z0-9]+', ' ').Trim()
}
$requestJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${request}'))
$request = ConvertFrom-Json -InputObject $requestJson
$terms = @($request.matchNames | ForEach-Object { Normalize-WindowName ([string]$_) } | Where-Object { $_ })
$root = [System.Windows.Automation.AutomationElement]::RootElement
$window = $null
for ($attempt = 0; $attempt -lt 20 -and $null -eq $window; $attempt++) {
  $topWindows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
  $matches = @()
  foreach ($candidate in $topWindows) {
    $name = $candidate.Current.Name
    $normalizedName = Normalize-WindowName $name
    foreach ($term in $terms) {
      if ((" $normalizedName ").Contains(" $term ")) {
        $matches += $candidate
        break
      }
    }
  }
  if ($matches.Count -eq 1) {
    $window = $matches[0]
  } elseif ($matches.Count -gt 1) {
    $foreground = [System.Windows.Automation.AutomationElement]::FromHandle([AtlasForegroundWindow]::GetForegroundWindow())
    $foregroundName = ''
    if ($null -ne $foreground) { $foregroundName = $foreground.Current.Name }
    $activeMatches = @($matches | Where-Object { $_.Current.Name -eq $foregroundName })
    if ($activeMatches.Count -eq 1) {
      $window = $activeMatches[0]
    } else {
      throw "Plusieurs fenêtres correspondent à '$($request.application)' : $(($matches | ForEach-Object { $_.Current.Name }) -join ', ')."
    }
  } elseif ($attempt -lt 19) {
    Start-Sleep -Milliseconds 250
  }
}
if ($null -eq $window) {
  throw "Aucune fenêtre ouverte ne correspond à '$($request.application)'. Ouvre l’application puis réessaie."
}
$window.SetFocus()
$windowName = $window.Current.Name
$elements = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
if ($request.action -eq 'inspect') {
  $controls = @()
  foreach ($element in $elements) {
    $current = $element.Current
    $type = $current.ControlType.ProgrammaticName
    if ($current.IsControlElement -and -not $current.IsOffscreen -and
        $type -in @('ControlType.Edit', 'ControlType.Button', 'ControlType.ComboBox', 'ControlType.CheckBox', 'ControlType.RadioButton', 'ControlType.Hyperlink') -and
        -not [string]::IsNullOrWhiteSpace($current.Name)) {
      $toggleState = $null
      try {
        $togglePattern = $element.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
        $toggleState = $togglePattern.Current.ToggleState.ToString()
      } catch {
      }
      $controls += [PSCustomObject]@{
        name = $current.Name
        type = $type.Replace('ControlType.', '')
        enabled = $current.IsEnabled
        toggleState = $toggleState
      }
      if ($controls.Count -ge 60) { break }
    }
  }
  $result = [PSCustomObject]@{ application = $windowName; controls = $controls }
} else {
  $matches = @()
  foreach ($element in $elements) {
    $current = $element.Current
    $expectedType = if ($request.action -eq 'type_text') { 'ControlType.Edit' } else { 'ControlType.Button' }
    if ($current.IsControlElement -and $current.ControlType.ProgrammaticName -eq $expectedType -and
        $current.Name -eq $request.control) {
      $matches += $element
    }
  }
  if ($matches.Count -ne 1) {
    throw "Le contrôle '$($request.control)' est introuvable ou non unique dans '$windowName'."
  }
  if (-not $matches[0].Current.IsEnabled) {
    throw "Le contrôle '$($request.control)' est désactivé."
  }
  if ($request.action -eq 'type_text') {
    $pattern = $matches[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $pattern.SetValue([string]$request.text)
    $result = [PSCustomObject]@{
      application = $windowName
      action = $request.action
      control = $request.control
      completed = $true
    }
  } elseif ($request.action -eq 'set_toggle') {
    $pattern = $matches[0].GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
    $desiredState = if ($request.enabled) { 'On' } else { 'Off' }
    if ($pattern.Current.ToggleState.ToString() -ne $desiredState) {
      $pattern.Toggle()
    }
    $toggleState = $pattern.Current.ToggleState.ToString()
    if ($toggleState -ne $desiredState) {
      throw "Le contrôle '$($request.control)' n’a pas atteint l’état demandé."
    }
    $result = [PSCustomObject]@{
      application = $windowName
      action = $request.action
      control = $request.control
      completed = $true
      toggleState = $toggleState
    }
  } else {
    $pattern = $matches[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
  }
    $result = [PSCustomObject]@{
      application = $windowName
      action = $request.action
      control = $request.control
      completed = $true
    }
  }
}
ConvertTo-Json -InputObject $result -Compress -Depth 5
} catch {
  ConvertTo-Json -InputObject ([PSCustomObject]@{ error = $_.Exception.Message }) -Compress
}
`;
  const output = await runPowerShell(script);
  let result;
  try {
    result = JSON.parse(output);
  } catch {
    throw new Error('Réponse de l’automatisation Windows illisible.');
  }
  if (result.error) throw new Error(result.error);
  return result;
}

export async function openUrlOnMachine(urlInput) {
  const raw = String(urlInput || '').trim();
  if (!raw) throw new Error('URL ou nom de site requis.');
  const candidate = URL_ALIASES[raw.toLowerCase()] || (raw.startsWith('http') ? raw : `https://${raw}`);

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { opened: false, error: `URL invalide : ${raw}` };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { opened: false, error: 'Seules les URL http et https sont autorisées.' };
  }

  try {
    await spawnDetached('rundll32', ['url.dll,FileProtocolHandler', parsed.toString()]);
    return { opened: true, url: parsed.toString() };
  } catch (error) {
    return { opened: false, error: `Impossible d’ouvrir le site : ${error.message}` };
  }
}
