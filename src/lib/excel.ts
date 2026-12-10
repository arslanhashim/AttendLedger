import * as XLSX from 'xlsx';

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
}

export interface ColumnMapping {
  full_name: string;
  roll_number: string;
  email?: string;
  registration_number?: string;
}

export interface ValidatedStudentRow {
  rowNumber: number;
  full_name: string;
  roll_number: string;
  email: string;
  registration_number: string;
}

export interface InvalidStudentRow {
  rowNumber: number;
  raw: Record<string, string>;
  errors: string[];
}

export function downloadImportTemplate(): void {
  const rows = [
    ['Student Name', 'Roll Number', 'Email', 'Registration Number'],
    ['Aarav Sharma', 'BSIT24BSR01', 'aarav.sharma@university.edu', 'REG-2024-1001'],
    ['Fatima Noor', 'BSIT24BSR02', '', ''],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 30 }, { wch: 22 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Students Template');
  XLSX.writeFile(wb, 'Student_Import_Template.xlsx');
}

const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export async function parseSpreadsheetFile(file: File): Promise<ParsedSpreadsheet> {
  if (file.size > MAX_SPREADSHEET_BYTES) {
    throw new Error('Spreadsheet file exceeds the 5 MB limit.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    throw new Error('Unsupported file format. Please upload .xlsx, .xls, or .csv.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Spreadsheet contains no worksheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  if (rawRows.length === 0) {
    throw new Error('Spreadsheet has no data rows.');
  }

  const headers = Object.keys(rawRows[0])
    .map((h) => h.trim())
    .filter((h) => Boolean(h) && !UNSAFE_KEYS.has(h));

  const rows = rawRows.map((row) => {
    const normalized: Record<string, string> = Object.create(null);
    for (const h of headers) {
      normalized[h] = String(row[h] ?? '').trim();
    }
    return normalized;
  });

  return { headers, rows, fileName: file.name };
}

export function guessColumnMapping(headers: string[]): ColumnMapping {
  const findMatch = (candidates: string[], excludeHeader?: string) =>
    headers.find(
      (h) => h !== excludeHeader && candidates.some((c) => h.toLowerCase().includes(c))
    ) || '';

  const rollMatch =
    findMatch(['roll number', 'roll no', 'roll_no', 'roll']) ||
    findMatch(['reg. no', 'reg no', 'reg_no', 'registration']);

  return {
    full_name: findMatch(['student name', 'full name', 'name']),
    roll_number: rollMatch,
    email: findMatch(['email', 'e-mail', 'mail']),
    registration_number: findMatch(['registration', 'reg. no', 'reg no', 'reg_no'], rollMatch),
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateMappedStudents(
  rows: Record<string, string>[],
  mapping: ColumnMapping
): {
  validRows: ValidatedStudentRow[];
  invalidRows: InvalidStudentRow[];
} {
  const validRows: ValidatedStudentRow[] = [];
  const invalidRows: InvalidStudentRow[] = [];

  const seenEmails = new Set<string>();
  const seenRolls = new Set<string>();

  rows.forEach((row, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const fullName = mapping.full_name ? (row[mapping.full_name] || '').trim() : '';
    const rollNumber = mapping.roll_number ? (row[mapping.roll_number] || '').trim() : '';
    const email = mapping.email ? (row[mapping.email] || '').trim().toLowerCase() : '';
    const registrationNumber = mapping.registration_number
      ? (row[mapping.registration_number] || '').trim()
      : '';

    const errors: string[] = [];

    if (!fullName || fullName.length < 2) {
      errors.push('Missing or invalid Student Name');
    }
    if (!rollNumber) {
      errors.push('Missing Roll Number');
    } else if (seenRolls.has(rollNumber.toLowerCase())) {
      errors.push(`Duplicate Roll Number in file (${rollNumber})`);
    }

    if (email) {
      if (!EMAIL_REGEX.test(email)) {
        errors.push(`Invalid Email format (${email})`);
      } else if (seenEmails.has(email)) {
        errors.push(`Duplicate Email in file (${email})`);
      }
    }

    if (errors.length > 0) {
      invalidRows.push({ rowNumber, raw: row, errors });
    } else {
      if (email) seenEmails.add(email);
      seenRolls.add(rollNumber.toLowerCase());
      validRows.push({
        rowNumber,
        full_name: fullName,
        roll_number: rollNumber,
        email,
        registration_number: registrationNumber,
      });
    }
  });

  return { validRows, invalidRows };
}

export function downloadImportErrorReport(
  errors: Array<{ row: number; email: string; roll_number: string; message: string }>
): void {
  const sheetRows: unknown[][] = [
    ['Row Number', 'Roll Number', 'Email', 'Validation / Import Error'],
    ...errors.map((e) => [e.row, e.roll_number, e.email, e.message]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [{ wch: 12 }, { wch: 18 }, { wch: 28 }, { wch: 48 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Import Errors');
  XLSX.writeFile(wb, `Student_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
