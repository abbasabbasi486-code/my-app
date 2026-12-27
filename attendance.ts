import {
  addDaysIso,
  diffDaysIso,
  formatJalaliShort,
  getLocalTodayIso,
  getPersianWeekdayIndex,
  getPersianWeekdayName,
  gregorianToJalali,
  toPersianDigits,
} from './jalali';
import {
  AnalyticsSummary,
  AppDatabase,
  DailyHoursTrendPoint,
  DailyReportRow,
  DailyStatus,
  DailyTrendPoint,
  DevicePunchStateMap,
  DeviceStateStat,
  Employee,
  EmployeeRankingRow,
  GroupSummaryRow,
  LeaveBreakdownItem,
  LeaveConflictItem,
  LeaveConflictResult,
  LeaveType,
  MonthlySummaryRow,
  PunchSource,
  ReportFilter,
  ReportResult,
  Shift,
  ShiftScheduleOverride,
  WeekdayStat,
} from './types';

export const DEFAULT_DEVICE_PUNCH_MAP: DevicePunchStateMap = {
  leave_out_codes: [2],
  leave_in_codes: [3],
  mission_out_codes: [4],
  mission_in_codes: [5],
};

export type PunchStateKind = 'in' | 'out' | 'leave_out' | 'leave_in' | 'mission_out' | 'mission_in' | 'other';

export function classifyPunchState(
  punchState?: number,
  stateMap?: DevicePunchStateMap
): { kind: PunchStateKind; label: string } | null {
  if (punchState === undefined || punchState === null || Number.isNaN(punchState) || punchState === 255) {
    // 255 (0xFF) is the ZK firmware sentinel for "no explicit status key recorded", not a real state.
    return null;
  }
  const map = stateMap || DEFAULT_DEVICE_PUNCH_MAP;
  if (map.leave_out_codes.includes(punchState)) {
    return { kind: 'leave_out', label: 'خروج مرخصی' };
  }
  if (map.leave_in_codes.includes(punchState)) {
    return { kind: 'leave_in', label: 'ورود مرخصی' };
  }
  if (map.mission_out_codes.includes(punchState)) {
    return { kind: 'mission_out', label: 'مأموریت/خروج' };
  }
  if (map.mission_in_codes.includes(punchState)) {
    return { kind: 'mission_in', label: 'بازگشت مأموریت' };
  }
  if (punchState === 0) return { kind: 'in', label: 'ورود' };
  if (punchState === 1) return { kind: 'out', label: 'خروج' };
  return { kind: 'other', label: `وضعیت ${punchState}` };
}

export function formatPunchStateFa(
  punchState?: number,
  workCode?: number,
  stateMap?: DevicePunchStateMap
): string {
  const c = classifyPunchState(punchState, stateMap);
  const base = c ? c.label : '';
  if (workCode && workCode > 0) {
    return base ? `${base} (کد ${workCode})` : `کد کار ${workCode}`;
  }
  return base;
}

export const DEFAULT_MESSENGER_TEMPLATE =
  'همکار گرامی {name} (کد {emp_id})\nدر تاریخ {date} وضعیت تردد شما «{status}» ثبت شده است.\nترددهای ثبت‌شده: {punches}\nساعت کاری: {shift}\nلطفاً در صورت فراموشی ثبت ساعت یا داشتن مرخصی/مأموریت، جهت تعیین وضعیت اقدام فرمایید.';

export interface EffectiveShiftResult {
  shift: Shift;
  override?: ShiftScheduleOverride;
}

/**
 * Resolves the active work schedule for a given employee on a specific ISO date.
 * Priority: shift-specific override > group-specific override > global override > base shift.
 * When multiple overrides share the same priority, narrower date range wins, then latest id.
 */
export function resolveEffectiveShift(
  baseShift: Shift,
  emp: Pick<Employee, 'group_id' | 'shift_id'>,
  dateIso: string,
  overrides?: ShiftScheduleOverride[]
): EffectiveShiftResult {
  if (!overrides || overrides.length === 0) {
    return { shift: baseShift };
  }

  const matches = overrides.filter((ov) => {
    if (dateIso < ov.date_from || dateIso > ov.date_to) return false;
    if (ov.scope === 'shift') return ov.target_id === baseShift.id;
    if (ov.scope === 'group') return ov.target_id === emp.group_id;
    return ov.scope === 'all';
  });

  if (matches.length === 0) {
    return { shift: baseShift };
  }

  const priority = (scope: ShiftScheduleOverride['scope']): number =>
    scope === 'shift' ? 3 : scope === 'group' ? 2 : 1;

  matches.sort((a, b) => {
    const pDiff = priority(b.scope) - priority(a.scope);
    if (pDiff !== 0) return pDiff;
    const spanA = diffDaysIso(a.date_from, a.date_to);
    const spanB = diffDaysIso(b.date_from, b.date_to);
    if (spanA !== spanB) return spanA - spanB;
    return b.id - a.id;
  });

  const best = matches[0];
  return {
    override: best,
    shift: {
      id: baseShift.id,
      name: `${baseShift.name}`,
      start_time: best.start_time,
      end_time: best.end_time,
      grace_minutes: best.grace_minutes,
      early_grace_minutes: best.early_grace_minutes ?? baseShift.early_grace_minutes ?? 0,
      min_overtime_minutes: best.min_overtime_minutes,
      break_minutes: best.break_minutes,
      thursday_mode: best.thursday_mode,
      thursday_end_time: best.thursday_end_time,
      friday_off: best.friday_off,
    },
  };
}

export function formatMessengerMessage(
  template: string,
  row: Pick<DailyReportRow, 'name' | 'emp_id' | 'jalali_date' | 'status' | 'all_punches' | 'shift_window'>
): string {
  const safeTemplate = (template || DEFAULT_MESSENGER_TEMPLATE).trim();
  const punchesText =
    row.all_punches && row.all_punches !== '—' ? row.all_punches : 'ثبت نشده';
  return safeTemplate
    .replaceAll('{name}', row.name)
    .replaceAll('{emp_id}', row.emp_id)
    .replaceAll('{date}', row.jalali_date)
    .replaceAll('{status}', row.status)
    .replaceAll('{punches}', punchesText)
    .replaceAll('{shift}', row.shift_window || '—');
}

