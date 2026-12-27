import * as XLSX from 'xlsx';
import { diffDaysIso, jalaliToGregorian, toEnglishDigits } from './jalali';
import { LeaveRecord, LeaveType } from './types';

export type DetectedExcelCategory = 'hourly' | 'daily' | 'mission' | 'mixed';

export interface ParsedHourlyLeaveRow {
  rowNumber: number;
  emp_id: string;
  requester_name: string;
  leave_type: LeaveType;
  sub_type: string; // e.g., استحقاقی / استعلاجی / مأموریت اداری
  request_date_jalali: string;
  use_date_jalali: string; // start Jalali date
  use_date_iso: string; // start ISO date
  date_to_jalali: string; // end Jalali date
  date_to_iso: string; // end ISO date
  days_count: number;
  from_time: string;
  to_time: string;
  duration_text: string;
  hours: number;
  status: string;
  is_approved: boolean;
  note: string;
}

export interface HourlyLeavePreviewRow extends ParsedHourlyLeaveRow {
  employee_exists: boolean;
  is_duplicate: boolean;
  will_import: boolean;
  skip_reason?: 'duplicate' | 'unapproved';
}

export interface ParsedHourlyLeaveWorkbook {
  sheetName: string;
  title: string;
  detectedCategory: DetectedExcelCategory;
  detectedLabel: string;
  rows: ParsedHourlyLeaveRow[];
  warnings: string[];
  totalParsed: number;
  approvedCount: number;
  pendingCount: number;
  duplicateInFileCount: number;
  hourlyCount: number;
  dailyCount: number;
  missionCount: number;
}

function normalizeHeader(value: unknown): string {
  return toEnglishDigits(String(value ?? ''))
    .replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/أ|إ|آ/g, 'ا')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

