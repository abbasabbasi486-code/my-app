import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateLeaveReportByEmployee,
  buildLeaveReportItems,
  countInclusiveDaysIso,
  summarizeLeaveReport,
} from './leave-report';
import { Employee, LeaveRecord, WorkGroup } from './types';

const groups: WorkGroup[] = [
  { id: 1, name: 'اداری', description: '', color: '#2563eb', default_shift_id: 1 },
  { id: 2, name: 'آموزش', description: '', color: '#16a34a', default_shift_id: 1 },
];

const employees: Employee[] = [
  {
    emp_id: '101',
    name: 'علی رضایی',
    role_title: 'کارشناس',
    phone: '',
    department: 'اداری',
    group_id: 1,
    shift_id: 1,
    photo_url: '',
    active: true,
    hire_date: '2024-01-01',
  },
  {
    emp_id: '102',
    name: 'سارا محمدی',
    role_title: 'معاون',
    phone: '',
    department: 'آموزش',
    group_id: 2,
    shift_id: 1,
    photo_url: '',
    active: true,
    hire_date: '2024-01-01',
  },
];

const leaves: LeaveRecord[] = [
  {
    id: 1,
    emp_id: '101',
    date_from: '2026-12-01',
    date_to: '2026-12-05',
    leave_type: 'مرخصی روزانه',
    leave_subtype: 'استحقاقی',
    hours: 0,
    note: 'سفر خانوادگی',
  },
  {
    id: 2,
    emp_id: '101',
    date_from: '2026-12-10',
    date_to: '2026-12-10',
    leave_type: 'مرخصی ساعتی',
    leave_subtype: 'استحقاقی',
    hours: 3,
    note: 'امور شخصی',
  },
  {
    id: 3,
    emp_id: '102',
    date_from: '2026-12-04',
    date_to: '2026-12-06',
    leave_type: 'مأموریت',
    hours: 0,
    note: 'گلستان - گرگان (شماره نامه: 1405/202)',
  },
  {
    id: 4,
    emp_id: '102',
    date_from: '2026-12-08',
    date_to: '2026-12-08',
    leave_type: 'مأموریت',
    hours: 0,
    note: 'جلسه ساعت 09:00 تا 13:00',
  },
  {
    id: 5,
    emp_id: '102',
    date_from: '2026-12-11',
    date_to: '2026-12-12',
    leave_type: 'مرخصی روزانه',
    leave_subtype: 'استعلاجی',
    hours: 0,
    note: 'استراحت پزشکی',
  },
];

test('countInclusiveDaysIso counts inclusive date spans accurately', () => {
  assert.equal(countInclusiveDaysIso('2026-12-01', '2026-12-01'), 1);
  assert.equal(countInclusiveDaysIso('2026-12-01', '2026-12-05'), 5);
  assert.equal(countInclusiveDaysIso('2026-12-05', '2026-12-01'), 0);
});

test('buildLeaveReportItems clips overlapping dates and applies category/group/search filters', () => {
  const items = buildLeaveReportItems(leaves, employees, groups, {
    dateFrom: '2026-12-03',
    dateTo: '2026-12-10',
  });
  assert.equal(items.length, 4);
  const aliDaily = items.find((i) => i.id === 1);
  assert.equal(aliDaily?.total_days, 5);
  assert.equal(aliDaily?.overlap_days, 3); // Dec 3, 4, 5

  const missionsOnly = buildLeaveReportItems(leaves, employees, groups, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    category: 'mission',
  });
  assert.deepEqual(
    missionsOnly.map((m) => m.id).sort(),
    [3, 4]
  );

  const byLetter = buildLeaveReportItems(leaves, employees, groups, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    search: '1405/202',
  });
  assert.equal(byLetter.length, 1);
  assert.equal(byLetter[0].id, 3);

  const sickOnly = buildLeaveReportItems(leaves, employees, groups, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    category: 'sick',
  });
  assert.equal(sickOnly.length, 1);
  assert.equal(sickOnly[0].id, 5);
});

test('summarizeLeaveReport and aggregateLeaveReportByEmployee compute accurate totals', () => {
  const items = buildLeaveReportItems(leaves, employees, groups, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-15',
  });
  const summary = summarizeLeaveReport(items, 8);
  assert.equal(summary.totalRecords, 5);
  assert.equal(summary.uniqueEmployees, 2);
  assert.equal(summary.earnedDays, 5);
  assert.equal(summary.earnedHourlyHours, 3);
  assert.equal(summary.sickDays, 2);
  assert.equal(summary.missionFullDays, 3);
  assert.equal(summary.missionTimedHours, 4);
  assert.equal(summary.missionCount, 2);
  assert.equal(summary.leaveCount, 3);

  const byEmp = aggregateLeaveReportByEmployee(items, 8);
  assert.equal(byEmp.length, 2);
  assert.equal(byEmp[0].emp_id, '102'); // 2 sick + 3 mission + 0.5 timed = 5.5
  assert.equal(byEmp[0].total_equiv_days, 5.5);
  assert.equal(byEmp[1].emp_id, '101'); // 5 earned + 0.375 hourly = 5.38
  assert.equal(byEmp[1].total_equiv_days, 5.38);
});
