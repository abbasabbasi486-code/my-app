import assert from 'node:assert/strict';
import test from 'node:test';
import {
  composeMissionDestination,
  getCitiesForProvince,
  IRAN_PROVINCES,
} from './iran-locations';
import {
  canUserHandleOfficeRequest,
  canUserManageOfficeCategory,
  computeOfficeRequestStats,
  DEFAULT_MEETING_HALL,
  filterOfficeRequestsForUser,
  hasMeetingHallConflict,
  validateOfficeRequestInput,
} from './office-requests';
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from './permissions';
import { OfficeRequest, RequestRoutingConfig } from './types';

test('IRAN_PROVINCES includes all 31 provinces with Golestan counties and destination composer', () => {
  assert.equal(IRAN_PROVINCES.length, 31);
  assert.equal(IRAN_PROVINCES[0].name, 'گلستان');
  const golestanCities = getCitiesForProvince('گلستان');
  assert.equal(golestanCities.length, 14);
  assert.ok(golestanCities.includes('گرگان'));
  assert.ok(golestanCities.includes('گنبد کاووس'));
  assert.deepEqual(getCitiesForProvince('استان نامعتبر'), []);

  assert.equal(
    composeMissionDestination({ province: 'گلستان', city: 'گرگان', detail: 'اداره کل' }),
    'گلستان - گرگان (اداره کل)'
  );
  assert.equal(composeMissionDestination({ province: 'گلستان', city: 'علی‌آباد کتول' }), 'گلستان - علی‌آباد کتول');
  assert.equal(composeMissionDestination({ detail: 'دفتر مرکزی' }), 'دفتر مرکزی');
});

test('validateOfficeRequestInput validates supply items, meal requests, and meeting hall bookings cleanly', () => {
  const badSupply = validateOfficeRequestInput({
    category: 'supply',
    target_date: '2026-12-25',
    items: [{ name: '', quantity: 1, unit: 'عدد' }],
  });
  assert.equal(badSupply.ok, false);

  const badQty = validateOfficeRequestInput({
    category: 'supply',
    target_date: '2026-12-25',
    items: [{ name: 'کاغذ A4', quantity: 0, unit: 'بسته' }],
  });
  assert.equal(badQty.ok, false);

  const okSupply = validateOfficeRequestInput({
    category: 'supply',
    target_date: '2026-12-25',
    items: [
      { name: 'کاغذ A4', quantity: 3, unit: 'بسته' },
      { name: 'خودکار آبی', quantity: 5, unit: 'عدد' },
    ],
    note: 'برای واحد اداری',
  });
  assert.equal(okSupply.ok, true);
  assert.equal(okSupply.data?.items.length, 2);
  assert.equal(okSupply.data?.note, 'برای واحد اداری');

  const badMealCount = validateOfficeRequestInput({
    category: 'meal',
    target_date: '2026-12-25',
    meal_type: 'ناهار',
    meal_count: 0,
  });
  assert.equal(badMealCount.ok, false);

  const okMeal = validateOfficeRequestInput({
    category: 'meal',
    target_date: '2026-12-25',
    meal_type: 'ناهار',
    meal_count: 2,
    note: 'حضور در ساعت غیراداری',
  });
  assert.equal(okMeal.ok, true);
  assert.equal(okMeal.data?.meal_count, 2);
  assert.equal(okMeal.data?.meal_type, 'ناهار');

  // Meeting validations
  const badMeetingTitle = validateOfficeRequestInput({
    category: 'meeting',
    target_date: '2026-12-25',
    meeting_title: '',
    meeting_time_from: '09:00',
    meeting_time_to: '11:00',
    attendee_count: 10,
  });
  assert.equal(badMeetingTitle.ok, false);

  const badMeetingTime = validateOfficeRequestInput({
    category: 'meeting',
    target_date: '2026-12-25',
    meeting_title: 'شورای اداری',
    meeting_time_from: '12:00',
    meeting_time_to: '10:00',
    attendee_count: 10,
  });
  assert.equal(badMeetingTime.ok, false);

  const okMeeting = validateOfficeRequestInput({
    category: 'meeting',
    target_date: '2026-12-25',
    meeting_title: 'جلسه هماهنگی مدیران',
    meeting_time_from: '09:00',
    meeting_time_to: '11:00',
    attendee_count: 25,
    meeting_services: ['پذیرایی (چای / شیرینی / میوه)', 'پذیرایی (چای / شیرینی / میوه)', 'ویدئو پروژکتور و نمایشگر'],
  });
  assert.equal(okMeeting.ok, true);
  assert.equal(okMeeting.data?.meeting_hall, DEFAULT_MEETING_HALL);
  assert.equal(okMeeting.data?.meeting_services?.length, 2);
});

