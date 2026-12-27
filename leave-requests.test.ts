import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUserReviewRequest,
  computeHoursBetweenTimes,
  computeRequestStats,
  extractMissionHoursFromNote,
  filterRequestsForUser,
  formatDaysAndHoursFa,
  getEmployeeBonusLeaveForYear,
  hasOverlappingActiveRequest,
  inferLeaveSubtype,
  summarizeEmployeeQuota,
  validateLeaveRequestInput,
} from './leave-requests';
import { buildEmployeeYearlyAnalytics } from './employee-analytics';
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from './permissions';
import { AppDatabase, Employee, LeaveRecord, LeaveRequest } from './types';

const baseRequest: LeaveRequest = {
  id: 1,
  emp_id: '1001',
  emp_name: 'علی رضایی',
  group_id: 2,
  group_name: 'واحد مالی',
  leave_type: 'مرخصی روزانه',
  date_from: '2026-12-20',
  date_to: '2026-12-21',
  hours: 0,
  reason: 'کار شخصی',
  status: 'pending',
  submitted_by_user_id: 10,
  created_at: '2026-12-19T08:00:00Z',
  timeline: [],
};

test('canUserReviewRequest enforces admin, approver permission, and group scope', () => {
  assert.equal(
    canUserReviewRequest({ id: 1, role: 'admin', permissions: ALL_PERMISSIONS }, baseRequest),
    true
  );
  assert.equal(
    canUserReviewRequest(
      { id: 10, role: 'employee', permissions: ALL_PERMISSIONS },
      baseRequest
    ),
    false
  );
  assert.equal(
    canUserReviewRequest(
      { id: 11, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: false } },
      baseRequest
    ),
    false
  );
  // Global approver (e.g. ریاست)
  assert.equal(
    canUserReviewRequest(
      { id: 12, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [] },
      baseRequest
    ),
    true
  );
  // Scoped approver (e.g. معاون واحد مالی)
  assert.equal(
    canUserReviewRequest(
      { id: 13, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [2, 3] },
      baseRequest
    ),
    true
  );
  assert.equal(
    canUserReviewRequest(
      { id: 14, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [1] },
      baseRequest
    ),
    false
  );
  // Explicitly assigned deputy takes precedence for non-admins
  const assignedReq: LeaveRequest = {
    ...baseRequest,
    assigned_approver_user_id: 22,
    assigned_approver_name: 'معاون آموزش',
  };
  assert.equal(
    canUserReviewRequest(
      { id: 22, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [99] },
      assignedReq
    ),
    true
  );
  assert.equal(
    canUserReviewRequest(
      { id: 33, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [] },
      assignedReq
    ),
    false
  );
  assert.equal(
    canUserReviewRequest({ id: 1, role: 'admin', permissions: ALL_PERMISSIONS }, assignedReq),
    true
  );
});

test('filterRequestsForUser isolates employees strictly to their own emp_id and retains referred requests for sender', () => {
  const list: LeaveRequest[] = [
    baseRequest,
    { ...baseRequest, id: 2, emp_id: '1002', group_id: 5 },
    {
      ...baseRequest,
      id: 3,
      emp_id: '1003',
      group_id: 2,
      assigned_approver_user_id: 50,
      referred_from_user_id: 22,
    },
  ];
  const empView = filterRequestsForUser(
    { id: 10, role: 'employee', permissions: DEFAULT_USER_PERMISSIONS, emp_id: '1001' },
    list
  );
  assert.equal(empView.length, 1);
  assert.equal(empView[0].emp_id, '1001');

  const referrerView = filterRequestsForUser(
    { id: 22, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS, approve_requests: true }, approver_group_ids: [9] },
    list
  );
  assert.deepEqual(
    referrerView.map((r) => r.id),
    [3]
  );
});

