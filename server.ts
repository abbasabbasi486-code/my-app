import crypto from 'crypto';
import { ZipArchive } from 'archiver';
import ExcelJS from 'exceljs';
import {
  buildLeaveRequestsListWorkbook,
  buildMinuteHtmlDoc,
  buildOfficeRequestsListWorkbook,
  buildOfficialSlipWorkbook,
} from './server-export-builders';
import type {
  MinuteActionItem,
  MinuteMember,
  MinutePhoto,
  MinuteRecord,
  MinuteStatus,
} from './src/lib/types';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import {
  calculateReport,
  DEFAULT_MESSENGER_TEMPLATE,
  detectLeaveConflicts,
  formatDurationFa,
  parseUsbAttlog,
} from './src/lib/attendance';
import { getOfficialHolidaysForJalaliYear } from './src/lib/holidays-catalog';
import {
  addDaysIso,
  getJalaliMonthDays,
  getJalaliMonthRangeIso,
  getLocalTodayIso,
  gregorianToJalali,
  gregorianToJalaliParts,
  jalaliToGregorian,
  toEnglishDigits,
  toPersianDigits,
} from './src/lib/jalali';
import {
  HourlyLeavePreviewRow,
  isExistingLeaveDuplicate,
  parseHourlyLeaveExcel,
} from './src/lib/leave-excel-import';
import {
  getMessengerProviderStatus,
  runConnectionDiagnostics,
  sendMessengerMessage,
} from './src/lib/messenger-service';
import {
  DEFAULT_OFFICE_AUTOMATION_LABEL,
  normalizeSafeExternalUrl,
  resolvePortalLinks,
  sanitizeEssentialApps,
} from './src/lib/portal-links';
import {
  canUserHandleOfficeRequest,
  canUserManageOfficeCategory,
  computeOfficeRequestStats,
  filterOfficeRequestsForUser,
  hasMeetingHallConflict,
  validateOfficeRequestInput,
  getRoutingListForCategory,
} from './src/lib/office-requests';
import { createEmptyDatabase } from './src/lib/seed';
import {
  SHAD_README_TXT,
  SHAD_REQUIREMENTS_TXT,
  SHAD_RUN_BAT,
  SHAD_SENDER_PY,
} from './src/lib/shad-helper';
import {
  AppDatabase,
  ApproverDirectoryItem,
  Employee,
  EmployeePortalPayload,
  Holiday,
  LeaveRequest,
  LeaveSubtype,
  MessengerProvider,
  MessengerSettings,
  OfficeRequest,
  PublicUser,
  RequestRoutingConfig,
  ScheduleOverrideScope,
  SharedAppFileInfo,
  Shift,
  ShiftScheduleOverride,
  StoredUser,
  UserPermissions,
  UserRole,
  WorkGroup,
} from './src/lib/types';
import {
  DEFAULT_ANNUAL_EARNED_LEAVE_DAYS,
  DEFAULT_LEAVE_HOURS_PER_DAY,
  canUserReviewRequest,
  computeRequestStats,
  filterRequestsForUser,
  getEmployeeBonusLeaveForYear,
  hasOverlappingActiveRequest,
  inferLeaveSubtype,
  summarizeEmployeeQuota,
  validateLeaveRequestInput,
} from './src/lib/leave-requests';
import { buildEmployeeYearlyAnalytics } from './src/lib/employee-analytics';
import {
  evaluateMissionVehicleGate,
  formatAssignedVehicleLine,
  normalizeAssignedVehicleSpecs,
  parseMissionTransportMode,
  summarizeVehicleForLeave,
  validateSpecialistVehicleSpecs,
} from './src/lib/mission-vehicle';
import { APP_VERSION } from './src/lib/version';
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from './src/lib/permissions';
import { extractLanUrls, sanitizeSettingsForUser } from './src/lib/device-isolation';
import { parseZkBackupFile } from './src/lib/zk-backup';
import { syncFromZkDevice } from './src/lib/zk-client';

const __filename = fileURLToPath(import.meta.url);
const __rawDirname = path.dirname(__filename);
const __dirname = process.env.APP_ROOT
  ? path.resolve(process.env.APP_ROOT)
  : path.basename(__rawDirname) === 'dist-server'
  ? path.resolve(__rawDirname, '..')
  : __rawDirname;

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'attendance-db.json');
const DEFAULT_BACKUP_DIR = path.join(DATA_DIR, 'backups');

function loadDatabase(): AppDatabase {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as AppDatabase;
      if (parsed && Array.isArray(parsed.employees) && Array.isArray(parsed.shifts)) {
        if (!Array.isArray(parsed.schedule_overrides)) parsed.schedule_overrides = [];
        if (!parsed.messenger) {
          parsed.messenger = {
            provider: 'shad',
            default_chat_id: '',
            group_name: '',
            group_send_mode: 'combined',
            notify_incomplete: true,
            notify_absent: true,
            notify_delay: false,
            message_template: DEFAULT_MESSENGER_TEMPLATE,
          };
        } else {
          parsed.messenger.provider = 'shad';
          if (typeof parsed.messenger.group_name !== 'string') parsed.messenger.group_name = '';
          if (parsed.messenger.group_send_mode !== 'combined' && parsed.messenger.group_send_mode !== 'individual') {
            parsed.messenger.group_send_mode = 'combined';
          }
        }
        if (!Array.isArray(parsed.messenger_logs)) parsed.messenger_logs = [];
        if (!Array.isArray(parsed.users)) parsed.users = [];
        if (!Array.isArray(parsed.leave_requests)) parsed.leave_requests = [];
        if (!parsed.nextScheduleOverrideId) {
          parsed.nextScheduleOverrideId =
            parsed.schedule_overrides.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextMessengerLogId) {
          parsed.nextMessengerLogId =
            parsed.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextUserId) {
          parsed.nextUserId =
            parsed.users.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!parsed.nextLeaveRequestId) {
          parsed.nextLeaveRequestId =
            parsed.leave_requests.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        }
        if (!Array.isArray(parsed.minutes)) parsed.minutes = [];
        if (!parsed.minutes_next_num || parsed.minutes_next_num < 1) {
          parsed.minutes_next_num = parsed.minutes.length + 1;
        }
        if (Array.isArray(parsed.logs)) {
          for (const log of parsed.logs) {
            if (log && log.punch_state !== undefined && (log.punch_state === 255 || log.punch_state < 0 || log.punch_state > 63)) {
              log.punch_state = undefined;
            }
          }
        }
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read existing database, creating fresh seed:', err);
  }
  const empty = createEmptyDatabase();
  saveDatabase(empty);
  return empty;
}

let dbVersion = 1;
let dbUpdatedAt = new Date().toISOString();
let deviceSyncInProgress = false;
let lastDeviceSyncAttemptMs = 0;
let lastAutoBackupMs = Date.now();

function saveDatabase(dbToSave: AppDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const tmpPath = `${DB_PATH}.${uniqueSuffix}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbToSave), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
  dbVersion += 1;
  dbUpdatedAt = new Date().toISOString();
}

let db: AppDatabase = loadDatabase();

function isValidIsoDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isValidTime(s: unknown): s is string {
  return typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
}

function sanitizeText(v: unknown, maxLen = 200): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

interface HolidayApiDayResponse {
  is_holiday?: boolean;
  events?: Array<{
    description?: string;
    is_holiday?: boolean;
  }>;
}

async function fetchHolidayApiDay(
  jy: number,
  monthNum: number,
  dayNum: number
): Promise<HolidayApiDayResponse | null> {
  const url = `https://holidayapi.ir/jalali/${jy}/${monthNum}/${dayNum}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'AttendanceApp/1.0' },
      });
      if (!res.ok) continue;
      return (await res.json()) as HolidayApiDayResponse;
    } catch {
      // retry once on transient network error
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Fetches official Iranian Jalali holidays live from holidayapi.ir with bounded concurrency.
 * Falls back gracefully to the curated official holiday catalog when external APIs fail.
 */
async function fetchHolidaysFromCalendar(
  jy: number,
  jm?: number
): Promise<{ holidays: Holiday[]; source: 'api' | 'official'; message: string }> {
  const months = jm ? [jm] : Array.from({ length: 12 }, (_, i) => i + 1);
  const collected = new Map<string, string>();
  let liveSucceeded = false;

  const daysToFetch: Array<{ mNum: number; dNum: number }> = [];
  for (const mNum of months) {
    const dim = getJalaliMonthDays(jy, mNum);
    for (let dNum = 1; dNum <= dim; dNum++) {
      daysToFetch.push({ mNum, dNum });
    }
  }

  const ingestDay = (mNum: number, dNum: number, payload: HolidayApiDayResponse) => {
    if (!payload?.is_holiday || !Array.isArray(payload.events)) return;
    const officialTitles = payload.events
      .filter((ev) => ev?.is_holiday && typeof ev.description === 'string')
      .map((ev) => ev.description!.trim())
      .filter((desc) => desc.length > 0 && desc !== 'جمعه');
    if (officialTitles.length === 0) return;

    const jStr = `${jy}/${String(mNum).padStart(2, '0')}/${String(dNum).padStart(2, '0')}`;
    let gDate = '';
    try {
      gDate = jalaliToGregorian(jStr);
    } catch {
      return;
    }
    collected.set(gDate, Array.from(new Set(officialTitles)).join(' / '));
  };

  if (daysToFetch.length > 0) {
    // Probe first day so offline mode fails fast cleanly
    const probe = daysToFetch[0];
    const probeData = await fetchHolidayApiDay(jy, probe.mNum, probe.dNum);
    if (probeData && typeof probeData.is_holiday === 'boolean') {
      liveSucceeded = true;
      ingestDay(probe.mNum, probe.dNum, probeData);

      const rest = daysToFetch.slice(1);
      const batchSize = 18;
      let okCount = 1;
      for (let i = 0; i < rest.length; i += batchSize) {
        const batch = rest.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async ({ mNum, dNum }) => {
            const data = await fetchHolidayApiDay(jy, mNum, dNum);
            if (data && typeof data.is_holiday === 'boolean') {
              okCount++;
              ingestDay(mNum, dNum, data);
            }
          })
        );
      }

      // If too many days failed to respond, fall back to the verified built-in catalog
      if (okCount < Math.floor(daysToFetch.length * 0.85)) {
        liveSucceeded = false;
      }
    }
  }

  if (liveSucceeded && (collected.size > 0 || jm !== undefined)) {
    const list: Holiday[] = Array.from(collected.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([h_date, title]) => ({ h_date, title, source: 'api' }));
    const scopeLabel = jm ? `ماه ${jm} سال ${jy}` : `سال ${jy}`;
    return {
      holidays: list,
      source: 'api',
      message: `${list.length} تعطیل رسمی به‌صورت آنلاین از سرویس تقویم برای ${scopeLabel} دریافت شد.`,
    };
  }

  const fallback = getOfficialHolidaysForJalaliYear(jy, jm);
  return {
    holidays: fallback,
    source: 'official',
    message:
      fallback.length > 0
        ? `دسترسی آنلاین به سرویس تقویم برقرار نشد؛ ${fallback.length} تعطیل رسمی از بانک تقویم داخلی سال ${jy} بارگذاری شد.`
        : `برای سال ${jy} اطلاعات تعطیلی در بانک داخلی ثبت نشده است.`,
  };
}

function buildExcelWorkbook(
  report: ReturnType<typeof calculateReport>,
  appDb: AppDatabase
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = appDb.settings.company_name || 'ST-Face 130 Attendance';
  wb.created = new Date();

  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' },
  };
  const headerFont: Partial<ExcelJS.Font> = {
    name: 'Tahoma',
    size: 10,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  const titleFont: Partial<ExcelJS.Font> = {
    name: 'Tahoma',
    size: 13,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  const bodyFont: Partial<ExcelJS.Font> = {
    name: 'Tahoma',
    size: 9.5,
    color: { argb: 'FF0F172A' },
  };
  const zebraFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF8FAFC' },
  };
  const totalFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  const styleSheetHeader = (
    ws: ExcelJS.Worksheet,
    title: string,
    subtitle: string,
    headers: string[],
    colWidths: number[]
  ) => {
    ws.views = [{ rightToLeft: true, state: 'frozen', ySplit: 4 }];
    ws.mergeCells(1, 1, 1, headers.length);
    const tCell = ws.getCell(1, 1);
    tCell.value = title;
    tCell.font = titleFont;
    tCell.alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getRow(1).height = 28;

    ws.mergeCells(2, 1, 2, headers.length);
    const sCell = ws.getCell(2, 1);
    sCell.value = subtitle;
    sCell.font = { name: 'Tahoma', size: 9, color: { argb: 'FF475569' } };
    sCell.alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getRow(2).height = 20;

    ws.getRow(3).height = 8;

    const hRow = ws.getRow(4);
    hRow.values = headers;
    hRow.height = 26;
    hRow.eachCell((cell) => {
      cell.fill = headerFill;
      cell.font = headerFont;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorder;
    });

    colWidths.forEach((w, idx) => {
      ws.getColumn(idx + 1).width = w;
    });
  };

  const applyA4PageSetup = (
    ws: ExcelJS.Worksheet,
    orientation: 'landscape' | 'portrait',
    fitSinglePageHeight: boolean
  ) => {
    ws.pageSetup = {
      paperSize: 9, // A4
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: fitSinglePageHeight ? 1 : 0,
      horizontalCentered: true,
      verticalCentered: false,
      printTitlesRow: '1:4',
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    };
    ws.headerFooter.oddFooter = '&Cصفحه &P از &N — سامانه حضور و غیاب ST-Face 130';
  };

  const statusColors: Record<string, { bg: string; fg: string }> = {
    'عادی': { bg: 'FFDCFCE7', fg: 'FF166534' },
    'تعطیل‌کاری': { bg: 'FFDCFCE7', fg: 'FF166534' },
    'تأخیر/تعجیل': { bg: 'FFFEF3C7', fg: 'FF92400E' },
    'تردد ناقص': { bg: 'FFFEE2E2', fg: 'FF991B1B' },
    'غیبت': { bg: 'FFFEE2E2', fg: 'FF991B1B' },
    'مرخصی روزانه': { bg: 'FFE0F2FE', fg: 'FF075985' },
    'مأموریت': { bg: 'FFE0F2FE', fg: 'FF075985' },
    'تعطیل': { bg: 'FFF1F5F9', fg: 'FF475569' },
  };

  // Sheet 1: Monthly / Range Summary
  const ws1 = wb.addWorksheet('خلاصه جامع کارکرد');
  styleSheetHeader(
    ws1,
    `گزارش جامع کارکرد پرسنل — ${appDb.settings.company_name}`,
    `بازه گزارش: ${report.jalali_from} تا ${report.jalali_to} | تاریخ صدور: ${gregorianToJalali(getLocalTodayIso())}`,
    [
      'کد پرسنلی',
      'نام و نام خانوادگی',
      'سمت',
      'گروه کاری',
      'واحد',
      'شیفت و ساعت کار',
      'وضعیت پرسنل',
      'روز حضور',
      'روز غیبت',
      'مرخصی روزانه',
      'مأموریت',
      'تردد ناقص',
      'تعطیل‌کاری (روز)',
      'کارکرد مفید',
      'موظفی',
      'تأخیر',
      'تعجیل',
      'اضافه‌کاری',
      'تراز کارکرد',
      'نرخ حضور (%)',
    ],
    [11, 20, 18, 16, 14, 22, 12, 10, 10, 11, 10, 10, 12, 14, 14, 12, 12, 14, 14, 12]
  );

  report.monthly.forEach((m, i) => {
    const r = ws1.addRow([
      m.emp_id,
      m.name,
      m.role_title,
      m.group_name,
      m.department,
      `${m.shift_name} (${m.shift_window})`,
      m.active ? 'فعال' : 'غیرفعال',
      m.present_days,
      m.absent_days,
      m.leave_days,
      m.mission_days,
      m.incomplete_days,
      m.holiday_work_days,
      formatDurationFa(m.worked_mins, '0'),
      formatDurationFa(m.expected_mins, '0'),
      formatDurationFa(m.late_mins, '0'),
      formatDurationFa(m.early_mins, '0'),
      formatDurationFa(m.overtime_mins, '0'),
      m.balance_mins >= 0
        ? `+${formatDurationFa(m.balance_mins, '0')}`
        : `-${formatDurationFa(Math.abs(m.balance_mins), '0')}`,
      m.attendance_rate,
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });

  if (report.monthly.length > 0) {
    const tot = ws1.addRow([
      'جمع کل',
      `${report.monthly.length} نفر`,
      '',
      '',
      '',
      '',
      '',
      report.monthly.reduce((s, x) => s + x.present_days, 0),
      report.monthly.reduce((s, x) => s + x.absent_days, 0),
      report.monthly.reduce((s, x) => s + x.leave_days, 0),
      report.monthly.reduce((s, x) => s + x.mission_days, 0),
      report.monthly.reduce((s, x) => s + x.incomplete_days, 0),
      report.monthly.reduce((s, x) => s + x.holiday_work_days, 0),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.worked_mins, 0), '0'),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.expected_mins, 0), '0'),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.late_mins, 0), '0'),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.early_mins, 0), '0'),
      formatDurationFa(report.monthly.reduce((s, x) => s + x.overtime_mins, 0), '0'),
      '',
      Math.round(
        report.monthly.reduce((s, x) => s + x.attendance_rate, 0) / report.monthly.length
      ),
    ]);
    tot.height = 24;
    tot.eachCell((cell) => {
      cell.fill = totalFill;
      cell.font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = thinBorder;
    });
  }

  // Sheet 2: Daily Detailed Logs
  const ws2 = wb.addWorksheet('ریز تردد روزانه');
  styleSheetHeader(
    ws2,
    'ریز ترددهای روزانه پرسنل',
    `بازه گزارش: ${report.jalali_from} تا ${report.jalali_to} | تعداد رکورد: ${report.daily.length}`,
    [
      'کد پرسنلی',
      'نام و نام خانوادگی',
      'گروه کاری',
      'تاریخ شمسی',
      'روز هفته',
      'ورود اول',
      'روش ورود',
      'خروج آخر',
      'روش خروج',
      'کل ترددهای روز (با روش احراز)',
      'روش احراز هویت',
      'کارکرد مفید',
      'موظفی',
      'تأخیر',
      'تعجیل',
      'اضافه‌کاری',
      'وضعیت',
      'توضیحات',
    ],
    [11, 20, 16, 13, 12, 10, 13, 10, 13, 30, 18, 13, 13, 12, 12, 13, 14, 30]
  );

  report.daily.forEach((d, i) => {
    const detailedPunchesText =
      d.punch_details && d.punch_details.length > 0
        ? d.punch_details.map((p) => `${p.time} (${p.method})`).join(' | ')
        : d.all_punches;
    const r = ws2.addRow([
      d.emp_id,
      d.name,
      d.group_name,
      d.jalali_date,
      d.weekday_name,
      d.in_time,
      d.in_verify_method || '-',
      d.out_time,
      d.out_verify_method || '-',
      detailedPunchesText,
      d.verify_summary,
      formatDurationFa(d.worked_mins, '-'),
      formatDurationFa(d.expected_mins, '-'),
      formatDurationFa(d.late_mins, '-'),
      formatDurationFa(d.early_mins, '-'),
      formatDurationFa(d.overtime_mins, '-'),
      d.status,
      d.note,
    ]);
    r.height = 21;
    r.eachCell((cell, colNum) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: colNum === 18 ? 'right' : 'center',
        vertical: 'middle',
      };
      if (colNum === 17 && statusColors[d.status]) {
        const sc = statusColors[d.status];
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sc.bg } };
        cell.font = { name: 'Tahoma', size: 9.5, bold: true, color: { argb: sc.fg } };
      } else if (i % 2 === 1) {
        cell.fill = zebraFill;
      }
    });
  });

  // Sheet 3: Work Groups Report
  const ws3 = wb.addWorksheet('گزارش گروه‌های کاری');
  styleSheetHeader(
    ws3,
    'خلاصه عملکرد گروه‌های کاری',
    `بازه گزارش: ${report.jalali_from} تا ${report.jalali_to}`,
    [
      'نام گروه کاری',
      'شیفت پیش‌فرض',
      'تعداد پرسنل',
      'روزهای حضور',
      'روزهای غیبت',
      'مرخصی/مأموریت',
      'تردد ناقص',
      'مجموع کارکرد',
      'مجموع تأخیر',
      'مجموع تعجیل',
      'مجموع اضافه‌کاری',
      'نرخ حضور (%)',
    ],
    [20, 22, 12, 12, 12, 14, 12, 15, 14, 14, 15, 12]
  );

  report.groups.forEach((g, i) => {
    const r = ws3.addRow([
      g.group_name,
      g.shift_name,
      g.employee_count,
      g.present_rows,
      g.absent_rows,
      g.leave_rows,
      g.incomplete_rows,
      formatDurationFa(g.worked_mins, '0'),
      formatDurationFa(g.late_mins, '0'),
      formatDurationFa(g.early_mins, '0'),
      formatDurationFa(g.overtime_mins, '0'),
      g.attendance_rate,
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });

  // Sheet 4: Leaves & Missions
  const ws4 = wb.addWorksheet('مرخصی و مأموریت‌ها');
  styleSheetHeader(
    ws4,
    'لیست مرخصی‌ها و مأموریت‌ها',
    `بازه گزارش: ${report.jalali_from} تا ${report.jalali_to}`,
    ['کد پرسنلی', 'نام پرسنل', 'نوع', 'از تاریخ (شمسی)', 'تا تاریخ (شمسی)', 'ساعت', 'توضیحات'],
    [12, 22, 16, 15, 15, 10, 32]
  );
  const empNameMap = new Map(appDb.employees.map((e) => [e.emp_id, e.name]));
  const filteredLeaves = appDb.leaves.filter(
    (lv) => lv.date_to >= report.date_from && lv.date_from <= report.date_to
  );
  filteredLeaves.forEach((lv, i) => {
    const r = ws4.addRow([
      lv.emp_id,
      empNameMap.get(lv.emp_id) || lv.emp_id,
      lv.leave_type,
      gregorianToJalali(lv.date_from),
      gregorianToJalali(lv.date_to),
      lv.hours || '-',
      lv.note || '',
    ]);
    r.height = 21;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });

  // Sheet 5: Shamsi Holidays
  const ws5 = wb.addWorksheet('تعطیلات تقویم شمسی');
  styleSheetHeader(
    ws5,
    'فهرست تعطیلات ثبت‌شده در تقویم شمسی',
    `تعداد کل روزهای تعطیل ثبت‌شده: ${appDb.holidays.length}`,
    ['تاریخ شمسی', 'تاریخ میلادی', 'عنوان مناسبت', 'منبع'],
    [15, 15, 42, 16]
  );
  [...appDb.holidays]
    .sort((a, b) => a.h_date.localeCompare(b.h_date))
    .forEach((h, i) => {
      const srcLabel =
        h.source === 'api' ? 'تقویم آنلاین' : h.source === 'official' ? 'تعطیل رسمی' : 'تعریف شرکت';
      const r = ws5.addRow([gregorianToJalali(h.h_date), h.h_date, h.title, srcLabel]);
      r.height = 21;
      r.eachCell((cell, colNum) => {
        cell.font = bodyFont;
        cell.border = thinBorder;
        cell.alignment = { horizontal: colNum === 3 ? 'right' : 'center', vertical: 'middle' };
        if (i % 2 === 1) cell.fill = zebraFill;
      });
    });

  // Sheet 6: Analytical Ranking
  const ws6 = wb.addWorksheet('تحلیل و رتبه‌بندی');
  styleSheetHeader(
    ws6,
    'گزارش تحلیلی و رتبه‌بندی نظم پرسنل',
    `بازه گزارش: ${report.jalali_from} تا ${report.jalali_to} | میانگین ورود: ${report.analytics.avg_in_time} | میانگین خروج: ${report.analytics.avg_out_time} | نرخ حضور: ${report.analytics.overall_attendance_rate}%`,
    [
      'رتبه',
      'کد پرسنلی',
      'نام و نام خانوادگی',
      'گروه کاری',
      'روز حضور',
      'روز به‌موقع',
      'غیبت',
      'تردد ناقص',
      'تأخیر/تعجیل',
      'کارکرد مفید',
      'اضافه‌کاری',
      'نرخ حضور (%)',
      'امتیاز نظم (از ۱۰۰)',
    ],
    [8, 12, 22, 16, 10, 11, 9, 10, 14, 14, 14, 12, 16]
  );
  report.analytics.rankings.forEach((rk, i) => {
    const r = ws6.addRow([
      rk.rank,
      rk.emp_id,
      rk.name,
      rk.group_name,
      rk.present_days,
      rk.on_time_days,
      rk.absent_days,
      rk.incomplete_days,
      formatDurationFa(rk.late_early_mins, '0'),
      formatDurationFa(rk.worked_mins, '0'),
      formatDurationFa(rk.overtime_mins, '0'),
      rk.attendance_rate,
      rk.punctuality_score,
    ]);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = bodyFont;
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      if (i % 2 === 1) cell.fill = zebraFill;
    });
  });

  // Apply A4 print setup to EVERY sheet:
  // Wide/summary sheets fit neatly across 1 A4 page wide; multi-row general reports flow vertically across pages if large.
  applyA4PageSetup(ws1, 'landscape', report.monthly.length <= 28);
  applyA4PageSetup(ws2, 'landscape', report.daily.length <= 28);
  applyA4PageSetup(ws3, 'landscape', report.groups.length <= 28);
  applyA4PageSetup(ws4, 'portrait', filteredLeaves.length <= 36);
  applyA4PageSetup(ws5, 'portrait', appDb.holidays.length <= 38);
  applyA4PageSetup(ws6, 'landscape', report.analytics.rankings.length <= 28);

  return wb;
}

const BACKUP_FILE_RE = /^backup_[a-zA-Z0-9_-]+\.zip$/;
const ARCHIVE_FILE_RE = /^archive_(\d{4})_[a-zA-Z0-9_-]+\.zip$/;
const FORBIDDEN_ROOTS = [
  '/',
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
  '/lib',
  '/lib64',
  '/root',
];

