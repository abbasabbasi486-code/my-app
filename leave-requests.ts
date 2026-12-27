import { gregorianToJalaliParts, toPersianDigits } from './jalali';
import {
  LeaveRecord,
  LeaveRequest,
  LeaveRequestQuotaSummary,
  LeaveRequestStatus,
  LeaveSubtype,
  LeaveType,
  PublicUser,
} from './types';

export const DEFAULT_ANNUAL_EARNED_LEAVE_DAYS = 30; // 1 month from 1 Farvardin to end of Jalali year
export const DEFAULT_LEAVE_HOURS_PER_DAY = 8;

export const REQUEST_STATUS_LABELS: Record<LeaveRequestStatus, string> = {
  pending: 'در انتظار تأیید',
  approved: 'تأیید شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
};

export function formatRequestStatusLabel(status: LeaveRequestStatus): string {
  return REQUEST_STATUS_LABELS[status] || status;
}

export function isValidClockTime(value: string | undefined): boolean {
  if (!value) return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function computeHoursBetweenTimes(timeFrom: string, timeTo: string): number | null {
  if (!isValidClockTime(timeFrom) || !isValidClockTime(timeTo)) return null;
  const [fh, fm] = timeFrom.trim().split(':').map(Number);
  const [th, tm] = timeTo.trim().split(':').map(Number);
  const diffMins = th * 60 + tm - (fh * 60 + fm);
  if (diffMins <= 0) return null;
  return Math.round((diffMins / 60) * 2) / 2;
}

export function countInclusiveDays(dateFrom: string, dateTo: string): number {
  const from = Date.parse(`${dateFrom}T00:00:00Z`);
  const to = Date.parse(`${dateTo}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.floor((to - from) / 86_400_000) + 1;
}

export function computeRequestDurationLabel(req: Pick<LeaveRequest, 'leave_type' | 'date_from' | 'date_to' | 'hours' | 'time_from' | 'time_to'>): string {
  if (req.leave_type === 'مرخصی ساعتی') {
    const hrs = Number(req.hours) || 0;
    const base = `${toPersianDigits(Number.isInteger(hrs) ? hrs : hrs.toFixed(1))} ساعت`;
    if (req.time_from && req.time_to) {
      return `${base} (${toPersianDigits(req.time_from)} تا ${toPersianDigits(req.time_to)})`;
    }
    return base;
  }
  const days = countInclusiveDays(req.date_from, req.date_to);
  const base = `${toPersianDigits(days)} روز`;
  if (req.leave_type === 'مأموریت' && req.time_from && req.time_to) {
    return `${base} (${toPersianDigits(req.time_from)} تا ${toPersianDigits(req.time_to)})`;
  }
  return base;
}

export function canUserReviewRequest(
  user: Pick<PublicUser, 'id' | 'role' | 'permissions' | 'approver_group_ids'> | null | undefined,
  request: Pick<LeaveRequest, 'group_id' | 'assigned_approver_user_id'>
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'employee') return false;
  if (!user.permissions?.approve_requests) return false;
  if (request.assigned_approver_user_id) {
    return typeof user.id === 'number' && request.assigned_approver_user_id === user.id;
  }
  const scope = Array.isArray(user.approver_group_ids) ? user.approver_group_ids : [];
  if (scope.length === 0) return true;
  return scope.includes(request.group_id);
}

export function filterRequestsForUser(
  user: Pick<PublicUser, 'id' | 'role' | 'permissions' | 'emp_id' | 'approver_group_ids'> | null | undefined,
  requests: LeaveRequest[]
): LeaveRequest[] {
  if (!user) return [];
  if (user.role === 'admin') return requests;
  if (user.role === 'employee') {
    return user.emp_id ? requests.filter((r) => r.emp_id === user.emp_id) : [];
  }
  if (!user.permissions?.approve_requests) return [];
  return requests.filter(
    (r) =>
      canUserReviewRequest(user, r) ||
      (typeof user.id === 'number' && r.referred_from_user_id === user.id)
  );
}

export function datesOverlap(aFrom: string, aTo: string, bFrom: string, bTo: string): boolean {
  return aFrom <= bTo && bFrom <= aTo;
}

export function hasOverlappingActiveRequest(
  requests: LeaveRequest[],
  candidate: {
    emp_id: string;
    date_from: string;
    date_to: string;
    leave_type: LeaveType;
    time_from?: string;
    time_to?: string;
  }
): LeaveRequest | null {
  for (const r of requests) {
    if (r.emp_id !== candidate.emp_id) continue;
    if (r.status !== 'pending' && r.status !== 'approved') continue;
    if (!datesOverlap(r.date_from, r.date_to, candidate.date_from, candidate.date_to)) continue;
    // Allow two hourly requests on the same day if their clock ranges don't overlap
    if (
      r.leave_type === 'مرخصی ساعتی' &&
      candidate.leave_type === 'مرخصی ساعتی' &&
      r.date_from === candidate.date_from &&
      r.time_from &&
      r.time_to &&
      candidate.time_from &&
      candidate.time_to
    ) {
      const overlapsClock = r.time_from < candidate.time_to && candidate.time_from < r.time_to;
      if (!overlapsClock) continue;
    }
    return r;
  }
  return null;
}

function isoToJalaliYear(isoDate: string): number {
  const [gy, gm, gd] = isoDate.split('-').map(Number);
  if (!gy || !gm || !gd) return 0;
  return gregorianToJalaliParts(gy, gm, gd).jy;
}

export function inferLeaveSubtype(
  record: Pick<LeaveRecord, 'leave_type' | 'leave_subtype' | 'note'> & { reason?: string }
): LeaveSubtype | undefined {
  if (record.leave_type === 'مأموریت') return undefined;
  if (record.leave_subtype === 'استعلاجی' || record.leave_subtype === 'استحقاقی') {
    return record.leave_subtype;
  }
  const text = `${record.note || ''} ${record.reason || ''}`;
  if (/استعلاجی|پزشک|بیمار|درمان|گواهی\s*پزشکی/.test(text)) {
    return 'استعلاجی';
  }
  return 'استحقاقی';
}

export function extractMissionHoursFromNote(note?: string): number {
  if (!note) return 0;
  const match = note.match(/ساعت\s*([01]?\d|2[0-3]):([0-5]\d)\s*تا\s*([01]?\d|2[0-3]):([0-5]\d)/);
  if (!match) return 0;
  const fromMins = Number(match[1]) * 60 + Number(match[2]);
  const toMins = Number(match[3]) * 60 + Number(match[4]);
  const diff = toMins - fromMins;
  if (diff <= 0) return 0;
  return Math.round((diff / 60) * 10) / 10;
}

export function splitDaysToWholeAndHours(
  totalDays: number,
  hoursPerDay = DEFAULT_LEAVE_HOURS_PER_DAY
): { wholeDays: number; hoursPart: number; negative: boolean } {
  const safeHpd = hoursPerDay > 0 ? hoursPerDay : DEFAULT_LEAVE_HOURS_PER_DAY;
  const totalMinutes = Math.round(totalDays * safeHpd * 60);
  const negative = totalMinutes < 0;
  const absMins = Math.abs(totalMinutes);
  const dayMins = Math.round(safeHpd * 60);
  const wholeAbs = Math.floor(absMins / dayMins);
  const remHours = Math.round(((absMins % dayMins) / 60) * 10) / 10;
  return {
    wholeDays: negative ? -wholeAbs : wholeAbs,
    hoursPart: remHours >= safeHpd ? 0 : remHours,
    negative,
  };
}

export function formatDaysAndHoursFa(
  totalDays: number,
  hoursPerDay = DEFAULT_LEAVE_HOURS_PER_DAY
): string {
  const { wholeDays, hoursPart, negative } = splitDaysToWholeAndHours(totalDays, hoursPerDay);
  const absWhole = Math.abs(wholeDays);
  const prefix = negative && (absWhole > 0 || hoursPart > 0) ? '−' : '';
  if (absWhole > 0 && hoursPart > 0) {
    return `${prefix}${toPersianDigits(absWhole)} روز و ${toPersianDigits(hoursPart)} ساعت`;
  }
  if (absWhole > 0) {
    return `${prefix}${toPersianDigits(absWhole)} روز`;
  }
  if (hoursPart > 0) {
    return `${prefix}${toPersianDigits(hoursPart)} ساعت`;
  }
  return '۰ روز';
}

export function getEmployeeBonusLeaveForYear(
  bonusByYear: Record<string, number> | undefined,
  jalaliYear: number
): number {
  if (!bonusByYear || typeof bonusByYear !== 'object') return 0;
  const val = Number(bonusByYear[String(jalaliYear)]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.min(30, Math.round(val * 10) / 10);
}

export interface QuotaOptions {
  baseEarnedDays?: number;
  bonusEarnedDays?: number;
  hoursPerDay?: number;
}

export function summarizeEmployeeQuota(
  empId: string,
  leaves: LeaveRecord[],
  requests: LeaveRequest[],
  todayIso: string,
  options?: QuotaOptions
): LeaveRequestQuotaSummary {
  const jy = isoToJalaliYear(todayIso);
  const baseEarnedDays =
    typeof options?.baseEarnedDays === 'number' && options.baseEarnedDays > 0
      ? Math.round(options.baseEarnedDays * 10) / 10
      : DEFAULT_ANNUAL_EARNED_LEAVE_DAYS;
  const bonusEarnedDays =
    typeof options?.bonusEarnedDays === 'number' && options.bonusEarnedDays > 0
      ? Math.round(options.bonusEarnedDays * 10) / 10
      : 0;
  const hoursPerDay =
    typeof options?.hoursPerDay === 'number' && options.hoursPerDay > 0
      ? options.hoursPerDay
      : DEFAULT_LEAVE_HOURS_PER_DAY;
  const totalEarnedDays = Math.round((baseEarnedDays + bonusEarnedDays) * 100) / 100;

  let dailyLeaveDays = 0;
  let hourlyLeaveHours = 0;
  let usedEarnedDailyDays = 0;
  let usedEarnedHourlyHours = 0;
  let sickLeaveDays = 0;
  let sickLeaveHours = 0;
  let sickLeaveCount = 0;
  let missionDays = 0;
  let missionFullDays = 0;
  let missionTimedHours = 0;
  let missionCount = 0;

  for (const lv of leaves) {
    if (lv.emp_id !== empId) continue;
    const lvYear = isoToJalaliYear(lv.date_from);
    if (lvYear !== jy) continue;

    if (lv.leave_type === 'مأموریت') {
      missionCount += 1;
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      missionDays += days;
      const explicitHours = Number(lv.hours) > 0 ? Number(lv.hours) : extractMissionHoursFromNote(lv.note);
      if (explicitHours > 0) {
        missionTimedHours += explicitHours;
      } else {
        missionFullDays += days;
      }
    } else if (lv.leave_type === 'مرخصی ساعتی') {
      const hrs = Number(lv.hours) || 0;
      hourlyLeaveHours += hrs;
      const subtype = inferLeaveSubtype(lv);
      if (subtype === 'استعلاجی') {
        sickLeaveHours += hrs;
        sickLeaveCount += 1;
      } else {
        usedEarnedHourlyHours += hrs;
      }
    } else {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      dailyLeaveDays += days;
      const subtype = inferLeaveSubtype(lv);
      if (subtype === 'استعلاجی') {
        sickLeaveDays += days;
        sickLeaveCount += 1;
      } else {
        usedEarnedDailyDays += days;
      }
    }
  }

  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let pendingEarnedDays = 0;
  for (const r of requests) {
    if (r.emp_id !== empId) continue;
    const rYear = isoToJalaliYear(r.date_from);
    if (rYear !== jy) continue;
    if (r.status === 'pending') {
      pendingCount += 1;
      if (r.leave_type !== 'مأموریت') {
        const sub = inferLeaveSubtype({ leave_type: r.leave_type, leave_subtype: r.leave_subtype, note: r.reason });
        if (sub !== 'استعلاجی') {
          if (r.leave_type === 'مرخصی ساعتی') {
            pendingEarnedDays += (Number(r.hours) || 0) / hoursPerDay;
          } else {
            pendingEarnedDays += countInclusiveDays(r.date_from, r.date_to);
          }
        }
      }
    } else if (r.status === 'approved') approvedCount += 1;
    else if (r.status === 'rejected') rejectedCount += 1;
  }

  const usedEarnedTotalDays =
    Math.round((usedEarnedDailyDays + usedEarnedHourlyHours / hoursPerDay) * 100) / 100;
  const remainingEarnedDays = Math.round((totalEarnedDays - usedEarnedTotalDays) * 100) / 100;
  const split = splitDaysToWholeAndHours(remainingEarnedDays, hoursPerDay);
  const roundedMissionHours = Math.round(missionTimedHours * 10) / 10;

  return {
    jalaliYear: jy,
    dailyLeaveDays,
    hourlyLeaveHours: Math.round(hourlyLeaveHours * 10) / 10,
    missionDays,
    pendingCount,
    approvedCount,
    rejectedCount,
    hoursPerDay,
    baseEarnedDays,
    bonusEarnedDays,
    totalEarnedDays,
    usedEarnedDailyDays,
    usedEarnedHourlyHours: Math.round(usedEarnedHourlyHours * 10) / 10,
    usedEarnedTotalDays,
    remainingEarnedDays,
    remainingEarnedWholeDays: split.wholeDays,
    remainingEarnedHoursPart: split.hoursPart,
    pendingEarnedDays: Math.round(pendingEarnedDays * 100) / 100,
    sickLeaveDays,
    sickLeaveHours: Math.round(sickLeaveHours * 10) / 10,
    sickLeaveCount,
    missionFullDays,
    missionTimedHours: roundedMissionHours,
    missionHours: roundedMissionHours,
    missionCount,
  };
}

export function computeRequestStats(requests: LeaveRequest[]): {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
} {
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  let cancelled = 0;
  for (const r of requests) {
    if (r.status === 'pending') pending += 1;
    else if (r.status === 'approved') approved += 1;
    else if (r.status === 'rejected') rejected += 1;
    else if (r.status === 'cancelled') cancelled += 1;
  }
  return { total: requests.length, pending, approved, rejected, cancelled };
}

export function validateLeaveRequestInput(input: {
  leave_type?: unknown;
  leave_subtype?: unknown;
  date_from?: unknown;
  date_to?: unknown;
  hours?: unknown;
  time_from?: unknown;
  time_to?: unknown;
  province?: unknown;
  city?: unknown;
  letter_number?: unknown;
  destination?: unknown;
  reason?: unknown;
}): {
  ok: boolean;
  error?: string;
  data?: {
    leave_type: LeaveType;
    leave_subtype?: LeaveSubtype;
    date_from: string;
    date_to: string;
    hours: number;
    time_from?: string;
    time_to?: string;
    province?: string;
    city?: string;
    letter_number?: string;
    destination?: string;
    reason: string;
  };
} {
  const leave_type = input.leave_type;
  if (
    leave_type !== 'مرخصی روزانه' &&
    leave_type !== 'مرخصی ساعتی' &&
    leave_type !== 'مأموریت'
  ) {
    return { ok: false, error: 'نوع درخواست معتبر نیست.' };
  }
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  const date_from = typeof input.date_from === 'string' ? input.date_from.trim() : '';
  const rawDateTo = typeof input.date_to === 'string' ? input.date_to.trim() : '';
  const date_to = leave_type === 'مرخصی ساعتی' ? date_from : rawDateTo || date_from;

  if (!isoRe.test(date_from) || !isoRe.test(date_to)) {
    return { ok: false, error: 'تاریخ شروع و پایان باید معتبر باشد.' };
  }
  if (date_to < date_from) {
    return { ok: false, error: 'تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.' };
  }
  const spanDays = countInclusiveDays(date_from, date_to);
  if (spanDays <= 0 || spanDays > 180) {
    return { ok: false, error: 'بازه درخواست باید بین ۱ تا ۱۸۰ روز باشد.' };
  }

  const time_from = typeof input.time_from === 'string' ? input.time_from.trim() : '';
  const time_to = typeof input.time_to === 'string' ? input.time_to.trim() : '';
  if ((time_from && !isValidClockTime(time_from)) || (time_to && !isValidClockTime(time_to))) {
    return { ok: false, error: 'فرمت ساعت باید به‌صورت HH:MM باشد.' };
  }
  if ((time_from && !time_to) || (!time_from && time_to)) {
    return { ok: false, error: 'ساعت شروع و پایان باید هر دو مشخص شوند.' };
  }

  let hours = 0;
  if (leave_type === 'مرخصی ساعتی') {
    if (time_from && time_to) {
      const computed = computeHoursBetweenTimes(time_from, time_to);
      if (computed === null || computed <= 0 || computed > 12) {
        return { ok: false, error: 'ساعت پایان باید بعد از ساعت شروع (حداکثر ۱۲ ساعت) باشد.' };
      }
      hours = computed;
    } else {
      const parsed = Number(input.hours);
      if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 12) {
        return { ok: false, error: 'مدت مرخصی ساعتی باید بین نیم تا ۱۲ ساعت باشد.' };
      }
      hours = Math.round(parsed * 2) / 2;
    }
  } else if (leave_type === 'مأموریت') {
    if (time_from && time_to) {
      const computed = computeHoursBetweenTimes(time_from, time_to);
      if (computed === null) {
        return { ok: false, error: 'ساعت پایان باید بعد از ساعت شروع باشد.' };
      }
      hours = date_from === date_to ? computed : Math.round(computed * spanDays * 10) / 10;
    } else if (input.hours !== undefined && input.hours !== null && input.hours !== '') {
      const parsed = Number(input.hours);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 720) {
        hours = Math.round(parsed * 10) / 10;
      }
    }
  } else if (time_from && time_to) {
    const computed = computeHoursBetweenTimes(time_from, time_to);
    if (computed === null) {
      return { ok: false, error: 'ساعت پایان باید بعد از ساعت شروع باشد.' };
    }
  }

  const province =
    typeof input.province === 'string' ? input.province.trim().slice(0, 50) : '';
  const city = typeof input.city === 'string' ? input.city.trim().slice(0, 50) : '';
  const letter_number =
    typeof input.letter_number === 'string' ? input.letter_number.trim().slice(0, 60) : '';
  const rawDest =
    typeof input.destination === 'string' ? input.destination.trim().slice(0, 120) : '';
  const locPart = [province, city].filter(Boolean).join(' - ');
  const destination =
    leave_type === 'مأموریت'
      ? rawDest
        ? locPart && !rawDest.includes(locPart)
          ? `${locPart} (${rawDest})`
          : rawDest
        : locPart
      : '';
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 300) : '';

  if (leave_type === 'مأموریت' && !destination && !reason) {
    return { ok: false, error: 'برای درخواست مأموریت، استان/شهرستان، مقصد یا شرح مأموریت الزامی است.' };
  }

  let leave_subtype: LeaveSubtype | undefined;
  if (leave_type !== 'مأموریت') {
    if (input.leave_subtype === 'استعلاجی' || input.leave_subtype === 'استحقاقی') {
      leave_subtype = input.leave_subtype;
    } else {
      leave_subtype = inferLeaveSubtype({ leave_type, note: reason });
    }
  }

  return {
    ok: true,
    data: {
      leave_type,
      ...(leave_subtype ? { leave_subtype } : {}),
      date_from,
      date_to,
      hours,
      ...(time_from && time_to ? { time_from, time_to } : {}),
      ...(leave_type === 'مأموریت' && province ? { province } : {}),
      ...(leave_type === 'مأموریت' && city ? { city } : {}),
      ...(leave_type === 'مأموریت' && letter_number ? { letter_number } : {}),
      ...(leave_type === 'مأموریت' && destination ? { destination } : {}),
      reason,
    },
  };
}