test('validateLeaveRequestInput computes hourly duration from time window and validates mission', () => {
  assert.equal(computeHoursBetweenTimes('08:00', '10:30'), 2.5);
  assert.equal(computeHoursBetweenTimes('12:00', '10:00'), null);

  const hourly = validateLeaveRequestInput({
    leave_type: 'مرخصی ساعتی',
    date_from: '2026-12-22',
    time_from: '09:00',
    time_to: '11:30',
    reason: 'مراجعه به پزشک',
  });
  assert.equal(hourly.ok, true);
  assert.equal(hourly.data?.hours, 2.5);
  assert.equal(hourly.data?.date_to, '2026-12-22');

  const missionBad = validateLeaveRequestInput({
    leave_type: 'مأموریت',
    date_from: '2026-12-22',
    date_to: '2026-12-23',
    destination: '',
    reason: '',
  });
  assert.equal(missionBad.ok, false);

  const missionOk = validateLeaveRequestInput({
    leave_type: 'مأموریت',
    date_from: '2026-12-22',
    date_to: '2026-12-23',
    province: 'گلستان',
    city: 'گرگان',
    letter_number: '1405/881',
    destination: 'اداره کل',
    reason: 'جلسه هماهنگی',
  });
  assert.equal(missionOk.ok, true);
  assert.equal(missionOk.data?.province, 'گلستان');
  assert.equal(missionOk.data?.city, 'گرگان');
  assert.equal(missionOk.data?.letter_number, '1405/881');
  assert.equal(missionOk.data?.destination, 'گلستان - گرگان (اداره کل)');
});

test('hasOverlappingActiveRequest blocks duplicate dates but allows non-overlapping hourly windows', () => {
  const existing: LeaveRequest[] = [
    {
      ...baseRequest,
      id: 1,
      leave_type: 'مرخصی ساعتی',
      date_from: '2026-12-22',
      date_to: '2026-12-22',
      hours: 2,
      time_from: '08:00',
      time_to: '10:00',
      status: 'pending',
    },
    {
      ...baseRequest,
      id: 2,
      date_from: '2026-12-25',
      date_to: '2026-12-26',
      status: 'rejected',
    },
  ];
  // Same day, overlapping clock -> blocked
  assert.ok(
    hasOverlappingActiveRequest(existing, {
      emp_id: '1001',
      leave_type: 'مرخصی ساعتی',
      date_from: '2026-12-22',
      date_to: '2026-12-22',
      time_from: '09:00',
      time_to: '11:00',
    })
  );
  // Same day, disjoint clock -> allowed
  assert.equal(
    hasOverlappingActiveRequest(existing, {
      emp_id: '1001',
      leave_type: 'مرخصی ساعتی',
      date_from: '2026-12-22',
      date_to: '2026-12-22',
      time_from: '12:00',
      time_to: '14:00',
    }),
    null
  );
  // Rejected request dates -> allowed to re-apply
  assert.equal(
    hasOverlappingActiveRequest(existing, {
      emp_id: '1001',
      leave_type: 'مرخصی روزانه',
      date_from: '2026-12-25',
      date_to: '2026-12-26',
    }),
    null
  );
});

test('summarizeEmployeeQuota and computeRequestStats calculate accurate Jalali-year totals', () => {
  const leaves: LeaveRecord[] = [
    { id: 1, emp_id: '1001', date_from: '2026-12-10', date_to: '2026-12-11', leave_type: 'مرخصی روزانه', hours: 0, note: '' },
    { id: 2, emp_id: '1001', date_from: '2026-12-15', date_to: '2026-12-15', leave_type: 'مرخصی ساعتی', hours: 2.5, note: '' },
    { id: 3, emp_id: '1001', date_from: '2026-12-18', date_to: '2026-12-19', leave_type: 'مأموریت', hours: 0, note: '' },
    { id: 4, emp_id: '1002', date_from: '2026-12-18', date_to: '2026-12-19', leave_type: 'مأموریت', hours: 0, note: '' },
  ];
  const reqs: LeaveRequest[] = [
    baseRequest,
    { ...baseRequest, id: 2, status: 'approved' },
    { ...baseRequest, id: 3, status: 'rejected' },
    { ...baseRequest, id: 4, status: 'cancelled' },
  ];
  const quota = summarizeEmployeeQuota('1001', leaves, reqs, '2026-12-24');
  assert.equal(quota.dailyLeaveDays, 2);
  assert.equal(quota.hourlyLeaveHours, 2.5);
  assert.equal(quota.missionDays, 2);
  assert.equal(quota.pendingCount, 1);
  assert.equal(quota.approvedCount, 1);
  assert.equal(quota.rejectedCount, 1);

  const stats = computeRequestStats(reqs);
  assert.deepEqual(stats, { total: 4, pending: 1, approved: 1, rejected: 1, cancelled: 1 });
});

