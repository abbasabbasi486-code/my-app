import { addDaysIso, gregorianToJalali } from './jalali';
import { extractMissionHoursFromNote, inferLeaveSubtype } from './leave-requests';
import { Employee, LeaveRecord, LeaveSubtype, LeaveType, WorkGroup } from './types';

export type LeaveReportCategory =
  | 'all'
  | 'leave_all'
  | 'earned'
  | 'sick'
  | 'hourly'
  | 'mission';

export interface LeaveReportItem {
  id: number;
  emp_id: string;
  emp_name: string;
  photo_url: string;
  group_id: number;
  group_name: string;
  active: boolean;
  leave_type: LeaveType;
  leave_subtype?: LeaveSubtype;
  category_label: string;
  date_from: string;
  date_to: string;
  overlap_from: string;
  overlap_to: string;
  total_days: number;
  overlap_days: number;
  hours: number;
  mission_timed_hours: number;
  note: string;
  jalali_from: string;
  jalali_to: string;
}

export interface LeaveReportSummary {
  totalRecords: number;
  uniqueEmployees: number;
  earnedDays: number;
  earnedHourlyHours: number;
  sickDays: number;
  sickHourlyHours: number;
  missionFullDays: number;
  missionTimedHours: number;
  missionCount: number;
  leaveCount: number;
  totalLeaveEquivDays: number;
}

export interface LeaveReportEmployeeRow {
  emp_id: string;
  emp_name: string;
  photo_url: string;
  group_name: string;
  active: boolean;
  earned_days: number;
  earned_hourly_hours: number;
  sick_days: number;
  sick_hourly_hours: number;
  mission_days: number;
  mission_timed_hours: number;
  total_records: number;
  total_equiv_days: number;
}

export function countInclusiveDaysIso(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso || toIso < fromIso) return 0;
  let count = 0;
  let cur = fromIso;
  const maxGuard = 3660;
  while (cur <= toIso && count < maxGuard) {
    count += 1;
    cur = addDaysIso(cur, 1);
  }
  return count;
}

export function getLeaveCategoryLabel(leave: Pick<LeaveRecord, 'leave_type' | 'leave_subtype' | 'note'>): string {
  if (leave.leave_type === 'مأموریت') return 'مأموریت';
  const subtype = inferLeaveSubtype(leave);
  if (leave.leave_type === 'مرخصی ساعتی') {
    return subtype === 'استعلاجی' ? 'مرخصی ساعتی (استعلاجی)' : 'مرخصی ساعتی (استحقاقی)';
  }
  return subtype === 'استعلاجی' ? 'مرخصی استعلاجی' : 'مرخصی استحقاقی';
}

