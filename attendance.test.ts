import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateReport,
  deduplicatePunches,
  detectLeaveConflicts,
  formatMessengerMessage,
  formatVerifyTypeFa,
  parseUsbAttlog,
  resolveEffectiveShift,
} from './attendance';
import { AppDatabase } from './types';

function makeTestDb(): AppDatabase {
  return {
    settings: {
      device_ip: '192.168.1.201',
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 5,
      last_sync_at: '',
      last_sync_status: '',
      company_name: 'تست',
    },
    shifts: [
      {
        id: 1,
        name: 'شیفت اداری',
        start_time: '08:00',
        end_time: '17:00',
        grace_minutes: 15,
        min_overtime_minutes: 30,
        break_minutes: 0,
        thursday_mode: 'half',
        thursday_end_time: '13:00',
        friday_off: true,
      },
    ],
    groups: [
      { id: 1, name: 'اداری', description: '', color: '#1d4ed8', default_shift_id: 1 },
      { id: 2, name: 'فنی', description: '', color: '#0f766e', default_shift_id: 1 },
    ],
    employees: [
      {
        emp_id: '1',
        name: 'علی رضایی',
        role_title: 'کارشناس',
        phone: '',
        department: 'اداری',
        group_id: 1,
        shift_id: 1,
        photo_url: '',
        active: true,
        hire_date: '2025-01-01',
      },
      {
        emp_id: '2',
        name: 'سعید غیرفعال',
        role_title: 'کارشناس',
        phone: '',
        department: 'فنی',
        group_id: 2,
        shift_id: 1,
        photo_url: '',
        active: false,
        hire_date: '2025-01-01',
      },
    ],
    logs: [],
    leaves: [],
    holidays: [],
    nextShiftId: 2,
    nextGroupId: 3,
    nextLogId: 1,
    nextLeaveId: 1,
  };
}

test('deduplicatePunches merges scans less than 2 minutes apart', () => {
  const deduped = deduplicatePunches(['08:00:10', '08:01:05', '08:02:00', '17:00:00'], 2);
  assert.deepEqual(deduped, ['08:00', '08:02', '17:00']);
});

test('parseUsbAttlog parses ST-Face tab/comma/space formats and verify_type', () => {
  const raw = `101\t2026-12-23 08:05:12\t255\t15\n102,2026/12/23,17:10`;
  const rows = parseUsbAttlog(raw);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].emp_id, '101');
  assert.equal(rows[0].punch_datetime, '2026-12-23 08:05:12');
  assert.equal(rows[0].verify_type, 15);
  assert.equal(rows[1].emp_id, '102');
  assert.equal(rows[1].punch_date, '2026-12-23');
  assert.equal(rows[1].punch_time, '17:10:00');
  assert.equal(rows[1].verify_type, undefined);
  assert.equal(formatVerifyTypeFa(15, 'device'), 'چهره');
  assert.equal(formatVerifyTypeFa(1, 'device'), 'اثر انگشت');
  assert.equal(formatVerifyTypeFa(0, 'device'), 'رمز عبور');
  assert.equal(formatVerifyTypeFa(2, 'device'), 'کارت');
  assert.equal(formatVerifyTypeFa(undefined, 'manual'), 'دستی');
});