test('formatDaysAndHoursFa, inferLeaveSubtype, extractMissionHoursFromNote, and bonus lookup', () => {
  assert.equal(formatDaysAndHoursFa(27.5, 8), '۲۷ روز و ۴ ساعت');
  assert.equal(formatDaysAndHoursFa(30, 8), '۳۰ روز');
  assert.equal(formatDaysAndHoursFa(0.25, 8), '۲ ساعت');
  assert.equal(formatDaysAndHoursFa(0, 8), '۰ روز');
  assert.equal(formatDaysAndHoursFa(-1.5, 8), '−۱ روز و ۴ ساعت');

  assert.equal(
    inferLeaveSubtype({ leave_type: 'مرخصی روزانه', note: 'مرخصی استعلاجی با گواهی پزشکی' }),
    'استعلاجی'
  );
  assert.equal(
    inferLeaveSubtype({ leave_type: 'مرخصی روزانه', leave_subtype: 'استعلاجی', note: 'استراحت' }),
    'استعلاجی'
  );
  assert.equal(inferLeaveSubtype({ leave_type: 'مرخصی روزانه', note: 'سفر' }), 'استحقاقی');
  assert.equal(inferLeaveSubtype({ leave_type: 'مأموریت', note: 'پزشک' }), undefined);

  assert.equal(extractMissionHoursFromNote('مأموریت اداری ساعت 08:30 تا 12:00'), 3.5);
  assert.equal(extractMissionHoursFromNote('مأموریت روزانه تهران'), 0);

  assert.equal(getEmployeeBonusLeaveForYear({ '1405': 2 }, 1405), 2);
  assert.equal(getEmployeeBonusLeaveForYear({ '1405': 99 }, 1405), 30);
  assert.equal(getEmployeeBonusLeaveForYear(undefined, 1405), 0);
});

test('summarizeEmployeeQuota handles 30-day earned base, bonus gift days, sick leave, and timed missions', () => {
  const leaves: LeaveRecord[] = [
    { id: 1, emp_id: '1001', date_from: '2026-12-01', date_to: '2026-12-03', leave_type: 'مرخصی روزانه', leave_subtype: 'استحقاقی', hours: 0, note: '' },
    { id: 2, emp_id: '1001', date_from: '2026-12-05', date_to: '2026-12-05', leave_type: 'مرخصی ساعتی', hours: 4, note: '' },
    { id: 3, emp_id: '1001', date_from: '2026-12-08', date_to: '2026-12-12', leave_type: 'مرخصی روزانه', hours: 0, note: 'استعلاجی - بستری' },
    { id: 4, emp_id: '1001', date_from: '2026-12-15', date_to: '2026-12-16', leave_type: 'مأموریت', hours: 0, note: 'جلسه استان' },
    { id: 5, emp_id: '1001', date_from: '2026-12-18', date_to: '2026-12-18', leave_type: 'مأموریت', hours: 0, note: 'ساعت 09:00 تا 12:30' },
  ];
  const reqs: LeaveRequest[] = [
    { ...baseRequest, id: 10, leave_type: 'مرخصی روزانه', date_from: '2026-12-20', date_to: '2026-12-21', status: 'pending' },
    { ...baseRequest, id: 11, leave_type: 'مرخصی روزانه', leave_subtype: 'استعلاجی', date_from: '2026-12-22', date_to: '2026-12-23', status: 'pending' },
  ];
  const quota = summarizeEmployeeQuota('1001', leaves, reqs, '2026-12-24', {
    baseEarnedDays: 30,
    bonusEarnedDays: 2,
    hoursPerDay: 8,
  });
  assert.equal(quota.baseEarnedDays, 30);
  assert.equal(quota.bonusEarnedDays, 2);
  assert.equal(quota.totalEarnedDays, 32);
  assert.equal(quota.usedEarnedTotalDays, 3.5);
  assert.equal(quota.remainingEarnedDays, 28.5);
  assert.equal(quota.pendingEarnedDays, 2);
  assert.equal(quota.sickLeaveDays, 5);
  assert.equal(quota.missionFullDays, 2);
  assert.equal(quota.missionTimedHours, 3.5);
  assert.equal(quota.missionCount, 2);
});

