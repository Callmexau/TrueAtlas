import { strFromU8, unzipSync } from 'fflate';
import mammoth from 'mammoth';
import PDFDocument from 'pdfkit';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fileURLToPath } from 'node:url';
import { createWordDocument } from './localAi.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_LENGTH = 100000;
const MAX_PDF_PAGES = 100;
const MAX_WORKSHEETS = 20;
const MAX_WORKSHEET_ROWS = 5000;
const MAX_WORKSHEET_COLUMNS = 50;
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 2048;
const PDF_FONT = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));

const CONVERSIONS = {
  'pdf-to-word': { extension: 'docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  'word-to-pdf': { extension: 'pdf', mimeType: 'application/pdf' },
  'excel-to-pdf': { extension: 'pdf', mimeType: 'application/pdf' },
};

function assertUpload(file) {
  if (!Buffer.isBuffer(file) || !file.length) {
    throw new Error('Choisis un fichier à convertir.');
  }
  if (file.length > MAX_FILE_BYTES) {
    throw new Error('Le fichier dépasse la limite de 10 Mo.');
  }
}

function assertOfficeArchive(file, requiredEntry) {
  if (file.length < 4 || file[0] !== 0x50 || file[1] !== 0x4b) {
    throw new Error('Le fichier ne semble pas être un document Office valide.');
  }
  if (!file.includes(Buffer.from(requiredEntry))) {
    throw new Error('Le contenu du fichier ne correspond pas au format demandé.');
  }
}

function inspectOfficeArchive(file) {
  const minimumOffset = Math.max(0, file.length - 65557);
  let endOffset = -1;
  for (let offset = file.length - 22; offset >= minimumOffset; offset -= 1) {
    if (file.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error('Le fichier Office ne contient pas une archive ZIP valide.');

  const diskNumber = file.readUInt16LE(endOffset + 4);
  const centralDirectoryDisk = file.readUInt16LE(endOffset + 6);
  const diskEntries = file.readUInt16LE(endOffset + 8);
  const entryCount = file.readUInt16LE(endOffset + 10);
  const directorySize = file.readUInt32LE(endOffset + 12);
  const directoryOffset = file.readUInt32LE(endOffset + 16);
  if (diskNumber || centralDirectoryDisk || diskEntries !== entryCount ||
      entryCount > MAX_ARCHIVE_ENTRIES || directoryOffset + directorySize > endOffset) {
    throw new Error('Cette archive Office est invalide ou trop volumineuse.');
  }

  const names = new Set();
  let totalUncompressed = 0;
  let offset = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > directoryOffset + directorySize || file.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Cette archive Office est invalide.');
    }
    const compressedSize = file.readUInt32LE(offset + 20);
    const uncompressedSize = file.readUInt32LE(offset + 24);
    const nameLength = file.readUInt16LE(offset + 28);
    const extraLength = file.readUInt16LE(offset + 30);
    const commentLength = file.readUInt16LE(offset + 32);
    const entryLength = 46 + nameLength + extraLength + commentLength;
    if (offset + entryLength > directoryOffset + directorySize ||
        compressedSize === 0xffffffff || uncompressedSize === 0xffffffff ||
        uncompressedSize > MAX_ARCHIVE_BYTES) {
      throw new Error('Cette archive Office dépasse les limites de lecture.');
    }
    const name = file.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (names.has(name)) throw new Error('Cette archive Office contient des chemins dupliqués.');
    names.add(name);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ARCHIVE_BYTES) {
      throw new Error('Le contenu décompressé du fichier Office dépasse la limite de 50 Mo.');
    }
    offset += entryLength;
  }
  if (offset !== directoryOffset + directorySize) {
    throw new Error('Cette archive Office est invalide.');
  }
}

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlAttribute(attributes, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = attributes.match(new RegExp(`(?:^|\\s)${escapedName}="([^"]*)"`));
  return match ? decodeXml(match[1]) : '';
}

function xmlText(xml) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((match) => decodeXml(match[1]))
    .join('');
}