export function parseTimeToMins(hhmm: string): number {
  const clean = hhmm.trim();
  const parts = clean.split(':');
  if (parts.length < 2) return 0;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatDurationFa(mins: number, emptyText = '—'): string {
  if (!mins || mins <= 0) return emptyText;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  if (h === 0) return `${toPersianDigits(rem)} دقیقه`;
  if (rem === 0) return `${toPersianDigits(h)} ساعت`;
  return `${toPersianDigits(h)}:${toPersianDigits(String(rem).padStart(2, '0'))} ساعت`;
}

export function formatDurationCompact(mins: number): string {
  if (!mins || mins === 0) return '00:00';
  const sign = mins < 0 ? '-' : '';
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const rem = abs % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Deduplicates consecutive punch timestamps within `thresholdMins` (default 2 mins)
 * to prevent accidental double face-scans on ST-Face 130 from corrupting pairs.
 */
export function deduplicatePunches(sortedTimes: string[], thresholdMins = 2): string[] {
  const result: string[] = [];
  for (const t of sortedTimes) {
    const short = t.slice(0, 5);
    if (
      result.length === 0 ||
      parseTimeToMins(short) - parseTimeToMins(result[result.length - 1]) >= thresholdMins
    ) {
      result.push(short);
    }
  }
  return result;
}

export function formatVerifyTypeFa(verifyType?: number, source?: PunchSource): string {
  if (source === 'manual') return 'دستی';
  if (verifyType === undefined || verifyType === null || Number.isNaN(verifyType)) return 'نامشخص';
  if (verifyType === 15) return 'چهره';
  if (verifyType === 1) return 'اثر انگشت';
  if (verifyType === 0) return 'رمز عبور';
  if (verifyType === 2 || verifyType === 3 || verifyType === 4) return 'کارت';
  if (verifyType === 25) return 'کف دست';
  return `کد ${verifyType}`;
}

export interface ParsedUsbLog {
  emp_id: string;
  punch_date: string;
  punch_time: string;
  punch_datetime: string;
  verify_type?: number;
  punch_state?: number;
  work_code?: number;
}

export function parseUsbAttlog(content: string): ParsedUsbLog[] {
  const rows: ParsedUsbLog[] = [];
  const lineRegex =
    /^\s*([^\s,;]+)[,\t;\s]+(\d{4}[-/]\d{1,2}[-/]\d{1,2})[,\sT]+(\d{1,2}:\d{2}(?::\d{2})?)(?:[,\t;\s]+(-?\d+))?(?:[,\t;\s]+(-?\d+))?(?:[,\t;\s]+(-?\d+))?/;
  for (const rawLine of content.split(/\r?\n/)) {
    const match = rawLine.match(lineRegex);
    if (!match) continue;
    const emp_id = match[1].trim();
    const dParts = match[2].replace(/\//g, '-').split('-');
    const punch_date = `${String(Number(dParts[0])).padStart(4, '0')}-${String(Number(dParts[1])).padStart(2, '0')}-${String(Number(dParts[2])).padStart(2, '0')}`;
    const tParts = match[3].split(':');
    const hh = String(Number(tParts[0])).padStart(2, '0');
    const mm = String(Number(tParts[1])).padStart(2, '0');
    const ss = String(tParts.length > 2 ? Number(tParts[2]) : 0).padStart(2, '0');
    const punch_time = `${hh}:${mm}:${ss}`;
    // Standard ZKTeco attlog.dat columns: PIN, DateTime, Status(0=In,1=Out,2=BreakOut,3=BreakIn,4=OT/MissionIn,5=OT/MissionOut), VerifyType, WorkCode
    const rawState = match[4] !== undefined ? Number(match[4]) : undefined;
    const punch_state =
      rawState !== undefined && Number.isFinite(rawState) && rawState >= 0 && rawState !== 255 && rawState <= 63
        ? rawState
        : undefined;
    const rawVerify = match[5] !== undefined ? Number(match[5]) : undefined;
    const verify_type = rawVerify !== undefined && Number.isFinite(rawVerify) ? rawVerify : undefined;
    const rawWork = match[6] !== undefined ? Number(match[6]) : undefined;
    const work_code = rawWork !== undefined && Number.isFinite(rawWork) && rawWork > 0 ? rawWork : undefined;
    rows.push({
      emp_id,
      punch_date,
      punch_time,
      punch_datetime: `${punch_date} ${punch_time}`,
      verify_type,
      punch_state,
      work_code,
    });
  }
  return rows;
}

/**
 * Checks whether adding/editing a leave or mission conflicts with existing
 * attendance punches, overlapping leaves/missions, or holidays/off-days.
 */
export function detectLeaveConflicts(
  db: Pick<
    AppDatabase,
    'employees' | 'groups' | 'shifts' | 'logs' | 'leaves' | 'holidays' | 'schedule_overrides'
  >,
  input: {
    emp_id: string;
    date_from: string;
    date_to: string;
    leave_type: LeaveType;
    exclude_id?: number;
  }
): LeaveConflictResult {
  const { emp_id, date_from, date_to, leave_type, exclude_id } = input;
  const conflicts: LeaveConflictItem[] = [];
  if (!emp_id || !/^\d{4}-\d{2}-\d{2}$/.test(date_from) || !/^\d{4}-\d{2}-\d{2}$/.test(date_to)) {
    return { hasBlockingConflict: false, hasWarning: false, conflicts };
  }
  const span = diffDaysIso(date_from, date_to);
  if (span < 0 || span > 93) {
    return { hasBlockingConflict: false, hasWarning: false, conflicts };
  }

  const emp = db.employees.find((e) => e.emp_id === emp_id);
  const grp = emp ? db.groups.find((g) => g.id === emp.group_id) : undefined;
  const shift: Shift | undefined =
    (emp ? db.shifts.find((s) => s.id === emp.shift_id) : undefined) ||
    (grp ? db.shifts.find((s) => s.id === grp.default_shift_id) : undefined) ||
    db.shifts[0];
  const holidayMap = new Map(db.holidays.map((h) => [h.h_date, h.title]));
  const isFullDay = leave_type === 'مرخصی روزانه' || leave_type === 'مأموریت';

  for (let i = 0; i <= span; i++) {
    const dStr = addDaysIso(date_from, i);
    const jDate = gregorianToJalali(dStr);

    // 1. Existing attendance logs for this employee & day
    const dayLogs = db.logs
      .filter((l) => l.emp_id === emp_id && l.punch_date === dStr)
      .sort((a, b) => a.punch_time.localeCompare(b.punch_time));

    const dedupEntries: Array<{ time: string; method: string }> = [];
    for (const entry of dayLogs) {
      const short = entry.punch_time.slice(0, 5);
      if (
        dedupEntries.length === 0 ||
        parseTimeToMins(short) - parseTimeToMins(dedupEntries[dedupEntries.length - 1].time) >= 2
      ) {
        dedupEntries.push({
          time: short,
          method: formatVerifyTypeFa(entry.verify_type, entry.source),
        });
      }
    }

    if (dedupEntries.length >= 2) {
      const first = dedupEntries[0];
      const last = dedupEntries[dedupEntries.length - 1];
      const summaryText = `ورود ${first.time} (${first.method}) و خروج ${last.time} (${last.method})`;
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: isFullDay ? 'blocking' : 'warning',
        kind: 'present_full',
        punches: dedupEntries,
        message: isFullDay
          ? `در تاریخ ${jDate} تردد کامل ثبت شده است (${summaryText}). ثبت «${leave_type}» برای این روز با حضور واقعی فرد تداخل دارد.`
          : `در تاریخ ${jDate} تردد کامل وجود دارد (${summaryText}). این مرخصی ساعتی از تأخیر یا تعجیل همین روز کسر می‌شود.`,
      });
    } else if (dedupEntries.length === 1) {
      const single = dedupEntries[0];
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: isFullDay ? 'blocking' : 'warning',
        kind: 'present_partial',
        punches: dedupEntries,
        message: `در تاریخ ${jDate} یک تردد ناقص ثبت شده است (${single.time} با ${single.method}). قبل از ثبت «${leave_type}» وضعیت حضور این فرد را بررسی کنید.`,
      });
    }

    // 2. Overlapping existing leaves/missions
    const overlaps = db.leaves.filter(
      (lv) =>
        lv.emp_id === emp_id &&
        lv.id !== exclude_id &&
        lv.date_from <= dStr &&
        lv.date_to >= dStr
    );
    if (overlaps.length > 0) {
      const existingTypes = Array.from(new Set(overlaps.map((o) => o.leave_type))).join('، ');
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: 'blocking',
        kind: 'overlap_leave',
        message: `در تاریخ ${jDate} قبلاً «${existingTypes}» برای این فرد ثبت شده است.`,
      });
    }

    // 3. Holiday / off-day check (respects seasonal schedule override)
    const holTitle = holidayMap.get(dStr);
    const wdIdx = getPersianWeekdayIndex(dStr);
    const effShift =
      emp && shift
        ? resolveEffectiveShift(shift, emp, dStr, db.schedule_overrides).shift
        : shift;
    const isFridayOff = wdIdx === 6 && (effShift?.friday_off ?? true);
    const isThursdayOff = wdIdx === 5 && effShift?.thursday_mode === 'off';
    if (holTitle || isFridayOff || isThursdayOff) {
      const reason = holTitle || (isFridayOff ? 'جمعه' : 'تعطیلی پنج‌شنبه');
      conflicts.push({
        date: dStr,
        jalali_date: jDate,
        severity: 'warning',
        kind: 'off_day',
        message: `تاریخ ${jDate} روز تعطیل است (${reason}).`,
      });
    }
  }

  return {
    hasBlockingConflict: conflicts.some((c) => c.severity === 'blocking'),
    hasWarning: conflicts.some((c) => c.severity === 'warning'),
    conflicts,
  };
}