test('calculateReport computes late, hourly leave deduction, overtime, incomplete, and group summary', () => {
  const db = makeTestDb();
  // 2026-12-23 is Wednesday (working day)
  db.logs.push(
    { id: 1, emp_id: '1', punch_date: '2026-12-23', punch_time: '08:45:00', punch_datetime: '2026-12-23 08:45:00', source: 'device', verify_type: 15 },
    { id: 2, emp_id: '1', punch_date: '2026-12-23', punch_time: '18:00:00', punch_datetime: '2026-12-23 18:00:00', source: 'device', verify_type: 1 },
    // 2026-12-22 incomplete single punch
    { id: 3, emp_id: '1', punch_date: '2026-12-22', punch_time: '08:00:00', punch_datetime: '2026-12-22 08:00:00', source: 'manual' }
  );
  // Cover 30 mins of late arrival with hourly leave
  db.leaves.push({
    id: 1,
    emp_id: '1',
    date_from: '2026-12-23',
    date_to: '2026-12-23',
    leave_type: 'مرخصی ساعتی',
    hours: 0.5,
    note: 'ترافیک',
  });

  const rep = calculateReport(db, {
    dateFrom: '2026-12-22',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
    includeInactive: false,
  });

  assert.equal(rep.stats.active_employees, 1);
  assert.equal(rep.monthly.length, 1);
  const wed = rep.daily.find((d) => d.date === '2026-12-23')!;
  assert.equal(wed.late_mins, 15); // 45m late - 30m hourly leave
  assert.equal(wed.overtime_mins, 60); // 18:00 vs 17:00 (> 30m min OT)
  assert.equal(wed.status, 'تأخیر/تعجیل');
  assert.equal(wed.verify_summary, 'چهره · اثر انگشت');
  assert.deepEqual(
    wed.punch_details?.map((p) => ({ time: p.time, method: p.method })),
    [
      { time: '08:45', method: 'چهره' },
      { time: '18:00', method: 'اثر انگشت' },
    ]
  );

  const tue = rep.daily.find((d) => d.date === '2026-12-22')!;
  assert.equal(tue.status, 'تردد ناقص');
  assert.equal(tue.verify_summary, 'دستی');

  // Include inactive employees should bring count to 2
  const repAll = calculateReport(db, {
    dateFrom: '2026-12-23',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
    includeInactive: true,
  });
  assert.equal(repAll.monthly.length, 2);
  assert.equal(repAll.groups.length, 2);
});

test('calculateReport treats holiday punches as holiday overtime and Thursday half-day properly', () => {
  const db = makeTestDb();
  // 2026-12-24 is Thursday (half-day 08:00-13:00), 2026-12-25 is Friday (off)
  db.holidays.push({ h_date: '2026-12-23', title: 'تعطیل آزمایشی', source: 'custom' });
  db.logs.push(
    { id: 1, emp_id: '1', punch_date: '2026-12-23', punch_time: '09:00:00', punch_datetime: '2026-12-23 09:00:00', source: 'device' },
    { id: 2, emp_id: '1', punch_date: '2026-12-23', punch_time: '13:00:00', punch_datetime: '2026-12-23 13:00:00', source: 'device' },
    { id: 3, emp_id: '1', punch_date: '2026-12-24', punch_time: '08:00:00', punch_datetime: '2026-12-24 08:00:00', source: 'device' },
    { id: 4, emp_id: '1', punch_date: '2026-12-24', punch_time: '13:00:00', punch_datetime: '2026-12-24 13:00:00', source: 'device' }
  );

  const rep = calculateReport(db, {
    dateFrom: '2026-12-23',
    dateTo: '2026-12-25',
    todayIso: '2026-12-25',
  });

  const holWork = rep.daily.find((d) => d.date === '2026-12-23')!;
  assert.equal(holWork.status, 'تعطیل‌کاری');
  assert.equal(holWork.overtime_mins, 240);

  const thu = rep.daily.find((d) => d.date === '2026-12-24')!;
  assert.equal(thu.status, 'عادی');
  assert.equal(thu.expected_mins, 300);

  const fri = rep.daily.find((d) => d.date === '2026-12-25')!;
  assert.equal(fri.status, 'تعطیل');
});