function normalizeCellText(value: unknown): string {
  return toEnglishDigits(String(value ?? ''))
    .replace(/[\u200e\u200f\ufeff]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeEmpId(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(Math.trunc(raw));
  }
  return normalizeCellText(raw).replace(/\.0+$/, '').replace(/\s+/g, '').trim();
}

export function parseTimeCell(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${pad2(raw.getUTCHours())}:${pad2(raw.getUTCMinutes())}`;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const frac = raw >= 1 ? raw - Math.floor(raw) : raw;
    if (frac >= 0 && frac < 1) {
      const totalMinutes = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMinutes / 60) % 24;
      const mm = totalMinutes % 60;
      return `${pad2(hh)}:${pad2(mm)}`;
    }
  }

  const s = normalizeCellText(raw);
  if (!s) return '';

  const isPm = /ب\.?\s*ظ|pm/i.test(s);
  const isAm = /ق\.?\s*ظ|am/i.test(s);
  const m = s.match(/(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*(\d{1,2}))?/);
  if (m) {
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    if (Number.isNaN(hh) || Number.isNaN(mm) || mm < 0 || mm > 59) return '';
    if (isPm && hh < 12) hh += 12;
    if (isAm && hh === 12) hh = 0;
    if (hh < 0 || hh > 23) return '';
    return `${pad2(hh)}:${pad2(mm)}`;
  }

  return '';
}

export function parseDurationHours(
  rawDuration: unknown,
  fromTime: string,
  toTime: string
): { hours: number; text: string } {
  if (rawDuration !== null && rawDuration !== undefined && rawDuration !== '') {
    if (rawDuration instanceof Date && !Number.isNaN(rawDuration.getTime())) {
      const totalMin = rawDuration.getUTCHours() * 60 + rawDuration.getUTCMinutes();
      if (totalMin > 0) {
        return {
          hours: Math.round((totalMin / 60) * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`,
        };
      }
    } else if (typeof rawDuration === 'number' && Number.isFinite(rawDuration)) {
      if (rawDuration > 0 && rawDuration < 1) {
        const totalMin = Math.round(rawDuration * 24 * 60);
        if (totalMin > 0) {
          return {
            hours: Math.round((totalMin / 60) * 100) / 100,
            text: `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`,
          };
        }
      } else if (rawDuration >= 1 && rawDuration <= 24) {
        const totalMin = Math.round(rawDuration * 60);
        return {
          hours: Math.round(rawDuration * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`,
        };
      }
    } else {
      const s = normalizeCellText(rawDuration);
      const hm = s.match(/^(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*\d{1,2})?$/);
      if (hm) {
        const totalMin = Number(hm[1]) * 60 + Number(hm[2]);
        if (totalMin > 0) {
          return {
            hours: Math.round((totalMin / 60) * 100) / 100,
            text: `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`,
          };
        }
      }
      const num = Number(s.replace(/,/g, '.'));
      if (Number.isFinite(num) && num > 0 && num <= 24) {
        const totalMin = Math.round(num * 60);
        return {
          hours: Math.round(num * 100) / 100,
          text: `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`,
        };
      }
    }
  }

  if (fromTime && toTime) {
    const [h1, m1] = fromTime.split(':').map(Number);
    const [h2, m2] = toTime.split(':').map(Number);
    const diff = h2 * 60 + m2 - (h1 * 60 + m1);
    if (diff > 0 && diff <= 24 * 60) {
      return {
        hours: Math.round((diff / 60) * 100) / 100,
        text: `${Math.floor(diff / 60)}:${pad2(diff % 60)}`,
      };
    }
  }

  return { hours: 0, text: '' };
}

export function parseDateCell(raw: unknown): { iso: string; jalali: string } | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const iso = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
      return { iso, jalali: '' };
    }
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const iso = `${raw.getUTCFullYear()}-${pad2(raw.getUTCMonth() + 1)}-${pad2(raw.getUTCDate())}`;
    return { iso, jalali: '' };
  }

  const s = normalizeCellText(raw).replace(/-/g, '/');
  const m = s.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const formatted = `${String(year).padStart(4, '0')}/${pad2(month)}/${pad2(day)}`;

  if (year >= 1300 && year <= 1500) {
    try {
      const iso = jalaliToGregorian(formatted);
      return { iso, jalali: formatted };
    } catch {
      return null;
    }
  }

  if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    return { iso: `${year}-${pad2(month)}-${pad2(day)}`, jalali: '' };
  }

  return null;
}

export function isApprovedLeaveStatus(status: string): boolean {
  const n = normalizeCellText(status)
    .replace(/تأیید/g, 'تایید')
    .replace(/تائید/g, 'تایید');
  if (!n) return false;
  if (/عدم\s*تایید|در\s*حال\s*بررسی|رد\s*شده|لغو|معلق|منتظر|تایید\s*نشده|رد\b/.test(n)) {
    return false;
  }
  return /تایید\s*نهایی|تایید\s*شده|موافقت\s*شده|approved/i.test(n);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function parseHtmlTableToMatrix(html: string): string[][] {
  const rows: string[][] = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const trBody = trMatch[1];
    const cells: string[] = [];
    const cellRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(trBody)) !== null) {
      const stripped = decodeHtmlEntities(cellMatch[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      cells.push(stripped);
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

interface ColumnMap {
  empId: number;
  name: number;
  requestDate: number;
  useDate: number;
  dateFrom: number;
  dateTo: number;
  daysCount: number;
  subType: number;
  fromTime: number;
  toTime: number;
  duration: number;
  status: number;
  rowNum: number;
}

function detectHeaderRowAndColumns(matrix: unknown[][]): { headerIdx: number; cols: ColumnMap } | null {
  const scanLimit = Math.min(15, matrix.length);
  for (let r = 0; r < scanLimit; r++) {
    const row = Array.isArray(matrix[r]) ? matrix[r] : [];
    const norm = row.map(normalizeHeader);

    const findCol = (preds: Array<(h: string) => boolean>): number => {
      for (const pred of preds) {
        const idx = norm.findIndex((h) => h && pred(h));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const empId = findCol([
      (h) => h.includes('کدپرسنلی'),
      (h) => h.includes('شمارهپرسنلی'),
      (h) => h === 'کد' || h === 'empid' || h === 'id',
    ]);
    const name = findCol([
      (h) => h.includes('درخواستکننده'),
      (h) => h.includes('نامونامخانوادگی'),
      (h) => h.includes('نامپرسنل'),
      (h) => h === 'نام',
    ]);
    const fromTime = findCol([
      (h) => h.includes('ازساعت'),
      (h) => h.includes('ساعتشروع'),
      (h) => h === 'از' && !norm.some((x) => x.includes('ازتاریخ')),
    ]);
    const toTime = findCol([
      (h) => h.includes('تاساعت'),
      (h) => h.includes('ساعتپایان'),
      (h) => h === 'تا' && !norm.some((x) => x.includes('تاتاریخ')),
    ]);
    const dateFrom = findCol([
      (h) => h.includes('ازتاریخ'),
      (h) => h.includes('تاریخاعزام'),
      (h) => h.includes('تاریخرفت'),
      (h) => h.includes('تاریخاستفاده'),
      (h) => h.includes('تاریخمرخصی'),
      (h) => h.includes('تاریخماموریت'),
    ]);
    const dateTo = findCol([
      (h) => h.includes('تاتاریخ'),
      (h) => h.includes('تاریخبرگشت'),
      (h) => h.includes('تاریخپایان'),
    ]);
    const useDate = findCol([
      (h) => h.includes('تاریخاستفاده'),
      (h) => h.includes('تاریخمرخصی'),
      (h) => h.includes('تاریخ') && !h.includes('ثبت') && !h.includes('تاتاریخ') && !h.includes('برگشت'),
    ]);
    const requestDate = findCol([
      (h) => h.includes('تاریخثبت'),
      (h) => h.includes('ثبتدرخواست'),
    ]);
    const daysCount = findCol([
      (h) => h.includes('تعدادروز'),
      (h) => h.includes('مدتروز'),
      (h) => h === 'روز',
    ]);
    const subType = findCol([
      (h) => h === 'نوع',
      (h) => h.includes('نوعمرخصی'),
      (h) => h.includes('نوعماموریت'),
      (h) => h.includes('نوعمأموریت'),
      (h) => h.includes('نوعفرم'),
    ]);
    const duration = findCol([
      (h) => h === 'جمع',
      (h) => h.includes('مدتساعت'),
      (h) => h.includes('جمعساعت'),
      (h) => h.includes('مدت') && !h.includes('روز'),
      (h) => h.includes('میزان'),
    ]);
    const status = findCol([
      (h) => h.includes('وضعیت'),
      (h) => h.includes('تایید'),
    ]);
    const rowNum = findCol([(h) => h === 'ردیف']);

    const hasAnyDate = dateFrom >= 0 || dateTo >= 0 || useDate >= 0 || requestDate >= 0;
    const hasAnyTime = fromTime >= 0 || toTime >= 0;

    if (empId >= 0 && (hasAnyDate || hasAnyTime)) {
      return {
        headerIdx: r,
        cols: {
          empId,
          name,
          requestDate,
          useDate: useDate >= 0 ? useDate : dateFrom >= 0 ? dateFrom : requestDate,
          dateFrom: dateFrom >= 0 ? dateFrom : useDate >= 0 ? useDate : requestDate,
          dateTo: dateTo >= 0 ? dateTo : dateFrom >= 0 ? dateFrom : useDate >= 0 ? useDate : requestDate,
          daysCount,
          subType,
          fromTime,
          toTime,
          duration,
          status,
          rowNum,
        },
      };
    }
  }
  return null;
}

export function detectReportCategory(
  title: string,
  fileName: string,
  cols: ColumnMap
): DetectedExcelCategory {
  const combined = `${normalizeHeader(title)} ${normalizeHeader(fileName)}`
    .replace(/مأموریت/g, 'ماموریت');

  if (combined.includes('ماموریت') || combined.includes('mission')) {
    return 'mission';
  }
  if (
    combined.includes('کمترازیکروز') ||
    combined.includes('ساعتی') ||
    (cols.fromTime >= 0 && cols.toTime >= 0)
  ) {
    return 'hourly';
  }
  if (
    combined.includes('روزانه') ||
    cols.daysCount >= 0 ||
    (cols.dateFrom >= 0 && cols.dateTo >= 0 && cols.dateFrom !== cols.dateTo)
  ) {
    return 'daily';
  }
  return 'daily';
}

export function categoryLabelFa(cat: DetectedExcelCategory): string {
  if (cat === 'hourly') return 'مرخصی ساعتی';
  if (cat === 'mission') return 'مأموریت';
  if (cat === 'mixed') return 'ترکیبی (مرخصی / مأموریت)';
  return 'مرخصی روزانه';
}

export function buildLeaveNote(row: {
  leave_type: LeaveType;
  sub_type?: string;
  days_count?: number;
  from_time: string;
  to_time: string;
  duration_text: string;
  status: string;
}): string {
  const parts: string[] = [];
  if (row.leave_type === 'مرخصی ساعتی') {
    if (row.from_time && row.to_time) {
      parts.push(`از ${row.from_time} تا ${row.to_time}`);
    }
    if (row.duration_text) {
      parts.push(`(${row.duration_text})`);
    }
  } else {
    if (row.sub_type) parts.push(row.sub_type);
    if (row.days_count && row.days_count > 0) {
      parts.push(`(${row.days_count} روز)`);
    }
  }
  let note = parts.join(' ');
  if (row.status) {
    note = note ? `${note} — ${row.status}` : row.status;
  }
  return note.slice(0, 200);
}

export function makeLeaveDedupKey(
  empId: string,
  leaveType: LeaveType,
  dateFrom: string,
  dateTo: string,
  fromTime: string,
  toTime: string,
  hours: number
): string {
  if (leaveType === 'مرخصی ساعتی') {
    if (fromTime && toTime) {
      return `${empId}|hourly|${dateFrom}|${fromTime}-${toTime}`;
    }
    return `${empId}|hourly|${dateFrom}|h:${hours.toFixed(2)}`;
  }
  return `${empId}|${leaveType}|${dateFrom}|${dateTo}`;
}

export function isExistingLeaveDuplicate(
  existing: LeaveRecord,
  row: ParsedHourlyLeaveRow
): boolean {
  if (existing.emp_id !== row.emp_id) return false;
  if (existing.leave_type !== row.leave_type) return false;
  if (existing.date_from !== row.use_date_iso) return false;
  if (row.leave_type === 'مرخصی ساعتی') {
    const noteAscii = toEnglishDigits(existing.note || '');
    if (
      row.from_time &&
      row.to_time &&
      noteAscii.includes(row.from_time) &&
      noteAscii.includes(row.to_time)
    ) {
      return true;
    }
    return Math.abs((Number(existing.hours) || 0) - row.hours) < 0.05;
  }
  return existing.date_to === row.date_to_iso;
}

export function parseHourlyLeaveExcel(
  buffer: Buffer,
  fileName = 'report.xls',
  overrideType?: LeaveType
): ParsedHourlyLeaveWorkbook {
  if (!buffer || buffer.length === 0) {
    throw new Error('فایل اکسل خالی است.');
  }

  let sheetName = 'Sheet1';
  let matrix: unknown[][] = [];

  const headText = buffer.subarray(0, Math.min(2048, buffer.length)).toString('utf-8').trim();
  const isHtmlDisguised = /^(\ufeff)?\s*(<!doctype\s+html|<html|<meta|<table)/i.test(headText);

  if (isHtmlDisguised) {
    const htmlStr = buffer.toString('utf-8');
    matrix = parseHtmlTableToMatrix(htmlStr);
    sheetName = 'HTML';
  } else {
    try {
      const wb = XLSX.read(buffer, {
        type: 'buffer',
        cellDates: false,
        raw: true,
      });
      if (!wb.SheetNames.length) {
        throw new Error('هیچ شیت قابل خواندنی در فایل اکسل یافت نشد.');
      }
      sheetName = wb.SheetNames[0];
      let foundMatrix: unknown[][] | null = null;
      for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
          header: 1,
          defval: '',
          raw: true,
        });
        if (detectHeaderRowAndColumns(rows)) {
          sheetName = name;
          foundMatrix = rows;
          break;
        }
        if (!foundMatrix) foundMatrix = rows;
      }
      matrix = foundMatrix || [];
    } catch (err) {
      const fallbackText = buffer.toString('utf-8');
      if (/<table\b/i.test(fallbackText)) {
        matrix = parseHtmlTableToMatrix(fallbackText);
        sheetName = 'HTML';
      } else {
        throw new Error(
          `خطا در خواندن فایل اکسل: ${err instanceof Error ? err.message : 'فرمت فایل پشتیبانی نمی‌شود.'}`
        );
      }
    }
  }

  const detected = detectHeaderRowAndColumns(matrix);
  if (!detected) {
    throw new Error(
      'ستون‌های مورد انتظار (کد پرسنلی و تاریخ/ساعت) در فایل یافت نشد. مطمئن شوید فایل خروجی «گزارش مرخصی ساعتی، مرخصی روزانه یا مأموریت» را انتخاب کرده‌اید.'
    );
  }

  const { headerIdx, cols } = detected;
  const titleParts: string[] = [];
  for (let i = 0; i < headerIdx; i++) {
    const line = (matrix[i] || [])
      .map((c) => normalizeCellText(c))
      .filter(Boolean)
      .join(' ');
    if (line) titleParts.push(line);
  }
  const title = titleParts.join(' — ') || 'گزارش مرخصی و مأموریت';
  const fileCategory = detectReportCategory(title, fileName, cols);

  const warnings: string[] = [];
  const rows: ParsedHourlyLeaveRow[] = [];
  const seenKeys = new Set<string>();
  let duplicateInFileCount = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((c) => c === '' || c === null || c === undefined)) {
      continue;
    }

    const empId = normalizeEmpId(row[cols.empId]);
    if (!empId) continue;

    const reqName = cols.name >= 0 ? normalizeCellText(row[cols.name]) : '';
    const subTypeRaw = cols.subType >= 0 ? normalizeCellText(row[cols.subType]) : '';
    const subNorm = normalizeHeader(subTypeRaw).replace(/مأموریت/g, 'ماموریت');

    const reqDateRaw = cols.requestDate >= 0 ? row[cols.requestDate] : '';
    const fromTime = cols.fromTime >= 0 ? parseTimeCell(row[cols.fromTime]) : '';
    const toTime = cols.toTime >= 0 ? parseTimeCell(row[cols.toTime]) : '';
    const reqDateParsed = parseDateCell(reqDateRaw);

    // Determine effective row leave type
    let rowType: LeaveType;
    if (overrideType) {
      rowType = overrideType;
    } else if (subNorm.includes('ماموریت') || subNorm.includes('mission')) {
      rowType = 'مأموریت';
    } else if (subNorm.includes('ساعتی') && (fromTime || toTime || cols.duration >= 0)) {
      rowType = 'مرخصی ساعتی';
    } else if (fileCategory === 'mission') {
      rowType = 'مأموریت';
    } else if (fileCategory === 'hourly') {
      rowType = 'مرخصی ساعتی';
    } else {
      rowType = 'مرخصی روزانه';
    }

    const useDateRaw = cols.useDate >= 0 ? row[cols.useDate] : '';
    const fromDateRaw = cols.dateFrom >= 0 ? row[cols.dateFrom] : '';
    const toDateRaw = cols.dateTo >= 0 ? row[cols.dateTo] : '';

    const startParsed =
      (rowType === 'مرخصی ساعتی'
        ? parseDateCell(useDateRaw) || parseDateCell(fromDateRaw)
        : parseDateCell(fromDateRaw) || parseDateCell(useDateRaw)) || reqDateParsed;

    if (!startParsed) {
      warnings.push(`ردیف ${r + 1}: تاریخ برای کد پرسنلی ${empId} قابل تشخیص نبود و رد شد.`);
      continue;
    }

    let endParsed =
      rowType === 'مرخصی ساعتی'
        ? startParsed
        : parseDateCell(toDateRaw) || startParsed;
    if (endParsed.iso < startParsed.iso) {
      endParsed = startParsed;
    }

    const rawDays = cols.daysCount >= 0 ? Number(normalizeCellText(row[cols.daysCount])) : NaN;
    const computedSpanDays = Math.max(1, diffDaysIso(startParsed.iso, endParsed.iso) + 1);
    const daysCount =
      rowType === 'مرخصی ساعتی'
        ? 0
        : Number.isFinite(rawDays) && rawDays > 0
        ? Math.round(rawDays)
        : computedSpanDays;

    const durationRaw = cols.duration >= 0 ? row[cols.duration] : '';
    const { hours, text: durationText } =
      rowType === 'مرخصی ساعتی'
        ? parseDurationHours(durationRaw, fromTime, toTime)
        : { hours: 0, text: '' };

    if (rowType === 'مرخصی ساعتی' && hours <= 0) {
      warnings.push(`ردیف ${r + 1}: مدت مرخصی ساعتی برای کد پرسنلی ${empId} نامعتبر است و رد شد.`);
      continue;
    }

    const status = cols.status >= 0 ? normalizeCellText(row[cols.status]) : 'تایید نهایی';
    const isApproved = cols.status >= 0 ? isApprovedLeaveStatus(status) : true;
    const rowNumRaw = cols.rowNum >= 0 ? Number(normalizeCellText(row[cols.rowNum])) : NaN;
    const rowNumber =
      Number.isFinite(rowNumRaw) && rowNumRaw > 0 ? Math.trunc(rowNumRaw) : rows.length + 1;

    const key = makeLeaveDedupKey(
      empId,
      rowType,
      startParsed.iso,
      endParsed.iso,
      fromTime,
      toTime,
      hours
    );
    if (seenKeys.has(key)) {
      duplicateInFileCount++;
      continue;
    }
    seenKeys.add(key);

    rows.push({
      rowNumber,
      emp_id: empId,
      requester_name: reqName || `پرسنل ${empId}`,
      leave_type: rowType,
      sub_type: subTypeRaw,
      request_date_jalali: reqDateParsed?.jalali || '',
      use_date_jalali: startParsed.jalali || '',
      use_date_iso: startParsed.iso,
      date_to_jalali: endParsed.jalali || '',
      date_to_iso: endParsed.iso,
      days_count: daysCount,
      from_time: fromTime,
      to_time: toTime,
      duration_text: durationText,
      hours,
      status,
      is_approved: isApproved,
      note: buildLeaveNote({
        leave_type: rowType,
        sub_type: subTypeRaw,
        days_count: daysCount,
        from_time: fromTime,
        to_time: toTime,
        duration_text: durationText,
        status,
      }),
    });
  }

  const hourlyCount = rows.filter((x) => x.leave_type === 'مرخصی ساعتی').length;
  const dailyCount = rows.filter((x) => x.leave_type === 'مرخصی روزانه').length;
  const missionCount = rows.filter((x) => x.leave_type === 'مأموریت').length;
  const presentCats = [
    hourlyCount > 0 ? 'hourly' : null,
    dailyCount > 0 ? 'daily' : null,
    missionCount > 0 ? 'mission' : null,
  ].filter(Boolean) as DetectedExcelCategory[];

  const detectedCategory: DetectedExcelCategory = overrideType
    ? overrideType === 'مرخصی ساعتی'
      ? 'hourly'
      : overrideType === 'مأموریت'
      ? 'mission'
      : 'daily'
    : presentCats.length > 1
    ? 'mixed'
    : presentCats[0] || fileCategory;

  const approvedCount = rows.filter((x) => x.is_approved).length;
  const pendingCount = rows.length - approvedCount;

  return {
    sheetName,
    title,
    detectedCategory,
    detectedLabel: categoryLabelFa(detectedCategory),
    rows,
    warnings,
    totalParsed: rows.length,
    approvedCount,
    pendingCount,
    duplicateInFileCount,
    hourlyCount,
    dailyCount,
    missionCount,
  };
}
