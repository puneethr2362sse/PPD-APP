import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';

describe('VerifyAI Excel & PDF Reports Validation Suite', () => {
  const rootDir = process.cwd();
  const baselineExcelPath = path.join(rootDir, 'VerifyAI_Test_Results_305.xlsx');
  const testCasesExcelPath = path.join(rootDir, 'reports', 'VerifyAI_Test_Cases.xlsx');
  const reportsExcelPath = path.join(rootDir, 'reports', 'VerifyAI_Test_Report.xlsx');
  const testCasesPdfPath = path.join(rootDir, 'reports', 'VerifyAI_Test_Cases.pdf');
  const reportsPdfPath = path.join(rootDir, 'reports', 'VerifyAI_Test_Report.pdf');

  const FIVE_CATEGORY_SHEETS = [
    'API Functional Testing',
    'Evidence Verification Testing',
    'Security Testing',
    'Load Performance Testing',
    'Web & Mobile UI Testing',
  ];

  const EXPECTED_SHEETS = ['Summary', ...FIVE_CATEGORY_SHEETS];

  const REQUIRED_COLUMNS = [
    'Test ID',
    'Test Name',
    'Category',
    'Objective',
    'Input / Test Data',
    'Expected Result',
    'Actual Result',
    'Execution Status',
    'Execution Time',
  ];

  it('EXC-001: should preserve the existing VerifyAI_Test_Results_305.xlsx baseline', () => {
    expect(fs.existsSync(baselineExcelPath), 'Baseline VerifyAI_Test_Results_305.xlsx must exist').toBe(true);
    const stats = fs.statSync(baselineExcelPath);
    expect(stats.size).toBeGreaterThan(100000);

    const baselineWb = XLSX.readFile(baselineExcelPath);
    expect(baselineWb.SheetNames.length).toBeGreaterThan(0);
  });

  it('EXC-002: should verify VerifyAI_Test_Cases.xlsx and VerifyAI_Test_Report.xlsx exist and are non-empty', () => {
    expect(fs.existsSync(testCasesExcelPath), 'reports/VerifyAI_Test_Cases.xlsx must exist').toBe(true);
    expect(fs.existsSync(reportsExcelPath), 'reports/VerifyAI_Test_Report.xlsx must exist').toBe(true);
    expect(fs.statSync(testCasesExcelPath).size).toBeGreaterThan(50000);
    expect(fs.statSync(reportsExcelPath).size).toBeGreaterThan(50000);
  });

  it('EXC-003: should open and parse both Excel workbooks with Summary + all 5 category sheets', () => {
    for (const filePath of [testCasesExcelPath, reportsExcelPath]) {
      const wb = XLSX.readFile(filePath);
      for (const sheet of EXPECTED_SHEETS) {
        expect(wb.SheetNames, `${path.basename(filePath)} must include sheet "${sheet}"`).toContain(sheet);
      }
    }
  });

  it('EXC-004: should contain exactly 300 test cases per category (1,500 total) and mandatory columns in both workbooks', () => {
    for (const filePath of [testCasesExcelPath, reportsExcelPath]) {
      const wb = XLSX.readFile(filePath);
      let totalTests = 0;

      for (const sheetName of FIVE_CATEGORY_SHEETS) {
        const sheet = wb.Sheets[sheetName];
        expect(sheet, `Sheet ${sheetName} must exist`).toBeDefined();
        const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet);
        expect(rows.length, `Sheet ${sheetName} must contain exactly 300 test cases`).toBe(300);

        const seenIds = new Set<string>();
        for (const row of rows) {
          for (const col of REQUIRED_COLUMNS) {
            expect(row[col], `Sheet ${sheetName} row missing "${col}"`).toBeTruthy();
          }
          expect(['PASSED', 'FAILED', 'SKIPPED', 'NOT_RUN']).toContain(row['Execution Status']);
          expect(seenIds.has(row['Test ID']), `Duplicate Test ID ${row['Test ID']} in ${sheetName}`).toBe(false);
          seenIds.add(row['Test ID']);
          totalTests++;
        }
      }

      expect(totalTests).toBe(1500);
    }
  });

  it('EXC-005: should verify Web & Mobile UI Testing sheet covers both Web UI and Mobile UI test cases', () => {
    const wb = XLSX.readFile(reportsExcelPath);
    const uiRows: Record<string, any>[] = XLSX.utils.sheet_to_json(wb.Sheets['Web & Mobile UI Testing']);
    const webRows = uiRows.filter((r) => String(r['Category']).includes('(Web UI)') && String(r['Test ID']).startsWith('WEB-'));
    const mobRows = uiRows.filter((r) => String(r['Category']).includes('(Mobile UI)') && String(r['Test ID']).startsWith('MOB-'));
    expect(webRows.length).toBe(150);
    expect(mobRows.length).toBe(150);
  });

  it('EXC-006: should validate Summary dashboard metadata and consistent totals across both Excel workbooks', () => {
    for (const filePath of [testCasesExcelPath, reportsExcelPath]) {
      const wb = XLSX.readFile(filePath);
      const summaryRows: Record<string, any>[] = XLSX.utils.sheet_to_json(wb.Sheets['Summary']);
      const serialized = summaryRows.map((r) => JSON.stringify(r)).join('\n');

      expect(serialized).toContain('VerifyAI');
      expect(serialized).toContain('TOTAL TEST CASES');
      expect(serialized).toContain('1500');
      expect(serialized).toContain('OVERALL VERDICT');
    }
  });

  it('EXC-007: should validate generated PDF files VerifyAI_Test_Cases.pdf and VerifyAI_Test_Report.pdf structure and content', () => {
    for (const pdfPath of [testCasesPdfPath, reportsPdfPath]) {
      expect(fs.existsSync(pdfPath), `${pdfPath} must exist`).toBe(true);
      const buf = fs.readFileSync(pdfPath);
      expect(buf.length).toBeGreaterThan(20000);

      const text = buf.toString('latin1');
      expect(text.startsWith('%PDF-1.4')).toBe(true);
      expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
      expect(text).toContain('xref');
      expect(text).toContain('startxref');
      expect(text).toContain('VerifyAI');
      expect(text).toContain('Testing Methodology');
      expect(text).toContain('API Functional Testing');
      expect(text).toContain('Evidence Verification Testing');
      expect(text).toContain('Security Testing');
      expect(text).toContain('Load Performance Testing');
      expect(text).toContain('Web & Mobile UI Testing');
      expect(text).toContain('Final Testing Summary');
    }
  });

  it('EXC-008: should validate individual suite workbooks exist and parse cleanly', () => {
    const SUITE_WORKBOOKS = [
      { file: 'selenium-report.xlsx', minTests: 300 },
      { file: 'appium-report.xlsx', minTests: 300 },
      { file: 'load-report.xlsx', minTests: 300 },
      { file: 'security-report.xlsx', minTests: 300 },
      { file: 'web-build-report.xlsx', minTests: 4 },
    ];

    for (const item of SUITE_WORKBOOKS) {
      const suitePath = path.join(rootDir, 'reports', item.file);
      expect(fs.existsSync(suitePath), `reports/${item.file} must exist`).toBe(true);
      const wb = XLSX.readFile(suitePath);
      expect(wb.SheetNames).toContain('Suite Summary');
      expect(wb.SheetNames).toContain('Test Cases');
      const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(wb.Sheets['Test Cases']);
      expect(rows.length).toBeGreaterThanOrEqual(item.minTests);
    }
  });

  it('EXC-009: should validate public directory has all 4 downloadable Excel & PDF reports plus suite workbooks', () => {
    const ROOT_PUBLIC_FILES = [
      'VerifyAI_Test_Cases.xlsx',
      'VerifyAI_Test_Report.xlsx',
      'VerifyAI_Test_Cases.pdf',
      'VerifyAI_Test_Report.pdf',
    ];
    for (const f of ROOT_PUBLIC_FILES) {
      expect(fs.existsSync(path.join(rootDir, 'public', f)), `public/${f} must exist`).toBe(true);
    }

    const SUITE_FILES = [
      'selenium-report.xlsx',
      'appium-report.xlsx',
      'load-report.xlsx',
      'security-report.xlsx',
      'web-build-report.xlsx',
    ];
    for (const f of SUITE_FILES) {
      expect(fs.existsSync(path.join(rootDir, 'public', 'reports', f)), `public/reports/${f} must exist`).toBe(true);
    }
  });
});