test('hasMeetingHallConflict detects overlapping bookings in the same hall and ignores cancelled/different halls', () => {
  const existing: OfficeRequest[] = [
    {
      id: 1,
      category: 'meeting',
      emp_id: '1001',
      emp_name: 'علی رضایی',
      group_id: 1,
      group_name: 'اداری',
      target_date: '2026-12-25',
      items: [],
      meeting_title: 'جلسه اول',
      meeting_hall: DEFAULT_MEETING_HALL,
      meeting_time_from: '09:00',
      meeting_time_to: '11:00',
      attendee_count: 20,
      note: '',
      status: 'approved',
      submitted_by_user_id: 10,
      created_at: '2026-12-24T08:00:00Z',
    },
    {
      id: 2,
      category: 'meeting',
      emp_id: '1002',
      emp_name: 'سارا محمدی',
      group_id: 2,
      group_name: 'مالی',
      target_date: '2026-12-25',
      items: [],
      meeting_title: 'جلسه لغوشده',
      meeting_hall: DEFAULT_MEETING_HALL,
      meeting_time_from: '12:00',
      meeting_time_to: '14:00',
      note: '',
      status: 'cancelled',
      submitted_by_user_id: 11,
      created_at: '2026-12-24T09:00:00Z',
    },
  ];
  assert.ok(
    hasMeetingHallConflict(existing, {
      target_date: '2026-12-25',
      meeting_hall: DEFAULT_MEETING_HALL,
      meeting_time_from: '10:00',
      meeting_time_to: '12:00',
    })
  );
  assert.equal(
    hasMeetingHallConflict(existing, {
      target_date: '2026-12-25',
      meeting_hall: DEFAULT_MEETING_HALL,
      meeting_time_from: '11:00',
      meeting_time_to: '13:00',
    }),
    null
  );
  assert.equal(
    hasMeetingHallConflict(existing, {
      target_date: '2026-12-25',
      meeting_hall: 'اتاق جلسات طبقه دوم',
      meeting_time_from: '09:30',
      meeting_time_to: '10:30',
    }),
    null
  );
});

