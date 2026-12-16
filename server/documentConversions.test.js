import assert from 'node:assert/strict';
import test from 'node:test';
import PDFDocument from 'pdfkit';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { fileURLToPath } from 'node:url';
import { convertDocument } from './documentConversions.js';
import { createExcelDocument, createWordDocument } from './localAi.js';

const PDF_FONT = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));

function createPdf(content) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument();
    pdf.font(PDF_FONT);
    const chunks = [];
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.text(content);
    pdf.end();
  });
}

async function readPdfText(buffer) {
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
  }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).join(' '));
  }
  return pages.join('\n');
}

test('PDF to Word extracts text and produces a DOCX archive', async () => {
  const result = await convertDocument({
    conversion: 'pdf-to-word',
    file: await createPdf('Texte PDF à convertir'),
  });
  const documentXml = strFromU8(unzipSync(result.buffer)['word/document.xml']);

  assert.equal(result.extension, 'docx');
  assert.match(documentXml, /Texte PDF à convertir/);
});

test('Word to PDF converts extracted text into a PDF', async () => {
  const word = await createWordDocument({ title: 'Rapport', content: 'Contenu Word à exporter' });
  const result = await convertDocument({ conversion: 'word-to-pdf', file: word });

  assert.equal(result.extension, 'pdf');
  assert.equal(result.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('Excel to PDF includes worksheet names and cell values', async () => {
  const excel = await createExcelDocument({
    title: 'Budget',
    rows: [['Poste', 'Montant'], ['Transport', 120]],
  });
  const result = await convertDocument({ conversion: 'excel-to-pdf', file: excel });
  const text = await readPdfText(result.buffer);

  assert.equal(result.extension, 'pdf');
  assert.equal(result.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.match(text, /Budget/);
  assert.match(text, /Transport/);
});

test('Excel conversion reads shared strings and keeps sparse columns', async () => {
  const workbook = Buffer.from(zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Résumé" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>A &amp; B</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="b"><v>1</v></c></row></sheetData></worksheet>'),
  }));
  const result = await convertDocument({ conversion: 'excel-to-pdf', file: workbook });
  const text = await readPdfText(result.buffer);

  assert.match(text, /Résumé/);
  assert.match(text, /A & B/);
  assert.match(text, /TRUE/);
});

test('document conversion rejects invalid and unsupported files', async () => {
  await assert.rejects(
    () => convertDocument({ conversion: 'pdf-to-word', file: Buffer.from('not a PDF') }),
    /pas un PDF valide/
  );
  await assert.rejects(
    () => convertDocument({ conversion: 'unsupported', file: Buffer.from('data') }),
    /non pris en charge/
  );
});
