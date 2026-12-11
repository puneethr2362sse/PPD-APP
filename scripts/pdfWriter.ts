import fs from 'fs';

export interface PdfCategorySummary {
  name: string;
  target: number;
  total: number;
  shortfall: number;
  passed: number;
  failed: number;
  skipped: number;
  notRun: number;
  passRate: string;
}

export interface PdfLayerSummary {
  layer: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  notRun: number;
}

export interface PdfTestCaseRow {
  id: string;
  name: string;
  category: string;
  executionLayer?: string;
  objective: string;
  inputData: string;
  expectedResult: string;
  actualResult: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'NOT_RUN';
  duration: string;
  errorMessage?: string;
}

export interface PdfReportInput {
  mode: 'CASES' | 'REPORT';
  projectName: string;
  subtitle: string;
  generatedAt: string;
  environment: string;
  durationSec: string;
  total: number;
  targetTotal: number;
  passed: number;
  failed: number;
  skipped: number;
  notRun: number;
  passRate: string;
  overallVerdict: string;
  categories: PdfCategorySummary[];
  layers?: PdfLayerSummary[];
  casesByCategory: Record<string, PdfTestCaseRow[]>;
}

const PAGE_W = 595.28; // A4 portrait width (pt)
const PAGE_H = 841.89; // A4 portrait height (pt)
const MARGIN_L = 36;
const MARGIN_R = 36;
const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R;
const TOP_Y = PAGE_H - 44;
const BOTTOM_Y = 44;