export function calculateReport(db: AppDatabase, filter: ReportFilter): ReportResult {
  const { dateFrom, dateTo, empId, groupId, includeInactive = false } = filter;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    throw new Error('بازه تاریخ معتبر نیست.');
  }
  const span = diffDaysIso(dateFrom, dateTo);
  if (span < 0) {
    throw new Error('تاریخ پایان نباید قبل از تاریخ شروع باشد.');
  }
  if (span > 366) {
    throw new Error('بازه گزارش حداکثر ۳۶۶ روز (یک سال) می‌تواند باشد.');
  }

  const todayIso = filter.todayIso || getLocalTodayIso();

  const shiftMap = new Map<number, Shift>();
  for (const s of db.shifts) shiftMap.set(s.id, s);
  const fallbackShift: Shift = db.shifts[0] || {
    id: 1,
    name: 'شیفت اداری پیش‌فرض',
    start_time: '08:00',
    end_time: '17:00',
    grace_minutes: 15,
    early_grace_minutes: 0,
    min_overtime_minutes: 30,
    break_minutes: 0,
    thursday_mode: 'half',
    thursday_end_time: '13:00',
    friday_off: true,
  };

  const groupMap = new Map(db.groups.map((g) => [g.id, g]));
  const holidayMap = new Map(db.holidays.map((h) => [h.h_date, h.title]));

  // Filter employees
  const filteredEmps = db.employees
    .filter((e) => (includeInactive ? true : e.active))
    .filter((e) => (empId ? e.emp_id === empId : true))
    .filter((e) => (groupId && groupId !== 'all' ? e.group_id === groupId : true))
    .sort((a, b) => a.emp_id.localeCompare(b.emp_id, 'en', { numeric: true }));

  // Index logs by emp_id|date
  const devicePunchMap = (db as AppDatabase).settings?.device_punch_map || DEFAULT_DEVICE_PUNCH_MAP;
  const logsIndex = new Map<
    string,
    Array<{
      punch_time: string;
      verify_type?: number;
      punch_state?: number;
      work_code?: number;
      source: PunchSource;
    }>
  >();
  for (const log of db.logs) {
    if (log.punch_date < dateFrom || log.punch_date > dateTo) continue;
    const key = `${log.emp_id}|${log.punch_date}`;
    let list = logsIndex.get(key);
    if (!list) {
      list = [];
      logsIndex.set(key, list);
    }
    list.push({
      punch_time: log.punch_time,
      verify_type: log.verify_type,
      punch_state: log.punch_state,
      work_code: log.work_code,
      source: log.source,
    });
  }

  // Filter relevant leaves
  const leavesInRange = db.leaves.filter(
    (lv) => lv.date_to >= dateFrom && lv.date_from <= dateTo
  );

  // Build day list
  const allDays: string[] = [];
  for (let i = 0; i <= span; i++) {
    allDays.push(addDaysIso(dateFrom, i));
  }

  const daily: DailyReportRow[] = [];
  const monthly: MonthlySummaryRow[] = [];
  const groupAgg = new Map<number, GroupSummaryRow>();
  const trendMap = new Map<string, DailyTrendPoint>();

  for (const d of allDays) {
    trendMap.set(d, {
      date: d,
      jalali_short: formatJalaliShort(d),
      present: 0,
      late: 0,
      absent: 0,
      leave: 0,
    });
  }

  for (const emp of filteredEmps) {
    const grp = groupMap.get(emp.group_id);
    const baseShift =
      shiftMap.get(emp.shift_id) ||
      (grp ? shiftMap.get(grp.default_shift_id) : undefined) ||
      fallbackShift;

    const latestEffective = resolveEffectiveShift(
      baseShift,
      emp,
      dateTo,
      db.schedule_overrides
    );
    const baseShiftWindow = `${latestEffective.shift.start_time} تا ${latestEffective.shift.end_time}`;

    const mRow: MonthlySummaryRow = {
      emp_id: emp.emp_id,
      name: emp.name,
      role_title: emp.role_title || 'پرسنل',
      photo_url: emp.photo_url || '',
      department: emp.department || 'عمومی',
      group_id: emp.group_id,
      group_name: grp?.name || 'بدون گروه',
      group_color: grp?.color || '#64748b',
      shift_name: baseShift.name,
      shift_window: baseShiftWindow,
      active: emp.active,
      present_days: 0,
      absent_days: 0,
      leave_days: 0,
      mission_days: 0,
      incomplete_days: 0,
      holiday_work_days: 0,
      worked_mins: 0,
      expected_mins: 0,
      late_mins: 0,
      early_mins: 0,
      overtime_mins: 0,
      balance_mins: 0,
      attendance_rate: 100,
    };

    let gRow = groupAgg.get(emp.group_id);
    if (!gRow) {
      gRow = {
        group_id: emp.group_id,
        group_name: grp?.name || 'بدون گروه',
        group_color: grp?.color || '#64748b',
        shift_name: grp ? shiftMap.get(grp.default_shift_id)?.name || baseShift.name : baseShift.name,
        employee_count: 0,
        present_rows: 0,
        absent_rows: 0,
        leave_rows: 0,
        incomplete_rows: 0,
        worked_mins: 0,
        late_mins: 0,
        early_mins: 0,
        overtime_mins: 0,
        attendance_rate: 100,
      };
      groupAgg.set(emp.group_id, gRow);
    }
    gRow.employee_count += 1;

    for (const dStr of allDays) {
      const effective = resolveEffectiveShift(baseShift, emp, dStr, db.schedule_overrides);
      const shift = effective.shift;
      const overrideTitle = effective.override?.title;
      const sStart = parseTimeToMins(shift.start_time);
      const fullEnd = parseTimeToMins(shift.end_time);
      const thuEnd = parseTimeToMins(shift.thursday_end_time || '13:00');
      const grace = Math.max(0, Number(shift.grace_minutes || 0));
      const earlyGrace = Math.max(0, Number(shift.early_grace_minutes ?? 0));
      const otMin = Math.max(0, Number(shift.min_overtime_minutes || 0));
      const breakMins = Math.max(0, Number(shift.break_minutes || 0));
      const shiftWindow = `${shift.start_time} تا ${shift.end_time}`;

      const wdIdx = getPersianWeekdayIndex(dStr); // 5 = پنج‌شنبه, 6 = جمعه
      const isThursday = wdIdx === 5;
      const isFriday = wdIdx === 6;
      const holidayTitle = holidayMap.get(dStr);
      const isOffDay =
        Boolean(holidayTitle) ||
        (shift.friday_off && isFriday) ||
        (isThursday && shift.thursday_mode === 'off');

      const dayEnd = isThursday && shift.thursday_mode === 'half' ? thuEnd : fullEnd;
      const dayExpected = isOffDay
        ? 0
        : Math.max(0, dayEnd - sStart - (isThursday && shift.thursday_mode === 'half' ? 0 : breakMins));

      const rawEntries = logsIndex.get(`${emp.emp_id}|${dStr}`) || [];
      const sortedEntries = [...rawEntries].sort((a, b) =>
        a.punch_time.localeCompare(b.punch_time)
      );
      const dedupEntries: Array<{
        time: string;
        method: string;
        punch_state?: number;
        work_code?: number;
        state_label?: string;
        state_kind?: PunchStateKind;
      }> = [];
      for (const entry of sortedEntries) {
        const short = entry.punch_time.slice(0, 5);
        const prev = dedupEntries[dedupEntries.length - 1];
        // Keep consecutive punches if they carry different device states (e.g. normal exit -> mission exit)
        const stateChanged =
          entry.punch_state !== undefined &&
          prev?.punch_state !== undefined &&
          entry.punch_state !== prev.punch_state;
        if (
          !prev ||
          parseTimeToMins(short) - parseTimeToMins(prev.time) >= 2 ||
          stateChanged
        ) {
          const stInfo = classifyPunchState(entry.punch_state, devicePunchMap);
          dedupEntries.push({
            time: short,
            method: formatVerifyTypeFa(entry.verify_type, entry.source),
            punch_state: entry.punch_state,
            work_code: entry.work_code,
            state_label: stInfo ? formatPunchStateFa(entry.punch_state, entry.work_code, devicePunchMap) : undefined,
            state_kind: stInfo?.kind,
          });
        }
      }
      const punches = dedupEntries.map((e) => e.time);
      const uniqueMethods = Array.from(
        new Set(dedupEntries.map((e) => e.method).filter((m) => m && m !== 'نامشخص'))
      );
      const verifySummary =
        punches.length === 0
          ? '—'
          : uniqueMethods.length > 0
          ? uniqueMethods.join(' · ')
          : 'نامشخص';

      // Summarize device-recorded leave/mission punches (e.g. ST-Face 130 status keys 2/3/4/5)
      const deviceLeaveEvents = dedupEntries.filter(
        (e) => e.state_kind === 'leave_out' || e.state_kind === 'leave_in'
      );
      const deviceMissionEvents = dedupEntries.filter(
        (e) => e.state_kind === 'mission_out' || e.state_kind === 'mission_in'
      );
      const onlyMissionDevicePunches =
        dedupEntries.length > 0 && deviceMissionEvents.length === dedupEntries.length;

      let deviceLeaveMins = 0;
      for (let i = 0; i < deviceLeaveEvents.length - 1; i++) {
        if (
          deviceLeaveEvents[i].state_kind === 'leave_out' &&
          deviceLeaveEvents[i + 1].state_kind === 'leave_in'
        ) {
          deviceLeaveMins += Math.max(
            0,
            parseTimeToMins(deviceLeaveEvents[i + 1].time) - parseTimeToMins(deviceLeaveEvents[i].time)
          );
          i++;
        }
      }

      let deviceMissionMins = 0;
      for (let i = 0; i < deviceMissionEvents.length - 1; i++) {
        if (
          deviceMissionEvents[i].state_kind === 'mission_out' &&
          deviceMissionEvents[i + 1].state_kind === 'mission_in'
        ) {
          deviceMissionMins += Math.max(
            0,
            parseTimeToMins(deviceMissionEvents[i + 1].time) -
              parseTimeToMins(deviceMissionEvents[i].time)
          );
          i++;
        }
      }

      const dayLeaves = leavesInRange.filter(
        (lv) => lv.emp_id === emp.emp_id && lv.date_from <= dStr && lv.date_to >= dStr
      );
      const fullLeave = dayLeaves.find(
        (lv) => lv.leave_type === 'مرخصی روزانه' || lv.leave_type === 'مأموریت'
      );
      const hourlyLeaveMins = Math.round(
        dayLeaves
          .filter((lv) => lv.leave_type === 'مرخصی ساعتی')
          .reduce((sum, lv) => sum + Number(lv.hours || 0) * 60, 0)
      );

      const noteParts: string[] = [];
      if (overrideTitle) noteParts.push(`بازه: ${overrideTitle}`);
      if (holidayTitle) noteParts.push(holidayTitle);
      else if (isFriday && shift.friday_off) noteParts.push('جمعه');
      else if (isThursday && shift.thursday_mode === 'off') noteParts.push('تعطیلی پنج‌شنبه');
      else if (isThursday && shift.thursday_mode === 'half') noteParts.push(`پنج‌شنبه نیمه‌وقت (تا ${shift.thursday_end_time})`);

      for (const lv of dayLeaves) {
        const suffix = lv.leave_type === 'مرخصی ساعتی' && lv.hours > 0 ? ` (${lv.hours} ساعت)` : '';
        noteParts.push(`${lv.leave_type}${suffix}${lv.note ? ` - ${lv.note}` : ''}`);
      }
      if (deviceLeaveEvents.length > 0) {
        noteParts.push(
          `مرخصی دستگاه: ${deviceLeaveEvents.map((e) => `${e.time} (${e.state_label})`).join('، ')}`
        );
      }
      if (deviceMissionEvents.length > 0) {
        noteParts.push(
          `مأموریت دستگاه: ${deviceMissionEvents.map((e) => `${e.time} (${e.state_label})`).join('، ')}`
        );
      }

      const inTime = punches.length > 0 ? punches[0] : '—';
      const outTime = punches.length > 1 ? punches[punches.length - 1] : '—';
      const inVerifyMethod = dedupEntries.length > 0 ? dedupEntries[0].method : '';
      const outVerifyMethod =
        dedupEntries.length > 1 ? dedupEntries[dedupEntries.length - 1].method : '';
      const hasLeaveConflict = Boolean(fullLeave && punches.length > 0 && !onlyMissionDevicePunches);
      if (hasLeaveConflict && fullLeave) {
        noteParts.push(`تداخل حضور با ${fullLeave.leave_type}`);
      }
      let worked = 0;
      let late = 0;
      let early = 0;
      let overtime = 0;
      let status: DailyStatus = 'عادی';

      const trend = trendMap.get(dStr)!;

      if (punches.length === 0) {
        if (fullLeave) {
          status = fullLeave.leave_type === 'مأموریت' ? 'مأموریت' : 'مرخصی روزانه';
          if (fullLeave.leave_type === 'مأموریت') {
            mRow.mission_days += 1;
          } else {
            mRow.leave_days += 1;
          }
          gRow.leave_rows += 1;
          trend.leave += 1;
        } else if (isOffDay) {
          status = 'تعطیل';
        } else if (dStr <= todayIso) {
          status = 'غیبت';
          mRow.absent_days += 1;
          mRow.expected_mins += dayExpected;
          gRow.absent_rows += 1;
          trend.absent += 1;
        } else {
          // Future working day without punch or leave — skip
          continue;
        }
      } else if (onlyMissionDevicePunches) {
        status = 'مأموریت';
        mRow.mission_days += 1;
        gRow.leave_rows += 1;
        trend.leave += 1;
        if (!isOffDay) {
          mRow.expected_mins += dayExpected;
          worked = dayExpected;
          mRow.worked_mins += worked;
          gRow.worked_mins += worked;
        }
      } else {
        mRow.present_days += 1;
        gRow.present_rows += 1;
        trend.present += 1;

        if (!isOffDay) {
          mRow.expected_mins += dayExpected;
        }

        if (punches.length < 2 || punches.length % 2 !== 0) {
          status = 'تردد ناقص';
          mRow.incomplete_days += 1;
          gRow.incomplete_rows += 1;
        } else {
          let grossWorked = 0;
          for (let i = 0; i < punches.length; i += 2) {
            grossWorked += Math.max(
              0,
              parseTimeToMins(punches[i + 1]) - parseTimeToMins(punches[i])
            );
          }

          const effectiveBreak =
            !isOffDay &&
            !(isThursday && shift.thursday_mode === 'half') &&
            grossWorked > breakMins + 180
              ? breakMins
              : 0;
          worked = Math.max(0, grossWorked - effectiveBreak);

          if (isOffDay) {
            overtime = worked;
            status = 'تعطیل‌کاری';
            mRow.holiday_work_days += 1;
          } else {
            const firstIn = parseTimeToMins(punches[0]);
            const lastOut = parseTimeToMins(punches[punches.length - 1]);
            if (firstIn > sStart + grace) {
              late = firstIn - sStart;
            }
            if (lastOut < dayEnd - earlyGrace) {
              early = dayEnd - lastOut;
            }
            const totalHourlyCover = hourlyLeaveMins + deviceLeaveMins;
            if (totalHourlyCover > 0 && (late > 0 || early > 0)) {
              const cover = Math.min(totalHourlyCover, late + early);
              if (late >= cover) {
                late -= cover;
              } else {
                const rem = cover - late;
                late = 0;
                early = Math.max(0, early - rem);
              }
            }
            if (lastOut > dayEnd + otMin) {
              overtime = lastOut - dayEnd;
            }
            if (late > 0 || early > 0) {
              status = 'تأخیر/تعجیل';
              trend.late += 1;
            } else {
              status = 'عادی';
            }
          }
        }

        mRow.worked_mins += worked;
        mRow.late_mins += late;
        mRow.early_mins += early;
        mRow.overtime_mins += overtime;

        gRow.worked_mins += worked;
        gRow.late_mins += late;
        gRow.early_mins += early;
        gRow.overtime_mins += overtime;
      }

      daily.push({
        emp_id: emp.emp_id,
        name: emp.name,
        role_title: emp.role_title || 'پرسنل',
        photo_url: emp.photo_url || '',
        department: emp.department || 'عمومی',
        group_id: emp.group_id,
        group_name: grp?.name || 'بدون گروه',
        group_color: grp?.color || '#64748b',
        shift_name: shift.name,
        shift_window: shiftWindow,
        schedule_override_title: overrideTitle,
        active: emp.active,
        date: dStr,
        jalali_date: gregorianToJalali(dStr),
        weekday_name: getPersianWeekdayName(dStr),
        in_time: inTime,
        out_time: outTime,
        in_verify_method: inVerifyMethod,
        out_verify_method: outVerifyMethod,
        all_punches: punches.length > 0 ? punches.join(' | ') : '—',
        punch_count: punches.length,
        verify_summary: verifySummary,
        punch_details: dedupEntries,
        worked_mins: worked,
        expected_mins: dayExpected,
        late_mins: late,
        early_mins: early,
        overtime_mins: overtime,
        balance_mins: worked - dayExpected,
        status,
        has_leave_conflict: hasLeaveConflict,
        device_leave_mins: deviceLeaveMins,
        device_mission_mins: deviceMissionMins,
        note: noteParts.join(' · '),
      });
    }

    mRow.balance_mins = mRow.worked_mins - mRow.expected_mins;
    const totalSched = mRow.present_days + mRow.absent_days;
    mRow.attendance_rate = totalSched > 0 ? Math.round((mRow.present_days / totalSched) * 100) : 100;
    monthly.push(mRow);
  }

  daily.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.emp_id.localeCompare(b.emp_id, 'en', { numeric: true });
  });

  const groups: GroupSummaryRow[] = Array.from(groupAgg.values()).map((g) => {
    const denom = g.present_rows + g.absent_rows;
    return {
      ...g,
      attendance_rate: denom > 0 ? Math.round((g.present_rows / denom) * 100) : 100,
    };
  });

  const stats = {
    total_employees: filteredEmps.length,
    active_employees: filteredEmps.filter((e) => e.active).length,
    present_rows: daily.filter((r) => r.punch_count > 0).length,
    late_rows: daily.filter((r) => r.late_mins > 0 || r.early_mins > 0).length,
    incomplete_rows: daily.filter((r) => r.status === 'تردد ناقص').length,
    absent_rows: daily.filter((r) => r.status === 'غیبت').length,
    leave_rows: daily.filter((r) => r.status === 'مرخصی روزانه' || r.status === 'مأموریت').length,
    total_worked_mins: monthly.reduce((s, r) => s + r.worked_mins, 0),
    total_overtime_mins: monthly.reduce((s, r) => s + r.overtime_mins, 0),
    total_late_mins: monthly.reduce((s, r) => s + r.late_mins, 0),
    total_early_mins: monthly.reduce((s, r) => s + r.early_mins, 0),
  };

  // --- Analytical report computation ---
  const onTimeByEmp = new Map<string, number>();
  const verifyCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  const stateCounts = new Map<number, DeviceStateStat>();
  const weekdayNames = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];
  const weekdayBuckets = weekdayNames.map((name, idx) => ({
    weekday_index: idx,
    weekday_name: name,
    present_count: 0,
    late_count: 0,
    absent_count: 0,
    leave_count: 0,
    late_mins_sum: 0,
  }));
  const hoursTrendMap = new Map<string, { worked: number; overtime: number; late: number; jalali_short: string }>();
  for (const d of allDays) {
    hoursTrendMap.set(d, { worked: 0, overtime: 0, late: 0, jalali_short: formatJalaliShort(d) });
  }

  let totalPunches = 0;
  let totalDeviceLeaveEvents = 0;
  let totalDeviceMissionEvents = 0;
  let inMinsSum = 0;
  let inMinsCount = 0;
  let outMinsSum = 0;
  let outMinsCount = 0;
  let totalOnTimeRows = 0;

  for (const row of daily) {
    statusCounts.set(row.status, (statusCounts.get(row.status) || 0) + 1);
    const wdIdx = getPersianWeekdayIndex(row.date);
    const wb = weekdayBuckets[wdIdx];
    const ht = hoursTrendMap.get(row.date);

    if (row.status === 'عادی' || row.status === 'تعطیل‌کاری') {
      totalOnTimeRows += 1;
      onTimeByEmp.set(row.emp_id, (onTimeByEmp.get(row.emp_id) || 0) + 1);
    }
    if (wb) {
      if (row.status === 'غیبت') wb.absent_count += 1;
      else if (row.status === 'مرخصی روزانه' || row.status === 'مأموریت') wb.leave_count += 1;
      else if (row.punch_count > 0) {
        wb.present_count += 1;
        if (row.late_mins > 0 || row.early_mins > 0) {
          wb.late_count += 1;
          wb.late_mins_sum += row.late_mins + row.early_mins;
        }
      }
    }
    if (ht) {
      ht.worked += row.worked_mins;
      ht.overtime += row.overtime_mins;
      ht.late += row.late_mins + row.early_mins;
    }
    if (row.in_time && row.in_time !== '—') {
      inMinsSum += parseTimeToMins(row.in_time);
      inMinsCount += 1;
    }
    if (row.out_time && row.out_time !== '—') {
      outMinsSum += parseTimeToMins(row.out_time);
      outMinsCount += 1;
    }
    if (row.punch_details && row.punch_details.length > 0) {
      for (const p of row.punch_details) {
        totalPunches += 1;
        verifyCounts.set(p.method, (verifyCounts.get(p.method) || 0) + 1);
        if (p.punch_state !== undefined) {
          const existing = stateCounts.get(p.punch_state);
          const kind = p.state_kind || 'other';
          if (existing) {
            existing.count += 1;
          } else {
            stateCounts.set(p.punch_state, {
              code: p.punch_state,
              label: p.state_label || `وضعیت ${p.punch_state}`,
              kind,
              count: 1,
            });
          }
          if (kind === 'leave_out' || kind === 'leave_in') totalDeviceLeaveEvents += 1;
          if (kind === 'mission_out' || kind === 'mission_in') totalDeviceMissionEvents += 1;
        }
      }
    }
  }

  const formatAvgTime = (sum: number, count: number): string => {
    if (count === 0) return '—';
    const avg = Math.round(sum / count);
    const h = Math.floor(avg / 60) % 24;
    const m = avg % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const rankingsRaw: EmployeeRankingRow[] = monthly.map((m) => {
    const onTimeDays = onTimeByEmp.get(m.emp_id) || 0;
    const lateEarlyMins = m.late_mins + m.early_mins;
    const scheduled = m.present_days + m.absent_days;
    const attRatio = scheduled > 0 ? m.present_days / scheduled : 0;
    const onTimeRatio = m.present_days > 0 ? onTimeDays / m.present_days : 0;
    const minutePenalty = Math.min(20, lateEarlyMins / 15);
    const incompletePenalty = Math.min(15, m.incomplete_days * 5);
    const rawScore =
      scheduled > 0
        ? attRatio * 55 + onTimeRatio * 45 - minutePenalty - incompletePenalty
        : 0;
    const punctualityScore = Math.max(0, Math.min(100, Math.round(rawScore)));

    return {
      rank: 0,
      emp_id: m.emp_id,
      name: m.name,
      group_name: m.group_name,
      photo_url: m.photo_url,
      active: m.active,
      present_days: m.present_days,
      on_time_days: onTimeDays,
      absent_days: m.absent_days,
      incomplete_days: m.incomplete_days,
      late_early_mins: lateEarlyMins,
      worked_mins: m.worked_mins,
      overtime_mins: m.overtime_mins,
      attendance_rate: m.attendance_rate,
      punctuality_score: punctualityScore,
    };
  });

  rankingsRaw.sort((a, b) => {
    if (b.punctuality_score !== a.punctuality_score) {
      return b.punctuality_score - a.punctuality_score;
    }
    if (b.present_days !== a.present_days) return b.present_days - a.present_days;
    if (a.late_early_mins !== b.late_early_mins) return a.late_early_mins - b.late_early_mins;
    if (b.worked_mins !== a.worked_mins) return b.worked_mins - a.worked_mins;
    return a.emp_id.localeCompare(b.emp_id, 'en', { numeric: true });
  });

  const rankings = rankingsRaw.map((r, idx) => ({ ...r, rank: idx + 1 }));

  const presentEmps = rankings.filter((r) => r.present_days > 0);
  const mostPunctual = presentEmps[0] || null;
  const topWorked =
    presentEmps.length > 0
      ? [...presentEmps].sort((a, b) => b.worked_mins - a.worked_mins)[0]
      : null;
  const topOvertimeList = rankings
    .filter((r) => r.overtime_mins > 0)
    .sort((a, b) => b.overtime_mins - a.overtime_mins)
    .slice(0, 5);
  const topOvertime = topOvertimeList[0] || null;

  const topLateList = rankings
    .filter((r) => r.late_early_mins > 0 || r.absent_days > 0)
    .sort((a, b) => {
      const scoreA = a.late_early_mins + a.absent_days * 180;
      const scoreB = b.late_early_mins + b.absent_days * 180;
      return scoreB - scoreA;
    })
    .slice(0, 5);

  const attentionCandidates = rankings.filter(
    (r) => r.late_early_mins > 0 || r.absent_days > 0 || r.incomplete_days > 0
  );
  const needsAttention =
    attentionCandidates.length > 0
      ? [...attentionCandidates].sort((a, b) => {
          const scoreA = a.late_early_mins + a.absent_days * 180 + a.incomplete_days * 90;
          const scoreB = b.late_early_mins + b.absent_days * 180 + b.incomplete_days * 90;
          return scoreB - scoreA;
        })[0]
      : null;

  // Leave & Mission breakdown for the filtered employees & range
  const filteredEmpMap = new Map(filteredEmps.map((e) => [e.emp_id, e]));
  const leaveStatsMap = new Map<string, LeaveBreakdownItem>();
  const empLeaveAgg = new Map<
    string,
    { emp_id: string; name: string; daily_leave_days: number; mission_days: number; hourly_leave_hours: number }
  >();
  let totalHourlyLeaveHours = 0;
  let totalDailyLeaveDays = 0;
  let totalMissionDays = 0;

  for (const lv of leavesInRange) {
    const emp = filteredEmpMap.get(lv.emp_id);
    if (!emp) continue;
    const effFrom = lv.date_from < dateFrom ? dateFrom : lv.date_from;
    const effTo = lv.date_to > dateTo ? dateTo : lv.date_to;
    const days = Math.max(1, diffDaysIso(effFrom, effTo) + 1);
    const hrs = lv.leave_type === 'مرخصی ساعتی' ? Math.max(0, Number(lv.hours) || 0) : 0;

    const bucket = leaveStatsMap.get(lv.leave_type) || {
      leave_type: lv.leave_type,
      count: 0,
      total_days: 0,
      total_hours: 0,
    };
    bucket.count += 1;
    if (lv.leave_type === 'مرخصی ساعتی') {
      bucket.total_hours = Math.round((bucket.total_hours + hrs) * 100) / 100;
      totalHourlyLeaveHours = Math.round((totalHourlyLeaveHours + hrs) * 100) / 100;
    } else {
      bucket.total_days += days;
      if (lv.leave_type === 'مأموریت') totalMissionDays += days;
      else totalDailyLeaveDays += days;
    }
    leaveStatsMap.set(lv.leave_type, bucket);

    const eAgg = empLeaveAgg.get(lv.emp_id) || {
      emp_id: lv.emp_id,
      name: emp.name,
      daily_leave_days: 0,
      mission_days: 0,
      hourly_leave_hours: 0,
    };
    if (lv.leave_type === 'مرخصی ساعتی') {
      eAgg.hourly_leave_hours = Math.round((eAgg.hourly_leave_hours + hrs) * 100) / 100;
    } else if (lv.leave_type === 'مأموریت') {
      eAgg.mission_days += days;
    } else {
      eAgg.daily_leave_days += days;
    }
    empLeaveAgg.set(lv.emp_id, eAgg);
  }

  const leaveBreakdown: LeaveBreakdownItem[] = ['مرخصی روزانه', 'مرخصی ساعتی', 'مأموریت']
    .map((t) => leaveStatsMap.get(t) || { leave_type: t, count: 0, total_days: 0, total_hours: 0 })
    .filter((item) => item.count > 0);

  const topLeaveList = Array.from(empLeaveAgg.values())
    .map((x) => ({
      ...x,
      total_weight: x.daily_leave_days * 8 + x.mission_days * 8 + x.hourly_leave_hours,
    }))
    .sort((a, b) => b.total_weight - a.total_weight)
    .slice(0, 5);

  const weekdayStats: WeekdayStat[] = weekdayBuckets.map((b) => {
    const denom = b.present_count + b.absent_count;
    return {
      weekday_index: b.weekday_index,
      weekday_name: b.weekday_name,
      present_count: b.present_count,
      late_count: b.late_count,
      absent_count: b.absent_count,
      leave_count: b.leave_count,
      avg_late_mins: b.late_count > 0 ? Math.round(b.late_mins_sum / b.late_count) : 0,
      attendance_rate: denom > 0 ? Math.round((b.present_count / denom) * 100) : 0,
    };
  });

  const hoursTrend: DailyHoursTrendPoint[] = Array.from(hoursTrendMap.entries()).map(
    ([date, v]) => ({
      date,
      jalali_short: v.jalali_short,
      worked_hours: Number((v.worked / 60).toFixed(1)),
      overtime_hours: Number((v.overtime / 60).toFixed(1)),
      late_mins: v.late,
    })
  );

  const totalScheduledAll = stats.present_rows + stats.absent_rows;
  const overallAttendanceRate =
    totalScheduledAll > 0 ? Math.round((stats.present_rows / totalScheduledAll) * 100) : 0;
  const overallPunctualityRate =
    stats.present_rows > 0 ? Math.round((totalOnTimeRows / stats.present_rows) * 100) : 0;
  const avgWorkedMinsPerDay =
    stats.present_rows > 0 ? Math.round(stats.total_worked_mins / stats.present_rows) : 0;

  const verifyBreakdown = Array.from(verifyCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([method, count]) => ({
      method,
      count,
      percent: totalPunches > 0 ? Math.round((count / totalPunches) * 100) : 0,
    }));

  const deviceStateBreakdown = Array.from(stateCounts.values()).sort((a, b) => a.code - b.code);

  const statusOrder = [
    'عادی',
    'تأخیر/تعجیل',
    'تردد ناقص',
    'غیبت',
    'مرخصی روزانه',
    'مأموریت',
    'تعطیل‌کاری',
    'تعطیل',
  ];
  const totalStatusRows = daily.length;
  const statusBreakdown = statusOrder
    .filter((s) => (statusCounts.get(s) || 0) > 0)
    .map((status) => {
      const count = statusCounts.get(status) || 0;
      return {
        status,
        count,
        percent: totalStatusRows > 0 ? Math.round((count / totalStatusRows) * 100) : 0,
      };
    });

  const insights: string[] = [];
  if (mostPunctual) {
    insights.push(
      `منظم‌ترین فرد این بازه «${mostPunctual.name}» (کد ${toPersianDigits(mostPunctual.emp_id)}) با امتیاز نظم ${toPersianDigits(mostPunctual.punctuality_score)} از ۱۰۰ و نرخ حضور ${toPersianDigits(mostPunctual.attendance_rate)}٪ است.`
    );
  }
  const worstLateDay = [...weekdayStats]
    .filter((w) => w.late_count > 0)
    .sort((a, b) => b.late_count - a.late_count)[0];
  if (worstLateDay) {
    insights.push(
      `بیشترین تعداد تأخیر/تعجیل در روز «${worstLateDay.weekday_name}» با ${toPersianDigits(worstLateDay.late_count)} مورد (میانگین ${formatDurationFa(worstLateDay.avg_late_mins, '۰')}) ثبت شده است.`
    );
  }
  if (totalDailyLeaveDays > 0 || totalHourlyLeaveHours > 0 || totalMissionDays > 0) {
    insights.push(
      `جمع مرخصی و مأموریت ثبت‌شده در بازه: ${toPersianDigits(totalDailyLeaveDays)} روز مرخصی روزانه، ${toPersianDigits(totalHourlyLeaveHours)} ساعت مرخصی ساعتی و ${toPersianDigits(totalMissionDays)} روز مأموریت.`
    );
  }
  if (totalDeviceLeaveEvents > 0 || totalDeviceMissionEvents > 0) {
    insights.push(
      `دستگاه حضور و غیاب ${toPersianDigits(totalDeviceLeaveEvents)} تردد مرخصی و ${toPersianDigits(totalDeviceMissionEvents)} تردد مأموریت در این بازه ثبت کرده است.`
    );
  }
  if (verifyBreakdown.length > 0) {
    const topMethod = verifyBreakdown[0];
    insights.push(
      `رایج‌ترین روش ثبت تردد «${topMethod.method}» با ${toPersianDigits(topMethod.count)} ثبت (${toPersianDigits(topMethod.percent)}٪ از کل ${toPersianDigits(totalPunches)} تردد) بوده است.`
    );
  }
  if (stats.incomplete_rows > 0) {
    insights.push(
      `${toPersianDigits(stats.incomplete_rows)} روز تردد ناقص وجود دارد که با ثبت ساعت جاافتاده، آمار کارکرد و اضافه‌کاری دقیق‌تر می‌شود.`
    );
  }
  if (topOvertime) {
    insights.push(
      `بیشترین اضافه‌کاری متعلق به «${topOvertime.name}» به میزان ${formatDurationFa(topOvertime.overtime_mins, '۰')} است.`
    );
  }

  const analytics: AnalyticsSummary = {
    overall_attendance_rate: overallAttendanceRate,
    overall_punctuality_rate: overallPunctualityRate,
    avg_in_time: formatAvgTime(inMinsSum, inMinsCount),
    avg_out_time: formatAvgTime(outMinsSum, outMinsCount),
    avg_worked_mins_per_day: avgWorkedMinsPerDay,
    most_punctual: mostPunctual,
    top_worked: topWorked,
    top_overtime: topOvertime,
    needs_attention: needsAttention,
    rankings,
    top_late_list: topLateList,
    top_overtime_list: topOvertimeList,
    top_leave_list: topLeaveList,
    verify_breakdown: verifyBreakdown,
    status_breakdown: statusBreakdown,
    weekday_stats: weekdayStats,
    leave_breakdown: leaveBreakdown,
    device_state_breakdown: deviceStateBreakdown,
    hours_trend: hoursTrend,
    total_punches: totalPunches,
    total_hourly_leave_hours: totalHourlyLeaveHours,
    total_daily_leave_days: totalDailyLeaveDays,
    total_mission_days: totalMissionDays,
    total_device_leave_events: totalDeviceLeaveEvents,
    total_device_mission_events: totalDeviceMissionEvents,
    insights,
  };

  return {
    daily,
    monthly,
    groups,
    trend: Array.from(trendMap.values()),
    stats,
    analytics,
    date_from: dateFrom,
    date_to: dateTo,
    jalali_from: gregorianToJalali(dateFrom),
    jalali_to: gregorianToJalali(dateTo),
  };
}