function resolveAndValidateBackupDir(rawInput?: string): {
  configured: string;
  resolved: string;
  ok: boolean;
  error?: string;
} {
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!trimmed) {
    const resolved = path.resolve(DEFAULT_BACKUP_DIR);
    return { configured: 'data/backups', resolved, ok: true };
  }
  if (trimmed.includes('\0') || trimmed.length > 300) {
    return {
      configured: trimmed,
      resolved: path.resolve(DEFAULT_BACKUP_DIR),
      ok: false,
      error: 'مسیر پوشه پشتیبان نامعتبر است.',
    };
  }
  const resolved = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(__dirname, trimmed);

  for (const root of FORBIDDEN_ROOTS) {
    if (resolved === root || (root !== '/' && resolved.startsWith(`${root}/`))) {
      return {
        configured: trimmed,
        resolved,
        ok: false,
        error: 'امکان استفاده از مسیرهای سیستمی به عنوان پوشه پشتیبان وجود ندارد.',
      };
    }
  }
  return { configured: trimmed, resolved, ok: true };
}

function resolveAndValidateSharedAppsDir(rawInput?: string): {
  configured: string;
  resolved: string;
  ok: boolean;
  error?: string;
} {
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!trimmed) {
    return { configured: '', resolved: '', ok: true };
  }
  if (trimmed.includes('\0') || trimmed.length > 300) {
    return {
      configured: trimmed,
      resolved: '',
      ok: false,
      error: 'مسیر پوشه نرم‌افزارهای اشتراکی نامعتبر است.',
    };
  }
  const resolved = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(__dirname, trimmed);

  for (const root of FORBIDDEN_ROOTS) {
    if (resolved === root || (root !== '/' && resolved.startsWith(`${root}/`))) {
      return {
        configured: trimmed,
        resolved,
        ok: false,
        error: 'امکان استفاده از مسیرهای سیستمی به عنوان پوشه نرم‌افزارهای اشتراکی وجود ندارد.',
      };
    }
  }
  return { configured: trimmed, resolved, ok: true };
}

function listSharedAppFiles(currentDb: AppDatabase): {
  ok: boolean;
  configured: string;
  resolved: string;
  error?: string;
  files: SharedAppFileInfo[];
} {
  const check = resolveAndValidateSharedAppsDir(currentDb.settings.shared_apps_dir);
  if (!check.ok || !check.configured) {
    return { ok: check.ok, configured: check.configured, resolved: check.resolved, error: check.error, files: [] };
  }
  if (!fs.existsSync(check.resolved)) {
    return {
      ok: false,
      configured: check.configured,
      resolved: check.resolved,
      error: 'پوشه تعریف‌شده روی سیستم اصلی پیدا نشد.',
      files: [],
    };
  }
  try {
    const entries = fs.readdirSync(check.resolved, { withFileTypes: true });
    const files: SharedAppFileInfo[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink() || !entry.isFile()) continue;
      if (entry.name.endsWith('.tmp') || entry.name.endsWith('.part')) continue;
      const fullPath = path.join(check.resolved, entry.name);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        files.push({
          filename: entry.name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          ext: path.extname(entry.name).toLowerCase().replace(/^\./, ''),
        });
      } catch {
        // skip unreadable entry
      }
    }
    files.sort((a, b) => a.filename.localeCompare(b.filename, 'fa'));
    return { ok: true, configured: check.configured, resolved: check.resolved, files };
  } catch (err) {
    return {
      ok: false,
      configured: check.configured,
      resolved: check.resolved,
      error: err instanceof Error ? err.message : 'خطا در خواندن پوشه نرم‌افزارهای اشتراکی.',
      files: [],
    };
  }
}

function getBackupStatusPayload(currentDb: AppDatabase) {
  const check = resolveAndValidateBackupDir(currentDb.settings.backup_dir);
  let isWritable = false;
  let error = check.error;
  const backups: Array<{ filename: string; sizeBytes: number; createdAt: string }> = [];

  if (check.ok) {
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const probe = path.join(check.resolved, `.write_probe_${Date.now()}`);
      fs.writeFileSync(probe, 'ok', 'utf-8');
      fs.unlinkSync(probe);
      isWritable = true;

      const entries = fs.readdirSync(check.resolved, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || entry.isSymbolicLink() || !BACKUP_FILE_RE.test(entry.name)) {
          continue;
        }
        const abs = path.join(check.resolved, entry.name);
        const st = fs.statSync(abs);
        backups.push({
          filename: entry.name,
          sizeBytes: st.size,
          createdAt: st.mtime.toISOString(),
        });
      }
      backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      isWritable = false;
      error =
        err instanceof Error
          ? `دسترسی نوشتن در پوشه پشتیبان برقرار نیست: ${err.message}`
          : 'دسترسی نوشتن در پوشه پشتیبان برقرار نیست.';
    }
  }

  const rawInterval = Number(currentDb.settings.auto_backup_interval_mins);
  const intervalMins =
    Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 1440
      ? Math.round(rawInterval)
      : 20;

  return {
    backup_dir: check.configured,
    resolved_dir: check.resolved,
    auto_backup_enabled: Boolean(currentDb.settings.auto_backup_enabled),
    auto_backup_interval_mins: intervalMins,
    ...(currentDb.settings.last_auto_backup_at
      ? { last_auto_backup_at: currentDb.settings.last_auto_backup_at }
      : {}),
    ...(currentDb.settings.last_auto_backup_file
      ? { last_auto_backup_file: currentDb.settings.last_auto_backup_file }
      : {}),
    is_writable: isWritable,
    error,
    backups,
  };
}

function pruneOldAutoBackups(targetDir: string, keepLatest = 72): void {
  try {
    const entries = fs
      .readdirSync(targetDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.isSymbolicLink() && /^backup_.*_auto\.zip$/.test(e.name))
      .map((e) => {
        const abs = path.join(targetDir, e.name);
        return { abs, mtimeMs: fs.statSync(abs).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = keepLatest; i < entries.length; i++) {
      fs.unlinkSync(entries[i].abs);
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function makeBackupFilename(prefix = 'full'): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return `backup_${stamp}_${safePrefix}.zip`;
}

async function createFullBackupZip(
  targetDir: string,
  prefix = 'full'
): Promise<{ filename: string; sizeBytes: number; fullPath: string }> {
  fs.mkdirSync(targetDir, { recursive: true });
  const filename = makeBackupFilename(prefix);
  const fullPath = path.join(targetDir, filename);

  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(fullPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    out.on('close', () => resolve());
    out.on('error', reject);
    archive.on('error', reject);
    archive.pipe(out);

    const manifest = {
      app: 'ST-Face 130 Attendance System',
      created_at: new Date().toISOString(),
      created_jalali: toPersianDigits(gregorianToJalali(getLocalTodayIso())),
      employee_count: db.employees.length,
      log_count: db.logs.length,
      leave_count: db.leaves.length,
      holiday_count: db.holidays.length,
      shift_count: db.shifts.length,
      group_count: db.groups.length,
    };

    archive.append(JSON.stringify(db, null, 2), { name: 'attendance-db.json' });
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });

    const assetsDir = path.join(__dirname, 'src', 'assets');
    if (fs.existsSync(assetsDir)) {
      const addDir = (dir: string, prefixPath: string) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (ent.name.startsWith('.') || ent.isSymbolicLink()) continue;
          const abs = path.join(dir, ent.name);
          const rel = `${prefixPath}/${ent.name}`;
          if (ent.isDirectory()) addDir(abs, rel);
          else if (ent.isFile()) archive.file(abs, { name: rel });
        }
      };
      addDir(assetsDir, 'assets');
    }

    archive.finalize().catch(reject);
  });

  const st = fs.statSync(fullPath);
  return { filename, sizeBytes: st.size, fullPath };
}

function getJalaliYearFromIso(isoDate: string): number {
  const j = gregorianToJalali(isoDate);
  const yr = Number(String(j).split('/')[0]);
  return Number.isFinite(yr) && yr > 1300 ? yr : 0;
}

function getJalaliYearBoundsIso(jalaliYear: number): { dateFrom: string; dateTo: string } {
  const dateFrom = jalaliToGregorian(`${jalaliYear}/01/01`);
  const lastDay = getJalaliMonthDays(jalaliYear, 12);
  const dateTo = jalaliToGregorian(`${jalaliYear}/12/${String(lastDay).padStart(2, '0')}`);
  return { dateFrom, dateTo };
}

function listArchiveFiles(targetDir: string) {
  const archives: Array<{
    filename: string;
    jalaliYear: number;
    sizeBytes: number;
    createdAt: string;
  }> = [];
  if (!fs.existsSync(targetDir)) return archives;
  try {
    const entries = fs.readdirSync(targetDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const m = entry.name.match(ARCHIVE_FILE_RE);
      if (!m) continue;
      const abs = path.join(targetDir, entry.name);
      const st = fs.statSync(abs);
      archives.push({
        filename: entry.name,
        jalaliYear: Number(m[1]),
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      });
    }
    archives.sort((a, b) => b.jalaliYear - a.jalaliYear || b.createdAt.localeCompare(a.createdAt));
  } catch {
    // ignore unreadable directory
  }
  return archives;
}

function buildStorageStatsPayload() {
  const todayIso = getLocalTodayIso();
  const currentJalaliYear = getJalaliYearFromIso(todayIso);
  let dbSizeBytes = 0;
  try {
    if (fs.existsSync(DB_PATH)) dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }

  const yearMap = new Map<number, { logCount: number; leaveCount: number; holidayCount: number }>();
  const ensureYear = (y: number) => {
    let row = yearMap.get(y);
    if (!row) {
      row = { logCount: 0, leaveCount: 0, holidayCount: 0 };
      yearMap.set(y, row);
    }
    return row;
  };

  for (const log of db.logs) {
    const y = getJalaliYearFromIso(log.punch_date);
    if (y > 0) ensureYear(y).logCount += 1;
  }
  for (const lv of db.leaves) {
    const y = getJalaliYearFromIso(lv.date_from);
    if (y > 0) ensureYear(y).leaveCount += 1;
  }
  for (const h of db.holidays) {
    const y = getJalaliYearFromIso(h.h_date);
    if (y > 0) ensureYear(y).holidayCount += 1;
  }

  const years = Array.from(yearMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([jalaliYear, counts]) => {
      const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
      // Realistic compact JSON estimate (~150 bytes/punch, ~160 bytes/leave, ~90 bytes/holiday)
      const estBytes = counts.logCount * 150 + counts.leaveCount * 160 + counts.holidayCount * 90;
      return {
        jalaliYear,
        dateFrom,
        dateTo,
        logCount: counts.logCount,
        leaveCount: counts.leaveCount,
        holidayCount: counts.holidayCount,
        estBytes,
        isCurrentYear: jalaliYear === currentJalaliYear,
      };
    });

  const check = resolveAndValidateBackupDir(db.settings.backup_dir);
  const archives = check.ok ? listArchiveFiles(check.resolved) : [];

  return {
    dbSizeBytes,
    employeeCount: db.employees.length,
    activeEmployeeCount: db.employees.filter((e) => e.active).length,
    logCount: db.logs.length,
    leaveCount: db.leaves.length,
    holidayCount: db.holidays.length,
    userCount: Array.isArray(db.users) ? db.users.length : 0,
    // 120 employees × ~3 punches/day × 300 workdays × ~150 bytes compact JSON ≈ 16 MB/year
    estYearBytesFor120: 120 * 3 * 300 * 150,
    currentJalaliYear,
    years,
    archives,
  };
}

async function createYearArchiveZip(
  targetDir: string,
  jalaliYear: number
): Promise<{
  filename: string;
  sizeBytes: number;
  fullPath: string;
  archivedLogs: number;
  archivedLeaves: number;
  archivedHolidays: number;
  dateFrom: string;
  dateTo: string;
}> {
  fs.mkdirSync(targetDir, { recursive: true });
  const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
  const logs = db.logs.filter((l) => l.punch_date >= dateFrom && l.punch_date <= dateTo);
  const leaves = db.leaves.filter((lv) => lv.date_from >= dateFrom && lv.date_to <= dateTo);
  const holidays = db.holidays.filter((h) => h.h_date >= dateFrom && h.h_date <= dateTo);

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const filename = `archive_${jalaliYear}_${stamp}.zip`;
  const fullPath = path.join(targetDir, filename);

  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(fullPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    out.on('close', () => resolve());
    out.on('error', reject);
    archive.on('error', reject);
    archive.pipe(out);

    const yearData = {
      type: 'yearly-archive',
      jalaliYear,
      dateFrom,
      dateTo,
      logs,
      leaves,
      holidays,
      employees_snapshot: db.employees,
      shifts_snapshot: db.shifts,
      groups_snapshot: db.groups,
    };
    const manifest = {
      app: 'ST-Face 130 Attendance System',
      type: 'yearly-archive',
      jalali_year: jalaliYear,
      date_from: dateFrom,
      date_to: dateTo,
      created_at: new Date().toISOString(),
      log_count: logs.length,
      leave_count: leaves.length,
      holiday_count: holidays.length,
      employee_count: db.employees.length,
    };

    archive.append(JSON.stringify(yearData), { name: 'year-data.json' });
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
    archive.finalize().catch(reject);
  });

  const st = fs.statSync(fullPath);
  return {
    filename,
    sizeBytes: st.size,
    fullPath,
    archivedLogs: logs.length,
    archivedLeaves: leaves.length,
    archivedHolidays: holidays.length,
    dateFrom,
    dateTo,
  };
}

function readEntryFromZip(zipBuffer: Buffer, entryName: string): Buffer | null {
  // Locate End of Central Directory (EOCD)
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < cdEntries; i++) {
    if (cdOffset + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    const compSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
    const fileName = zipBuffer.toString('utf-8', cdOffset + 46, cdOffset + 46 + nameLen);

    if (fileName === entryName) {
      if (localHeaderOffset + 30 > zipBuffer.length) return null;
      if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
      const lNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > zipBuffer.length) return null;
      const compData = zipBuffer.subarray(dataStart, dataStart + compSize);
      if (method === 0) return Buffer.from(compData);
      if (method === 8) return zlib.inflateRawSync(compData);
      return null;
    }

    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

// Authentication & Role-Based Access Control (scrypt password hashing + opaque in-memory sessions)
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessions = new Map<string, { userId: number; expiresAt: number }>();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf-8');
  const bb = Buffer.from(b, 'utf-8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function normalizePermissions(raw: unknown, role: UserRole): UserPermissions {
  if (role === 'admin') return { ...ALL_PERMISSIONS };
  if (role === 'employee') return { ...DEFAULT_USER_PERMISSIONS, view_reports: false };
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    view_reports: typeof obj.view_reports === 'boolean' ? obj.view_reports : DEFAULT_USER_PERMISSIONS.view_reports,
    manage_employees: typeof obj.manage_employees === 'boolean' ? obj.manage_employees : false,
    manage_groups: typeof obj.manage_groups === 'boolean' ? obj.manage_groups : false,
    manage_calendar: typeof obj.manage_calendar === 'boolean' ? obj.manage_calendar : false,
    manage_alerts: typeof obj.manage_alerts === 'boolean' ? obj.manage_alerts : false,
    manage_device: typeof obj.manage_device === 'boolean' ? obj.manage_device : false,
    manage_settings: typeof obj.manage_settings === 'boolean' ? obj.manage_settings : false,
    edit_punches: typeof obj.edit_punches === 'boolean' ? obj.edit_punches : false,
    approve_requests: typeof obj.approve_requests === 'boolean' ? obj.approve_requests : false,
    manage_supplies: typeof obj.manage_supplies === 'boolean' ? obj.manage_supplies : false,
    manage_meals: typeof obj.manage_meals === 'boolean' ? obj.manage_meals : false,
    manage_meetings: typeof obj.manage_meetings === 'boolean' ? obj.manage_meetings : false,
    manage_vehicles: typeof obj.manage_vehicles === 'boolean' ? obj.manage_vehicles : false,
  };
}

function toPublicUser(u: StoredUser): PublicUser {
  const pub: PublicUser = {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    active: u.active,
    permissions:
      u.role === 'admin'
        ? { ...ALL_PERMISSIONS }
        : normalizePermissions(u.permissions, u.role),
    created_at: u.created_at,
  };
  if (u.emp_id) {
    pub.emp_id = u.emp_id;
  }
  if (u.role === 'user' && Array.isArray(u.approver_group_ids) && u.approver_group_ids.length > 0) {
    pub.approver_group_ids = u.approver_group_ids;
  }
  if (u.delegate_approver_user_id) {
    pub.delegate_approver_user_id = u.delegate_approver_user_id;
  }
  return pub;
}

function buildApproverDirectory(database: AppDatabase): ApproverDirectoryItem[] {
  const users = Array.isArray(database.users) ? database.users : [];
  const routing = database.settings.request_routing;
  return users
    .filter((u) => u.active && u.role !== 'employee')
    .map((u) => {
      const perms = normalizePermissions(u.permissions, u.role);
      const isAdmin = u.role === 'admin';
      return {
        id: u.id,
        display_name: u.display_name,
        role: u.role,
        approver_group_ids: Array.isArray(u.approver_group_ids) ? u.approver_group_ids : [],
        delegate_approver_user_id: u.delegate_approver_user_id || null,
        can_approve_leaves: isAdmin || Boolean(perms.approve_requests),
        can_manage_supplies:
          isAdmin ||
          Boolean(perms.manage_supplies) ||
          Boolean(routing?.supply_handler_user_ids?.includes(u.id)),
        can_manage_meals:
          isAdmin ||
          Boolean(perms.manage_meals) ||
          Boolean(routing?.meal_handler_user_ids?.includes(u.id)),
        can_manage_meetings:
          isAdmin ||
          Boolean(perms.manage_meetings) ||
          Boolean(routing?.meeting_handler_user_ids?.includes(u.id)),
        can_manage_vehicles:
          isAdmin ||
          Boolean(perms.manage_vehicles) ||
          Boolean(routing?.vehicle_handler_user_ids?.includes(u.id)),
      };
    });
}

function userCanAccessAnyOfficeCartable(user: StoredUser): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'employee') return false;
  const routing = db.settings.request_routing;
  const pub = toPublicUser(user);
  return (
    canUserManageOfficeCategory(pub, 'supply', routing) ||
    canUserManageOfficeCategory(pub, 'meal', routing) ||
    canUserManageOfficeCategory(pub, 'meeting', routing) ||
    canUserManageOfficeCategory(pub, 'vehicle', routing) ||
    (Array.isArray(routing?.deputy_approver_user_ids) && routing.deputy_approver_user_ids.includes(user.id)) ||
    (Boolean(user.permissions?.approve_requests) &&
      Array.isArray(db.office_requests) &&
      db.office_requests.some((r) => r.status === 'pending' && r.approval_stage === 'deputy')) ||
    (Array.isArray(db.office_requests) &&
      db.office_requests.some(
        (r) => r.assigned_handler_user_id === user.id || r.referred_from_user_id === user.id
      ))
  );
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [tok, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) sessions.delete(tok);
  }
}

function revokeUserSessions(userId: number): void {
  for (const [tok, sess] of sessions.entries()) {
    if (sess.userId === userId) sessions.delete(tok);
  }
}

function createSessionToken(userId: number): string {
  cleanupExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function getSessionUser(req: Request): StoredUser | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const sess = sessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const users = Array.isArray(db.users) ? db.users : [];
  const user = users.find((u) => u.id === sess.userId);
  if (!user || !user.active) return null;
  return user;
}

function userHasPerm(user: StoredUser, perm: keyof UserPermissions): boolean {
  if (user.role === 'admin') return true;
  return Boolean(user.permissions?.[perm]);
}

function isDeputyAllowedForOffice(user: StoredUser): boolean {
  if (user.role === 'admin') return true;
  const deputyIds = db.settings.request_routing?.deputy_approver_user_ids || [];
  if (deputyIds.includes(user.id)) return true;
  // Fallback: اگر فهرست معاونان خودرو در مسیریابی تنظیم نشده باشد، معاونان تأییدکننده مرخصی/مأموریت مجاز هستند
  return deputyIds.length === 0 && Boolean(user.permissions?.approve_requests);
}

function findLinkedVehicleForLeave(leave: LeaveRequest): OfficeRequest | undefined {
  const all = Array.isArray(db.office_requests) ? db.office_requests : [];
  if (leave.vehicle_request_id) {
    const byId = all.find((o) => o.id === leave.vehicle_request_id);
    if (byId) return byId;
  }
  return all.find((o) => o.mission_request_id === leave.id);
}

function enrichOfficeWithMission<T extends OfficeRequest>(office: T): T {
  if (office.category !== 'vehicle' || !office.mission_request_id) return office;
  const lv = (db.leave_requests || []).find((l) => l.id === office.mission_request_id);
  if (!lv) return office;
  return {
    ...office,
    linked_mission: {
      id: lv.id,
      emp_id: lv.emp_id,
      emp_name: lv.emp_name,
      date_from: lv.date_from,
      date_to: lv.date_to,
      ...(lv.time_from ? { time_from: lv.time_from } : {}),
      ...(lv.time_to ? { time_to: lv.time_to } : {}),
      ...(lv.destination ? { destination: lv.destination } : {}),
      ...(lv.letter_number ? { letter_number: lv.letter_number } : {}),
      status: lv.status,
      ...(lv.transport_mode ? { transport_mode: lv.transport_mode } : {}),
    },
  };
}

/**
 * همگام‌سازی وضعیت مأموریت با درخواست وسیله نقلیه مرتبط:
 * - رد شدن درخواست خودرو → رد مأموریت در انتظار
 * - تکمیل تأیید معاون و ثبت/تعیین وسیله توسط کارشناس → قطعی شدن خودکار مأموریت و درج در سابقه مرخصی/مأموریت
 */
function syncLinkedMissionFromVehicle(
  office: OfficeRequest,
  actorName: string,
  nowIso: string
): { changed: boolean; finalized?: boolean; rejected?: boolean } {
  if (office.category !== 'vehicle') return { changed: false };
  const leave = (db.leave_requests || []).find(
    (l) => l.id === office.mission_request_id || (l.vehicle_request_id && l.vehicle_request_id === office.id)
  );
  if (!leave) return { changed: false };
  if (!Array.isArray(leave.timeline)) leave.timeline = [];

  if (leave.status === 'pending' && office.status === 'rejected') {
    leave.status = 'rejected';
    leave.reviewed_by_user_id = office.handled_by_user_id;
    leave.reviewed_by_name = actorName;
    leave.reviewed_at = nowIso;
    leave.review_note = `عدم تأیید درخواست وسیله نقلیه — ${office.handler_note || 'رد توسط بررسی‌کننده'}`;
    leave.timeline.push({
      action: 'rejected',
      by_name: actorName,
      at: nowIso,
      note: `مأموریت به دلیل رد شدن درخواست وسیله نقلیه (#${office.id}) رد شد.`,
    });
    return { changed: true, rejected: true };
  }

  const gate = evaluateMissionVehicleGate(leave, office);
  if (leave.status === 'pending' && gate.ready) {
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: leave.emp_id,
      date_from: leave.date_from,
      date_to: leave.date_to,
      leave_type: leave.leave_type,
    });
    if (conflictCheck.hasBlockingConflict) {
      const firstMsg = conflictCheck.conflicts.find((c) => c.severity === 'blocking')?.message || '';
      const lastNote = leave.timeline[leave.timeline.length - 1]?.note || '';
      if (!lastNote.includes('تداخل زمانی')) {
        leave.timeline.push({
          action: 'referred',
          by_name: actorName,
          at: nowIso,
          note: `مشخصات خودرو تأیید شد اما مأموریت به دلیل تداخل زمانی نیازمند تأیید دستی مدیر/معاون است. ${firstMsg}`.slice(0, 240),
        });
        return { changed: true };
      }
      return { changed: false };
    }

    const specsLine = formatAssignedVehicleLine(office);
    const noteParts = [
      `درخواست مأموریت #${leave.id}`,
      leave.destination ? `مقصد: ${leave.destination}` : '',
      leave.letter_number ? `شماره نامه: ${leave.letter_number}` : '',
      leave.time_from && leave.time_to ? `ساعت ${leave.time_from} تا ${leave.time_to}` : '',
      specsLine ? `وسیله نقلیه (${office.transport_mode === 'personal' ? 'شخصی' : 'دولتی'}): ${specsLine}` : '',
      office.deputy_approved_by_name ? `مجوز/تأیید معاون: ${office.deputy_approved_by_name}` : '',
      `تأیید کارشناس: ${office.handled_by_name || actorName}`,
      leave.reason ? leave.reason : '',
    ].filter(Boolean);

    const lv = {
      id: db.nextLeaveId++,
      emp_id: leave.emp_id,
      date_from: leave.date_from,
      date_to: leave.date_to,
      leave_type: leave.leave_type,
      hours: leave.leave_type === 'مأموریت' && Number(leave.hours) > 0 ? Number(leave.hours) : 0,
      note: noteParts.join(' | ').slice(0, 200),
    };
    db.leaves.push(lv);

    leave.status = 'approved';
    leave.reviewed_by_user_id = office.handled_by_user_id || office.deputy_approved_by_user_id;
    leave.reviewed_by_name = `گردش‌کار خودرو (${actorName})`;
    leave.reviewed_at = nowIso;
    leave.review_note = `قطعی شدن خودکار پس از تأیید معاون و ثبت وسیله نقلیه توسط کارشناس (${specsLine})`;
    leave.approved_leave_id = lv.id;
    leave.timeline.push({
      action: 'approved',
      by_name: actorName,
      at: nowIso,
      note: `مأموریت قطعی شد؛ مشخصات وسیله نقلیه: ${specsLine}${leave.review_note ? ` — ${office.handler_note || ''}`.slice(0, 80) : ''}`,
    });
    return { changed: true, finalized: true };
  }
  return { changed: false };
}