test('calculateReport produces accurate analytical rankings, averages, and verify breakdown', () => {
  const db = makeTestDb();
  db.employees.push({
    emp_id: '3',
    name: 'زهرا منظم',
    role_title: 'کارشناس',
    phone: '',
    department: 'اداری',
    group_id: 1,
    shift_id: 1,
    photo_url: '',
    active: true,
    hire_date: '2025-01-01',
  });
  db.logs.push(
    // Emp 3: on time both days with face
    { id: 1, emp_id: '3', punch_date: '2026-12-22', punch_time: '08:00:00', punch_datetime: '2026-12-22 08:00:00', source: 'device', verify_type: 15 },
    { id: 2, emp_id: '3', punch_date: '2026-12-22', punch_time: '17:00:00', punch_datetime: '2026-12-22 17:00:00', source: 'device', verify_type: 15 },
    { id: 3, emp_id: '3', punch_date: '2026-12-23', punch_time: '08:00:00', punch_datetime: '2026-12-23 08:00:00', source: 'device', verify_type: 15 },
    { id: 4, emp_id: '3', punch_date: '2026-12-23', punch_time: '17:00:00', punch_datetime: '2026-12-23 17:00:00', source: 'device', verify_type: 15 },
    // Emp 1: absent on 2026-12-22, late + overtime on 2026-12-23 with fingerprint
    { id: 5, emp_id: '1', punch_date: '2026-12-23', punch_time: '08:40:00', punch_datetime: '2026-12-23 08:40:00', source: 'device', verify_type: 1 },
    { id: 6, emp_id: '1', punch_date: '2026-12-23', punch_time: '18:00:00', punch_datetime: '2026-12-23 18:00:00', source: 'device', verify_type: 1 }
  );

  const rep = calculateReport(db, {
    dateFrom: '2026-12-22',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
  });

  assert.equal(rep.analytics.most_punctual?.emp_id, '3');
  assert.equal(rep.analytics.most_punctual?.punctuality_score, 100);
  assert.equal(rep.analytics.top_overtime?.emp_id, '1');
  assert.equal(rep.analytics.needs_attention?.emp_id, '1');
  assert.equal(rep.analytics.total_punches, 6);
  assert.equal(rep.analytics.verify_breakdown[0].method, 'چهره');
  assert.equal(rep.analytics.verify_breakdown[0].count, 4);
  assert.equal(rep.analytics.verify_breakdown[1].method, 'اثر انگشت');
  assert.equal(rep.analytics.verify_breakdown[1].count, 2);
  assert.equal(rep.analytics.avg_in_time, '08:13');
  assert.equal(rep.analytics.avg_out_time, '17:20');
  assert.equal(rep.analytics.rankings.length, 2);
  assert.equal(rep.analytics.rankings[0].rank, 1);
  assert.equal(rep.analytics.rankings[0].emp_id, '3');
  assert.ok(rep.analytics.insights.length >= 2);
});

test('detectLeaveConflicts blocks full-day mission/leave on present days and flags overlapping leaves', () => {
  const db = makeTestDb();
  db.logs.push(
    { id: 1, emp_id: '1', punch_date: '2026-12-23', punch_time: '08:03:00', punch_datetime: '2026-12-23 08:03:00', source: 'device', verify_type: 15 },
    { id: 2, emp_id: '1', punch_date: '2026-12-23', punch_time: '13:07:00', punch_datetime: '2026-12-23 13:07:00', source: 'device', verify_type: 1 }
  );

  // Full-day mission on a day with real punches must be blocking
  const fullMissionCheck = detectLeaveConflicts(db, {
    emp_id: '1',
    date_from: '2026-12-23',
    date_to: '2026-12-23',
    leave_type: 'مأموریت',
  });
  assert.equal(fullMissionCheck.hasBlockingConflict, true);
  assert.equal(fullMissionCheck.conflicts[0].kind, 'present_full');
  assert.ok(fullMissionCheck.conflicts[0].message.includes('08:03'));
  assert.ok(fullMissionCheck.conflicts[0].message.includes('چهره'));
  assert.ok(fullMissionCheck.conflicts[0].message.includes('اثر انگشت'));

  // Hourly leave on a present day should warn (not block)
  const hourlyCheck = detectLeaveConflicts(db, {
    emp_id: '1',
    date_from: '2026-12-23',
    date_to: '2026-12-23',
    leave_type: 'مرخصی ساعتی',
  });
  assert.equal(hourlyCheck.hasBlockingConflict, false);
  assert.equal(hourlyCheck.hasWarning, true);

  // If forced full-day mission exists, report must flag has_leave_conflict and expose in/out verify methods
  db.leaves.push({
    id: 1,
    emp_id: '1',
    date_from: '2026-12-23',
    date_to: '2026-12-23',
    leave_type: 'مأموریت',
    hours: 0,
    note: 'بازدید',
  });
  const overlapCheck = detectLeaveConflicts(db, {
    emp_id: '1',
    date_from: '2026-12-23',
    date_to: '2026-12-23',
    leave_type: 'مرخصی روزانه',
  });
  assert.equal(overlapCheck.hasBlockingConflict, true);
  assert.ok(overlapCheck.conflicts.some((c) => c.kind === 'overlap_leave'));

  const rep = calculateReport(db, {
    dateFrom: '2026-12-23',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
  });
  const row = rep.daily[0];
  assert.equal(row.in_verify_method, 'چهره');
  assert.equal(row.out_verify_method, 'اثر انگشت');
  assert.equal(row.has_leave_conflict, true);
  assert.ok(row.note.includes('تداخل'));
});

