import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { zipSync } from 'fflate';
import { ROOT_DIR } from '../server/paths.js';

const DIST_DIR = path.join(ROOT_DIR, 'dist');
const STAGE_DIR = path.join(DIST_DIR, 'atlas-mvp');
const ZIP_PATH = path.join(DIST_DIR, 'Atlas-MVP-Setup.zip');

function copyFiltered(src, dst, filter = () => true) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (!filter(path.join(src, entry), entry)) continue;
      copyFiltered(path.join(src, entry), path.join(dst, entry), filter);
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function collectFilesForZip(dir, prefix = '', out = {}) {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = prefix ? `${prefix}/${entry}` : entry;
    if (fs.statSync(full).isDirectory()) {
      collectFilesForZip(full, rel, out);
    } else {
      out[rel] = fs.readFileSync(full);
    }
  }
  return out;
}

fs.rmSync(STAGE_DIR, { recursive: true, force: true });
fs.mkdirSync(STAGE_DIR, { recursive: true });

copyFiltered(path.join(ROOT_DIR, 'public'), path.join(STAGE_DIR, 'public'), (_full, name) => !name.endsWith('.test.js'));
copyFiltered(path.join(ROOT_DIR, 'server'), path.join(STAGE_DIR, 'server'), (_full, name) => !name.endsWith('.test.js'));
copyFiltered(
  path.join(ROOT_DIR, 'installer'),
  path.join(STAGE_DIR, 'installer'),
  (_full, name) => name !== 'AtlasSetup.iss' && name !== 'AtlasSetupBootstrapper.cs',
);
copyFiltered(path.join(ROOT_DIR, 'legal'), path.join(STAGE_DIR, 'legal'));

for (const file of ['package.json', 'package-lock.json', 'README.md']) {
  const src = path.join(ROOT_DIR, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(STAGE_DIR, file));
  }
}

fs.writeFileSync(
  path.join(STAGE_DIR, 'LISEZ-MOI-TESTEUR.txt'),
  [
    'A.T.L.A.S. — MVP Test Windows',
    '==============================',
    '',
    '1. Extrayez tout le dossier de l\'archive ZIP.',
    '2. Double-cliquez sur installer\\Install-Atlas.cmd (ou executez Install-Atlas.ps1).',
    '3. L\'installateur telecharge automatiquement Node.js 24 LTS et toutes les bibliotheques requises.',
    '4. A l\'ouverture d\'Atlas, choisissez votre code de securite personnel (11 caracteres min.)',
    '   et ajoutez si vous le souhaitez une cle API gratuite Gemini ou Groq.',
    '5. Pour lancer Atlas plus tard : utilisez l\'icone "Atlas" sur votre Bureau.',
    '',
  ].join('\r\n'),
  'utf8',
);

const zipEntries = collectFilesForZip(STAGE_DIR, 'Atlas-MVP-Setup');
const zipBytes = zipSync(zipEntries, { level: 6 });
fs.writeFileSync(ZIP_PATH, zipBytes);

console.log(`MVP bundle staged: ${STAGE_DIR}`);
console.log(`MVP archive created: ${ZIP_PATH} (${(zipBytes.length / 1024).toFixed(1)} KB)`);

const EXE_PATH = path.join(DIST_DIR, 'Atlas-Setup.exe');
const innoCandidates = [
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
];
const iscc = innoCandidates.find((p) => fs.existsSync(p));
if (iscc) {
  execFileSync(iscc, [path.join(ROOT_DIR, 'installer', 'AtlasSetup.iss')], { stdio: 'inherit' });
  console.log(`Inno Setup executable created: ${EXE_PATH}`);
} else {
  const cscCandidates = [
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
  ];
  const csc = cscCandidates.find((p) => fs.existsSync(p));
  if (csc) {
    const winIcon = path.join(ROOT_DIR, 'installer', 'atlas.ico');
    const cscArgs = [
      '/nologo',
      '/optimize+',
      '/target:exe',
      `/out:${EXE_PATH}`,
      ...(fs.existsSync(winIcon) ? [`/win32icon:${winIcon}`] : []),
      '/reference:System.IO.Compression.FileSystem.dll',
      `/resource:${ZIP_PATH},AtlasMvpZip`,
      path.join(ROOT_DIR, 'installer', 'AtlasSetupBootstrapper.cs'),
    ];
    execFileSync(csc, cscArgs, { stdio: 'inherit' });
    const exeSizeKb = (fs.statSync(EXE_PATH).size / 1024).toFixed(1);
    console.log(`Standalone EXE created: ${EXE_PATH} (${exeSizeKb} KB)`);
  }
}
