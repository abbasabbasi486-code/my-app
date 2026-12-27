import { getOfficialHolidaysForJalaliYear } from './holidays-catalog';
import { addDaysIso, getPersianWeekdayIndex } from './jalali';
import { AppDatabase, PunchLog } from './types';

function makeDeterministicRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

const fmtHHMM = (totalMins: number): string => {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
};

export function createEmptyDatabase(): AppDatabase {
  return {
    settings: {
      device_ip: '',
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 5,
      last_sync_at: '',
      last_sync_status: 'هنوز همگام‌سازی انجام نشده است.',
      company_name: 'سازمان من',
    },
    shifts: [],
    groups: [],
    employees: [],
    logs: [],
    leaves: [],
    holidays: [],
    schedule_overrides: [],
    messenger: {
      provider: 'shad',
      default_chat_id: '',
      group_name: '',
      group_send_mode: 'combined',
      notify_incomplete: true,
      notify_absent: true,
      notify_delay: false,
      message_template:
        'همکار گرامی {name} (کد {emp_id})\nدر تاریخ {date} وضعیت تردد شما «{status}» ثبت شده است.\nترددهای ثبت‌شده: {punches}\nساعت کاری: {shift}\nلطفاً در صورت فراموشی ثبت ساعت یا داشتن مرخصی/مأموریت، جهت تعیین وضعیت اقدام فرمایید.',
    },
    messenger_logs: [],
    nextShiftId: 1,
    nextGroupId: 1,
    nextLogId: 1,
    nextLeaveId: 1,
    nextScheduleOverrideId: 1,
    nextMessengerLogId: 1,
  };
}