test('calculateReport applies seasonal date-range schedule overrides across transition boundary', () => {
  const db = makeTestDb();
  db.schedule_overrides = [
    {
      id: 1,
      title: 'ساعت سه‌ماهه اول (۸ تا ۱۳)',
      date_from: '2026-09-23',
      date_to: '2026-12-21',
      scope: 'all',
      target_id: 0,
      start_time: '08:00',
      end_time: '13:00',
      grace_minutes: 10,
      min_overtime_minutes: 30,
      break_minutes: 0,
      thursday_mode: 'half',
      thursday_end_time: '12:00',
      friday_off: true,
    },
    {
      id: 2,
      title: 'ساعت جدید (۷ تا ۱۴)',
      date_from: '2026-12-22',
      date_to: '2027-03-20',
      scope: 'all',
      target_id: 0,
      start_time: '07:00',
      end_time: '14:00',
      grace_minutes: 10,
      min_overtime_minutes: 30,
      break_minutes: 0,
      thursday_mode: 'half',
      thursday_end_time: '13:00',
      friday_off: true,
    },
    {
      id: 3,
      title: 'استثنای گروه اداری',
      date_from: '2026-12-22',
      date_to: '2026-12-22',
      scope: 'group',
      target_id: 1,
      start_time: '07:30',
      end_time: '14:30',
      grace_minutes: 5,
      min_overtime_minutes: 30,
      break_minutes: 0,
      thursday_mode: 'half',
      thursday_end_time: '13:00',
      friday_off: true,
    },
  ];

  // Priority check: group override beats global override on 2026-12-22
  const resolvedGroup = resolveEffectiveShift(
    db.shifts[0],
    db.employees[0],
    '2026-12-22',
    db.schedule_overrides
  );
  assert.equal(resolvedGroup.shift.start_time, '07:30');
  assert.equal(resolvedGroup.shift.end_time, '14:30');

  // Punches on 2026-12-21 (08:00-13:00) and 2026-12-23 (07:00-14:00) should both be on time!
  db.logs.push(
    { id: 1, emp_id: '1', punch_date: '2026-12-21', punch_time: '08:00:00', punch_datetime: '2026-12-21 08:00:00', source: 'device' },
    { id: 2, emp_id: '1', punch_date: '2026-12-21', punch_time: '13:00:00', punch_datetime: '2026-12-21 13:00:00', source: 'device' },
    { id: 3, emp_id: '1', punch_date: '2026-12-23', punch_time: '07:00:00', punch_datetime: '2026-12-23 07:00:00', source: 'device' },
    { id: 4, emp_id: '1', punch_date: '2026-12-23', punch_time: '14:00:00', punch_datetime: '2026-12-23 14:00:00', source: 'device' }
  );

  const rep = calculateReport(db, {
    dateFrom: '2026-12-21',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
  });

  const dayOld = rep.daily.find((d) => d.date === '2026-12-21')!;
  assert.equal(dayOld.shift_window, '08:00 تا 13:00');
  assert.equal(dayOld.expected_mins, 300);
  assert.equal(dayOld.status, 'عادی');
  assert.equal(dayOld.schedule_override_title, 'ساعت سه‌ماهه اول (۸ تا ۱۳)');

  const dayNew = rep.daily.find((d) => d.date === '2026-12-23')!;
  assert.equal(dayNew.shift_window, '07:00 تا 14:00');
  assert.equal(dayNew.expected_mins, 420);
  assert.equal(dayNew.status, 'عادی');
  assert.equal(dayNew.schedule_override_title, 'ساعت جدید (۷ تا ۱۴)');
});

