export interface JalaliDate {
  jy: number;
  jm: number;
  jd: number;
}

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

export const PERSIAN_WEEKDAYS = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
] as const;

export const PERSIAN_WEEKDAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function toPersianDigits(input: string | number): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)]);
}

export function toEnglishDigits(input: string): string {
  return String(input)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function gregorianToJalaliParts(gy: number, gm: number, gd: number): JalaliDate {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = days < 186 ? 1 + (days % 31) : 1 + ((days - 186) % 30);
  return { jy, jm, jd };
}

export function jalaliToGregorianParts(
  jy: number,
  jm: number,
  jd: number
): { gy: number; gm: number; gd: number } {
  const jyAdj = jy + 1595;
  let days =
    -355668 +
    365 * jyAdj +
    Math.floor(jyAdj / 33) * 8 +
    Math.floor(((jyAdj % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const isLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const salA = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > salA[gm]; gm++) {
    gd -= salA[gm];
  }
  return { gy, gm, gd };
}

export function gregorianToJalali(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '-';
  const [gy, gm, gd] = isoDate.split('-').map(Number);
  const { jy, jm, jd } = gregorianToJalaliParts(gy, gm, gd);
  return `${String(jy).padStart(4, '0')}/${pad2(jm)}/${pad2(jd)}`;
}

export function jalaliToGregorian(jalaliStr: string): string {
  const clean = toEnglishDigits(jalaliStr).replace(/-/g, '/').trim();
  const match = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) {
    throw new Error('فرمت تاریخ شمسی نامعتبر است.');
  }
  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (!isValidJalali(jy, jm, jd)) {
    throw new Error('تاریخ شمسی وارد شده معتبر نیست.');
  }
  const { gy, gm, gd } = jalaliToGregorianParts(jy, jm, jd);
  return `${String(gy).padStart(4, '0')}-${pad2(gm)}-${pad2(gd)}`;
}

export function isJalaliLeapYear(jy: number): boolean {
  // Verify by round-tripping Esfand 30 through Gregorian conversion
  const { gy, gm, gd } = jalaliToGregorianParts(jy, 12, 30);
  const back = gregorianToJalaliParts(gy, gm, gd);
  return back.jy === jy && back.jm === 12 && back.jd === 30;
}

export function getJalaliMonthDays(jy: number, jm: number): number {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  if (jm === 12) return isJalaliLeapYear(jy) ? 30 : 29;
  return 0;
}

export function isValidJalali(jy: number, jm: number, jd: number): boolean {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false;
  if (jy < 1300 || jy > 1500) return false;
  if (jm < 1 || jm > 12) return false;
  const maxDays = getJalaliMonthDays(jy, jm);
  return jd >= 1 && jd <= maxDays;
}

/**
 * Returns Persian weekday index where 0 = شنبه (Saturday), ..., 5 = پنج‌شنبه, 6 = جمعه (Friday)
 */
export function getPersianWeekdayIndex(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return (utcDay + 1) % 7;
}

export function getPersianWeekdayName(isoDate: string): string {
  return PERSIAN_WEEKDAYS[getPersianWeekdayIndex(isoDate)];
}

export function formatJalaliVerbose(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '-';
  const [gy, gm, gd] = isoDate.split('-').map(Number);
  const { jy, jm, jd } = gregorianToJalaliParts(gy, gm, gd);
  const wd = getPersianWeekdayName(isoDate);
  return `${wd} ${jd} ${JALALI_MONTH_NAMES[jm - 1]} ${jy}`;
}

export function formatJalaliShort(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '-';
  const [gy, gm, gd] = isoDate.split('-').map(Number);
  const { jm, jd } = gregorianToJalaliParts(gy, gm, gd);
  return `${jd} ${JALALI_MONTH_NAMES[jm - 1]}`;
}

export function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86400000);
}

export function getLocalTodayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getJalaliMonthRangeIso(jy: number, jm: number): { from: string; to: string } {
  const days = getJalaliMonthDays(jy, jm);
  return {
    from: jalaliToGregorian(`${jy}/${pad2(jm)}/01`),
    to: jalaliToGregorian(`${jy}/${pad2(jm)}/${pad2(days)}`),
  };
}