function checkRoutePermission(req: Request, user: StoredUser): { allowed: boolean; reason?: string } {
  const p = req.path;
  const m = req.method.toUpperCase();

  // Self-service portal & version/auth endpoints
  if (
    p === '/api/version' ||
    p === '/api/auth/me' ||
    p === '/api/auth/change-password' ||
    p === '/api/system/save-and-exit'
  ) {
    return { allowed: true };
  }
  if (p === '/api/portal/me') {
    return user.emp_id
      ? { allowed: true }
      : { allowed: false, reason: 'حساب کاربری شما به هیچ پرونده پرسنلی متصل نیست.' };
  }
  if (p === '/api/approvers' && m === 'GET') {
    return { allowed: true };
  }
  if (p === '/api/leave-requests') {
    if (m === 'GET') {
      return user.emp_id || userHasPerm(user, 'approve_requests')
        ? { allowed: true }
        : { allowed: false, reason: 'دسترسی به کارتابل درخواست‌های مرخصی و مأموریت برای حساب شما فعال نیست.' };
    }
    if (m === 'POST') {
      return user.emp_id || user.role === 'admin'
        ? { allowed: true }
        : { allowed: false, reason: 'برای ثبت درخواست، ابتدا پرونده پرسنلی را به حساب کاربری متصل کنید.' };
    }
  }
  if (/^\/api\/leave-requests\/\d+\/cancel$/.test(p) && m === 'POST') {
    return user.emp_id || user.role === 'admin'
      ? { allowed: true }
      : { allowed: false, reason: 'لغو درخواست فقط توسط صاحب درخواست یا مدیر سیستم مجاز است.' };
  }
  if (/^\/api\/leave-requests\/\d+\/(review|refer)$/.test(p) && m === 'POST') {
    return userHasPerm(user, 'approve_requests')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی بررسی یا ارجاع درخواست مرخصی و مأموریت برای حساب شما فعال نیست.' };
  }
  if (p === '/api/shared-apps/files' && m === 'GET') {
    return { allowed: true };
  }
  if (p.startsWith('/api/shared-apps/download/') && m === 'GET') {
    return { allowed: true };
  }
  if (p === '/api/office-requests') {
    if (m === 'GET') {
      return user.emp_id || userCanAccessAnyOfficeCartable(user)
        ? { allowed: true }
        : { allowed: false, reason: 'دسترسی به کارتابل خدمات داخلی (اقلام، غذا و جلسات) برای حساب شما فعال نیست.' };
    }
    if (m === 'POST') {
      return user.emp_id || user.role === 'admin'
        ? { allowed: true }
        : { allowed: false, reason: 'برای ثبت درخواست، ابتدا پرونده پرسنلی را به حساب کاربری متصل کنید.' };
    }
  }
  if (/^\/api\/office-requests\/\d+\/cancel$/.test(p) && m === 'POST') {
    return user.emp_id || user.role === 'admin'
      ? { allowed: true }
      : { allowed: false, reason: 'لغو درخواست فقط توسط صاحب درخواست یا مدیر مجاز است.' };
  }
  if (/^\/api\/office-requests\/\d+\/(review|refer)$/.test(p) && m === 'POST') {
    return userCanAccessAnyOfficeCartable(user)
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی بررسی یا ارجاع درخواست خدمات داخلی برای حساب شما فعال نیست.' };
  }

  // Strictly isolate employee accounts from all admin/operator endpoints
  if (user.role === 'employee') {
    return { allowed: false, reason: 'حساب پرسنلی فقط به پنل اختصاصی درخواست مرخصی و مأموریت دسترسی دارد.' };
  }

  if (p === '/api/bootstrap') {
    return { allowed: true };
  }
  if (p === '/api/diagnostics/connection') {
    if (req.query.scope === 'device') {
      return userHasPerm(user, 'manage_device')
        ? { allowed: true }
        : {
            allowed: false,
            reason: 'دسترسی مستقیم به دستگاه ST-Face 130 فقط برای مدیر سیستم یا کاربر دارای مجوز دستگاه فعال است.',
          };
    }
    return userHasPerm(user, 'manage_alerts') || userHasPerm(user, 'manage_device')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به تست کامل اتصال برای حساب شما فعال نیست.' };
  }
  if (p === '/api/export/excel') {
    return userHasPerm(user, 'view_reports')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به خروجی اکسل گزارش برای حساب شما فعال نیست.' };
  }
  if (p === '/api/reset' || p.startsWith('/api/users') || p === '/api/network-info') {
    return user.role === 'admin'
      ? { allowed: true }
      : { allowed: false, reason: 'این بخش فقط برای مدیر سیستم (ادمین) مجاز است.' };
  }
  if (p === '/api/employees/bulk-shad-ids') {
    return userHasPerm(user, 'manage_employees') || userHasPerm(user, 'manage_alerts')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به ویرایش آیدی‌های شاد برای حساب شما فعال نیست.' };
  }
  if (p === '/api/employees/bonus-leave') {
    return userHasPerm(user, 'manage_employees') || userHasPerm(user, 'manage_calendar')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به تخصیص مرخصی هدیه برای حساب شما فعال نیست.' };
  }
  if (p === '/api/settings/leave-policy') {
    return userHasPerm(user, 'manage_calendar') || userHasPerm(user, 'manage_settings')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به تنظیم سهمیه مرخصی سالانه برای حساب شما فعال نیست.' };
  }
  if (
    p === '/api/settings/portal-links' ||
    p === '/api/settings/shared-apps-config' ||
    p === '/api/settings/routing'
  ) {
    return userHasPerm(user, 'manage_settings')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به تنظیمات سامانه و مسیریابی درخواست‌ها برای حساب شما فعال نیست.' };
  }
  if (p.startsWith('/api/employees') && m !== 'GET') {
    return userHasPerm(user, 'manage_employees')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به مدیریت پرسنل برای حساب شما فعال نیست.' };
  }
  if ((p.startsWith('/api/groups') || p.startsWith('/api/shifts') || p.startsWith('/api/schedule-overrides')) && m !== 'GET') {
    return userHasPerm(user, 'manage_groups')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به گروه‌ها و ساعات کاری برای حساب شما فعال نیست.' };
  }
  if (p.startsWith('/api/messenger')) {
    return userHasPerm(user, 'manage_alerts')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به اطلاع‌رسانی و پیام‌رسان شاد برای حساب شما فعال نیست.' };
  }
  if ((p.startsWith('/api/leaves') || p.startsWith('/api/holidays')) && m !== 'GET') {
    return userHasPerm(user, 'manage_calendar')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به تقویم و مرخصی برای حساب شما فعال نیست.' };
  }
  if (p === '/api/logs/manual' || p === '/api/logs/day' || p.startsWith('/api/logs/')) {
    return userHasPerm(user, 'edit_punches')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به ویرایش یا ثبت تردد دستی/اصلاحی برای حساب شما فعال نیست.' };
  }
  if (p === '/api/settings' || p === '/api/device/sync' || p === '/api/import-file' || p === '/api/import-backup') {
    return userHasPerm(user, 'manage_device')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به دستگاه و فایل فلش برای حساب شما فعال نیست.' };
  }
  if (p.startsWith('/api/backups')) {
    return userHasPerm(user, 'manage_settings')
      ? { allowed: true }
      : { allowed: false, reason: 'دسترسی به پشتیبان‌گیری برای حساب شما فعال نیست.' };
  }
  return { allowed: true };
}