function parseExcelArchive(file) {
  assertOfficeArchive(file, 'xl/workbook.xml');
  inspectOfficeArchive(file);
  let entries;
  try {
    entries = unzipSync(file);
  } catch {
    throw new Error('Impossible de lire cette archive Excel.');
  }
  const readXml = (name) => {
    const entry = entries[name];
    if (!entry) throw new Error('Le classeur Excel ne contient pas les éléments requis.');
    const xml = strFromU8(entry);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Le classeur contient un élément XML non pris en charge.');
    return xml;
  };
  const readOptionalXml = (name) => {
    if (!entries[name]) return '';
    const xml = strFromU8(entries[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Le classeur contient un élément XML non pris en charge.');
    return xml;
  };
  const workbookXml = readXml('xl/workbook.xml');
  const relationsXml = readXml('xl/_rels/workbook.xml.rels');
  const relations = new Map([...relationsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)].map((match) => [
    xmlAttribute(match[1], 'Id'),
    xmlAttribute(match[1], 'Target'),
  ]));
  const sharedStringsXml = readOptionalXml('xl/sharedStrings.xml');
  const sharedStrings = [...sharedStringsXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)]
    .map((match) => xmlText(match[1]));
  const sheets = [...workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)].map((match) => {
    const name = xmlAttribute(match[1], 'name') || 'Feuille';
    const relationId = xmlAttribute(match[1], 'r:id');
    const target = relations.get(relationId);
    if (!target || target.startsWith('/') || target.includes('\\')) {
      throw new Error(`Impossible de lire la feuille « ${name} ».`);
    }
    const path = target.startsWith('xl/') ? target : `xl/${target}`;
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) {
      throw new Error(`Chemin de feuille invalide dans « ${name} ».`);
    }
    return { name, path };
  });
  if (!sheets.length) throw new Error('Le classeur Excel ne contient aucune feuille.');
  if (sheets.length > MAX_WORKSHEETS) {
    throw new Error(`Le classeur dépasse la limite de ${MAX_WORKSHEETS} feuilles.`);
  }

  return sheets.map(({ name, path }) => {
    const sheetXml = readXml(path);
    const lines = [];
    for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (lines.length >= MAX_WORKSHEET_ROWS) {
        throw new Error(`La feuille « ${name} » dépasse la limite de ${MAX_WORKSHEET_ROWS} lignes.`);
      }
      const cells = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const reference = xmlAttribute(cellMatch[1], 'r');
        const columnName = reference.match(/^([A-Z]+)/)?.[1];
        if (!columnName) throw new Error(`Référence de cellule invalide dans « ${name} ».`);
        let column = 0;
        for (const character of columnName) column = column * 26 + character.charCodeAt(0) - 64;
        if (column > MAX_WORKSHEET_COLUMNS) {
          throw new Error(`La feuille « ${name} » dépasse la limite de ${MAX_WORKSHEET_COLUMNS} colonnes.`);
        }
        const type = xmlAttribute(cellMatch[1], 't');
        const body = cellMatch[2] || '';
        const value = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? '';
        let text = decodeXml(value);
        if (type === 's') {
          const sharedString = sharedStrings[Number(value)];
          if (sharedString === undefined) throw new Error(`Texte Excel invalide dans la feuille « ${name} ».`);
          text = sharedString;
        } else if (type === 'inlineStr') {
          text = xmlText(body);
        } else if (type === 'b') {
          text = value === '1' ? 'TRUE' : 'FALSE';
        } else if (type === 'e') {
          text = `[erreur Excel : ${text}]`;
        } else if (!value && /<f(?:\s|>)/.test(body)) {
          text = '[formule sans résultat calculé]';
        }
        cells[column - 1] = text;
      }
      lines.push(cells.map((value) => value || '').join('  |  '));
    }
    return { name, lines };
  });
}

function createPdf(writeContent) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 48 });
    pdf.font(PDF_FONT);
    const chunks = [];
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    writeContent(pdf);
    pdf.end();
  });
}

async function extractPdfText(file) {
  if (file.length < 5 || file.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Le fichier sélectionné n’est pas un PDF valide.');
  }

  const loadingTask = getDocument({
    data: new Uint8Array(file),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const document = await loadingTask.promise;
  try {
    if (document.numPages > MAX_PDF_PAGES) {
      throw new Error(`Le PDF dépasse la limite de ${MAX_PDF_PAGES} pages.`);
    }

    const pages = [];
    let length = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .filter((item) => typeof item.str === 'string')
        .map((item) => `${item.str}${item.hasEOL ? '\n' : ' '}`)
        .join('')
        .trim();
      length += text.length;
      if (length > MAX_TEXT_LENGTH) {
        throw new Error('Le texte extrait dépasse la limite de 100 000 caractères.');
      }
      if (text) pages.push(text);
      page.cleanup();
    }
    if (!pages.length) {
      throw new Error('Aucun texte lisible dans ce PDF. Les PDF numérisés sans couche texte ne sont pas pris en charge.');
    }
    return pages.join('\n\n');
  } finally {
    await loadingTask.destroy();
  }
}

async function convertWordToPdf(file) {
  assertOfficeArchive(file, 'word/document.xml');
  const { value: text } = await mammoth.extractRawText({ buffer: file });
  const content = text.trim();
  if (!content) throw new Error('Aucun texte lisible dans ce document Word.');
  if (content.length > MAX_TEXT_LENGTH) {
    throw new Error('Le texte du document dépasse la limite de 100 000 caractères.');
  }
  return createPdf((pdf) => {
    pdf.fontSize(11).text(content, { width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right, lineGap: 4 });
  });
}

async function convertExcelToPdf(file) {
  const sheets = parseExcelArchive(file);
  const textLength = sheets.reduce((total, sheet) => total + sheet.name.length
    + sheet.lines.reduce((length, line) => length + line.length, 0), 0);
  if (textLength > MAX_TEXT_LENGTH) {
    throw new Error('Le contenu du classeur dépasse la limite de 100 000 caractères.');
  }

  return createPdf((pdf) => {
    sheets.forEach((sheet, sheetIndex) => {
      if (sheetIndex) pdf.addPage();
      pdf.fontSize(16).text(sheet.name, { underline: true });
      pdf.moveDown();
      pdf.fontSize(9);
      sheet.lines.forEach((line) => pdf.text(line || ' ', {
        width: pdf.page.width - pdf.page.margins.left - pdf.page.margins.right,
        lineGap: 2,
      }));
    });
  });
}

export async function convertDocument({ conversion, file }) {
  assertUpload(file);
  const output = CONVERSIONS[conversion];
  if (!output) throw new Error('Type de conversion non pris en charge.');

  let buffer;
  if (conversion === 'pdf-to-word') {
    const content = await extractPdfText(file);
    buffer = await createWordDocument({ title: 'Document converti', content });
  } else if (conversion === 'word-to-pdf') {
    buffer = await convertWordToPdf(file);
  } else {
    buffer = await convertExcelToPdf(file);
  }
  return { ...output, buffer };
}