export function createSeedDatabase(todayIso = '2026-12-23'): AppDatabase {
  const rand = makeDeterministicRand(14051002);
  const holidays = getOfficialHolidaysForJalaliYear(1405);
  const holidaySet = new Set(holidays.map((h) => h.h_date));

  const shifts = [
    {
      id: 1,
      name: 'شیفت اداری عادی',
      start_time: '08:00',
      end_time: '17:00',
      grace_minutes: 15,
      min_overtime_minutes: 30,
      break_minutes: 30,
      thursday_mode: 'half' as const,
      thursday_end_time: '13:00',
      friday_off: true,
    },
    {
      id: 2,
      name: 'شیفت فنی و تولید',
      start_time: '07:30',
      end_time: '16:30',
      grace_minutes: 10,
      min_overtime_minutes: 20,
      break_minutes: 30,
      thursday_mode: 'work' as const,
      thursday_end_time: '16:30',
      friday_off: true,
    },
    {
      id: 3,
      name: 'شیفت پشتیبانی و فروش',
      start_time: '09:00',
      end_time: '18:00',
      grace_minutes: 15,
      min_overtime_minutes: 30,
      break_minutes: 30,
      thursday_mode: 'half' as const,
      thursday_end_time: '14:00',
      friday_off: true,
    },
  ];

  const groups = [
    {
      id: 1,
      name: 'اداری و مالی',
      description: 'مدیریت، منابع انسانی، حسابداری و دبیرخانه',
      color: '#1d4ed8',
      default_shift_id: 1,
    },
    {
      id: 2,
      name: 'فنی و تولید',
      description: 'خط تولید، کنترل کیفیت و نگهداری تجهیزات',
      color: '#0f766e',
      default_shift_id: 2,
    },
    {
      id: 3,
      name: 'فروش و پشتیبانی',
      description: 'امور مشتریان، بازرگانی و خدمات پس از فروش',
      color: '#b45309',
      default_shift_id: 3,
    },
  ];

  const employees = [
    {
      emp_id: '101',
      name: 'رضا محمدی',
      role_title: 'مدیر عملیات',
      phone: '09121458821',
      department: 'مدیریت',
      group_id: 1,
      shift_id: 1,
      photo_url: '/src/assets/images/avatar_emp_reza_1798032614327.jpg',
      active: true,
      hire_date: '2022-04-10',
    },
    {
      emp_id: '102',
      name: 'سارا کریمی',
      role_title: 'مدیر مالی',
      phone: '09123884910',
      department: 'مالی',
      group_id: 1,
      shift_id: 1,
      photo_url: '/src/assets/images/avatar_emp_sara_1798032615206.jpg',
      active: true,
      hire_date: '2023-02-01',
    },
    {
      emp_id: '103',
      name: 'مهدی رضایی',
      role_title: 'سرپرست تولید',
      phone: '09126772341',
      department: 'تولید',
      group_id: 2,
      shift_id: 2,
      photo_url: '/src/assets/images/avatar_emp_mehdi_1798032615381.jpg',
      active: true,
      hire_date: '2021-09-15',
    },
    {
      emp_id: '104',
      name: 'ندا حسینی',
      role_title: 'کارشناس منابع انسانی',
      phone: '09125239912',
      department: 'منابع انسانی',
      group_id: 1,
      shift_id: 1,
      photo_url: '/src/assets/images/avatar_emp_neda_1798032617163.jpg',
      active: true,
      hire_date: '2024-06-22',
    },
    {
      emp_id: '105',
      name: 'علی اکبری',
      role_title: 'کارشناس فنی و پشتیبانی',
      phone: '09129041827',
      department: 'پشتیبانی',
      group_id: 3,
      shift_id: 3,
      photo_url: '/src/assets/images/avatar_emp_ali_1798032616057.jpg',
      active: true,
      hire_date: '2024-01-12',
    },
    {
      emp_id: '106',
      name: 'فرهاد نوری',
      role_title: 'تکنسین نگهداری',
      phone: '09127710054',
      department: 'تولید',
      group_id: 2,
      shift_id: 2,
      photo_url: '',
      active: false,
      hire_date: '2020-11-03',
    },
  ];

  // Seed leaves across last 18 days
  const leaves = [
    {
      id: 1,
      emp_id: '102',
      date_from: addDaysIso(todayIso, -5),
      date_to: addDaysIso(todayIso, -4),
      leave_type: 'مرخصی روزانه' as const,
      hours: 0,
      note: 'استحقاقی',
    },
    {
      id: 2,
      emp_id: '101',
      date_from: addDaysIso(todayIso, -8),
      date_to: addDaysIso(todayIso, -8),
      leave_type: 'مأموریت' as const,
      hours: 0,
      note: 'بازدید شعبه کرج',
    },
    {
      id: 3,
      emp_id: '104',
      date_from: addDaysIso(todayIso, -2),
      date_to: addDaysIso(todayIso, -2),
      leave_type: 'مرخصی ساعتی' as const,
      hours: 1.5,
      note: 'امور شخصی',
    },
  ];

  // Generate 22 days of realistic punch logs ending on todayIso
  const logs: PunchLog[] = [];
  let nextLogId = 1;

  for (let offset = 21; offset >= 0; offset--) {
    const dStr = addDaysIso(todayIso, -offset);
    const wdIdx = getPersianWeekdayIndex(dStr);
    const isFriday = wdIdx === 6;
    const isThursday = wdIdx === 5;
    const isHoliday = holidaySet.has(dStr);

    for (const emp of employees) {
      if (!emp.active && offset < 12) continue; // inactive employee stopped punching 12 days ago

      const hasFullLeave = leaves.some(
        (lv) =>
          lv.emp_id === emp.emp_id &&
          lv.date_from <= dStr &&
          lv.date_to >= dStr &&
          (lv.leave_type === 'مرخصی روزانه' || lv.leave_type === 'مأموریت')
      );
      if (hasFullLeave) continue;

      if (isFriday || isHoliday) {
        // Occasional holiday overtime for production supervisor
        if (emp.emp_id === '103' && offset === 4) {
          const inT = '08:30:00';
          const outT = '14:15:00';
          logs.push({ id: nextLogId++, emp_id: emp.emp_id, punch_date: dStr, punch_time: inT, punch_datetime: `${dStr} ${inT}`, source: 'device' });
          logs.push({ id: nextLogId++, emp_id: emp.emp_id, punch_date: dStr, punch_time: outT, punch_datetime: `${dStr} ${outT}`, source: 'device' });
        }
        continue;
      }

      const shift = shifts.find((s) => s.id === emp.shift_id)!;
      const [sh, sm] = shift.start_time.split(':').map(Number);
      const [eh, em] = (isThursday && shift.thursday_mode === 'half' ? shift.thursday_end_time : shift.end_time)
        .split(':')
        .map(Number);
      const baseStart = sh * 60 + sm;
      const baseEnd = eh * 60 + em;

      // Occasional absence
      const r = rand();
      if (offset === 3 && emp.emp_id === '105') continue;
      if (offset === 10 && emp.emp_id === '104') continue;

      // Occasional incomplete punch (forgot exit scan)
      if (offset === 1 && emp.emp_id === '103') {
        const inT = fmtHHMM(baseStart + 4);
        logs.push({ id: nextLogId++, emp_id: emp.emp_id, punch_date: dStr, punch_time: inT, punch_datetime: `${dStr} ${inT}`, source: 'device' });
        continue;
      }

      let inMins = baseStart - 5 + Math.floor(r * 16);
      let outMins = baseEnd - 4 + Math.floor(rand() * 24);

      // Intentional late arrival examples
      if ((offset === 0 && emp.emp_id === '105') || (offset === 2 && emp.emp_id === '104')) {
        inMins = baseStart + 38 + Math.floor(rand() * 20);
      }
      // Intentional overtime examples
      if ((offset === 1 || offset === 6 || offset === 9) && (emp.emp_id === '101' || emp.emp_id === '103')) {
        outMins = baseEnd + 65 + Math.floor(rand() * 45);
      }
      // Duplicate quick scan test on today for emp 101
      const inTime = fmtHHMM(inMins);
      logs.push({
        id: nextLogId++,
        emp_id: emp.emp_id,
        punch_date: dStr,
        punch_time: inTime,
        punch_datetime: `${dStr} ${inTime}`,
        source: 'device',
      });
      if (offset === 0 && emp.emp_id === '101') {
        const dupTime = fmtHHMM(inMins + 1);
        logs.push({
          id: nextLogId++,
          emp_id: emp.emp_id,
          punch_date: dStr,
          punch_time: dupTime,
          punch_datetime: `${dStr} ${dupTime}`,
          source: 'device',
        });
      }

      // Skip out-punch on today if we want 1 realistic in-progress day? Keep all paired except emp 103 yesterday
      const outTime = fmtHHMM(outMins);
      logs.push({
        id: nextLogId++,
        emp_id: emp.emp_id,
        punch_date: dStr,
        punch_time: outTime,
        punch_datetime: `${dStr} ${outTime}`,
        source: 'device',
      });
    }
  }

  return {
    settings: {
      device_ip: '192.168.1.201',
      device_port: 4370,
      comm_key: 0,
      auto_sync_minutes: 5,
      last_sync_at: `${todayIso} 08:42:15`,
      last_sync_status: 'داده‌های نمونه بارگذاری شده‌اند (آماده ورود فایل فلش یا اتصال شبکه محلی)',
      company_name: 'شرکت فناوری و صنعت پیشرو',
    },
    shifts,
    groups,
    employees,
    logs,
    leaves,
    holidays,
    schedule_overrides: [],
    messenger: {
      provider: 'shad',
      default_chat_id: '',
      notify_incomplete: true,
      notify_absent: true,
      notify_delay: false,
      message_template:
        'همکار گرامی {name} (کد {emp_id})\nدر تاریخ {date} وضعیت تردد شما «{status}» ثبت شده است.\nترددهای ثبت‌شده: {punches}\nساعت کاری: {shift}\nلطفاً در صورت فراموشی ثبت ساعت یا داشتن مرخصی/مأموریت، جهت تعیین وضعیت اقدام فرمایید.',
    },
    messenger_logs: [],
    nextShiftId: 4,
    nextGroupId: 4,
    nextLogId,
    nextLeaveId: 4,
    nextScheduleOverrideId: 1,
    nextMessengerLogId: 1,
  };
}