test('buildEmployeeYearlyAnalytics computes attendance KPIs and monthly points', () => {
  const emp: Employee = {
    emp_id: '1001',
    name: 'علی رضایی',
    role_title: 'کارشناس',
    department: 'اداری',
    group_id: 1,
    shift_id: 1,
    photo_url: '',
    active: true,
    phone: '',
    hire_date: '2024-03-21',
    bonus_leave_by_year: { '1405': 3 },
  };
  const db: AppDatabase = {
    employees: [emp],
    groups: [{ id: 1, name: 'اداری', description: '', color: '#2563eb', default_shift_id: 1 }],
    shifts: [{
      id: 1,
      name: 'صبح',
      start_time: '08:00',
      end_time: '16:00',
      grace_minutes: 10,
      min_overtime_minutes: 15,
      break_minutes: 0,
      thursday_mode: 'off',
      thursday_end_time: '12:00',
      friday_off: true,
    }],
    logs: [
      { id: 1, emp_id: '1001', punch_datetime: '2026-03-22 08:00:00', punch_date: '2026-03-22', punch_time: '08:00:00', source: 'device' },
      { id: 2, emp_id: '1001', punch_datetime: '2026-03-22 16:30:00', punch_date: '2026-03-22', punch_time: '16:30:00', source: 'device' },
    ],
    leaves: [
      { id: 1, emp_id: '1001', date_from: '2026-03-23', date_to: '2026-03-23', leave_type: 'مأموریت', hours: 4, note: 'جلسه' },
    ],
    holidays: [],
    schedule_overrides: [],
    leave_requests: [],
    settings: {
      company_name: 'سازمان نمونه',
      device_ip: '',
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 0,
      last_sync_at: '',
      last_sync_status: '',
      annual_earned_leave_days: 30,
      leave_hours_per_day: 8,
    },
    messenger: {
      provider: 'shad',
      default_chat_id: '',
      notify_incomplete: false,
      notify_absent: false,
      notify_delay: false,
      message_template: '',
    },
    messenger_logs: [],
    nextGroupId: 2,
    nextShiftId: 2,
    nextLogId: 3,
    nextLeaveId: 2,
    nextScheduleOverrideId: 1,
    nextMessengerLogId: 1,
    nextLeaveRequestId: 1,
  };
  const quota = summarizeEmployeeQuota('1001', db.leaves, [], '2026-03-25', {
    baseEarnedDays: 30,
    bonusEarnedDays: 3,
    hoursPerDay: 8,
  });
  const analytics = buildEmployeeYearlyAnalytics(db, emp, '2026-03-25', quota);
  assert.equal(analytics.jalaliYear, 1405);
  assert.equal(analytics.monthly.length, 12);
  assert.equal(analytics.monthly[0].missionHours, 4);
  assert.ok(analytics.totalWorkedMins >= 480);
  assert.ok(analytics.insights.length > 0);
});