function isPublicApiPath(p: string): boolean {
  return (
    p === '/api/auth/status' ||
    p === '/api/auth/setup' ||
    p === '/api/auth/login' ||
    p === '/api/auth/logout' ||
    p === '/api/export/project-zip'
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Serve generated assets explicitly so both dev & prod resolve them cleanly
  app.use('/src/assets', express.static(path.resolve(__dirname, 'src/assets')));

  // ============================================
  // Authentication & User Management Routes
  // ============================================
  app.get('/api/auth/status', (req, res) => {
    const users = Array.isArray(db.users) ? db.users : [];
    const needsSetup = users.length === 0;
    const sessionUser = getSessionUser(req);
    res.json({
      needsSetup,
      envPasscodeEnabled: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
      authenticated: Boolean(sessionUser),
      user: sessionUser ? toPublicUser(sessionUser) : null,
      appVersion: APP_VERSION,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    if (db.users.length > 0) {
      res.status(403).json({ error: 'راه‌اندازی اولیه حساب مدیر قبلاً انجام شده است. لطفاً وارد شوید.' });
      return;
    }
    const rawUsername = sanitizeText(req.body?.username, 40).toLowerCase();
    const displayName = sanitizeText(req.body?.display_name, 80) || 'مدیر سیستم';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۳۲ کاراکتر (حروف انگلیسی، عدد یا _ . -) باشد.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
      return;
    }

    const adminUser: StoredUser = {
      id: db.nextUserId || 1,
      username: rawUsername,
      display_name: displayName,
      role: 'admin',
      active: true,
      permissions: { ...ALL_PERMISSIONS },
      password_hash: hashPassword(password),
      created_at: new Date().toISOString(),
    };
    db.users.push(adminUser);
    db.nextUserId = adminUser.id + 1;
    saveDatabase(db);

    const token = createSessionToken(adminUser.id);
    res.json({ ok: true, token, user: toPublicUser(adminUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const rawUsername = sanitizeText(req.body?.username, 40).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!rawUsername || !password) {
      res.status(400).json({ error: 'نام کاربری و رمز عبور را وارد کنید.' });
      return;
    }
    const users = Array.isArray(db.users) ? db.users : [];
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const found = users.find((u) => u.username.toLowerCase() === rawUsername);

    if (!found) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }
    if (!found.active) {
      res.status(403).json({ error: 'این حساب کاربری غیرفعال شده است.' });
      return;
    }

    const hashMatches = verifyPassword(password, found.password_hash);
    const envMatches =
      found.role === 'admin' && envPasscode.length > 0 && timingSafeStringMatch(password, envPasscode);

    if (!hashMatches && !envMatches) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }

    const token = createSessionToken(found.id);
    res.json({ ok: true, token, user: toPublicUser(found) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  // Central Auth & RBAC Middleware for all remaining /api/* endpoints
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/') || isPublicApiPath(req.path)) {
      next();
      return;
    }
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'برای دسترسی به سامانه باید ابتدا وارد حساب کاربری شوید.' });
      return;
    }
    const check = checkRoutePermission(req, user);
    if (!check.allowed) {
      res.status(403).json({ error: check.reason || 'شما اجازه انجام این عملیات را ندارید.' });
      return;
    }
    next();
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/auth/change-password', (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!verifyPassword(currentPassword, user.password_hash)) {
      res.status(400).json({ error: 'رمز عبور فعلی نادرست است.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
      return;
    }
    user.password_hash = hashPassword(newPassword);
    saveDatabase(db);
    res.json({ ok: true, message: 'رمز عبور شما با موفقیت تغییر کرد.' });
  });

  app.get('/api/users', (_req, res) => {
    const users = (Array.isArray(db.users) ? db.users : []).map(toPublicUser);
    res.json({ users });
  });

  app.post('/api/users', (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    const currentUser = getSessionUser(req);
    const body = req.body || {};
    const editId = body.id ? Number(body.id) : 0;
    const rawUsername = sanitizeText(body.username, 40).toLowerCase();
    const displayName = sanitizeText(body.display_name, 80);
    const role: UserRole =
      body.role === 'admin' ? 'admin' : body.role === 'employee' ? 'employee' : 'user';
    const active = typeof body.active === 'boolean' ? body.active : true;
    const password = typeof body.password === 'string' ? body.password : '';
    const permissions = normalizePermissions(body.permissions, role);
    const rawEmpId = sanitizeText(body.emp_id, 32);
    const validGroupIds = new Set(db.groups.map((g) => g.id));
    const approverGroupIds: number[] =
      role === 'user' && Array.isArray(body.approver_group_ids)
        ? Array.from(
            new Set<number>(
              body.approver_group_ids
                .map((x: unknown) => Number(x))
                .filter((id: number) => Number.isFinite(id) && validGroupIds.has(id))
            )
          )
        : [];
    const rawDelegateId = body.delegate_approver_user_id ? Number(body.delegate_approver_user_id) : 0;
    const validDelegateId =
      rawDelegateId > 0 &&
      rawDelegateId !== editId &&
      db.users.some((u) => u.id === rawDelegateId && u.active && u.role !== 'employee')
        ? rawDelegateId
        : null;

    if (role === 'employee' && !rawEmpId) {
      res.status(400).json({ error: 'برای حساب پرسنلی، انتخاب یک پرسنل معتبر الزامی است.' });
      return;
    }
    if (rawEmpId) {
      if (!db.employees.some((e) => e.emp_id === rawEmpId)) {
        res.status(400).json({ error: 'پرسنل انتخاب‌شده در سامانه یافت نشد.' });
        return;
      }
      const duplicateEmpUser = db.users.find((u) => u.emp_id === rawEmpId && u.id !== editId);
      if (duplicateEmpUser) {
        res.status(400).json({
          error: `این پرونده پرسنلی قبلاً به حساب «${duplicateEmpUser.username}» متصل شده است.`,
        });
        return;
      }
    }

    if (!displayName) {
      res.status(400).json({ error: 'نام نمایشی کاربر الزامی است.' });
      return;
    }

    if (editId > 0) {
      const existing = db.users.find((u) => u.id === editId);
      if (!existing) {
        res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
        return;
      }
      if (rawUsername && rawUsername !== existing.username) {
        if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
          res.status(400).json({ error: 'نام کاربری نامعتبر است.' });
          return;
        }
        if (db.users.some((u) => u.id !== editId && u.username.toLowerCase() === rawUsername)) {
          res.status(400).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
          return;
        }
        existing.username = rawUsername;
      }
      // Prevent demoting or deactivating the last active admin
      if (existing.role === 'admin' && existing.active && (role !== 'admin' || !active)) {
        const otherActiveAdmins = db.users.filter((u) => u.id !== editId && u.role === 'admin' && u.active);
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: 'حداقل یک مدیر سیستم (ادمین) فعال باید باقی بماند.' });
          return;
        }
      }
      if (currentUser && existing.id === currentUser.id && !active) {
        res.status(400).json({ error: 'نمی‌توانید حساب کاربری فعلی خودتان را غیرفعال کنید.' });
        return;
      }

      existing.display_name = displayName;
      existing.role = role;
      existing.active = active;
      existing.permissions = permissions;
      if (rawEmpId) {
        existing.emp_id = rawEmpId;
      } else {
        delete existing.emp_id;
      }
      if (role === 'user') {
        existing.approver_group_ids = approverGroupIds;
      } else {
        delete existing.approver_group_ids;
      }
      if (role !== 'employee' && validDelegateId) {
        existing.delegate_approver_user_id = validDelegateId;
      } else {
        delete existing.delegate_approver_user_id;
      }
      if (password) {
        if (password.length < 6) {
          res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
          return;
        }
        existing.password_hash = hashPassword(password);
      }
      if (!active) revokeUserSessions(existing.id);
      saveDatabase(db);
      res.json({ ok: true, user: toPublicUser(existing) });
      return;
    }

    // Create new user
    if (!/^[a-z0-9_.-]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۳۲ کاراکتر (حروف انگلیسی، عدد یا _ . -) باشد.' });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === rawUsername)) {
      res.status(400).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
      return;
    }

    const created: StoredUser = {
      id: db.nextUserId || 1,
      username: rawUsername,
      display_name: displayName,
      role,
      active,
      permissions,
      ...(rawEmpId ? { emp_id: rawEmpId } : {}),
      ...(role === 'user' && approverGroupIds.length > 0 ? { approver_group_ids: approverGroupIds } : {}),
      ...(role !== 'employee' && validDelegateId ? { delegate_approver_user_id: validDelegateId } : {}),
      password_hash: hashPassword(password),
      created_at: new Date().toISOString(),
    };
    db.users.push(created);
    db.nextUserId = created.id + 1;
    saveDatabase(db);
    res.json({ ok: true, user: toPublicUser(created) });
  });

  app.delete('/api/users/:id', (req, res) => {
    if (!Array.isArray(db.users)) db.users = [];
    const targetId = Number(req.params.id);
    const currentUser = getSessionUser(req);
    if (currentUser && currentUser.id === targetId) {
      res.status(400).json({ error: 'نمی‌توانید حساب کاربری فعلی خودتان را حذف کنید.' });
      return;
    }
    const target = db.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    if (target.role === 'admin' && target.active) {
      const otherActiveAdmins = db.users.filter((u) => u.id !== targetId && u.role === 'admin' && u.active);
      if (otherActiveAdmins.length === 0) {
        res.status(400).json({ error: 'نمی‌توانید آخرین مدیر سیستم فعال را حذف کنید.' });
        return;
      }
    }
    db.users = db.users.filter((u) => u.id !== targetId);
    revokeUserSessions(targetId);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Bootstrap endpoint (never returns user password hashes)
  app.get('/api/version', (_req, res) => {
    res.json({ version: dbVersion, updatedAt: dbUpdatedAt, appVersion: APP_VERSION });
  });

  app.get('/api/network-info', (_req, res) => {
    const port = Number(process.env.PORT) || 3000;
    const urls = extractLanUrls(os.networkInterfaces(), port);
    res.json({
      port,
      hostname: os.hostname(),
      urls,
      deviceSyncInProgress,
      dbVersion,
      dbUpdatedAt,
      appVersion: APP_VERSION,
    });
  });

  app.get('/api/bootstrap', (req, res) => {
    const sessionUser = getSessionUser(req);
    const canManageDevice = Boolean(sessionUser && userHasPerm(sessionUser, 'manage_device'));
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const pendingRequestsCount = sessionUser
      ? filterRequestsForUser(toPublicUser(sessionUser), allReqs).filter((r) => r.status === 'pending').length
      : 0;
    res.json({
      settings: sanitizeSettingsForUser(db.settings, canManageDevice),
      shifts: db.shifts,
      groups: db.groups,
      employees: db.employees,
      logs: db.logs,
      leaves: db.leaves,
      holidays: db.holidays,
      schedule_overrides: db.schedule_overrides || [],
      messenger: db.messenger
        ? { ...db.messenger, provider: 'shad' as MessengerProvider }
        : {
            provider: 'shad' as MessengerProvider,
            default_chat_id: '',
            notify_incomplete: true,
            notify_absent: true,
            notify_delay: false,
            message_template: DEFAULT_MESSENGER_TEMPLATE,
          },
      messenger_logs: (db.messenger_logs || []).slice(-100).reverse(),
      messenger_status: getMessengerProviderStatus(),
      todayIso: getLocalTodayIso(),
      pending_requests_count: pendingRequestsCount,
      pending_minutes_count: (Array.isArray(db.minutes) ? db.minutes : []).filter(
        (m) =>
          m.status === 'pending_signatures' &&
          sessionUser &&
          m.members.some(
            (mb) =>
              mb.status === 'pending' &&
              ((sessionUser.emp_id && mb.emp_id === sessionUser.emp_id) ||
                (mb.name && mb.name === sessionUser.display_name))
          )
      ).length,
      db_version: dbVersion,
      app_version: APP_VERSION,
    });
  });

  const getQuotaOptionsForEmployee = (emp: Employee | undefined, todayIso: string) => {
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const jy = gregorianToJalaliParts(ty, tm, td).jy;
    const baseEarnedDays =
      Number(db.settings.annual_earned_leave_days) > 0
        ? Number(db.settings.annual_earned_leave_days)
        : DEFAULT_ANNUAL_EARNED_LEAVE_DAYS;
    const hoursPerDay =
      Number(db.settings.leave_hours_per_day) > 0
        ? Number(db.settings.leave_hours_per_day)
        : DEFAULT_LEAVE_HOURS_PER_DAY;
    const bonusEarnedDays = getEmployeeBonusLeaveForYear(emp?.bonus_leave_by_year, jy);
    return { baseEarnedDays, bonusEarnedDays, hoursPerDay };
  };

  // ============================================
  // Employee Self-Service Portal & Online Leave/Mission Requests
  // ============================================
  app.get('/api/approvers', (_req, res) => {
    res.json({
      approvers: buildApproverDirectory(db),
      routing: db.settings.request_routing || {
        default_approver_user_id: null,
        supply_handler_user_ids: [],
        meal_handler_user_ids: [],
        meeting_handler_user_ids: [],
      },
    });
  });

  app.get('/api/portal/me', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser || !sessionUser.emp_id) {
      res.status(403).json({ error: 'حساب کاربری به پرسنلی متصل نیست.' });
      return;
    }
    const emp = db.employees.find((e) => e.emp_id === sessionUser.emp_id);
    if (!emp) {
      res.status(404).json({ error: 'پرونده پرسنلی متصل به این حساب پیدا نشد.' });
      return;
    }
    const todayIso = getLocalTodayIso();
    const group = db.groups.find((g) => g.id === emp.group_id) || null;
    const shift = db.shifts.find((s) => s.id === (emp.shift_id || group?.default_shift_id)) || null;
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const myRequests = allReqs
      .filter((r) => r.emp_id === emp.emp_id)
      .slice()
      .sort((a, b) => b.id - a.id);
    const myLeaves = db.leaves
      .filter((lv) => lv.emp_id === emp.emp_id)
      .slice()
      .sort((a, b) => b.date_from.localeCompare(a.date_from));
    const quota = summarizeEmployeeQuota(
      emp.emp_id,
      db.leaves,
      allReqs,
      todayIso,
      getQuotaOptionsForEmployee(emp, todayIso)
    );
    const yearAnalytics = buildEmployeeYearlyAnalytics(db, emp, todayIso, quota);

    const [ty, tm, td] = todayIso.split('-').map(Number);
    const todayJalali = gregorianToJalaliParts(ty, tm, td);
    const monthRange = getJalaliMonthRangeIso(todayJalali.jy, todayJalali.jm);
    const calc = calculateReport(
      {
        ...db,
        employees: [emp],
        logs: db.logs.filter((l) => l.emp_id === emp.emp_id),
        leaves: myLeaves,
      },
      {
        dateFrom: monthRange.from,
        dateTo: todayIso < monthRange.to ? todayIso : monthRange.to,
        empId: emp.emp_id,
        includeInactive: true,
        todayIso,
      }
    );
    const summary = calc.monthly[0];
    const payload: EmployeePortalPayload = {
      company_name: db.settings.company_name || 'سامانه حضور و غیاب',
      app_version: APP_VERSION,
      todayIso,
      employee: emp,
      group,
      shift,
      requests: myRequests.map((r) => {
        const veh = r.vehicle_request_id || r.leave_type === 'مأموریت' ? findLinkedVehicleForLeave(r) : undefined;
        return veh ? { ...r, vehicle_request_summary: summarizeVehicleForLeave(veh) } : r;
      }),
      leaves: myLeaves.slice(0, 60),
      holidays: db.holidays,
      quota,
      yearAnalytics,
      portal_links: resolvePortalLinks(db.settings),
      shared_app_files: listSharedAppFiles(db).files,
      available_approvers: buildApproverDirectory(db).filter((a) => a.can_approve_leaves),
      default_approver_user_id: db.settings.request_routing?.default_approver_user_id || null,
      recentRows: calc.daily.slice().reverse(),
      monthStats: {
        present_days: summary?.present_days || 0,
        absent_days: summary?.absent_days || 0,
        late_mins: summary?.late_mins || 0,
        early_mins: summary?.early_mins || 0,
        overtime_mins: summary?.overtime_mins || 0,
        worked_mins: summary?.worked_mins || 0,
        leave_days: summary?.leave_days || 0,
        mission_days: summary?.mission_days || 0,
        incomplete_days: summary?.incomplete_days || 0,
      },
    };
    res.json(payload);
  });

  app.get('/api/leave-requests', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    const pubUser = toPublicUser(sessionUser);
    const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
    const scoped = filterRequestsForUser(pubUser, allReqs)
      .slice()
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return b.id - a.id;
      });
    const todayIso = getLocalTodayIso();

    const enriched = scoped.map((r) => {
      const conflictCheck =
        r.status === 'pending'
          ? detectLeaveConflicts(db, {
              emp_id: r.emp_id,
              date_from: r.date_from,
              date_to: r.date_to,
              leave_type: r.leave_type,
            })
          : { hasBlockingConflict: false, hasWarning: false, conflicts: [] };
      const emp = db.employees.find((e) => e.emp_id === r.emp_id);
      const quota = summarizeEmployeeQuota(
        r.emp_id,
        db.leaves,
        allReqs,
        todayIso,
        getQuotaOptionsForEmployee(emp, todayIso)
      );
      const linkedVeh = r.vehicle_request_id || r.leave_type === 'مأموریت' ? findLinkedVehicleForLeave(r) : undefined;
      return {
        ...r,
        ...(linkedVeh ? { vehicle_request_summary: summarizeVehicleForLeave(linkedVeh) } : {}),
        quota,
        conflicts: conflictCheck.conflicts,
        hasBlockingConflict: conflictCheck.hasBlockingConflict,
      };
    });

    res.json({
      requests: enriched,
      stats: computeRequestStats(scoped),
      groups: db.groups,
    });
  });

  app.post('/api/leave-requests', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];

    // Security: non-admin users submit strictly for their own linked emp_id
    const targetEmpId =
      sessionUser.role === 'admin' && req.body?.emp_id
        ? sanitizeText(req.body?.emp_id, 32)
        : sessionUser.emp_id || '';

    const emp = db.employees.find((e) => e.emp_id === targetEmpId);
    if (!emp) {
      res.status(400).json({ error: 'پرسنل مورد نظر یافت نشد.' });
      return;
    }
    if (!emp.active && sessionUser.role === 'employee') {
      res.status(403).json({ error: 'پرونده پرسنلی شما غیرفعال است.' });
      return;
    }

    const validated = validateLeaveRequestInput(req.body || {});
    if (!validated.ok || !validated.data) {
      res.status(400).json({ error: validated.error || 'اطلاعات درخواست معتبر نیست.' });
      return;
    }

    const overlap = hasOverlappingActiveRequest(db.leave_requests, {
      emp_id: emp.emp_id,
      date_from: validated.data.date_from,
      date_to: validated.data.date_to,
      leave_type: validated.data.leave_type,
      time_from: validated.data.time_from,
      time_to: validated.data.time_to,
    });
    if (overlap) {
      res.status(409).json({
        error: `شما قبلاً درخواست هم‌پوشان (${overlap.leave_type} — ${overlap.status === 'pending' ? 'در انتظار تأیید' : 'تأیید شده'}) در این بازه ثبت کرده‌اید.`,
      });
      return;
    }

    const group = db.groups.find((g) => g.id === emp.group_id);
    const nowIso = new Date().toISOString();

    // Resolve target deputy / approver (explicit selection > group deputy > default routing)
    const dirApprovers = buildApproverDirectory(db).filter((a) => a.can_approve_leaves);
    const requestedApproverId = req.body?.assigned_approver_user_id
      ? Number(req.body.assigned_approver_user_id)
      : 0;
    let chosenApprover =
      requestedApproverId > 0
        ? dirApprovers.find((a) => a.id === requestedApproverId && a.id !== sessionUser.id)
        : undefined;
    if (!chosenApprover && !requestedApproverId) {
      const groupDeputy = dirApprovers.find(
        (a) =>
          a.id !== sessionUser.id &&
          a.approver_group_ids.length > 0 &&
          a.approver_group_ids.includes(emp.group_id)
      );
      const defaultId = db.settings.request_routing?.default_approver_user_id;
      const defaultApprover = defaultId
        ? dirApprovers.find((a) => a.id === defaultId && a.id !== sessionUser.id)
        : undefined;
      chosenApprover = groupDeputy || defaultApprover;
    }

    const newReq: LeaveRequest = {
      id: db.nextLeaveRequestId || 1,
      emp_id: emp.emp_id,
      emp_name: emp.name,
      group_id: emp.group_id,
      group_name: group?.name || 'بدون گروه',
      leave_type: validated.data.leave_type,
      ...(validated.data.leave_subtype ? { leave_subtype: validated.data.leave_subtype } : {}),
      date_from: validated.data.date_from,
      date_to: validated.data.date_to,
      hours: validated.data.hours,
      ...(validated.data.time_from ? { time_from: validated.data.time_from } : {}),
      ...(validated.data.time_to ? { time_to: validated.data.time_to } : {}),
      ...(validated.data.province ? { province: validated.data.province } : {}),
      ...(validated.data.city ? { city: validated.data.city } : {}),
      ...(validated.data.letter_number ? { letter_number: validated.data.letter_number } : {}),
      ...(validated.data.destination ? { destination: validated.data.destination } : {}),
      ...(validated.data.leave_type === 'مأموریت' && parseMissionTransportMode(req.body?.transport_mode) !== 'none'
        ? { transport_mode: parseMissionTransportMode(req.body?.transport_mode) }
        : {}),
      reason: sanitizeText(validated.data.reason, 300),
      status: 'pending',
      submitted_by_user_id: sessionUser.id,
      ...(chosenApprover
        ? {
            assigned_approver_user_id: chosenApprover.id,
            assigned_approver_name: chosenApprover.display_name,
          }
        : {}),
      created_at: nowIso,
      timeline: [
        {
          action: 'created',
          by_name: sessionUser.display_name,
          at: nowIso,
          note: [
            chosenApprover ? `ارسال به ${chosenApprover.display_name}` : '',
            validated.data.reason || '',
          ]
            .filter(Boolean)
            .join(' — ') || undefined,
        },
      ],
    };

    db.leave_requests.push(newReq);
    db.nextLeaveRequestId = newReq.id + 1;

    let linkedVehicleReq: OfficeRequest | undefined;
    if (newReq.leave_type === 'مأموریت' && newReq.transport_mode && newReq.transport_mode !== 'none') {
      if (!Array.isArray(db.office_requests)) db.office_requests = [];
      const pref = (req.body?.vehicle_preferences && typeof req.body.vehicle_preferences === 'object')
        ? (req.body.vehicle_preferences as Record<string, unknown>)
        : {};
      const clockOk = (v: unknown): string | undefined =>
        typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : undefined;
      const rawPax = Number(pref.passenger_count ?? 1);
      const passengerCount = Number.isInteger(rawPax) && rawPax >= 1 && rawPax <= 60 ? rawPax : 1;
      const routingVeh = db.settings.request_routing;
      const vehRouted = getRoutingListForCategory(routingVeh, 'vehicle');
      const vehicleKindPref = sanitizeText(pref.vehicle_kind, 60);
      const destinationLabel =
        newReq.destination ||
        sanitizeText(pref.vehicle_destination, 150) ||
        `${newReq.province || ''} ${newReq.city || ''}`.trim() ||
        'مقصد مأموریت (به شرح مأموریت)';
      const departTime = clockOk(pref.vehicle_depart_time) || clockOk(newReq.time_from);
      const returnTime = clockOk(pref.vehicle_return_time) || clockOk(newReq.time_to);
      const prefNote = sanitizeText(pref.note, 200);

      linkedVehicleReq = {
        id: db.nextOfficeRequestId || 1,
        category: 'vehicle',
        emp_id: emp.emp_id,
        emp_name: emp.name,
        group_id: emp.group_id,
        group_name: group?.name || 'بدون گروه',
        target_date: newReq.date_from,
        items: [],
        vehicle_kind:
          vehicleKindPref || (newReq.transport_mode === 'personal' ? 'خودروی شخصی' : 'خودروی اداری'),
        vehicle_origin: sanitizeText(pref.vehicle_origin, 120) || 'محل اداره',
        vehicle_destination: destinationLabel,
        ...(departTime ? { vehicle_depart_time: departTime } : {}),
        ...(returnTime && (!departTime || returnTime > departTime) ? { vehicle_return_time: returnTime } : {}),
        passenger_count: passengerCount,
        transport_mode: newReq.transport_mode,
        mission_request_id: newReq.id,
        note: sanitizeText(
          `درخواست خودرو برای مأموریت #${newReq.id} به مقصد ${destinationLabel}${prefNote ? ` — ${prefNote}` : ''}`,
          400
        ),
        status: 'pending',
        submitted_by_user_id: sessionUser.id,
        approval_stage: 'deputy',
        ...(vehRouted.length > 0 ? { assigned_handler_user_id: vehRouted[0] } : {}),
        created_at: nowIso,
      };
      db.office_requests.push(linkedVehicleReq);
      db.nextOfficeRequestId = linkedVehicleReq.id + 1;
      newReq.vehicle_request_id = linkedVehicleReq.id;
      newReq.timeline.push({
        action: 'referred',
        by_name: sessionUser.display_name,
        at: nowIso,
        note:
          newReq.transport_mode === 'government'
            ? `درخواست خودروی دولتی (#${linkedVehicleReq.id}) به معاون و کارشناس خدمات و کارپردازی ارجاع شد؛ مأموریت پس از تأیید معاون و تعیین مشخصات وسیله توسط کارشناس قطعی می‌شود.`
            : `درخواست مجوز خودروی شخصی (#${linkedVehicleReq.id}) به معاون (اخذ مجوز) و کارشناس خدمات و کارپردازی ارجاع شد؛ مأموریت پس از تأیید معاون و کارشناس قطعی می‌شود.`,
      });
    }

    saveDatabase(db);

    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: emp.emp_id,
      date_from: newReq.date_from,
      date_to: newReq.date_to,
      leave_type: newReq.leave_type,
    });
    res.json({
      ok: true,
      request: newReq,
      ...(linkedVehicleReq ? { vehicle_request: enrichOfficeWithMission(linkedVehicleReq) } : {}),
      warnings: conflictCheck.conflicts,
    });
  });

  app.post('/api/leave-requests/:id/cancel', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const id = Number(req.params.id);
    const target = db.leave_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'درخواست مورد نظر یافت نشد.' });
      return;
    }
    if (sessionUser.role !== 'admin' && target.emp_id !== sessionUser.emp_id) {
      res.status(403).json({ error: 'فقط می‌توانید درخواست‌های خودتان را لغو کنید.' });
      return;
    }
    if (target.status !== 'pending') {
      res.status(409).json({ error: 'فقط درخواست‌های «در انتظار تأیید» قابل لغو هستند.' });
      return;
    }
    const nowIso = new Date().toISOString();
    target.status = 'cancelled';
    target.timeline.push({
      action: 'cancelled',
      by_name: sessionUser.display_name,
      at: nowIso,
    });
    const linkedVehCancel = findLinkedVehicleForLeave(target);
    if (linkedVehCancel && linkedVehCancel.status === 'pending') {
      linkedVehCancel.status = 'cancelled';
      linkedVehCancel.handled_by_user_id = sessionUser.id;
      linkedVehCancel.handled_by_name = sessionUser.display_name;
      linkedVehCancel.handled_at = nowIso;
      linkedVehCancel.handler_note = `لغو خودکار به دلیل لغو مأموریت #${target.id} توسط متقاضی`;
    }
    saveDatabase(db);
    res.json({ ok: true, request: target });
  });

  app.post('/api/leave-requests/:id/review', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const id = Number(req.params.id);
    const target = db.leave_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'درخواست مورد نظر یافت نشد.' });
      return;
    }
    if (!canUserReviewRequest(toPublicUser(sessionUser), target)) {
      res.status(403).json({ error: 'شما اجازه بررسی این درخواست را ندارید.' });
      return;
    }
    if (sessionUser.role !== 'admin' && sessionUser.emp_id && target.emp_id === sessionUser.emp_id) {
      res.status(403).json({
        error: 'نمی‌توانید درخواست مرخصی یا مأموریت خودتان را تأیید کنید؛ آن را به معاون دیگر یا مدیر سیستم ارجاع دهید.',
      });
      return;
    }
    if (target.status !== 'pending') {
      res.status(409).json({ error: 'این درخواست قبلاً بررسی شده است.' });
      return;
    }
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'تصمیم بررسی باید approve یا reject باشد.' });
      return;
    }
    const reviewNote = sanitizeText(req.body?.review_note, 250);
    const nowIso = new Date().toISOString();

    if (decision === 'reject') {
      target.status = 'rejected';
      target.reviewed_by_user_id = sessionUser.id;
      target.reviewed_by_name = sessionUser.display_name;
      target.reviewed_at = nowIso;
      target.review_note = reviewNote;
      target.timeline.push({
        action: 'rejected',
        by_name: sessionUser.display_name,
        at: nowIso,
        note: reviewNote || undefined,
      });
      const linkedVehReject = findLinkedVehicleForLeave(target);
      if (linkedVehReject && linkedVehReject.status === 'pending') {
        linkedVehReject.status = 'cancelled';
        linkedVehReject.handled_by_user_id = sessionUser.id;
        linkedVehReject.handled_by_name = sessionUser.display_name;
        linkedVehReject.handled_at = nowIso;
        linkedVehReject.handler_note = `لغو خودکار به دلیل رد مأموریت #${target.id} توسط ${sessionUser.display_name}`;
      }
      saveDatabase(db);
      res.json({ ok: true, request: target });
      return;
    }

    // Approve -> check vehicle gate for missions requiring a vehicle, then conflicts, then db.leaves
    const vehicleGate = evaluateMissionVehicleGate(target, findLinkedVehicleForLeave(target));
    if (!vehicleGate.ready) {
      res.status(409).json({
        error:
          vehicleGate.reason ||
          'فرآیند وسیله نقلیه این مأموریت هنوز تکمیل نشده است؛ مأموریت فقط پس از تأیید معاون و تعیین/تأیید کارشناس قطعی می‌شود.',
        vehicleGateBlocked: true,
        vehicleStage: vehicleGate.stageLabel,
      });
      return;
    }
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id: target.emp_id,
      date_from: target.date_from,
      date_to: target.date_to,
      leave_type: target.leave_type,
    });
    if (conflictCheck.hasBlockingConflict && !req.body?.confirm_override) {
      const firstBlocking = conflictCheck.conflicts.find((c) => c.severity === 'blocking');
      res.status(409).json({
        error: firstBlocking?.message || 'تداخل با وضعیت حضور یا مرخصی ثبت‌شده وجود دارد.',
        conflicts: conflictCheck.conflicts,
        requiresOverride: true,
      });
      return;
    }

    const resolvedSubtype: LeaveSubtype | undefined =
      target.leave_type === 'مأموریت'
        ? undefined
        : target.leave_subtype || inferLeaveSubtype({ leave_type: target.leave_type, note: target.reason });
    const noteParts = [
      `درخواست آنلاین #${target.id}`,
      resolvedSubtype ? resolvedSubtype : '',
      target.destination ? `مقصد: ${target.destination}` : '',
      target.letter_number ? `شماره نامه: ${target.letter_number}` : '',
      target.time_from && target.time_to ? `ساعت ${target.time_from} تا ${target.time_to}` : '',
      target.reason ? target.reason : '',
      `تأیید: ${sessionUser.display_name}`,
      reviewNote ? `یادداشت: ${reviewNote}` : '',
    ].filter(Boolean);

    const lv = {
      id: db.nextLeaveId++,
      emp_id: target.emp_id,
      date_from: target.date_from,
      date_to: target.date_to,
      leave_type: target.leave_type,
      ...(resolvedSubtype ? { leave_subtype: resolvedSubtype } : {}),
      hours:
        target.leave_type === 'مرخصی ساعتی'
          ? Math.max(0.5, Number(target.hours) || 1)
          : target.leave_type === 'مأموریت' && Number(target.hours) > 0
          ? Number(target.hours)
          : 0,
      note: noteParts.join(' | ').slice(0, 200),
    };
    db.leaves.push(lv);

    target.status = 'approved';
    target.reviewed_by_user_id = sessionUser.id;
    target.reviewed_by_name = sessionUser.display_name;
    target.reviewed_at = nowIso;
    target.review_note = reviewNote;
    target.approved_leave_id = lv.id;
    target.timeline.push({
      action: 'approved',
      by_name: sessionUser.display_name,
      at: nowIso,
      note: reviewNote || undefined,
    });
    saveDatabase(db);
    res.json({ ok: true, request: target, leave: lv, warnings: conflictCheck.conflicts });
  });

  // Refer / forward a pending leave request to another deputy or admin
  app.post('/api/leave-requests/:id/refer', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.leave_requests)) db.leave_requests = [];
    const rid = Number(req.params.id);
    const tReq = db.leave_requests.find((r) => r.id === rid);
    if (!tReq) {
      res.status(404).json({ error: 'درخواست مورد نظر یافت نشد.' });
      return;
    }
    if (!canUserReviewRequest(toPublicUser(sessionUser), tReq)) {
      res.status(403).json({ error: 'شما اجازه ارجاع این درخواست را ندارید.' });
      return;
    }
    if (tReq.status !== 'pending') {
      res.status(409).json({ error: 'فقط درخواست‌های «در انتظار تأیید» قابل ارجاع هستند.' });
      return;
    }
    const toUserId = Number(req.body?.to_user_id);
    const targetApprover = (db.users || []).find(
      (u) =>
        u.id === toUserId &&
        u.active &&
        u.role !== 'employee' &&
        (u.role === 'admin' || u.permissions?.approve_requests)
    );
    if (!targetApprover) {
      res.status(400).json({ error: 'معاون یا تأییدکننده مقصد معتبر نیست.' });
      return;
    }
    const note = sanitizeText(req.body?.note, 250);
    const ts = new Date().toISOString();
    tReq.referred_from_user_id = sessionUser.id;
    tReq.referred_from_name = sessionUser.display_name;
    tReq.assigned_approver_user_id = targetApprover.id;
    tReq.assigned_approver_name = targetApprover.display_name;
    tReq.timeline.push({
      action: 'referred',
      by_name: sessionUser.display_name,
      at: ts,
      note: `ارجاع به ${targetApprover.display_name}${note ? ` — ${note}` : ''}`,
    });
    saveDatabase(db);
    res.json({ ok: true, request: tReq });
  });

  // Settings
  app.post('/api/settings', (req, res) => {
    const {
      device_ip,
      device_port,
      comm_key,
      auto_sync_minutes,
      company_name,
      device_punch_map,
    } = req.body || {};
    const parseCodes = (arr: unknown, fallback: number[]): number[] => {
      if (!Array.isArray(arr)) return fallback;
      return Array.from(
        new Set(arr.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 255))
      );
    };
    const nextPunchMap =
      device_punch_map && typeof device_punch_map === 'object'
        ? {
            leave_out_codes: parseCodes(device_punch_map.leave_out_codes, [2]),
            leave_in_codes: parseCodes(device_punch_map.leave_in_codes, [3]),
            mission_out_codes: parseCodes(device_punch_map.mission_out_codes, [4]),
            mission_in_codes: parseCodes(device_punch_map.mission_in_codes, [5]),
          }
        : db.settings.device_punch_map;
    db.settings = {
      ...db.settings,
      device_ip: typeof device_ip === 'string' ? sanitizeText(device_ip, 64) : db.settings.device_ip,
      device_port: Math.max(1, Math.min(65535, Number(device_port) || 4370)),
      comm_key: Math.max(0, Number(comm_key) || 0),
      auto_sync_minutes: Math.max(0.5, Math.min(120, Number(auto_sync_minutes) || 5)),
      company_name: typeof company_name === 'string' ? sanitizeText(company_name, 120) : db.settings.company_name,
      ...(nextPunchMap ? { device_punch_map: nextPunchMap } : {}),
    };
    saveDatabase(db);
    res.json({ ok: true, settings: db.settings });
  });

  const isPlaceholderEmpName = (name: string | undefined, empId: string): boolean => {
    const clean = (name || '').trim();
    return !clean || clean === `پرسنل ${empId}` || clean.startsWith('پرسنل ');
  };

  const formatLocalDateTimeNow = (d = new Date()): string => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  async function performDeviceSync(trigger: 'manual' | 'auto'): Promise<{
    ok: boolean;
    busy?: boolean;
    message: string;
    addedLogs?: number;
    addedUsers?: number;
    deviceRecords?: number;
    truncated?: boolean;
    minDate?: string;
    maxDate?: string;
    settings: AppDatabase['settings'];
  }> {
    if (deviceSyncInProgress) {
      return {
        ok: false,
        busy: true,
        message: 'یک عملیات همگام‌سازی با دستگاه ST-Face 130 هم‌اکنون در حال اجرا است. لطفاً تا پایان آن صبر کنید.',
        settings: db.settings,
      };
    }

    const nowStr = formatLocalDateTimeNow();
    const ip = (db.settings.device_ip || '').trim();
    const port = Number(db.settings.device_port) || 4370;
    const commKey = Number(db.settings.comm_key) || 0;

    if (!ip) {
      const msg = 'ابتدا آی‌پی دستگاه ST-Face 130 را در تنظیمات بالا وارد و ذخیره کنید.';
      if (trigger === 'manual') {
        db.settings.last_sync_at = nowStr;
        db.settings.last_sync_status = msg;
        saveDatabase(db);
      }
      return { ok: false, message: msg, settings: db.settings };
    }

    lastDeviceSyncAttemptMs = Date.now();
    deviceSyncInProgress = true;
    try {
      const result = await syncFromZkDevice({ ip, port, commKey, timeoutMs: 20000, totalBudgetMs: 150000 });
      const defaultGroup = db.groups[0];
      const defaultGroupId = defaultGroup?.id || 0;
      const defaultShiftId = defaultGroup?.default_shift_id || db.shifts[0]?.id || 0;
      const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
      let addedUsers = 0;
      let updatedNames = 0;
      let enrichedLogs = 0;
      let addedLogs = 0;

      for (const u of result.users) {
        const existingEmp = db.employees.find((e) => e.emp_id === u.userId);
        if (existingEmp) {
          if (
            u.name &&
            !u.name.startsWith('پرسنل ') &&
            isPlaceholderEmpName(existingEmp.name, existingEmp.emp_id)
          ) {
            existingEmp.name = u.name;
            updatedNames++;
          }
        } else {
          db.employees.push({
            emp_id: u.userId,
            name: u.name,
            role_title: 'پرسنل',
            phone: '',
            department: defaultGroup?.name || 'عمومی',
            group_id: defaultGroupId,
            shift_id: defaultShiftId,
            photo_url: '',
            active: true,
            hire_date: getLocalTodayIso(),
          });
          addedUsers++;
        }
      }

      for (const l of result.logs) {
        if (!db.employees.some((e) => e.emp_id === l.userId)) {
          db.employees.push({
            emp_id: l.userId,
            name: `پرسنل ${l.userId}`,
            role_title: 'پرسنل',
            phone: '',
            department: defaultGroup?.name || 'عمومی',
            group_id: defaultGroupId,
            shift_id: defaultShiftId,
            photo_url: '',
            active: true,
            hire_date: l.punchDate,
          });
          addedUsers++;
        }
        const key = `${l.userId}|${l.punchDatetime}`;
        const existing = existingLogMap.get(key);
        if (!existing) {
          const entry = {
            id: db.nextLogId++,
            emp_id: l.userId,
            punch_date: l.punchDate,
            punch_time: l.punchTime,
            punch_datetime: l.punchDatetime,
            source: 'device' as const,
            verify_type: l.verifyType,
            punch_state: l.punchState,
            work_code: l.workCode,
          };
          existingLogMap.set(key, entry);
          db.logs.push(entry);
          addedLogs++;
        } else {
          const hadCorruptedMeta = existing.punch_state === 255 || existing.punch_state === undefined;
          let touched = false;
          if (l.verifyType !== undefined && (existing.verify_type === undefined || (existing.source === 'device' && hadCorruptedMeta))) {
            existing.verify_type = l.verifyType;
            touched = true;
          }
          if (l.punchState !== undefined && (existing.punch_state === undefined || existing.punch_state === 255)) {
            existing.punch_state = l.punchState;
            touched = true;
          }
          if (existing.work_code === undefined && l.workCode !== undefined) {
            existing.work_code = l.workCode;
            touched = true;
          }
          if (touched) enrichedLogs++;
        }
      }

      // Normalize legacy invalid sentinel 255 (device "no explicit state" marker) out of reports
      let cleanedSentinel = 0;
      for (const log of db.logs) {
        if (log.punch_state !== undefined && (log.punch_state === 255 || log.punch_state < 0 || log.punch_state > 63)) {
          log.punch_state = undefined;
          cleanedSentinel++;
        }
      }

      const allDates = db.logs.map((l) => l.punch_date).sort();
      const dateSpan =
        allDates.length > 0
          ? ` | بازه ترددها: ${gregorianToJalali(allDates[0])} تا ${gregorianToJalali(allDates[allDates.length - 1])}`
          : '';
      const attSizeInfo =
        result.expectedAttBytes > 0
          ? `${result.attBytes} از ${result.expectedAttBytes} بایت`
          : `${result.attBytes} بایت`;
      const methodLabel =
        result.attMethod === 'buffer' ? 'بافر' : result.attMethod === 'rrq' ? 'مستقیم' : 'نامشخص';
      const fmtLabel = result.attRecordSize > 0 ? `، قالب ${result.attRecordSize} بایتی` : '';
      const truncWarn =
        result.attTruncated || result.userTruncated
          ? ` ⚠️ دریافت ناقص انجام شد${
              result.deviceRecords > 0 ? ` (دستگاه ${result.deviceRecords} رکورد دارد اما ${result.logs.length} مورد دریافت شد)` : ''
            }؛ تلاش مجدد خودکار انجام می‌شود یا از فایل فلش (attlog.dat / backupdata.dat) استفاده نمایید.`
          : '';
      const clockWarn =
        result.deviceClockOffsetSec !== undefined && Math.abs(result.deviceClockOffsetSec) > 120
          ? ` ⚠️ اختلاف ساعت دستگاه با سرور حدود ${Math.round(Math.abs(result.deviceClockOffsetSec) / 60)} دقیقه است؛ برای صحت تحلیل ترددها ساعت دستگاه را تنظیم کنید.`
          : '';
      const deviceCountLabel =
        result.deviceRecords > 0 ? ` از ${result.deviceRecords} رکورد ثبت‌شده روی دستگاه` : '';
      const enrichLabel =
        enrichedLogs > 0 || cleanedSentinel > 0
          ? ` | تکمیل/اصلاح متادیتای ${enrichedLogs + cleanedSentinel} رکورد قبلی`
          : '';
      const nameLabel = updatedNames > 0 ? ` و ${updatedNames} نام پرسنلی تکمیل شد` : '';
      const modePrefix = trigger === 'auto' ? '[خودکار] ' : '';
      const hasData = addedLogs > 0 || result.logs.length > 0;
      const msg = hasData
        ? `${modePrefix}اتصال موفق (${result.protocol} / ${methodLabel}${fmtLabel}): ${addedLogs} تردد جدید (دریافتی این همگام‌سازی: ${result.logs.length} رکورد${deviceCountLabel} / ${attSizeInfo}) و ${addedUsers} پرسنل جدید (کل کاربران: ${result.users.length}${result.deviceUsers > 0 ? ` از ${result.deviceUsers}` : ''})${enrichLabel}${nameLabel}${dateSpan}${truncWarn}${clockWarn}`
        : `${modePrefix}اتصال برقرار شد (${result.protocol} / ${methodLabel}) اما دستگاه رکورد ترددی برنگرداند (کاربران: ${result.users.length} نفر${result.deviceUsers > 0 ? ` از ${result.deviceUsers}` : ''}، تردد: ${attSizeInfo}${deviceCountLabel}). لطفاً اتصال شبکه به دستگاه را بررسی یا از فایل خروجی فلش (attlog.dat) استفاده کنید.`;
      db.settings.last_sync_at = formatLocalDateTimeNow();
      db.settings.last_sync_status = msg;
      saveDatabase(db);
      return {
        ok: (hasData || result.users.length > 0) && !result.attTruncated,
        message: msg,
        addedLogs,
        addedUsers,
        deviceRecords: result.deviceRecords,
        truncated: result.attTruncated || result.userTruncated,
        minDate: allDates[0] || '',
        maxDate: allDates[allDates.length - 1] || '',
        settings: db.settings,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const modePrefix = trigger === 'auto' ? '[خودکار] ' : '';
      const msg = `${modePrefix}${detail} — اگر روی همین سیستم محلی هستید، آی‌پی، پورت، فایروال و Comm Key دستگاه را بررسی کنید یا از فایل خروجی فلش (attlog.dat) استفاده نمایید.`;
      db.settings.last_sync_at = nowStr;
      db.settings.last_sync_status = msg;
      saveDatabase(db);
      return { ok: false, message: msg, settings: db.settings };
    } finally {
      deviceSyncInProgress = false;
    }
  }

  app.post('/api/device/sync', async (_req, res) => {
    const out = await performDeviceSync('manual');
    if (out.busy) {
      res.status(409).json({ ok: false, error: out.message, settings: out.settings });
      return;
    }
    res.json(out);
  });

  // Reset entire database to raw empty state
  app.post('/api/reset', (_req, res) => {
    db = createEmptyDatabase();
    saveDatabase(db);
    res.json({ ok: true, message: 'تمام اطلاعات پاک‌سازی شد و سامانه به حالت خام بازگشت.' });
  });

  // Employees CRUD + Activate/Deactivate
  app.post('/api/employees', (req, res) => {
    const body = req.body || {};
    const emp_id = sanitizeText(body.emp_id, 32);
    const name = sanitizeText(body.name, 120);
    if (!emp_id || !name) {
      res.status(400).json({ error: 'کد پرسنلی و نام و نام خانوادگی الزامی هستند.' });
      return;
    }

    const group_id = Number(body.group_id) || 0;
    const grp = db.groups.find((g) => g.id === group_id);
    const shift_id = Number(body.shift_id) || grp?.default_shift_id || 0;
    const photo_url =
      typeof body.photo_url === 'string' && body.photo_url.length < 4_000_000
        ? body.photo_url
        : '';

    const existingIdx = db.employees.findIndex((e) => e.emp_id === emp_id);
    const emp: Employee = {
      emp_id,
      name,
      role_title: sanitizeText(body.role_title, 100) || 'پرسنل',
      phone: sanitizeText(body.phone, 32),
      department: sanitizeText(body.department, 80) || grp?.name || 'عمومی',
      group_id,
      shift_id,
      photo_url,
      active: typeof body.active === 'boolean' ? body.active : true,
      hire_date: isValidIsoDate(body.hire_date) ? body.hire_date : getLocalTodayIso(),
      messenger_chat_id: sanitizeText(body.messenger_chat_id, 64),
      ...(body.bonus_leave_by_year && typeof body.bonus_leave_by_year === 'object'
        ? { bonus_leave_by_year: body.bonus_leave_by_year }
        : {}),
    };

    if (existingIdx >= 0) {
      if (body.photo_url === undefined) {
        emp.photo_url = db.employees[existingIdx].photo_url;
      }
      if (body.messenger_chat_id === undefined) {
        emp.messenger_chat_id = db.employees[existingIdx].messenger_chat_id || '';
      }
      if (body.bonus_leave_by_year === undefined && db.employees[existingIdx].bonus_leave_by_year) {
        emp.bonus_leave_by_year = db.employees[existingIdx].bonus_leave_by_year;
      }
      db.employees[existingIdx] = emp;
    } else {
      db.employees.push(emp);
    }

    saveDatabase(db);
    res.json({ ok: true, employee: emp });
  });

  // Allocate annual gift/bonus earned leave days (1-3 typical, 0-30 allowed) for one or all active employees
  app.post('/api/employees/bonus-leave', (req, res) => {
    const body = req.body || {};
    const jalaliYear = Number(toEnglishDigits(String(body.jalaliYear ?? '')));
    const days = Number(toEnglishDigits(String(body.days ?? '')));
    const mode = body.mode === 'all_active' ? 'all_active' : 'single';
    const empId = sanitizeText(body.emp_id, 32);

    if (!Number.isInteger(jalaliYear) || jalaliYear < 1390 || jalaliYear > 1500) {
      res.status(400).json({ error: 'سال شمسی انتخاب‌شده معتبر نیست.' });
      return;
    }
    if (!Number.isFinite(days) || days < 0 || days > 30) {
      res.status(400).json({ error: 'تعداد روز مرخصی هدیه باید بین ۰ تا ۳۰ روز باشد.' });
      return;
    }
    const cleanDays = Math.round(days * 10) / 10;
    const yearKey = String(jalaliYear);

    let updatedCount = 0;
    if (mode === 'all_active') {
      for (const emp of db.employees) {
        if (!emp.active) continue;
        emp.bonus_leave_by_year = { ...(emp.bonus_leave_by_year || {}), [yearKey]: cleanDays };
        updatedCount += 1;
      }
    } else {
      const emp = db.employees.find((e) => e.emp_id === empId);
      if (!emp) {
        res.status(404).json({ error: 'پرسنل مورد نظر یافت نشد.' });
        return;
      }
      emp.bonus_leave_by_year = { ...(emp.bonus_leave_by_year || {}), [yearKey]: cleanDays };
      updatedCount = 1;
    }

    saveDatabase(db);
    res.json({
      ok: true,
      updatedCount,
      jalaliYear,
      days: cleanDays,
      message:
        mode === 'all_active'
          ? `مرخصی استحقاقی هدیه (${toPersianDigits(cleanDays)} روز) برای ${toPersianDigits(updatedCount)} پرسنل فعال در سال ${toPersianDigits(jalaliYear)} ثبت شد.`
          : `مرخصی استحقاقی هدیه (${toPersianDigits(cleanDays)} روز) برای سال ${toPersianDigits(jalaliYear)} ذخیره شد.`,
    });
  });

  app.post('/api/settings/leave-policy', (req, res) => {
    const annualDays = Number(req.body?.annual_earned_leave_days);
    const hoursPerDay = Number(req.body?.leave_hours_per_day);
    if (!Number.isFinite(annualDays) || annualDays < 1 || annualDays > 60) {
      res.status(400).json({ error: 'سهمیه پایه مرخصی استحقاقی سالانه باید بین ۱ تا ۶۰ روز باشد.' });
      return;
    }
    if (!Number.isFinite(hoursPerDay) || hoursPerDay < 4 || hoursPerDay > 12) {
      res.status(400).json({ error: 'معادل ساعت هر روز مرخصی باید بین ۴ تا ۱۲ ساعت باشد.' });
      return;
    }
    db.settings.annual_earned_leave_days = Math.round(annualDays * 10) / 10;
    db.settings.leave_hours_per_day = Math.round(hoursPerDay * 10) / 10;
    saveDatabase(db);
    res.json({
      ok: true,
      settings: db.settings,
      message: 'سیاست سهمیه مرخصی سالانه ذخیره شد.',
    });
  });

  app.post('/api/settings/portal-links', (req, res) => {
    const rawOffice = req.body?.office_automation_url;
    const rawOfficeLabel = req.body?.office_automation_label;
    const rawMyMedu = req.body?.my_medu_url;
    const rawApps = req.body?.essential_apps;

    const officeUrl = normalizeSafeExternalUrl(rawOffice);
    if (officeUrl === null) {
      res.status(400).json({
        error: 'آدرس اتوماسیون اداری معتبر نیست (مثال: 172.21.15.2 یا dabir.goledu.ir).',
      });
      return;
    }

    const myMeduUrl = normalizeSafeExternalUrl(rawMyMedu);
    if (myMeduUrl === null) {
      res.status(400).json({
        error: 'آدرس سامانه مای مدیو معتبر نیست (مثال: my.medu.ir).',
      });
      return;
    }

    if (Array.isArray(rawApps)) {
      for (const item of rawApps) {
        if (!item || typeof item !== 'object') continue;
        const u = (item as { url?: unknown }).url;
        if (typeof u === 'string' && u.trim() && normalizeSafeExternalUrl(u) === null) {
          res.status(400).json({
            error: `آدرس یکی از نرم‌افزارهای ضروری معتبر نیست: ${u.trim()}`,
          });
          return;
        }
      }
    }

    const label =
      typeof rawOfficeLabel === 'string' && rawOfficeLabel.trim()
        ? rawOfficeLabel.trim().slice(0, 50)
        : DEFAULT_OFFICE_AUTOMATION_LABEL;

    db.settings.office_automation_url = officeUrl;
    db.settings.office_automation_label = label;
    db.settings.my_medu_url = myMeduUrl;
    db.settings.essential_apps = sanitizeEssentialApps(rawApps);
    saveDatabase(db);

    res.json({
      ok: true,
      settings: db.settings,
      portal_links: resolvePortalLinks(db.settings),
      message: 'لینک‌های پنل پرسنل (اتوماسیون اداری، مای مدیو و نرم‌افزارهای ضروری) ذخیره شد.',
    });
  });

  // ============================================
  // Shared Host Software Distribution (LAN Download Center)
  // ============================================
  app.post('/api/settings/shared-apps-config', (req, res) => {
    const rawDir = typeof req.body?.shared_apps_dir === 'string' ? req.body.shared_apps_dir.trim() : '';
    const check = resolveAndValidateSharedAppsDir(rawDir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'مسیر پوشه نرم‌افزارها معتبر نیست.' });
      return;
    }
    db.settings.shared_apps_dir = check.configured;
    saveDatabase(db);
    const scanned = listSharedAppFiles(db);
    res.json({
      ok: true,
      settings: db.settings,
      shared_apps: scanned,
      message: check.configured
        ? scanned.ok
          ? `مسیر پوشه نرم‌افزارها ذخیره شد (${toPersianDigits(scanned.files.length)} فایل شناسایی شد).`
          : `مسیر ذخیره شد اما هنوز در دسترس نیست: ${scanned.error || ''}`
        : 'مسیر پوشه نرم‌افزارهای اشتراکی پاک شد.',
    });
  });

  app.get('/api/shared-apps/files', (_req, res) => {
    res.json(listSharedAppFiles(db));
  });

  app.get('/api/shared-apps/download/:filename', (req, res) => {
    const check = resolveAndValidateSharedAppsDir(db.settings.shared_apps_dir);
    if (!check.ok || !check.configured || !fs.existsSync(check.resolved)) {
      res.status(404).json({ error: 'پوشه نرم‌افزارهای اشتراکی تنظیم نشده یا در دسترس نیست.' });
      return;
    }
    const rawName = decodeURIComponent(String(req.params.filename || ''));
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || safeName.startsWith('.') || safeName.includes('\0')) {
      res.status(400).json({ error: 'نام فایل نامعتبر است.' });
      return;
    }
    const targetPath = path.resolve(check.resolved, safeName);
    const allowedPrefix = check.resolved.endsWith(path.sep) ? check.resolved : `${check.resolved}${path.sep}`;
    if (!targetPath.startsWith(allowedPrefix) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'فایل مورد نظر یافت نشد.' });
      return;
    }
    try {
      const lstat = fs.lstatSync(targetPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        res.status(403).json({ error: 'دانلود این مورد مجاز نیست.' });
        return;
      }
      res.download(targetPath, safeName);
    } catch {
      res.status(500).json({ error: 'خطا در ارسال فایل.' });
    }
  });

  // ============================================
  // Request Routing Config (Admin -> Which Specialist Handles What)
  // ============================================
  app.post('/api/settings/routing', (req, res) => {
    const body = req.body || {};
    const validUserIds = new Set(
      (db.users || []).filter((u) => u.active && u.role !== 'employee').map((u) => u.id)
    );
    const cleanIds = (arr: unknown): number[] =>
      Array.isArray(arr)
        ? Array.from(
            new Set(
              arr
                .map((x) => Number(x))
                .filter((id) => Number.isFinite(id) && validUserIds.has(id))
            )
          )
        : [];
    const defaultId = body.default_approver_user_id ? Number(body.default_approver_user_id) : null;
    const routing: RequestRoutingConfig = {
      default_approver_user_id: defaultId && validUserIds.has(defaultId) ? defaultId : null,
      supply_handler_user_ids: cleanIds(body.supply_handler_user_ids),
      meal_handler_user_ids: cleanIds(body.meal_handler_user_ids),
      meeting_handler_user_ids: cleanIds(body.meeting_handler_user_ids),
      vehicle_handler_user_ids: cleanIds(body.vehicle_handler_user_ids),
      deputy_approver_user_ids: cleanIds(body.deputy_approver_user_ids),
    };
    db.settings.request_routing = routing;
    saveDatabase(db);
    res.json({
      ok: true,
      routing,
      message: 'مسیریابی درخواست‌ها به معاونان و کارشناسان ذخیره شد.',
    });
  });

  // ============================================
  // Internal Office Requests (Supplies, Lunch/Meals & Assembly Hall Meetings)
  // ============================================
  app.get('/api/office-requests', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    const allReqs = Array.isArray(db.office_requests) ? db.office_requests : [];
    const personalOnly = req.query.scope === 'mine';
    const visible = filterOfficeRequestsForUser(
      toPublicUser(sessionUser),
      allReqs,
      db.settings.request_routing,
      { personalOnly }
    )
      .slice()
      .sort((a, b) => b.id - a.id);
    const todayIso = getLocalTodayIso();
    res.json({
      todayIso,
      requests: visible.map(enrichOfficeWithMission),
      stats: computeOfficeRequestStats(visible, todayIso),
    });
  });

  app.post('/api/office-requests', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];

    const targetEmpId =
      sessionUser.role === 'admin' && req.body?.emp_id
        ? sanitizeText(req.body?.emp_id, 32)
        : sessionUser.emp_id || '';

    const emp = db.employees.find((e) => e.emp_id === targetEmpId);
    if (!emp) {
      res.status(400).json({ error: 'پرسنل مورد نظر یافت نشد.' });
      return;
    }
    const validated = validateOfficeRequestInput(req.body || {});
    if (!validated.ok || !validated.data) {
      res.status(400).json({ error: validated.error || 'اطلاعات درخواست نامعتبر است.' });
      return;
    }

    let hallWarning = '';
    if (
      validated.data.category === 'meeting' &&
      validated.data.meeting_hall &&
      validated.data.meeting_time_from &&
      validated.data.meeting_time_to
    ) {
      const conflict = hasMeetingHallConflict(db.office_requests, {
        target_date: validated.data.target_date,
        meeting_hall: validated.data.meeting_hall,
        meeting_time_from: validated.data.meeting_time_from,
        meeting_time_to: validated.data.meeting_time_to,
      });
      if (conflict) {
        hallWarning = `هشدار تداخل زمانی: سالن «${validated.data.meeting_hall}» در تاریخ انتخاب‌شده از ساعت ${toPersianDigits(conflict.meeting_time_from || '')} تا ${toPersianDigits(conflict.meeting_time_to || '')} برای «${conflict.meeting_title || 'جلسه دیگر'}» رزرو است.`;
      }
    }

    // Optional explicit handler assignment if single routed handler or requested
    const routing = db.settings.request_routing;
    const routedList = getRoutingListForCategory(routing, validated.data.category);
    const activeDeputyIds = Array.isArray(routing?.deputy_approver_user_ids)
      ? routing.deputy_approver_user_ids.filter((id) => (db.users || []).some((u) => u.id === id && u.active && u.role !== 'employee'))
      : [];
    const needsDeputyStage = activeDeputyIds.length > 0;
    const reqHandlerId = req.body?.assigned_handler_user_id
      ? Number(req.body.assigned_handler_user_id)
      : routedList.length === 1
      ? routedList[0]
      : 0;
    const handlerUser =
      reqHandlerId > 0
        ? (db.users || []).find((u) => u.id === reqHandlerId && u.active && u.role !== 'employee')
        : undefined;

    const group = db.groups.find((g) => g.id === emp.group_id);
    const nowIso = new Date().toISOString();
    const newReq: OfficeRequest = {
      id: db.nextOfficeRequestId || 1,
      category: validated.data.category,
      emp_id: emp.emp_id,
      emp_name: emp.name,
      group_id: emp.group_id,
      group_name: group?.name || 'بدون گروه',
      target_date: validated.data.target_date,
      items: validated.data.items,
      ...(validated.data.meal_type ? { meal_type: validated.data.meal_type } : {}),
      ...(validated.data.meal_count ? { meal_count: validated.data.meal_count } : {}),
      ...(validated.data.meeting_title ? { meeting_title: validated.data.meeting_title } : {}),
      ...(validated.data.meeting_hall ? { meeting_hall: validated.data.meeting_hall } : {}),
      ...(validated.data.meeting_time_from ? { meeting_time_from: validated.data.meeting_time_from } : {}),
      ...(validated.data.meeting_time_to ? { meeting_time_to: validated.data.meeting_time_to } : {}),
      ...(validated.data.attendee_count ? { attendee_count: validated.data.attendee_count } : {}),
      ...(validated.data.meeting_services && validated.data.meeting_services.length > 0
        ? { meeting_services: validated.data.meeting_services }
        : {}),
      note: sanitizeText(validated.data.note, 400),
      status: 'pending',
      submitted_by_user_id: sessionUser.id,
      ...(validated.data.category === 'vehicle'
        ? {
            vehicle_kind: validated.data.vehicle_kind,
            vehicle_origin: validated.data.vehicle_origin,
            vehicle_destination: validated.data.vehicle_destination,
            vehicle_depart_time: validated.data.vehicle_depart_time,
            vehicle_return_time: validated.data.vehicle_return_time,
            passenger_count: validated.data.passenger_count,
          }
        : {}),
      ...(handlerUser && !needsDeputyStage
        ? { assigned_handler_user_id: handlerUser.id, assigned_handler_name: handlerUser.display_name }
        : {}),
      ...(needsDeputyStage ? { approval_stage: 'deputy' as const } : { approval_stage: 'specialist' as const }),
      created_at: nowIso,
    };
    db.office_requests.push(newReq);
    db.nextOfficeRequestId = newReq.id + 1;
    saveDatabase(db);
    res.json({ ok: true, request: newReq, ...(hallWarning ? { warning: hallWarning } : {}) });
  });

  app.post('/api/office-requests/:id/cancel', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'درخواست یافت نشد.' });
      return;
    }
    if (sessionUser.role !== 'admin' && target.emp_id !== sessionUser.emp_id) {
      res.status(403).json({ error: 'فقط می‌توانید درخواست‌های خودتان را لغو کنید.' });
      return;
    }
    if (target.status !== 'pending') {
      res.status(409).json({ error: 'فقط درخواست‌های «در انتظار بررسی» قابل لغو هستند.' });
      return;
    }
    target.status = 'cancelled';
    target.handled_by_user_id = sessionUser.id;
    target.handled_by_name = sessionUser.display_name;
    target.handled_at = new Date().toISOString();
    syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
    saveDatabase(db);
    res.json({ ok: true, request: enrichOfficeWithMission(target) });
  });

  app.post('/api/office-requests/:id/refer', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'درخواست یافت نشد.' });
      return;
    }
    const routingRef = db.settings.request_routing;
    const isDeputyForReq = isDeputyAllowedForOffice(sessionUser);
    if (target.approval_stage === 'deputy' && target.status === 'pending') {
      if (!isDeputyForReq) {
        res.status(403).json({ error: 'فقط معاون تأییدکننده مجاز است این درخواست را به کارشناس ارجاع دهد.' });
        return;
      }
    } else if (!canUserHandleOfficeRequest(toPublicUser(sessionUser), target, routingRef)) {
      res.status(403).json({ error: 'شما مجوز ارجاع این درخواست را ندارید.' });
      return;
    }
    const toUserId = Number(req.body?.to_user_id);
    const nextHandler = (db.users || []).find(
      (u) => u.id === toUserId && u.active && u.role !== 'employee'
    );
    if (!nextHandler) {
      res.status(400).json({ error: 'کارشناس مقصد معتبر نیست.' });
      return;
    }
    const note = sanitizeText(req.body?.note, 250);
    target.referred_from_user_id = sessionUser.id;
    target.referred_from_name = sessionUser.display_name;
    target.assigned_handler_user_id = nextHandler.id;
    target.assigned_handler_name = nextHandler.display_name;
    target.approval_stage = 'specialist';
    if (target.deputy_approved_by_user_id === undefined && isDeputyForReq && target.status === 'pending') {
      target.deputy_approved_by_user_id = sessionUser.id;
      target.deputy_approved_by_name = sessionUser.display_name;
      target.deputy_approved_at = new Date().toISOString();
    }
    target.handler_note = `ارجاع از ${sessionUser.display_name} به ${nextHandler.display_name}${note ? `: ${note}` : ''}`;
    syncLinkedMissionFromVehicle(target, sessionUser.display_name, new Date().toISOString());
    saveDatabase(db);
    res.json({ ok: true, request: enrichOfficeWithMission(target) });
  });

  app.post('/api/office-requests/:id/review', (req, res) => {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) {
      res.status(401).json({ error: 'نشست کاربری معتبر نیست.' });
      return;
    }
    if (!Array.isArray(db.office_requests)) db.office_requests = [];
    const id = Number(req.params.id);
    const target = db.office_requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'درخواست یافت نشد.' });
      return;
    }
    const routing = db.settings.request_routing;
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'fulfill' && decision !== 'reject') {
      res.status(400).json({ error: 'تصمیم باید approve، fulfill یا reject باشد.' });
      return;
    }
    const handlerNote = sanitizeText(req.body?.handler_note, 250);

    // Stage 1: Deputy approval -> automatic referral to specialist cartable
    if (target.status === 'pending' && target.approval_stage === 'deputy') {
      const isDeputyAllowed = isDeputyAllowedForOffice(sessionUser);
      if (!isDeputyAllowed) {
        res.status(403).json({ error: 'این درخواست در انتظار تأیید معاون است و فقط معاونان تعیین‌شده در مسیریابی مجوز بررسی آن را دارند.' });
        return;
      }
      if (decision === 'reject') {
        target.status = 'rejected';
        target.handled_by_user_id = sessionUser.id;
        target.handled_by_name = sessionUser.display_name;
        target.handled_at = new Date().toISOString();
        target.handler_note = `رد توسط معاون (${sessionUser.display_name})${handlerNote ? `: ${handlerNote}` : ''}`;
        const syncR = syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
        saveDatabase(db);
        res.json({
          ok: true,
          request: enrichOfficeWithMission(target),
          message: syncR.rejected
            ? 'درخواست وسیله نقلیه توسط معاون رد شد و مأموریت مرتبط نیز رد شد.'
            : 'درخواست توسط معاون رد شد و به متقاضی اعلام می‌شود.',
        });
        return;
      }
      if (decision === 'fulfill') {
        res.status(400).json({ error: 'در مرحله معاون ابتدا تأیید و ارجاع انجام شود؛ ثبت تحویل مربوط به کارشناس پس از ارجاع است.' });
        return;
      }
      // Approve as deputy -> refer to specialist (explicit chosen specialist or category routing list)
      const reqSpecialistId = Number(req.body?.assign_specialist_user_id) || 0;
      let specialistUser = reqSpecialistId > 0
        ? (db.users || []).find((u) => u.id === reqSpecialistId && u.active && u.role !== 'employee')
        : undefined;
      if (!specialistUser) {
        const routedIds = getRoutingListForCategory(routing, target.category);
        const autoId = target.assigned_handler_user_id && routedIds.includes(target.assigned_handler_user_id)
          ? target.assigned_handler_user_id
          : routedIds[0] || (target.assigned_handler_user_id || 0);
        if (autoId > 0) {
          specialistUser = (db.users || []).find((u) => u.id === autoId && u.active && u.role !== 'employee');
        }
      }
      target.approval_stage = 'specialist';
      target.deputy_approved_by_user_id = sessionUser.id;
      target.deputy_approved_by_name = sessionUser.display_name;
      target.deputy_approved_at = new Date().toISOString();
      target.referred_from_user_id = sessionUser.id;
      target.referred_from_name = sessionUser.display_name;
      if (specialistUser) {
        target.assigned_handler_user_id = specialistUser.id;
        target.assigned_handler_name = specialistUser.display_name;
      }
      target.handler_note = `تأیید و ارجاع توسط معاون (${sessionUser.display_name}) به ${specialistUser ? specialistUser.display_name : 'کارشناسان مربوطه'}${handlerNote ? `: ${handlerNote}` : ''}`;
      syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.deputy_approved_at || new Date().toISOString());
      saveDatabase(db);
      res.json({
        ok: true,
        request: enrichOfficeWithMission(target),
        message: target.mission_request_id
          ? `درخواست خودرو توسط معاون تأیید و به کارتابل کارشناس خدمات و کارپردازی${specialistUser ? ` («${specialistUser.display_name}»)` : ''} ارجاع شد؛ مأموریت پس از اقدام کارشناس قطعی می‌شود.`
          : `درخواست توسط معاون تأیید و به کارتابل کارشناس${specialistUser ? ` («${specialistUser.display_name}»)` : ''} ارجاع شد.`,
      });
      return;
    }

    // Stage 2 / normal: Specialist review
    if (!canUserHandleOfficeRequest(toPublicUser(sessionUser), target, routing)) {
      res.status(403).json({ error: 'شما مجوز بررسی این نوع درخواست را ندارید.' });
      return;
    }
    if (target.status === 'cancelled') {
      res.status(409).json({ error: 'این درخواست قبلاً توسط کاربر لغو شده است.' });
      return;
    }

    const specsCheck = validateSpecialistVehicleSpecs({
      category: target.category,
      transport_mode: target.transport_mode,
      mission_request_id: target.mission_request_id,
      decision,
      assigned_vehicle_type: req.body?.assigned_vehicle_type,
      vehicle_plate: req.body?.vehicle_plate,
      existing_vehicle_kind: target.vehicle_kind,
      assigned_vehicles: req.body?.assigned_vehicles,
    });
    if (!specsCheck.ok) {
      res.status(400).json({ error: specsCheck.error || 'مشخصات وسیله نقلیه کامل نیست.' });
      return;
    }

    target.status =
      decision === 'approve' ? 'approved' : decision === 'fulfill' ? 'fulfilled' : 'rejected';
    target.approval_stage = 'specialist';
    target.handled_by_user_id = sessionUser.id;
    target.handled_by_name = sessionUser.display_name;
    target.handled_at = new Date().toISOString();
    if (target.category === 'vehicle') {
      if (Array.isArray(req.body?.assigned_vehicles)) {
        const rows = normalizeAssignedVehicleSpecs(req.body.assigned_vehicles);
        if ((decision === 'approve' || decision === 'fulfill') && rows.length > 0) {
          target.assigned_vehicles = rows;
          target.assigned_vehicle_type = rows.map((v) => v.type).filter(Boolean).join('، ');
          target.vehicle_plate = rows.map((v) => v.plate).filter(Boolean).join(' / ');
          const drivers = rows.map((v) => v.driver).filter(Boolean).join('، ');
          if (drivers) target.vehicle_driver = drivers;
        }
      } else {
        const specType = sanitizeText(req.body?.assigned_vehicle_type, 80);
        const specPlate = sanitizeText(req.body?.vehicle_plate, 40);
        const specDriver = sanitizeText(req.body?.vehicle_driver, 80);
        if (specType) target.assigned_vehicle_type = specType;
        if (specPlate) target.vehicle_plate = specPlate;
        if (specDriver) target.vehicle_driver = specDriver;
        if ((decision === 'approve' || decision === 'fulfill') && target.vehicle_plate) {
          target.assigned_vehicles = [
            {
              type: target.assigned_vehicle_type || target.vehicle_kind || '',
              plate: target.vehicle_plate,
              ...(target.vehicle_driver ? { driver: target.vehicle_driver } : {}),
            },
          ];
        }
      }
      if (decision === 'approve' || decision === 'fulfill') {
        target.specialist_specs_by_name = sessionUser.display_name;
        target.specialist_specs_at = target.handled_at;
      }
    }
    const specsSummary = target.category === 'vehicle' && decision !== 'reject' ? formatAssignedVehicleLine(target) : '';
    target.handler_note = [
      handlerNote,
      specsSummary ? `مشخصات وسیله ثبت‌شده توسط کارشناس خدمات و کارپردازی: ${specsSummary}` : '',
    ].filter(Boolean).join(' | ');

    const syncRes = syncLinkedMissionFromVehicle(target, sessionUser.display_name, target.handled_at);
    saveDatabase(db);
    const baseMsg =
      decision === 'approve'
        ? 'درخواست تأیید شد.'
        : decision === 'fulfill'
        ? 'درخواست انجام / تحویل شده ثبت شد.'
        : 'درخواست رد شد.';
    const missionMsg = syncRes.finalized
      ? ' مأموریت مرتبط نیز قطعی شد و در سابقه مأموریت ثبت گردید.'
      : syncRes.rejected
      ? ' مأموریت مرتبط به دلیل رد درخواست خودرو، رد شد.'
      : '';
    res.json({ ok: true, request: enrichOfficeWithMission(target), message: `${baseMsg}${missionMsg}`, ...(syncRes.finalized ? { missionFinalized: true } : {}) });
  });

  app.patch('/api/employees/:empId/status', (req, res) => {
    const empId = decodeURIComponent(req.params.empId);
    const emp = db.employees.find((e) => e.emp_id === empId);
    if (!emp) {
      res.status(404).json({ error: 'پرسنل یافت نشد.' });
      return;
    }
    emp.active = Boolean(req.body?.active);
    saveDatabase(db);
    res.json({ ok: true, employee: emp });
  });

  app.delete('/api/employees/:empId', (req, res) => {
    const empId = decodeURIComponent(req.params.empId);
    const exists = db.employees.some((e) => e.emp_id === empId);
    if (!exists) {
      res.status(404).json({ error: 'پرسنل یافت نشد.' });
      return;
    }
    db.employees = db.employees.filter((e) => e.emp_id !== empId);
    db.logs = db.logs.filter((l) => l.emp_id !== empId);
    db.leaves = db.leaves.filter((lv) => lv.emp_id !== empId);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Bulk update Shad IDs (messenger_chat_id) for employees
  app.post('/api/employees/bulk-shad-ids', (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'هیچ رکوردی برای ذخیره ارسال نشده است.' });
      return;
    }
    if (rawItems.length > 500) {
      res.status(400).json({ error: 'حداکثر ۵۰۰ ردیف در هر درخواست قابل ذخیره است.' });
      return;
    }
    let updatedCount = 0;
    const empById = new Map(db.employees.map((e) => [e.emp_id, e]));
    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      if (!empId) continue;
      const emp = empById.get(empId);
      if (!emp) continue;
      const nextId = sanitizeText(item?.messenger_chat_id, 64);
      if ((emp.messenger_chat_id || '') !== nextId) {
        emp.messenger_chat_id = nextId;
        updatedCount++;
      }
    }
    saveDatabase(db);
    res.json({
      ok: true,
      updatedCount,
      message:
        updatedCount > 0
          ? `آیدی شاد ${updatedCount} نفر با موفقیت ذخیره شد.`
          : 'تغییر جدیدی برای ذخیره وجود نداشت.',
    });
  });

  // Work Groups CRUD
  app.post('/api/groups', (req, res) => {
    const body = req.body || {};
    const name = sanitizeText(body.name, 100);
    if (!name) {
      res.status(400).json({ error: 'نام گروه کاری الزامی است.' });
      return;
    }
    const default_shift_id = Number(body.default_shift_id) || 0;
    const color = sanitizeText(body.color, 16) || '#1d4ed8';
    const description = sanitizeText(body.description, 200);

    if (body.id) {
      const idx = db.groups.findIndex((g) => g.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: 'گروه کاری یافت نشد.' });
        return;
      }
      db.groups[idx] = { ...db.groups[idx], name, description, color, default_shift_id };
      saveDatabase(db);
      res.json({ ok: true, group: db.groups[idx] });
      return;
    }

    const group: WorkGroup = {
      id: db.nextGroupId++,
      name,
      description,
      color,
      default_shift_id,
    };
    db.groups.push(group);
    saveDatabase(db);
    res.json({ ok: true, group });
  });

  app.delete('/api/groups/:id', (req, res) => {
    const id = Number(req.params.id);
    const exists = db.groups.some((g) => g.id === id);
    if (!exists) {
      res.status(404).json({ error: 'گروه کاری یافت نشد.' });
      return;
    }
    const remaining = db.groups.filter((g) => g.id !== id);
    const fallbackId = remaining[0]?.id || 0;
    db.employees.forEach((e) => {
      if (e.group_id === id) e.group_id = fallbackId;
    });
    db.groups = remaining;
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Shifts CRUD
  app.post('/api/shifts', (req, res) => {
    const body = req.body || {};
    const name = sanitizeText(body.name, 100);
    if (!name || !isValidTime(body.start_time) || !isValidTime(body.end_time)) {
      res.status(400).json({ error: 'نام شیفت، ساعت شروع و ساعت پایان معتبر الزامی است.' });
      return;
    }
    const thursday_mode =
      body.thursday_mode === 'off' || body.thursday_mode === 'half' || body.thursday_mode === 'work'
        ? body.thursday_mode
        : 'half';
    const shiftData: Omit<Shift, 'id'> = {
      name,
      start_time: body.start_time,
      end_time: body.end_time,
      grace_minutes: Math.max(0, Math.min(180, Number(body.grace_minutes) || 0)),
      early_grace_minutes: Math.max(0, Math.min(180, Number(body.early_grace_minutes) || 0)),
      min_overtime_minutes: Math.max(0, Math.min(240, Number(body.min_overtime_minutes) || 0)),
      break_minutes: Math.max(0, Math.min(180, Number(body.break_minutes) || 0)),
      thursday_mode,
      thursday_end_time: isValidTime(body.thursday_end_time) ? body.thursday_end_time : '13:00',
      friday_off: Boolean(body.friday_off),
    };

    if (body.id) {
      const idx = db.shifts.findIndex((s) => s.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: 'شیفت یافت نشد.' });
        return;
      }
      db.shifts[idx] = { id: Number(body.id), ...shiftData };
      saveDatabase(db);
      res.json({ ok: true, shift: db.shifts[idx] });
      return;
    }

    const shift: Shift = { id: db.nextShiftId++, ...shiftData };
    db.shifts.push(shift);
    saveDatabase(db);
    res.json({ ok: true, shift });
  });

  app.delete('/api/shifts/:id', (req, res) => {
    const id = Number(req.params.id);
    const exists = db.shifts.some((s) => s.id === id);
    if (!exists) {
      res.status(404).json({ error: 'شیفت یافت نشد.' });
      return;
    }
    const remaining = db.shifts.filter((s) => s.id !== id);
    const fallbackId = remaining[0]?.id || 0;
    db.employees.forEach((e) => {
      if (e.shift_id === id) e.shift_id = fallbackId;
    });
    db.groups.forEach((g) => {
      if (g.default_shift_id === id) g.default_shift_id = fallbackId;
    });
    db.shifts = remaining;
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Effective-dated / Seasonal Shift Schedule Overrides CRUD
  app.post('/api/schedule-overrides', (req, res) => {
    const body = req.body || {};
    const title = sanitizeText(body.title, 120);
    if (
      !title ||
      !isValidIsoDate(body.date_from) ||
      !isValidIsoDate(body.date_to) ||
      !isValidTime(body.start_time) ||
      !isValidTime(body.end_time)
    ) {
      res
        .status(400)
        .json({ error: 'عنوان، بازه تاریخ معتبر و ساعت شروع و پایان الزامی است.' });
      return;
    }
    if (body.date_to < body.date_from) {
      res.status(400).json({ error: 'تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.' });
      return;
    }
    const scope: ScheduleOverrideScope =
      body.scope === 'group' || body.scope === 'shift' ? body.scope : 'all';
    const target_id = scope === 'all' ? 0 : Math.max(0, Number(body.target_id) || 0);
    const thursday_mode =
      body.thursday_mode === 'off' || body.thursday_mode === 'half' || body.thursday_mode === 'work'
        ? body.thursday_mode
        : 'half';

    if (!Array.isArray(db.schedule_overrides)) db.schedule_overrides = [];
    if (!db.nextScheduleOverrideId) {
      db.nextScheduleOverrideId =
        db.schedule_overrides.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }

    const dataObj: Omit<ShiftScheduleOverride, 'id'> = {
      title,
      date_from: body.date_from,
      date_to: body.date_to,
      scope,
      target_id,
      start_time: body.start_time,
      end_time: body.end_time,
      grace_minutes: Math.max(0, Math.min(180, Number(body.grace_minutes) || 0)),
      early_grace_minutes: Math.max(0, Math.min(180, Number(body.early_grace_minutes) || 0)),
      min_overtime_minutes: Math.max(0, Math.min(240, Number(body.min_overtime_minutes) || 0)),
      break_minutes: Math.max(0, Math.min(180, Number(body.break_minutes) || 0)),
      thursday_mode,
      thursday_end_time: isValidTime(body.thursday_end_time) ? body.thursday_end_time : '13:00',
      friday_off: Boolean(body.friday_off),
    };

    if (body.id) {
      const idx = db.schedule_overrides.findIndex((o) => o.id === Number(body.id));
      if (idx === -1) {
        res.status(404).json({ error: 'بازه ساعت کاری یافت نشد.' });
        return;
      }
      db.schedule_overrides[idx] = { id: Number(body.id), ...dataObj };
      saveDatabase(db);
      res.json({ ok: true, override: db.schedule_overrides[idx] });
      return;
    }

    const created: ShiftScheduleOverride = { id: db.nextScheduleOverrideId++, ...dataObj };
    db.schedule_overrides.push(created);
    saveDatabase(db);
    res.json({ ok: true, override: created });
  });

  app.delete('/api/schedule-overrides/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Array.isArray(db.schedule_overrides)) db.schedule_overrides = [];
    db.schedule_overrides = db.schedule_overrides.filter((o) => o.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Messenger Settings (non-secret preferences only; tokens stay in process.env)
  app.post('/api/messenger/settings', (req, res) => {
    const body = req.body || {};
    const current: MessengerSettings = db.messenger || {
      provider: 'shad',
      default_chat_id: '',
      group_name: '',
      group_send_mode: 'combined',
      notify_incomplete: true,
      notify_absent: true,
      notify_delay: false,
      message_template: DEFAULT_MESSENGER_TEMPLATE,
    };

    const nextGroupMode =
      body.group_send_mode === 'individual' || body.group_send_mode === 'combined'
        ? body.group_send_mode
        : current.group_send_mode || 'combined';

    db.messenger = {
      provider: 'shad',
      default_chat_id:
        typeof body.default_chat_id === 'string'
          ? sanitizeText(body.default_chat_id, 64)
          : current.default_chat_id,
      group_name:
        typeof body.group_name === 'string'
          ? sanitizeText(body.group_name, 120)
          : current.group_name || '',
      group_send_mode: nextGroupMode,
      notify_incomplete:
        typeof body.notify_incomplete === 'boolean'
          ? body.notify_incomplete
          : current.notify_incomplete,
      notify_absent:
        typeof body.notify_absent === 'boolean' ? body.notify_absent : current.notify_absent,
      notify_delay:
        typeof body.notify_delay === 'boolean' ? body.notify_delay : current.notify_delay,
      message_template:
        typeof body.message_template === 'string' && body.message_template.trim()
          ? body.message_template.trim().slice(0, 1200)
          : current.message_template,
    };
    saveDatabase(db);
    res.json({ ok: true, messenger: db.messenger });
  });

  app.post('/api/messenger/send', async (req, res) => {
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'هیچ کاربری برای ارسال یادآوری انتخاب نشده است.' });
      return;
    }
    if (rawItems.length > 50) {
      res.status(400).json({ error: 'در هر ارسال حداکثر ۵۰ پیام قابل ارسال است.' });
      return;
    }
    const validProviders: MessengerProvider[] = ['shad', 'bale', 'telegram', 'eitaa', 'webhook'];
    const provider: MessengerProvider = validProviders.includes(body.provider)
      ? body.provider
      : db.messenger?.provider || 'shad';
    const defaultChatId = db.messenger?.default_chat_id || '';

    if (!Array.isArray(db.messenger_logs)) db.messenger_logs = [];
    if (!db.nextMessengerLogId) {
      db.nextMessengerLogId = db.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }

    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    let sentCount = 0;
    let failedCount = 0;
    const results: Array<{ emp_id: string; emp_name: string; ok: boolean; detail: string }> = [];

    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      const empRecord = db.employees.find((e) => e.emp_id === empId);
      const empName = sanitizeText(item?.emp_name, 120) || empRecord?.name || empId;
      const dateStr = isValidIsoDate(item?.date) ? item.date : getLocalTodayIso();
      const status = sanitizeText(item?.status, 40) || 'تردد ناقص';
      const message = sanitizeText(item?.message, 1500);
      const chatId =
        sanitizeText(item?.chat_id, 64) ||
        empRecord?.messenger_chat_id ||
        defaultChatId;

      if (!message) {
        failedCount++;
        results.push({ emp_id: empId, emp_name: empName, ok: false, detail: 'متن پیام خالی است.' });
        continue;
      }

      const sendRes = await sendMessengerMessage({
        provider,
        chatId,
        text: message,
        empId,
        date: dateStr,
        status,
      });

      if (sendRes.ok) sentCount++;
      else failedCount++;

      results.push({ emp_id: empId, emp_name: empName, ok: sendRes.ok, detail: sendRes.detail });
      db.messenger_logs.push({
        id: db.nextMessengerLogId++,
        sent_at: nowStr,
        emp_id: empId,
        emp_name: empName,
        date: dateStr,
        status: status as any,
        provider,
        chat_id: chatId || '—',
        message,
        ok: sendRes.ok,
        detail: sendRes.detail,
      });
    }

    // Keep history bounded
    if (db.messenger_logs.length > 300) {
      db.messenger_logs = db.messenger_logs.slice(-300);
    }
    saveDatabase(db);

    res.json({
      ok: sentCount > 0 && failedCount === 0,
      sentCount,
      failedCount,
      results,
      message:
        failedCount === 0
          ? `${sentCount} یادآوری با موفقیت ارسال شد.`
          : sentCount > 0
          ? `${sentCount} پیام ارسال شد و ${failedCount} پیام ناموفق بود.`
          : results[0]?.detail || 'ارسال پیام انجام نشد.',
    });
  });

  app.delete('/api/messenger/logs', (_req, res) => {
    db.messenger_logs = [];
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Record results from manual Shad Web send or imported shad-results.json
  app.post('/api/messenger/record-results', (req, res) => {
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'موردی برای ثبت در تاریخچه ارسال نشد.' });
      return;
    }
    if (rawItems.length > 200) {
      res.status(400).json({ error: 'حداکثر ۲۰۰ مورد در هر بار قابل ثبت است.' });
      return;
    }
    const validProviders: MessengerProvider[] = ['shad', 'bale', 'telegram', 'eitaa', 'webhook'];
    const provider: MessengerProvider = validProviders.includes(body.provider)
      ? body.provider
      : 'shad';

    if (!Array.isArray(db.messenger_logs)) db.messenger_logs = [];
    if (!db.nextMessengerLogId) {
      db.nextMessengerLogId = db.messenger_logs.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    }

    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    let recordedCount = 0;
    for (const item of rawItems) {
      const empId = sanitizeText(item?.emp_id, 32);
      const empRecord = db.employees.find((e) => e.emp_id === empId);
      const empName = sanitizeText(item?.emp_name, 120) || empRecord?.name || empId;
      const dateStr = isValidIsoDate(item?.date) ? item.date : getLocalTodayIso();
      const status = sanitizeText(item?.status, 40) || 'تردد ناقص';
      const message = sanitizeText(item?.message, 1500);
      const chatId = sanitizeText(item?.chat_id, 64) || empRecord?.messenger_chat_id || '—';
      const ok = Boolean(item?.ok);
      const detail =
        sanitizeText(item?.detail, 300) ||
        (ok ? 'ارسال از طریق شاد وب ثبت شد.' : 'ارسال ناموفق یا رد شده.');

      db.messenger_logs.push({
        id: db.nextMessengerLogId++,
        sent_at: nowStr,
        emp_id: empId || '—',
        emp_name: empName || '—',
        date: dateStr,
        status: status as any,
        provider,
        chat_id: chatId,
        message,
        ok,
        detail,
      });
      recordedCount++;
    }

    if (db.messenger_logs.length > 300) {
      db.messenger_logs = db.messenger_logs.slice(-300);
    }
    saveDatabase(db);
    res.json({
      ok: true,
      recordedCount,
      message: `${recordedCount} گزارش ارسال در تاریخچه ثبت شد.`,
    });
  });

  // Downloadable local Shad Web automation helper (Playwright + Python)
  app.get('/api/messenger/shad-helper', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="shad-web-sender.zip"');

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', (err) => {
      console.error('Shad helper ZIP error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'خطا در ساخت بسته ابزار محلی شاد وب' });
      } else {
        res.end();
      }
    });

    archive.pipe(res);
    archive.append(SHAD_SENDER_PY, { name: 'shad-web-sender/shad_sender.py' });
    archive.append(SHAD_REQUIREMENTS_TXT, { name: 'shad-web-sender/requirements-shad.txt' });
    archive.append(SHAD_RUN_BAT, { name: 'shad-web-sender/run_shad.bat' });
    archive.append(SHAD_README_TXT, { name: 'shad-web-sender/README-SHAD.txt' });

    archive.finalize().catch((err) => {
      console.error('Shad helper finalize error:', err);
      res.end();
    });
  });

  // Real-time Connection Quality Diagnostics
  app.post('/api/diagnostics/connection', async (req, res) => {
    const sessionUser = getSessionUser(req);
    const canManageDevice = Boolean(sessionUser && userHasPerm(sessionUser, 'manage_device'));
    const scope = req.query.scope === 'device' ? 'device' : 'all';
    const skipDeviceProbe = !canManageDevice || deviceSyncInProgress;
    const skipDeviceReason = !canManageDevice
      ? 'حساب کاربری شما به دستگاه ST-Face 130 دسترسی مستقیم ندارد و فقط با سرور ادمین تبادل داده دارد.'
      : deviceSyncInProgress
      ? 'همگام‌سازی دستگاه هم‌اکنون در حال اجرا است؛ برای جلوگیری از تداخل، بررسی اتصال موقتاً رد شد.'
      : undefined;
    const result = await runConnectionDiagnostics({
      scope,
      deviceIp: canManageDevice ? db.settings.device_ip || '' : '',
      devicePort: canManageDevice ? Number(db.settings.device_port) || 4370 : 0,
      messengerProvider: 'shad',
      recordCount: db.logs.length,
      skipDeviceProbe,
      skipDeviceReason,
    });
    res.json(result);
  });

  // Leaves CRUD
  app.post('/api/leaves', (req, res) => {
    const body = req.body || {};
    const emp_id = sanitizeText(body.emp_id, 32);
    const leave_type = body.leave_type;
    if (!emp_id || !isValidIsoDate(body.date_from) || !isValidIsoDate(body.date_to)) {
      res.status(400).json({ error: 'اطلاعات مرخصی یا مأموریت ناقص است.' });
      return;
    }
    if (body.date_to < body.date_from) {
      res.status(400).json({ error: 'تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.' });
      return;
    }
    if (
      leave_type !== 'مرخصی روزانه' &&
      leave_type !== 'مرخصی ساعتی' &&
      leave_type !== 'مأموریت'
    ) {
      res.status(400).json({ error: 'نوع مرخصی معتبر نیست.' });
      return;
    }
    const conflictCheck = detectLeaveConflicts(db, {
      emp_id,
      date_from: body.date_from,
      date_to: body.date_to,
      leave_type,
    });
    if (conflictCheck.hasBlockingConflict && !body.confirm_override) {
      const firstBlocking = conflictCheck.conflicts.find((c) => c.severity === 'blocking');
      res.status(409).json({
        error: firstBlocking?.message || 'تداخل با وضعیت حضور یا مرخصی ثبت‌شده وجود دارد.',
        conflicts: conflictCheck.conflicts,
        requiresOverride: true,
      });
      return;
    }

    const subtype: LeaveSubtype | undefined =
      leave_type === 'مأموریت'
        ? undefined
        : body.leave_subtype === 'استعلاجی' || body.leave_subtype === 'استحقاقی'
        ? body.leave_subtype
        : inferLeaveSubtype({ leave_type, note: sanitizeText(body.note, 200) });

    const hours =
      leave_type === 'مرخصی ساعتی'
        ? Math.max(0.5, Number(body.hours) || 1)
        : leave_type === 'مأموریت' && Number(body.hours) > 0
        ? Math.min(720, Math.round(Number(body.hours) * 10) / 10)
        : 0;

    const lv = {
      id: db.nextLeaveId++,
      emp_id,
      date_from: body.date_from,
      date_to: body.date_to,
      leave_type,
      ...(subtype ? { leave_subtype: subtype } : {}),
      hours,
      note: sanitizeText(body.note, 200),
    };
    db.leaves.push(lv);
    saveDatabase(db);
    res.json({ ok: true, leave: lv, warnings: conflictCheck.conflicts });
  });

  app.delete('/api/leaves/:id', (req, res) => {
    const id = Number(req.params.id);
    db.leaves = db.leaves.filter((lv) => lv.id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Bulk Import Leave/Mission Excel (.xls / .xlsx / .csv) with auto-detection & preview/commit modes
  app.post('/api/leaves/import-excel', (req, res) => {
    try {
      const body = req.body || {};
      const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64 : '';
      const fileName = sanitizeText(body.fileName, 160) || 'leaves.xls';
      const mode = body.mode === 'commit' ? 'commit' : 'preview';
      const approvedOnly = body.approvedOnly !== false;
      const createMissingEmployees = body.createMissingEmployees !== false;
      const rawOverride = body.overrideType;
      const overrideType =
        rawOverride === 'مرخصی ساعتی' || rawOverride === 'مرخصی روزانه' || rawOverride === 'مأموریت'
          ? rawOverride
          : undefined;

      if (!fileBase64) {
        res.status(400).json({ error: 'فایل اکسل انتخاب نشده است.' });
        return;
      }

      const buf = Buffer.from(fileBase64, 'base64');
      if (buf.length === 0) {
        res.status(400).json({ error: 'فایل اکسل خالی است.' });
        return;
      }
      if (buf.length > 15 * 1024 * 1024) {
        res.status(400).json({ error: 'حجم فایل اکسل نباید بیشتر از ۱۵ مگابایت باشد.' });
        return;
      }

      const parsed = parseHourlyLeaveExcel(buf, fileName, overrideType);
      const empById = new Map(db.employees.map((e) => [e.emp_id, e]));

      const previewRows: HourlyLeavePreviewRow[] = parsed.rows.map((row) => {
        const employeeExists = empById.has(row.emp_id);
        const isDuplicate = db.leaves.some((lv) => isExistingLeaveDuplicate(lv, row));
        let skipReason: 'duplicate' | 'unapproved' | undefined;
        if (isDuplicate) {
          skipReason = 'duplicate';
        } else if (approvedOnly && !row.is_approved) {
          skipReason = 'unapproved';
        }
        return {
          ...row,
          employee_exists: employeeExists,
          is_duplicate: isDuplicate,
          will_import: !skipReason,
          skip_reason: skipReason,
        };
      });

      const readyCount = previewRows.filter((r) => r.will_import).length;
      const duplicateDbCount = previewRows.filter((r) => r.is_duplicate).length;
      const unapprovedSkipCount = previewRows.filter((r) => r.skip_reason === 'unapproved').length;
      const missingEmpIds = new Set(
        previewRows.filter((r) => r.will_import && !r.employee_exists).map((r) => r.emp_id)
      );

      if (mode === 'preview') {
        res.json({
          ok: true,
          mode: 'preview',
          title: parsed.title,
          sheetName: parsed.sheetName,
          detectedCategory: parsed.detectedCategory,
          detectedLabel: parsed.detectedLabel,
          hourlyCount: parsed.hourlyCount,
          dailyCount: parsed.dailyCount,
          missionCount: parsed.missionCount,
          totalParsed: parsed.totalParsed,
          approvedCount: parsed.approvedCount,
          pendingCount: parsed.pendingCount,
          duplicateInFileCount: parsed.duplicateInFileCount,
          duplicateDbCount,
          unapprovedSkipCount,
          readyCount,
          missingEmployeesCount: missingEmpIds.size,
          warnings: parsed.warnings,
          rows: previewRows,
        });
        return;
      }

      // Commit mode
      const defaultGroup = db.groups[0];
      let addedLeaves = 0;
      let addedEmployees = 0;
      let updatedNames = 0;
      let skippedDuplicates = 0;
      let skippedUnapproved = 0;
      const addedDates: string[] = [];

      for (const row of previewRows) {
        if (row.is_duplicate) {
          skippedDuplicates++;
          continue;
        }
        if (approvedOnly && !row.is_approved) {
          skippedUnapproved++;
          continue;
        }

        let emp = empById.get(row.emp_id);
        if (!emp) {
          if (createMissingEmployees) {
            emp = {
              emp_id: row.emp_id,
              name: row.requester_name || `پرسنل ${row.emp_id}`,
              role_title: 'پرسنل',
              phone: '',
              department: defaultGroup?.name || 'عمومی',
              group_id: defaultGroup?.id || 0,
              shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
              photo_url: '',
              active: true,
              hire_date: row.use_date_iso,
              messenger_chat_id: '',
            };
            db.employees.push(emp);
            empById.set(emp.emp_id, emp);
            addedEmployees++;
          }
        } else if (
          row.requester_name &&
          /^پرسنل\s*\d+$/.test((emp.name || '').trim()) &&
          !/^پرسنل\s*\d+$/.test(row.requester_name)
        ) {
          emp.name = row.requester_name;
          updatedNames++;
        }

        db.leaves.push({
          id: db.nextLeaveId++,
          emp_id: row.emp_id,
          leave_type: row.leave_type,
          date_from: row.use_date_iso,
          date_to: row.date_to_iso || row.use_date_iso,
          hours: row.leave_type === 'مرخصی ساعتی' ? row.hours : 0,
          note: row.note,
        });
        addedLeaves++;
        addedDates.push(row.use_date_iso);
        if (row.date_to_iso) addedDates.push(row.date_to_iso);
      }

      if (addedLeaves > 0 || addedEmployees > 0 || updatedNames > 0) {
        saveDatabase(db);
      }

      addedDates.sort();
      const extraParts: string[] = [];
      if (addedEmployees > 0) extraParts.push(`${addedEmployees} پرسنل جدید ساخته شد`);
      if (updatedNames > 0) extraParts.push(`نام ${updatedNames} پرسنل تکمیل شد`);
      if (skippedDuplicates + parsed.duplicateInFileCount > 0) {
        extraParts.push(`${skippedDuplicates + parsed.duplicateInFileCount} مورد تکراری رد شد`);
      }
      if (skippedUnapproved > 0) {
        extraParts.push(`${skippedUnapproved} مورد تاییدنشده رد شد`);
      }

      const message =
        addedLeaves > 0
          ? `${addedLeaves} رکورد «${parsed.detectedLabel}» با موفقیت ثبت شد${extraParts.length ? ` (${extraParts.join('، ')})` : ''}.`
          : `مورد جدیدی برای ثبت وجود نداشت${extraParts.length ? ` (${extraParts.join('، ')})` : ''}.`;

      res.json({
        ok: true,
        mode: 'commit',
        detectedCategory: parsed.detectedCategory,
        detectedLabel: parsed.detectedLabel,
        addedLeaves,
        addedEmployees,
        updatedNames,
        skippedDuplicates: skippedDuplicates + parsed.duplicateInFileCount,
        skippedUnapproved,
        minDate: addedDates[0] || '',
        maxDate: addedDates[addedDates.length - 1] || '',
        warnings: parsed.warnings,
        message,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در پردازش فایل اکسل.';
      res.status(400).json({ error: msg });
    }
  });

  // Holidays CRUD + Live Shamsi Holiday Fetch
  app.post('/api/holidays', (req, res) => {
    const { h_date, title, source } = req.body || {};
    if (!isValidIsoDate(h_date) || !sanitizeText(title, 160)) {
      res.status(400).json({ error: 'تاریخ و عنوان تعطیلی الزامی است.' });
      return;
    }
    const item: Holiday = {
      h_date,
      title: sanitizeText(title, 160),
      source: source === 'official' || source === 'api' ? source : 'custom',
    };
    const idx = db.holidays.findIndex((h) => h.h_date === h_date);
    if (idx >= 0) db.holidays[idx] = item;
    else db.holidays.push(item);
    saveDatabase(db);
    res.json({ ok: true, holiday: item });
  });

  app.delete('/api/holidays/:hDate', (req, res) => {
    const hDate = req.params.hDate;
    db.holidays = db.holidays.filter((h) => h.h_date !== hDate);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/holidays/fetch', async (req, res) => {
    const jy = Number(req.body?.year);
    const jm = req.body?.month ? Number(req.body.month) : undefined;
    if (!Number.isInteger(jy) || jy < 1390 || jy > 1420) {
      res.status(400).json({ error: 'سال شمسی نامعتبر است.' });
      return;
    }
    if (jm !== undefined && (!Number.isInteger(jm) || jm < 1 || jm > 12)) {
      res.status(400).json({ error: 'ماه شمسی نامعتبر است.' });
      return;
    }

    const result = await fetchHolidaysFromCalendar(jy, jm);
    let addedCount = 0;
    let updatedCount = 0;
    for (const h of result.holidays) {
      const idx = db.holidays.findIndex((x) => x.h_date === h.h_date);
      if (idx === -1) {
        db.holidays.push(h);
        addedCount++;
      } else if (db.holidays[idx].source !== 'custom') {
        if (db.holidays[idx].title !== h.title || db.holidays[idx].source !== h.source) {
          db.holidays[idx] = h;
          updatedCount++;
        }
      }
    }
    saveDatabase(db);
    res.json({
      ok: true,
      source: result.source,
      addedCount,
      updatedCount,
      totalFetched: result.holidays.length,
      message: result.message,
      holidays: db.holidays,
    });
  });

  // Manual Punch CRUD & USB Import
  app.get('/api/logs/day', (req, res) => {
    const emp_id = sanitizeText(req.query.emp_id, 32);
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    if (!emp_id || !isValidIsoDate(date)) {
      res.status(400).json({ error: 'کد پرسنلی و تاریخ معتبر الزامی است.' });
      return;
    }
    const logs = db.logs
      .filter((l) => l.emp_id === emp_id && l.punch_date === date)
      .slice()
      .sort((a, b) => a.punch_time.localeCompare(b.punch_time));
    res.json({ logs });
  });

  app.post('/api/logs/manual', (req, res) => {
    const { emp_id, date, time, punch_state, verify_type } = req.body || {};
    const cleanEmpId = sanitizeText(emp_id, 32);
    const cleanTime = typeof time === 'string' ? toEnglishDigits(time).trim().slice(0, 5) : '';
    if (!cleanEmpId || !isValidIsoDate(date) || !isValidTime(cleanTime)) {
      res.status(400).json({ error: 'کد پرسنلی، تاریخ و ساعت معتبر الزامی است.' });
      return;
    }
    const punch_time = `${cleanTime}:00`;
    const punch_datetime = `${date} ${punch_time}`;
    const hasState =
      punch_state !== undefined &&
      punch_state !== null &&
      punch_state !== '' &&
      Number.isInteger(Number(punch_state)) &&
      Number(punch_state) >= 0 &&
      Number(punch_state) <= 63 &&
      Number(punch_state) !== 255;
    const cleanState = hasState ? Number(punch_state) : undefined;
    const dup = db.logs.some((l) => l.emp_id === cleanEmpId && l.punch_datetime === punch_datetime);
    if (!dup) {
      const log = {
        id: db.nextLogId++,
        emp_id: cleanEmpId,
        punch_date: date,
        punch_time,
        punch_datetime,
        source: 'manual' as const,
        ...(cleanState !== undefined ? { punch_state: cleanState } : {}),
        ...(verify_type !== undefined && Number.isInteger(Number(verify_type))
          ? { verify_type: Number(verify_type) }
          : {}),
      };
      db.logs.push(log);
      saveDatabase(db);
      res.json({ ok: true, log, message: 'تردد اصلاحی با موفقیت ثبت شد.' });
      return;
    }
    res.json({ ok: true, message: 'این تردد قبلاً ثبت شده است.' });
  });

  app.put('/api/logs/:id', (req, res) => {
    const id = Number(req.params.id);
    const target = db.logs.find((l) => l.id === id);
    if (!target) {
      res.status(404).json({ error: 'رکورد تردد یافت نشد.' });
      return;
    }
    const body = req.body || {};
    const rawTime = typeof body.time === 'string' ? toEnglishDigits(body.time).trim() : '';
    if (rawTime) {
      const hhmm = rawTime.slice(0, 5);
      if (!isValidTime(hhmm)) {
        res.status(400).json({ error: 'فرمت ساعت معتبر نیست (مثال: 08:30).' });
        return;
      }
      const nextTime = /^\d{2}:\d{2}:\d{2}$/.test(rawTime) ? rawTime : `${hhmm}:00`;
      target.punch_time = nextTime;
      target.punch_datetime = `${target.punch_date} ${nextTime}`;
    }
    if ('punch_state' in body) {
      if (body.punch_state === null || body.punch_state === '' || body.punch_state === undefined) {
        delete target.punch_state;
      } else {
        const st = Number(body.punch_state);
        if (!Number.isInteger(st) || st < 0 || st > 63 || st === 255) {
          res.status(400).json({ error: 'کد وضعیت تردد نامعتبر است.' });
          return;
        }
        target.punch_state = st;
      }
    }
    target.source = 'manual';
    saveDatabase(db);
    res.json({ ok: true, log: target, message: 'تردد با موفقیت ویرایش شد.' });
  });

  app.delete('/api/logs/:id', (req, res) => {
    const id = Number(req.params.id);
    const idx = db.logs.findIndex((l) => l.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'رکورد تردد یافت نشد.' });
      return;
    }
    db.logs.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true, message: 'رکورد تردد حذف شد.' });
  });

  app.post('/api/import-file', (req, res) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content.trim()) {
      res.status(400).json({ error: 'محتوای فایل خالی است.' });
      return;
    }
    const parsed = parseUsbAttlog(content);
    let addedLogs = 0;
    let addedEmployees = 0;
    const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
    const defaultGroup = db.groups[0];

    for (const row of parsed) {
      if (!db.employees.some((e) => e.emp_id === row.emp_id)) {
        db.employees.push({
          emp_id: row.emp_id,
          name: `پرسنل ${row.emp_id}`,
          role_title: 'پرسنل دستگاه',
          phone: '',
          department: defaultGroup?.name || 'عمومی',
          group_id: defaultGroup?.id || 0,
          shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
          photo_url: '',
          active: true,
          hire_date: row.punch_date,
        });
        addedEmployees++;
      }
      const key = `${row.emp_id}|${row.punch_datetime}`;
      const existing = existingLogMap.get(key);
      if (!existing) {
        const entry = {
          id: db.nextLogId++,
          emp_id: row.emp_id,
          punch_date: row.punch_date,
          punch_time: row.punch_time,
          punch_datetime: row.punch_datetime,
          source: 'usb' as const,
          verify_type: row.verify_type,
          punch_state: row.punch_state,
          work_code: row.work_code,
        };
        existingLogMap.set(key, entry);
        db.logs.push(entry);
        addedLogs++;
      } else {
        if (existing.verify_type === undefined && row.verify_type !== undefined) {
          existing.verify_type = row.verify_type;
        }
        if ((existing.punch_state === undefined || existing.punch_state === 255) && row.punch_state !== undefined && row.punch_state !== 255) {
          existing.punch_state = row.punch_state;
        } else if (existing.punch_state === 255) {
          existing.punch_state = undefined;
        }
        if (existing.work_code === undefined && row.work_code !== undefined) {
          existing.work_code = row.work_code;
        }
      }
    }
    saveDatabase(db);
    const allDates = db.logs.map((l) => l.punch_date).sort();
    const dateSpan =
      allDates.length > 0
        ? ` | بازه ترددها: ${gregorianToJalali(allDates[0])} تا ${gregorianToJalali(allDates[allDates.length - 1])}`
        : '';
    res.json({
      ok: true,
      addedLogs,
      addedEmployees,
      parsedCount: parsed.length,
      minDate: allDates[0] || '',
      maxDate: allDates[allDates.length - 1] || '',
      message: `${addedLogs} تردد جدید و ${addedEmployees} پرسنل جدید از فایل وارد شد${dateSpan}`,
    });
  });

  // Binary ZKTeco backupdata.dat import (ZK format 1.0.0.0 -> tar.gz -> ZKDB.db)
  app.post('/api/import-backup', (req, res) => {
    try {
      const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';
      const includeDeleted = Boolean(req.body?.includeDeleted);
      if (!contentBase64) {
        res.status(400).json({ error: 'فایل بکاپ خالی است.' });
        return;
      }

      const buf = Buffer.from(contentBase64, 'base64');
      const parsed = parseZkBackupFile(buf);
      const selectedLogs = includeDeleted
        ? [...parsed.liveLogs, ...parsed.deletedLogs]
        : parsed.liveLogs;

      const defaultGroup = db.groups[0];
      const existingLogMap = new Map(db.logs.map((l) => [`${l.emp_id}|${l.punch_datetime}`, l]));
      let addedUsers = 0;
      let addedLogs = 0;

      for (const u of parsed.users) {
        const existingEmp = db.employees.find((e) => e.emp_id === u.userId);
        if (existingEmp) {
          if (u.name && !u.name.startsWith('پرسنل ') && isPlaceholderEmpName(existingEmp.name, existingEmp.emp_id)) {
            existingEmp.name = u.name;
          }
        } else {
          db.employees.push({
            emp_id: u.userId,
            name: u.name,
            role_title: 'پرسنل دستگاه',
            phone: '',
            department: defaultGroup?.name || 'عمومی',
            group_id: defaultGroup?.id || 0,
            shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
            photo_url: '',
            active: true,
            hire_date: getLocalTodayIso(),
          });
          addedUsers++;
        }
      }

      for (const l of selectedLogs) {
        if (!db.employees.some((e) => e.emp_id === l.userId)) {
          db.employees.push({
            emp_id: l.userId,
            name: `پرسنل ${l.userId}`,
            role_title: 'پرسنل دستگاه',
            phone: '',
            department: defaultGroup?.name || 'عمومی',
            group_id: defaultGroup?.id || 0,
            shift_id: defaultGroup?.default_shift_id || db.shifts[0]?.id || 0,
            photo_url: '',
            active: true,
            hire_date: l.punchDate,
          });
          addedUsers++;
        }
        const key = `${l.userId}|${l.punchDatetime}`;
        const existing = existingLogMap.get(key);
        if (!existing) {
          const entry = {
            id: db.nextLogId++,
            emp_id: l.userId,
            punch_date: l.punchDate,
            punch_time: l.punchTime,
            punch_datetime: l.punchDatetime,
            source: 'usb' as const,
            verify_type: l.verifyType,
            punch_state: l.punchState,
            work_code: l.workCode,
          };
          existingLogMap.set(key, entry);
          db.logs.push(entry);
          addedLogs++;
        } else {
          if (existing.verify_type === undefined && l.verifyType !== undefined) {
            existing.verify_type = l.verifyType;
          }
          if ((existing.punch_state === undefined || existing.punch_state === 255) && l.punchState !== undefined && l.punchState !== 255) {
            existing.punch_state = l.punchState;
          } else if (existing.punch_state === 255) {
            existing.punch_state = undefined;
          }
          if (existing.work_code === undefined && l.workCode !== undefined) {
            existing.work_code = l.workCode;
          }
        }
      }

      saveDatabase(db);
      const importedDates = selectedLogs.map((l) => l.punchDate).sort();
      const dateSpan =
        importedDates.length > 0
          ? ` | بازه: ${gregorianToJalali(importedDates[0])} تا ${gregorianToJalali(importedDates[importedDates.length - 1])}`
          : '';
      const deletedNote =
        parsed.deletedLogs.length > 0
          ? includeDeleted
            ? ` (شامل ${parsed.deletedLogs.length} رکورد بازیابی‌شده از صفحات حذف‌شده)`
            : ` — همچنین ${parsed.deletedLogs.length} رکورد حذف‌شده در صفحات خالی بکاپ شناسایی شد؛ برای بازیابی آن‌ها تیک بازیابی را فعال کنید.`
          : '';
      const serialNote = parsed.deviceSerial ? `سریال ${parsed.deviceSerial}: ` : '';

      res.json({
        ok: true,
        deviceSerial: parsed.deviceSerial,
        backupTimestamp: parsed.backupTimestamp,
        liveCount: parsed.liveLogs.length,
        deletedCount: parsed.deletedLogs.length,
        addedLogs,
        addedEmployees: addedUsers,
        minDate: importedDates[0] || '',
        maxDate: importedDates[importedDates.length - 1] || '',
        message: `${serialNote}${addedLogs} تردد جدید (زنده: ${parsed.liveLogs.length}) و ${addedUsers} پرسنل جدید وارد شد${dateSpan}${deletedNote}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در پردازش فایل بکاپ دستگاه.';
      res.status(400).json({ error: msg });
    }
  });

  // Real Multi-Sheet RTL Excel Export (.xlsx)
  app.get('/api/export/excel', async (req, res) => {
    try {
      const today = getLocalTodayIso();
      const dateFrom = isValidIsoDate(req.query.date_from)
        ? req.query.date_from
        : addDaysIso(today, -21);
      const dateTo = isValidIsoDate(req.query.date_to) ? req.query.date_to : today;
      const empId = typeof req.query.emp_id === 'string' && req.query.emp_id.trim()
        ? req.query.emp_id.trim()
        : undefined;
      const groupIdParam = req.query.group_id;
      const groupId =
        typeof groupIdParam === 'string' && groupIdParam !== 'all' && groupIdParam !== ''
          ? Number(groupIdParam)
          : 'all';
      const includeInactive = req.query.include_inactive === '1';

      const report = calculateReport(db, {
        dateFrom,
        dateTo,
        empId,
        groupId,
        includeInactive,
        todayIso: today,
      });

      const wb = buildExcelWorkbook(report, db);
      const safeName = empId
        ? `attendance_${empId}_${dateFrom}_to_${dateTo}.xlsx`
        : `attendance_full_${dateFrom}_to_${dateTo}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در تولید فایل اکسل';
      res.status(400).json({ error: msg });
    }
  });

  // ============================================
  // Official Excel Exports (.xlsx) & Minutes of Meetings (صورتجلسات)
  // ============================================
  const nowLocalStamp = (): string => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };

  const ensureMinutesStore = (): MinuteRecord[] => {
    if (!Array.isArray(db.minutes)) db.minutes = [];
    if (!db.minutes_next_num || db.minutes_next_num < 1) db.minutes_next_num = db.minutes.length + 1;
    return db.minutes;
  };

  const isSafeImageDataUrl = (val: unknown, maxChars = 1_800_000): val is string =>
    typeof val === 'string' &&
    val.length <= maxChars &&
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(val);

  const makeFallbackSignatureSvgDataUrl = (name: string): string => {
    const safe = String(name || 'امضا').replace(/[<>&"]/g, '').slice(0, 60);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="80" viewBox="0 0 260 80"><text x="130" y="46" text-anchor="middle" font-family="Tahoma, sans-serif" font-size="22" font-style="italic" fill="#1d4ed8">${safe}</text><path d="M30 64 Q130 72 230 60" stroke="#1d4ed8" stroke-width="1.6" fill="none"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };


  const getMinutesExportFolderCheck = (override?: string) =>
    resolveAndValidateBackupDir(
      typeof override === 'string' && override.trim() ? override.trim() : db.settings.minutes_export_dir || 'data/minutes-files'
    );

  const persistMinuteHtmlBestEffort = (m: MinuteRecord) => {
    try {
      const check = getMinutesExportFolderCheck();
      if (!check.ok) return;
      fs.mkdirSync(check.resolved, { recursive: true });
      const html = buildMinuteHtmlDoc(m, db.settings.company_name || '');
      const fname = `Minutes-${m.doc_number.replace(/[^0-9A-Za-z_-]/g, '_')}.html`;
      fs.writeFileSync(path.join(check.resolved, fname), html, 'utf-8');
    } catch (err) {
      console.warn('Auto-export of minute file skipped:', err instanceof Error ? err.message : err);
    }
  };

  const minutesVisibleTo = (user: StoredUser): MinuteRecord[] => {
    const all = ensureMinutesStore();
    const sorted = [...all].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (user.role !== 'employee') return sorted;
    return sorted.filter(
      (m) =>
        m.created_by_user_id === user.id ||
        m.members.some((mb) => mb.emp_id === user.emp_id || mb.name === user.display_name)
    );
  };

  app.get('/api/minutes/directory', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    res.json({
      employees: db.employees
        .filter((e) => e.active)
        .map((e) => ({ emp_id: e.emp_id, name: e.name, role_title: e.role_title || '' })),
    });
  });

  app.get('/api/minutes', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const folderCheck = getMinutesExportFolderCheck();
    res.json({
      minutes: minutesVisibleTo(user),
      export_folder: db.settings.minutes_export_dir || 'data/minutes-files',
      export_folder_resolved: folderCheck.ok ? folderCheck.resolved : '',
    });
  });

  app.get('/api/my-signature', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    res.json({ signature_data_url: user.signature_data_url || '' });
  });

  app.post('/api/my-signature', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const val = typeof req.body?.signature_data_url === 'string' ? req.body.signature_data_url : '';
    if (val && !isSafeImageDataUrl(val, 900_000)) {
      res.status(400).json({ error: 'فرمت تصویر امضا معتبر نیست یا حجم آن بیش از حد مجاز است.' });
      return;
    }
    user.signature_data_url = val || undefined;
    saveDatabase(db);
    res.json({ ok: true, signature_data_url: user.signature_data_url || '', message: val ? 'امضای شما ذخیره شد و در صورتجلسات استفاده می‌شود.' : 'امضای پیش‌فرض حذف شد.' });
  });

  app.post('/api/minutes/settings/folder', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const raw = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    if (!raw) {
      res.status(400).json({ error: 'مسیر پوشه ذخیره را وارد کنید (مثلاً C:////Users////Documents////صورتجلسات).' });
      return;
    }
    const check = resolveAndValidateBackupDir(raw);
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'مسیر پوشه نامعتبر یا سیستمی است.' });
      return;
    }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      db.settings.minutes_export_dir = raw;
      saveDatabase(db);
      res.json({ ok: true, folder: raw, resolved: check.resolved, message: `پوشه ذخیره صورتجلسات تنظیم شد: ${check.resolved}` });
    } catch (err) {
      res.status(400).json({ error: `امکان ساخت یا دسترسی به این پوشه نیست: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  const sanitizeMinuteMembers = (raw: unknown): MinuteMember[] | null => {
    if (!Array.isArray(raw)) return [];
    const out: MinuteMember[] = [];
    const seen = new Set<string>();
    for (const item of raw.slice(0, 60)) {
      const empId = sanitizeText((item as any)?.emp_id, 32);
      if (!empId || seen.has(empId)) continue;
      seen.add(empId);
      const emp = db.employees.find((e) => e.emp_id === empId);
      // نام و سمت از لیست پرسنل گرفته می‌شود (سمت پرسنل مقدم است مگر کاربر سفارشی وارد کرده باشد)
      const name = emp ? emp.name : sanitizeText((item as any)?.name, 80);
      const roleTitle =
        sanitizeText((item as any)?.role_title, 60) || (emp?.role_title || '');
      if (!name) continue;
      out.push({
        id: `m-${empId}`,
        emp_id: empId,
        name,
        role_title: roleTitle,
        status: 'pending',
      });
    }
    return out;
  };

  const sanitizeMinutePhotos = (raw: unknown): MinutePhoto[] => {
    if (!Array.isArray(raw)) return [];
    const out: MinutePhoto[] = [];
    for (const p of raw.slice(0, 10)) {
      if (isSafeImageDataUrl((p as any)?.data_url, 2_500_000)) {
        out.push({
          id: sanitizeText((p as any)?.id, 40) || `p-${out.length + 1}`,
          name: sanitizeText((p as any)?.name, 120) || `عکس جلسه ${out.length + 1}`,
          data_url: (p as any).data_url,
        });
      }
    }
    return out;
  };

  const sanitizeMinuteActions = (raw: unknown): MinuteActionItem[] => {
    if (!Array.isArray(raw)) return [];
    const out: MinuteActionItem[] = [];
    for (const a of raw.slice(0, 80)) {
      const title = sanitizeText((a as any)?.title, 500);
      if (!title) continue;
      const st = (a as any)?.status;
      out.push({
        id: sanitizeText((a as any)?.id, 40) || `a-${out.length + 1}`,
        title,
        assignee_emp_id: sanitizeText((a as any)?.assignee_emp_id, 32) || undefined,
        assignee_name: sanitizeText((a as any)?.assignee_name, 80) || 'نامشخص',
        due_date: isValidIsoDate((a as any)?.due_date) ? (a as any).due_date : undefined,
        status: st === 'done' || st === 'in_progress' ? st : 'open',
        note: sanitizeText((a as any)?.note, 500) || undefined,
      });
    }
    return out;
  };

  app.post('/api/minutes', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const body = req.body || {};
    const title = sanitizeText(body.title, 200);
    if (!title) { res.status(400).json({ error: 'عنوان صورتجلسه الزامی است.' }); return; }
    const meetingDate = isValidIsoDate(body.meeting_date) ? body.meeting_date : getLocalTodayIso();
    const members = sanitizeMinuteMembers(body.members);
    if (!members || members.length === 0) {
      res.status(400).json({ error: 'حداقل یک عضو (حاضر در جلسه / امضاکننده) از لیست پرسنل انتخاب کنید.' });
      return;
    }
    const status: MinuteStatus = body.status === 'pending_signatures' ? 'pending_signatures' : 'draft';
    const store = ensureMinutesStore();
    const seq = db.minutes_next_num || 1;
    const jYear = gregorianToJalaliParts(
      Number(meetingDate.slice(0, 4)),
      Number(meetingDate.slice(5, 7)),
      Number(meetingDate.slice(8, 10))
    ).jy;
    const nowStamp = nowLocalStamp();
    const rec: MinuteRecord = {
      id: `min-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      doc_number: `${jYear}-${String(seq).padStart(4, '0')}`,
      title,
      meeting_date: meetingDate,
      meeting_time: typeof body.meeting_time === 'string' ? body.meeting_time.slice(0, 5) : '',
      location: sanitizeText(body.location, 200),
      agenda: String(body.agenda || '').slice(0, 10000),
      summary: String(body.summary || '').slice(0, 40000),
      status,
      created_by_user_id: user.id,
      created_by_name: user.display_name,
      created_by_emp_id: user.emp_id || undefined,
      created_at: nowStamp,
      updated_at: nowStamp,
      members,
      action_items: sanitizeMinuteActions(body.action_items),
      photos: sanitizeMinutePhotos(body.photos),
    };
    db.minutes_next_num = seq + 1;
    store.push(rec);
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: `صورتجلسه با شماره ${rec.doc_number} ثبت شد${status === 'pending_signatures' ? ' و برای اعضا جهت تأیید و امضا ارسال شد' : ' (پیش‌نویس)'}.` });
  });

  app.put('/api/minutes/:id', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    if (rec.created_by_user_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'فقط سازنده صورتجلسه یا مدیر سیستم می‌تواند آن را ویرایش کند.' });
      return;
    }
    if (rec.status !== 'draft' && rec.status !== 'rejected') {
      res.status(400).json({ error: 'فقط صورتجلسه‌های پیش‌نویس یا نیازمند اصلاح قابل ویرایش کامل هستند.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === 'string' && body.title.trim()) rec.title = sanitizeText(body.title, 200);
    if (isValidIsoDate(body.meeting_date)) rec.meeting_date = body.meeting_date;
    if (typeof body.meeting_time === 'string') rec.meeting_time = body.meeting_time.slice(0, 5);
    if (typeof body.location === 'string') rec.location = sanitizeText(body.location, 200);
    if (typeof body.agenda === 'string') rec.agenda = body.agenda.slice(0, 10000);
    if (typeof body.summary === 'string') rec.summary = body.summary.slice(0, 40000);
    if (body.members !== undefined) {
      const members = sanitizeMinuteMembers(body.members);
      if (!members || members.length === 0) {
        res.status(400).json({ error: 'حداقل یک عضو برای صورتجلسه انتخاب کنید.' });
        return;
      }
      rec.members = members;
    }
    if (body.action_items !== undefined) rec.action_items = sanitizeMinuteActions(body.action_items);
    if (body.photos !== undefined) rec.photos = sanitizeMinutePhotos(body.photos);
    if (body.submit === true) rec.status = 'pending_signatures';
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: 'صورتجلسه به‌روزرسانی شد.' });
  });

  app.post('/api/minutes/:id/submit', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    if (rec.created_by_user_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'فقط سازنده صورتجلسه می‌تواند آن را برای امضا ارسال کند.' });
      return;
    }
    rec.status = 'pending_signatures';
    rec.members.forEach((mb) => {
      if (mb.status !== 'approved') {
        mb.status = 'pending';
        mb.signed_at = undefined;
        mb.signature_data_url = undefined;
      }
    });
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: 'صورتجلسه برای اعضا جهت تأیید و امضا در کارتابل آن‌ها ارسال شد.' });
  });

  app.post('/api/minutes/:id/sign', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    if (rec.status !== 'pending_signatures') {
      res.status(400).json({ error: 'این صورتجلسه در وضعیت انتظار امضا نیست.' });
      return;
    }
    const idx = rec.members.findIndex(
      (mb) =>
        (user.emp_id && mb.emp_id === user.emp_id) ||
        (!user.emp_id && mb.name === user.display_name)
    );
    if (idx === -1) {
      res.status(403).json({ error: 'شما جزو اعضای امضاکننده این صورتجلسه نیستید.' });
      return;
    }
    const body = req.body || {};
    const decision = body.decision === 'reject' ? 'reject' : 'approve';
    const member = rec.members[idx];
    const customSig = isSafeImageDataUrl(body.signature_data_url, 900_000)
      ? body.signature_data_url
      : '';
    member.status = decision === 'approve' ? 'approved' : 'rejected';
    member.signed_at = nowLocalStamp();
    member.signature_data_url = customSig || user.signature_data_url || makeFallbackSignatureSvgDataUrl(member.name);
    member.comment = sanitizeText(body.comment, 400) || undefined;
    if (customSig && body.save_master_signature === true) {
      user.signature_data_url = customSig;
    }
    if (decision === 'reject') {
      rec.status = 'rejected';
    } else {
      const allApproved = rec.members.every((mb) => mb.status === 'approved');
      if (allApproved) rec.status = 'approved';
    }
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({
      ok: true,
      minute: rec,
      message:
        decision === 'reject'
          ? 'نظر اصلاحی/رد شما ثبت شد و به سازنده صورتجلسه اطلاع داده می‌شود.'
          : rec.status === 'approved'
          ? 'امضای شما ثبت شد — با تأیید همه اعضا صورتجلسه نهایی شد.'
          : 'امضای شما روی صورتجلسه ثبت شد.',
    });
  });

  app.post('/api/minutes/:id/action-status', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    const action = rec.action_items.find((a) => a.id === req.body?.action_id);
    if (!action) { res.status(404).json({ error: 'مورد اقدام یافت نشد.' }); return; }
    const isAssignee = Boolean(user.emp_id && action.assignee_emp_id === user.emp_id);
    if (!isAssignee && rec.created_by_user_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'فقط مسئول اقدام، سازنده صورتجلسه یا مدیر می‌تواند وضعیت اقدام را تغییر دهد.' });
      return;
    }
    const st = req.body?.status;
    action.status = st === 'done' || st === 'in_progress' ? st : 'open';
    if (typeof req.body?.note === 'string') action.note = sanitizeText(req.body.note, 500) || undefined;
    rec.updated_at = nowLocalStamp();
    saveDatabase(db);
    persistMinuteHtmlBestEffort(rec);
    res.json({ ok: true, minute: rec, message: 'وضعیت اقدام به‌روزرسانی شد.' });
  });

  app.delete('/api/minutes/:id', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const list = ensureMinutesStore();
    const idx = list.findIndex((m) => m.id === req.params.id);
    if (idx === -1) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    const rec = list[idx];
    if (rec.created_by_user_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'فقط سازنده یا مدیر می‌تواند حذف کند.' });
      return;
    }
    list.splice(idx, 1);
    saveDatabase(db);
    res.json({ ok: true, message: 'صورتجلسه حذف شد.' });
  });

  app.post('/api/minutes/:id/export-file', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    const folderOverride = typeof req.body?.folder === 'string' ? req.body.folder : undefined;
    const check = getMinutesExportFolderCheck(folderOverride);
    if (!check.ok) { res.status(400).json({ error: check.error || 'مسیر پوشه معتبر نیست.' }); return; }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const fname = `Minutes-${rec.doc_number.replace(/[^0-9A-Za-z_-]/g, '_')}.html`;
      const fullPath = path.join(check.resolved, fname);
      fs.writeFileSync(fullPath, buildMinuteHtmlDoc(rec, db.settings.company_name || ''), 'utf-8');
      res.json({ ok: true, file_path: fullPath, folder: check.resolved, message: `فایل کامل صورتجلسه (همراه عکس و امضاها) در مسیر زیر ذخیره شد:\n${fullPath}` });
    } catch (err) {
      res.status(400).json({ error: `ذخیره فایل ناموفق بود: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.get('/api/minutes/:id/download', (req, res) => {
    const user = getSessionUser(req);
    if (!user) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
    const rec = ensureMinutesStore().find((m) => m.id === req.params.id);
    if (!rec) { res.status(404).json({ error: 'صورتجلسه یافت نشد.' }); return; }
    const asciiNum = rec.doc_number.replace(/[^0-9A-Za-z_-]/g, '_');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Minutes-${asciiNum}.html"`);
    res.send(buildMinuteHtmlDoc(rec, db.settings.company_name || ''));
  });

  // Official Excel exports (.xlsx) replacing CSV
  app.get('/api/export/office-requests.xlsx', async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
      const allReqs = Array.isArray(db.office_requests) ? db.office_requests : [];
      const visible = filterOfficeRequestsForUser(
        toPublicUser(sessionUser),
        allReqs,
        db.settings.request_routing,
        { personalOnly: req.query.scope === 'mine' }
      );
      const idsParam = typeof req.query.ids === 'string' ? req.query.ids : '';
      const idSet = idsParam ? new Set(idsParam.split(',').map((x) => Number(x)).filter((n) => Number.isFinite(n))) : null;
      const filtered = visible
        .filter((r) => !idSet || idSet.has(r.id))
        .sort((a, b) => b.id - a.id);
      const wb = await buildOfficeRequestsListWorkbook(filtered, db.settings.company_name || '');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="office-requests-official.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در ساخت فایل اکسل' });
    }
  });

  app.get('/api/export/leave-requests.xlsx', async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
      const allReqs = Array.isArray(db.leave_requests) ? db.leave_requests : [];
      const visible = filterRequestsForUser(toPublicUser(sessionUser), allReqs);
      const idsParam = typeof req.query.ids === 'string' ? req.query.ids : '';
      const idSet = idsParam ? new Set(idsParam.split(',').map((x) => Number(x)).filter((n) => Number.isFinite(n))) : null;
      const filtered = visible.filter((r) => !idSet || idSet.has(r.id)).sort((a, b) => b.id - a.id);
      const wb = await buildLeaveRequestsListWorkbook(filtered, db.settings.company_name || '');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="leave-requests-official.xlsx"');
      await wb.xlsx.write(res);
      res.end();
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در ساخت فایل اکسل' });
    }
  });

  app.get('/api/export/request-slip.xlsx', async (req, res) => {
    try {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) { res.status(401).json({ error: 'نشست معتبر نیست.' }); return; }
      const kind = req.query.kind === 'office' ? 'office' : 'leave';
      const id = Number(req.query.id);
      if (kind === 'leave') {
        const all = Array.isArray(db.leave_requests) ? db.leave_requests : [];
        const r = all.find((x) => x.id === id);
        if (!r) { res.status(404).json({ error: 'درخواست یافت نشد.' }); return; }
        const visible = filterRequestsForUser(toPublicUser(sessionUser), all).some((x) => x.id === id);
        if (!visible && r.emp_id !== sessionUser.emp_id && sessionUser.role !== 'admin') {
          res.status(403).json({ error: 'دسترسی به این درخواست ندارید.' });
          return;
        }
        const wb = await buildOfficialSlipWorkbook({ kind: 'leave', request: r }, db.settings.company_name || '');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="official-leave-${id}.xlsx"`);
        await wb.xlsx.write(res);
        res.end();
      } else {
        const all = Array.isArray(db.office_requests) ? db.office_requests : [];
        const r = all.find((x) => x.id === id);
        if (!r) { res.status(404).json({ error: 'درخواست یافت نشد.' }); return; }
        const visible = filterOfficeRequestsForUser(
          toPublicUser(sessionUser),
          all,
          db.settings.request_routing,
          { personalOnly: false }
        ).some((x) => x.id === id);
        if (!visible && r.emp_id !== sessionUser.emp_id && sessionUser.role !== 'admin') {
          res.status(403).json({ error: 'دسترسی به این درخواست ندارید.' });
          return;
        }
        const wb = await buildOfficialSlipWorkbook({ kind: 'office', request: r }, db.settings.company_name || '');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="official-office-${id}.xlsx"`);
        await wb.xlsx.write(res);
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در ساخت فایل اکسل' });
    }
  });

  // Full application source ZIP download
  app.get('/api/export/project-zip', (_req, res) => {
    const allowedRootFiles = [
      'index.html',
      'metadata.json',
      'package.json',
      'server.ts',
      'tsconfig.json',
      'vite.config.ts',
      '.env.example',
      '.gitignore',
      'README.md',
      'ELECTRON_SETUP.md',
      'electron-builder.json',
    ];

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="st-face-130-attendance-v${APP_VERSION}.zip"`
    );

    const archive = new ZipArchive({ zlib: { level: 9 } });

    archive.on('error', (err) => {
      console.error('ZIP archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'خطا در ساخت فایل فشرده برنامه' });
      } else {
        res.end();
      }
    });

    archive.pipe(res);

    const rootFolder = 'st-face-130-attendance';
    for (const fileName of allowedRootFiles) {
      const fullPath = path.join(__dirname, fileName);
      if (fs.existsSync(fullPath) && fs.lstatSync(fullPath).isFile()) {
        archive.file(fullPath, { name: `${rootFolder}/${fileName}` });
      }
    }

    const addSafeDirectory = (dirPath: string, zipPrefix: string) => {
      if (!fs.existsSync(dirPath)) return;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        const absPath = path.join(dirPath, entry.name);
        const relZipPath = `${zipPrefix}/${entry.name}`;
        if (entry.isDirectory()) {
          addSafeDirectory(absPath, relZipPath);
        } else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
          archive.file(absPath, { name: relZipPath });
        }
      }
    };

    addSafeDirectory(path.join(__dirname, 'src'), `${rootFolder}/src`);
    addSafeDirectory(path.join(__dirname, 'electron'), `${rootFolder}/electron`);

    archive.finalize().catch((err) => {
      console.error('ZIP finalize error:', err);
      res.end();
    });
  });

  // ============================================
  // Backup Folder Configuration & Full Backups
  // ============================================
  app.get('/api/backups', (_req, res) => {
    res.json(getBackupStatusPayload(db));
  });

  app.post('/api/backups/config', (req, res) => {
    const rawDir = typeof req.body?.backup_dir === 'string' ? req.body.backup_dir : '';
    const autoEnabled = Boolean(req.body?.auto_backup_enabled);
    const rawInterval = Number(toEnglishDigits(String(req.body?.auto_backup_interval_mins ?? 20)));
    const autoIntervalMins =
      Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 1440
        ? Math.round(rawInterval)
        : 20;
    const check = resolveAndValidateBackupDir(rawDir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'مسیر پوشه پشتیبان نامعتبر است.' });
      return;
    }
    try {
      fs.mkdirSync(check.resolved, { recursive: true });
      const probe = path.join(check.resolved, `.write_probe_${Date.now()}`);
      fs.writeFileSync(probe, 'ok', 'utf-8');
      fs.unlinkSync(probe);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `امکان ایجاد یا نوشتن در پوشه انتخاب‌شده وجود ندارد: ${err.message}`
          : 'امکان ایجاد یا نوشتن در پوشه انتخاب‌شده وجود ندارد.';
      res.status(400).json({ error: msg });
      return;
    }
    db.settings.backup_dir = check.configured;
    db.settings.auto_backup_enabled = autoEnabled;
    db.settings.auto_backup_interval_mins = autoIntervalMins;
    saveDatabase(db);
    const status = getBackupStatusPayload(db);
    res.json({
      ok: true,
      message: `پوشه پشتیبان با موفقیت ذخیره و بررسی شد (${status.resolved_dir})${
        autoEnabled ? ` — ذخیره خودکار هر ${toPersianDigits(autoIntervalMins)} دقیقه فعال است.` : ''
      }`,
      ...status,
    });
  });

  app.post('/api/backups/create', async (_req, res) => {
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'مسیر پوشه پشتیبان نامعتبر است.' });
      return;
    }
    try {
      const created = await createFullBackupZip(check.resolved, 'full');
      const status = getBackupStatusPayload(db);
      res.json({
        ok: true,
        filename: created.filename,
        sizeBytes: created.sizeBytes,
        message: `پشتیبان کامل با نام ${created.filename} ذخیره شد.`,
        status,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ایجاد فایل پشتیبان';
      res.status(500).json({ error: msg });
    }
  });

  const resolveSafeBackupFile = (filename: string, allowArchive = false): string | null => {
    const valid = BACKUP_FILE_RE.test(filename) || (allowArchive && ARCHIVE_FILE_RE.test(filename));
    if (!valid) return null;
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) return null;
    const abs = path.resolve(check.resolved, filename);
    if (path.dirname(abs) !== check.resolved) return null;
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) return null;
    return abs;
  };

  app.get('/api/backups/year-stats', (_req, res) => {
    res.json(buildStorageStatsPayload());
  });

  app.post('/api/backups/archive-year', async (req, res) => {
    const jalaliYear = Number(req.body?.jalaliYear);
    const pruneActive = Boolean(req.body?.pruneActive);
    if (!Number.isInteger(jalaliYear) || jalaliYear < 1380 || jalaliYear > 1450) {
      res.status(400).json({ error: 'سال شمسی انتخاب‌شده معتبر نیست.' });
      return;
    }
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'مسیر پوشه پشتیبان نامعتبر است.' });
      return;
    }
    try {
      const { dateFrom, dateTo } = getJalaliYearBoundsIso(jalaliYear);
      const matchingLogs = db.logs.filter((l) => l.punch_date >= dateFrom && l.punch_date <= dateTo);
      const matchingLeaves = db.leaves.filter((lv) => lv.date_from >= dateFrom && lv.date_to <= dateTo);
      if (matchingLogs.length === 0 && matchingLeaves.length === 0) {
        res.status(400).json({ error: `برای سال ${toPersianDigits(jalaliYear)} تردد یا مرخصی ثبت‌شده‌ای وجود ندارد.` });
        return;
      }
      if (pruneActive) {
        // Always take a safety snapshot before removing archived records from the active DB
        await createFullBackupZip(check.resolved, 'pre_archive');
      }
      const created = await createYearArchiveZip(check.resolved, jalaliYear);
      let prunedLogs = 0;
      let prunedLeaves = 0;
      if (pruneActive) {
        const prevLogs = db.logs.length;
        const prevLeaves = db.leaves.length;
        db.logs = db.logs.filter((l) => l.punch_date < dateFrom || l.punch_date > dateTo);
        db.leaves = db.leaves.filter((lv) => !(lv.date_from >= dateFrom && lv.date_to <= dateTo));
        prunedLogs = prevLogs - db.logs.length;
        prunedLeaves = prevLeaves - db.leaves.length;
        saveDatabase(db);
      }
      res.json({
        ok: true,
        filename: created.filename,
        sizeBytes: created.sizeBytes,
        archivedLogs: created.archivedLogs,
        archivedLeaves: created.archivedLeaves,
        prunedLogs,
        prunedLeaves,
        message: pruneActive
          ? `آرشیو سال ${toPersianDigits(jalaliYear)} با موفقیت ذخیره شد (${created.filename}) و ${toPersianDigits(prunedLogs)} تردد و ${toPersianDigits(prunedLeaves)} مرخصی از پایگاه فعال سبک‌سازی شد.`
          : `کپی آرشیو سال ${toPersianDigits(jalaliYear)} با موفقیت ذخیره شد (${created.filename}).`,
        stats: buildStorageStatsPayload(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ایجاد آرشیو سالانه';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/backups/restore-archive/:filename', async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!ARCHIVE_FILE_RE.test(filename)) {
      res.status(400).json({ error: 'نام فایل آرشیو نامعتبر است.' });
      return;
    }
    const abs = resolveSafeBackupFile(filename, true);
    if (!abs) {
      res.status(404).json({ error: 'فایل آرشیو یافت نشد.' });
      return;
    }
    try {
      const zipBuf = fs.readFileSync(abs);
      const dataBuf = readEntryFromZip(zipBuf, 'year-data.json');
      if (!dataBuf) {
        res.status(400).json({ error: 'فایل year-data.json داخل این آرشیو یافت نشد.' });
        return;
      }
      const yearData = JSON.parse(dataBuf.toString('utf-8')) as {
        jalaliYear?: number;
        logs?: AppDatabase['logs'];
        leaves?: AppDatabase['leaves'];
        holidays?: AppDatabase['holidays'];
      };
      const existingLogKeys = new Set(db.logs.map((l) => `${l.emp_id}|${l.punch_date}|${l.punch_time}`));
      let addedLogs = 0;
      for (const l of Array.isArray(yearData.logs) ? yearData.logs : []) {
        const key = `${l.emp_id}|${l.punch_date}|${l.punch_time}`;
        if (existingLogKeys.has(key)) continue;
        existingLogKeys.add(key);
        db.logs.push({ ...l, id: db.nextLogId++ });
        addedLogs += 1;
      }
      const existingLeaveKeys = new Set(
        db.leaves.map((lv) => `${lv.emp_id}|${lv.date_from}|${lv.date_to}|${lv.leave_type}|${lv.hours}`)
      );
      let addedLeaves = 0;
      for (const lv of Array.isArray(yearData.leaves) ? yearData.leaves : []) {
        const key = `${lv.emp_id}|${lv.date_from}|${lv.date_to}|${lv.leave_type}|${lv.hours}`;
        if (existingLeaveKeys.has(key)) continue;
        existingLeaveKeys.add(key);
        db.leaves.push({ ...lv, id: db.nextLeaveId++ });
        addedLeaves += 1;
      }
      const existingHolidays = new Set(db.holidays.map((h) => h.h_date));
      let addedHolidays = 0;
      for (const h of Array.isArray(yearData.holidays) ? yearData.holidays : []) {
        if (!h?.h_date || existingHolidays.has(h.h_date)) continue;
        existingHolidays.add(h.h_date);
        db.holidays.push(h);
        addedHolidays += 1;
      }
      saveDatabase(db);
      res.json({
        ok: true,
        addedLogs,
        addedLeaves,
        addedHolidays,
        message: `آرشیو «${filename}» با موفقیت در برنامه ادغام شد: ${toPersianDigits(addedLogs)} تردد، ${toPersianDigits(addedLeaves)} مرخصی و ${toPersianDigits(addedHolidays)} تعطیلی افزوده شد.`,
        stats: buildStorageStatsPayload(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در بازگردانی آرشیو سالانه';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/backups/download/:filename', (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ''), true);
    if (!abs) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(abs)}"`);
    fs.createReadStream(abs).pipe(res);
  });

  app.post('/api/backups/restore/:filename', async (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ''));
    if (!abs) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    try {
      const zipBuf = fs.readFileSync(abs);
      const dbBuf = readEntryFromZip(zipBuf, 'attendance-db.json');
      if (!dbBuf) {
        res.status(400).json({ error: 'فایل attendance-db.json داخل این بکاپ یافت نشد.' });
        return;
      }
      const parsed = JSON.parse(dbBuf.toString('utf-8')) as AppDatabase;
      if (!parsed || !Array.isArray(parsed.employees) || !Array.isArray(parsed.shifts)) {
        res.status(400).json({ error: 'ساختار فایل پشتیبان نامعتبر است.' });
        return;
      }
      // Keep an automatic safety snapshot before restoring
      const check = resolveAndValidateBackupDir(db.settings.backup_dir);
      if (check.ok) {
        await createFullBackupZip(check.resolved, 'pre_restore').catch(() => undefined);
      }
      const preservedBackupDir = db.settings.backup_dir;
      const preservedAutoBackup = db.settings.auto_backup_enabled;
      const preservedUsers = Array.isArray(db.users) ? db.users : [];
      const preservedNextUserId = db.nextUserId;
      parsed.settings = {
        ...parsed.settings,
        backup_dir: preservedBackupDir ?? parsed.settings.backup_dir,
        auto_backup_enabled: preservedAutoBackup ?? parsed.settings.auto_backup_enabled,
      };
      if (!Array.isArray(parsed.schedule_overrides)) parsed.schedule_overrides = [];
      if (!Array.isArray(parsed.messenger_logs)) parsed.messenger_logs = [];
      // Never wipe current login accounts when restoring an older backup
      if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
        parsed.users = preservedUsers;
        parsed.nextUserId = preservedNextUserId;
      }
      if (!parsed.nextUserId) {
        parsed.nextUserId = parsed.users.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      }
      db = parsed;
      saveDatabase(db);
      res.json({
        ok: true,
        message: `اطلاعات سامانه از بکاپ ${path.basename(abs)} با موفقیت بازیابی شد (یک نسخه ایمنی قبل از بازیابی نیز ذخیره گردید).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در بازیابی فایل پشتیبان';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/backups/:filename', (req, res) => {
    const abs = resolveSafeBackupFile(String(req.params.filename || ''), true);
    if (!abs) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    try {
      fs.unlinkSync(abs);
      res.json({ ok: true, message: 'فایل پشتیبان یا آرشیو حذف شد.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در حذف فایل پشتیبان';
      res.status(500).json({ error: msg });
    }
  });

  // Safe Save & Exit endpoint (flushes database atomically; creates backup snapshot for admins if enabled)
  app.post('/api/system/save-and-exit', async (req, res) => {
    const user = getSessionUser(req);
    if (!user || user.role !== 'admin') {
      res.status(403).json({ error: 'عملیات ذخیره و خروج امن سیستم فقط برای مدیر سیستم (ادمین) مجاز است.' });
      return;
    }
    try {
      saveDatabase(db);
      let backupFilename: string | undefined;
      const shouldBackup =
        Boolean(req.body?.createBackup) &&
        Boolean(userHasPerm(user, 'manage_settings'));
      if (shouldBackup || (userHasPerm(user, 'manage_settings') && db.settings.auto_backup_enabled)) {
        const check = resolveAndValidateBackupDir(db.settings.backup_dir);
        if (check.ok) {
          try {
            const created = await createFullBackupZip(check.resolved, 'exit');
            backupFilename = created.filename;
          } catch {
            // Best-effort backup; primary DB is already safely flushed
          }
        }
      }
      res.json({
        ok: true,
        savedAt: new Date().toISOString(),
        appVersion: APP_VERSION,
        ...(backupFilename ? { backupFilename } : {}),
        message: backupFilename
          ? `تمام اطلاعات ذخیره و یک نسخه پشتیبان (${backupFilename}) ایجاد شد.`
          : 'تمام اطلاعات با موفقیت در پایگاه داده ذخیره شد.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ذخیره‌سازی نهایی اطلاعات';
      res.status(500).json({ error: msg });
    }
  });

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8 still injects /@vite/client and opens ws://localhost:24678 even when ws: false.
    // Provide the exact client API surface without a WebSocket connection when HMR is disabled.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(
        `const styleMap = new Map();
export function updateStyle(id, content) {
  let style = styleMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    styleMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = styleMap.get(id);
  if (style) {
    style.remove();
    styleMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const [pathname, search] = url.split('?');
  return pathname + '?' + queryToInject + (search ? '&' + search : '');
}
export class ErrorOverlay {}
`
      );
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Attendance server running on http://localhost:${PORT}`);
  });

  // Continuous background device sync loop (uses configured auto_sync_minutes; supports 0.5 min = 30s)
  const syncTimer = setInterval(() => {
    if (deviceSyncInProgress) return;
    const ip = (db.settings.device_ip || '').trim();
    if (!ip) return;
    const mins = Math.max(0.5, Math.min(120, Number(db.settings.auto_sync_minutes) || 1));
    if (Date.now() - lastDeviceSyncAttemptMs < mins * 60_000) return;
    performDeviceSync('auto').catch((err) => {
      console.warn('Auto sync error:', err);
    });
  }, 15_000);
  syncTimer.unref?.();

  // Periodic automatic backup scheduler (defaults to every 20 minutes into configured backup folder)
  let autoBackupInProgress = false;
  const backupTimer = setInterval(async () => {
    if (autoBackupInProgress || !db.settings.auto_backup_enabled) return;
    const intervalMins = Math.max(5, Math.min(1440, Number(db.settings.auto_backup_interval_mins) || 20));
    if (Date.now() - lastAutoBackupMs < intervalMins * 60_000) return;
    const check = resolveAndValidateBackupDir(db.settings.backup_dir);
    if (!check.ok) return;
    autoBackupInProgress = true;
    lastAutoBackupMs = Date.now();
    try {
      const created = await createFullBackupZip(check.resolved, 'auto');
      pruneOldAutoBackups(check.resolved, 72);
      db.settings.last_auto_backup_at = new Date().toISOString();
      db.settings.last_auto_backup_file = created.filename;
      saveDatabase(db);
    } catch (err) {
      console.warn('Scheduled auto-backup failed:', err);
    } finally {
      autoBackupInProgress = false;
    }
  }, 60_000);
  backupTimer.unref?.();
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