function sanitizePdfText(raw: string): string {
  // Type1 Helvetica uses WinAnsiEncoding; replace non-Latin-1 glyphs safely so PDF never corrupts text
  return (raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '—' || ch === '–') return '-';
      if (ch === '“' || ch === '”') return '"';
      if (ch === '‘' || ch === '’') return "'";
      if (ch === '•') return '*';
      if (ch === '✓' || ch === '✅') return '[OK]';
      if (ch === '❌' || ch === '✗') return '[X]';
      return '?';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = (text || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return ['-'];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (w.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < w.length; i += maxChars) {
        lines.push(w.slice(i, i + maxChars));
      }
      continue;
    }
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

class SimplePdfBuilder {
  private pages: string[] = [];
  private currentOps: string[] = [];
  private cursorY = TOP_Y;
  private docTitle: string;

  constructor(docTitle: string) {
    this.docTitle = docTitle;
    this.startPage();
  }

  private startPage(): void {
    this.currentOps = [];
    // Top header rule
    this.currentOps.push('0.08 0.45 0.68 rg');
    this.currentOps.push(`0 ${PAGE_H - 26} ${PAGE_W} 26 re f`);
    this.currentOps.push('1 1 1 rg');
    this.currentOps.push(`BT /F2 9 Tf ${MARGIN_L} ${PAGE_H - 17} Td (${sanitizePdfText(this.docTitle)}) Tj ET`);
    this.cursorY = TOP_Y;
  }

  private finishPage(): void {
    this.pages.push(this.currentOps.join('\n'));
  }

  private ensureSpace(neededHeight: number): void {
    if (this.cursorY - neededHeight < BOTTOM_Y) {
      this.finishPage();
      this.startPage();
    }
  }

  addTitleBlock(title: string, subtitle: string): void {
    this.ensureSpace(64);
    this.currentOps.push('0.05 0.09 0.16 rg');
    this.currentOps.push(`${MARGIN_L} ${this.cursorY - 52} ${CONTENT_W} 52 re f`);
    this.currentOps.push('0.22 0.74 0.97 rg');
    this.currentOps.push(`BT /F2 15 Tf ${MARGIN_L + 12} ${this.cursorY - 22} Td (${sanitizePdfText(title)}) Tj ET`);
    this.currentOps.push('0.82 0.86 0.92 rg');
    this.currentOps.push(`BT /F1 9.5 Tf ${MARGIN_L + 12} ${this.cursorY - 39} Td (${sanitizePdfText(subtitle)}) Tj ET`);
    this.cursorY -= 64;
  }

  addSectionHeading(heading: string): void {
    this.ensureSpace(28);
    this.cursorY -= 6;
    this.currentOps.push('0.93 0.96 0.99 rg');
    this.currentOps.push(`${MARGIN_L} ${this.cursorY - 18} ${CONTENT_W} 18 re f`);
    this.currentOps.push('0.06 0.30 0.50 rg');
    this.currentOps.push(`BT /F2 11 Tf ${MARGIN_L + 6} ${this.cursorY - 13} Td (${sanitizePdfText(heading)}) Tj ET`);
    this.cursorY -= 24;
  }

  addParagraph(text: string, fontSize = 9, maxChars = 104): void {
    const lines = wrapText(text, maxChars);
    const lineH = fontSize + 3.5;
    this.ensureSpace(lines.length * lineH + 4);
    this.currentOps.push('0.15 0.18 0.24 rg');
    for (const line of lines) {
      this.currentOps.push(`BT /F1 ${fontSize} Tf ${MARGIN_L} ${this.cursorY - fontSize} Td (${sanitizePdfText(line)}) Tj ET`);
      this.cursorY -= lineH;
    }
    this.cursorY -= 3;
  }

  addKeyValueRows(rows: Array<[string, string]>): void {
    const rowH = 16;
    for (let i = 0; i < rows.length; i++) {
      this.ensureSpace(rowH + 2);
      const [k, v] = rows[i];
      if (i % 2 === 0) {
        this.currentOps.push('0.96 0.97 0.99 rg');
        this.currentOps.push(`${MARGIN_L} ${this.cursorY - rowH} ${CONTENT_W} ${rowH} re f`);
      }
      this.currentOps.push('0.85 0.88 0.92 RG 0.4 w');
      this.currentOps.push(`${MARGIN_L} ${this.cursorY - rowH} ${CONTENT_W} ${rowH} re S`);
      this.currentOps.push('0.12 0.16 0.22 rg');
      this.currentOps.push(`BT /F2 8.5 Tf ${MARGIN_L + 6} ${this.cursorY - 11.5} Td (${sanitizePdfText(k)}) Tj ET`);
      this.currentOps.push('0.20 0.24 0.30 rg');
      this.currentOps.push(`BT /F1 8.5 Tf ${MARGIN_L + 185} ${this.cursorY - 11.5} Td (${sanitizePdfText(v)}) Tj ET`);
      this.cursorY -= rowH;
    }
    this.cursorY -= 8;
  }

  addTable(headers: string[], colWidths: number[], rows: string[][], fontSize = 7.8): void {
    const drawHeader = () => {
      const hh = 17;
      this.currentOps.push('0.09 0.23 0.38 rg');
      this.currentOps.push(`${MARGIN_L} ${this.cursorY - hh} ${CONTENT_W} ${hh} re f`);
      this.currentOps.push('1 1 1 rg');
      let x = MARGIN_L + 4;
      for (let c = 0; c < headers.length; c++) {
        this.currentOps.push(`BT /F2 ${fontSize} Tf ${x} ${this.cursorY - 12} Td (${sanitizePdfText(headers[c])}) Tj ET`);
        x += colWidths[c];
      }
      this.cursorY -= hh;
    };

    this.ensureSpace(36);
    drawHeader();

    for (let r = 0; r < rows.length; r++) {
      const cells = rows[r];
      const wrappedCols = cells.map((cell, c) => {
        const approxChars = Math.max(8, Math.floor((colWidths[c] - 8) / (fontSize * 0.52)));
        return wrapText(cell, approxChars);
      });
      const maxLines = Math.max(1, ...wrappedCols.map((w) => w.length));
      const rowH = maxLines * (fontSize + 2.5) + 5;

      if (this.cursorY - rowH < BOTTOM_Y) {
        this.finishPage();
        this.startPage();
        drawHeader();
      }

      if (r % 2 === 1) {
        this.currentOps.push('0.97 0.98 0.99 rg');
        this.currentOps.push(`${MARGIN_L} ${this.cursorY - rowH} ${CONTENT_W} ${rowH} re f`);
      }
      this.currentOps.push('0.86 0.89 0.93 RG 0.3 w');
      this.currentOps.push(`${MARGIN_L} ${this.cursorY - rowH} ${CONTENT_W} ${rowH} re S`);

      let x = MARGIN_L + 4;
      for (let c = 0; c < cells.length; c++) {
        const val = cells[c];
        if (val === 'PASSED' || val === 'PASS') this.currentOps.push('0.05 0.50 0.30 rg');
        else if (val === 'FAILED' || val === 'FAIL') this.currentOps.push('0.78 0.12 0.18 rg');
        else if (val === 'SKIPPED' || val === 'SKIP') this.currentOps.push('0.72 0.45 0.05 rg');
        else this.currentOps.push('0.14 0.18 0.24 rg');

        const fontTag = c === 0 || val === 'PASSED' || val === 'FAILED' || val === 'SKIPPED' ? '/F2' : '/F1';
        let ty = this.cursorY - fontSize - 2;
        for (const line of wrappedCols[c]) {
          this.currentOps.push(`BT ${fontTag} ${fontSize} Tf ${x} ${ty} Td (${sanitizePdfText(line)}) Tj ET`);
          ty -= fontSize + 2.5;
        }
        x += colWidths[c];
      }
      this.cursorY -= rowH;
    }
    this.cursorY -= 8;
  }

  buildBuffer(): Buffer {
    this.finishPage();
    const totalPages = this.pages.length;

    // Add page footers before serializing
    const finalizedPages = this.pages.map((ops, idx) => {
      const footer = [
        '0.45 0.50 0.58 rg',
        `BT /F1 8 Tf ${MARGIN_L} 22 Td (VerifyAI Automated QA System - Confidential Engineering Report) Tj ET`,
        `BT /F1 8 Tf ${PAGE_W - MARGIN_R - 60} 22 Td (Page ${idx + 1} of ${totalPages}) Tj ET`,
      ].join('\n');
      return `${ops}\n${footer}`;
    });

    // Object IDs:
    // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
    // For each page i (0..totalPages-1):
    //   pageObjId = 5 + i*2
    //   contentObjId = 6 + i*2
    const objects: string[] = [];
    const pageIds: number[] = [];

    for (let i = 0; i < totalPages; i++) {
      pageIds.push(5 + i * 2);
    }

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`);
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');

    for (let i = 0; i < totalPages; i++) {
      const pageId = 5 + i * 2;
      const contentId = 6 + i * 2;
      const streamStr = finalizedPages[i];
      const streamLen = Buffer.byteLength(streamStr, 'latin1');

      objects.push(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`
      );
    }

    const chunks: Buffer[] = [];
    const header = Buffer.from('%PDF-1.4\n', 'latin1');
    chunks.push(header);

    const offsets: number[] = [0];
    let currentOffset = header.length;

    for (const objStr of objects) {
      offsets.push(currentOffset);
      const buf = Buffer.from(objStr, 'latin1');
      chunks.push(buf);
      currentOffset += buf.length;
    }

    const xrefOffset = currentOffset;
    const xrefLines: string[] = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
    for (let i = 1; i <= objects.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    const trailer =
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'));
    return Buffer.concat(chunks);
  }
}

