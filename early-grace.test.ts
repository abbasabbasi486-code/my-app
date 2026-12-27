import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateReport, resolveEffectiveShift } from './attendance';
import { AppDatabase } from './types';

function makeDb(earlyGrace: number, scheduleOverrides: AppDatabase['schedule_overrides'] = []): AppDatabase {
  return {
    settings: {
      device_ip: '',
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 5,
      last_sync_at: '',
      last_sync_status: '',
      company_name: 'تست فرجه تعجیل',
    },
    shifts: [
      {
        id: 1,
        name: 'شیفت صبح',
        start_time: '08:00',
        end_time: '13:00',
        grace_minutes: 10,
        early_grace_minutes: earlyGrace,
        min_overtime_minutes: 30,
        break_minutes: 0,
        thursday_mode: 'work',
        thursday_end_time: '13:00',
        friday_off: true,
      },
    ],
    groups: [],
    employees: [
      {
        emp_id: '1',
        name: 'کاربر آزمایشی',
        role_title: 'کارشناس',
        phone: '',
        department: 'عمومی',
        group_id: 0,
        shift_id: 1,
        photo_url: '',
        active: true,
        hire_date: '2026-01-01',
      },
    ],
    logs: [],
    leaves: [],
    holidays: [],
    schedule_overrides: scheduleOverrides,
    nextShiftId: 2,
    nextGroupId: 1,
    nextLogId: 1,
    nextLeaveId: 1,
  } as unknown as AppDatabase;
}

function runCase(db: AppDatabase, outTime: string) {
  db.logs.push({
    id: 100 + db.logs.length,
    emp_id: '1',
    punch_date: '2026-12-21',
    punch_time: outTime,
    punch_datetime: `2026-12-21 ${outTime}`,
    source: 'manual',
  });
}

test('early exit respects early_grace_minutes grace threshold', () => {
  const db1 = makeDb(15);
  runCase(db1, '08:05');
  runCase(db1, '12:50'); // 10 mins before 13:00, within 15-min grace
  const r1 = calculateReport(db1, { dateFrom: '2026-12-21', dateTo: '2026-12-21', todayIso: '2026-12-26' });
  const row1 = r1.daily.find((d) => d.emp_id === '1')!;
  assert.equal(row1.early_mins, 0);
  assert.equal(row1.late_mins, 0);
  assert.equal(row1.status, 'عادی');

  const db2 = makeDb(15);
  runCase(db2, '08:05');
  runCase(db2, '12:40'); // 20 mins before 13:00, exceeds 15-min grace
  const r2 = calculateReport(db2, { dateFrom: '2026-12-21', dateTo: '2026-12-21', todayIso: '2026-12-26' });
  const row2 = r2.daily.find((d) => d.emp_id === '1')!;
  assert.equal(row2.early_mins, 20);
  assert.equal(row2.status, 'تأخیر/تعجیل');
});

test('early grace inherits base shift inside schedule override unless overridden', () => {
  const db = makeDb(20, [
    {
      id: 9,
      title: 'بازه تست',
      date_from: '2026-12-20',
      date_to: '2026-12-25',
      scope: 'all',
      target_id: 0,
      start_time: '08:30',
      end_time: '13:00',
      grace_minutes: 10,
      min_overtime_minutes: 30,
      break_minutes: 0,
      thursday_mode: 'work',
      thursday_end_time: '13:00',
      friday_off: true,
    } as NonNullable<AppDatabase['schedule_overrides']>[number],
  ]);
  const eff = resolveEffectiveShift(db.shifts[0], db.employees[0], '2026-12-21', db.schedule_overrides);
  assert.equal(eff.shift.early_grace_minutes, 20);
  assert.equal(eff.shift.grace_minutes, 10);
  assert.equal(eff.shift.start_time, '08:30');
});