export function buildLeaveReportItems(
  leaves: LeaveRecord[],
  employees: Employee[],
  groups: WorkGroup[],
  options: {
    dateFrom: string;
    dateTo: string;
    groupId?: number | 'all';
    empId?: string;
    includeInactive?: boolean;
    category?: LeaveReportCategory;
    search?: string;
  }
): LeaveReportItem[] {
  const {
    dateFrom,
    dateTo,
    groupId = 'all',
    empId = '',
    includeInactive = true,
    category = 'all',
    search = '',
  } = options;

  const empMap = new Map<string, Employee>(employees.map((e) => [e.emp_id, e]));
  const groupMap = new Map<number, WorkGroup>(groups.map((g) => [g.id, g]));
  const q = search.trim().toLowerCase();

  const items: LeaveReportItem[] = [];

  for (const lv of leaves) {
    const start = lv.date_from;
    const end = lv.date_to && lv.date_to >= start ? lv.date_to : start;
    // Period overlap check
    if (dateFrom && end < dateFrom) continue;
    if (dateTo && start > dateTo) continue;

    const emp = empMap.get(lv.emp_id);
    if (empId && lv.emp_id !== empId) continue;
    if (!includeInactive && emp && !emp.active) continue;
    if (groupId !== 'all' && (!emp || emp.group_id !== groupId)) continue;

    const subtype = inferLeaveSubtype(lv);
    const isMission = lv.leave_type === 'مأموریت';
    const isHourly = lv.leave_type === 'مرخصی ساعتی';

    if (category === 'leave_all' && isMission) continue;
    if (category === 'mission' && !isMission) continue;
    if (category === 'hourly' && !isHourly) continue;
    if (category === 'earned' && (isMission || subtype !== 'استحقاقی')) continue;
    if (category === 'sick' && (isMission || subtype !== 'استعلاجی')) continue;

    const grp = emp ? groupMap.get(emp.group_id) : undefined;
    const empName = emp?.name || `پرسنل ${lv.emp_id}`;
    const groupName = grp?.name || '—';
    const note = lv.note || '';

    if (q) {
      const hay = `${empName} ${lv.emp_id} ${groupName} ${note} ${lv.leave_type} ${subtype || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const overlapFrom = dateFrom && start < dateFrom ? dateFrom : start;
    const overlapTo = dateTo && end > dateTo ? dateTo : end;
    const totalDays = countInclusiveDaysIso(start, end);
    const overlapDays = countInclusiveDaysIso(overlapFrom, overlapTo);
    const rawHours = Number(lv.hours) || 0;
    const missionTimedHours = isMission
      ? rawHours > 0
        ? rawHours
        : extractMissionHoursFromNote(note)
      : 0;

    items.push({
      id: lv.id,
      emp_id: lv.emp_id,
      emp_name: empName,
      photo_url: emp?.photo_url || '',
      group_id: emp?.group_id || 0,
      group_name: groupName,
      active: emp ? emp.active : true,
      leave_type: lv.leave_type,
      leave_subtype: subtype,
      category_label: getLeaveCategoryLabel(lv),
      date_from: start,
      date_to: end,
      overlap_from: overlapFrom,
      overlap_to: overlapTo,
      total_days: totalDays,
      overlap_days: overlapDays,
      hours: rawHours,
      mission_timed_hours: missionTimedHours,
      note,
      jalali_from: gregorianToJalali(start),
      jalali_to: gregorianToJalali(end),
    });
  }

  return items.sort((a, b) => {
    const cmp = b.date_from.localeCompare(a.date_from);
    if (cmp !== 0) return cmp;
    return a.emp_name.localeCompare(b.emp_name, 'fa');
  });
}

export function summarizeLeaveReport(
  items: LeaveReportItem[],
  hoursPerDay = 8
): LeaveReportSummary {
  const safeHours = hoursPerDay > 0 ? hoursPerDay : 8;
  const empSet = new Set<string>();
  let earnedDays = 0;
  let earnedHourlyHours = 0;
  let sickDays = 0;
  let sickHourlyHours = 0;
  let missionFullDays = 0;
  let missionTimedHours = 0;
  let missionCount = 0;
  let leaveCount = 0;

  for (const it of items) {
    empSet.add(it.emp_id);
    if (it.leave_type === 'مأموریت') {
      missionCount += 1;
      if (it.mission_timed_hours > 0) {
        missionTimedHours += it.mission_timed_hours;
      } else {
        missionFullDays += it.overlap_days;
      }
    } else if (it.leave_type === 'مرخصی ساعتی') {
      leaveCount += 1;
      const h = it.hours > 0 ? it.hours : 1;
      if (it.leave_subtype === 'استعلاجی') sickHourlyHours += h;
      else earnedHourlyHours += h;
    } else {
      leaveCount += 1;
      if (it.leave_subtype === 'استعلاجی') sickDays += it.overlap_days;
      else earnedDays += it.overlap_days;
    }
  }

  const totalLeaveEquivDays =
    earnedDays + sickDays + (earnedHourlyHours + sickHourlyHours) / safeHours;

  return {
    totalRecords: items.length,
    uniqueEmployees: empSet.size,
    earnedDays,
    earnedHourlyHours: Math.round(earnedHourlyHours * 10) / 10,
    sickDays,
    sickHourlyHours: Math.round(sickHourlyHours * 10) / 10,
    missionFullDays,
    missionTimedHours: Math.round(missionTimedHours * 10) / 10,
    missionCount,
    leaveCount,
    totalLeaveEquivDays: Math.round(totalLeaveEquivDays * 100) / 100,
  };
}

export function aggregateLeaveReportByEmployee(
  items: LeaveReportItem[],
  hoursPerDay = 8
): LeaveReportEmployeeRow[] {
  const safeHours = hoursPerDay > 0 ? hoursPerDay : 8;
  const map = new Map<string, LeaveReportEmployeeRow>();

  for (const it of items) {
    let row = map.get(it.emp_id);
    if (!row) {
      row = {
        emp_id: it.emp_id,
        emp_name: it.emp_name,
        photo_url: it.photo_url,
        group_name: it.group_name,
        active: it.active,
        earned_days: 0,
        earned_hourly_hours: 0,
        sick_days: 0,
        sick_hourly_hours: 0,
        mission_days: 0,
        mission_timed_hours: 0,
        total_records: 0,
        total_equiv_days: 0,
      };
      map.set(it.emp_id, row);
    }
    row.total_records += 1;
    if (it.leave_type === 'مأموریت') {
      if (it.mission_timed_hours > 0) {
        row.mission_timed_hours += it.mission_timed_hours;
      } else {
        row.mission_days += it.overlap_days;
      }
    } else if (it.leave_type === 'مرخصی ساعتی') {
      const h = it.hours > 0 ? it.hours : 1;
      if (it.leave_subtype === 'استعلاجی') row.sick_hourly_hours += h;
      else row.earned_hourly_hours += h;
    } else {
      if (it.leave_subtype === 'استعلاجی') row.sick_days += it.overlap_days;
      else row.earned_days += it.overlap_days;
    }
  }

  return Array.from(map.values())
    .map((r) => ({
      ...r,
      earned_hourly_hours: Math.round(r.earned_hourly_hours * 10) / 10,
      sick_hourly_hours: Math.round(r.sick_hourly_hours * 10) / 10,
      mission_timed_hours: Math.round(r.mission_timed_hours * 10) / 10,
      total_equiv_days:
        Math.round(
          (r.earned_days +
            r.sick_days +
            r.mission_days +
            (r.earned_hourly_hours + r.sick_hourly_hours + r.mission_timed_hours) / safeHours) *
            100
        ) / 100,
    }))
    .sort((a, b) => b.total_equiv_days - a.total_equiv_days || a.emp_name.localeCompare(b.emp_name, 'fa'));
}
