import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './paths.js';

export const LEGAL_VERSION = '1.0-mvp';

const LEGAL_DIR = path.join(ROOT_DIR, 'legal');

const LEGAL_SPECS = [
  { id: 'cgu', title: 'Conditions Générales d’Utilisation (CGU)', filename: 'CGU.md' },
  { id: 'mentions', title: 'Mentions Légales', filename: 'MENTIONS-LEGALES.md' },
  { id: 'privacy', title: 'Politique de Confidentialité', filename: 'POLITIQUE-CONFIDENTIALITE.md' },
  { id: 'charter', title: 'Charte du Testeur MVP', filename: 'CHARTE-TESTEUR-MVP.md' },
];

export function getLegalDocuments() {
  return LEGAL_SPECS.map((spec) => {
    const filePath = path.join(LEGAL_DIR, spec.filename);
    let content = '';
    try {
      if (fs.existsSync(filePath)) {
        content = fs.readFileSync(filePath, 'utf8');
      }
    } catch {
      content = '';
    }
    return {
      ...spec,
      content,
    };
  });
}
