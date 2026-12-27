import { calculateReport, formatDurationFa } from './attendance';
import {
  JALALI_MONTH_NAMES,
  gregorianToJalaliParts,
  jalaliToGregorian,
  toPersianDigits,
} from './jalali';
import {
  DEFAULT_LEAVE_HOURS_PER_DAY,
  countInclusiveDays,
  extractMissionHoursFromNote,
  formatDaysAndHoursFa,
  inferLeaveSubtype,
} from './leave-requests';
import {
  AppDatabase,
  Employee,
  EmployeeMonthlyAnalyticsPoint,
  EmployeeYearlyAnalytics,
  LeaveRecord,
  LeaveRequestQuotaSummary,
  StatusDistributionItem,
} from './types';

function clockToMins(hhmm: string): number | null {
  if (!hhmm || !/^\d{2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function minsToClock(totalMins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildEmployeeYearlyAnalytics(
  db: AppDatabase,
  employee: Employee,
  todayIso: string,
  quota: LeaveRequestQuotaSummary
): EmployeeYearlyAnalytics {
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const todayJalali = gregorianToJalaliParts(ty, tm, td);
  const jy = todayJalali.jy;
  const yearStartIso = jalaliToGregorian(`${jy}/01/01`);
  const dateTo = todayIso >= yearStartIso ? todayIso : yearStartIso;

  const empLogs = db.logs.filter((l) => l.emp_id === employee.emp_id);
  const empLeaves = db.leaves.filter((lv) => lv.emp_id === employee.emp_id);

  const report = calculateReport(
    {
      ...db,
      employees: [employee],
      logs: empLogs,
      leaves: empLeaves,
    },
    {
      dateFrom: yearStartIso,
      dateTo,
      empId: employee.emp_id,
      includeInactive: true,
      todayIso,
    }
  );

  const monthlyMap = new Map<number, EmployeeMonthlyAnalyticsPoint>();
  for (let m = 1; m <= 12; m++) {
    monthlyMap.set(m, {
      month: m,
      monthName: JALALI_MONTH_NAMES[m - 1],
      presentDays: 0,
      absentDays: 0,
      incompleteDays: 0,
      workedHours: 0,
      overtimeHours: 0,
      lateEarlyMins: 0,
      earnedLeaveDays: 0,
      sickLeaveDays: 0,
      missionDays: 0,
      missionHours: 0,
    });
  }

  let totalPresentDays = 0;
  let totalOnTimeDays = 0;
  let totalAbsentDays = 0;
  let totalIncompleteDays = 0;
  let totalWorkedMins = 0;
  let totalExpectedMins = 0;
  let totalOvertimeMins = 0;
  let totalLateMins = 0;
  let totalEarlyMins = 0;
  let inSum = 0;
  let inCount = 0;
  let outSum = 0;
  let outCount = 0;

  const statusCounts = new Map<string, number>();

  for (const row of report.daily) {
    const [ry, rm, rd] = row.date.split('-').map(Number);
    const { jm } = gregorianToJalaliParts(ry, rm, rd);
    const bucket = monthlyMap.get(jm);

    statusCounts.set(row.status, (statusCounts.get(row.status) || 0) + 1);

    if (row.status === 'عادی' || row.status === 'تأخیر/تعجیل' || row.status === 'تعطیل‌کاری') {
      totalPresentDays += 1;
      if (bucket) bucket.presentDays += 1;
      if (row.status === 'عادی' && row.late_mins === 0 && row.early_mins === 0) {
        totalOnTimeDays += 1;
      }
    } else if (row.status === 'غیبت') {
      totalAbsentDays += 1;
      if (bucket) bucket.absentDays += 1;
    } else if (row.status === 'تردد ناقص') {
      totalIncompleteDays += 1;
      if (bucket) bucket.incompleteDays += 1;
    }

    totalWorkedMins += row.worked_mins || 0;
    totalExpectedMins += row.expected_mins || 0;
    totalOvertimeMins += row.overtime_mins || 0;
    totalLateMins += row.late_mins || 0;
    totalEarlyMins += row.early_mins || 0;

    if (bucket) {
      bucket.workedHours = Math.round((bucket.workedHours + (row.worked_mins || 0) / 60) * 10) / 10;
      bucket.overtimeHours = Math.round((bucket.overtimeHours + (row.overtime_mins || 0) / 60) * 10) / 10;
      bucket.lateEarlyMins += (row.late_mins || 0) + (row.early_mins || 0);
    }

    const inM = clockToMins(row.in_time);
    if (inM !== null) {
      inSum += inM;
      inCount += 1;
    }
    const outM = clockToMins(row.out_time);
    if (outM !== null) {
      outSum += outM;
      outCount += 1;
    }
  }

  const hpd = quota.hoursPerDay || DEFAULT_LEAVE_HOURS_PER_DAY;
  for (const lv of empLeaves as LeaveRecord[]) {
    const [ly, lm, ld] = lv.date_from.split('-').map(Number);
    const j = gregorianToJalaliParts(ly, lm, ld);
    if (j.jy !== jy) continue;
    const bucket = monthlyMap.get(j.jm);
    if (!bucket) continue;

    if (lv.leave_type === 'مأموریت') {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      bucket.missionDays += days;
      const hrs = Number(lv.hours) > 0 ? Number(lv.hours) : extractMissionHoursFromNote(lv.note);
      bucket.missionHours = Math.round((bucket.missionHours + hrs) * 10) / 10;
    } else if (lv.leave_type === 'مرخصی ساعتی') {
      const sub = inferLeaveSubtype(lv);
      const dayEq = (Number(lv.hours) || 0) / hpd;
      if (sub === 'استعلاجی') {
        bucket.sickLeaveDays = Math.round((bucket.sickLeaveDays + dayEq) * 100) / 100;
      } else {
        bucket.earnedLeaveDays = Math.round((bucket.earnedLeaveDays + dayEq) * 100) / 100;
      }
    } else {
      const days = countInclusiveDays(lv.date_from, lv.date_to);
      const sub = inferLeaveSubtype(lv);
      if (sub === 'استعلاجی') {
        bucket.sickLeaveDays += days;
      } else {
        bucket.earnedLeaveDays += days;
      }
    }
  }

  const workedDenom = totalPresentDays + totalAbsentDays + totalIncompleteDays;
  const attendanceRate = workedDenom > 0 ? Math.round((totalPresentDays / workedDenom) * 1000) / 10 : 0;
  const punctualityRate =
    totalPresentDays > 0 ? Math.round((totalOnTimeDays / totalPresentDays) * 1000) / 10 : 0;

  const totalStatusRows = Array.from(statusCounts.values()).reduce((a, b) => a + b, 0);
  const statusBreakdown: StatusDistributionItem[] = Array.from(statusCounts.entries())
    .filter(([st]) => st !== 'تعطیل')
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => ({
      status,
      count,
      percent: totalStatusRows > 0 ? Math.round((count / totalStatusRows) * 1000) / 10 : 0,
    }));

  const monthly = Array.from(monthlyMap.values());

  // Deterministic, readable Persian insights tailored strictly to this employee
  const insights: string[] = [];
  const usedPct =
    quota.totalEarnedDays > 0
      ? Math.round((quota.usedEarnedTotalDays / quota.totalEarnedDays) * 100)
      : 0;
  if (quota.remainingEarnedDays < 0) {
    insights.push(
      `مصرف مرخصی استحقاقی شما (${formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)}) به میزان ${formatDaysAndHoursFa(Math.abs(quota.remainingEarnedDays), hpd)} بیشتر از سهمیه سالانه (${toPersianDigits(quota.totalEarnedDays)} روز) است.`
    );
  } else {
    insights.push(
      `تاکنون ${toPersianDigits(usedPct)}٪ از سهمیه مرخصی استحقاقی سال ${toPersianDigits(jy)} (${formatDaysAndHoursFa(quota.usedEarnedTotalDays, hpd)} از ${toPersianDigits(quota.totalEarnedDays)} روز) مصرف شده و ${formatDaysAndHoursFa(quota.remainingEarnedDays, hpd)} باقی مانده است.`
    );
  }

  if (quota.bonusEarnedDays > 0) {
    insights.push(
      `در سال ${toPersianDigits(jy)} علاوه بر ۳۰ روز سهمیه پایه، ${toPersianDigits(quota.bonusEarnedDays)} روز مرخصی استحقاقی هدیه توسط مدیریت برای شما منظور شده است.`
    );
  }

  if (quota.sickLeaveDays > 0 || quota.sickLeaveHours > 0) {
    insights.push(
      `مجموع مرخصی استعلاجی ثبت‌شده شما ${toPersianDigits(quota.sickLeaveDays)} روز${quota.sickLeaveHours > 0 ? ` و ${toPersianDigits(quota.sickLeaveHours)} ساعت` : ''} است (مرخصی استعلاجی متناسب با طول درمان و مستقل از سهمیه استحقاقی محاسبه می‌شود).`
    );
  }

  if (quota.missionDays > 0 || quota.missionHours > 0) {
    const mParts: string[] = [];
    if (quota.missionFullDays > 0) mParts.push(`${toPersianDigits(quota.missionFullDays)} روز`);
    if (quota.missionTimedHours > 0) mParts.push(`${toPersianDigits(quota.missionTimedHours)} ساعت`);
    insights.push(
      `در سال ${toPersianDigits(jy)} مجموعاً ${toPersianDigits(quota.missionCount)} مأموریت (${mParts.join(' و ') || `${toPersianDigits(quota.missionDays)} روز`}) برای شما ثبت شده است.`
    );
  }

  const peakOt = [...monthly].sort((a, b) => b.overtimeHours - a.overtimeHours)[0];
  if (peakOt && peakOt.overtimeHours > 0) {
    insights.push(
      `بیشترین اضافه‌کاری ثبت‌شده شما در سال جاری مربوط به ماه ${peakOt.monthName} با ${toPersianDigits(peakOt.overtimeHours)} ساعت است.`
    );
  }

  if (totalPresentDays > 0) {
    insights.push(
      `نرخ حضور منظم شما ${toPersianDigits(attendanceRate)}٪ و نرخ خوش‌وقتی (بدون تأخیر و تعجیل) ${toPersianDigits(punctualityRate)}٪ بوده است.`
    );
  }

  if (totalLateMins + totalEarlyMins > 0) {
    insights.push(
      `مجموع تأخیر و تعجیل ثبت‌شده در سال جاری ${formatDurationFa(totalLateMins + totalEarlyMins)} است.`
    );
  }

  if (totalIncompleteDays > 0) {
    insights.push(
      `تعداد ${toPersianDigits(totalIncompleteDays)} روز دارای تردد ناقص ثبت شده است؛ در صورت نیاز با مسئول حضور و غیاب هماهنگ کنید.`
    );
  }

  return {
    jalaliYear: jy,
    totalPresentDays,
    totalOnTimeDays,
    totalAbsentDays,
    totalIncompleteDays,
    totalWorkedMins,
    totalExpectedMins,
    totalOvertimeMins,
    totalLateMins,
    totalEarlyMins,
    attendanceRate,
    punctualityRate,
    avgInTime: inCount > 0 ? minsToClock(inSum / inCount) : '—',
    avgOutTime: outCount > 0 ? minsToClock(outSum / outCount) : '—',
    monthly,
    statusBreakdown,
    insights,
  };
}