export function generateVerifyAiPdf(input: PdfReportInput, outputPaths: string[]): void {
  const docTitle =
    input.mode === 'CASES'
      ? `${input.projectName} - Test Cases Catalog (${input.total} Executed/Defined)`
      : `${input.projectName} - Automated QA Execution Report`;

  const pdf = new SimplePdfBuilder(docTitle);

  pdf.addTitleBlock(
    input.mode === 'CASES'
      ? `VerifyAI - Automated Test Case Catalog (${input.total} Cases)`
      : 'VerifyAI - Automated Test Execution Report',
    `${input.subtitle} | Generated: ${input.generatedAt}`
  );

  pdf.addSectionHeading('1. Project Overview & Execution Summary');
  pdf.addKeyValueRows([
    ['Project Name', input.projectName],
    ['Target Environment', input.environment],
    ['Generated Timestamp', input.generatedAt],
    ['Total Test Duration', `${input.durationSec} seconds`],
    ['Actual Test Cases Counted', `${input.total} (Target Benchmark: ${input.targetTotal})`],
    ['Passed', `${input.passed}`],
    ['Failed', `${input.failed}`],
    ['Skipped', `${input.skipped}`],
    ['Not Run', `${input.notRun}`],
    ['Overall Pass Rate', input.passRate],
    ['Overall Verdict', input.overallVerdict],
  ]);

  pdf.addSectionHeading('2. Testing Methodology & Honesty Policy');
  pdf.addParagraph(
    'VerifyAI executes Vitest component/route/service tests alongside explicit live Selenium/Appium E2E slots. Mocked unit/component checks, live integration checks, and unavailable browser/device E2E checks are separated cleanly. Categories below target are reported honestly with their exact shortfall; unavailable live browser/device tests are reported as SKIPPED rather than simulated as passed.'
  );

  pdf.addSectionHeading('3. Category-Wise Results (Target vs. Actual)');
  pdf.addTable(
    ['Testing Category', 'Target', 'Actual', 'Shortfall', 'Passed', 'Failed', 'Skipped', 'Pass %'],
    [168, 42, 42, 48, 46, 42, 48, 48],
    input.categories.map((c) => [
      c.name,
      String(c.target),
      String(c.total),
      String(c.shortfall),
      String(c.passed),
      String(c.failed),
      String(c.skipped),
      c.passRate,
    ]),
    7.8
  );

  if (input.layers && input.layers.length > 0) {
    pdf.addSectionHeading('Execution Layer Breakdown (Unit vs. Integration vs. Browser/Device E2E)');
    pdf.addTable(
      ['Execution Layer', 'Total', 'Passed', 'Failed', 'Skipped', 'Not Run'],
      [230, 56, 56, 56, 62, 62],
      input.layers.map((l) => [
        l.layer,
        String(l.total),
        String(l.passed),
        String(l.failed),
        String(l.skipped),
        String(l.notRun),
      ]),
      7.8
    );
  }

  if (input.mode === 'REPORT') {
    pdf.addSectionHeading('4. Failed & Skipped Test Details');
    const nonPassed: PdfTestCaseRow[] = [];
    for (const cat of input.categories) {
      for (const tc of input.casesByCategory[cat.name] || []) {
        if (tc.status === 'FAILED' || tc.status === 'SKIPPED' || tc.status === 'NOT_RUN') {
          nonPassed.push(tc);
        }
      }
    }
    if (nonPassed.length === 0) {
      pdf.addParagraph(`All ${input.total} counted test cases passed with 0 failures, 0 skipped, and 0 unexecuted cases.`);
    } else {
      pdf.addTable(
        ['Test ID', 'Category', 'Test Name', 'Status', 'Details / Reason'],
        [62, 115, 145, 55, 146],
        nonPassed.map((t) => [
          t.id,
          t.category,
          t.name,
          t.status,
          t.errorMessage && t.errorMessage !== 'None' ? t.errorMessage : t.actualResult,
        ]),
        7.4
      );
    }
  }

  const detailsHeadingNum = input.mode === 'REPORT' ? '5' : '4';
  pdf.addSectionHeading(`${detailsHeadingNum}. Detailed Test Cases by Category (${input.total} Total)`);

  for (const cat of input.categories) {
    const cases = input.casesByCategory[cat.name] || [];
    pdf.addSectionHeading(`${cat.name} (${cases.length} Cases | Passed: ${cat.passed}, Failed: ${cat.failed}, Skipped: ${cat.skipped})`);

    if (input.mode === 'CASES') {
      pdf.addTable(
        ['ID', 'Test Name & Objective', 'Input / Data', 'Expected Result', 'Actual Result', 'Status'],
        [52, 138, 86, 100, 99, 48],
        cases.map((t) => [
          t.id,
          `${t.name} - ${t.objective}`,
          t.inputData,
          t.expectedResult,
          t.actualResult,
          t.status,
        ]),
        6.8
      );
    } else {
      pdf.addTable(
        ['ID', 'Test Name', 'Expected Result', 'Actual Result', 'Time', 'Status'],
        [52, 146, 110, 120, 45, 50],
        cases.map((t) => [
          t.id,
          t.name,
          t.expectedResult,
          t.actualResult,
          t.duration,
          t.status,
        ]),
        6.8
      );
    }
  }

  const finalNum = input.mode === 'REPORT' ? '6' : '5';
  pdf.addSectionHeading(`${finalNum}. Final Testing Summary`);
  pdf.addParagraph(
    `Verification complete for ${input.projectName}. Across 5 core testing categories (API / Functional Testing, Evidence Verification Testing, Security Testing, Load / Performance Testing, and Web & Mobile UI Testing), ${input.total} test cases were evaluated: ${input.passed} Passed, ${input.failed} Failed, ${input.skipped} Skipped, and ${input.notRun} Not Run (Pass Rate: ${input.passRate}). Final Verdict: ${input.overallVerdict}.`
  );

  const buf = pdf.buildBuffer();
  for (const outPath of outputPaths) {
    fs.writeFileSync(outPath, buf);
  }
}