test('formatMessengerMessage replaces all template tokens cleanly', () => {
  const msg = formatMessengerMessage(
    'سلام {name} ({emp_id}) - {date} - {status} - {punches} - {shift}',
    {
      name: 'علی رضایی',
      emp_id: '101',
      jalali_date: '1405/10/02',
      status: 'تردد ناقص',
      all_punches: '08:05',
      shift_window: '08:00 تا 13:00',
    }
  );
  assert.equal(
    msg,
    'سلام علی رضایی (101) - 1405/10/02 - تردد ناقص - 08:05 - 08:00 تا 13:00'
  );
});

test('parseUsbAttlog and calculateReport handle ST-Face 130 leave/mission punch_state and new analytics fields', () => {
  const raw = [
    '1\t2026-12-23 08:00:00\t0\t15\t12',
    '1\t2026-12-23 11:00:00\t2\t15\t0',
    '1\t2026-12-23 12:00:00\t3\t15\t0',
    '1\t2026-12-23 17:00:00\t1\t15\t0',
    '1\t2026-12-22 08:30:00\t4\t1\t5',
    '1\t2026-12-22 14:30:00\t5\t1\t5',
  ].join('\n');

  const parsed = parseUsbAttlog(raw);
  assert.equal(parsed.length, 6);
  assert.equal(parsed[0].punch_state, 0);
  assert.equal(parsed[0].work_code, 12);
  assert.equal(parsed[1].punch_state, 2);
  assert.equal(parsed[2].punch_state, 3);
  assert.equal(parsed[4].punch_state, 4);
  assert.equal(parsed[4].work_code, 5);

  const db = makeTestDb();
  parsed.forEach((p, idx) => {
    db.logs.push({
      id: idx + 1,
      emp_id: p.emp_id,
      punch_date: p.punch_date,
      punch_time: p.punch_time,
      punch_datetime: p.punch_datetime,
      source: 'device',
      verify_type: p.verify_type,
      punch_state: p.punch_state,
      work_code: p.work_code,
    });
  });

  // Also add an explicit daily leave for analytics breakdown
  db.leaves.push({
    id: 1,
    emp_id: '1',
    date_from: '2026-12-21',
    date_to: '2026-12-21',
    leave_type: 'مرخصی روزانه',
    hours: 0,
    note: 'استحقاقی',
  });

  const rep = calculateReport(db, {
    dateFrom: '2026-12-21',
    dateTo: '2026-12-23',
    todayIso: '2026-12-23',
  });

  const tue = rep.daily.find((d) => d.date === '2026-12-22')!;
  assert.equal(tue.status, 'مأموریت');
  assert.equal(tue.device_mission_mins, 360);
  assert.ok(tue.note.includes('مأموریت دستگاه'));
  assert.equal(tue.punch_details?.[0].state_label, 'مأموریت/خروج (کد 5)');

  const wed = rep.daily.find((d) => d.date === '2026-12-23')!;
  assert.equal(wed.device_leave_mins, 60);
  assert.ok(wed.note.includes('مرخصی دستگاه'));
  assert.equal(wed.punch_details?.[1].state_label, 'خروج مرخصی');
  assert.equal(wed.punch_details?.[2].state_label, 'ورود مرخصی');

  assert.equal(rep.analytics.total_daily_leave_days, 1);
  assert.equal(rep.analytics.total_device_leave_events, 2);
  assert.equal(rep.analytics.total_device_mission_events, 2);
  assert.ok(rep.analytics.weekday_stats.length > 0);
  assert.ok(rep.analytics.hours_trend.length === 3);
  assert.ok(rep.analytics.device_state_breakdown.length >= 4);
  assert.ok(rep.analytics.leave_breakdown.some((b) => b.leave_type === 'مرخصی روزانه'));
  assert.ok(rep.analytics.top_leave_list.length >= 1);
});