test('canUserManageOfficeCategory, canUserHandleOfficeRequest, routing overrides, personalOnly filter, and stats work accurately', () => {
  const sample: OfficeRequest[] = [
    {
      id: 1,
      category: 'supply',
      emp_id: '1001',
      emp_name: 'علی رضایی',
      group_id: 1,
      group_name: 'اداری',
      target_date: '2026-12-25',
      items: [{ name: 'کاغذ A4', quantity: 2, unit: 'بسته' }],
      note: '',
      status: 'pending',
      submitted_by_user_id: 10,
      created_at: '2026-12-25T07:00:00Z',
    },
    {
      id: 2,
      category: 'meal',
      emp_id: '1001',
      emp_name: 'علی رضایی',
      group_id: 1,
      group_name: 'اداری',
      target_date: '2026-12-25',
      items: [],
      meal_type: 'ناهار',
      meal_count: 3,
      note: '',
      status: 'approved',
      submitted_by_user_id: 10,
      created_at: '2026-12-25T08:00:00Z',
    },
    {
      id: 3,
      category: 'meal',
      emp_id: '1002',
      emp_name: 'سارا محمدی',
      group_id: 2,
      group_name: 'مالی',
      target_date: '2026-12-25',
      items: [],
      meal_type: 'ناهار',
      meal_count: 1,
      note: '',
      status: 'pending',
      submitted_by_user_id: 11,
      created_at: '2026-12-25T08:30:00Z',
    },
    {
      id: 4,
      category: 'meeting',
      emp_id: '1002',
      emp_name: 'سارا محمدی',
      group_id: 2,
      group_name: 'مالی',
      target_date: '2026-12-25',
      items: [],
      meeting_title: 'شورای آموزشی',
      meeting_hall: DEFAULT_MEETING_HALL,
      meeting_time_from: '10:00',
      meeting_time_to: '12:00',
      attendee_count: 30,
      note: '',
      status: 'pending',
      assigned_handler_user_id: 77,
      referred_from_user_id: 55,
      submitted_by_user_id: 11,
      created_at: '2026-12-25T09:00:00Z',
    },
  ];

  const supplySpecialist = {
    id: 21,
    role: 'user' as const,
    permissions: { ...DEFAULT_USER_PERMISSIONS, manage_supplies: true },
  };
  const mealSpecialist = {
    id: 22,
    role: 'user' as const,
    permissions: { ...DEFAULT_USER_PERMISSIONS, manage_meals: true },
    emp_id: '1001',
  };
  const meetingSpecialist = {
    id: 55,
    role: 'user' as const,
    permissions: { ...DEFAULT_USER_PERMISSIONS, manage_meetings: true },
  };
  const routedMeetingUser = {
    id: 77,
    role: 'user' as const,
    permissions: { ...DEFAULT_USER_PERMISSIONS },
  };
  const emp = {
    id: 10,
    role: 'employee' as const,
    permissions: DEFAULT_USER_PERMISSIONS,
    emp_id: '1001',
  };
  const admin = { id: 1, role: 'admin' as const, permissions: ALL_PERMISSIONS };

  assert.equal(canUserManageOfficeCategory(supplySpecialist, 'supply'), true);
  assert.equal(canUserManageOfficeCategory(supplySpecialist, 'meal'), false);
  assert.equal(canUserManageOfficeCategory(mealSpecialist, 'meal'), true);
  assert.equal(canUserManageOfficeCategory(mealSpecialist, 'supply'), false);
  assert.equal(canUserManageOfficeCategory(meetingSpecialist, 'meeting'), true);
  assert.equal(canUserManageOfficeCategory(emp, 'supply'), false);
  assert.equal(canUserManageOfficeCategory(admin, 'meeting'), true);

  // Explicit routing override restricts category strictly to configured user IDs
  const routing: RequestRoutingConfig = {
    default_approver_user_id: null,
    supply_handler_user_ids: [99],
    meal_handler_user_ids: [],
    meeting_handler_user_ids: [77],
  };
  assert.equal(canUserManageOfficeCategory(supplySpecialist, 'supply', routing), false);
  assert.equal(canUserManageOfficeCategory(routedMeetingUser, 'meeting', routing), true);
  assert.equal(canUserManageOfficeCategory(meetingSpecialist, 'meeting', routing), false);

  // Explicit handler assignment on a request overrides general category permissions
  assert.equal(canUserHandleOfficeRequest(routedMeetingUser, sample[3], routing), true);
  assert.equal(canUserHandleOfficeRequest(meetingSpecialist, sample[3], routing), false);
  assert.equal(canUserHandleOfficeRequest(admin, sample[3], routing), true);

  assert.equal(filterOfficeRequestsForUser(supplySpecialist, sample).length, 1);
  assert.equal(filterOfficeRequestsForUser(mealSpecialist, sample).length, 2);
  // Multi-role specialist in personal portal mode sees only own emp_id requests (both #1 supply and #2 meal)
  assert.deepEqual(
    filterOfficeRequestsForUser(mealSpecialist, sample, undefined, { personalOnly: true }).map((r) => r.id),
    [1, 2]
  );
  // Referrer (#55) keeps visibility of referred request #4
  assert.deepEqual(
    filterOfficeRequestsForUser(meetingSpecialist, sample, routing).map((r) => r.id),
    [4]
  );
  assert.equal(filterOfficeRequestsForUser(emp, sample).length, 2);
  assert.equal(filterOfficeRequestsForUser(admin, sample).length, 4);

  const stats = computeOfficeRequestStats(sample, '2026-12-25');
  assert.deepEqual(stats, {
    supplyPending: 1,
    mealPending: 1,
    meetingPending: 1,
    vehiclePending: 0,
    todayMealCount: 4,
    todayMealRequests: 2,
    todayMeetingCount: 1,
    totalPending: 3,
  });
});
